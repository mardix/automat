//! Environment configuration helpers with the legacy `Z8_*` prefix fallback.

/// Reads `AUTOMAT_<suffix>` first, then its legacy `Z8_<suffix>` alias.
pub fn var(name: &str) -> Result<String, std::env::VarError> {
    if let Some(suffix) = name.strip_prefix("Z8_") {
        if let Ok(value) = std::env::var(format!("AUTOMAT_{suffix}")) {
            return Ok(value);
        }
    }
    std::env::var(name)
}

/// Reads `AUTOMAT_<suffix>` first, then its legacy `Z8_<suffix>` alias.
pub fn var_os(name: &str) -> Option<std::ffi::OsString> {
    if let Some(suffix) = name.strip_prefix("Z8_") {
        if let Some(value) = std::env::var_os(format!("AUTOMAT_{suffix}")) {
            return Some(value);
        }
    }
    std::env::var_os(name)
}
