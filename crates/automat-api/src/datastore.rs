use std::sync::Arc;

use automat_core::engine::{NodeExecutor, NodeExecutorFactory};
use automat_core::message::FlowMessage;
use automat_core::{Z8Error, Z8Result};
use automat_storage::datastore::{
    valid_key, Datastore, MAX_KEY_CHARS, MAX_NAME_CHARS, MAX_VALUE_BYTES, PAGE_SIZE,
};
use automat_storage::repository::FlowRepository;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::get;
use axum::{Extension, Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::{auth::Claims, error::ApiError, state::AppState};

pub const NODE_TYPE: &str = "datastore";

pub fn routes() -> Router<Arc<AppState>> {
    Router::new()
        .route("/datastores", get(list).post(create))
        .route("/datastores/{id}", axum::routing::delete(remove))
        .route(
            "/datastores/{id}/entries",
            get(entries).put(put).delete(delete_entry),
        )
}

async fn list(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<Datastore>>, ApiError> {
    Ok(Json(state.storage.list_stores(claims.sub).await?))
}

#[derive(Deserialize)]
struct NewStore {
    name: String,
}

async fn create(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Json(input): Json<NewStore>,
) -> Result<(StatusCode, Json<Datastore>), ApiError> {
    let name = input.name.trim();
    if name.is_empty()
        || name.chars().count() > MAX_NAME_CHARS
        || name.chars().any(char::is_control)
    {
        return Err(ApiError::bad_request(
            "Enter a datastore name of 1–100 characters without control characters.",
        ));
    }
    let store = state
        .storage
        .create_store(claims.sub, name)
        .await?
        .ok_or_else(|| ApiError::conflict("A datastore with this name already exists."))?;
    Ok((StatusCode::CREATED, Json(store)))
}

async fn remove(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, ApiError> {
    if !state.storage.delete_store(claims.sub, id).await? {
        return Err(ApiError::not_found("Datastore not found."));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct Cursor {
    after: Option<String>,
}

#[derive(Serialize)]
struct EntryView {
    key: String,
    // Text preserves integer precision when values are edited in a browser.
    value_json: String,
}

#[derive(Serialize)]
struct EntryPage {
    entries: Vec<EntryView>,
    next: Option<String>,
}

async fn entries(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
    Query(cursor): Query<Cursor>,
) -> Result<Json<EntryPage>, ApiError> {
    if let Some(key) = &cursor.after {
        validate_key(key)?;
    }
    if !state.storage.store_exists(claims.sub, id).await? {
        return Err(ApiError::not_found("Datastore not found."));
    }
    let mut entries = state
        .storage
        .list_entries(claims.sub, id, cursor.after.as_deref().unwrap_or(""))
        .await?;
    let next = if entries.len() > PAGE_SIZE {
        entries.truncate(PAGE_SIZE);
        entries.last().map(|entry| entry.key.clone())
    } else {
        None
    };
    let entries = entries
        .into_iter()
        .map(|entry| EntryView {
            key: entry.key,
            value_json: entry.value.0.to_string(),
        })
        .collect();
    Ok(Json(EntryPage { entries, next }))
}

#[derive(Deserialize)]
struct NewEntry {
    key: String,
    #[serde(deserialize_with = "Deserialize::deserialize")]
    value: Value,
}

fn validate_key(key: &str) -> Result<(), ApiError> {
    if !valid_key(key) {
        return Err(ApiError::bad_request(format!(
            "Enter a key of 1–{MAX_KEY_CHARS} characters without control characters."
        )));
    }
    Ok(())
}

async fn put(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
    Json(input): Json<NewEntry>,
) -> Result<StatusCode, ApiError> {
    validate_key(&input.key)?;
    if input.value.to_string().len() > MAX_VALUE_BYTES {
        return Err(ApiError::bad_request("JSON value exceeds 64 KiB."));
    }
    if !state
        .storage
        .put_entry(claims.sub, id, &input.key, &input.value)
        .await?
    {
        return Err(ApiError::not_found("Datastore not found."));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct EntryKey {
    key: String,
}

async fn delete_entry(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
    Query(input): Query<EntryKey>,
) -> Result<StatusCode, ApiError> {
    validate_key(&input.key)?;
    if !state
        .storage
        .delete_entry(claims.sub, id, &input.key)
        .await?
    {
        return Err(ApiError::not_found("Entry not found."));
    }
    Ok(StatusCode::NO_CONTENT)
}

pub struct Factory(pub Arc<dyn FlowRepository>);

#[async_trait::async_trait]
impl NodeExecutorFactory for Factory {
    async fn create(&self, config: Value) -> Z8Result<Box<dyn NodeExecutor>> {
        let mut node = DatastoreNode {
            storage: self.0.clone(),
            config: None,
        };
        node.configure(config).await?;
        Ok(Box::new(node))
    }

    fn node_type(&self) -> &str {
        NODE_TYPE
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Operation {
    Get,
    Put,
    Delete,
}

#[derive(Deserialize)]
struct NodeConfig {
    // The server rebuilds this field from the workflow owner at execution.
    owner: Uuid,
    store_id: Uuid,
    operation: Operation,
    #[serde(default)]
    key: String,
}

struct DatastoreNode {
    storage: Arc<dyn FlowRepository>,
    config: Option<NodeConfig>,
}

#[async_trait::async_trait]
impl NodeExecutor for DatastoreNode {
    async fn configure(&mut self, config: Value) -> Z8Result<()> {
        self.config = Some(
            serde_json::from_value(config)
                .map_err(|_| Z8Error::Internal("Select a datastore and an operation.".into()))?,
        );
        self.validate().await
    }

    async fn validate(&self) -> Z8Result<()> {
        if self
            .config
            .as_ref()
            .is_some_and(|config| !config.key.is_empty() && !valid_key(&config.key))
        {
            return Err(Z8Error::Internal("Invalid Datastore key.".into()));
        }
        Ok(())
    }

    async fn process(&self, msg: FlowMessage) -> Z8Result<Vec<FlowMessage>> {
        let config = self
            .config
            .as_ref()
            .ok_or_else(|| Z8Error::Internal("Datastore node is not configured.".into()))?;
        let key = if config.key.is_empty() {
            msg.payload.get("key").and_then(Value::as_str).unwrap_or("")
        } else {
            &config.key
        };
        if !valid_key(key) {
            return Err(Z8Error::Internal(
                "Set a valid Datastore key or pass a string in payload.key.".into(),
            ));
        }
        let storage_error = |_| Z8Error::Internal("Datastore operation failed.".into());
        let owner = config.owner;
        let id = config.store_id;
        if !self
            .storage
            .store_exists(owner, id)
            .await
            .map_err(storage_error)?
        {
            return Err(Z8Error::Internal(
                "Datastore not found. Select a datastore you own.".into(),
            ));
        }

        let result = match config.operation {
            Operation::Get => {
                let entry = self
                    .storage
                    .get_entry(owner, id, key)
                    .await
                    .map_err(storage_error)?;
                json!({ "key": key, "found": entry.is_some(), "value": entry.map(|row| row.value.0) })
            }
            Operation::Put => {
                let value = msg.payload.get("value").ok_or_else(|| {
                    Z8Error::Internal("Pass the JSON to store in payload.value.".into())
                })?;
                if value.to_string().len() > MAX_VALUE_BYTES {
                    return Err(Z8Error::Internal(
                        "Datastore JSON value exceeds 64 KiB.".into(),
                    ));
                }
                if !self
                    .storage
                    .put_entry(owner, id, key, value)
                    .await
                    .map_err(storage_error)?
                {
                    return Err(Z8Error::Internal("Datastore no longer exists.".into()));
                }
                json!({ "key": key, "saved": true })
            }
            Operation::Delete => {
                let deleted = self
                    .storage
                    .delete_entry(owner, id, key)
                    .await
                    .map_err(storage_error)?;
                json!({ "key": key, "deleted": deleted })
            }
        };
        Ok(vec![msg.derive(msg.source_node, "output", result)])
    }

    fn node_type(&self) -> &str {
        NODE_TYPE
    }
}
