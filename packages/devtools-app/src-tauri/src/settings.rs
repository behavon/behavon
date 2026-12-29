use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerSettings {
    #[serde(default = "default_peer_mode")]
    pub mode: String,
    #[serde(default = "default_peer_listen_host")]
    pub listen_host: String,
    #[serde(default = "default_ui_peer_port")]
    pub listen_port: u16,
    #[serde(default)]
    pub remote_url: String,
    #[serde(default)]
    pub peer_token: String,
    #[serde(default)]
    pub label: String,
}

fn default_peer_mode() -> String {
    "off".to_string()
}

fn default_peer_listen_host() -> String {
    "0.0.0.0".to_string()
}

fn default_ui_peer_port() -> u16 {
    9231
}

fn default_mcp_peer_port() -> u16 {
    9230
}

impl PeerSettings {
    pub fn default_ui() -> Self {
        Self {
            mode: default_peer_mode(),
            listen_host: default_peer_listen_host(),
            listen_port: default_ui_peer_port(),
            remote_url: String::new(),
            peer_token: String::new(),
            label: String::new(),
        }
    }

    pub fn default_mcp() -> Self {
        Self {
            mode: default_peer_mode(),
            listen_host: default_peer_listen_host(),
            listen_port: default_mcp_peer_port(),
            remote_url: String::new(),
            peer_token: String::new(),
            label: String::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default = "default_editor")]
    pub editor: String,
    #[serde(default)]
    pub editor_command: String,
    #[serde(default)]
    pub project_roots: std::collections::BTreeMap<String, String>,
    #[serde(default = "default_true")]
    pub ui_enabled: bool,
    #[serde(default = "default_true")]
    pub mcp_enabled: bool,
    #[serde(default = "default_ui_port")]
    pub ui_port: u16,
    #[serde(default = "default_mcp_port")]
    pub mcp_port: u16,
    #[serde(default = "generate_token")]
    pub ui_token: String,
    #[serde(default = "generate_token")]
    pub mcp_token: String,
    #[serde(default = "PeerSettings::default_ui")]
    pub ui_peer: PeerSettings,
    #[serde(default = "PeerSettings::default_mcp")]
    pub mcp_peer: PeerSettings,
    /// Delayed-block failures in a row after which an IP goes into the block list (FEAT-047).
    #[serde(default = "default_block_after_delayed_failures")]
    pub block_after_delayed_failures: u32,
    /// Failures a Behavon app never causes after which an IP goes into the block list (FEAT-047).
    #[serde(default = "default_block_after_permanent_failures")]
    pub block_after_permanent_failures: u32,
}

pub fn default_block_after_delayed_failures() -> u32 {
    3
}

pub fn default_block_after_permanent_failures() -> u32 {
    1
}

fn default_true() -> bool {
    true
}

fn default_ui_port() -> u16 {
    9229
}

fn default_mcp_port() -> u16 {
    9228
}

pub fn generate_token() -> String {
    let mut bytes = [0u8; 24];
    getrandom::getrandom(&mut bytes).expect("OS CSPRNG unavailable for token generation");
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn default_editor() -> String {
    "vscode".into()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            ui_enabled: true,
            mcp_enabled: true,
            ui_port: default_ui_port(),
            mcp_port: default_mcp_port(),
            ui_token: generate_token(),
            mcp_token: generate_token(),
            editor: default_editor(),
            editor_command: String::new(),
            project_roots: Default::default(),
            ui_peer: PeerSettings::default_ui(),
            mcp_peer: PeerSettings::default_mcp(),
            block_after_delayed_failures: default_block_after_delayed_failures(),
            block_after_permanent_failures: default_block_after_permanent_failures(),
        }
    }
}

/// Deserialization DTO supporting migration from legacy `settings.json` files
/// (`mode`, single `token`, `remoteUrl`, `remoteBearerToken`).
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAppSettings {
    #[serde(default = "default_editor")]
    editor: String,
    #[serde(default)]
    editor_command: String,
    #[serde(default)]
    project_roots: std::collections::BTreeMap<String, String>,
    ui_enabled: Option<bool>,
    mcp_enabled: Option<bool>,
    ui_port: Option<u16>,
    mcp_port: Option<u16>,
    ui_token: Option<String>,
    mcp_token: Option<String>,
    ui_peer: Option<PeerSettings>,
    mcp_peer: Option<PeerSettings>,
    block_after_delayed_failures: Option<u32>,
    block_after_permanent_failures: Option<u32>,
    // Legacy v0.4.0 fields:
    token: Option<String>,
    #[serde(rename = "mode")]
    _legacy_mode: Option<String>,
    #[serde(rename = "remoteUrl")]
    _legacy_remote_url: Option<String>,
    #[serde(rename = "remoteBearerToken")]
    _legacy_remote_bearer_token: Option<String>,
}

