use std::sync::Arc;

use automat_api::{build_router, state::AppState};
use automat_storage::{credential_vault::SqliteCredentialVault, sqlite::SqliteStorage};
use axum::{
    body::{to_bytes, Body},
    http::{Request, StatusCode},
    Router,
};
use serde_json::{json, Value};
use sqlx::sqlite::SqlitePoolOptions;
use tower::ServiceExt;

fn app(storage: Arc<SqliteStorage>, allow_signup: bool) -> Router {
    let mut state = AppState::new(
        storage.clone(),
        storage.clone(),
        storage.clone(),
        Arc::new(SqliteCredentialVault::new(
            storage.pool().clone(),
            "test-secret",
        )),
        "signup-integration-test-signing-secret".into(),
        0,
    );
    state.allow_signup = allow_signup;
    build_router(Arc::new(state))
}

async fn signup(app: &Router, username: &str) -> StatusCode {
    let request = Request::post("/auth/register")
        .header("content-type", "application/json")
        .body(Body::from(
            json!({
                "username": username,
                "email": format!("{username}@example.test"),
                "password": "a test password",
            })
            .to_string(),
        ))
        .unwrap();
    app.clone().oneshot(request).await.unwrap().status()
}

async fn signup_available(app: &Router) -> bool {
    let response = app
        .clone()
        .oneshot(Request::get("/auth/session").body(Body::empty()).unwrap())
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["cache-control"], "no-store");
    let body = to_bytes(response.into_body(), 4096).await.unwrap();
    let session: Value = serde_json::from_slice(&body).unwrap();
    session["signup_allowed"].as_bool().unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn signup_bootstraps_once_unless_explicitly_opened() {
    let pool = SqlitePoolOptions::new()
        .max_connections(4)
        .connect("sqlite::memory:?cache=shared")
        .await
        .unwrap();
    let storage = Arc::new(SqliteStorage::from_pool(pool));
    storage.migrate().await.unwrap();
    let closed_by_default = app(storage.clone(), false);
    assert!(signup_available(&closed_by_default).await);

    let first = tokio::spawn({
        let app = closed_by_default.clone();
        async move { signup(&app, "first").await }
    });
    let second = tokio::spawn({
        let app = closed_by_default.clone();
        async move { signup(&app, "second").await }
    });
    let mut statuses = [first.await.unwrap(), second.await.unwrap()];
    statuses.sort_unstable();
    assert_eq!(statuses, [StatusCode::OK, StatusCode::FORBIDDEN]);
    assert!(!signup_available(&closed_by_default).await);
    assert_eq!(
        signup(&closed_by_default, "third").await,
        StatusCode::FORBIDDEN
    );

    let open = app(storage.clone(), true);
    assert!(signup_available(&open).await);
    assert_eq!(signup(&open, "extra-account").await, StatusCode::OK);
    let closed_again = app(storage, false);
    assert!(!signup_available(&closed_again).await);
    assert_eq!(
        signup(&closed_again, "late-account").await,
        StatusCode::FORBIDDEN
    );
}
