mod editor;
pub mod embedded;
pub mod settings;
pub mod sidecar;

use reqwest::Client;
use serde::Serialize;
use settings::{
    load_startup_settings, normalize_settings, parse_profile_arg, save_settings,
    validate_settings,
    AppSettings, PeerSettings,
};
use sidecar::SidecarManager;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;

/// BUG-232: total time limit of one sidecar control request (peer config, status, token, pairing).
const SIDECAR_CONTROL_TIMEOUT: Duration = Duration::from_secs(10);

/// BUG-232: limits only connecting. The proxy carries remote peer queries that may rightly take longer
/// than any fixed total; the sidecar ends a silent query itself. `read_timeout` also counts the wait for
/// the response headers, which the sidecar sends only after the whole peer answer arrived.
fn app_http_client(connect_timeout: Duration) -> Client {
    Client::builder()
        .connect_timeout(connect_timeout)
        .build()
        .unwrap_or_else(|_| Client::new())
}

type SharedController = Arc<tauri::async_runtime::Mutex<AppController>>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeAppState {
    /// REVIEW-160: `starting` until the background startup has installed the sidecars.
    pub startup_phase: StartupPhase,
    pub settings: AppSettings,
    pub ui_sidecar_ready: bool,
    pub mcp_sidecar_ready: bool,
    pub active_ui_http_url: Option<String>,
    pub active_ui_bridge_url: Option<String>,
    pub active_mcp_http_url: Option<String>,
    pub active_mcp_bridge_url: Option<String>,
    pub last_error: Option<String>,
}

