//! PostgreSQL implementation of the storage repositories.

use sqlx::postgres::{PgPool, PgPoolOptions};
use uuid::Uuid;

use automat_core::flow::Flow;

use crate::repository::{
    CustomHttpNode, ExecutionRecord, ExecutionRepository, ExecutionStepRecord, FlowDeployment, FlowFolder, FlowRepository,
    HookMatch, HookRoute, UserRecord, UserRepository,
};
use crate::StorageError;

/// PostgreSQL-backed storage for flows and executions.
#[derive(Clone)]
pub struct PgStorage {
    pool: PgPool,
}

impl PgStorage {
    /// Creates a new PostgreSQL storage.
    /// Example URL: `postgres://user:pass@localhost:5432/automat`
    pub async fn new(database_url: &str) -> Result<Self, StorageError> {
        let pool = PgPoolOptions::new()
            .max_connections(10)
            .connect(database_url)
            .await
            .map_err(|e| {
                StorageError::Database(format!("Failed to connect to PostgreSQL: {}", e))
            })?;

        Ok(Self { pool })
    }

    /// Returns a reference to the underlying connection pool.
    pub fn pool(&self) -> &PgPool {
        &self.pool
    }

    /// Runs migrations on this pool.
    pub async fn migrate(&self) -> Result<(), StorageError> {
        crate::migration::run_pg_migrations(&self.pool).await
    }
}

