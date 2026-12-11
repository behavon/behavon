use crate::settings::{is_peer_connect_mode, is_peer_listen_mode, AppSettings, PeerSettings};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadyInfo {
    pub ready: bool,
    pub http_url: String,
    pub bridge_url: String,
    pub port: u16,
    pub token: String,
}

pub fn parse_ready_line(line: &str) -> Result<ReadyInfo, String> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Err("Empty ready output from sidecar".to_string());
    }
    let info: ReadyInfo = serde_json::from_str(trimmed)
        .map_err(|e| format!("Invalid sidecar JSON ready line '{trimmed}': {e}"))?;
    if !info.ready || info.port == 0 || info.http_url.is_empty() {
        return Err(format!("Incomplete sidecar ready payload: {trimmed}"));
    }
    Ok(info)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SidecarKind {
    Ui,
    Mcp,
}

impl SidecarKind {
    pub(crate) fn label(self) -> &'static str {
        match self {
            SidecarKind::Ui => "UI",
            SidecarKind::Mcp => "MCP",
        }
    }
}

#[derive(Debug, Clone)]
pub enum SidecarCommand {
    Binary(PathBuf),
    NodeScript { node_bin: PathBuf, script_path: PathBuf },
}

pub struct SidecarProcess {
    child: Child,
    stdin: Option<ChildStdin>,
    pub ready: ReadyInfo,
}

/// The two counts of the connection block list (FEAT-047), passed to both sidecars.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BlockLimits {
    pub delayed: u32,
    pub permanent: u32,
}

impl Default for BlockLimits {
    fn default() -> Self {
        Self {
            delayed: crate::settings::default_block_after_delayed_failures(),
            permanent: crate::settings::default_block_after_permanent_failures(),
        }
    }
}

impl BlockLimits {
    pub fn from_settings(settings: &AppSettings) -> Self {
        Self {
            delayed: settings.block_after_delayed_failures,
            permanent: settings.block_after_permanent_failures,
        }
    }
}

impl SidecarProcess {
    pub fn spawn(
        kind: SidecarKind,
        cmd_spec: &SidecarCommand,
        port: u16,
        token: &str,
        peer: Option<&PeerSettings>,
    ) -> Result<Self, String> {
        Self::spawn_cancellable(kind, cmd_spec, port, token, peer, BlockLimits::default(), None)
    }

    /// REVIEW-160: like `spawn`, but stops waiting for the ready line as soon as `cancel` is set,
    /// killing the child so its pipes close.
    pub fn spawn_cancellable(
        kind: SidecarKind,
        cmd_spec: &SidecarCommand,
        port: u16,
        token: &str,
        peer: Option<&PeerSettings>,
        limits: BlockLimits,
        cancel: Option<&AtomicBool>,
    ) -> Result<Self, String> {
        let mut cmd = match cmd_spec {
            SidecarCommand::Binary(path) => Command::new(path),
            SidecarCommand::NodeScript {
                node_bin,
                script_path,
            } => {
                let mut c = Command::new(node_bin);
                c.arg(script_path);
                c
            }
        };

        let args = Self::build_args(kind, port, peer, limits);
        cmd.env("BEHAVON_DEVTOOLS_TOKEN", token);
        cmd.env_remove("BEHAVON_DEVTOOLS_PEER_TOKEN");
        if let Some(p) = peer.filter(|p| p.mode != "off") {
            cmd.env("BEHAVON_DEVTOOLS_PEER_TOKEN", p.peer_token.trim());
        }

        cmd.args(&args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        // Don't flash a console window for the console-subsystem Node SEA sidecar in a windowed
        // (release) build on Windows.
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let label = kind.label();
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to launch {label} sidecar: {e}"))?;

        let stdin = child.stdin.take();
        let Some(stdout) = child.stdout.take() else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("{label} sidecar stdout pipe unavailable"));
        };
        let stderr = child.stderr.take();

        let stderr_rx = stderr.map(|err| {
            let (err_tx, err_rx) = mpsc::sync_channel::<String>(1);
            thread::spawn(move || {
                let mut reader = BufReader::new(err);
                let mut first_line = String::new();
                if let Ok(n) = reader.read_line(&mut first_line) {
                    if n > 0 {
                        let _ = err_tx.try_send(first_line.trim().to_string());
                    }
                }
                let _ = std::io::copy(&mut reader, &mut std::io::sink());
            });
            err_rx
        });

