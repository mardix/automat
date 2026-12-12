//! Schedule dispatch for persisted workflow deployments.

use std::collections::HashMap;
use std::sync::{Arc, Weak};
use std::time::Duration;

use automat_core::flow::Flow;
use automat_core::message::FlowMessage;
use automat_core::nodes::cron_trigger::Schedule;
use automat_storage::StorageError;
use chrono::{DateTime, TimeDelta, Utc};
use chrono_tz::Tz;
use croner::Cron;
use tokio::sync::Mutex;
use tracing::warn;
use uuid::Uuid;

use crate::error::ApiError;
use crate::routes::{canvas_to_flow, restrict_to_trigger};
use crate::state::AppState;

const NODE_TYPE: &str = "cron-trigger";

pub(crate) type Schedules = Mutex<HashMap<Uuid, Deployment>>;

pub(crate) struct Trigger {
    id: Uuid,
    timing: Timing,
    active_trace: Option<Uuid>,
}

enum Timing {
    Cron { cron: Cron, timezone: Tz },
    Interval { seconds: i64 },
}

impl Timing {
    fn due_at(
        &self,
        deployed_at: DateTime<Utc>,
        last_checked: DateTime<Utc>,
        now: DateTime<Utc>,
        minute: DateTime<Utc>,
    ) -> Result<Option<DateTime<Utc>>, croner::errors::CronError> {
        match self {
            Self::Cron { cron, timezone } if minute > last_checked => cron
                .is_time_matching(&minute.with_timezone(timezone))
                .map(|matches| matches.then_some(minute)),
            Self::Cron { .. } => Ok(None),
            Self::Interval { seconds } => {
                let periods = now.signed_duration_since(deployed_at).num_seconds() / seconds;
                let due = deployed_at + TimeDelta::seconds(periods * seconds);
                Ok((periods > 0 && due > last_checked).then_some(due))
            }
        }
    }
}

pub(crate) struct Deployment {
    snapshot: Arc<Flow>,
    owner: Uuid,
    triggers: Vec<Trigger>,
    deployed_at: DateTime<Utc>,
    last_checked: DateTime<Utc>,
}

impl Deployment {
    pub(crate) fn new(
        snapshot: Flow,
        owner: Uuid,
        deployed_at: DateTime<Utc>,
        triggers: Vec<Trigger>,
    ) -> Self {
        Self {
            snapshot: Arc::new(snapshot),
            owner,
            triggers,
            deployed_at,
            last_checked: deployed_at,
        }
    }

    pub(crate) fn keep_active_runs(&mut self, previous: &Self) {
        for trigger in &mut self.triggers {
            trigger.active_trace = previous
                .triggers
                .iter()
                .find(|old| old.id == trigger.id)
                .and_then(|old| old.active_trace);
        }
    }
}

pub(crate) fn collect(flow: &Flow) -> Result<Vec<Trigger>, ApiError> {
    flow.nodes
        .iter()
        .filter(|node| node.node_type.0 == NODE_TYPE)
        .map(|node| {
            if flow.edges.iter().any(|edge| edge.to_node == node.id) {
                return Err(ApiError::bad_request(
                    "Cron Trigger must start a workflow branch.",
                ));
            }
            let schedule = Schedule::from_config(&node.config)
                .map_err(|error| ApiError::bad_request(error.to_string()))?;
            let timing = match schedule {
                Schedule::Cron {
                    expression,
                    timezone,
                } => {
                    let cron = expression.parse::<Cron>().map_err(|e| {
                        ApiError::bad_request(format!("Invalid cron expression: {e}"))
                    })?;
                    let zone = timezone.parse::<Tz>().map_err(|_| {
                        ApiError::bad_request(format!("Invalid cron time zone: {timezone}"))
                    })?;
                    cron.find_next_occurrence(&Utc::now().with_timezone(&zone), false)
                        .map_err(|_| {
                            ApiError::bad_request("Cron expression has no upcoming occurrence.")
                        })?;
                    Timing::Cron {
                        cron,
                        timezone: zone,
                    }
                }
                Schedule::Interval { every, unit } => Timing::Interval {
                    seconds: unit.seconds(every),
                },
            };
            Ok(Trigger {
                id: node.id,
                timing,
                active_trace: None,
            })
        })
        .collect()
}

