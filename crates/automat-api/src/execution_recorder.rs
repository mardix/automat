//! Records run and step results from engine events.

use std::{collections::HashMap, sync::Arc};

use automat_core::engine::EngineEvent;
use automat_storage::repository::{ExecutionRepository, ExecutionStepRecord};
use tokio::sync::broadcast::{error::RecvError, Receiver};
use tracing::warn;
use uuid::Uuid;

struct Run {
    id: Uuid,
    steps: Vec<ExecutionStepRecord>,
    positions: HashMap<Uuid, usize>,
}

impl Run {
    fn step(&mut self, node_id: Uuid) -> &mut ExecutionStepRecord {
        let index = *self.positions.entry(node_id).or_insert_with(|| {
            let index = self.steps.len();
            self.steps.push(ExecutionStepRecord {
                node_id,
                name: None,
                status: "running",
                duration_us: None,
                error: None,
            });
            index
        });
        &mut self.steps[index]
    }
}

/// Stores the terminal run status and step results in the same database update.
pub fn spawn(mut events: Receiver<EngineEvent>, executions: Arc<dyn ExecutionRepository>) {
    tokio::spawn(async move {
        let mut runs = HashMap::<Uuid, Run>::new();
        loop {
            let (trace_id, status, duration, error) = match events.recv().await {
                Ok(EngineEvent::FlowStarted { flow_id, trace_id }) => {
                    match executions.record_start(flow_id, trace_id).await {
                        Ok(id) => {
                            runs.insert(
                                trace_id,
                                Run {
                                    id,
                                    steps: Vec::new(),
                                    positions: HashMap::new(),
                                },
                            );
                        }
                        Err(error) => warn!(%error, %flow_id, "Failed to record execution start"),
                    }
                    continue;
                }
                Ok(EngineEvent::NodeStarted {
                    trace_id,
                    node_id,
                    name,
                    ..
                }) => {
                    if let Some(run) = runs.get_mut(&trace_id) {
                        run.step(node_id).name = Some(name);
                    }
                    continue;
                }
                Ok(EngineEvent::NodeCompleted {
                    trace_id,
                    node_id,
                    duration_us,
                    ..
                }) => {
                    if let Some(run) = runs.get_mut(&trace_id) {
                        let step = run.step(node_id);
                        step.status = "completed";
                        step.duration_us = Some(duration_us);
                    }
                    continue;
                }
                Ok(EngineEvent::NodeSkipped {
                    trace_id, node_id, ..
                }) => {
                    if let Some(run) = runs.get_mut(&trace_id) {
                        run.step(node_id).status = "skipped";
                    }
                    continue;
                }
                Ok(EngineEvent::NodeError {
                    trace_id,
                    node_id,
                    error,
                    ..
                }) => {
                    if let Some(run) = runs.get_mut(&trace_id) {
                        let step = run.step(node_id);
                        step.status = "error";
                        step.error = Some(error);
                    }
                    continue;
                }
                Ok(EngineEvent::FlowCompleted {
                    trace_id,
                    duration_ms,
                    ..
                }) => (trace_id, "completed", duration_ms, None),
                Ok(EngineEvent::FlowStopped {
                    trace_id,
                    duration_ms,
                    ..
                }) => (trace_id, "stopped", duration_ms, None),
                Ok(EngineEvent::FlowError {
                    trace_id, error, ..
                }) => (trace_id, "error", 0, Some(error)),
                Err(RecvError::Lagged(n)) => {
                    warn!(dropped_events = n, "Execution recorder lagged");
                    continue;
                }
                Err(RecvError::Closed) => break,
                Ok(_) => continue,
            };
            let Some(mut run) = runs.remove(&trace_id) else {
                continue;
            };
            for step in &mut run.steps {
                if step.status == "running" {
                    step.status = if status == "stopped" {
                        "stopped"
                    } else {
                        "interrupted"
                    };
                }
            }
            if let Err(error) = executions
                .record_completion_with_steps(
                    run.id,
                    status,
                    duration,
                    error.as_deref(),
                    &run.steps,
                )
                .await
            {
                warn!(%error, %trace_id, "Failed to record execution completion");
            }
        }
    });
}