        let (tx, rx) = mpsc::channel::<Result<String, String>>();
        thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) => {
                    let _ = tx.send(Err("Sidecar closed stdout before ready".to_string()));
                }
                Ok(_) => {
                    let _ = tx.send(Ok(line));
                    // Keep draining stdout until EOF so later sidecar logs never trigger EPIPE.
                    let _ = std::io::copy(&mut reader, &mut std::io::sink());
                }
                Err(e) => {
                    let _ = tx.send(Err(format!("Failed reading sidecar stdout: {e}")));
                }
            }
        });

        // REVIEW-160: wait in short slices so a cancel (app exit during startup) ends the wait at once.
        let deadline = Instant::now() + Duration::from_secs(8);
        let wait_result = loop {
            if cancel.is_some_and(|c| c.load(Ordering::SeqCst)) {
                drop(stdin);
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{label} sidecar startup was cancelled"));
            }
            let now = Instant::now();
            if now >= deadline {
                break Err(mpsc::RecvTimeoutError::Timeout);
            }
            match rx.recv_timeout((deadline - now).min(Duration::from_millis(50))) {
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                other => break other,
            }
        };
        match wait_result {
            Ok(Ok(line)) => match parse_ready_line(&line) {
                Ok(ready) => Ok(Self { child, stdin, ready }),
                Err(err) => {
                    // BUG-052: kill and reap the child process before returning parse error.
                    drop(stdin);
                    let _ = child.kill();
                    let _ = child.wait();
                    Err(format!("{label} sidecar ready error: {err}"))
                }
            },
            Ok(Err(msg)) => {
                // Kill and reap first so a hung process holding stderr open cannot deadlock spawn().
                drop(stdin);
                let _ = child.kill();
                let _ = child.wait();
                let err_detail = stderr_rx
                    .and_then(|rx| rx.recv_timeout(Duration::from_millis(250)).ok())
                    .unwrap_or_default();
                if err_detail.is_empty() {
                    Err(format!("{label} sidecar error: {msg}"))
                } else {
                    Err(format!("{label} sidecar error: {msg}: {err_detail}"))
                }
            }
            Err(_) => {
                drop(stdin);
                let _ = child.kill();
                let _ = child.wait();
                Err(format!(
                    "Timed out waiting for {label} sidecar to become ready"
                ))
            }
        }
    }

    /// The sidecar arguments. User-supplied values go as one `--opt=value` argument so a value starting
    /// with `--` is never read as another option.
    pub(crate) fn build_args(
        kind: SidecarKind,
        port: u16,
        peer: Option<&PeerSettings>,
        limits: BlockLimits,
    ) -> Vec<String> {
        let mut args: Vec<String> = vec![
            "--host".to_string(),
            "127.0.0.1".to_string(),
            "--port".to_string(),
            port.to_string(),
            "--json-ready".to_string(),
            "--exit-on-stdin-eof".to_string(),
            format!("--block-after-delayed={}", limits.delayed),
            format!("--block-after-permanent={}", limits.permanent),
        ];
        if kind == SidecarKind::Ui {
            args.push("--no-static".to_string());
            args.push("--server-name=Behavon DevTools".to_string());
        }
        if let Some(p) = peer {
            if p.mode != "off" {
                let role = if p.mode.starts_with("host") {
                    "host"
                } else {
                    "consumer"
                };
                args.push(format!("--peer-role={role}"));
                if is_peer_listen_mode(&p.mode) {
                    let host = if p.listen_host.trim().is_empty() {
                        "0.0.0.0"
                    } else {
                        p.listen_host.trim()
                    };
                    args.push(format!("--peer-listen={host}:{}", p.listen_port));
                } else if is_peer_connect_mode(&p.mode) {
                    args.push(format!("--peer-connect={}", p.remote_url.trim()));
                }
                if p.peer_token.trim().is_empty() && is_peer_listen_mode(&p.mode) {
                    // No token yet: listen and wait for a pairing opened from the settings.
                    args.push("--peer-await-pairing".to_string());
                }
                if !p.label.trim().is_empty() {
                    args.push(format!("--peer-label={}", p.label.trim()));
                }
            }
        }
        args
    }

    pub fn stop(self) {
        stop_processes_parallel(vec![self]);
    }
}