/// REVIEW-160: sidecars are extracted, spawned and awaited off the event loop thread after the window opens.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum StartupPhase {
    Starting,
    Ready,
    Failed,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyApiResponse {
    pub status: u16,
    pub body: String,
    pub content_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimePeerStatus {
    pub ui: Option<serde_json::Value>,
    pub mcp: Option<serde_json::Value>,
    pub ui_sidecar_ready: bool,
    pub mcp_sidecar_ready: bool,
}

struct AppController {
    config_path: PathBuf,
    manager: SidecarManager,
    last_error: Option<String>,
    /// BUG-133: set when settings.json was invalid at startup and the user has not saved settings since.
    /// While set, only an explicit settings apply may write the file.
    invalid_settings_message: Option<String>,
    http_client: Client,
    /// Removes the temp directory that release-mode sidecars were extracted into. `none()` in debug.
    extraction: embedded::ExtractionGuard,
    /// REVIEW-160: set by the background startup once it has installed `manager` and `extraction`.
    startup_phase: StartupPhase,
    /// REVIEW-160: set on app exit. A startup that finishes afterwards stops and cleans up what it built.
    shutdown_requested: bool,
    /// REVIEW-160: the background startup thread, joined on exit so its temp directory is removed.
    startup_task: Option<std::thread::JoinHandle<()>>,
    /// REVIEW-160: read by the startup without the lock; set on exit so readiness waits stop at once.
    cancel_startup: Arc<AtomicBool>,
}

impl AppController {
    fn snapshot(&self) -> RuntimeAppState {
        let ui_ready = self.manager.ui_ready_info();
        let mcp_ready = self.manager.mcp_ready_info();
        let settings = self.manager.settings().clone();
        RuntimeAppState {
            startup_phase: self.startup_phase,
            settings,
            ui_sidecar_ready: ui_ready.is_some(),
            mcp_sidecar_ready: mcp_ready.is_some(),
            active_ui_http_url: ui_ready.map(|r| r.http_url.clone()),
            active_ui_bridge_url: ui_ready.map(|r| r.bridge_url.clone()),
            active_mcp_http_url: mcp_ready.map(|r| r.http_url.clone()),
            active_mcp_bridge_url: mcp_ready.map(|r| r.bridge_url.clone()),
            last_error: self.last_error.clone(),
        }
    }

    /// REVIEW-125: clears sidecars that exited unexpectedly and records which one stopped in
    /// `last_error`, so the banner shows it instead of the UI silently falling back to offline mode.
    fn reap_exited_sidecars(&mut self) {
        let exited = self.manager.reap_exited();
        if exited.is_empty() {
            return;
        }
        let names = exited.iter().map(|kind| kind.label()).collect::<Vec<_>>().join(" and ");
        let message = format!(
            "The local {names} server stopped unexpectedly. Save in Settings to start it again."
        );
        self.last_error = match self.last_error.take() {
            Some(previous) => Some(format!("{previous} {message}")),
            None => Some(message),
        };
    }
}

#[tauri::command]
async fn get_runtime_state(state: State<'_, SharedController>) -> Result<RuntimeAppState, String> {
    let mut guard = state.lock().await;
    guard.reap_exited_sidecars();
    Ok(guard.snapshot())
}

fn sidecar_base_url(http_url: &str) -> String {
    http_url
        .trim()
        .trim_end_matches('/')
        .strip_suffix("/mcp")
        .unwrap_or_else(|| http_url.trim().trim_end_matches('/'))
        .to_string()
}

async fn post_local_peer_config(
    client: &Client,
    http_url: &str,
    token: &str,
    peer: &PeerSettings,
    timeout: Duration,
) -> Result<(), String> {
    let base = sidecar_base_url(http_url);
    if !is_loopback_http_url(&base) {
        return Err("Peer control only allows loopback 127.0.0.1 targets".to_string());
    }
    let full_url = format!("{base}/api/peer/config");
    let body = serde_json::to_string(peer).map_err(|e| format!("Failed serializing peer config: {e}"))?;
    let resp = client
        .post(&full_url)
        .timeout(timeout)
        .bearer_auth(token)
        .header("Content-Type", "application/json; charset=utf-8")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("Failed contacting {full_url}: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        let msg = serde_json::from_str::<serde_json::Value>(&text)
            .ok()
            .and_then(|v| v.get("error").and_then(|e| e.as_str()).map(|s| s.to_string()))
            .unwrap_or_else(|| format!("HTTP {status}: {text}"));
        return Err(msg);
    }
    Ok(())
}

async fn fetch_local_peer_status(
    client: &Client,
    http_url: &str,
    token: &str,
    timeout: Duration,
) -> Option<serde_json::Value> {
    let base = sidecar_base_url(http_url);
    if !is_loopback_http_url(&base) {
        return None;
    }
    let full_url = format!("{base}/api/peer/status");
    let resp = client.get(&full_url).timeout(timeout).bearer_auth(token).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let text = resp.text().await.ok()?;
    let json = serde_json::from_str::<serde_json::Value>(&text).ok()?;
    json.get("result").cloned()
}

async fn fetch_local_peer_token(
    client: &Client,
    http_url: &str,
    token: &str,
    timeout: Duration,
) -> Option<String> {
    let base = sidecar_base_url(http_url);
    if !is_loopback_http_url(&base) {
        return None;
    }
    let full_url = format!("{base}/api/peer/token");
    let resp = client.get(&full_url).timeout(timeout).bearer_auth(token).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let text = resp.text().await.ok()?;
    let json = serde_json::from_str::<serde_json::Value>(&text).ok()?;
    json.get("result")
        .and_then(|r| r.get("peerToken"))
        .and_then(|t| t.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn persist_paired_peer_credentials(
    guard: &mut AppController,
    target: &str,
    peer_token: &str,
    remote_url: Option<&str>,
) -> Result<(), String> {
    let clean_token = peer_token.trim();
    if clean_token.is_empty() {
        return Ok(());
    }
    let mut next_settings = guard.manager.settings().clone();
    let changed = match target {
        "ui" => {
            let mut updated = false;
            if next_settings.ui_peer.peer_token != clean_token {
                next_settings.ui_peer.peer_token = clean_token.to_string();
                updated = true;
            }
            if let Some(url) = remote_url.map(str::trim).filter(|u| !u.is_empty()) {
                if next_settings.ui_peer.remote_url != url {
                    next_settings.ui_peer.remote_url = url.to_string();
                    updated = true;
                }
            }
            updated
        }
        "mcp" => {
            let mut updated = false;
            if next_settings.mcp_peer.peer_token != clean_token {
                next_settings.mcp_peer.peer_token = clean_token.to_string();
                updated = true;
            }
            if let Some(url) = remote_url.map(str::trim).filter(|u| !u.is_empty()) {
                if next_settings.mcp_peer.remote_url != url {
                    next_settings.mcp_peer.remote_url = url.to_string();
                    updated = true;
                }
            }
            updated
        }
        _ => false,
    };
    if !changed {
        return Ok(());
    }
    if let Some(message) = guard.invalid_settings_message.clone() {
        // BUG-133: the invalid file stays untouched until the user saves settings explicitly.
        guard.last_error = Some(format!(
            "{message} The new {target} peer credentials are kept in memory only and were not written to the file; save settings to write them."
        ));
    } else {
        save_settings(&guard.config_path, &next_settings)?;
    }
    guard
        .manager
        .update_non_restart_settings(next_settings);
    Ok(())
}

/// Pairing on a running sidecar: `start`, `cancel` and `accept` POST to `/api/peer/pair/<action>`;
/// `token` reads the token the sidecar uses after a pairing. Persists issued tokens immediately (BUG-112).
#[tauri::command]
async fn peer_pairing(
    target: String,
    action: String,
    body: Option<serde_json::Value>,
    state: State<'_, SharedController>,
) -> Result<serde_json::Value, String> {
    execute_peer_pairing(target, action, body, &state, SIDECAR_CONTROL_TIMEOUT).await
}

async fn execute_peer_pairing(
    target: String,
    action: String,
    body: Option<serde_json::Value>,
    controller: &SharedController,
    timeout: Duration,
) -> Result<serde_json::Value, String> {
    let (ready, client) = {
        let mut guard = controller.lock().await;
        guard.reap_exited_sidecars();
        let ready = match target.as_str() {
            "ui" => guard.manager.ui_ready_info(),
            "mcp" => guard.manager.mcp_ready_info(),
            other => return Err(format!("Unknown pairing target: {other}")),
        }
        .map(|r| (r.http_url.clone(), r.token.clone()));
        (ready, guard.http_client.clone())
    };
    let Some((http_url, token)) = ready else {
        return Err(format!("The {target} server is not running; save the peer settings first."));
    };
    let base = sidecar_base_url(&http_url);
    if !is_loopback_http_url(&base) {
        return Err("Peer control only allows loopback 127.0.0.1 targets".to_string());
    }
    let request = match action.as_str() {
        "start" | "cancel" | "accept" => client
            .post(format!("{base}/api/peer/pair/{action}"))
            .header("Content-Type", "application/json; charset=utf-8")
            .body(body.unwrap_or_else(|| serde_json::json!({})).to_string()),
        "token" => client.get(format!("{base}/api/peer/token")),
        other => return Err(format!("Unknown pairing action: {other}")),
    };
    let resp = request
        .timeout(timeout)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| format!("Failed contacting the {target} server: {e}"))?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    let json = serde_json::from_str::<serde_json::Value>(&text).unwrap_or(serde_json::Value::Null);
    if !status.is_success() {
        return Err(json
            .get("error")
            .and_then(|e| e.as_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("HTTP {status}: {text}")));
    }
    let result = json.get("result").cloned().unwrap_or(serde_json::Value::Null);
    if action == "accept" || action == "token" {
        if let Some(peer_token) = result.get("peerToken").and_then(|v| v.as_str()) {
            let remote_url = result.get("remoteUrl").and_then(|v| v.as_str());
            let mut guard = controller.lock().await;
            if let Err(err) = persist_paired_peer_credentials(&mut guard, &target, peer_token, remote_url) {
                guard.last_error = Some(err.clone());
                return Err(err);
            }
        }
    }
    Ok(result)
}

#[tauri::command]
async fn get_peer_status(state: State<'_, SharedController>) -> Result<RuntimePeerStatus, String> {
    execute_get_peer_status(&state).await
}

async fn execute_get_peer_status(controller: &SharedController) -> Result<RuntimePeerStatus, String> {
    let (ui_target, mcp_target, ui_ready, mcp_ready, client) = {
        let mut guard = controller.lock().await;
        guard.reap_exited_sidecars();
        let ui = guard
            .manager
            .ui_ready_info()
            .map(|r| (r.http_url.clone(), r.token.clone()));
        let mcp = guard
            .manager
            .mcp_ready_info()
            .map(|r| (r.http_url.clone(), r.token.clone()));
        (ui.clone(), mcp.clone(), ui.is_some(), mcp.is_some(), guard.http_client.clone())
    };
    let ui_status = match ui_target.as_ref() {
        Some((url, tok)) => fetch_local_peer_status(&client, url, tok, SIDECAR_CONTROL_TIMEOUT).await,
        None => None,
    };
    let mcp_status = match mcp_target.as_ref() {
        Some((url, tok)) => fetch_local_peer_status(&client, url, tok, SIDECAR_CONTROL_TIMEOUT).await,
        None => None,
    };

    // BUG-112: if a listening sidecar completed pairing while SettingsModal was closed, fetch and persist
    // its issued peer token immediately so closing Settings or restarting the app never loses the key.
    let ui_paired = ui_status
        .as_ref()
        .and_then(|s| s.get("pairing"))
        .and_then(|p| p.get("state"))
        .and_then(|st| st.as_str())
        == Some("paired");
    if ui_paired {
        if let Some((url, tok)) = ui_target.as_ref() {
            if let Some(peer_tok) = fetch_local_peer_token(&client, url, tok, SIDECAR_CONTROL_TIMEOUT).await {
                let mut guard = controller.lock().await;
                if let Err(err) = persist_paired_peer_credentials(&mut guard, "ui", &peer_tok, None) {
                    guard.last_error = Some(err);
                }
            }
        }
    }

    let mcp_paired = mcp_status
        .as_ref()
        .and_then(|s| s.get("pairing"))
        .and_then(|p| p.get("state"))
        .and_then(|st| st.as_str())
        == Some("paired");
    if mcp_paired {
        if let Some((url, tok)) = mcp_target.as_ref() {
            if let Some(peer_tok) = fetch_local_peer_token(&client, url, tok, SIDECAR_CONTROL_TIMEOUT).await {
                let mut guard = controller.lock().await;
                if let Err(err) = persist_paired_peer_credentials(&mut guard, "mcp", &peer_tok, None) {
                    guard.last_error = Some(err);
                }
            }
        }
    }

    Ok(RuntimePeerStatus {
        ui: ui_status,
        mcp: mcp_status,
        ui_sidecar_ready: ui_ready,
        mcp_sidecar_ready: mcp_ready,
    })
}

async fn execute_apply_settings(
    mut settings: AppSettings,
    controller: &SharedController,
) -> Result<RuntimeAppState, String> {
    normalize_settings(&mut settings);
    validate_settings(&settings)?;

    // REVIEW-160: a full restart now would race the background startup for the same ports.
    if controller.lock().await.startup_phase == StartupPhase::Starting {
        return Err(STILL_STARTING_MESSAGE.to_string());
    }

    // Check whether only peer settings changed so we can reconfigure dynamically without
    // restarting sidecars or dropping live/offline/MCP sessions (E20).
    // Only take the fast-path when every enabled sidecar is actually running; if an enabled
    // sidecar is stopped (e.g. failed at startup due to EADDRINUSE), fall through to full restart.
    // BUG-231: an editor-only change takes it even then. It is saved first, then only the stopped
    // sidecars are started, so a sidecar that still cannot start neither blocks the save nor
    // restarts the running one.
    let dynamic_targets = {
        let mut guard = controller.lock().await;
        guard.reap_exited_sidecars();
        let prev = guard.manager.settings();
        let local_same = prev.ui_enabled == settings.ui_enabled
            && prev.mcp_enabled == settings.mcp_enabled
            && prev.ui_port == settings.ui_port
            && prev.mcp_port == settings.mcp_port
            && prev.ui_token == settings.ui_token
            && prev.mcp_token == settings.mcp_token
            // The block counts are sidecar arguments: changing them restarts the sidecars (FEAT-047).
            && prev.block_after_delayed_failures == settings.block_after_delayed_failures
            && prev.block_after_permanent_failures == settings.block_after_permanent_failures;
        let all_enabled_running = (!settings.ui_enabled || guard.manager.ui_ready_info().is_some())
            && (!settings.mcp_enabled || guard.manager.mcp_ready_info().is_some());
        let editor_only = prev.ui_peer == settings.ui_peer && prev.mcp_peer == settings.mcp_peer
            && (prev.editor != settings.editor || prev.editor_command != settings.editor_command
                || prev.project_roots != settings.project_roots);
        if local_same && (all_enabled_running || editor_only) {
            let ui_target = if settings.ui_enabled && prev.ui_peer != settings.ui_peer {
                guard
                    .manager
                    .ui_ready_info()
                    .map(|r| (r.http_url.clone(), r.token.clone(), prev.ui_peer.clone()))
            } else {
                None
            };
            let mcp_target = if settings.mcp_enabled && prev.mcp_peer != settings.mcp_peer {
                guard
                    .manager
                    .mcp_ready_info()
                    .map(|r| (r.http_url.clone(), r.token.clone(), prev.mcp_peer.clone()))
            } else {
                None
            };
            Some((ui_target, mcp_target, guard.http_client.clone()))
        } else {
            None
        }
    };

    if let Some((ui_target, mcp_target, client)) = dynamic_targets {
        if let Some((ref ui_url, ref ui_tok, _)) = ui_target {
            if let Err(err) = post_local_peer_config(&client, ui_url, ui_tok, &settings.ui_peer, SIDECAR_CONTROL_TIMEOUT).await {
                let mut guard = controller.lock().await;
                guard.last_error = Some(err.clone());
                return Err(err);
            }
        }
        if let Some((ref mcp_url, ref mcp_tok, _)) = mcp_target {
            if let Err(err) = post_local_peer_config(&client, mcp_url, mcp_tok, &settings.mcp_peer, SIDECAR_CONTROL_TIMEOUT).await {
                if let Some((ref ui_url, ref ui_tok, ref prev_ui_peer)) = ui_target {
                    let _ = post_local_peer_config(&client, ui_url, ui_tok, prev_ui_peer, SIDECAR_CONTROL_TIMEOUT).await;
                }
                let mut guard = controller.lock().await;
                guard.last_error = Some(err.clone());
                return Err(err);
            }
        }
        let controller_clone = Arc::clone(controller);
        // Starting a stopped sidecar waits for its ready line, so this runs on a blocking thread.
        let saved = tauri::async_runtime::spawn_blocking(move || {
            let mut guard = controller_clone.blocking_lock();
            save_settings(&guard.config_path, &settings)?;
            guard.manager.update_non_restart_settings(settings);
            guard.invalid_settings_message = None;
            // The settings are saved, so a start failure is reported in last_error, not as Err.
            guard.last_error = guard.manager.start_missing().err();
            Ok(guard.snapshot())
        })
        .await
        .unwrap_or_else(|e| Err(format!("Failed to apply settings: {e}")));
        let save_err = match saved {
            Ok(snapshot) => return Ok(snapshot),
            Err(err) => err,
        };
        if let Some((ref mcp_url, ref mcp_tok, ref prev_mcp_peer)) = mcp_target {
            let _ = post_local_peer_config(&client, mcp_url, mcp_tok, prev_mcp_peer, SIDECAR_CONTROL_TIMEOUT).await;
        }
        if let Some((ref ui_url, ref ui_tok, ref prev_ui_peer)) = ui_target {
            let _ = post_local_peer_config(&client, ui_url, ui_tok, prev_ui_peer, SIDECAR_CONTROL_TIMEOUT).await;
        }
        let mut guard = controller.lock().await;
        guard.last_error = Some(save_err.clone());
        return Err(save_err);
    }

    let controller_clone = Arc::clone(controller);
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = controller_clone.blocking_lock();
        let prev = guard.manager.settings().clone();
        match guard.manager.apply_settings(settings.clone()) {
            Ok(()) => {
                if let Err(save_err) = save_settings(&guard.config_path, &settings) {
                    // BUG-052: keep running sidecars and persisted settings consistent.
                    let rollback_msg = match guard.manager.apply_settings(prev) {
                        Ok(()) => format!(
                            "Failed to persist settings (rolled back to previous settings): {save_err}"
                        ),
                        Err(rb_err) => format!(
                            "Failed to persist settings ({save_err}); rollback also failed: {rb_err}"
                        ),
                    };
                    guard.last_error = Some(rollback_msg.clone());
                    return Err(rollback_msg);
                }
                guard.last_error = None;
                guard.invalid_settings_message = None;
                Ok(guard.snapshot())
            }
            Err(err) => {
                guard.last_error = Some(err.clone());
                Err(err)
            }
        }
    })
    .await
    .map_err(|e| format!("Failed to apply settings: {e}"))?
}