#[async_trait::async_trait]
impl FlowRepository for PgStorage {
    async fn save_flow(&self, flow: &Flow) -> Result<(), StorageError> {
        let id = flow.id.to_string();
        let data =
            serde_json::to_value(flow).map_err(|e| StorageError::Serialization(e.to_string()))?;
        let status = flow.status.to_string();

        sqlx::query(
            r#"
            INSERT INTO flows (id, name, description, version, data, status, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
            ON CONFLICT(id) DO UPDATE SET
                name = EXCLUDED.name,
                description = EXCLUDED.description,
                version = EXCLUDED.version,
                data = EXCLUDED.data,
                status = EXCLUDED.status,
                updated_at = NOW()
            "#,
        )
        .bind(&id)
        .bind(&flow.name)
        .bind(&flow.description)
        .bind(&flow.version)
        .bind(&data)
        .bind(&status)
        .bind(flow.created_at)
        .execute(&self.pool)
        .await?;

        tracing::debug!(flow_id = %id, "Flow saved to PostgreSQL");
        Ok(())
    }

    async fn get_flow(&self, id: Uuid) -> Result<Flow, StorageError> {
        let id_str = id.to_string();

        let row: (serde_json::Value,) = sqlx::query_as("SELECT data FROM flows WHERE id = $1")
            .bind(&id_str)
            .fetch_optional(&self.pool)
            .await?
            .ok_or(StorageError::FlowNotFound(id))?;

        let flow: Flow = serde_json::from_value(row.0)
            .map_err(|e| StorageError::Serialization(e.to_string()))?;

        Ok(flow)
    }

    async fn list_flows(&self) -> Result<Vec<Flow>, StorageError> {
        let rows: Vec<(serde_json::Value,)> =
            sqlx::query_as("SELECT data FROM flows ORDER BY updated_at DESC")
                .fetch_all(&self.pool)
                .await?;

        let mut flows = Vec::with_capacity(rows.len());
        for (data,) in rows {
            let flow: Flow = serde_json::from_value(data)
                .map_err(|e| StorageError::Serialization(e.to_string()))?;
            flows.push(flow);
        }

        Ok(flows)
    }

    async fn delete_flow(&self, id: Uuid) -> Result<(), StorageError> {
        let id_str = id.to_string();

        let result = sqlx::query("DELETE FROM flows WHERE id = $1")
            .bind(&id_str)
            .execute(&self.pool)
            .await?;

        if result.rows_affected() == 0 {
            return Err(StorageError::FlowNotFound(id));
        }

        self.undeploy_flow(id).await?;

        tracing::debug!(flow_id = %id, "Flow deleted from PostgreSQL");
        Ok(())
    }

    async fn search_flows(&self, query: &str) -> Result<Vec<Flow>, StorageError> {
        let pattern = format!("%{}%", query);

        let rows: Vec<(serde_json::Value,)> =
            sqlx::query_as("SELECT data FROM flows WHERE name ILIKE $1 ORDER BY updated_at DESC")
                .bind(&pattern)
                .fetch_all(&self.pool)
                .await?;

        let mut flows = Vec::with_capacity(rows.len());
        for (data,) in rows {
            let flow: Flow = serde_json::from_value(data)
                .map_err(|e| StorageError::Serialization(e.to_string()))?;
            flows.push(flow);
        }

        Ok(flows)
    }

    async fn save_flow_with_user(&self, flow: &Flow, user_id: Uuid) -> Result<(), StorageError> {
        let id = flow.id.to_string();
        let user_id_str = user_id.to_string();
        let data =
            serde_json::to_value(flow).map_err(|e| StorageError::Serialization(e.to_string()))?;
        let status = flow.status.to_string();

        sqlx::query(
            r#"
            INSERT INTO flows (id, name, description, version, data, status, user_id, created_at, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
            ON CONFLICT(id) DO UPDATE SET
                name = EXCLUDED.name,
                description = EXCLUDED.description,
                version = EXCLUDED.version,
                data = EXCLUDED.data,
                status = EXCLUDED.status,
                updated_at = NOW()
            "#,
        )
        .bind(&id)
        .bind(&flow.name)
        .bind(&flow.description)
        .bind(&flow.version)
        .bind(&data)
        .bind(&status)
        .bind(&user_id_str)
        .bind(flow.created_at)
        .execute(&self.pool)
        .await?;

        tracing::debug!(flow_id = %id, user_id = %user_id, "Flow saved with user");
        Ok(())
    }

    async fn list_flows_by_user(
        &self,
        user_id: Uuid,
    ) -> Result<Vec<(Flow, Option<String>)>, StorageError> {
        let user_id_str = user_id.to_string();

        let rows: Vec<(serde_json::Value, Option<String>)> = sqlx::query_as(
            "SELECT data, folder_id FROM flows WHERE user_id = $1 ORDER BY updated_at DESC",
        )
        .bind(&user_id_str)
        .fetch_all(&self.pool)
        .await?;

        let mut flows = Vec::with_capacity(rows.len());
        for (data, folder_id) in rows {
            let flow: Flow = serde_json::from_value(data)
                .map_err(|e| StorageError::Serialization(e.to_string()))?;
            flows.push((flow, folder_id));
        }

        Ok(flows)
    }

    async fn list_folders(&self, user_id: Uuid) -> Result<Vec<FlowFolder>, StorageError> {
        Ok(sqlx::query_as(
            "SELECT id, name FROM flow_folders WHERE user_id = $1 ORDER BY lower(name), name",
        )
        .bind(user_id.to_string())
        .fetch_all(&self.pool)
        .await?)
    }

    async fn create_folder(
        &self,
        user_id: Uuid,
        name: &str,
    ) -> Result<Option<FlowFolder>, StorageError> {
        Ok(sqlx::query_as(
            "INSERT INTO flow_folders (id, user_id, name) VALUES ($1, $2, $3)
             ON CONFLICT (user_id, name) DO NOTHING RETURNING id, name",
        )
        .bind(Uuid::now_v7().to_string())
        .bind(user_id.to_string())
        .bind(name)
        .fetch_optional(&self.pool)
        .await?)
    }

    async fn move_flow(
        &self,
        id: Uuid,
        user_id: Uuid,
        folder_id: Option<Uuid>,
    ) -> Result<bool, StorageError> {
        let result = sqlx::query(
            "UPDATE flows SET folder_id = $1
             WHERE id = $2 AND user_id = $3
               AND ($1 IS NULL OR EXISTS (
                    SELECT 1 FROM flow_folders WHERE id = $1 AND user_id = $3
               ))",
        )
        .bind(folder_id.map(|folder| folder.to_string()))
        .bind(id.to_string())
        .bind(user_id.to_string())
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() == 1)
    }

    async fn list_custom_http_nodes(
        &self,
        user_id: Uuid,
    ) -> Result<Vec<CustomHttpNode>, StorageError> {
        Ok(sqlx::query_as(
            "SELECT id, name, definition FROM custom_http_nodes WHERE user_id = $1 ORDER BY lower(name), name",
        )
        .bind(user_id.to_string())
        .fetch_all(&self.pool)
        .await?)
    }

    async fn save_custom_http_node(
        &self,
        user_id: Uuid,
        node: &CustomHttpNode,
    ) -> Result<bool, StorageError> {
        let definition = serde_json::to_string(&node.definition)
            .map_err(|e| StorageError::Serialization(e.to_string()))?;
        let result = sqlx::query(
            "INSERT INTO custom_http_nodes (id, user_id, name, definition) VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id, name) DO NOTHING",
        )
        .bind(&node.id)
        .bind(user_id.to_string())
        .bind(&node.name)
        .bind(definition)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected() == 1)
    }

