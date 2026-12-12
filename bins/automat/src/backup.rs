//! Portable SQLite instance archives. Workflow bundles are a separate format.

use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::str::FromStr;

use anyhow::{anyhow, ensure, Context};
use automat_storage::credential_vault::VaultCrypto;
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use futures_util::TryStreamExt;
use serde::{Deserialize, Serialize};
use sqlx::{sqlite::SqliteConnectOptions, Connection, SqliteConnection};
use tempfile::{NamedTempFile, TempDir};

use crate::{init, secrets};

const DATABASE: &str = "automat.db";
const MANIFEST: &str = "manifest.json";
const JWT_KEY: &str = "secrets/jwt.key";
const VAULT_KEY: &str = "secrets/vault.key";
const VERSION: u32 = 1;

#[derive(Serialize, Deserialize)]
struct Manifest {
    format: String,
    version: u32,
    port: Option<u16>,
    allow_signup: Option<bool>,
}

pub(crate) async fn create(data_dir: &Path, db_url: &str, archive: &Path) -> anyhow::Result<()> {
    ensure!(
        db_url.starts_with("sqlite:"),
        "Backup supports file-backed SQLite databases only"
    );
    let options = SqliteConnectOptions::from_str(db_url).context("Invalid SQLite database URL")?;
    let database = options.get_filename();
    ensure!(
        database.is_file(),
        "Backup requires an existing SQLite database file"
    );
    // In-memory configurations do not represent the file on disk.
    ensure!(
        !db_url
            .split('?')
            .nth(1)
            .is_some_and(|query| query.split('&').any(|part| part == "mode=memory")),
        "Backup requires a file-backed SQLite database"
    );

    ensure!(
        missing(archive)?,
        "Backup archive already exists: {}",
        archive.display()
    );
    let plugin_root = data_dir.join("plugins");
    let plugins = plugin_files(&plugin_root)?;
    let keys = secrets::for_backup(data_dir)?;
    let manifest = Manifest {
        format: "automat-sqlite-backup".into(),
        version: VERSION,
        port: automat_core::config::var("Z8_PORT")
            .ok()
            .and_then(|port| port.parse().ok())
            .filter(|port| *port > 0),
        allow_signup: automat_core::config::var("Z8_ALLOW_SIGNUP")
            .ok()
            .map(|value| value.trim() == "1" || value.trim().eq_ignore_ascii_case("true")),
    };

    let parent = parent_of(archive);
    let work = TempDir::new_in(parent).context("Could not stage the SQLite backup")?;
    let snapshot = work.path().join(DATABASE);

    // VACUUM INTO takes a consistent snapshot through SQLite, including
    // committed changes still in the live WAL file.
    let mut live = open_read_only(database).await?;
    let filename = snapshot
        .to_str()
        .context("SQLite backup path must be UTF-8")?;
    sqlx::query("VACUUM INTO ?")
        .bind(filename)
        .execute(&mut live)
        .await
        .context("Could not snapshot SQLite database")?;
    live.close().await?;
    verify_database(&snapshot, &keys.vault).await?;

    let mut output = NamedTempFile::new_in(parent).context("Could not stage the backup archive")?;
    let zip = GzEncoder::new(output.as_file_mut(), Compression::default());
    let mut tar = tar::Builder::new(zip);
    append(&mut tar, MANIFEST, &serde_json::to_vec(&manifest)?)?;
    append(&mut tar, JWT_KEY, secrets::portable(&keys.jwt)?.as_bytes())?;
    append(
        &mut tar,
        VAULT_KEY,
        secrets::portable(&keys.vault)?.as_bytes(),
    )?;
    append_file(&mut tar, DATABASE, &snapshot)?;
    for (name, path) in plugins {
        append_file(&mut tar, &name, &path)?;
    }
    tar.into_inner()?.finish()?.sync_all()?;
    output
        .persist_noclobber(archive)
        .map_err(|err| err.error)
        .with_context(|| format!("Could not publish backup to {}", archive.display()))?;
    Ok(())
}

