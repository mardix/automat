//! Flow repository: CRUD operations on the database.

use automat_core::flow::Flow;
use uuid::Uuid;

use crate::StorageError;

/// Repository trait for flows.
/// Implemented for both SQLite and PostgreSQL.
#[async_trait::async_trait]
pub trait FlowRepository: crate::datastore::DatastoreRepository {
    /// Saves a flow (creates or updates).
    async fn save_flow(&self, flow: &Flow) -> Result<(), StorageError>;

    /// Gets a flow by ID.
    async fn get_flow(&self, id: Uuid) -> Result<Flow, StorageError>;

    /// Lists all flows.
    async fn list_flows(&self) -> Result<Vec<Flow>, StorageError>;

    /// Deletes a flow by ID.
    async fn delete_flow(&self, id: Uuid) -> Result<(), StorageError>;

    /// Searches flows by name (partial match).
    async fn search_flows(&self, query: &str) -> Result<Vec<Flow>, StorageError>;

    /// Saves a flow with an owner user_id.
    async fn save_flow_with_user(&self, flow: &Flow, user_id: Uuid) -> Result<(), StorageError>;

    /// Lists flows and their folder IDs for a specific user.
    async fn list_flows_by_user(
        &self,
        user_id: Uuid,
    ) -> Result<Vec<(Flow, Option<String>)>, StorageError>;

    async fn list_folders(&self, user_id: Uuid) -> Result<Vec<FlowFolder>, StorageError>;

    /// Returns None when the user already has a folder with this name.
    async fn create_folder(
        &self,
        user_id: Uuid,
        name: &str,
    ) -> Result<Option<FlowFolder>, StorageError>;

    /// Returns false when the flow or destination folder does not belong to the user.
    async fn move_flow(
        &self,
        id: Uuid,
        user_id: Uuid,
        folder_id: Option<Uuid>,
    ) -> Result<bool, StorageError>;

    async fn list_custom_http_nodes(
        &self,
        user_id: Uuid,
    ) -> Result<Vec<CustomHttpNode>, StorageError>;

    /// Returns false if the owner already has a custom node with this name.
    async fn save_custom_http_node(
        &self,
        user_id: Uuid,
        node: &CustomHttpNode,
    ) -> Result<bool, StorageError>;

    /// Imports an entire bundle or leaves the destination unchanged.
    async fn import_workflow_bundle(
        &self,
        user_id: Uuid,
        bundle: WorkflowBundleImport,
    ) -> Result<(), StorageError>;

    /// Gets a flow only if it belongs to the given user.
    async fn get_flow_for_user(&self, id: Uuid, user_id: Uuid) -> Result<Flow, StorageError>;

    /// Deletes a flow only if it belongs to the given user.
    async fn delete_flow_for_user(&self, id: Uuid, user_id: Uuid) -> Result<(), StorageError>;

    /// Returns the owner `user_id` of a flow.
    ///
    /// `Ok(None)` means the flow exists but has no recorded owner (legacy
    /// rows); `Err(FlowNotFound)` means it does not exist. Used by the public
    /// hook path to scope credential resolution to the flow's owner.
    async fn get_flow_owner(&self, id: Uuid) -> Result<Option<Uuid>, StorageError>;

    /// Deploys a flow: atomically replaces its immutable snapshot and its hook
    /// routes.
    ///
    /// Hooks execute `snapshot`, never the live (editable) flow, so editing the
    /// canvas cannot change what a published URL runs until the next deploy.
    async fn deploy_flow(
        &self,
        flow_id: Uuid,
        user_id: Uuid,
        snapshot: &Flow,
        routes: &[HookRoute],
    ) -> Result<chrono::DateTime<chrono::Utc>, StorageError>;

    /// Finds a deployed hook route matching `flow_id` + `method` + `path`.
    ///
    /// Returns the owner and the trigger node bound to the route, or `None`
    /// when the flow is not deployed for that method/path.
    async fn find_hook_route(
        &self,
        flow_id: Uuid,
        method: &str,
        path: &str,
    ) -> Result<Option<HookMatch>, StorageError>;

    /// Returns the deployed snapshot of a flow, if it is deployed.
    async fn get_deployment(&self, flow_id: Uuid) -> Result<Option<Flow>, StorageError>;

    /// Lists immutable deployments with their owners and schedule anchors.
    async fn list_deployments(&self) -> Result<Vec<FlowDeployment>, StorageError>;

    /// Removes a flow's deployment snapshot and all of its hook routes.
    async fn undeploy_flow(&self, flow_id: Uuid) -> Result<(), StorageError>;
}

#[derive(Debug, serde::Serialize, sqlx::FromRow)]
pub struct FlowFolder {
    pub id: String,
    pub name: String,
}

#[derive(Debug, serde::Serialize, sqlx::FromRow)]
pub struct CustomHttpNode {
    pub id: String,
    pub name: String,
    #[sqlx(try_from = "String")]
    #[serde(flatten)]
    pub definition: CustomHttpNodeDefinition,
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct CustomHttpNodeDefinition {
    pub config: serde_json::Value,
    pub editable_fields: Vec<String>,
}

impl TryFrom<String> for CustomHttpNodeDefinition {
    type Error = serde_json::Error;

