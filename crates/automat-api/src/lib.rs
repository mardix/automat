//! # automat-api
//!
//! Automat HTTP and WebSocket server.
//! Exposes REST API for flow management
//! and WebSockets for real-time communication.

pub mod auth;
mod cron;
mod custom_nodes;
mod datastore;
pub mod error;
pub mod execution_recorder;
pub mod hook_limits;
pub mod rate_limit;
pub mod routes;
pub mod state;
pub mod ui;
mod workflow_bundle;
pub mod ws;

use axum::http::{header, HeaderValue, Method};
use axum::Router;
use std::sync::Arc;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

use state::AppState;

/// Builds the CORS layer for the API.
///
/// Reads a comma-separated allow-list of origins from the `Z8_CORS_ORIGINS`
/// environment variable (e.g. `https://app.example.com,https://admin.example.com`).
///
/// - When set and non-empty, CORS is restricted to exactly those origins.
///   Invalid entries are skipped with a warning. A restricted origin list
///   makes credentialed requests safe, so `allow_credentials(true)` is enabled.
/// - When unset or empty, it falls back to the previous permissive policy so
///   local development is not broken, emitting a warning so this is never used
///   in production without noticing.
fn build_cors_layer() -> CorsLayer {
    let origins: Vec<HeaderValue> = automat_core::config::var("Z8_CORS_ORIGINS")
        .unwrap_or_default()
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .filter_map(|origin| match origin.parse::<HeaderValue>() {
            Ok(value) => Some(value),
            Err(_) => {
                tracing::warn!(origin = origin, "Skipping invalid CORS origin");
                None
            }
        })
        .collect();

    if origins.is_empty() {
        tracing::warn!("CORS is permissive (no Z8_CORS_ORIGINS set); set it in production");
        return CorsLayer::permissive();
    }

    CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
        .allow_credentials(true)
}

async fn public_docs() -> impl axum::response::IntoResponse {
    (
        [
            (header::CONTENT_SECURITY_POLICY, "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        axum::response::Html(include_str!(concat!(env!("OUT_DIR"), "/automat-docs.html"))),
    )
}

async fn docs_image(
    axum::extract::Path(name): axum::extract::Path<String>,
) -> Result<impl axum::response::IntoResponse, axum::http::StatusCode> {
    let bytes: &'static [u8] = match name.as_str() {
        "flows.png" => include_bytes!("../docs-assets/flows.png"),
        "workflow-editor.png" => include_bytes!("../docs-assets/workflow-editor.png"),
        "datastore.png" => include_bytes!("../docs-assets/datastore.png"),
        _ => return Err(axum::http::StatusCode::NOT_FOUND),
    };
    Ok((
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        bytes,
    ))
}

/// Builds the main application router.
pub fn build_router(state: Arc<AppState>) -> Router {
    // Initialize rate limiters from env vars
    rate_limit::init_rate_limiters();

    // Protected API routes with JWT middleware + API rate limit
    let protected_api = routes::api_routes().layer(axum::middleware::from_fn_with_state(
        state.clone(),
        auth::jwt_middleware,
    ));

    // Auth routes: public (/register, /login) + protected (/me)
    // Auth routes get stricter rate limiting
    let auth_router = auth::auth_routes().merge(auth::auth_protected_routes().layer(
        axum::middleware::from_fn_with_state(state.clone(), auth::jwt_middleware),
    ));

    // Public API routes (health, info) - no auth required
    let public_api = routes::public_routes();

    let router = Router::new()
        .route("/docs", axum::routing::get(public_docs))
        .route("/docs/", axum::routing::get(public_docs))
        .route("/docs/assets/{name}", axum::routing::get(docs_image))
        .nest(
            "/api/v1",
            protected_api
                .merge(public_api)
                .layer(axum::middleware::from_fn(rate_limit::api_rate_limit)),
        )
        .nest(
            "/auth",
            auth_router.layer(axum::middleware::from_fn(rate_limit::auth_rate_limit)),
        )
        .nest(
            "/hook",
            routes::hook_routes()
                // Public entry point: cap the body explicitly (A-06); larger
                // requests get 413 before the handler runs.
                .layer(axum::extract::DefaultBodyLimit::max(
                    state.hook_limits.max_body_bytes,
                ))
                .layer(axum::middleware::from_fn(rate_limit::hook_rate_limit)),
        )
        .nest("/ws", ws::ws_routes());

    // Standalone and Docker builds serve the web editor on the same router.
    #[cfg(feature = "embed-ui")]
    let router = router.fallback(ui::serve);

    router
        .layer(build_cors_layer())
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