/// Signals all sidecar processes to exit via stdin EOF in parallel, waits up to 2 seconds total,
/// then kills and waits any remaining processes so extracted binaries are unlocked before cleanup.
pub fn stop_processes_parallel(mut procs: Vec<SidecarProcess>) {
    if procs.is_empty() {
        return;
    }
    for proc in &mut procs {
        drop(proc.stdin.take());
    }
    let deadline = Instant::now() + Duration::from_secs(2);
    while !procs.is_empty() && Instant::now() < deadline {
        procs.retain_mut(|p| !matches!(p.child.try_wait(), Ok(Some(_))));
        if !procs.is_empty() {
            thread::sleep(Duration::from_millis(25));
        }
    }
    for mut proc in procs {
        let _ = proc.child.kill();
        let _ = proc.child.wait();
    }
}

pub struct SidecarManager {
    ui_command: SidecarCommand,
    mcp_command: SidecarCommand,
    ui_active: Option<SidecarProcess>,
    mcp_active: Option<SidecarProcess>,
    /// External servers attached in debug `dev:all` mode. Never spawned or stopped by the manager.
    ui_attached: Option<ReadyInfo>,
    mcp_attached: Option<ReadyInfo>,
    current_settings: AppSettings,
    /// REVIEW-160: set on app exit; spawns check it so a startup in flight stops at once.
    cancel: Option<Arc<AtomicBool>>,
}

impl SidecarManager {
    pub fn new(
        ui_command: SidecarCommand,
        mcp_command: SidecarCommand,
        initial_settings: AppSettings,
    ) -> Self {
        Self {
            ui_command,
            mcp_command,
            ui_active: None,
            mcp_active: None,
            ui_attached: None,
            mcp_attached: None,
            current_settings: initial_settings,
            cancel: None,
        }
    }

    pub fn set_cancel(&mut self, cancel: Arc<AtomicBool>) {
        self.cancel = Some(cancel);
    }

    pub fn set_ui_attached(&mut self, ready: ReadyInfo) {
        if let Some(proc) = self.ui_active.take() {
            proc.stop();
        }
        self.ui_attached = Some(ready);
    }

    pub fn set_mcp_attached(&mut self, ready: ReadyInfo) {
        if let Some(proc) = self.mcp_active.take() {
            proc.stop();
        }
        self.mcp_attached = Some(ready);
    }

    fn spawn_for_settings(
        &self,
        settings: &AppSettings,
    ) -> Result<(Option<SidecarProcess>, Option<SidecarProcess>), String> {
        let ui_proc = if settings.ui_enabled && self.ui_attached.is_none() {
            Some(SidecarProcess::spawn_cancellable(
                SidecarKind::Ui,
                &self.ui_command,
                settings.ui_port,
                &settings.ui_token,
                Some(&settings.ui_peer),
                BlockLimits::from_settings(settings),
                self.cancel.as_deref(),
            )?)
        } else {
            None
        };

        let mcp_proc = if settings.mcp_enabled && self.mcp_attached.is_none() {
            match SidecarProcess::spawn_cancellable(
                SidecarKind::Mcp,
                &self.mcp_command,
                settings.mcp_port,
                &settings.mcp_token,
                Some(&settings.mcp_peer),
                BlockLimits::from_settings(settings),
                self.cancel.as_deref(),
            ) {
                Ok(proc) => Some(proc),
                Err(err) => {
                    // Atomic rollback: immediately stop newly spawned UI sidecar on MCP failure.
                    if let Some(ui) = ui_proc {
                        ui.stop();
                    }
                    return Err(err);
                }
            }
        } else {
            None
        };

        Ok((ui_proc, mcp_proc))
    }

    /// Spawns the requested sidecars independently: one failing does not stop the other.
    /// Returns the started processes and the error of each one that failed.
    fn spawn_each(
        &self,
        settings: &AppSettings,
        want_ui: bool,
        want_mcp: bool,
    ) -> (Option<SidecarProcess>, Option<SidecarProcess>, Vec<String>) {
        let mut errors = Vec::new();
        let ui_proc = if want_ui && settings.ui_enabled && self.ui_attached.is_none() {
            match SidecarProcess::spawn_cancellable(
                SidecarKind::Ui,
                &self.ui_command,
                settings.ui_port,
                &settings.ui_token,
                Some(&settings.ui_peer),
                BlockLimits::from_settings(settings),
                self.cancel.as_deref(),
            ) {
                Ok(proc) => Some(proc),
                Err(err) => {
                    errors.push(err);
                    None
                }
            }
        } else {
            None
        };
        let mcp_proc = if want_mcp && settings.mcp_enabled && self.mcp_attached.is_none() {
            match SidecarProcess::spawn_cancellable(
                SidecarKind::Mcp,
                &self.mcp_command,
                settings.mcp_port,
                &settings.mcp_token,
                Some(&settings.mcp_peer),
                BlockLimits::from_settings(settings),
                self.cancel.as_deref(),
            ) {
                Ok(proc) => Some(proc),
                Err(err) => {
                    errors.push(err);
                    None
                }
            }
        } else {
            None
        };
        (ui_proc, mcp_proc, errors)
    }