    async fn import_workflow_bundle(
        &self,
        user_id: Uuid,
        bundle: crate::repository::WorkflowBundleImport,
    ) -> Result<(), StorageError> {
        crate::workflow_import::postgres(&self.pool, user_id, bundle).await
    }

    async fn get_flow_for_user(&self, id: Uuid, user_id: Uuid) -> Result<Flow, StorageError> {
        let id_str = id.to_string();
        let user_id_str = user_id.to_string();

        let row: (serde_json::Value,) =
            sqlx::query_as("SELECT data FROM flows WHERE id = $1 AND user_id = $2")
                .bind(&id_str)
                .bind(&user_id_str)
                .fetch_optional(&self.pool)
                .await?
                .ok_or(StorageError::FlowNotFound(id))?;

        let flow: Flow = serde_json::from_value(row.0)
            .map_err(|e| StorageError::Serialization(e.to_string()))?;

        Ok(flow)
    }

    async fn delete_flow_for_user(&self, id: Uuid, user_id: Uuid) -> Result<(), StorageError> {
        let id_str = id.to_string();
        let user_id_str = user_id.to_string();

        let result = sqlx::query("DELETE FROM flows WHERE id = $1 AND user_id = $2")
            .bind(&id_str)
            .bind(&user_id_str)
            .execute(&self.pool)
            .await?;

        if result.rows_affected() == 0 {
            return Err(StorageError::FlowNotFound(id));
        }

        self.undeploy_flow(id).await?;

        tracing::debug!(flow_id = %id, user_id = %user_id, "Flow deleted");
        Ok(())
    }

    async fn get_flow_owner(&self, id: Uuid) -> Result<Option<Uuid>, StorageError> {
        let id_str = id.to_string();

        let row: (Option<String>,) = sqlx::query_as("SELECT user_id FROM flows WHERE id = $1")
            .bind(&id_str)
            .fetch_optional(&self.pool)
            .await?
            .ok_or(StorageError::FlowNotFound(id))?;

        match row.0 {
            Some(uid) => Ok(Some(
                Uuid::parse_str(&uid).map_err(|e| StorageError::Serialization(e.to_string()))?,
            )),
            None => Ok(None),
        }
    }