pub fn normalize_settings(settings: &mut AppSettings) {
    settings.editor_command = settings.editor_command.trim().to_owned();
    settings.ui_token = settings.ui_token.trim().to_string();
    settings.mcp_token = settings.mcp_token.trim().to_string();
    settings.ui_peer.mode = settings.ui_peer.mode.trim().to_string();
    settings.ui_peer.listen_host = settings.ui_peer.listen_host.trim().to_string();
    settings.ui_peer.remote_url = settings.ui_peer.remote_url.trim().to_string();
    settings.ui_peer.peer_token = settings.ui_peer.peer_token.trim().to_string();
    settings.ui_peer.label = settings.ui_peer.label.trim().to_string();
    settings.mcp_peer.mode = settings.mcp_peer.mode.trim().to_string();
    settings.mcp_peer.listen_host = settings.mcp_peer.listen_host.trim().to_string();
    settings.mcp_peer.remote_url = settings.mcp_peer.remote_url.trim().to_string();
    settings.mcp_peer.peer_token = settings.mcp_peer.peer_token.trim().to_string();
    settings.mcp_peer.label = settings.mcp_peer.label.trim().to_string();
}

pub fn is_peer_listen_mode(mode: &str) -> bool {
    mode == "host-listen" || mode == "consumer-listen"
}

pub fn is_peer_connect_mode(mode: &str) -> bool {
    mode == "host-reverse" || mode == "consumer-connect"
}

fn validate_peer_settings(peer: &PeerSettings, enabled: bool, label: &str) -> Result<(), String> {
    match peer.mode.as_str() {
        "off" => return Ok(()),
        "host-listen" | "host-reverse" | "consumer-connect" | "consumer-listen" => {}
        other => return Err(format!("Unsupported {label} peer mode: {other}")),
    }
    if !enabled {
        return Ok(());
    }
    // A listener may run without a token and get one by pairing; a token that is set must be long enough.
    let token_len = peer.peer_token.trim().len();
    if token_len < 8 && !(token_len == 0 && is_peer_listen_mode(&peer.mode)) {
        return Err(format!(
            "{label} peer token must be at least 8 characters long (a listener may leave it empty and pair)."
        ));
    }
    if is_peer_listen_mode(&peer.mode) && peer.listen_port == 0 {
        return Err(format!(
            "{label} peer listen port must be between 1 and 65535."
        ));
    }
    if is_peer_connect_mode(&peer.mode) {
        let url = peer.remote_url.trim();
        let Ok(parsed) = reqwest::Url::parse(url) else {
            return Err(format!(
                "{label} peer remote URL must be a valid ws:// or wss:// URL."
            ));
        };
        if (parsed.scheme() != "ws" && parsed.scheme() != "wss") || parsed.host_str().is_none() {
            return Err(format!(
                "{label} peer remote URL must be a valid ws:// or wss:// URL."
            ));
        }
    }
    Ok(())
}

pub fn validate_settings(settings: &AppSettings) -> Result<(), String> {
    crate::editor::validate(settings)?;
    let mut active_ports: Vec<(&str, u16)> = Vec::new();
    if settings.ui_enabled {
        if settings.ui_port == 0 {
            return Err("UI port must be between 1 and 65535.".to_string());
        }
        if settings.ui_token.trim().len() < 8 {
            return Err("UI token must be at least 8 characters long.".to_string());
        }
        active_ports.push(("UI port", settings.ui_port));
    }
    if settings.mcp_enabled {
        if settings.mcp_port == 0 {
            return Err("MCP port must be between 1 and 65535.".to_string());
        }
        if settings.mcp_token.trim().len() < 8 {
            return Err("MCP token must be at least 8 characters long.".to_string());
        }
        active_ports.push(("MCP port", settings.mcp_port));
    }
    if !(1..=1_000_000).contains(&settings.block_after_delayed_failures)
        || !(1..=1_000_000).contains(&settings.block_after_permanent_failures)
    {
        return Err("Block counts must be integers between 1 and 1,000,000.".to_string());
    }
    validate_peer_settings(&settings.ui_peer, settings.ui_enabled, "UI")?;
    validate_peer_settings(&settings.mcp_peer, settings.mcp_enabled, "MCP")?;

    if settings.ui_enabled && is_peer_listen_mode(&settings.ui_peer.mode) {
        active_ports.push(("UI peer listen port", settings.ui_peer.listen_port));
    }
    if settings.mcp_enabled && is_peer_listen_mode(&settings.mcp_peer.mode) {
        active_ports.push(("MCP peer listen port", settings.mcp_peer.listen_port));
    }

    for i in 0..active_ports.len() {
        for j in (i + 1)..active_ports.len() {
            if active_ports[i].1 == active_ports[j].1 {
                return Err(format!(
                    "{} and {} must be different (both use port {}).",
                    active_ports[i].0, active_ports[j].0, active_ports[i].1
                ));
            }
        }
    }
    Ok(())
}

