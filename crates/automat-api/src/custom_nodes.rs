//! User-owned HTTP Request presets for the node palette.

use std::collections::{BTreeMap, HashSet};
use std::sync::Arc;

use axum::{extract::State, http::StatusCode, Extension, Json};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use automat_storage::repository::{CustomHttpNode, CustomHttpNodeDefinition};

use crate::{auth::Claims, error::ApiError, state::AppState};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct HttpRequestConfig {
    url: String,
    method: String,
    headers: BTreeMap<String, String>,
    body_path: String,
    timeout: u64,
}

#[derive(Deserialize)]
pub(crate) struct CreateHttpNode {
    name: String,
    config: HttpRequestConfig,
    editable_fields: Vec<String>,
}

pub(crate) async fn list(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<CustomHttpNode>>, ApiError> {
    Ok(Json(
        state.storage.list_custom_http_nodes(claims.sub).await?,
    ))
}

pub(crate) async fn create(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Json(payload): Json<CreateHttpNode>,
) -> Result<(StatusCode, Json<CustomHttpNode>), ApiError> {
    let node = validate(Uuid::now_v7().to_string(), payload)?;
    if !state
        .storage
        .save_custom_http_node(claims.sub, &node)
        .await?
    {
        return Err(ApiError::conflict(
            "A custom node with that name already exists",
        ));
    }
    Ok((StatusCode::CREATED, Json(node)))
}

pub(crate) fn validate(id: String, payload: CreateHttpNode) -> Result<CustomHttpNode, ApiError> {
    let name = payload.name.trim();
    if name.is_empty() || name.chars().count() > 100 {
        return Err(ApiError::bad_request("Node name must be 1–100 characters"));
    }
    let fields: HashSet<&str> = payload.editable_fields.iter().map(String::as_str).collect();
    if !fields.iter().all(|field| {
        matches!(
            *field,
            "url" | "method" | "headers" | "bodyPath" | "timeout"
        )
    }) || fields.len() != payload.editable_fields.len()
    {
        return Err(ApiError::bad_request(
            "Invalid editable HTTP Request fields",
        ));
    }
    if !fields.contains("url") && payload.config.url.trim().is_empty() {
        return Err(ApiError::bad_request("Enter a URL or make it editable"));
    }

    let definition = CustomHttpNodeDefinition {
        config: serde_json::to_value(payload.config)
            .map_err(|_| ApiError::internal("Could not serialize HTTP Request settings"))?,
        editable_fields: payload.editable_fields,
    };
    Ok(CustomHttpNode {
        id,
        name: name.to_owned(),
        definition,
    })
}