    async fn deploy_flow(
        &self,
        flow_id: Uuid,
        user_id: Uuid,
        snapshot: &Flow,
        routes: &[HookRoute],
    ) -> Result<chrono::DateTime<chrono::Utc>, StorageError> {
        let flow_id_str = flow_id.to_string();
        let user_id_str = user_id.to_string();
        let snapshot_json = serde_json::to_value(snapshot)
            .map_err(|e| StorageError::Serialization(e.to_string()))?;

        // Snapshot and routes change together or not at all.
        let mut tx = self.pool.begin().await?;

        sqlx::query("DELETE FROM hook_routes WHERE flow_id = $1")
            .bind(&flow_id_str)
            .execute(&mut *tx)
            .await?;

        let deployed_at = sqlx::query_scalar(
            r#"INSERT INTO flow_deployments (flow_id, user_id, snapshot, deployed_at)
               VALUES ($1, $2, $3, NOW())
               ON CONFLICT(flow_id) DO UPDATE SET
                   user_id = EXCLUDED.user_id,
                   snapshot = EXCLUDED.snapshot,
                   deployed_at = EXCLUDED.deployed_at
               RETURNING deployed_at"#,
        )
        .bind(&flow_id_str)
        .bind(&user_id_str)
        .bind(&snapshot_json)
        .fetch_one(&mut *tx)
        .await?;

        for route in routes {
            sqlx::query(
                r#"INSERT INTO hook_routes (flow_id, user_id, method, path, node_id, node_type, created_at)
                   VALUES ($1, $2, $3, $4, $5, $6, NOW())"#,
            )
            .bind(&flow_id_str)
            .bind(&user_id_str)
            .bind(&route.method)
            .bind(&route.path)
            .bind(&route.node_id)
            .bind(&route.node_type)
            .execute(&mut *tx)
            .await?;
        }

        tx.commit().await?;
        Ok(deployed_at)
    }

    async fn find_hook_route(
        &self,
        flow_id: Uuid,
        method: &str,
        path: &str,
    ) -> Result<Option<HookMatch>, StorageError> {
        let row: Option<(String, String)> = sqlx::query_as(
            "SELECT user_id, node_id FROM hook_routes WHERE flow_id = $1 AND method = $2 AND path = $3",
        )
        .bind(flow_id.to_string())
        .bind(method)
        .bind(path)
        .fetch_optional(&self.pool)
        .await?;

        match row {
            Some((uid, node_id)) => Ok(Some(HookMatch {
                user_id: Uuid::parse_str(&uid)
                    .map_err(|e| StorageError::Serialization(e.to_string()))?,
                node_id,
            })),
            None => Ok(None),
        }
    }

    async fn get_deployment(&self, flow_id: Uuid) -> Result<Option<Flow>, StorageError> {
        let row: Option<(serde_json::Value,)> =
            sqlx::query_as("SELECT snapshot FROM flow_deployments WHERE flow_id = $1")
                .bind(flow_id.to_string())
                .fetch_optional(&self.pool)
                .await?;

        row.map(|(json,)| {
            serde_json::from_value(json).map_err(|e| StorageError::Serialization(e.to_string()))
        })
        .transpose()
    }

    async fn list_deployments(&self) -> Result<Vec<FlowDeployment>, StorageError> {
        let rows: Vec<(String, String, chrono::DateTime<chrono::Utc>)> = sqlx::query_as(
            "SELECT d.user_id, CAST(d.snapshot AS TEXT), d.deployed_at FROM flow_deployments d
             JOIN flows f ON f.id = d.flow_id AND f.user_id = d.user_id",
        )
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter()
            .map(|(owner, snapshot, deployed_at)| {
                let owner = Uuid::parse_str(&owner)
                    .map_err(|e| StorageError::Serialization(e.to_string()))?;
                let flow = serde_json::from_str(&snapshot)
                    .map_err(|e| StorageError::Serialization(e.to_string()))?;
                Ok(FlowDeployment {
                    owner,
                    snapshot: flow,
                    deployed_at,
                })
            })
            .collect()
    }

    async fn undeploy_flow(&self, flow_id: Uuid) -> Result<(), StorageError> {
        let flow_id_str = flow_id.to_string();
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM hook_routes WHERE flow_id = $1")
            .bind(&flow_id_str)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM flow_deployments WHERE flow_id = $1")
            .bind(&flow_id_str)
            .execute(&mut *tx)
            .await?;
        tx.commit().await?;
        Ok(())
    }
}

#[async_trait::async_trait]
impl ExecutionRepository for PgStorage {
    async fn record_start(&self, flow_id: Uuid, trace_id: Uuid) -> Result<Uuid, StorageError> {
        let id = Uuid::now_v7();
        let id_str = id.to_string();
        let flow_id_str = flow_id.to_string();
        let trace_id_str = trace_id.to_string();

        sqlx::query(
            r#"
            INSERT INTO executions (id, flow_id, trace_id, status, started_at, node_logs)
            VALUES ($1, $2, $3, 'running', NOW(), '{}')
            "#,
        )
        .bind(&id_str)
        .bind(&flow_id_str)
        .bind(&trace_id_str)
        .execute(&self.pool)
        .await?;

        Ok(id)
    }