/// Parses `--profile <name>` or `--profile=<name>` from CLI arguments.
/// Rejects empty or unsafe names (only `[A-Za-z0-9_-]+` allowed) to prevent path traversal.
pub fn parse_profile_arg<I, S>(args: I) -> Result<Option<String>, String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut iter = args.into_iter();
    let mut profile: Option<String> = None;
    while let Some(arg) = iter.next() {
        let s = arg.as_ref();
        if s == "--profile" {
            let Some(val) = iter.next() else {
                return Err("Missing value for --profile".to_string());
            };
            profile = Some(val.as_ref().to_string());
        } else if let Some(rest) = s.strip_prefix("--profile=") {
            profile = Some(rest.to_string());
        }
    }
    if let Some(ref name) = profile {
        if name.is_empty()
            || !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err(format!(
                "Invalid --profile name '{name}'. Only letters, digits, '-' and '_' are allowed."
            ));
        }
    }
    Ok(profile)
}

/// Result of reading `settings.json`.
#[derive(Debug)]
pub enum LoadOutcome {
    /// The file was read, parsed and validated.
    Loaded(AppSettings),
    /// The file does not exist; these are fresh defaults.
    Missing(AppSettings),
    /// The file exists but could not be read, parsed or validated. `settings` are defaults.
    Invalid { settings: AppSettings, reason: String },
}

impl LoadOutcome {
    pub fn settings(&self) -> &AppSettings {
        match self {
            LoadOutcome::Loaded(s) | LoadOutcome::Missing(s) => s,
            LoadOutcome::Invalid { settings, .. } => settings,
        }
    }

    pub fn into_settings(self) -> AppSettings {
        match self {
            LoadOutcome::Loaded(s) | LoadOutcome::Missing(s) => s,
            LoadOutcome::Invalid { settings, .. } => settings,
        }
    }
}

/// Loads settings at startup. A missing file is created with defaults. An invalid file is left
/// untouched: the app starts on defaults that are not saved, and the returned message explains why.
pub fn load_startup_settings(path: &Path) -> (AppSettings, Option<String>) {
    match load_settings(path) {
        LoadOutcome::Loaded(s) => (s, None),
        LoadOutcome::Missing(s) => {
            let _ = save_settings(path, &s);
            (s, None)
        }
        LoadOutcome::Invalid { settings, reason } => {
            let reason = reason.trim_end().trim_end_matches('.');
            let message = format!(
                "Settings file {} is invalid: {reason}. The file was left unchanged and the app started with default settings, which are not saved. Fix the file and restart the app.",
                path.display()
            );
            (settings, Some(message))
        }
    }
}

