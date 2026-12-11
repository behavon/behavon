//! Release-only embedding of the Node SEA sidecar binaries.
//!
//! In a release build the UI and MCP sidecars are AES-256-GCM encrypted at build time
//! (`scripts/build-sidecars.mjs`), embedded into this executable with `include_bytes!`, and at
//! startup decrypted, integrity-checked (GCM tag + an explicit SHA-256), written into a randomly
//! named temp directory, and launched from there. The directory is removed when the app exits.
//!
//! The decryption key lives inside the binary (XOR-obfuscated), so this stops casual inspection and
//! tampering of the bundled server, not a determined reverse engineer with a disassembler — the
//! basic protection the extracted-to-temp model allows.

use std::path::PathBuf;

/// Splits `nonce(12) || ciphertext || tag(16)`, decrypts with AES-256-GCM, and checks the plaintext
/// against the expected SHA-256. Any failure (short blob, wrong tag, hash mismatch) is an error, so a
/// tampered or truncated blob never runs.
pub fn decrypt_and_verify(
    key: &[u8; 32],
    blob: &[u8],
    expected_sha256: &[u8; 32],
) -> Result<Vec<u8>, String> {
    use aes_gcm::aead::Aead;
    use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
    use sha2::{Digest, Sha256};

    if blob.len() < 12 + 16 {
        return Err("Embedded sidecar blob is too short".to_string());
    }
    let (nonce_bytes, ciphertext) = blob.split_at(12);
    let cipher = Aes256Gcm::new_from_slice(key).map_err(|e| format!("Invalid key: {e}"))?;
    let nonce = Nonce::from_slice(nonce_bytes);
    let plaintext = cipher
        .decrypt(nonce, ciphertext)
        .map_err(|_| "Embedded sidecar failed authentication (tampered or wrong key)".to_string())?;

    let digest = Sha256::digest(&plaintext);
    if digest.as_slice() != expected_sha256.as_slice() {
        return Err("Embedded sidecar SHA-256 mismatch".to_string());
    }
    Ok(plaintext)
}

/// Owns the temp directory the sidecars were extracted into and removes it on drop, so no decrypted
/// server binary is left behind when the app exits. Both UI and MCP sidecars are owned and stopped
/// by `SidecarManager` before `cleanup()` runs.
pub struct ExtractionGuard {
    dir: Option<PathBuf>,
    /// REVIEW-124: the locked `LOCK_FILE_NAME` file inside `dir`, held while this process lives. The OS
    /// releases the lock when the process dies, which is how a later run tells an abandoned directory
    /// from one another running instance still uses.
    lock: Option<std::fs::File>,
}

/// Lock file created inside each extraction directory (REVIEW-124).
#[cfg(any(not(debug_assertions), test))]
const LOCK_FILE_NAME: &str = ".lock";

impl ExtractionGuard {
    pub fn none() -> Self {
        Self { dir: None, lock: None }
    }

    #[cfg(test)]
    pub(crate) fn new(dir: PathBuf) -> Self {
        Self { dir: Some(dir), lock: None }
    }

    /// Creates `LOCK_FILE_NAME` in `dir`, locks it for the life of this guard and returns the guard.
    #[cfg(any(not(debug_assertions), test))]
    pub(crate) fn new_locked(dir: PathBuf) -> Result<Self, String> {
        let file = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(dir.join(LOCK_FILE_NAME))
            .map_err(|e| format!("Failed creating sidecar lock file: {e}"))?;
        file.try_lock().map_err(|e| format!("Failed locking sidecar temp dir: {e}"))?;
        Ok(Self { dir: Some(dir), lock: Some(file) })
    }

