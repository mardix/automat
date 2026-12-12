//! Owner-scoped storage for named collections of JSON values.

use crate::StorageError;
use serde_json::Value;
use uuid::Uuid;

pub const MAX_NAME_CHARS: usize = 100;
pub const MAX_KEY_CHARS: usize = 200;
pub const MAX_VALUE_BYTES: usize = 64 * 1024;
pub const PAGE_SIZE: usize = 25;

pub fn valid_key(key: &str) -> bool {
    !key.trim().is_empty()
        && key.chars().count() <= MAX_KEY_CHARS
        && !key.chars().any(char::is_control)
}

#[derive(serde::Serialize, sqlx::FromRow)]
pub struct Datastore {
    pub id: String,
    pub name: String,
}

#[derive(sqlx::FromRow)]
pub struct Entry {
    pub key: String,
    #[sqlx(try_from = "String")]
    pub value: JsonValue,
}

pub struct JsonValue(pub Value);

impl TryFrom<String> for JsonValue {
    type Error = serde_json::Error;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        serde_json::from_str(&value).map(Self)
    }
}

#[async_trait::async_trait]
pub trait DatastoreRepository: Send + Sync {
    async fn list_stores(&self, owner: Uuid) -> Result<Vec<Datastore>, StorageError>;
    async fn create_store(
        &self,
        owner: Uuid,
        name: &str,
    ) -> Result<Option<Datastore>, StorageError>;
    async fn delete_store(&self, owner: Uuid, id: Uuid) -> Result<bool, StorageError>;
    async fn store_exists(&self, owner: Uuid, id: Uuid) -> Result<bool, StorageError>;
    async fn list_entries(
        &self,
        owner: Uuid,
        id: Uuid,
        after: &str,
    ) -> Result<Vec<Entry>, StorageError>;
    async fn get_entry(
        &self,
        owner: Uuid,
        id: Uuid,
        key: &str,
    ) -> Result<Option<Entry>, StorageError>;
    async fn put_entry(
        &self,
        owner: Uuid,
        id: Uuid,
        key: &str,
        value: &Value,
    ) -> Result<bool, StorageError>;
    async fn delete_entry(&self, owner: Uuid, id: Uuid, key: &str) -> Result<bool, StorageError>;
}

// Both backends use the same schema and accept numbered $N parameters.
macro_rules! impl_datastore_repository {
    ($backend:ty) => {
        #[async_trait::async_trait]
        impl DatastoreRepository for $backend {
            async fn list_stores(&self, owner: Uuid) -> Result<Vec<Datastore>, StorageError> {
                Ok(sqlx::query_as("SELECT id, name FROM datastores WHERE user_id = $1 ORDER BY name, id")
                    .bind(owner.to_string())
                    .fetch_all(self.pool()).await?)
            }

            async fn create_store(&self, owner: Uuid, name: &str) -> Result<Option<Datastore>, StorageError> {
                Ok(sqlx::query_as(
                    "INSERT INTO datastores (id, user_id, name) VALUES ($1, $2, $3)
                     ON CONFLICT (user_id, name) DO NOTHING RETURNING id, name",
                )
                .bind(Uuid::new_v4().to_string()).bind(owner.to_string()).bind(name)
                .fetch_optional(self.pool()).await?)
            }

            async fn delete_store(&self, owner: Uuid, id: Uuid) -> Result<bool, StorageError> {
                Ok(sqlx::query("DELETE FROM datastores WHERE user_id = $1 AND id = $2")
                    .bind(owner.to_string()).bind(id.to_string())
                    .execute(self.pool()).await?.rows_affected() != 0)
            }

            async fn store_exists(&self, owner: Uuid, id: Uuid) -> Result<bool, StorageError> {
                Ok(sqlx::query_scalar::<_, String>("SELECT id FROM datastores WHERE user_id = $1 AND id = $2")
                    .bind(owner.to_string()).bind(id.to_string())
                    .fetch_optional(self.pool()).await?.is_some())
            }

            async fn list_entries(&self, owner: Uuid, id: Uuid, after: &str) -> Result<Vec<Entry>, StorageError> {
                Ok(sqlx::query_as(
                    "SELECT e.key, e.value FROM datastore_entries e JOIN datastores d ON d.id = e.store_id
                     WHERE d.user_id = $1 AND d.id = $2 AND e.key > $3 ORDER BY e.key LIMIT $4",
                ).bind(owner.to_string()).bind(id.to_string()).bind(after)
                 .bind((PAGE_SIZE + 1) as i64).fetch_all(self.pool()).await?)
            }

            async fn get_entry(&self, owner: Uuid, id: Uuid, key: &str) -> Result<Option<Entry>, StorageError> {
                Ok(sqlx::query_as(
                    "SELECT e.key, e.value FROM datastore_entries e JOIN datastores d ON d.id = e.store_id
                     WHERE d.user_id = $1 AND d.id = $2 AND e.key = $3",
                ).bind(owner.to_string()).bind(id.to_string()).bind(key)
                 .fetch_optional(self.pool()).await?)
            }

            async fn put_entry(&self, owner: Uuid, id: Uuid, key: &str, value: &Value) -> Result<bool, StorageError> {
                let value = value.to_string();
                if value.len() > MAX_VALUE_BYTES {
                    return Err(StorageError::Serialization("JSON value exceeds 64 KiB".into()));
                }
                Ok(sqlx::query(
                    "INSERT INTO datastore_entries (store_id, key, value)
                     SELECT id, $1, $2 FROM datastores WHERE user_id = $3 AND id = $4
                     ON CONFLICT (store_id, key) DO UPDATE SET value = excluded.value",
                ).bind(key).bind(value).bind(owner.to_string()).bind(id.to_string())
                 .execute(self.pool()).await?.rows_affected() != 0)
            }

            async fn delete_entry(&self, owner: Uuid, id: Uuid, key: &str) -> Result<bool, StorageError> {
                Ok(sqlx::query(
                    "DELETE FROM datastore_entries WHERE store_id IN
                     (SELECT id FROM datastores WHERE user_id = $1 AND id = $2) AND key = $3",
                ).bind(owner.to_string()).bind(id.to_string()).bind(key)
                 .execute(self.pool()).await?.rows_affected() != 0)
            }
        }
    };
}

impl_datastore_repository!(crate::sqlite::SqliteStorage);
impl_datastore_repository!(crate::postgres::PgStorage);
