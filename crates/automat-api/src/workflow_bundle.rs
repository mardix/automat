//! Portable workflow bundles contain editor state and reusable HTTP definitions.

use std::collections::{BTreeSet, HashSet};
use std::sync::Arc;

use axum::{
    extract::{Query, State},
    http::header,
    response::IntoResponse,
    Extension, Json,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use automat_core::flow::Flow;
use automat_storage::repository::{CustomHttpNode, WorkflowBundleImport};

use crate::{auth::Claims, custom_nodes, error::ApiError, routes, state::AppState};

const BUNDLE_VERSION: u32 = 2;
pub(crate) const MAX_BUNDLE_BYTES: usize = 50 * 1024 * 1024;

#[derive(Deserialize)]
pub(crate) struct ExportScope {
    folder_id: Option<Uuid>,
}

#[derive(Serialize, Deserialize)]
struct BundleWorkflow {
    folder: Option<String>,
    flow: Value,
}

#[derive(Serialize)]
struct ExportBundle {
    export_format: u32,
    folders: Vec<String>,
    workflows: Vec<BundleWorkflow>,
    custom_nodes: Vec<CustomHttpNode>,
}

#[derive(Deserialize)]
struct ImportedCustomNode {
    id: String,
    #[serde(flatten)]
    node: custom_nodes::CreateHttpNode,
}

#[derive(Deserialize)]
pub(crate) struct ImportBundle {
    export_format: u32,
    folders: Vec<String>,
    workflows: Vec<BundleWorkflow>,
    custom_nodes: Vec<ImportedCustomNode>,
}

pub(crate) async fn export(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Query(scope): Query<ExportScope>,
) -> Result<impl IntoResponse, ApiError> {
    let folder_id = scope.folder_id.map(|id| id.to_string());
    let folders = state.storage.list_folders(claims.sub).await?;
    if let Some(id) = &folder_id {
        if !folders.iter().any(|folder| &folder.id == id) {
            return Err(ApiError::not_found("Folder not found"));
        }
    }
    let mut templates = state.storage.list_custom_http_nodes(claims.sub).await?;
    let flows = state.storage.list_flows_by_user(claims.sub).await?;
    let mut used_templates = HashSet::new();
    let mut workflows = Vec::new();
    for (flow, assigned_folder) in flows {
        if folder_id.is_some() && folder_id != assigned_folder {
            continue;
        }
        let folder = folders
            .iter()
            .find(|item| Some(&item.id) == assigned_folder.as_ref())
            .map(|item| item.name.clone());
        let mut flow = portable_flow(&flow);
        if let Some(nodes) = flow["canvas_nodes"].as_array_mut() {
            for node in nodes {
                if let Some(id) = node
                    .get_mut("data")
                    .and_then(|data| link_custom_node(data, &mut templates))
                {
                    used_templates.insert(id);
                }
            }
        }
        workflows.push(BundleWorkflow { folder, flow });
    }

    if folder_id.is_some() {
        templates.retain(|node| used_templates.contains(&node.id));
    }
    for node in &mut templates {
        let mut fields = json!(node.definition.editable_fields);
        scrub_config(
            &mut node.definition.config,
            Some(&mut fields),
            "http-request",
        );
        node.definition.editable_fields = serde_json::from_value(fields)
            .map_err(|_| ApiError::internal("Could not export custom node fields"))?;
    }

    let bundle = ExportBundle {
        export_format: BUNDLE_VERSION,
        folders: folders
            .into_iter()
            .filter(|folder| folder_id.as_ref().is_none_or(|id| id == &folder.id))
            .map(|folder| folder.name)
            .collect(),
        workflows,
        custom_nodes: templates,
    };
    let bytes = serde_json::to_vec(&bundle)
        .map_err(|_| ApiError::internal("Could not export workflows"))?;
    if bytes.len() > MAX_BUNDLE_BYTES {
        return Err(ApiError::bad_request(
            "The bundle exceeds 50 MB. Export smaller folders.",
        ));
    }
    Ok(([(header::CONTENT_TYPE, "application/json")], bytes))
}

pub(crate) async fn import(
    State(state): State<Arc<AppState>>,
    Extension(claims): Extension<Claims>,
    Json(payload): Json<ImportBundle>,
) -> Result<Json<Value>, ApiError> {
    if payload.export_format != BUNDLE_VERSION {
        return Err(ApiError::bad_request("Unsupported workflow bundle format"));
    }
    let mut folders = BTreeSet::new();
    for name in payload.folders {
        if name.trim().is_empty() || name.trim() != name || name.chars().count() > 100 {
            return Err(ApiError::bad_request("Invalid folder name in bundle"));
        }
        folders.insert(name);
    }
    let mut templates = Vec::with_capacity(payload.custom_nodes.len());
    let mut seen_ids = HashSet::new();
    for node in payload.custom_nodes {
        if node.id.is_empty() || !seen_ids.insert(node.id.clone()) {
            return Err(ApiError::bad_request(
                "Missing or duplicate custom node ID in bundle",
            ));
        }
        templates.push(custom_nodes::validate(node.id, node.node)?);
    }
    templates.sort_by(|a, b| a.name.cmp(&b.name).then(a.id.cmp(&b.id)));

    let mut flows = Vec::with_capacity(payload.workflows.len());
    for workflow in payload.workflows {
        if workflow
            .folder
            .as_ref()
            .is_some_and(|name| !folders.contains(name))
        {
            return Err(ApiError::bad_request(
                "Workflow references a folder missing from the bundle",
            ));
        }
        flows.push((
            routes::parse_imported_flow(&state, &workflow.flow).await?,
            workflow.folder,
        ));
    }
    let counts = json!({
        "workflows": flows.len(),
        "folders": folders.len(),
        "custom_nodes": templates.len(),
    });
    state
        .storage
        .import_workflow_bundle(
            claims.sub,
            WorkflowBundleImport {
                folders: folders.into_iter().collect(),
                custom_nodes: templates,
                flows,
            },
        )
        .await?;
    Ok(Json(counts))
}

// Older custom-node instances only carry their editable-field list. Recover a
// matching library entry by name, or take a preset from the instance itself.
fn link_custom_node(data: &mut Value, templates: &mut Vec<CustomHttpNode>) -> Option<String> {
    let fields = data.get("editableFields")?.as_array()?;
    if data["type"].as_str().or_else(|| data["nodeType"].as_str()) != Some("http-request") {
        return None;
    }
    let name = data["label"]
        .as_str()
        .filter(|name| !name.trim().is_empty())
        .unwrap_or("Custom HTTP Request");
    let template = templates.iter().find(|node| {
        data["customHttpNodeId"].as_str() == Some(&node.id)
            || (data["customHttpNodeId"].is_null() && node.name == name)
    });
    let id = if let Some(template) = template {
        template.id.clone()
    } else {
        let id = Uuid::now_v7().to_string();
        let payload = serde_json::from_value(json!({
            "name": name.chars().take(100).collect::<String>(),
            "config": data["config"],
            "editable_fields": fields,
        }))
        .ok()?;
        templates.push(custom_nodes::validate(id.clone(), payload).ok()?);
        id
    };
    data["customHttpNodeId"] = json!(id);
    Some(id)
}

pub(crate) fn portable_flow(flow: &Flow) -> Value {
    let positions = &flow.metadata.positions;
    let nodes: Vec<_> = positions
        .get("canvas_nodes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .cloned()
        .map(|mut node| {
            if let Some(node) = node.as_object_mut() {
                node.retain(|key, _| {
                    matches!(
                        key.as_str(),
                        "id" | "type"
                            | "position"
                            | "data"
                            | "width"
                            | "height"
                            | "parentId"
                            | "extent"
                            | "origin"
                            | "hidden"
                    )
                });
            }
            if let Some(data) = node.get_mut("data").and_then(Value::as_object_mut) {
                data.retain(|key, _| {
                    matches!(
                        key.as_str(),
                        "type"
                            | "nodeType"
                            | "label"
                            | "category"
                            | "icon"
                            | "inputs"
                            | "outputs"
                            | "config"
                            | "editableFields"
                            | "customHttpNodeId"
                            | "status"
                    )
                });
                data.insert("status".into(), json!("idle"));
                let node_type = data
                    .get("type")
                    .or_else(|| data.get("nodeType"))
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned();
                let mut editable = data.remove("editableFields");
                if let Some(config) = data.get_mut("config") {
                    scrub_config(config, editable.as_mut(), &node_type);
                }
                if let Some(fields) = editable {
                    data.insert("editableFields".into(), fields);
                }
            }
            node
        })
        .collect();
    let mut edges = positions
        .get("canvas_edges")
        .cloned()
        .unwrap_or_else(|| json!([]));
    scrub_value(&mut edges);
    json!({
        "name": flow.name,
        "description": flow.description,
        "version": flow.version,
        "canvas_nodes": nodes,
        "canvas_edges": edges,
        "viewport": positions.get("viewport").cloned().unwrap_or_else(|| json!({"x":0,"y":0,"zoom":1})),
    })
}

fn scrub_config(config: &mut Value, editable: Option<&mut Value>, node_type: &str) {
    let Some(config) = config.as_object_mut() else {
        *config = json!({});
        return;
    };
    let mut editable = editable.and_then(Value::as_array_mut);
    for (key, value) in config {
        let original = value.clone();
        if matches!(node_type, "database" | "mqtt") && matches!(key.as_str(), "user" | "username") {
            *value = json!("");
        } else {
            scrub_field(key, value);
        }
        if *value != original
            && matches!(
                key.as_str(),
                "url" | "method" | "headers" | "bodyPath" | "timeout"
            )
        {
            if let Some(fields) = editable.as_deref_mut() {
                if !fields.iter().any(|field| field.as_str() == Some(key)) {
                    fields.push(json!(key));
                }
            }
        }
    }
}

fn scrub_field(key: &str, value: &mut Value) {
    let key = key.to_ascii_lowercase().replace(['-', '_'], "");
    if matches!(
        key.as_str(),
        "headers" | "requestheaders" | "responseheaders"
    ) {
        *value = json!({});
    } else if matches!(
        key.as_str(),
        "authorization"
            | "proxyauthorization"
            | "cookie"
            | "setcookie"
            | "passwd"
            | "credential"
            | "credentials"
            | "accountsid"
            | "connectionstring"
            | "dsn"
    ) || [
        "apikey",
        "token",
        "password",
        "secret",
        "privatekey",
        "signature",
    ]
    .iter()
    .any(|suffix| key.ends_with(suffix))
    {
        *value = json!("");
    } else {
        scrub_value(value);
    }
}

fn scrub_value(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            for (key, value) in fields {
                scrub_field(key, value);
            }
        }
        Value::Array(items) => items.iter_mut().for_each(scrub_value),
        Value::String(text) => {
            let raw = text.trim();
            let is_auth = raw
                .get(..7)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("bearer "))
                || raw
                    .get(..6)
                    .is_some_and(|prefix| prefix.eq_ignore_ascii_case("basic "));
            if raw.starts_with("vault:") || is_auth {
                text.clear();
            } else if let Some((scheme, rest)) = raw.split_once("://") {
                // Treat standalone URLs as structured config, preserving paths
                // (including templates) while dropping userinfo and query strings.
                if !scheme.is_empty()
                    && scheme
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
                {
                    let without_query = rest.split(['?', '#']).next().unwrap_or(rest);
                    let boundary = without_query.find('/').unwrap_or(without_query.len());
                    let (authority, path) = without_query.split_at(boundary);
                    let host = authority.rsplit('@').next().unwrap_or(authority);
                    let hostname = host
                        .split(':')
                        .next()
                        .unwrap_or(host)
                        .trim_end_matches('.')
                        .to_ascii_lowercase();
                    // These service URLs use the path itself as a credential.
                    let sensitive_endpoint =
                        matches!(hostname.as_str(), "hooks.slack.com" | "hooks.slack-gov.com")
                            || (matches!(hostname.as_str(), "discord.com" | "discordapp.com")
                                && path.starts_with("/api/webhooks/"))
                            || (hostname == "api.telegram.org" && path.starts_with("/bot"));
                    if sensitive_endpoint {
                        text.clear();
                    } else {
                        *text = format!("{scheme}://{host}{path}");
                    }
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stripping_credentials_keeps_nonsecret_request_settings() {
        let mut config = json!({
            "url": "https://hooks.slack.com:443/services/private/path",
            "headers": {"Custom-Auth": "secret header"},
            "nested": ["Bearer example", "https://user:pass@example.org/a/{id}?custom=private"],
            "timeout": 5000,
        });
        let mut editable = json!(["timeout"]);
        scrub_config(&mut config, Some(&mut editable), "http-request");
        assert_eq!(
            config,
            json!({
                "url": "",
                "headers": {},
                "nested": ["", "https://example.org/a/{id}"],
                "timeout": 5000,
            })
        );
        assert_eq!(editable, json!(["timeout", "headers", "url"]));
    }
}