pub(crate) async fn restore(archive: &Path, data_dir: &Path) -> anyhow::Result<()> {
    // Stage beside the destination so publishing only needs one rename.
    let target = std::path::absolute(data_dir)?;
    let target_exists = empty_destination(&target)?;
    let parent = parent_of(&target);
    fs::create_dir_all(parent)?;
    let staged = TempDir::new_in(parent).context("Could not stage the restore")?;
    let manifest = extract_archive(archive, staged.path())?;
    ensure!(
        manifest.format == "automat-sqlite-backup" && manifest.version == VERSION,
        "Unsupported Automat backup format"
    );

    secrets::read_file(&staged.path().join(JWT_KEY))?.context("Backup is missing its JWT key")?;
    let vault = secrets::read_file(&staged.path().join(VAULT_KEY))?
        .context("Backup is missing its vault key")?;
    verify_database(&staged.path().join(DATABASE), &vault).await?;

    if manifest.port.is_some() || manifest.allow_signup.is_some() {
        // The restored database lives at the normal path within the destination.
        // Carry the saved port without reintroducing source database URLs or keys.
        let mut config = private_file(&staged.path().join(init::CONFIG_FILE))?;
        if let Some(port) = manifest.port {
            writeln!(config, "AUTOMAT_PORT={port}")?;
        }
        if let Some(allow_signup) = manifest.allow_signup {
            writeln!(config, "AUTOMAT_ALLOW_SIGNUP={allow_signup}")?;
        }
        config.sync_all()?;
    }

    if target_exists {
        // remove_dir refuses to remove a directory that became populated.
        fs::remove_dir(&target).context("Restore destination is no longer empty")?;
    } else {
        ensure!(
            missing(&target)?,
            "Restore destination appeared during restore"
        );
    }
    fs::rename(staged.path(), &target)
        .with_context(|| format!("Could not publish restore to {}", target.display()))?;
    let _ = staged.keep();
    Ok(())
}

async fn open_read_only(path: &Path) -> anyhow::Result<SqliteConnection> {
    ensure!(
        path.is_file(),
        "SQLite database is missing: {}",
        path.display()
    );
    SqliteConnection::connect_with(&SqliteConnectOptions::new().filename(path).read_only(true))
        .await
        .context("Could not read SQLite database")
}

async fn verify_database(path: &Path, vault: &str) -> anyhow::Result<()> {
    let mut conn = open_read_only(path).await?;
    let check: String = sqlx::query_scalar("PRAGMA integrity_check(1)")
        .fetch_one(&mut conn)
        .await
        .context("Could not check backup database integrity")?;
    ensure!(check == "ok", "SQLite database failed its integrity check");

    let _: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM schema_migrations")
        .fetch_one(&mut conn)
        .await
        .context("SQLite file is not an initialized Automat database")?;

    let crypto = VaultCrypto::from_secret(vault);
    let mut rows =
        sqlx::query_as::<_, (Vec<u8>, Vec<u8>)>("SELECT encrypted_value, nonce FROM credentials")
            .fetch(&mut conn);
    while let Some((encrypted, nonce)) = rows.try_next().await? {
        crypto.decrypt(&encrypted, &nonce)
            .map_err(|_| anyhow!("The vault key cannot decrypt the database. Use the original vault secret or key file."))?;
    }
    drop(rows);
    conn.close().await?;
    Ok(())
}

fn append<W: Write>(tar: &mut tar::Builder<W>, name: &str, bytes: &[u8]) -> io::Result<()> {
    append_reader(tar, name, bytes.len() as u64, bytes)
}

fn append_file<W: Write>(tar: &mut tar::Builder<W>, name: &str, path: &Path) -> anyhow::Result<()> {
    ensure!(
        fs::symlink_metadata(path)?.is_file(),
        "Backup path is not a regular file: {}",
        path.display()
    );
    let file = File::open(path)?;
    let size = file.metadata()?.len();
    let mut contents = file.take(size);
    append_reader(tar, name, size, &mut contents)?;
    ensure!(
        contents.limit() == 0 && contents.into_inner().metadata()?.len() == size,
        "File changed during backup: {}",
        path.display()
    );
    Ok(())
}

fn append_reader<W: Write>(
    tar: &mut tar::Builder<W>,
    name: &str,
    size: u64,
    contents: impl Read,
) -> io::Result<()> {
    let mut header = tar::Header::new_gnu();
    header.set_mode(0o600);
    header.set_size(size);
    tar.append_data(&mut header, name, contents)
}

