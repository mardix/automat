# Build and embed the React editor into the Automat server.
FROM node:24-bookworm-slim AS frontend-builder
WORKDIR /build/frontend

COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM rust:bookworm AS backend-builder
WORKDIR /build

COPY Cargo.toml Cargo.lock rust-toolchain.toml README.md ./
COPY crates/ crates/
COPY bins/ bins/
COPY --from=frontend-builder /build/frontend/dist /build/frontend/dist
RUN cargo build --locked --release --bin automat --features embed-ui

# ── Stage 3: Runtime ────────────────────────────────────────
FROM debian:bookworm-slim AS runtime

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ca-certificates \
        libssl3 \
        curl \
    && rm -rf /var/lib/apt/lists/*

# Non-root user
RUN groupadd -r automat && useradd -r -g automat -m automat

WORKDIR /app

# Copy binary
COPY --from=backend-builder /build/target/release/automat /app/automat

# Data directory
RUN mkdir -p /app/data /app/data/plugins && chown -R automat:automat /app

USER automat

# Defaults
ENV AUTOMAT_PORT=7080 \
    AUTOMAT_BIND=0.0.0.0 \
    AUTOMAT_DATA_DIR=/app/data \
    AUTOMAT_LOG_LEVEL=info

EXPOSE 7080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:7080/api/v1/health || exit 1

ENTRYPOINT ["/app/automat"]
CMD ["serve"]