pub fn load_settings(path: &Path) -> LoadOutcome {
    let raw = match fs::read_to_string(path) {
        Ok(raw) => raw,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return LoadOutcome::Missing(AppSettings::default());
        }
        Err(e) => {
            return LoadOutcome::Invalid {
                settings: AppSettings::default(),
                reason: format!("could not be read ({e})"),
            };
        }
    };
    let dto = match serde_json::from_str::<RawAppSettings>(&raw) {
        Ok(dto) => dto,
        Err(e) => {
            return LoadOutcome::Invalid {
                settings: AppSettings::default(),
                reason: format!("could not be parsed ({e})"),
            };
        }
    };

    let legacy_token = dto
        .token
        .map(|t| t.trim().to_string())
        .filter(|t| t.len() >= 8);

    let ui_token = dto
        .ui_token
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .or(legacy_token)
        .unwrap_or_else(generate_token);

    let mcp_token = dto
        .mcp_token
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(generate_token);

    let mut migrated = AppSettings {
        editor: dto.editor,
        editor_command: dto.editor_command,
        project_roots: dto.project_roots,
        ui_enabled: dto.ui_enabled.unwrap_or(true),
        mcp_enabled: dto.mcp_enabled.unwrap_or(true),
        ui_port: dto.ui_port.unwrap_or_else(default_ui_port),
        mcp_port: dto.mcp_port.unwrap_or_else(default_mcp_port),
        ui_token,
        mcp_token,
        ui_peer: dto.ui_peer.unwrap_or_else(PeerSettings::default_ui),
        mcp_peer: dto.mcp_peer.unwrap_or_else(PeerSettings::default_mcp),
        block_after_delayed_failures: dto
            .block_after_delayed_failures
            .unwrap_or_else(default_block_after_delayed_failures),
        block_after_permanent_failures: dto
            .block_after_permanent_failures
            .unwrap_or_else(default_block_after_permanent_failures),
    };
    normalize_settings(&mut migrated);
    if let Err(reason) = validate_settings(&migrated) {
        return LoadOutcome::Invalid {
            settings: AppSettings::default(),
            reason,
        };
    }
    LoadOutcome::Loaded(migrated)
}

