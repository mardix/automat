//! Transactional storage for portable workflow bundles.

use std::collections::HashMap;
use uuid::Uuid;

use crate::repository::WorkflowBundleImport;
use crate::StorageError;

// The bundle tables have the same schema on both backends. Only the flow JSON
// and timestamp bind types differ.
macro_rules! import_bundle {
    ($name:ident, $pool:ty, $encode:ident, $timestamp:expr) => {
        pub(crate) async fn $name(
            pool: &$pool,
            user_id: Uuid,
            bundle: WorkflowBundleImport,
        ) -> Result<(), StorageError> {
            let mut tx = pool.begin().await?;
            let owner = user_id.to_string();
            let mut folder_ids = HashMap::new();
            for name in bundle.folders {
                // The no-op update lets both backends return the winning row
                // if another import creates the same folder concurrently.
                let id: String = sqlx::query_scalar(
                    "INSERT INTO flow_folders (id, user_id, name) VALUES ($1, $2, $3)
                     ON CONFLICT (user_id, name) DO UPDATE SET name = excluded.name RETURNING id",
                )
                .bind(Uuid::now_v7().to_string())
                .bind(&owner)
                .bind(&name)
                .fetch_one(&mut *tx)
                .await?;
                folder_ids.insert(name, id);
            }

            let mut custom_ids = HashMap::new();
            for node in bundle.custom_nodes {
                let definition = serde_json::to_string(&node.definition)
                    .map_err(|err| StorageError::Serialization(err.to_string()))?;
                let new_id = Uuid::now_v7().to_string();
                let mut name = node.name.clone();
                for copy in 2_u32.. {
                    let (id, stored): (String, String) = sqlx::query_as(
                        "INSERT INTO custom_http_nodes (id, user_id, name, definition)
                         VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, name) DO UPDATE
                         SET name = excluded.name RETURNING id, definition",
                    )
                    .bind(&new_id)
                    .bind(&owner)
                    .bind(&name)
                    .bind(&definition)
                    .fetch_one(&mut *tx)
                    .await?;
                    if stored == definition {
                        custom_ids.insert(node.id, id);
                        break;
                    }
                    let suffix = format!(" ({copy})");
                    name = node.name.chars().take(100 - suffix.len()).collect::<String>() + &suffix;
                }
            }

            for (mut flow, folder) in bundle.flows {
                if let Some(nodes) = flow.metadata.positions.get_mut("canvas_nodes").and_then(|v| v.as_array_mut()) {
                    for node in nodes {
                        if let Some(data) = node.get_mut("data").and_then(|v| v.as_object_mut()) {
                            if let Some(old) = data.remove("customHttpNodeId") {
                                if let Some(id) = old.as_str().and_then(|id| custom_ids.get(id)) {
                                    data.insert("customHttpNodeId".into(), id.clone().into());
                                }
                            }
                        }
                    }
                }

                let data = serde_json::$encode(&flow)
                    .map_err(|err| StorageError::Serialization(err.to_string()))?;
                let timestamp = ($timestamp)(flow.created_at);
                sqlx::query(
                    "INSERT INTO flows (id, name, description, version, data, status, user_id, created_at, updated_at, folder_id)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9)",
                )
                .bind(flow.id.to_string())
                .bind(&flow.name)
                .bind(&flow.description)
                .bind(&flow.version)
                .bind(data)
                .bind(flow.status.to_string())
                .bind(&owner)
                .bind(timestamp)
                .bind(folder.as_ref().and_then(|name| folder_ids.get(name)))
                .execute(&mut *tx)
                .await?;
            }
            tx.commit().await?;
            Ok(())
        }
    };
}

import_bundle!(
    sqlite,
    sqlx::SqlitePool,
    to_string,
    |time: chrono::DateTime<chrono::Utc>| time.to_rfc3339()
);
import_bundle!(
    postgres,
    sqlx::PgPool,
    to_value,
    |time: chrono::DateTime<chrono::Utc>| time
);
