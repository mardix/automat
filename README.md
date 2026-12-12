# Automat

Automat is a self-hosted visual workflow builder. Connect APIs and services, schedule recurring work, and inspect results from one console. One service runs the editor, REST API, WebSocket, webhooks, and scheduler.

This README is the project guide. The running service publishes the same guide as a public HTML page at `/docs`.

## Screenshots

### Flows

Find and organize workflows by folder from the console.

![Automat Flows console showing four workflows, folder filters, and search](crates/automat-api/docs-assets/flows.png)

### Workflow editor

Configure a trigger and connect it to the steps that fetch, reshape, and store data.

![Automat workflow canvas with a four-step metrics workflow and the interval schedule inspector open](crates/automat-api/docs-assets/workflow-editor.png)

### Datastore

Inspect and edit the JSON values your workflows store between runs.

![Automat Datastore showing three daily metrics entries stored by date](crates/automat-api/docs-assets/datastore.png)

## Quick start

### Standalone binary

1. Download the binary for your platform from [Automat Releases](https://github.com/mardix/automat/releases).
2. Run `automat` from the directory where you want it to keep its data. On Unix, use `./automat` if the binary is in the current directory. On Windows, run `automat.exe`.
3. Open [http://127.0.0.1:7080](http://127.0.0.1:7080) and create your account. Desktop mode binds to loopback and opens the browser when the binary includes the editor.

SQLite is the default. Automat creates `./data/automat.db`, unless you choose a different data directory or database. Use `automat init` to save your database and port settings.

### Docker Compose

From a checkout of this repository, start the default SQLite service and bind it to the local machine:

```sh
AUTOMAT_PUBLIC_BIND=127.0.0.1 AUTOMAT_COOKIE_SECURE=false docker compose up -d
```

Open [http://127.0.0.1:7080](http://127.0.0.1:7080). The mounted `automat_data` volume keeps the database, local key material, and plugins across container restarts. With the default database URL, the database lives at `/app/data/automat.db` inside the container. Set `AUTOMAT_DB_URL` to a PostgreSQL URL to use an external server.

For a public deployment, serve Automat over HTTPS and keep `AUTOMAT_COOKIE_SECURE=true`. Use the HTTP cookie setting above only for local development.

To build the Docker image from your checkout:

```sh
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build
```

### Build from source

Install the Rust toolchain specified in the repository and Node.js 22 or later. Build the frontend before compiling the embedded editor:

```sh
npm --prefix frontend ci
npm --prefix frontend run build
cargo build --locked --release -p automat --features embed-ui
```

Run the resulting binary from `target/release`, or add it to your path. For frontend development, run `cargo run -p automat -- serve --bind 127.0.0.1` and `npm --prefix frontend run dev` in separate terminals. Use the URL Vite prints for the console. Its Docs link forwards to the service on port `7080`.

## Build a workflow

1. In **Flows**, choose **New workflow** and give it a name. Use folders to group projects, or search across all folders.
2. Choose **Add trigger**, then use the **+** beside a node output to add and connect the next step. Open **Node library** to browse and drag nodes.
3. Select a node to configure it. The inspector has **Settings**, **Input**, and **Output** views. Connect a real API with **HTTP Request**, and keep secrets in **Vault**.
4. Use **Run once** to execute the saved draft, or **Deploy** to activate its triggers. For flows without triggers, Deploy runs the workflow immediately. Saving edits to a deployed workflow does not change the running snapshot until you deploy again.
5. Open **Runs** to review recent execution results. New runs save step statuses, durations when available, and errors. Use **Go to node** to jump to a step when that node still exists on the canvas. Input and output previews come from live events.

### Scheduling and webhooks

**Cron Trigger** supports intervals in whole minutes or hours and five-field cron expressions in a chosen time zone. An interval first runs one full period after deployment. Restarting preserves the schedule and skips offline occurrences. Redeploying resets interval timing. If a previous scheduled run of that trigger is still active, Automat skips the next occurrence.

**Webhook Trigger** receives requests at `/hook/{flow_id}/{path}`. Choose an HTTP method and path, and configure bearer, basic, or HMAC authentication when needed. The trigger exposes request data under `req`, such as `req.body`. Add an **HTTP Response** node on the response path to return a status and body. **Stop** disables deployed triggers and stops active executions of the workflow.

### Nodes and integrations

| Need | Use |
| --- | --- |
| Call a web service | HTTP Request or a reusable custom API node |
| Route or reshape data | If/Else, Switch, Filter, Mapper, JSON Transform, Function |
| Process collections | Loop, Batch, Aggregator, CSV |
| Access storage or messaging | Datastore, Database, MQTT |
| Use AI services | LLM, Structured Output, AI Agent, Embeddings, speech, and image nodes |

**Create API node** in the library starts a reusable HTTP node. You can also save an existing HTTP Request as a custom node and choose which fields are editable. The new node becomes available in the palette without a restart. AI nodes that offer suggested model IDs also accept custom IDs where supported by the selected provider.

## Datastore, Vault, and account

- **Datastore** stores JSON values by key in named stores owned by your Automat account. The Datastore node can get, set, or delete an entry. Leave the key blank to read `payload.key`. Set reads `payload.value`. Get reports `found` so a missing key is distinguishable from a stored JSON `null`.
- **Vault** stores encrypted credentials in the application database. Select a Vault credential in supported node fields; credential references use `vault:<key>`.
- **Account Settings** lets you change your name, email, or password by confirming your current password. The first account can always register on an empty instance. Additional signup requires `AUTOMAT_ALLOW_SIGNUP=true`.
- The console defaults to **light mode** and remembers the theme you choose.

## Import, export, and backup

**Workflow JSON** is for sharing or moving workflows. Export a single workflow, a folder, or all workflows. Bundles retain folder structure and custom HTTP nodes. Reconnect credentials and select the destination Datastore after importing into another instance. Workflow exports do not carry Vault secrets or Datastore entries. Review values you entered directly into workflow fields before sharing a file.

**Full SQLite backup** is for recovering an instance. It includes the database, Vault key material, and installed plugins. Store the archive privately because it contains the material needed to decrypt the Vault. Restore to an empty or new data directory:

```sh
automat backup automat-backup.tar.gz
automat --data-dir ./restored-data restore automat-backup.tar.gz
automat --data-dir ./restored-data
```

The CLI backup format is for SQLite. For PostgreSQL, back up the database, the deployment's secret material, and its plugins using your normal infrastructure tools.

## Configuration

Use `.env` in the working directory or the file written by `automat init` at `<data dir>/automat.env`. Explicit environment variables take precedence. The [example environment file](https://github.com/mardix/automat/blob/main/.env.example) lists additional settings for proxies, request limits, outbound calls, and plugins.

| Variable | Purpose |
| --- | --- |
| `AUTOMAT_DATA_DIR` | Directory for local data and plugins. Defaults to `./data`. |
| `AUTOMAT_DB_URL` | Application database URL. Defaults to SQLite in the data directory. |
| `AUTOMAT_PORT` | HTTP and WebSocket port. Defaults to `7080`. |
| `AUTOMAT_BIND` | Listen address. Desktop mode uses loopback by default. |
| `AUTOMAT_ALLOW_SIGNUP` | Allow additional accounts after the first signup. Defaults to `false`. |
| `AUTOMAT_COOKIE_SECURE` | Require HTTPS for the session cookie. Keep enabled for public HTTPS deployments. |
| `AUTOMAT_JWT_SECRET` | Signs session tokens. Set explicitly for PostgreSQL. |
| `AUTOMAT_VAULT_SECRET` | Encrypts Vault credentials. Keep the same secret when moving or restoring data. |
| `AUTOMAT_LOG_LEVEL` | Service log level. Defaults to `info`. |

For a SQLite install, Automat can generate and retain the local secrets. For server deployments, generate strong secrets with `openssl rand -base64 32`. Keep a recoverable copy of the Vault secret with your backups. Set allowed origins and trusted proxies explicitly when needed, and use the outbound allowlist for flows that need access to private services.

## CLI, API, and plugins

| Command | Purpose |
| --- | --- |
| `automat` | Start in desktop mode. |
| `automat serve --bind 127.0.0.1` | Start the HTTP service on the local machine. |
| `automat init` | Configure the database and port. |
| `automat migrate` | Apply database migrations. |
| `automat backup` / `automat restore` | Create or restore a full SQLite backup. |
| `automat info` / `automat validate <file>` | Show system information or validate a flow file. |
| `automat plugin list` | List installed plugins. |
| `automat plugin install <path>` | Install a WASM file or a plugin directory with a manifest. |
| `automat plugin remove <name>` | Remove a plugin. |

The public health endpoint is `GET /api/v1/health`. The console uses `/auth` for sessions, `/api/v1` for flows, Vault, and Datastore, and `/ws/engine` for live execution events. Protected endpoints require a valid session. The start and stop endpoints are `POST /api/v1/flows/{id}/start` and `POST /api/v1/flows/{id}/stop`.

WASM plugins extend the node palette. Restart Automat after installation. Plugins use a sandbox with CPU, time, and memory limits. Use custom HTTP nodes for straightforward API integrations that do not require a compiled plugin.

## License and support

Automat is licensed under the [MIT License](https://github.com/mardix/automat/blob/main/LICENSE).

Automat builds on [z8run](https://github.com/z8run/z8run). Thanks to its original authors and contributors.

Use [GitHub Issues](https://github.com/mardix/automat/issues) for bugs and feature requests. Report security issues privately through [GitHub Security Advisories](https://github.com/mardix/automat/security/advisories/new).
