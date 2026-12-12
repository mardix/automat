# automat

Main CLI binary for [Automat](https://github.com/mardix/automat). Wires together all crates to provide a single executable for running the server, managing plugins, and validating flows.

## Installation

### From crates.io

```bash
cargo install automat
```

### From source

```bash
git clone https://github.com/mardix/automat.git
cd automat
cargo build --release --bin automat
```

### With Docker

```bash
docker pull ghcr.io/mardix/automat:latest
docker run -p 7080:7080 ghcr.io/mardix/automat:latest
```

## Commands

```bash
automat serve                            # Start the server (default port 7080)
automat serve -p 8080                    # Custom port
automat migrate                          # Run database migrations
automat plugin list                      # List installed plugins
automat plugin install ./my-plugin.wasm  # Install a WASM plugin
automat plugin install ./plugin-dir/     # Install from directory with manifest.toml
automat plugin remove my-plugin          # Remove a plugin
automat plugin scan                      # Scan plugin directory
automat validate flow.json               # Validate a flow file (DAG check)
automat info                             # Show version and system info
```

## SQLite backup and restore

```bash
automat --data-dir ./data backup ./automat-backup.tar.gz
automat --data-dir ./restored restore ./automat-backup.tar.gz
automat --data-dir ./restored serve
```

Use the source data directory and database configuration you use to run Automat.
For a custom SQLite database, pass `backup --db-url sqlite:///path/to/instance.db`
or set `AUTOMAT_DB_URL`. The backup command takes a consistent SQLite snapshot
while the service is running. The archive includes accounts, workflows,
folders, custom nodes, execution history, plugins, and the effective keys
needed to decrypt vault credentials, including keys supplied via environment
variables.

Restore accepts a new or empty data directory. It checks the database and
vault key before publishing the restored directory. The SQLite database is
restored as `automat.db` inside that directory. Before starting the restored
instance, clear source `AUTOMAT_DB_URL`, `AUTOMAT_JWT_SECRET`, and `AUTOMAT_VAULT_SECRET`
overrides in your environment or working-directory `.env` so Automat uses
the restored database and keys.

Full backups contain the vault decryption key. Store the archive privately.
Credential values already live encrypted in the database, so a database backup
includes the vault records. The separate vault key is bundled in this portable
backup so the restored records can be decrypted. Keeping that key outside the
database avoids storing the key beside the data it protects during normal use.

## Configuration

New installations use `AUTOMAT_*` environment variables. Existing `Z8_*`
variables remain accepted as aliases. If both forms are set, `AUTOMAT_*` wins.

| Variable | Default | Description |
|----------|---------|-------------|
| `AUTOMAT_PORT` | `7080` | HTTP/WebSocket port |
| `AUTOMAT_BIND` | `0.0.0.0` | Bind address |
| `AUTOMAT_DATA_DIR` | `./data` | Data directory (database, plugins) |
| `AUTOMAT_DB_URL` | SQLite auto | Database URL (`sqlite://` or `postgres://`) |
| `AUTOMAT_ALLOW_SIGNUP` | `false` | Allow additional users to sign up after the first account. Set it in `.env` or `<data dir>/automat.env` and restart Automat. |
| `AUTOMAT_LOG_LEVEL` | `info` | Log level (trace, debug, info, warn, error) |
| `AUTOMAT_JWT_SECRET` | - | JWT signing secret (**required** for PostgreSQL) |
| `AUTOMAT_VAULT_SECRET` | - | Encryption key for the credential vault |

## Quick start

```bash
cp .env.example .env
automat serve
```

Open `http://localhost:7080` in your browser to access the visual flow editor.

## License

MIT