pub(crate) async fn start(state: &Arc<AppState>) -> Result<(), StorageError> {
    let deployments = state.storage.list_deployments().await?;
    let mut schedules = state.cron.lock().await;
    for deployment in deployments {
        let snapshot = deployment.snapshot;
        let owner = deployment.owner;
        let has_cron = snapshot
            .metadata
            .positions
            .get("canvas_nodes")
            .and_then(|nodes| nodes.as_array())
            .is_some_and(|nodes| {
                nodes.iter().any(|node| {
                    let data = &node["data"];
                    data["type"].as_str().or_else(|| data["nodeType"].as_str()) == Some(NODE_TYPE)
                })
            });
        if !has_cron {
            continue;
        }
        let triggers = match canvas_to_flow(&snapshot, owner, state.vault.as_ref())
            .await
            .and_then(|(flow, _)| collect(&flow))
        {
            Ok(triggers) => triggers,
            Err(error) => {
                warn!(flow_id = %snapshot.id, error = %error.message, "Could not restore cron schedule");
                continue;
            }
        };
        let id = snapshot.id;
        let mut schedule = Deployment::new(snapshot, owner, deployment.deployed_at, triggers);
        // Keep the deployment's interval phase while skipping offline occurrences.
        schedule.last_checked = Utc::now();
        schedules.insert(id, schedule);
    }
    drop(schedules);
    tokio::spawn(run(Arc::downgrade(state)));
    Ok(())
}

async fn run(state: Weak<AppState>) {
    let mut tick = tokio::time::interval(Duration::from_secs(1));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        tick.tick().await;
        let Some(state) = state.upgrade() else { return };
        let now = Utc::now();
        let Some(minute) = DateTime::from_timestamp(now.timestamp().div_euclid(60) * 60, 0) else {
            continue;
        };
        dispatch(&state, now, minute).await;
    }
}

async fn dispatch(state: &AppState, now: DateTime<Utc>, minute: DateTime<Utc>) {
    let mut due = Vec::new();
    {
        let mut schedules = state.cron.lock().await;
        for deployment in schedules.values_mut() {
            if now <= deployment.last_checked {
                continue;
            }
            for trigger in &deployment.triggers {
                match trigger.timing.due_at(
                    deployment.deployed_at,
                    deployment.last_checked,
                    now,
                    minute,
                ) {
                    Ok(Some(at)) => due.push((
                        deployment.snapshot.clone(),
                        deployment.owner,
                        trigger.id,
                        at,
                    )),
                    Ok(None) => {}
                    Err(error) => {
                        warn!(flow_id = %deployment.snapshot.id, node_id = %trigger.id, %error, "Could not match cron schedule")
                    }
                }
            }
            deployment.last_checked = now;
        }
    }

    for (snapshot, owner, trigger_id, at) in due {
        let mut flow = match canvas_to_flow(&snapshot, owner, state.vault.as_ref()).await {
            Ok((flow, _)) => flow,
            Err(error) => {
                warn!(flow_id = %snapshot.id, error = %error.message, "Could not prepare cron run");
                continue;
            }
        };
        restrict_to_trigger(&mut flow, trigger_id);

        // Stop/redeploy may have changed the schedule while we resolved vault
        // credentials. Admit the run only if this same deployment is still live.
        let mut schedules = state.cron.lock().await;
        let Some(deployment) = schedules.get_mut(&snapshot.id) else {
            continue;
        };
        if !Arc::ptr_eq(&snapshot, &deployment.snapshot) {
            continue;
        }
        let Some(trigger) = deployment
            .triggers
            .iter_mut()
            .find(|trigger| trigger.id == trigger_id)
        else {
            continue;
        };
        if let Some(trace) = trigger.active_trace {
            if state.engine.execution_active(trace).await {
                warn!(flow_id = %snapshot.id, node_id = %trigger_id, "Skipping cron run while previous run is active");
                continue;
            }
        }

        let msg = FlowMessage::new(
            trigger_id,
            "cron",
            serde_json::json!({ "scheduled_at": at }),
            Uuid::now_v7(),
        );
        match state.engine.execute_with_trigger(flow, Some(msg)).await {
            Ok(trace) => trigger.active_trace = Some(trace),
            Err(error) => {
                warn!(flow_id = %snapshot.id, node_id = %trigger_id, %error, "Could not start cron run")
            }
        }
    }
}
