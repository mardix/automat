//! Emits the configured payload and schedule metadata when its branch runs.

use crate::engine::NodeExecutor;
use crate::message::FlowMessage;
use crate::node_factory;
use crate::{Z8Error, Z8Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum IntervalUnit {
    Minutes,
    Hours,
}

impl IntervalUnit {
    pub fn seconds(self, amount: u32) -> i64 {
        i64::from(amount)
            * match self {
                Self::Minutes => 60,
                Self::Hours => 3600,
            }
    }
}

pub enum Schedule {
    Cron {
        expression: String,
        timezone: String,
    },
    Interval {
        every: u32,
        unit: IntervalUnit,
    },
}

impl Schedule {
    pub fn from_config(config: &Value) -> Z8Result<Self> {
        match config.get("scheduleMode") {
            None => Self::custom_cron(config),
            Some(Value::String(mode)) if mode == "cron" => Self::custom_cron(config),
            Some(Value::String(mode)) if mode == "interval" => {
                let every = config["interval"]
                    .as_u64()
                    .and_then(|value| u32::try_from(value).ok())
                    .filter(|value| *value > 0)
                    .ok_or_else(|| {
                        Z8Error::Internal("Enter a positive whole number for the interval.".into())
                    })?;
                let unit =
                    serde_json::from_value(config["intervalUnit"].clone()).map_err(|_| {
                        Z8Error::Internal("Choose minutes or hours for the interval.".into())
                    })?;
                Ok(Self::Interval { every, unit })
            }
            _ => Err(Z8Error::Internal("Choose Interval or Custom cron.".into())),
        }
    }

    fn custom_cron(config: &Value) -> Z8Result<Self> {
        let expression = config["cron"].as_str().unwrap_or("0 * * * *");
        if expression.split_whitespace().count() != 5 {
            return Err(Z8Error::Internal(
                "Cron Trigger needs five fields: minute, hour, day of month, month, day of week."
                    .into(),
            ));
        }
        Ok(Self::Cron {
            expression: expression.into(),
            timezone: config["timezone"].as_str().unwrap_or("UTC").into(),
        })
    }
}

pub struct CronTriggerNode {
    schedule: Option<Schedule>,
    payload: Value,
}

#[async_trait::async_trait]
impl NodeExecutor for CronTriggerNode {
    async fn process(&self, msg: FlowMessage) -> Z8Result<Vec<FlowMessage>> {
        let schedule = self
            .schedule
            .as_ref()
            .ok_or_else(|| Z8Error::Internal("Cron Trigger has no schedule.".into()))?;
        let timestamp = msg
            .payload
            .get("scheduled_at")
            .and_then(Value::as_str)
            .map(str::to_owned)
            .unwrap_or_else(|| chrono::Utc::now().to_rfc3339());
        let output = match schedule {
            Schedule::Cron {
                expression,
                timezone,
            } => json!({
                "trigger": "cron",
                "scheduleMode": "cron",
                "cron": expression,
                "timezone": timezone,
                "timestamp": timestamp,
                "payload": self.payload,
            }),
            Schedule::Interval { every, unit } => json!({
                "trigger": "cron",
                "scheduleMode": "interval",
                "interval": every,
                "intervalUnit": unit,
                "timestamp": timestamp,
                "payload": self.payload,
            }),
        };
        Ok(vec![msg.derive(msg.source_node, "output", output)])
    }

    async fn configure(&mut self, config: Value) -> Z8Result<()> {
        self.schedule = Some(Schedule::from_config(&config)?);
        self.payload = config.get("payload").cloned().unwrap_or_else(|| json!({}));
        Ok(())
    }

    async fn validate(&self) -> Z8Result<()> {
        if self.schedule.is_none() {
            return Err(Z8Error::Internal("Cron Trigger has no schedule.".into()));
        }
        Ok(())
    }

    fn node_type(&self) -> &str {
        "cron-trigger"
    }
}

node_factory!(CronTriggerNodeFactory, CronTriggerNode, "cron-trigger", {
    schedule: None,
    payload: json!({}),
});