    /// Starts every enabled sidecar that can start. A sidecar that fails does not keep the other
    /// one down; the failures are returned together (BUG-184).
    pub fn start_from_settings(&mut self) -> Result<(), String> {
        self.stop();
        let settings = self.current_settings.clone();
        let (ui_proc, mcp_proc, errors) = self.spawn_each(&settings, true, true);
        self.ui_active = ui_proc;
        self.mcp_active = mcp_proc;
        if errors.is_empty() {
            Ok(())
        } else {
            Err(errors.join("; "))
        }
    }

    /// Starts only the enabled sidecars that are not running and leaves the running ones alone.
    /// Does nothing when all of them run; the failures are returned together (BUG-231).
    pub fn start_missing(&mut self) -> Result<(), String> {
        let (ui_proc, mcp_proc, errors) =
            self.spawn_each(&self.current_settings, self.ui_active.is_none(), self.mcp_active.is_none());
        if ui_proc.is_some() {
            self.ui_active = ui_proc;
        }
        if mcp_proc.is_some() {
            self.mcp_active = mcp_proc;
        }
        if errors.is_empty() {
            Ok(())
        } else {
            Err(errors.join("; "))
        }
    }

    pub fn stop(&mut self) {
        let mut to_stop = Vec::new();
        if let Some(ui) = self.ui_active.take() {
            to_stop.push(ui);
        }
        if let Some(mcp) = self.mcp_active.take() {
            to_stop.push(mcp);
        }
        stop_processes_parallel(to_stop);
    }

    /// Polls active child processes with `try_wait()` and clears any sidecar that has exited
    /// unexpectedly. Returns the kinds that were cleared (REVIEW-125); a sidecar the user turned off is
    /// already stopped and never appears here.
    pub fn reap_exited(&mut self) -> Vec<SidecarKind> {
        let mut exited = Vec::new();
        if let Some(ui) = self.ui_active.as_mut() {
            match ui.child.try_wait() {
                Ok(Some(_)) | Err(_) => {
                    self.ui_active = None;
                    exited.push(SidecarKind::Ui);
                }
                Ok(None) => {}
            }
        }
        if let Some(mcp) = self.mcp_active.as_mut() {
            match mcp.child.try_wait() {
                Ok(Some(_)) | Err(_) => {
                    self.mcp_active = None;
                    exited.push(SidecarKind::Mcp);
                }
                Ok(None) => {}
            }
        }
        exited
    }

    pub fn ui_ready_info(&self) -> Option<&ReadyInfo> {
        self.ui_attached
            .as_ref()
            .or_else(|| self.ui_active.as_ref().map(|p| &p.ready))
    }

    pub fn mcp_ready_info(&self) -> Option<&ReadyInfo> {
        self.mcp_attached
            .as_ref()
            .or_else(|| self.mcp_active.as_ref().map(|p| &p.ready))
    }

    pub fn settings(&self) -> &AppSettings {
        &self.current_settings
    }

    /// Apply persisted settings whose changes do not require restarting the sidecars.
    pub fn update_non_restart_settings(&mut self, settings: AppSettings) {
        self.current_settings = settings;
    }