    async fn record_completion_with_steps(
        &self,
        execution_id: Uuid,
        status: &str,
        duration_ms: u64,
        error: Option<&str>,
        steps: &[ExecutionStepRecord],
    ) -> Result<(), StorageError> {
        let id_str = execution_id.to_string();
        let dur = duration_ms as i64;

        let node_logs = serde_json::to_value(steps)
            .map_err(|error| StorageError::Serialization(error.to_string()))?;

        sqlx::query(
            r#"
            UPDATE executions
            SET status = $1, completed_at = NOW(), duration_ms = $2, error = $3, node_logs = $4
            WHERE id = $5 AND status = 'running'
            "#,
        )
        .bind(status)
        .bind(dur)
        .bind(error)
        .bind(node_logs)
        .bind(&id_str)
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    async fn interrupt_running(
        &self,
        started_before: chrono::DateTime<chrono::Utc>,
        reason: &str,
    ) -> Result<u64, StorageError> {
        let result = sqlx::query(
            r#"
            UPDATE executions
            SET status = 'stopped', completed_at = NOW(), error = $1
            WHERE status = 'running' AND started_at < $2
            "#,
        )
        .bind(reason)
        .bind(started_before)
        .execute(&self.pool)
        .await?;
        Ok(result.rows_affected())
    }

    async fn get_history(
        &self,
        flow_id: Uuid,
        limit: usize,
    ) -> Result<Vec<ExecutionRecord>, StorageError> {
        let flow_id_str = flow_id.to_string();
        let limit_i64 = limit as i64;

        let rows: Vec<(String, String, String, String, chrono::DateTime<chrono::Utc>, Option<chrono::DateTime<chrono::Utc>>, Option<i64>, Option<String>, serde_json::Value)> =
            sqlx::query_as(
                r#"
                SELECT id, flow_id, trace_id, status, started_at, completed_at, duration_ms, error, node_logs
                FROM executions
                WHERE flow_id = $1
                ORDER BY started_at DESC
                LIMIT $2
                "#,
            )
            .bind(&flow_id_str)
            .bind(limit_i64)
            .fetch_all(&self.pool)
            .await?;

        let mut records = Vec::with_capacity(rows.len());
        for row in rows {
            let record = ExecutionRecord {
                id: Uuid::parse_str(&row.0)
                    .map_err(|e| StorageError::Serialization(e.to_string()))?,
                flow_id: Uuid::parse_str(&row.1)
                    .map_err(|e| StorageError::Serialization(e.to_string()))?,
                trace_id: Uuid::parse_str(&row.2)
                    .map_err(|e| StorageError::Serialization(e.to_string()))?,
                status: row.3.clone(),
                started_at: row.4,
                completed_at: row.5,
                duration_ms: row.6.map(|v| v as u64),
                error: row.7.clone(),
                node_logs: row.8.clone(),
            };
            records.push(record);
        }

        Ok(records)
    }
}

impl PgStorage {
    async fn insert_user(&self, user: &UserRecord, first_only: bool) -> Result<bool, StorageError> {
        let mut tx = self.pool.begin().await?;
        if first_only {
            // Serialize bootstrap checks with other bootstrap and normal inserts.
            sqlx::query("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
                .execute(&mut *tx)
                .await?;
        }
        let result = sqlx::query(
            r#"INSERT INTO users (id, email, username, password_hash, roles, created_at, updated_at)
               SELECT $1::text, $2::text, $3::text, $4::text, $5::text, $6::timestamptz, $7::timestamptz
               WHERE NOT $8::boolean OR NOT EXISTS (SELECT 1 FROM users)"#,
        )
        .bind(user.id.to_string())
        .bind(&user.email)
        .bind(&user.username)
        .bind(&user.password_hash)
        .bind(user.roles.join(","))
        .bind(user.created_at)
        .bind(user.updated_at)
        .bind(first_only)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;

        Ok(result.rows_affected() == 1)
    }
}

#[async_trait::async_trait]
impl UserRepository for PgStorage {
    async fn create_user(&self, user: &UserRecord) -> Result<(), StorageError> {
        self.insert_user(user, false).await?;
        Ok(())
    }

