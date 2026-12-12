//! Application shared state.

use automat_core::engine::FlowEngine;
use automat_core::nodes::http_out::{self, WebhookResponders};
use automat_storage::credential_vault::CredentialVault;
use automat_storage::repository::{ExecutionRepository, FlowRepository, UserRepository};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::RwLock;

/// Global application state, shared between handlers.
pub struct AppState {
    /// Flow engine.
    pub engine: FlowEngine,
    /// Storage backend (SQLite or PostgreSQL).
    pub storage: Arc<dyn FlowRepository>,
    /// User storage backend for authentication.
    pub user_storage: Arc<dyn UserRepository>,
    /// Execution-history storage (records flow runs).
    pub executions: Arc<dyn ExecutionRepository>,
    /// Credential vault for storing encrypted secrets.
    pub vault: Arc<dyn CredentialVault>,
    /// Secret for signing JWT tokens.
    pub jwt_secret: String,
    /// Whether additional users can register after the first account.
    pub allow_signup: bool,
    /// Server port.
    pub port: u16,
    /// Hook response channels keyed by trace_id.
    pub webhook_responders: WebhookResponders,
    /// Body, concurrency and time limits for public hooks (A-06).
    pub hook_limits: crate::hook_limits::HookLimits,
    pub(crate) cron: crate::cron::Schedules,
    /// WASM plugins registered with the engine, listed in the editor.
    plugin_nodes: std::sync::RwLock<Vec<automat_runtime::PluginManifest>>,
}

impl AppState {
    pub fn new(
        storage: Arc<dyn FlowRepository>,
        user_storage: Arc<dyn UserRepository>,
        executions: Arc<dyn ExecutionRepository>,
        vault: Arc<dyn CredentialVault>,
        jwt_secret: String,
        port: u16,
    ) -> Self {
        let responders: WebhookResponders = Arc::new(RwLock::new(HashMap::new()));
        // Initialize the global responder map so http-out nodes can access it
        http_out::init_webhook_responders(Arc::clone(&responders));

        let engine = FlowEngine::new();

        // Persist execution history: a background task subscribes to engine
        // events and records each run's start/completion (FUNC-008). It covers
        // every trigger source (API and hooks) since all execution flows
        // through the same event stream.
        crate::execution_recorder::spawn(engine.subscribe_events(), Arc::clone(&executions));

        Self {
            engine,
            storage,
            user_storage,
            executions,
            vault,
            jwt_secret,
            allow_signup: automat_core::config::var("Z8_ALLOW_SIGNUP").is_ok_and(|value| {
                value.trim() == "1" || value.trim().eq_ignore_ascii_case("true")
            }),
            port,
            webhook_responders: responders,
            hook_limits: crate::hook_limits::HookLimits::from_env(),
            cron: Default::default(),
            plugin_nodes: std::sync::RwLock::new(Vec::new()),
        }
    }

    /// Restores and starts cron dispatch after the node registry is ready.
    pub async fn start_cron(self: &Arc<Self>) -> Result<(), automat_storage::StorageError> {
        crate::cron::start(self).await
    }

    pub async fn register_datastore_node(&self) {
        self.engine
            .register_node_type(Arc::new(crate::datastore::Factory(self.storage.clone())))
            .await;
    }

    /// Records the plugins registered with the engine at startup.
    pub fn set_plugin_nodes(&self, plugins: Vec<automat_runtime::PluginManifest>) {
        *self.plugin_nodes.write().unwrap_or_else(|e| e.into_inner()) = plugins;
    }

    /// Plugins registered with the engine.
    pub fn plugin_nodes(&self) -> Vec<automat_runtime::PluginManifest> {
        self.plugin_nodes
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }
}