#[tauri::command]
async fn apply_settings(
    settings: AppSettings,
    state: State<'_, SharedController>,
) -> Result<RuntimeAppState, String> {
    execute_apply_settings(settings, &state).await
}

const STILL_STARTING_MESSAGE: &str =
    "The local servers are still starting. Apply the settings again once startup finishes.";

/// REVIEW-160: runs `build` (extraction, spawn and readiness waits) without holding the controller lock,
/// then installs the result. If the app exited meanwhile, stops the sidecars and removes the temp
/// directory instead.
fn run_startup<F>(controller: &SharedController, build: F)
where
    F: FnOnce(AppSettings, Arc<AtomicBool>) -> (SidecarManager, embedded::ExtractionGuard, Option<String>),
{
    let (settings, cancel) = {
        let guard = controller.blocking_lock();
        (guard.manager.settings().clone(), Arc::clone(&guard.cancel_startup))
    };
    let (mut manager, mut extraction, sidecar_error) = build(settings, cancel);
    let mut guard = controller.blocking_lock();
    if guard.shutdown_requested {
        drop(guard);
        manager.stop();
        extraction.cleanup();
        return;
    }
    guard.startup_phase = if sidecar_error.is_some() {
        StartupPhase::Failed
    } else {
        StartupPhase::Ready
    };
    guard.last_error = match (guard.last_error.take(), sidecar_error) {
        (Some(a), Some(b)) => Some(format!("{a} {b}")),
        (a, b) => a.or(b),
    };
    guard.manager = manager;
    guard.extraction = extraction;
}

/// REVIEW-160: marks the exit, stops what is installed, then waits for a startup still in flight so it
/// can clean up its own sidecars and temp directory before the process ends.
fn shutdown(controller: &SharedController) {
    let task = {
        let mut guard = controller.blocking_lock();
        guard.shutdown_requested = true;
        guard.cancel_startup.store(true, Ordering::SeqCst);
        // Stop both UI and MCP sidecars in parallel so extracted files are released before
        // removing the temporary extraction directory.
        guard.manager.stop();
        guard.extraction.cleanup();
        guard.startup_task.take()
    };
    if let Some(task) = task {
        let _ = task.join();
    }
}

fn is_loopback_http_url(base_url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(base_url.trim()) else {
        return false;
    };
    if parsed.scheme() != "http" {
        return false;
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return false;
    }
    if parsed.port().is_none() {
        return false;
    }
    matches!(
        parsed.host_str(),
        Some("127.0.0.1") | Some("localhost") | Some("[::1]")
    )
}

async fn execute_proxy_request(
    controller: &SharedController,
    path: String,
    method: String,
    body: Option<String>,
) -> Result<ProxyApiResponse, String> {
    let (target_base, bearer, client) = {
        let mut guard = controller.lock().await;
        guard.reap_exited_sidecars();
        let Some(ready) = guard.manager.ui_ready_info() else {
            return Err("Local UI sidecar is not running".to_string());
        };
        if !is_loopback_http_url(&ready.http_url) {
            return Err("Local API proxy only allows loopback 127.0.0.1 targets".to_string());
        }
        let bearer = if ready.token.trim().is_empty() {
            None
        } else {
            Some(ready.token.clone())
        };
        (ready.http_url.clone(), bearer, guard.http_client.clone())
    };

    let normalized_path = if path.starts_with('/') {
        path
    } else {
        format!("/{path}")
    };
    let full_url = format!("{target_base}{normalized_path}");

    let req_method = reqwest::Method::from_bytes(method.as_bytes())
        .map_err(|e| format!("Invalid HTTP method '{method}': {e}"))?;
    let mut req = client.request(req_method, &full_url);
    if let Some(token) = bearer {
        req = req.bearer_auth(token);
    }
    if let Some(payload) = body {
        req = req
            .header("Content-Type", "application/json; charset=utf-8")
            .body(payload);
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Failed to reach DevTools server at {full_url}: {e}"))?;
    let status = resp.status().as_u16();
    let content_type = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/json; charset=utf-8")
        .to_string();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("Failed reading response body: {e}"))?;

    Ok(ProxyApiResponse {
        status,
        body: text,
        content_type,
    })
}

#[tauri::command]
async fn proxy_api(
    path: String,
    method: String,
    body: Option<String>,
    state: State<'_, SharedController>,
) -> Result<ProxyApiResponse, String> {
    execute_proxy_request(&state, path, method, body).await
}

#[tauri::command]
async fn save_json_file(filename: String, content: String, app: AppHandle) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let selected = app
            .dialog()
            .file()
            .set_file_name(&filename)
            .add_filter("JSON", &["json"])
            .blocking_save_file();
        let Some(file_path) = selected else {
            return Ok(false);
        };
        let path_buf = file_path
            .into_path()
            .map_err(|e| format!("Unsupported save path: {e}"))?;
        fs::write(&path_buf, content).map_err(|e| format!("Failed to save file: {e}"))?;
        Ok(true)
    })
    .await
    .map_err(|e| format!("Failed to save file: {e}"))?
}