/// Writes a file that holds secrets. On Unix it is created with mode 0o600, so it is never readable by
/// others, not even between creation and a later chmod. Windows relies on the profile folder's ACL.
fn write_private_file(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let _ = fs::remove_file(path);
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

pub fn save_settings(path: &Path, settings: &AppSettings) -> Result<(), String> {
    let mut normalized = settings.clone();
    normalize_settings(&mut normalized);
    validate_settings(&normalized)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create config directory: {e}"))?;
    }
    let payload = serde_json::to_string_pretty(&normalized)
        .map_err(|e| format!("Failed to serialize settings: {e}"))?;

    let tmp_name = format!(
        ".{}.{}.tmp",
        path.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("settings.json"),
        std::process::id()
    );
    let tmp_path = path.with_file_name(tmp_name);
    write_private_file(&tmp_path, payload.as_bytes())
        .map_err(|e| format!("Failed to write settings file: {e}"))?;
    if let Err(rename_err) = fs::rename(&tmp_path, path) {
        // On Windows, fs::rename may fail if destination exists; remove and retry, cleaning up on error.
        let _ = fs::remove_file(path);
        if let Err(retry_err) = fs::rename(&tmp_path, path) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!(
                "Failed to write settings file: {rename_err} (retry: {retry_err})"
            ));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn loads_defaults_when_missing_or_corrupted() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");

        let outcome = load_settings(&path);
        assert!(matches!(outcome, LoadOutcome::Missing(_)));
        let missing = outcome.into_settings();
        assert!(missing.ui_enabled);
        assert!(missing.mcp_enabled);
        assert_eq!(missing.ui_port, 9229);
        assert_eq!(missing.mcp_port, 9228);
        assert!(missing.ui_token.len() >= 8);
        assert!(missing.mcp_token.len() >= 8);
        assert_ne!(missing.ui_token, missing.mcp_token);
        assert_eq!(missing.ui_peer.mode, "off");
        assert_eq!(missing.mcp_peer.mode, "off");

        fs::write(&path, "{not valid json").unwrap();
        let LoadOutcome::Invalid { settings: recovered, reason } = load_settings(&path) else {
            panic!("corrupted file must be reported as invalid");
        };
        assert!(reason.contains("could not be parsed"));
        assert!(recovered.ui_enabled);
        assert!(recovered.mcp_enabled);
        assert_eq!(recovered.ui_port, 9229);
        assert_eq!(recovered.mcp_port, 9228);
    }

    // BUG-133: an invalid file is reported and never overwritten at startup.
    #[test]
    fn startup_leaves_out_of_range_port_file_untouched() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = r#"{
            "uiPort": 70000,
            "uiToken": "my-ui-token-AAAA",
            "mcpToken": "my-mcp-token-BBBB",
            "uiPeer": {"mode": "consumer-connect", "remoteUrl": "ws://10.0.0.8:9231/peer", "peerToken": "paired-peer-token-CCCC"}
        }"#;
        fs::write(&path, original).unwrap();

        let (settings, message) = load_startup_settings(&path);
        let message = message.expect("invalid file must produce a message");
        assert!(message.contains(&path.display().to_string()));
        assert!(message.contains("could not be parsed"));
        assert!(message.contains("left unchanged"));
        assert!(message.contains("restart the app"));
        assert_eq!(settings.ui_port, 9229);
        assert_eq!(fs::read(&path).unwrap(), original.as_bytes());
    }

    #[test]
    fn startup_leaves_broken_json_file_untouched() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = b"{not valid json";
        fs::write(&path, original).unwrap();

        let (_, message) = load_startup_settings(&path);
        assert!(message.unwrap().contains("could not be parsed"));
        assert_eq!(fs::read(&path).unwrap(), original);
    }

    #[test]
    fn startup_reports_validation_reason_and_keeps_file() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = r#"{"uiToken": "short", "mcpToken": "my-mcp-token-BBBB"}"#;
        fs::write(&path, original).unwrap();

        let (_, message) = load_startup_settings(&path);
        let message = message.unwrap();
        assert!(message.contains("UI token must be at least 8 characters long. The file"));
        assert!(!message.contains(".."));
        assert_eq!(fs::read(&path).unwrap(), original.as_bytes());
    }

    #[test]
    fn startup_saves_defaults_when_file_is_missing() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");

        let (settings, message) = load_startup_settings(&path);
        assert!(message.is_none());
        assert!(path.exists());
        let LoadOutcome::Loaded(reloaded) = load_settings(&path) else {
            panic!("saved defaults must load");
        };
        assert_eq!(reloaded, settings);
    }

    #[test]
    fn migrates_legacy_single_token_and_remote_mode_cleanly() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let legacy_json = r#"{
            "mode": "remote",
            "uiPort": 9330,
            "mcpPort": 9328,
            "token": "legacy-ui-token-123",
            "remoteUrl": "https://devtools.example.com",
            "remoteBearerToken": "old-bearer"
        }"#;
        fs::write(&path, legacy_json).unwrap();

        let migrated = load_settings(&path).into_settings();
        assert!(migrated.ui_enabled);
        assert!(migrated.mcp_enabled);
        assert_eq!(migrated.ui_port, 9330);
        assert_eq!(migrated.mcp_port, 9328);
        assert_eq!(migrated.ui_token, "legacy-ui-token-123");
        assert!(migrated.mcp_token.len() >= 8);
        assert_ne!(migrated.mcp_token, migrated.ui_token);
        assert_eq!(migrated.ui_peer.mode, "off");
        assert_eq!(migrated.mcp_peer.mode, "off");

        save_settings(&path, &migrated).unwrap();
        let saved_raw = fs::read_to_string(&path).unwrap();
        assert!(!saved_raw.contains("\"remoteUrl\": \"https://devtools.example.com\""));
        assert!(!saved_raw.contains("remoteBearerToken"));
        assert!(!saved_raw.contains("\"token\":"));
    }

    #[test]
    fn validates_independent_ui_mcp_combinations() {
        let mut custom = AppSettings::default();
        custom.ui_port = 9330;
        custom.mcp_port = 9328;
        custom.ui_token = "ui-token-1234".to_string();
        custom.mcp_token = "mcp-token-5678".to_string();
        assert!(validate_settings(&custom).is_ok());

        // Same port rejected when both enabled
        let mut same_port = custom.clone();
        same_port.mcp_port = 9330;
        assert!(validate_settings(&same_port).is_err());

        // Same port allowed when UI is disabled (E3)
        same_port.ui_enabled = false;
        assert!(validate_settings(&same_port).is_ok());

        // Both disabled allowed even with short tokens (E4)
        let mut both_off = custom.clone();
        both_off.ui_enabled = false;
        both_off.mcp_enabled = false;
        both_off.ui_token = String::new();
        both_off.mcp_token = String::new();
        assert!(validate_settings(&both_off).is_ok());

        // Short token rejected when enabled
        let mut short_mcp = custom.clone();
        short_mcp.mcp_token = "short".to_string();
        assert!(validate_settings(&short_mcp).is_err());

        // E28: 4-port active collision matrix (peer listen port colliding with MCP or peer port)
        let mut peer_conflict = custom.clone();
        peer_conflict.ui_peer.mode = "host-listen".to_string();
        peer_conflict.ui_peer.listen_port = custom.mcp_port;
        peer_conflict.ui_peer.peer_token = "peer-secret-1234".to_string();
        assert!(validate_settings(&peer_conflict).is_err());

        peer_conflict.ui_peer.listen_port = 9231;
        peer_conflict.mcp_peer.mode = "host-listen".to_string();
        peer_conflict.mcp_peer.listen_port = 9231;
        peer_conflict.mcp_peer.peer_token = "peer-secret-5678".to_string();
        assert!(validate_settings(&peer_conflict).is_err());

        peer_conflict.mcp_peer.listen_port = 9230;
        assert!(validate_settings(&peer_conflict).is_ok());

        // Connect mode requires ws:// or wss:// URL
        let mut bad_connect = custom.clone();
        bad_connect.ui_peer.mode = "consumer-connect".to_string();
        bad_connect.ui_peer.peer_token = "peer-secret-1234".to_string();
        bad_connect.ui_peer.remote_url = "https://bad.example.com".to_string();
        assert!(validate_settings(&bad_connect).is_err());
        bad_connect.ui_peer.remote_url = "wss://".to_string();
        assert!(validate_settings(&bad_connect).is_err());
        bad_connect.ui_peer.remote_url = "ws://127.0.0.1:9231/peer".to_string();
        assert!(validate_settings(&bad_connect).is_ok());
        bad_connect.ui_peer.remote_url = "wss://peer.example.com:9231/peer".to_string();
        assert!(validate_settings(&bad_connect).is_ok());

        // FEAT-025: a listener may wait for pairing without a token; a connecting peer may not,
        // and a token that is set must still be at least 8 characters.
        let mut pairing = custom.clone();
        pairing.ui_peer.mode = "host-listen".to_string();
        pairing.ui_peer.listen_port = 9231;
        pairing.ui_peer.peer_token = String::new();
        assert!(validate_settings(&pairing).is_ok());
        pairing.ui_peer.peer_token = "short".to_string();
        assert!(validate_settings(&pairing).is_err());
        bad_connect.ui_peer.peer_token = String::new();
        assert!(validate_settings(&bad_connect).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn writes_the_settings_file_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("behavon-settings-perm-{}", std::process::id()));
        let path = dir.join("settings.json");
        save_settings(&path, &AppSettings::default()).unwrap();
        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn parses_profile_argument_and_blocks_path_traversal() {
        assert_eq!(parse_profile_arg(["app"]).unwrap(), None);
        assert_eq!(
            parse_profile_arg(["app", "--profile", "machine-a"]).unwrap(),
            Some("machine-a".to_string())
        );
        assert_eq!(
            parse_profile_arg(["app", "--profile=machine_b"]).unwrap(),
            Some("machine_b".to_string())
        );
        assert!(parse_profile_arg(["app", "--profile"]).is_err());
        assert!(parse_profile_arg(["app", "--profile="]).is_err());
        assert!(parse_profile_arg(["app", "--profile", "../escape"]).is_err());
        assert!(parse_profile_arg(["app", "--profile", "a/b"]).is_err());
        assert!(parse_profile_arg(["app", "--profile", "a\\b"]).is_err());
    }

    #[test]
    fn block_count_boundaries_preserve_file_on_invalid_save() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let original = AppSettings::default();
        save_settings(&path, &original).unwrap();
        let before = fs::read(&path).unwrap();
        for delayed in [true, false] {
            for count in [1, 1_000_000, 0, 1_000_001, u32::MAX] {
                let mut candidate = original.clone();
                if delayed {
                    candidate.block_after_delayed_failures = count;
                } else {
                    candidate.block_after_permanent_failures = count;
                }
                if count == 1 || count == 1_000_000 {
                    assert!(validate_settings(&candidate).is_ok());
                } else {
                    assert!(save_settings(&path, &candidate).is_err());
                    assert_eq!(fs::read(&path).unwrap(), before);
                }
            }
        }
    }

    // FEAT-047: the block counts live in settings.json; files without them get the defaults.
    #[test]
    fn stores_block_counts_with_defaults_and_rejects_zero() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, r#"{"uiToken":"ui-token-1234","mcpToken":"mcp-token-1234"}"#).unwrap();
        let loaded = load_settings(&path).into_settings();
        assert_eq!(loaded.block_after_delayed_failures, 3);
        assert_eq!(loaded.block_after_permanent_failures, 1);

        let mut custom = AppSettings::default();
        custom.block_after_delayed_failures = 5;
        custom.block_after_permanent_failures = 2;
        save_settings(&path, &custom).unwrap();
        let LoadOutcome::Loaded(reloaded) = load_settings(&path) else {
            panic!("saved settings must load");
        };
        assert_eq!(reloaded.block_after_delayed_failures, 5);
        assert_eq!(reloaded.block_after_permanent_failures, 2);

        custom.block_after_delayed_failures = 0;
        assert!(validate_settings(&custom).is_err());
    }
}