fn plugin_files(root: &Path) -> anyhow::Result<Vec<(String, PathBuf)>> {
    if missing(root)? {
        return Ok(Vec::new());
    }
    let mut dirs = vec![root.to_path_buf()];
    let mut files = Vec::new();
    while let Some(dir) = dirs.pop() {
        ensure!(
            fs::symlink_metadata(&dir)?.is_dir(),
            "Plugin path is not a directory: {}",
            dir.display()
        );
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let kind = entry.file_type()?;
            let path = entry.path();
            if kind.is_dir() {
                dirs.push(path);
            } else {
                ensure!(
                    kind.is_file(),
                    "Cannot back up a non-regular plugin file: {}",
                    path.display()
                );
                let relative = path.strip_prefix(root)?;
                let mut name = String::from("plugins");
                for part in relative.components() {
                    name.push('/');
                    name.push_str(
                        part.as_os_str()
                            .to_str()
                            .context("Plugin filenames must be UTF-8")?,
                    );
                }
                ensure!(
                    valid_path(&name),
                    "Unsupported plugin filename: {}",
                    path.display()
                );
                files.push((name, path));
            }
        }
    }
    files.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    Ok(files)
}

fn extract_archive(archive: &Path, into: &Path) -> anyhow::Result<Manifest> {
    let input =
        File::open(archive).with_context(|| format!("Could not open {}", archive.display()))?;
    let mut tar = tar::Archive::new(GzDecoder::new(input));
    let mut seen = HashSet::new();
    for entry in tar.entries().context("Invalid backup archive")? {
        let mut entry = entry?;
        let path = entry.path_bytes().into_owned();
        let name = std::str::from_utf8(&path).context("Invalid archive filename")?;
        ensure!(
            entry.header().entry_type().is_file() && valid_path(name),
            "Backup contains an unsupported archive entry"
        );
        ensure!(
            seen.insert(name.to_owned()),
            "Backup contains a duplicate archive entry"
        );
        if matches!(name, MANIFEST | JWT_KEY | VAULT_KEY) {
            ensure!(entry.size() <= 1024 * 1024, "Backup metadata is too large");
        }
        let destination = into.join(name);
        fs::create_dir_all(parent_of(&destination))?;
        let mut file = private_file(&destination)?;
        let copied = io::copy(&mut entry, &mut file)?;
        ensure!(
            copied == entry.size(),
            "Backup contains a truncated archive entry"
        );
        file.sync_all()?;
    }
    // Read through the gzip trailer so a damaged or truncated archive is rejected.
    io::copy(&mut tar.into_inner(), &mut io::sink()).context("Invalid gzip backup checksum")?;
    let manifest = File::open(into.join(MANIFEST)).context("Backup is missing its manifest")?;
    serde_json::from_reader(manifest).context("Invalid backup manifest")
}

fn valid_path(name: &str) -> bool {
    if matches!(name, MANIFEST | DATABASE | JWT_KEY | VAULT_KEY) {
        return true;
    }
    let Some(relative) = name.strip_prefix("plugins/") else {
        return false;
    };
    relative.split('/').all(|part| {
        // Reject traversal, Windows separators, ADS, and device names even
        // when restoring on a platform where they might be regular filenames.
        let stem = part
            .split('.')
            .next()
            .unwrap_or_default()
            .trim_end_matches(['.', ' '])
            .to_ascii_uppercase();
        let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || ["COM", "LPT"].iter().any(|prefix| {
                stem.strip_prefix(prefix).is_some_and(|suffix| {
                    matches!(
                        suffix,
                        "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
                    )
                })
            });
        !part.is_empty()
            && !part.ends_with(['.', ' '])
            && !device
            && !part.chars().any(|c| {
                c.is_control() || matches!(c, '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*')
            })
    })
}

fn parent_of(path: &Path) -> &Path {
    path.parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."))
}

fn missing(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(_) => Ok(false),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(err) => Err(err),
    }
}

fn empty_destination(path: &Path) -> anyhow::Result<bool> {
    if missing(path)? {
        return Ok(false);
    }
    ensure!(
        fs::symlink_metadata(path)?.is_dir() && fs::read_dir(path)?.next().is_none(),
        "Restore destination must be new or empty: {}",
        path.display()
    );
    Ok(true)
}

fn private_file(path: &Path) -> io::Result<File> {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(path)
}