    fn try_from(json: String) -> Result<Self, Self::Error> {
        serde_json::from_str(&json)
    }
}

pub struct WorkflowBundleImport {
    pub folders: Vec<String>,
    pub flows: Vec<(Flow, Option<String>)>,
    pub custom_nodes: Vec<CustomHttpNode>,
}

pub struct FlowDeployment {
    pub owner: Uuid,
    pub snapshot: Flow,
    pub deployed_at: chrono::DateTime<chrono::Utc>,
}

/// A matched hook route: who owns it and which trigger node it is bound to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HookMatch {
    /// Owner of the deployed flow (scopes vault access).
    pub user_id: Uuid,
    /// Canvas id of the trigger node that declared the route.
    pub node_id: String,
}

/// A single HTTP entry point a deployed flow exposes under `/hook/{flow_id}`.
#[derive(Debug, Clone)]
pub struct HookRoute {
    /// Uppercase HTTP method (e.g. `POST`).
    pub method: String,
    /// Normalized sub-path (e.g. `/` or `/branch`).
    pub path: String,
    /// Canvas id of the trigger node that declared this route.
    pub node_id: String,
    /// Canvas node type that declared this route (`webhook-trigger`).
    pub node_type: String,
}

/// User record.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct UserRecord {
    pub id: Uuid,
    pub email: String,
    pub username: String,
    pub password_hash: String,
    pub roles: Vec<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub updated_at: chrono::DateTime<chrono::Utc>,
}

/// Connection record (decrypted).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ConnectionRecord {
    pub id: Uuid,
    pub user_id: Uuid,
    pub name: String,
    pub conn_type: String,
    pub data: serde_json::Value,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub updated_at: chrono::DateTime<chrono::Utc>,
}

/// Record of a flow execution.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct ExecutionRecord {
    pub id: Uuid,
    pub flow_id: Uuid,
    pub trace_id: Uuid,
    pub status: String,
    pub started_at: chrono::DateTime<chrono::Utc>,
    pub completed_at: Option<chrono::DateTime<chrono::Utc>>,
    pub duration_ms: Option<u64>,
    pub error: Option<String>,
    pub node_logs: serde_json::Value,
}

#[derive(serde::Serialize)]
pub struct ExecutionStepRecord {
    pub node_id: Uuid,
    pub name: Option<String>,
    pub status: &'static str,
    pub duration_us: Option<u64>,
    pub error: Option<String>,
}

/// Repository trait for execution history.
#[async_trait::async_trait]
pub trait ExecutionRepository: Send + Sync {
    /// Records the start of an execution.
    async fn record_start(&self, flow_id: Uuid, trace_id: Uuid) -> Result<Uuid, StorageError>;

    /// Records the end of an execution (`completed`, `error` or `stopped`).
    /// Only a `running` execution is updated, so a late or duplicate event
    /// can't overwrite a terminal state.
    async fn record_completion(
        &self,
        execution_id: Uuid,
        status: &str,
        duration_ms: u64,
        error: Option<&str>,
    ) -> Result<(), StorageError> {
        self.record_completion_with_steps(execution_id, status, duration_ms, error, &[]).await
    }

    async fn record_completion_with_steps(
        &self,
        execution_id: Uuid,
        status: &str,
        duration_ms: u64,
        error: Option<&str>,
        steps: &[ExecutionStepRecord],
    ) -> Result<(), StorageError>;

    /// Marks executions still `running` that started before `started_before`
    /// as `stopped` with `reason`, returning how many were updated. Called at
    /// startup: those runs belonged to a previous process (crash, restart,
    /// or a dropped terminal event). Assumes one Automat process per database,
    /// which the in-memory engine and hook state already require.
    async fn interrupt_running(
        &self,
        started_before: chrono::DateTime<chrono::Utc>,
        reason: &str,
    ) -> Result<u64, StorageError>;

    /// Gets the execution history of a flow.
    async fn get_history(
        &self,
        flow_id: Uuid,
        limit: usize,
    ) -> Result<Vec<ExecutionRecord>, StorageError>;
}

/// Repository trait for users.
#[async_trait::async_trait]
pub trait UserRepository: Send + Sync {
    /// Creates a new user.
    async fn create_user(&self, user: &UserRecord) -> Result<(), StorageError>;

    /// Atomically creates the first user. Returns false once an account exists.
    async fn create_first_user(&self, user: &UserRecord) -> Result<bool, StorageError>;

    async fn has_users(&self) -> Result<bool, StorageError>;

    /// Updates the account only if the verified password hash is still current.
    async fn update_account(
        &self,
        id: Uuid,
        verified_hash: &str,
        name: Option<&str>,
        email: Option<&str>,
        password_hash: Option<&str>,
    ) -> Result<bool, StorageError>;

    /// Gets a user by ID.
    async fn get_user_by_id(&self, id: Uuid) -> Result<UserRecord, StorageError>;

    /// Gets a user by email.
    async fn get_user_by_email(&self, email: &str) -> Result<UserRecord, StorageError>;

    /// Gets a user by username.
    async fn get_user_by_username(&self, username: &str) -> Result<UserRecord, StorageError>;
}