    /// Applies new settings atomically. If starting either UI or MCP sidecar fails, stops any
    /// partially started sidecar and attempts to restore the previous settings. Accurately reports
    /// if rollback itself also fails (BUG-052).
    pub fn apply_settings(&mut self, next: AppSettings) -> Result<(), String> {
        let prev = self.current_settings.clone();
        // Rollback restores what was running before the apply, and only that (BUG-184).
        let ui_was_running = self.ui_active.is_some();
        let mcp_was_running = self.mcp_active.is_some();
        self.stop();

        match self.spawn_for_settings(&next) {
            Ok((ui_proc, mcp_proc)) => {
                self.ui_active = ui_proc;
                self.mcp_active = mcp_proc;
                self.current_settings = next;
                Ok(())
            }
            Err(err) => {
                self.current_settings = prev.clone();
                let (restored_ui, restored_mcp, rollback_errors) =
                    self.spawn_each(&prev, ui_was_running, mcp_was_running);
                self.ui_active = restored_ui;
                self.mcp_active = restored_mcp;
                if rollback_errors.is_empty() {
                    Err(format!("Failed to apply settings (rolled back): {err}"))
                } else {
                    let state = if self.ui_active.is_none() && self.mcp_active.is_none() {
                        "sidecars are stopped"
                    } else {
                        "the other sidecar was restored"
                    };
                    Err(format!(
                        "Failed to apply settings ({err}); rollback also failed ({}) — {state}",
                        rollback_errors.join("; ")
                    ))
                }
            }
        }
    }
}

impl Drop for SidecarManager {
    fn drop(&mut self) {
        self.stop();
    }
}

pub fn resolve_ui_sidecar_command(
    current_exe: Option<&Path>,
    dev_cli_fallback: Option<&Path>,
) -> SidecarCommand {
    resolve_sidecar_command_for_name(
        "behavon-devtools-ui-sidecar",
        current_exe,
        dev_cli_fallback,
    )
}

pub fn resolve_mcp_sidecar_command(
    current_exe: Option<&Path>,
    dev_cli_fallback: Option<&Path>,
) -> SidecarCommand {
    resolve_sidecar_command_for_name(
        "behavon-devtools-mcp-sidecar",
        current_exe,
        dev_cli_fallback,
    )
}