    async fn create_first_user(&self, user: &UserRecord) -> Result<bool, StorageError> {
        self.insert_user(user, true).await
    }

    async fn has_users(&self) -> Result<bool, StorageError> {
        Ok(sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM users)")
            .fetch_one(&self.pool)
            .await?)
    }

    async fn update_account(
        &self,
        id: Uuid,
        verified_hash: &str,
        name: Option<&str>,
        email: Option<&str>,
        password_hash: Option<&str>,
    ) -> Result<bool, StorageError> {
        let result = sqlx::query(
            "UPDATE users SET username = COALESCE($1, username), email = COALESCE($2, email),
             password_hash = COALESCE($3, password_hash), updated_at = $4
             WHERE id = $5 AND password_hash = $6",
        )
        .bind(name)
        .bind(email)
        .bind(password_hash)
        .bind(chrono::Utc::now())
        .bind(id.to_string())
        .bind(verified_hash)
        .execute(&self.pool)
        .await
        .map_err(|error| match &error {
            sqlx::Error::Database(db) if db.is_unique_violation() => StorageError::AccountConflict,
            _ => StorageError::from(error),
        })?;
        Ok(result.rows_affected() == 1)
    }

    async fn get_user_by_id(&self, id: Uuid) -> Result<UserRecord, StorageError> {
        let row: (String, String, String, String, String, chrono::DateTime<chrono::Utc>, chrono::DateTime<chrono::Utc>) =
            sqlx::query_as("SELECT id, email, username, password_hash, roles, created_at, updated_at FROM users WHERE id = $1")
                .bind(id.to_string())
                .fetch_optional(&self.pool)
                .await?
                .ok_or(StorageError::UserNotFound(id.to_string()))?;

        Ok(UserRecord {
            id: Uuid::parse_str(&row.0).map_err(|e| StorageError::Serialization(e.to_string()))?,
            email: row.1,
            username: row.2,
            password_hash: row.3,
            roles: row
                .4
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
            created_at: row.5,
            updated_at: row.6,
        })
    }

    async fn get_user_by_email(&self, email: &str) -> Result<UserRecord, StorageError> {
        let row: (String, String, String, String, String, chrono::DateTime<chrono::Utc>, chrono::DateTime<chrono::Utc>) =
            sqlx::query_as("SELECT id, email, username, password_hash, roles, created_at, updated_at FROM users WHERE email = $1")
                .bind(email)
                .fetch_optional(&self.pool)
                .await?
                .ok_or(StorageError::UserNotFound(email.to_string()))?;

        Ok(UserRecord {
            id: Uuid::parse_str(&row.0).map_err(|e| StorageError::Serialization(e.to_string()))?,
            email: row.1,
            username: row.2,
            password_hash: row.3,
            roles: row
                .4
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
            created_at: row.5,
            updated_at: row.6,
        })
    }

    async fn get_user_by_username(&self, username: &str) -> Result<UserRecord, StorageError> {
        let row: (String, String, String, String, String, chrono::DateTime<chrono::Utc>, chrono::DateTime<chrono::Utc>) =
            sqlx::query_as("SELECT id, email, username, password_hash, roles, created_at, updated_at FROM users WHERE username = $1")
                .bind(username)
                .fetch_optional(&self.pool)
                .await?
                .ok_or(StorageError::UserNotFound(username.to_string()))?;

        Ok(UserRecord {
            id: Uuid::parse_str(&row.0).map_err(|e| StorageError::Serialization(e.to_string()))?,
            email: row.1,
            username: row.2,
            password_hash: row.3,
            roles: row
                .4
                .split(',')
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .collect(),
            created_at: row.5,
            updated_at: row.6,
        })
    }
}