    /// Removes the extracted directory now. Safe to call more than once; Drop also calls it.
    pub fn cleanup(&mut self) {
        // Release and close the lock file first; Windows cannot delete a file that is still open.
        self.lock = None;
        if let Some(dir) = self.dir.take() {
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}

impl Drop for ExtractionGuard {
    fn drop(&mut self) {
        self.cleanup();
    }
}

/// A 16-char hex string from the OS CSPRNG, for an unpredictable temp directory name. Falls back to a
/// process/time-derived value if the CSPRNG is unavailable, which still only needs to be unique.
#[cfg(any(not(debug_assertions), test))]
fn random_slug() -> String {
    let mut bytes = [0u8; 8];
    if getrandom::getrandom(&mut bytes).is_err() {
        let pid = std::process::id() as u64;
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0);
        bytes.copy_from_slice(&(pid ^ nanos).to_le_bytes());
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// True for `behavon-devtools-<16 hex>`, the name `extract_sidecars` gives its directories.
#[cfg(any(not(debug_assertions), test))]
fn is_extraction_dir_name(name: &str) -> bool {
    name.strip_prefix("behavon-devtools-")
        .is_some_and(|slug| slug.len() == 16 && slug.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// True when no live process owns `dir`. With a lock file, the owner is dead when the lock can be
/// taken. Without one (directories from builds before the lock existed), only on Windows, and only
/// when every file in it can be opened exclusively: a running sidecar executable cannot be.
#[cfg(any(not(debug_assertions), test))]
fn is_abandoned(dir: &std::path::Path) -> bool {
    let lock_path = dir.join(LOCK_FILE_NAME);
    if lock_path.exists() {
        return match std::fs::OpenOptions::new().read(true).write(true).open(&lock_path) {
            Ok(file) => file.try_lock().is_ok(),
            Err(_) => false,
        };
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        let Ok(entries) = std::fs::read_dir(dir) else { return false };
        for entry in entries {
            let Ok(entry) = entry else { return false };
            if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                continue;
            }
            // share_mode(0): fails while any other handle (a running process image) has it open.
            if std::fs::OpenOptions::new().read(true).share_mode(0).open(entry.path()).is_err() {
                return false;
            }
        }
        true
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// REVIEW-124: removes extraction directories under `root` left by runs that ended without cleanup
/// (crash, kill). Directories of running instances (for example other `--profile` runs) are kept,
/// and names other than `behavon-devtools-<16 hex>` are never touched. Failures are ignored; the next
/// run tries again.
#[cfg(any(not(debug_assertions), test))]
pub(crate) fn sweep_abandoned_extractions(root: &std::path::Path) {
    let Ok(entries) = std::fs::read_dir(root) else { return };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if !is_extraction_dir_name(name) || !entry.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let path = entry.path();
        if is_abandoned(&path) {
            let _ = std::fs::remove_dir_all(&path);
        }
    }
}

#[cfg(not(debug_assertions))]
fn write_executable(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|e| format!("Failed writing sidecar to {}: {e}", path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755))
            .map_err(|e| format!("Failed to mark sidecar executable: {e}"))?;
    }
    Ok(())
}

#[cfg(not(debug_assertions))]
mod bundle {
    // Generated by `scripts/build-sidecars.mjs`. Provides OBF_KEY, OBF_MASK, UI_* and MCP_*.
    include!(concat!(env!("CARGO_MANIFEST_DIR"), "/embedded/manifest.rs"));
}

/// Decrypts both embedded sidecars into a fresh temp directory and returns the guard plus the UI and
/// MCP binary paths. Release builds only.
#[cfg(not(debug_assertions))]
pub fn extract_sidecars() -> Result<(ExtractionGuard, PathBuf, PathBuf), String> {
    let mut key = [0u8; 32];
    for i in 0..32 {
        key[i] = bundle::OBF_KEY[i] ^ bundle::OBF_MASK[i];
    }

    // Runs on the background startup thread (REVIEW-160), so it does not delay the window.
    sweep_abandoned_extractions(&std::env::temp_dir());

    let dir = std::env::temp_dir().join(format!("behavon-devtools-{}", random_slug()));
    std::fs::create_dir_all(&dir).map_err(|e| format!("Failed creating sidecar temp dir: {e}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    }
    let guard = match ExtractionGuard::new_locked(dir.clone()) {
        Ok(guard) => guard,
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dir);
            return Err(e);
        }
    };

    let ui_plain = decrypt_and_verify(&key, bundle::UI_CIPHER, &bundle::UI_SHA256)?;
    let ui_path = dir.join(format!("behavon-devtools-ui-sidecar{}", bundle::UI_EXT));
    write_executable(&ui_path, &ui_plain)?;

    let mcp_plain = decrypt_and_verify(&key, bundle::MCP_CIPHER, &bundle::MCP_SHA256)?;
    let mcp_path = dir.join(format!("behavon-devtools-mcp-sidecar{}", bundle::MCP_EXT));
    write_executable(&mcp_path, &mcp_plain)?;

    Ok((guard, ui_path, mcp_path))
}

#[cfg(test)]
mod tests {
    use super::*;

    // Cross-implementation vector: produced by Node's crypto `aes-256-gcm` (the format
    // `scripts/build-sidecars.mjs` writes), decrypted here by the Rust `aes-gcm` crate. If the two
    // ever diverge on nonce/tag layout, this fails.
    const KEY: [u8; 32] = [
        0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25,
        26, 27, 28, 29, 30, 31,
    ];
    const BLOB: [u8; 57] = [
        32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 176, 95, 206, 17, 26, 247, 116, 35, 105, 21,
        38, 171, 162, 121, 134, 212, 164, 44, 159, 232, 170, 240, 2, 151, 0, 153, 13, 118, 67, 208, 8,
        119, 162, 216, 1, 39, 119, 142, 229, 199, 152, 67, 64, 143, 197,
    ];
    const SHA256: [u8; 32] = [
        23, 126, 219, 128, 251, 180, 234, 83, 230, 88, 91, 70, 14, 236, 249, 33, 199, 125, 58, 93, 92,
        66, 209, 41, 104, 126, 224, 224, 175, 167, 120, 43,
    ];
    const PLAIN: &[u8] = b"behavon-sidecar-test-payload\n";

    #[test]
    fn decrypts_node_produced_blob_and_verifies_hash() {
        let out = decrypt_and_verify(&KEY, &BLOB, &SHA256).unwrap();
        assert_eq!(out, PLAIN);
    }

    #[test]
    fn rejects_tampered_ciphertext() {
        let mut tampered = BLOB;
        tampered[20] ^= 0xff;
        assert!(decrypt_and_verify(&KEY, &tampered, &SHA256).is_err());
    }

    #[test]
    fn rejects_wrong_expected_hash() {
        let mut wrong = SHA256;
        wrong[0] ^= 0x01;
        assert!(decrypt_and_verify(&KEY, &BLOB, &wrong).is_err());
    }

    #[test]
    fn rejects_short_blob() {
        assert!(decrypt_and_verify(&KEY, &[0u8; 10], &SHA256).is_err());
    }

    #[test]
    fn guard_removes_directory_on_drop() {
        let dir = std::env::temp_dir().join(format!("behavon-devtools-test-{}", random_slug()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("ui-sidecar"), b"x").unwrap();
        assert!(dir.exists());
        {
            let _guard = ExtractionGuard { dir: Some(dir.clone()), lock: None };
        }
        assert!(!dir.exists());
    }

    #[test]
    fn sweep_removes_unlocked_extraction_dirs_and_keeps_locked_and_foreign_ones() {
        let root = tempfile::tempdir().unwrap();
        let locked_dir = root.path().join("behavon-devtools-0123456789abcdef");
        let dead_dir = root.path().join("behavon-devtools-fedcba9876543210");
        let foreign_dirs = [
            root.path().join("behavon-devtools-test-0123456789abcdef"),
            root.path().join("behavon-devtools-0123"),
            root.path().join("other-0123456789abcdef"),
        ];
        for dir in [&locked_dir, &dead_dir].into_iter().chain(foreign_dirs.iter()) {
            std::fs::create_dir_all(dir).unwrap();
            std::fs::write(dir.join("ui-sidecar"), b"x").unwrap();
        }
        let live = ExtractionGuard::new_locked(locked_dir.clone()).unwrap();
        // A dead owner leaves its lock file behind; the OS has released the lock.
        std::fs::write(dead_dir.join(LOCK_FILE_NAME), b"").unwrap();

        sweep_abandoned_extractions(root.path());

        assert!(locked_dir.exists(), "a running instance's directory must stay");
        assert!(!dead_dir.exists(), "an abandoned directory must be removed");
        for dir in &foreign_dirs {
            assert!(dir.exists(), "{} must not be touched", dir.display());
        }
        drop(live);
        assert!(!locked_dir.exists());
    }

    #[cfg(windows)]
    #[test]
    fn sweep_removes_lockless_dir_only_when_its_files_are_not_open() {
        let root = tempfile::tempdir().unwrap();
        let busy = root.path().join("behavon-devtools-aaaaaaaaaaaaaaaa");
        let idle = root.path().join("behavon-devtools-bbbbbbbbbbbbbbbb");
        for dir in [&busy, &idle] {
            std::fs::create_dir_all(dir).unwrap();
            std::fs::write(dir.join("ui-sidecar.exe"), b"x").unwrap();
        }
        let open = std::fs::File::open(busy.join("ui-sidecar.exe")).unwrap();
        sweep_abandoned_extractions(root.path());
        assert!(busy.exists());
        assert!(!idle.exists());
        drop(open);
    }
}
