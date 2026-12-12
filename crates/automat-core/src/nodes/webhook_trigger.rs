//! Receives authenticated HTTP requests from the server's webhook handler.

use crate::engine::NodeExecutor;
use crate::message::FlowMessage;
use crate::node_factory;
use crate::Z8Result;
use serde_json::{json, Value};

pub struct WebhookTriggerNode {}

#[async_trait::async_trait]
impl NodeExecutor for WebhookTriggerNode {
    async fn process(&self, msg: FlowMessage) -> Z8Result<Vec<FlowMessage>> {
        let payload = json!({ "req": msg.payload });
        Ok(vec![msg.derive(msg.source_node, "output", payload)])
    }

    async fn configure(&mut self, _config: Value) -> Z8Result<()> {
        Ok(())
    }

    async fn validate(&self) -> Z8Result<()> {
        Ok(())
    }

    fn node_type(&self) -> &str {
        "webhook-trigger"
    }
}

node_factory!(
    WebhookTriggerNodeFactory,
    WebhookTriggerNode,
    "webhook-trigger",
    {}
);
