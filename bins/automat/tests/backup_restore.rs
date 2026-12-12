use std::fs;
use std::path::Path;
use std::process::{Command, Output};

use automat_core::flow::Flow;
use automat_storage::credential_vault::{CredentialVault, SqliteCredentialVault};
use automat_storage::repository::{
    CustomHttpNode, CustomHttpNodeDefinition, FlowRepository, UserRecord, UserRepository,
};
use automat_storage::sqlite::SqliteStorage;
use serde_json::json;
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use tempfile::tempdir;

const KEY: &str = "  exact test secret with whitespace  ";
const WASM: &str = r#"(module
  (memory (export "memory") 1)
  (func (export "z8_alloc") (param i32) (result i32) (i32.const 1024))
  (func (export "z8_process") (param i32 i32) (result i32) (i32.const 0)))"#;

fn cli(root: &Path, data: &Path) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_automat"));
    command
        .current_dir(root)
        .arg("--data-dir")
        .arg(data)
        .env_remove("Z8_DB_URL")
        .env_remove("Z8_VAULT_SECRET")
        .env_remove("Z8_JWT_SECRET")
        .env_remove("Z8_PORT")
        .env_remove("Z8_ALLOW_SIGNUP");
    command
}

fn success(output: Output) -> String {
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout).unwrap()
}

#[tokio::test]
async fn cli_restores_a_live_sqlite_snapshot_with_plugins_and_vault_keys() {
    let tmp = tempdir().unwrap();
    let root = tmp.path();
    let source = root.join("source");
    fs::create_dir(&source).unwrap();
    let db = root.join("external.sqlite");
    let db_url = format!("sqlite://{}", db.to_str().unwrap());
    let pool = SqlitePoolOptions::new()
        .connect_with(
            SqliteConnectOptions::new()
                .filename(&db)
                .journal_mode(SqliteJournalMode::Wal)
                .create_if_missing(true),
        )
        .await
        .unwrap();
    let storage = SqliteStorage::from_pool(pool.clone());
    storage.migrate().await.unwrap();

    let user = "e0244609-4031-4b7c-aa5a-26f3876163d1".parse().unwrap();
    let now = chrono::Utc::now();
    storage
        .create_user(&UserRecord {
            id: user,
            email: "backup@example.test".into(),
            username: "backup-test".into(),
            password_hash: "test-hash".into(),
            roles: vec![],
            created_at: now,
            updated_at: now,
        })
        .await
        .unwrap();
    let flow = Flow::new("Workflow to restore");
    storage.save_flow_with_user(&flow, user).await.unwrap();
    let folder = storage
        .create_folder(user, "Folder to restore")
        .await
        .unwrap()
        .unwrap();
    let folder_id = folder.id.parse().unwrap();
    assert!(storage
        .move_flow(flow.id, user, Some(folder_id))
        .await
        .unwrap());
    assert!(storage.save_custom_http_node(user, &CustomHttpNode {
        id: "dd735355-7aea-48ee-9f3e-1ebda5c249ff".into(),
        name: "Preset to restore".into(),
        definition: CustomHttpNodeDefinition {
            config: json!({"url":"https://example.com","method":"GET","headers":{},"bodyPath":"req.body","timeout":5000}),
            editable_fields: vec!["url".into()],
        },
    }).await.unwrap());
    SqliteCredentialVault::new(pool.clone(), KEY)
        .store(user, "api-token", "test-vault-value")
        .await
        .unwrap();
    assert!(root.join("external.sqlite-wal").is_file());

    let wasm = root.join("test-transform.wasm");
    fs::write(&wasm, WASM).unwrap();
    success(
        cli(root, &source)
            .args(["plugin", "install"])
            .arg(&wasm)
            .output()
            .unwrap(),
    );

    let archive = root.join("instance.tar.gz");
    let wrong_key = cli(root, &source)
        .args(["backup", "--db-url", &db_url])
        .arg(&archive)
        .env("Z8_JWT_SECRET", "incorrect test key")
        .output()
        .unwrap();
    assert!(!wrong_key.status.success());
    assert!(!archive.exists());

    success(
        cli(root, &source)
            .args(["backup", "--db-url", &db_url])
            .arg(&archive)
            .env("Z8_JWT_SECRET", KEY)
            .env("Z8_PORT", "7744")
            .env("Z8_ALLOW_SIGNUP", "true")
            .output()
            .unwrap(),
    );
    assert!(
        !source.join("secrets").exists(),
        "backup must not write source keys"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&archive).unwrap().permissions().mode() & 0o077,
            0
        );
    }

    let restored = root.join("restored");
    fs::create_dir(&restored).unwrap();
    success(
        cli(root, &restored)
            .arg("restore")
            .arg(&archive)
            .output()
            .unwrap(),
    );
    let restored_pool = SqlitePoolOptions::new()
        .connect_with(SqliteConnectOptions::new().filename(restored.join("automat.db")))
        .await
        .unwrap();
    let storage = SqliteStorage::from_pool(restored_pool.clone());
    let workflows = storage.list_flows_by_user(user).await.unwrap();
    assert_eq!(workflows.len(), 1);
    assert_eq!(workflows[0].0.id, flow.id);
    assert_eq!(workflows[0].1.as_ref(), Some(&folder.id));
    assert_eq!(
        storage.list_folders(user).await.unwrap()[0].name,
        folder.name
    );
    let nodes = storage.list_custom_http_nodes(user).await.unwrap();
    assert_eq!(nodes[0].name, "Preset to restore");
    assert_eq!(nodes[0].definition.editable_fields, ["url"]);

    for filename in ["vault.key", "jwt.key"] {
        let encoded = fs::read_to_string(restored.join("secrets").join(filename)).unwrap();
        let decoded: String = serde_json::from_str(encoded.split_once('\n').unwrap().1).unwrap();
        assert_eq!(decoded, KEY);
    }
    let vault = SqliteCredentialVault::new(restored_pool.clone(), KEY);
    assert_eq!(
        vault.retrieve(user, "api-token").await.unwrap(),
        "test-vault-value"
    );
    assert_eq!(
        fs::read_to_string(restored.join("automat.env")).unwrap(),
        "AUTOMAT_PORT=7744\nAUTOMAT_ALLOW_SIGNUP=true\n"
    );
    let plugins = success(
        cli(root, &restored)
            .args(["plugin", "list"])
            .output()
            .unwrap(),
    );
    assert!(plugins.contains("test-transform"));

    let overwritten = cli(root, &restored)
        .arg("restore")
        .arg(&archive)
        .output()
        .unwrap();
    assert!(
        !overwritten.status.success(),
        "must refuse to overwrite restored data"
    );

    let shortened = root.join("truncated.tar.gz");
    let mut bytes = fs::read(&archive).unwrap();
    bytes.truncate(bytes.len() - 4);
    fs::write(&shortened, bytes).unwrap();
    let invalid = root.join("should-stay-absent");
    let corrupt = cli(root, &invalid)
        .arg("restore")
        .arg(&shortened)
        .output()
        .unwrap();
    assert!(
        !corrupt.status.success(),
        "must reject an archive with a truncated gzip trailer"
    );
    assert!(!invalid.exists());
    restored_pool.close().await;
    pool.close().await;
}