#[tauri::command]
async fn open_in_editor(
    app: AppHandle,
    controller: State<'_, SharedController>,
    location: editor::Location,
) -> Result<(), String> {
    let controller = controller.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        location.validate()?;
        let root = location.origin.as_ref().and_then(|origin| {
            controller.blocking_lock().manager.settings().project_roots.get(origin).cloned()
        });
        let mut selected = None;
        let file = match location.resolve(root.as_deref()) {
            Ok(file) => file,
            Err(error) => {
                let Some(origin) = &location.origin else {
                    return Err(error);
                };
                let folder = app.dialog().file()
                    .set_title(format!("Select project folder for {origin}"))
                    .blocking_pick_folder()
                    .ok_or("Project folder selection cancelled")?
                    .into_path().map_err(|_| "Invalid project folder")?;
                let folder = folder.to_str().ok_or("Invalid project folder")?;
                let file = location.resolve(Some(folder))?;
                selected = Some((origin.clone(), folder.to_owned()));
                file
            }
        };
        let mut guard = controller.blocking_lock();
        if let Some((origin, folder)) = selected {
            if guard.invalid_settings_message.is_some() {
                return Err("Save valid settings before remembering a project folder".into());
            }
            let mut next = guard.manager.settings().clone();
            next.project_roots.insert(origin, folder);
            save_settings(&guard.config_path, &next)?;
            guard.manager.update_non_restart_settings(next);
        }
        editor::launch(guard.manager.settings(), &location, &file)
    }).await.map_err(|error| error.to_string())?
}

/// Release: decrypt and extract the embedded sidecars into a temp directory and run from there, so the
/// app is a single executable with both UI and MCP servers bundled inside.
#[cfg(not(debug_assertions))]
fn build_sidecars(
    settings: AppSettings,
    cancel: Arc<AtomicBool>,
) -> (SidecarManager, embedded::ExtractionGuard, Option<String>) {
    match embedded::extract_sidecars() {
        Ok((guard, ui_path, mcp_path)) => {
            let mut manager = SidecarManager::new(
                sidecar::SidecarCommand::Binary(ui_path),
                sidecar::SidecarCommand::Binary(mcp_path),
                settings,
            );
            manager.set_cancel(cancel);
            let start_err = manager.start_from_settings().err();
            (manager, guard, start_err)
        }
        Err(extract_err) => {
            // BUG-052: never panic silently under windows_subsystem="windows"; boot UI with error banner.
            let manager = SidecarManager::new(
                sidecar::SidecarCommand::Binary(PathBuf::from("behavon-devtools-ui-sidecar")),
                sidecar::SidecarCommand::Binary(PathBuf::from("behavon-devtools-mcp-sidecar")),
                settings,
            );
            (
                manager,
                embedded::ExtractionGuard::none(),
                Some(format!("Failed to extract embedded sidecars: {extract_err}")),
            )
        }
    }
}

/// Debug: attach to servers started separately (`dev:all`), or fall back to spawning local dev CLIs.
#[cfg(debug_assertions)]
fn build_sidecars(
    settings: AppSettings,
    cancel: Arc<AtomicBool>,
) -> (SidecarManager, embedded::ExtractionGuard, Option<String>) {
    let current_exe = std::env::current_exe().ok();
    let ui_dev_fallback = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("devtools-ui")
        .join("dist")
        .join("server")
        .join("cli.js");
    let mcp_dev_fallback = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("devtools-mcp")
        .join("dist")
        .join("cli.js");

    let ui_cmd =
        sidecar::resolve_ui_sidecar_command(current_exe.as_deref(), Some(&ui_dev_fallback));
    let mcp_cmd =
        sidecar::resolve_mcp_sidecar_command(current_exe.as_deref(), Some(&mcp_dev_fallback));

    let mut manager = SidecarManager::new(ui_cmd, mcp_cmd, settings);
    manager.set_cancel(cancel);
    if let Some(ui_ready) = attach_from_env(
        &["BEHAVON_DEVTOOLS_ATTACH_UI_URL", "BEHAVON_DEVTOOLS_ATTACH_URL"],
        &[
            "BEHAVON_DEVTOOLS_ATTACH_UI_TOKEN",
            "BEHAVON_DEVTOOLS_ATTACH_TOKEN",
        ],
        9229,
        false,
    ) {
        manager.set_ui_attached(ui_ready);
    }
    if let Some(mcp_ready) = attach_from_env(
        &["BEHAVON_DEVTOOLS_ATTACH_MCP_URL"],
        &["BEHAVON_DEVTOOLS_ATTACH_MCP_TOKEN"],
        9228,
        true,
    ) {
        manager.set_mcp_attached(mcp_ready);
    }
    let start_err = manager.start_from_settings().err();
    (manager, embedded::ExtractionGuard::none(), start_err)
}