fn resolve_sidecar_command_for_name(
    base_name: &str,
    current_exe: Option<&Path>,
    dev_cli_fallback: Option<&Path>,
) -> SidecarCommand {
    if let Some(exe) = current_exe {
        if let Some(dir) = exe.parent() {
            let candidate = if cfg!(windows) {
                dir.join(format!("{base_name}.exe"))
            } else {
                dir.join(base_name)
            };
            if candidate.is_file() {
                return SidecarCommand::Binary(candidate);
            }
        }
    }
    if let Some(script) = dev_cli_fallback {
        if script.is_file() {
            return SidecarCommand::NodeScript {
                node_bin: PathBuf::from("node"),
                script_path: script.to_path_buf(),
            };
        }
    }
    SidecarCommand::Binary(PathBuf::from(base_name))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    fn pick_free_port() -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.local_addr().unwrap().port()
    }

    #[test]
    fn parses_valid_and_rejects_invalid_ready_lines() {
        let valid = r#"{"ready":true,"httpUrl":"http://127.0.0.1:9229","bridgeUrl":"ws://127.0.0.1:9229/?token=abc","port":9229,"token":"abc"}"#;
        let parsed = parse_ready_line(valid).unwrap();
        assert_eq!(parsed.port, 9229);
        assert_eq!(parsed.token, "abc");

        assert!(parse_ready_line("").is_err());
        assert!(parse_ready_line("{bad").is_err());
        assert!(
            parse_ready_line(r#"{"ready":false,"httpUrl":"","bridgeUrl":"","port":0,"token":""}"#)
                .is_err()
        );
    }

    #[test]
    fn kills_child_process_when_ready_line_parse_fails() {
        let dir = tempfile::tempdir().unwrap();
        let bad_script = dir.path().join("bad-ready.mjs");
        let port_file = dir.path().join("port.txt");
        // The child holds a loopback listener and records its port before printing the bad ready
        // line, so the test can tell whether the process is still alive after spawn() returns.
        // A connection makes a surviving child exit, so a failing run leaves no orphan behind.
        std::fs::write(
            &bad_script,
            r#"import net from 'node:net';
import fs from 'node:fs';
const server = net.createServer(() => process.exit(0));
server.listen(0, '127.0.0.1', () => {
  fs.writeFileSync(new URL('./port.txt', import.meta.url), String(server.address().port));
  console.log('not-json');
});
server.unref();
setTimeout(() => {}, 60000);
"#,
        )
        .unwrap();
        let cmd = SidecarCommand::NodeScript {
            node_bin: PathBuf::from("node"),
            script_path: bad_script,
        };
        let start = Instant::now();
        let res = SidecarProcess::spawn(SidecarKind::Mcp, &cmd, 9999, "tok-12345678", None);
        assert!(res.is_err());
        assert!(
            start.elapsed() < Duration::from_secs(5),
            "spawn should fail fast and reap child on invalid ready line"
        );
        let port: u16 = std::fs::read_to_string(&port_file)
            .expect("child records its port before the ready line")
            .trim()
            .parse()
            .unwrap();
        assert!(
            std::net::TcpStream::connect(("127.0.0.1", port)).is_err(),
            "child process must be gone when spawn() returns the ready-line error"
        );
    }

    #[test]
    fn drains_stdout_and_stderr_after_ready_without_epipe() {
        let dir = tempfile::tempdir().unwrap();
        let noisy_script = dir.path().join("noisy-ready.mjs");
        std::fs::write(
            &noisy_script,
            r#"
let epipeSeen = false;
process.stdout.on('error', (err) => { if (err.code === 'EPIPE') epipeSeen = true; });
process.stderr.on('error', (err) => { if (err.code === 'EPIPE') epipeSeen = true; });
console.log(JSON.stringify({ ready: true, httpUrl: 'http://127.0.0.1:9998', bridgeUrl: 'ws://127.0.0.1:9998/?token=tok', port: 9998, token: 'tok' }));
const iv = setInterval(() => {
  process.stdout.write('post-ready-stdout\n');
  process.stderr.write('post-ready-stderr\n');
}, 20);
process.stdin.resume();
process.stdin.on('end', () => {
  clearInterval(iv);
  process.exit(epipeSeen ? 42 : 0);
});
"#,
        )
        .unwrap();
        let cmd = SidecarCommand::NodeScript {
            node_bin: PathBuf::from("node"),
            script_path: noisy_script,
        };
        let mut proc = SidecarProcess::spawn(SidecarKind::Ui, &cmd, 9998, "tok-12345678", None)
            .expect("noisy sidecar should become ready");
        thread::sleep(Duration::from_millis(150));
        // Process must still be alive (did not crash on EPIPE)
        assert!(
            matches!(proc.child.try_wait(), Ok(None)),
            "sidecar should remain alive while writing to stdout/stderr after ready"
        );
        // Close stdin and verify clean exit code 0 (not 42)
        drop(proc.stdin.take());
        let status = proc.child.wait().expect("wait for noisy sidecar");
        assert!(status.success(), "expected clean exit without EPIPE, got {status:?}");
    }

    #[test]
    fn does_not_deadlock_when_stdout_closes_while_stderr_stays_open() {
        let dir = tempfile::tempdir().unwrap();
        let hang_stderr = dir.path().join("hang-stderr.mjs");
        std::fs::write(
            &hang_stderr,
            r#"import { spawn } from 'node:child_process';
process.stderr.write('partial-without-newline');
const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 2500)'], {
  stdio: ['ignore', 'ignore', 'inherit'],
  detached: true,
});
holder.unref();
process.exit(1);
"#,
        )
        .unwrap();
        let cmd = SidecarCommand::NodeScript {
            node_bin: PathBuf::from("node"),
            script_path: hang_stderr,
        };
        let start = Instant::now();
        let err = SidecarProcess::spawn(SidecarKind::Mcp, &cmd, 9997, "tok-12345678", None)
            .err()
            .expect("spawn should fail when stdout closes before ready");
        assert!(
            start.elapsed() < Duration::from_secs(2),
            "spawn must not deadlock waiting on stderr newline (elapsed: {:?})",
            start.elapsed()
        );
        assert!(
            err.contains("partial-without-newline") || err.contains("Sidecar closed stdout before ready"),
            "unexpected error: {err}"
        );
    }

    #[test]
    fn starts_dual_sidecars_rolls_back_atomically_on_mcp_conflict_and_supports_independent_modes() {
        let ui_cli = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("devtools-ui")
            .join("dist")
            .join("server")
            .join("cli.js");
        let mcp_cli = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("devtools-mcp")
            .join("dist")
            .join("cli.js");
        assert!(
            ui_cli.is_file(),
            "devtools-ui must be built before running sidecar.rs tests: {}",
            ui_cli.display()
        );
        assert!(
            mcp_cli.is_file(),
            "devtools-mcp must be built before running sidecar.rs tests: {}",
            mcp_cli.display()
        );

        let initial_ui_port = pick_free_port();
        let initial_mcp_port = pick_free_port();
        let next_ui_port = pick_free_port();

        let busy_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let busy_port = busy_listener.local_addr().unwrap().port();

        let mut initial = AppSettings::default();
        initial.ui_port = initial_ui_port;
        initial.mcp_port = initial_mcp_port;
        initial.ui_token = "rust-ui-token-123".to_string();
        initial.mcp_token = "rust-mcp-token-456".to_string();

        let mut manager = SidecarManager::new(
            SidecarCommand::NodeScript {
                node_bin: PathBuf::from("node"),
                script_path: ui_cli,
            },
            SidecarCommand::NodeScript {
                node_bin: PathBuf::from("node"),
                script_path: mcp_cli,
            },
            initial.clone(),
        );

        manager.start_from_settings().unwrap();
        assert_eq!(manager.ui_ready_info().unwrap().port, initial_ui_port);
        assert_eq!(manager.ui_ready_info().unwrap().token, "rust-ui-token-123");
        assert_eq!(manager.mcp_ready_info().unwrap().port, initial_mcp_port);
        assert_eq!(manager.mcp_ready_info().unwrap().token, "rust-mcp-token-456");

        // E1: UI starts on next_ui_port, MCP hits EADDRINUSE on busy_port -> atomic rollback of BOTH!
        let mut conflict = initial.clone();
        conflict.ui_port = next_ui_port;
        conflict.mcp_port = busy_port;
        let err = manager.apply_settings(conflict).unwrap_err();
        assert!(err.contains("rolled back"), "unexpected error: {err}");
        assert_eq!(manager.settings().ui_port, initial_ui_port);
        assert_eq!(manager.settings().mcp_port, initial_mcp_port);
        assert_eq!(manager.ui_ready_info().unwrap().port, initial_ui_port);
        assert_eq!(manager.mcp_ready_info().unwrap().port, initial_mcp_port);

        // MCP-only mode (uiEnabled = false, mcpEnabled = true)
        let mut mcp_only = initial.clone();
        mcp_only.ui_enabled = false;
        manager.apply_settings(mcp_only).unwrap();
        assert!(manager.ui_ready_info().is_none());
        assert_eq!(manager.mcp_ready_info().unwrap().port, initial_mcp_port);

        // Both off (uiEnabled = false, mcpEnabled = false)
        let mut both_off = initial.clone();
        both_off.ui_enabled = false;
        both_off.mcp_enabled = false;
        manager.apply_settings(both_off).unwrap();
        assert!(manager.ui_ready_info().is_none());
        assert!(manager.mcp_ready_info().is_none());

        drop(busy_listener);
    }

    fn built_cli_manager(initial: AppSettings) -> SidecarManager {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..");
        let ui_cli = root.join("devtools-ui").join("dist").join("server").join("cli.js");
        let mcp_cli = root.join("devtools-mcp").join("dist").join("cli.js");
        assert!(ui_cli.is_file(), "devtools-ui must be built: {}", ui_cli.display());
        assert!(mcp_cli.is_file(), "devtools-mcp must be built: {}", mcp_cli.display());
        SidecarManager::new(
            SidecarCommand::NodeScript { node_bin: PathBuf::from("node"), script_path: ui_cli },
            SidecarCommand::NodeScript { node_bin: PathBuf::from("node"), script_path: mcp_cli },
            initial,
        )
    }

    fn settings_with_ports(ui_port: u16, mcp_port: u16) -> AppSettings {
        let mut settings = AppSettings::default();
        settings.ui_port = ui_port;
        settings.mcp_port = mcp_port;
        settings.ui_token = "rust-ui-token-123".to_string();
        settings.mcp_token = "rust-mcp-token-456".to_string();
        settings
    }

    // BUG-184: at start, a blocked UI port does not keep the MCP sidecar down, and a later failing
    // apply restores only the sidecar that was running.
    #[test]
    fn start_keeps_mcp_running_when_the_ui_port_is_blocked() {
        let busy_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let busy_port = busy_listener.local_addr().unwrap().port();
        let mcp_port = pick_free_port();
        let mut manager = built_cli_manager(settings_with_ports(busy_port, mcp_port));

        let err = manager.start_from_settings().unwrap_err();
        assert!(err.contains("EADDRINUSE"), "unexpected error: {err}");
        assert!(manager.ui_ready_info().is_none());
        assert_eq!(manager.mcp_ready_info().unwrap().port, mcp_port);

        // A failing apply rolls back to the state before it: MCP running, UI still blocked.
        let other_busy = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut conflict = settings_with_ports(busy_port, other_busy.local_addr().unwrap().port());
        conflict.ui_enabled = false;
        let err = manager.apply_settings(conflict).unwrap_err();
        assert!(err.contains("rolled back"), "unexpected error: {err}");
        assert!(manager.ui_ready_info().is_none());
        assert_eq!(manager.mcp_ready_info().unwrap().port, mcp_port);
        assert_eq!(manager.settings().mcp_port, mcp_port);

        drop(other_busy);
        drop(busy_listener);
    }

    #[test]
    fn start_keeps_ui_running_when_the_mcp_port_is_blocked() {
        let busy_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let busy_port = busy_listener.local_addr().unwrap().port();
        let ui_port = pick_free_port();
        let mut manager = built_cli_manager(settings_with_ports(ui_port, busy_port));

        let err = manager.start_from_settings().unwrap_err();
        assert!(err.contains("EADDRINUSE") || err.contains("MCP"), "unexpected error: {err}");
        assert!(manager.mcp_ready_info().is_none());
        assert_eq!(manager.ui_ready_info().unwrap().port, ui_port);
        drop(busy_listener);
    }

    // REVIEW-161: a UI port conflict reports the cause instead of the first line of a stack dump.
    #[test]
    fn reports_eaddrinuse_when_the_ui_port_is_in_use() {
        let ui_cli = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("devtools-ui")
            .join("dist")
            .join("server")
            .join("cli.js");
        assert!(
            ui_cli.is_file(),
            "devtools-ui must be built before running sidecar.rs tests: {}",
            ui_cli.display()
        );
        let busy_listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let busy_port = busy_listener.local_addr().unwrap().port();
        let cmd = SidecarCommand::NodeScript {
            node_bin: PathBuf::from("node"),
            script_path: ui_cli,
        };
        let err = SidecarProcess::spawn(SidecarKind::Ui, &cmd, busy_port, "rust-ui-token-123", None)
            .err()
            .expect("UI sidecar must fail on a port in use");
        assert!(err.contains("EADDRINUSE"), "unexpected error: {err}");
        drop(busy_listener);
    }

    // User-supplied values go as one `--opt=value` argument, even when they start with `--`.
    #[test]
    fn passes_user_values_as_single_equals_arguments() {
        let mut peer = AppSettings::default().ui_peer;
        peer.mode = "consumer-connect".to_string();
        peer.remote_url = "--evil".to_string();
        peer.peer_token = "peer-token-1234".to_string();
        peer.label = "--x".to_string();
        let args = SidecarProcess::build_args(SidecarKind::Ui, 9229, Some(&peer), BlockLimits::default());
        assert!(args.contains(&"--peer-label=--x".to_string()), "{args:?}");
        assert!(args.contains(&"--peer-connect=--evil".to_string()), "{args:?}");
        assert!(args.contains(&"--server-name=Behavon DevTools".to_string()), "{args:?}");
        assert!(!args.contains(&"--x".to_string()));

        peer.mode = "host-listen".to_string();
        peer.listen_host = "0.0.0.0".to_string();
        peer.listen_port = 9231;
        let args = SidecarProcess::build_args(SidecarKind::Mcp, 9228, Some(&peer), BlockLimits::default());
        assert!(args.contains(&"--peer-listen=0.0.0.0:9231".to_string()), "{args:?}");
        assert!(!args.iter().any(|a| a.starts_with("--server-name")));
    }

    // FEAT-047: the two block counts from the settings window reach both sidecars.
    #[test]
    fn passes_block_counts_from_settings_to_both_sidecars() {
        let mut settings = AppSettings::default();
        assert_eq!(BlockLimits::from_settings(&settings), BlockLimits { delayed: 3, permanent: 1 });
        settings.block_after_delayed_failures = 5;
        settings.block_after_permanent_failures = 2;
        for kind in [SidecarKind::Ui, SidecarKind::Mcp] {
            let args = SidecarProcess::build_args(kind, 9229, None, BlockLimits::from_settings(&settings));
            assert!(args.contains(&"--block-after-delayed=5".to_string()), "{args:?}");
            assert!(args.contains(&"--block-after-permanent=2".to_string()), "{args:?}");
        }
    }
}