#[cfg(debug_assertions)]
fn attach_from_env(
    url_vars: &[&str],
    token_vars: &[&str],
    default_port: u16,
    is_mcp: bool,
) -> Option<sidecar::ReadyInfo> {
    let raw_url = url_vars.iter().find_map(|k| std::env::var(k).ok())?;
    let trimmed = raw_url.trim().trim_end_matches('/').to_string();
    if trimmed.is_empty() {
        return None;
    }
    let token = token_vars
        .iter()
        .find_map(|k| std::env::var(k).ok())
        .unwrap_or_default();

    let base_for_ws = if is_mcp {
        trimmed.strip_suffix("/mcp").unwrap_or(&trimmed)
    } else {
        trimmed.as_str()
    };
    let port = base_for_ws
        .rsplit(':')
        .next()
        .and_then(|p| p.parse::<u16>().ok())
        .unwrap_or(default_port);
    let ws = if let Some(rest) = base_for_ws.strip_prefix("http://") {
        format!("ws://{rest}")
    } else if let Some(rest) = base_for_ws.strip_prefix("https://") {
        format!("wss://{rest}")
    } else {
        format!("ws://{base_for_ws}")
    };
    let bridge_url = format!("{ws}/?token={token}");
    let http_url = if is_mcp && !trimmed.ends_with("/mcp") {
        format!("{trimmed}/mcp")
    } else {
        trimmed
    };
    Some(sidecar::ReadyInfo {
        ready: true,
        http_url,
        bridge_url,
        port,
        token,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let profile = match parse_profile_arg(std::env::args().skip(1)) {
        Ok(p) => p,
        Err(err) => {
            eprintln!("Behavon DevTools argument error: {err}");
            std::process::exit(2);
        }
    };

    let mut builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    if profile.is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }));
    }

    let profile_for_setup = profile.clone();
    let app = builder
        .setup(move |app| {
            let base_config_dir = app
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("behavon-devtools"));
            let config_path = match &profile_for_setup {
                Some(name) => base_config_dir
                    .join("profiles")
                    .join(name)
                    .join("settings.json"),
                None => base_config_dir.join("settings.json"),
            };

            if let Some(ref name) = profile_for_setup {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_title(&format!("Behavon DevTools [{name}]"));
                }
            }

            let (loaded, settings_error) = load_startup_settings(&config_path);

            // REVIEW-160: placeholder manager holding the loaded settings; the background startup replaces it.
            let manager = SidecarManager::new(
                sidecar::SidecarCommand::Binary(PathBuf::from("behavon-devtools-ui-sidecar")),
                sidecar::SidecarCommand::Binary(PathBuf::from("behavon-devtools-mcp-sidecar")),
                loaded,
            );
            let invalid_settings_message = settings_error.clone();
            let last_error = settings_error;

            let http_client = app_http_client(Duration::from_secs(10));

            let controller: SharedController = Arc::new(tauri::async_runtime::Mutex::new(AppController {
                config_path,
                manager,
                last_error,
                invalid_settings_message,
                http_client,
                extraction: embedded::ExtractionGuard::none(),
                startup_phase: StartupPhase::Starting,
                shutdown_requested: false,
                startup_task: None,
            cancel_startup: Arc::new(AtomicBool::new(false)),
            }));
            // Managed before setup returns, so the window's first command already finds the controller.
            app.manage(Arc::clone(&controller));
            let for_task = Arc::clone(&controller);
            let task = std::thread::Builder::new()
                .name("behavon-devtools-startup".to_string())
                .spawn(move || run_startup(&for_task, build_sidecars))
                .map_err(|e| format!("Failed to start the sidecar startup thread: {e}"))?;
            controller.blocking_lock().startup_task = Some(task);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_runtime_state,
            get_peer_status,
            peer_pairing,
            apply_settings,
            proxy_api,
            save_json_file,
            open_in_editor,
        ])
        .build(tauri::generate_context!())
        .expect("error while building Behavon DevTools Tauri application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(controller) = app_handle.try_state::<SharedController>() {
                shutdown(&controller);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::mpsc;

    #[test]
    fn async_proxy_request_does_not_hold_controller_lock_across_network_io() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind test listener");
        let port = listener.local_addr().unwrap().port();
        let (req_seen_tx, req_seen_rx) = mpsc::channel::<()>();
        let (release_tx, release_rx) = mpsc::channel::<()>();

        let server_thread = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept client");
            let mut buf = [0u8; 512];
            let _ = stream.read(&mut buf);
            let _ = req_seen_tx.send(());
            let _ = release_rx.recv_timeout(Duration::from_secs(5));
            let body = r#"{"ok":true}"#;
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            );
            let _ = stream.write_all(response.as_bytes());
        });

        let settings = AppSettings::default();
        let mut manager = SidecarManager::new(
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-ui")),
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-mcp")),
            settings,
        );
        manager.set_ui_attached(sidecar::ReadyInfo {
            ready: true,
            http_url: format!("http://127.0.0.1:{port}"),
            bridge_url: format!("ws://127.0.0.1:{port}/?token=secret-token"),
            port,
            token: "secret-token".to_string(),
        });

        let controller: SharedController = Arc::new(tauri::async_runtime::Mutex::new(AppController {
            config_path: PathBuf::from("unused.json"),
            manager,
            last_error: None,
            invalid_settings_message: None,
            http_client: Client::builder()
                .timeout(Duration::from_secs(5))
                .build()
                .unwrap(),
            extraction: embedded::ExtractionGuard::none(),
            startup_phase: StartupPhase::Ready,
            shutdown_requested: false,
            startup_task: None,
            cancel_startup: Arc::new(AtomicBool::new(false)),
        }));

        let controller_for_req = Arc::clone(&controller);
        let resp = tauri::async_runtime::block_on(async move {
            let proxy_task = tauri::async_runtime::spawn(async move {
                execute_proxy_request(
                    &controller_for_req,
                    "/api/sessions".to_string(),
                    "GET".to_string(),
                    None,
                )
                .await
            });

            req_seen_rx
                .recv_timeout(Duration::from_secs(5))
                .expect("server received request");

            let guard = controller
                .try_lock()
                .expect("controller mutex must not be held during network I/O");
            assert!(guard.snapshot().ui_sidecar_ready);
            drop(guard);

            let _ = release_tx.send(());
            proxy_task.await.expect("join proxy task")
        })
        .expect("proxy_api succeeded");

        server_thread.join().expect("server thread finished");
        assert_eq!(resp.status, 200);
        assert_eq!(resp.body, r#"{"ok":true}"#);
    }

    #[test]
    fn loopback_url_check_rejects_userinfo_bypass() {
        assert!(is_loopback_http_url("http://127.0.0.1:9229"));
        assert!(is_loopback_http_url("http://localhost:9229"));
        assert!(is_loopback_http_url("http://[::1]:9229"));
        assert!(!is_loopback_http_url("http://127.0.0.1:9229@attacker.example"));
        assert!(!is_loopback_http_url("http://localhost:9229@attacker.example"));
        assert!(!is_loopback_http_url("https://127.0.0.1:9229"));
        assert!(!is_loopback_http_url("http://127.0.0.1"));
    }

    #[test]
    fn local_proxy_rejects_non_loopback_target() {
        let mut manager = SidecarManager::new(
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-ui")),
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-mcp")),
            AppSettings::default(),
        );
        manager.set_ui_attached(sidecar::ReadyInfo {
            ready: true,
            http_url: "https://remote.example.com".to_string(),
            bridge_url: String::new(),
            port: 443,
            token: "tok-12345678".to_string(),
        });
        let controller: SharedController = Arc::new(tauri::async_runtime::Mutex::new(AppController {
            config_path: PathBuf::from("unused.json"),
            manager,
            last_error: None,
            invalid_settings_message: None,
            http_client: Client::new(),
            extraction: embedded::ExtractionGuard::none(),
            startup_phase: StartupPhase::Ready,
            shutdown_requested: false,
            startup_task: None,
            cancel_startup: Arc::new(AtomicBool::new(false)),
        }));
        let err = tauri::async_runtime::block_on(execute_proxy_request(
            &controller,
            "/api/sessions".to_string(),
            "GET".to_string(),
            None,
        ))
        .unwrap_err();
        assert!(err.contains("loopback"));
    }

    #[test]
    fn apply_settings_skips_dynamic_fast_path_when_enabled_sidecar_is_stopped() {
        // UI is enabled in settings, but ui_ready_info() is None (simulating startup failure).
        // Applying the same local settings must NOT take the dynamic fast-path (which would
        // silently succeed without starting UI); it must fall through to full restart.
        let mut initial = AppSettings::default();
        initial.ui_enabled = true;
        initial.mcp_enabled = false;
        let manager = SidecarManager::new(
            sidecar::SidecarCommand::Binary(PathBuf::from("nonexistent-ui-sidecar-bin")),
            sidecar::SidecarCommand::Binary(PathBuf::from("nonexistent-mcp-sidecar-bin")),
            initial.clone(),
        );
        assert!(manager.ui_ready_info().is_none());

        let dir = tempfile::tempdir().unwrap();
        let controller: SharedController = Arc::new(tauri::async_runtime::Mutex::new(AppController {
            config_path: dir.path().join("settings.json"),
            manager,
            last_error: Some("previous startup failure".to_string()),
            invalid_settings_message: None,
            http_client: Client::new(),
            extraction: embedded::ExtractionGuard::none(),
            startup_phase: StartupPhase::Ready,
            shutdown_requested: false,
            startup_task: None,
            cancel_startup: Arc::new(AtomicBool::new(false)),
        }));

        let err = tauri::async_runtime::block_on(execute_apply_settings(initial, &controller))
            .unwrap_err();
        assert!(
            err.contains("Failed to apply settings") || err.contains("Failed to launch UI sidecar"),
            "expected full restart attempt when enabled sidecar is stopped, got: {err}"
        );
    }

    #[test]
    fn apply_settings_rolls_back_dynamic_peer_config_when_save_fails() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock peer server");
        let port = listener.local_addr().unwrap().port();
        let (bodies_tx, bodies_rx) = mpsc::channel::<String>();

        let server_thread = std::thread::spawn(move || {
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().expect("accept peer config request");
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req_text = String::from_utf8_lossy(&buf[..n]).to_string();
                let body = req_text
                    .split("\r\n\r\n")
                    .nth(1)
                    .unwrap_or("")
                    .to_string();
                let _ = bodies_tx.send(body);
                let resp_body = r#"{"ok":true}"#;
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    resp_body.len(),
                    resp_body
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });

        let mut initial = AppSettings::default();
        initial.ui_enabled = true;
        initial.mcp_enabled = false;
        initial.ui_port = port;
        initial.ui_token = "ui-secret-token-123".to_string();
        initial.ui_peer.mode = "off".to_string();

        let mut manager = SidecarManager::new(
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-ui")),
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-mcp")),
            initial.clone(),
        );
        manager.set_ui_attached(sidecar::ReadyInfo {
            ready: true,
            http_url: format!("http://127.0.0.1:{port}"),
            bridge_url: format!("ws://127.0.0.1:{port}/?token=ui-secret-token-123"),
            port,
            token: "ui-secret-token-123".to_string(),
        });

        // Point config_path at an existing directory so fs::write fails in save_settings.
        let dir = tempfile::tempdir().unwrap();
        let controller: SharedController = Arc::new(tauri::async_runtime::Mutex::new(AppController {
            config_path: dir.path().to_path_buf(),
            manager,
            last_error: None,
            invalid_settings_message: None,
            http_client: Client::builder()
                .timeout(Duration::from_secs(5))
                .build()
                .unwrap(),
            extraction: embedded::ExtractionGuard::none(),
            startup_phase: StartupPhase::Ready,
            shutdown_requested: false,
            startup_task: None,
            cancel_startup: Arc::new(AtomicBool::new(false)),
        }));

        let mut next = initial.clone();
        next.ui_peer.mode = "host-listen".to_string();
        next.ui_peer.listen_port = 9231;
        next.ui_peer.peer_token = "peer-secret-1234".to_string();

        let err = tauri::async_runtime::block_on(execute_apply_settings(next, &controller))
            .unwrap_err();
        assert!(err.contains("Failed to write settings file"), "unexpected error: {err}");

        let first_body = bodies_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("received forward peer config POST");
        let second_body = bodies_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("received rollback peer config POST");
        server_thread.join().expect("mock server thread finished");

        assert!(first_body.contains("\"mode\":\"host-listen\""), "first POST: {first_body}");
        assert!(second_body.contains("\"mode\":\"off\""), "rollback POST: {second_body}");
    }

    #[test]
    fn peer_pairing_and_get_peer_status_persist_issued_peer_tokens_immediately() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock pairing server");
        let port = listener.local_addr().unwrap().port();
        let mcp_port = if port < 65000 { port + 1 } else { port - 1 };

        let server_thread = std::thread::spawn(move || {
            for _ in 0..4 {
                let (mut stream, _) = listener.accept().expect("accept pairing request");
                let mut buf = [0u8; 4096];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req_text = String::from_utf8_lossy(&buf[..n]);
                let is_mcp_req = req_text.contains("mcp-secret-token-123");
                let resp_body = if req_text.starts_with("POST /api/peer/pair/accept ") {
                    r#"{"ok":true,"result":{"sas":"111 222","peerToken":"accepted-token-123456","remoteUrl":"ws://10.0.0.8:9231/peer"}}"#
                } else if req_text.starts_with("GET /api/peer/status ") {
                    if is_mcp_req {
                        r#"{"ok":true,"result":{"mode":"host-listen","state":"listening","pairing":{"state":"paired","sas":"333 444"}}}"#
                    } else {
                        r#"{"ok":true,"result":{"mode":"consumer-connect","state":"connected"}}"#
                    }
                } else {
                    r#"{"ok":true,"result":{"peerToken":"listener-issued-token-7890"}}"#
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    resp_body.len(),
                    resp_body
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });

        let dir = tempfile::tempdir().unwrap();
        let config_path = dir.path().join("settings.json");
        let mut initial = AppSettings::default();
        initial.ui_enabled = true;
        initial.mcp_enabled = true;
        initial.ui_port = port;
        initial.ui_token = "ui-secret-token-123".to_string();
        initial.ui_peer.mode = "consumer-connect".to_string();
        initial.ui_peer.peer_token = "initial-placeholder-token".to_string();
        initial.ui_peer.remote_url = "ws://127.0.0.1:9231/peer".to_string();
        initial.mcp_port = mcp_port;
        initial.mcp_token = "mcp-secret-token-123".to_string();
        initial.mcp_peer.mode = "host-listen".to_string();
        save_settings(&config_path, &initial).unwrap();

        let mut manager = SidecarManager::new(
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-ui")),
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-mcp")),
            initial,
        );
        manager.set_ui_attached(sidecar::ReadyInfo {
            ready: true,
            http_url: format!("http://127.0.0.1:{port}"),
            bridge_url: String::new(),
            port,
            token: "ui-secret-token-123".to_string(),
        });
        manager.set_mcp_attached(sidecar::ReadyInfo {
            ready: true,
            http_url: format!("http://127.0.0.1:{port}/mcp"),
            bridge_url: String::new(),
            port,
            token: "mcp-secret-token-123".to_string(),
        });

        let controller: SharedController = Arc::new(tauri::async_runtime::Mutex::new(AppController {
            config_path: config_path.clone(),
            manager,
            last_error: None,
            invalid_settings_message: None,
            http_client: Client::builder().timeout(Duration::from_secs(5)).build().unwrap(),
            extraction: embedded::ExtractionGuard::none(),
            startup_phase: StartupPhase::Ready,
            shutdown_requested: false,
            startup_task: None,
            cancel_startup: Arc::new(AtomicBool::new(false)),
        }));

        let mut next = tauri::async_runtime::block_on(controller.lock()).manager.settings().clone();
        next.editor = "cursor".into();
        next.project_roots.insert("http://localhost:3000".into(), "missing".into());
        let snapshot = tauri::async_runtime::block_on(execute_apply_settings(next.clone(), &controller)).unwrap();
        assert_eq!(snapshot.settings, next);
        assert_eq!(tauri::async_runtime::block_on(controller.lock()).manager.settings(), &next);

        // 1) Connecting peer accepts pairing -> immediately persists ui_peer.peer_token and remote_url to disk
        let accept_res = tauri::async_runtime::block_on(execute_peer_pairing(
            "ui".to_string(),
            "accept".to_string(),
            Some(serde_json::json!({"pairingUri":"behavon-peer-pair:?...","role":"consumer"})),
            &controller,
            SIDECAR_CONTROL_TIMEOUT,
        ))
        .expect("accept pairing succeeded");
        assert_eq!(accept_res.get("peerToken").and_then(|v| v.as_str()), Some("accepted-token-123456"));

        let reloaded_after_accept = settings::load_settings(&config_path).into_settings();
        assert_eq!(reloaded_after_accept.ui_peer.peer_token, "accepted-token-123456");
        assert_eq!(reloaded_after_accept.ui_peer.remote_url, "ws://10.0.0.8:9231/peer");

        // 2) Listening peer completes pairing while SettingsModal is closed -> background get_peer_status persists mcp_peer.peer_token!
        let status = tauri::async_runtime::block_on(execute_get_peer_status(&controller))
            .expect("get_peer_status succeeded");
        assert!(status.ui_sidecar_ready);
        assert!(status.mcp_sidecar_ready);

        server_thread.join().expect("mock pairing server finished");

        let reloaded_after_poll = settings::load_settings(&config_path).into_settings();
        assert_eq!(reloaded_after_poll.mcp_peer.peer_token, "listener-issued-token-7890");
        assert_eq!(reloaded_after_poll.editor, next.editor);
        assert_eq!(reloaded_after_poll.project_roots, next.project_roots);
    }

    // BUG-133: while the startup file is invalid, pairing must not write settings.json.
    #[test]
    fn pairing_does_not_write_an_invalid_settings_file() {
        let dir = tempfile::tempdir().unwrap();
        let config_path = dir.path().join("settings.json");
        let original = b"{\"uiPort\": 70000}";
        fs::write(&config_path, original).unwrap();
        let (loaded, message) = load_startup_settings(&config_path);
        let message = message.unwrap();

        let manager = SidecarManager::new(
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-ui")),
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-mcp")),
            loaded,
        );
        let mut controller = AppController {
            config_path: config_path.clone(),
            manager,
            last_error: Some(message.clone()),
            invalid_settings_message: Some(message.clone()),
            http_client: Client::new(),
            extraction: embedded::ExtractionGuard::none(),
            startup_phase: StartupPhase::Ready,
            shutdown_requested: false,
            startup_task: None,
            cancel_startup: Arc::new(AtomicBool::new(false)),
        };

        persist_paired_peer_credentials(&mut controller, "ui", "paired-token-123456", Some("ws://10.0.0.8:9231/peer"))
            .expect("blocked write is not an error");
        assert_eq!(fs::read(&config_path).unwrap(), original);
        let last_error = controller.last_error.clone().unwrap();
        assert!(last_error.starts_with(&message));
        assert!(last_error.contains("not written to the file"));
        assert_eq!(controller.manager.settings().ui_peer.peer_token, "paired-token-123456");

        // After the flag is cleared (an explicit save succeeded), pairing writes the file again.
        controller.invalid_settings_message = None;
        persist_paired_peer_credentials(&mut controller, "ui", "paired-token-654321", None).unwrap();
        assert_ne!(fs::read(&config_path).unwrap(), original);
    }

    fn starting_controller(config_path: PathBuf, last_error: Option<String>) -> SharedController {
        Arc::new(tauri::async_runtime::Mutex::new(AppController {
            config_path,
            manager: SidecarManager::new(
                sidecar::SidecarCommand::Binary(PathBuf::from("unused-ui")),
                sidecar::SidecarCommand::Binary(PathBuf::from("unused-mcp")),
                AppSettings::default(),
            ),
            invalid_settings_message: last_error.clone(),
            last_error,
            http_client: Client::new(),
            extraction: embedded::ExtractionGuard::none(),
            startup_phase: StartupPhase::Starting,
            shutdown_requested: false,
            startup_task: None,
            cancel_startup: Arc::new(AtomicBool::new(false)),
        }))
    }

    fn attached_manager(settings: AppSettings) -> SidecarManager {
        let mut manager = SidecarManager::new(
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-ui")),
            sidecar::SidecarCommand::Binary(PathBuf::from("unused-mcp")),
            settings,
        );
        manager.set_ui_attached(sidecar::ReadyInfo {
            ready: true,
            http_url: "http://127.0.0.1:9229".to_string(),
            bridge_url: "ws://127.0.0.1:9229/?token=t".to_string(),
            port: 9229,
            token: "t".to_string(),
        });
        manager
    }

    // REVIEW-160: the startup runs off the lock; snapshot answers "starting" meanwhile, then shows the URL.
    #[test]
    fn startup_reports_starting_until_the_background_build_installs_the_sidecars() {
        let controller = starting_controller(PathBuf::from("unused.json"), None);
        let (entered_tx, entered_rx) = mpsc::channel::<()>();
        let (release_tx, release_rx) = mpsc::channel::<()>();
        let for_task = Arc::clone(&controller);
        let task = std::thread::spawn(move || {
            run_startup(&for_task, |settings, _cancel| {
                let _ = entered_tx.send(());
                let _ = release_rx.recv_timeout(Duration::from_secs(5));
                (attached_manager(settings), embedded::ExtractionGuard::none(), None)
            })
        });
        entered_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let before = controller
            .try_lock()
            .expect("startup must not hold the controller lock while it waits")
            .snapshot();
        assert_eq!(before.startup_phase, StartupPhase::Starting);
        assert!(!before.ui_sidecar_ready);
        assert!(before.active_ui_http_url.is_none());
        let err = tauri::async_runtime::block_on(execute_apply_settings(AppSettings::default(), &controller))
            .unwrap_err();
        assert_eq!(err, STILL_STARTING_MESSAGE);

        release_tx.send(()).unwrap();
        task.join().unwrap();
        let after = controller.blocking_lock().snapshot();
        assert_eq!(after.startup_phase, StartupPhase::Ready);
        assert_eq!(after.active_ui_http_url.as_deref(), Some("http://127.0.0.1:9229"));
        assert!(after.last_error.is_none());
    }

    // REVIEW-160 with BUG-133: a startup error is appended to the invalid-settings message.
    #[test]
    fn startup_failure_sets_failed_and_last_error() {
        let controller = starting_controller(PathBuf::from("unused.json"), Some("Invalid settings.".to_string()));
        run_startup(&controller, |settings, _cancel| {
            (
                SidecarManager::new(
                    sidecar::SidecarCommand::Binary(PathBuf::from("unused-ui")),
                    sidecar::SidecarCommand::Binary(PathBuf::from("unused-mcp")),
                    settings,
                ),
                embedded::ExtractionGuard::none(),
                Some("Failed to extract embedded sidecars: boom".to_string()),
            )
        });
        let guard = controller.blocking_lock();
        let state = guard.snapshot();
        assert_eq!(state.startup_phase, StartupPhase::Failed);
        assert_eq!(
            state.last_error.as_deref(),
            Some("Invalid settings. Failed to extract embedded sidecars: boom")
        );
        assert_eq!(guard.invalid_settings_message.as_deref(), Some("Invalid settings."));
    }

    // REVIEW-160: closing the window mid-startup waits for the startup and removes its temp directory.
    #[test]
    fn shutdown_during_startup_cleans_up_what_the_startup_built() {
        let dir = tempfile::tempdir().unwrap();
        let extracted = dir.path().join("behavon-devtools-test");
        fs::create_dir_all(&extracted).unwrap();
        fs::write(extracted.join("sidecar.bin"), b"x").unwrap();

        let controller = starting_controller(PathBuf::from("unused.json"), None);
        let (entered_tx, entered_rx) = mpsc::channel::<()>();
        let (release_tx, release_rx) = mpsc::channel::<()>();
        let for_task = Arc::clone(&controller);
        let extracted_for_task = extracted.clone();
        let task = std::thread::spawn(move || {
            run_startup(&for_task, move |settings, _cancel| {
                let _ = entered_tx.send(());
                let _ = release_rx.recv_timeout(Duration::from_secs(5));
                (
                    attached_manager(settings),
                    embedded::ExtractionGuard::new(extracted_for_task),
                    None,
                )
            })
        });
        controller.blocking_lock().startup_task = Some(task);
        entered_rx.recv_timeout(Duration::from_secs(5)).unwrap();

        let releaser = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(100));
            let _ = release_tx.send(());
        });
        shutdown(&controller);
        releaser.join().unwrap();

        assert!(!extracted.exists(), "temp directory must be removed");
        let guard = controller.blocking_lock();
        assert!(guard.shutdown_requested);
        assert!(guard.startup_task.is_none());
        assert_eq!(guard.startup_phase, StartupPhase::Starting, "nothing is installed after exit");
        assert!(guard.manager.ui_ready_info().is_none());
    }

    // REVIEW-160: an exit during the readiness wait stops it, kills the sidecar and cleans up within 1 s.
    #[test]
    fn shutdown_during_readiness_wait_finishes_within_one_second() {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("slow-sidecar.mjs");
        fs::write(&script, "setTimeout(() => {}, 60000);\n").unwrap();
        let extracted = dir.path().join("behavon-devtools-slow");
        fs::create_dir_all(&extracted).unwrap();

        let controller = starting_controller(PathBuf::from("unused.json"), None);
        let (spawned_tx, spawned_rx) = mpsc::channel::<()>();
        let for_task = Arc::clone(&controller);
        let extracted_for_task = extracted.clone();
        let script_for_task = script.clone();
        let task = std::thread::spawn(move || {
            run_startup(&for_task, move |mut settings, cancel| {
                settings.ui_enabled = true;
                settings.mcp_enabled = true;
                let cmd = || sidecar::SidecarCommand::NodeScript {
                    node_bin: PathBuf::from("node"),
                    script_path: script_for_task.clone(),
                };
                let mut manager = SidecarManager::new(cmd(), cmd(), settings);
                manager.set_cancel(cancel);
                let _ = spawned_tx.send(());
                let err = manager.start_from_settings().err();
                (manager, embedded::ExtractionGuard::new(extracted_for_task), err)
            })
        });
        controller.blocking_lock().startup_task = Some(task);
        spawned_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        std::thread::sleep(Duration::from_millis(500));

        let started = std::time::Instant::now();
        shutdown(&controller);
        let elapsed = started.elapsed();
        assert!(elapsed < Duration::from_secs(1), "cleanup took {elapsed:?}");
        assert!(!extracted.exists(), "temp directory must be removed");
        assert_eq!(controller.blocking_lock().startup_phase, StartupPhase::Starting);
    }

    // REVIEW-125: a sidecar that dies after starting is reported in last_error; Save restarts it and clears it.
    #[test]
    fn exited_sidecar_is_reported_in_last_error_until_settings_are_saved() {
        let dir = tempfile::tempdir().unwrap();
        let script = dir.path().join("short-lived-sidecar.mjs");
        fs::write(
            &script,
            "console.log(JSON.stringify({ready:true,httpUrl:'http://127.0.0.1:9',bridgeUrl:'ws://127.0.0.1:9/?token=t',port:9,token:'t'}));\nsetTimeout(() => process.exit(0), 300);\n",
        )
        .unwrap();
        let mut settings = AppSettings::default();
        settings.ui_enabled = true;
        settings.mcp_enabled = false;
        let cmd = || sidecar::SidecarCommand::NodeScript {
            node_bin: PathBuf::from("node"),
            script_path: script.clone(),
        };
        let mut manager = SidecarManager::new(cmd(), cmd(), settings.clone());
        manager.start_from_settings().unwrap();
        let controller = starting_controller(dir.path().join("settings.json"), None);
        {
            let mut guard = controller.blocking_lock();
            guard.manager = manager;
            guard.invalid_settings_message = None;
            guard.startup_phase = StartupPhase::Ready;
            guard.reap_exited_sidecars();
            assert_eq!(guard.snapshot().last_error, None, "a running sidecar is not reported");
        }
        std::thread::sleep(Duration::from_millis(1500));
        let state = {
            let mut guard = controller.blocking_lock();
            guard.reap_exited_sidecars();
            guard.snapshot()
        };
        assert!(!state.ui_sidecar_ready);
        let message = state.last_error.expect("the stopped sidecar must be reported");
        assert!(message.contains("UI server stopped unexpectedly"), "{message}");
        assert!(!message.contains("MCP"), "{message}");

        let saved = tauri::async_runtime::block_on(execute_apply_settings(settings, &controller)).unwrap();
        assert!(saved.ui_sidecar_ready);
        assert_eq!(saved.last_error, None);
        controller.blocking_lock().manager.stop();
    }

    #[test]
    fn invalid_block_count_apply_preserves_running_process_and_settings_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut settings = AppSettings::default();
        settings.ui_enabled = false;
        settings.mcp_enabled = true;
        settings::save_settings(&path, &settings).unwrap();
        let before = fs::read(&path).unwrap();
        let mut manager = SidecarManager::new(
            answering_sidecar(dir.path()), answering_sidecar(dir.path()), settings.clone(),
        );
        manager.start_from_settings().unwrap();
        let port = manager.mcp_ready_info().unwrap().port;
        let controller = ready_controller(path.clone(), manager, String::new());
        let mut connection = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        connection.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let mut ask_pid = || -> std::io::Result<String> {
            connection.write_all(b"pid")?;
            let mut buf = [0u8; 32];
            let n = connection.read(&mut buf)?;
            Ok(String::from_utf8_lossy(&buf[..n]).to_string())
        };
        let pid = ask_pid().unwrap();
        settings.block_after_delayed_failures = 1_000_001;
        let result = tauri::async_runtime::block_on(execute_apply_settings(settings, &controller));
        let pid_after = ask_pid();
        controller.blocking_lock().manager.stop();
        assert!(result.is_err());
        assert_eq!(fs::read(&path).unwrap(), before);
        assert_eq!(pid_after.unwrap(), pid);
    }

    /// A sidecar stand-in: listens, prints the ready line, answers every request on an open connection
    /// with its pid, and exits when its stdin closes.
    fn answering_sidecar(dir: &std::path::Path) -> sidecar::SidecarCommand {
        let script = dir.join("answering-sidecar.mjs");
        fs::write(
            &script,
            r#"import net from 'node:net';
const server = net.createServer((socket) => {
  socket.on('error', () => {});
  socket.on('data', () => socket.write(`${process.pid}\n`));
});
server.listen(0, '127.0.0.1', () => {
  const { port } = server.address();
  console.log(JSON.stringify({ ready: true, httpUrl: `http://127.0.0.1:${port}`, bridgeUrl: `ws://127.0.0.1:${port}/?token=t`, port, token: 't' }));
});
process.stdin.resume();
process.stdin.on('end', () => process.exit(0));
"#,
        )
        .unwrap();
        sidecar::SidecarCommand::NodeScript { node_bin: PathBuf::from("node"), script_path: script }
    }

    fn ready_controller(config_path: PathBuf, manager: SidecarManager, last_error: String) -> SharedController {
        let controller = starting_controller(config_path, None);
        {
            let mut guard = controller.blocking_lock();
            guard.manager = manager;
            guard.last_error = Some(last_error);
            guard.startup_phase = StartupPhase::Ready;
        }
        controller
    }

    // BUG-231: an editor-only save also starts the stopped sidecar the error banner is about.
    #[test]
    fn editor_only_save_starts_a_stopped_sidecar_and_clears_the_error() {
        let dir = tempfile::tempdir().unwrap();
        let mut settings = AppSettings::default();
        settings.ui_enabled = true;
        settings.mcp_enabled = false;
        let command = answering_sidecar(dir.path());
        let manager = SidecarManager::new(command.clone(), command, settings.clone());
        // The config path is a directory first, so the save fails and nothing may be started.
        let controller = ready_controller(dir.path().to_path_buf(), manager, "UI stopped".to_string());
        settings.editor = "cursor".to_string();
        let err = tauri::async_runtime::block_on(execute_apply_settings(settings.clone(), &controller)).unwrap_err();
        assert!(err.contains("Failed to write settings file"), "unexpected error: {err}");
        assert!(!controller.blocking_lock().snapshot().ui_sidecar_ready);

        let config_path = dir.path().join("settings.json");
        controller.blocking_lock().config_path = config_path.clone();
        let saved = tauri::async_runtime::block_on(execute_apply_settings(settings, &controller)).unwrap();
        assert!(saved.ui_sidecar_ready, "the stopped UI sidecar must be started");
        assert_eq!(saved.last_error, None);
        assert_eq!(settings::load_settings(&config_path).into_settings().editor, "cursor");
        controller.blocking_lock().manager.stop();
    }

    // BUG-231: when the stopped sidecar still cannot start, the editor is saved anyway, the running
    // sidecar keeps its process and connections, and the error stays visible.
    #[test]
    fn editor_only_save_keeps_the_running_sidecar_and_the_error_when_the_other_cannot_start() {
        let dir = tempfile::tempdir().unwrap();
        let config_path = dir.path().join("settings.json");
        let mut settings = AppSettings::default();
        settings.ui_enabled = true;
        settings.mcp_enabled = true;
        let mut manager = SidecarManager::new(
            sidecar::SidecarCommand::Binary(dir.path().join("nonexistent-ui-sidecar")),
            answering_sidecar(dir.path()),
            settings.clone(),
        );
        let start_error = manager.start_from_settings().unwrap_err();
        let port = manager.mcp_ready_info().expect("MCP sidecar runs").port;
        let controller = ready_controller(config_path.clone(), manager, start_error);

        let mut connection = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        connection.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let mut ask_pid = || -> std::io::Result<String> {
            connection.write_all(b"pid")?;
            let mut buf = [0u8; 32];
            let n = connection.read(&mut buf)?;
            Ok(String::from_utf8_lossy(&buf[..n]).to_string())
        };
        let pid = ask_pid().unwrap();
        assert!(!pid.is_empty());

        settings.editor = "cursor".to_string();
        let result = tauri::async_runtime::block_on(execute_apply_settings(settings, &controller));
        let saved_editor = settings::load_settings(&config_path).into_settings().editor;
        let pid_after = ask_pid().map_err(|e| e.kind());
        controller.blocking_lock().manager.stop();

        assert_eq!(
            (saved_editor.as_str(), pid_after),
            ("cursor", Ok(pid)),
            "the editor must be saved and the MCP connection kept; result: {result:?}"
        );
        let state = result.expect("the editor setting was saved");
        assert!(!state.ui_sidecar_ready);
        assert!(state.mcp_sidecar_ready);
        let last_error = state.last_error.expect("the UI sidecar error must stay");
        assert!(last_error.contains("Failed to launch UI sidecar"), "{last_error}");
    }

    // BUG-232: a proxied query may take longer than the client's own limit, both before the response
    // headers (a remote peer answer being collected) and while the body arrives.
    #[test]
    fn proxy_request_has_no_total_time_limit() {
        let limit = Duration::from_millis(50);
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let _ = stream.read(&mut buf).unwrap();
            // Counted from after the request arrived, so the client's limit has passed for certain.
            std::thread::sleep(limit * 4);
            let head = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n";
            // Write errors mean the client gave up; the assertion below reports that.
            let _ = stream.write_all(head.as_bytes());
            std::thread::sleep(limit * 4);
            let _ = stream.write_all(br#"{"ok":true}"#);
        });

        let controller = controller_with_ui_at(port, app_http_client(limit));
        let resp = tauri::async_runtime::block_on(execute_proxy_request(
            &controller,
            "/api/query".to_string(),
            "POST".to_string(),
            Some("{}".to_string()),
        ));
        server.join().unwrap();
        let resp = resp.expect("a slow answer must not be cut off");
        assert_eq!((resp.status, resp.body.as_str()), (200, r#"{"ok":true}"#));
    }

    // BUG-232: the shared client has no total limit, so each control request must carry its own.
    #[test]
    fn sidecar_control_requests_time_out() {
        // Never accepted: the connection opens through the backlog and no answer ever comes.
        let silent = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = silent.local_addr().unwrap().port();
        let url = format!("http://127.0.0.1:{port}");
        let client = app_http_client(Duration::from_secs(60));
        let controller = controller_with_ui_at(port, client.clone());
        let limit = Duration::from_millis(50);

        let (done_tx, done_rx) = mpsc::channel::<(&str, bool)>();
        let (tx, c, u) = (done_tx.clone(), client.clone(), url.clone());
        tauri::async_runtime::spawn(async move {
            let result = post_local_peer_config(&c, &u, "tok", &PeerSettings::default_ui(), limit).await;
            let _ = tx.send(("config", result.is_err()));
        });
        let (tx, c, u) = (done_tx.clone(), client.clone(), url.clone());
        tauri::async_runtime::spawn(async move {
            let result = fetch_local_peer_status(&c, &u, "tok", limit).await;
            let _ = tx.send(("status", result.is_none()));
        });
        let (tx, c, u) = (done_tx.clone(), client, url);
        tauri::async_runtime::spawn(async move {
            let result = fetch_local_peer_token(&c, &u, "tok", limit).await;
            let _ = tx.send(("token", result.is_none()));
        });
        tauri::async_runtime::spawn(async move {
            let result =
                execute_peer_pairing("ui".to_string(), "start".to_string(), None, &controller, limit).await;
            let _ = done_tx.send(("pairing", result.is_err()));
        });

        let mut finished = Vec::new();
        while finished.len() < 4 {
            match done_rx.recv_timeout(Duration::from_secs(5)) {
                Ok(entry) => finished.push(entry),
                Err(_) => break,
            }
        }
        finished.sort();
        assert_eq!(
            finished,
            [("config", true), ("pairing", true), ("status", true), ("token", true)],
            "every control request must end with an error on its own"
        );
    }

    fn controller_with_ui_at(port: u16, http_client: Client) -> SharedController {
        let controller = starting_controller(PathBuf::from("unused.json"), None);
        {
            let mut guard = controller.blocking_lock();
            guard.manager.set_ui_attached(sidecar::ReadyInfo {
                ready: true,
                http_url: format!("http://127.0.0.1:{port}"),
                bridge_url: String::new(),
                port,
                token: "secret-token".to_string(),
            });
            guard.http_client = http_client;
            guard.startup_phase = StartupPhase::Ready;
        }
        controller
    }
}
