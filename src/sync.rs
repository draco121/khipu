//! End-to-end encrypted (`XChaCha20-Poly1305`) multi-device Merkle-CRDT remote sync.
//!
//! Zero plaintext ever leaves the machine: the local Ed25519 operator key derives a 256-bit
//! symmetric AEAD key via BLAKE3 (`khipu-e2ee-ledger-v1`). Sync targets can be any local directory,
//! mounted cloud folder (iCloud Drive, Dropbox, Syncthing, NFS), or Git repository.

use crate::error::{KhipuError, Result};
use crate::ledger::{LedgerEvent, MemoryLedger};
use crate::security::OperatorKey;
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const BUNDLE_VERSION: u8 = 1;
const BUNDLE_ALGORITHM: &str = "xchacha20poly1305";
const BUNDLE_SUFFIX: &str = ".enc.json";

/// Authenticated ciphertext envelope persisted to an untrusted remote sync directory.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedBundle {
    /// Envelope schema version (`1`).
    pub version: u8,
    /// AEAD algorithm identifier (`xchacha20poly1305`).
    pub algorithm: String,
    /// Non-secret 16-hex-char fingerprint of the operator verifying key.
    pub key_fingerprint: String,
    /// Random 24-byte `XNonce` encoded as lowercase hex.
    pub nonce_hex: String,
    /// Authenticated ciphertext + Poly1305 tag over JSON-encoded ledger events.
    pub ciphertext_hex: String,
}

/// Summary returned by [`remote_push`], [`remote_pull`], and [`remote_sync`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RemoteSyncReport {
    /// Number of encrypted remote bundle files decrypted and inspected.
    pub bundles_read: usize,
    /// Number of novel CRDT ledger events merged locally.
    pub events_imported: usize,
    /// Number of local CRDT ledger events encrypted and exported.
    pub events_exported: usize,
    /// Path to the newly written encrypted bundle, if pushed.
    pub bundle_written: Option<PathBuf>,
}

/// Encrypts local ledger events into an authenticated [`EncryptedBundle`] using `XChaCha20-Poly1305`.
///
/// # Errors
///
/// Returns [`KhipuError::Crypto`] or [`KhipuError::Json`] if serialization or encryption fails.
pub(crate) fn encrypt_events(key: &OperatorKey, events: &[LedgerEvent]) -> Result<EncryptedBundle> {
    let plaintext = serde_json::to_vec(events)?;
    let sym_key = key.derive_e2ee_key();
    let cipher = XChaCha20Poly1305::new((&sym_key).into());

    let mut nonce_bytes = [0u8; 24];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = XNonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_ref())
        .map_err(|_| KhipuError::Crypto("XChaCha20-Poly1305 encryption failed".to_owned()))?;

    Ok(EncryptedBundle {
        version: BUNDLE_VERSION,
        algorithm: BUNDLE_ALGORITHM.to_owned(),
        key_fingerprint: key.key_fingerprint(),
        nonce_hex: hex::encode(nonce_bytes),
        ciphertext_hex: hex::encode(ciphertext),
    })
}

/// Authenticates and decrypts an [`EncryptedBundle`] back into CRDT [`LedgerEvent`] records.
///
/// # Errors
///
/// Returns [`KhipuError::Crypto`] on version mismatch, key mismatch, invalid nonce, or failed
/// Poly1305 authentication tag verification.
pub(crate) fn decrypt_events(
    key: &OperatorKey,
    bundle: &EncryptedBundle,
) -> Result<Vec<LedgerEvent>> {
    if bundle.version != BUNDLE_VERSION || bundle.algorithm != BUNDLE_ALGORITHM {
        return Err(KhipuError::Crypto(format!(
            "unsupported bundle version={} algorithm={}",
            bundle.version, bundle.algorithm
        )));
    }
    let expected_fp = key.key_fingerprint();
    if bundle.key_fingerprint != expected_fp {
        return Err(KhipuError::Crypto(format!(
            "operator key fingerprint mismatch (remote={}, local={expected_fp})",
            bundle.key_fingerprint
        )));
    }

    let nonce_vec = hex::decode(&bundle.nonce_hex)
        .map_err(|e| KhipuError::Crypto(format!("invalid nonce hex: {e}")))?;
    let nonce_arr: [u8; 24] = nonce_vec
        .try_into()
        .map_err(|_| KhipuError::Crypto("expected 24-byte XNonce".to_owned()))?;
    let ciphertext = hex::decode(&bundle.ciphertext_hex)
        .map_err(|e| KhipuError::Crypto(format!("invalid ciphertext hex: {e}")))?;

    let sym_key = key.derive_e2ee_key();
    let cipher = XChaCha20Poly1305::new((&sym_key).into());
    let plaintext = cipher
        .decrypt(XNonce::from_slice(&nonce_arr), ciphertext.as_ref())
        .map_err(|_| {
            KhipuError::Crypto("AEAD authentication failed (wrong key or tampered bundle)".into())
        })?;

    let events: Vec<LedgerEvent> = serde_json::from_slice(&plaintext)?;
    Ok(events)
}

/// Encrypts the local ledger and writes a content-addressed `.enc.json` bundle to `target_dir`.
///
/// If `target_dir` is a Git repository, automatically commits the encrypted bundle and pushes
/// when an `origin` remote is configured.
///
/// # Errors
///
/// Returns [`KhipuError`] on encryption, filesystem, or Git failure.
pub fn remote_push(ledger: &MemoryLedger, target_dir: &Path) -> Result<RemoteSyncReport> {
    fs::create_dir_all(target_dir)?;
    let events = ledger.read_all_events()?;
    let bundle = encrypt_events(ledger.operator_key(), &events)?;
    let serialized = serde_json::to_string_pretty(&bundle)?;
    let digest = blake3::hash(serialized.as_bytes()).to_hex();
    let file_name = format!("bundle-{}{BUNDLE_SUFFIX}", &digest[..16]);
    let bundle_path = target_dir.join(file_name);

    let tmp_path = target_dir.join(format!(".tmp-{}", &digest[..16]));
    fs::write(&tmp_path, format!("{serialized}\n"))?;
    fs::rename(&tmp_path, &bundle_path)?;

    git_commit_and_push_if_repo(target_dir)?;

    Ok(RemoteSyncReport {
        bundles_read: 0,
        events_imported: 0,
        events_exported: events.len(),
        bundle_written: Some(bundle_path),
    })
}

/// Pulls all encrypted bundles from `target_dir`, authenticates and decrypts them, and merges
/// novel CRDT events into `ledger` (verifying every capsule hash and Ed25519 signature).
///
/// # Errors
///
/// Returns [`KhipuError::Crypto`], [`KhipuError::TamperDetected`], or [`KhipuError::InvalidSignature`]
/// if any remote bundle or capsule fails cryptographic verification.
pub fn remote_pull(ledger: &mut MemoryLedger, target_dir: &Path) -> Result<RemoteSyncReport> {
    if !target_dir.exists() {
        return Ok(RemoteSyncReport::default());
    }

    git_pull_if_repo(target_dir)?;

    let mut bundle_files = list_bundle_files(target_dir)?;
    bundle_files.sort();

    let mut all_incoming = Vec::new();
    for path in &bundle_files {
        let raw = fs::read_to_string(path)?;
        let bundle: EncryptedBundle = serde_json::from_str(&raw)?;
        let mut events = decrypt_events(ledger.operator_key(), &bundle)?;
        all_incoming.append(&mut events);
    }

    let imported = ledger.merge_events(all_incoming)?;
    Ok(RemoteSyncReport {
        bundles_read: bundle_files.len(),
        events_imported: imported,
        events_exported: 0,
        bundle_written: None,
    })
}

/// Runs a complete two-way E2EE CRDT sync against `target_dir`:
///
/// 1. Pulls and merges all encrypted bundles from other devices.
/// 2. Pushes a fresh encrypted superset bundle containing the converged ledger.
/// 3. Compacts superseded older bundles in `target_dir` so remote storage never bloats.
///
/// # Errors
///
/// Returns [`KhipuError`] on crypto, merge, filesystem, or Git failure.
pub fn remote_sync(ledger: &mut MemoryLedger, target_dir: &Path) -> Result<RemoteSyncReport> {
    fs::create_dir_all(target_dir)?;
    let prior_files = list_bundle_files(target_dir)?;
    let pull_report = remote_pull(ledger, target_dir)?;
    let push_report = remote_push(ledger, target_dir)?;

    if let Some(ref written) = push_report.bundle_written {
        for old in prior_files {
            if &old != written {
                let _ = fs::remove_file(old);
            }
        }
        git_commit_and_push_if_repo(target_dir)?;
    }

    Ok(RemoteSyncReport {
        bundles_read: pull_report.bundles_read,
        events_imported: pull_report.events_imported,
        events_exported: push_report.events_exported,
        bundle_written: push_report.bundle_written,
    })
}

fn list_bundle_files(dir: &Path) -> Result<Vec<PathBuf>> {
    let mut out = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_file()
            && path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|name| name.ends_with(BUNDLE_SUFFIX))
        {
            out.push(path);
        }
    }
    Ok(out)
}

fn has_git_origin(dir: &Path) -> bool {
    if !dir.join(".git").exists() {
        return false;
    }
    Command::new("git")
        .args(["remote", "get-url", "origin"])
        .current_dir(dir)
        .output()
        .is_ok_and(|o| o.status.success())
}

fn git_pull_if_repo(dir: &Path) -> Result<()> {
    if !has_git_origin(dir) {
        return Ok(());
    }
    let out = Command::new("git")
        .args(["pull", "--ff-only", "--quiet"])
        .current_dir(dir)
        .output()?;
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr).trim().to_owned();
        // Empty unborn remote repo is normal on first sync before any push.
        if !stderr.contains("couldn't find remote ref") && !stderr.contains("no tracking") {
            return Err(KhipuError::Git {
                command: "git pull --ff-only".to_owned(),
                stderr,
            });
        }
    }
    Ok(())
}

fn git_commit_and_push_if_repo(dir: &Path) -> Result<()> {
    if !dir.join(".git").exists() {
        return Ok(());
    }
    let add = Command::new("git")
        .args(["add", "-A"])
        .current_dir(dir)
        .output()?;
    if !add.status.success() {
        return Err(KhipuError::Git {
            command: "git add -A".to_owned(),
            stderr: String::from_utf8_lossy(&add.stderr).trim().to_owned(),
        });
    }

    // Only commit when staged changes exist.
    let diff_cached = Command::new("git")
        .args(["diff", "--cached", "--quiet"])
        .current_dir(dir)
        .status()?;
    if !diff_cached.success() {
        let commit = Command::new("git")
            .args([
                "-c",
                "user.name=Khipu Sync",
                "-c",
                "user.email=khipu-sync@local",
                "commit",
                "-q",
                "-m",
                "khipu: e2ee sync",
            ])
            .current_dir(dir)
            .output()?;
        if !commit.status.success() {
            return Err(KhipuError::Git {
                command: "git commit".to_owned(),
                stderr: String::from_utf8_lossy(&commit.stderr).trim().to_owned(),
            });
        }
    }

    if has_git_origin(dir) {
        let push = Command::new("git")
            .args(["push", "-q", "origin", "HEAD"])
            .current_dir(dir)
            .output()?;
        if !push.status.success() {
            return Err(KhipuError::Git {
                command: "git push origin HEAD".to_owned(),
                stderr: String::from_utf8_lossy(&push.stderr).trim().to_owned(),
            });
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ledger::NewCapsule;
    use crate::model::{
        BranchName, HarnessKind, HarnessOrigin, MemoryKind, Plane, RepoId, TrustTier,
    };
    use tempfile::tempdir;

    #[test]
    fn multi_device_e2ee_crdt_sync_converges_without_leaking_plaintext() {
        let laptop_store = tempdir().expect("laptop");
        let cloud_store = tempdir().expect("cloud");
        let untrusted_remote = tempdir().expect("remote");

        // Initialize laptop store and copy its Ed25519 operator key to the cloud devbox
        let mut laptop = MemoryLedger::open(laptop_store.path()).expect("open laptop");
        fs::copy(
            laptop_store.path().join("key.ed25519"),
            cloud_store.path().join("key.ed25519"),
        )
        .expect("copy key");
        let mut cloud = MemoryLedger::open(cloud_store.path()).expect("open cloud");

        let repo = RepoId::new("git:github.com/acme/core").expect("repo");
        let main = BranchName::new("main").expect("main");

        // Offline divergent writes on both machines
        laptop
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Laptop unique secret fact".to_owned(),
                body: "TopSecretProjectPhoenixArchitecture".to_owned(),
                tags: vec!["laptop".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("laptop append");

        cloud
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::DeadEnd,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Cloud dead-end note".to_owned(),
                body: "NeverEnableUnsafeMmapOnNfs".to_owned(),
                tags: vec!["cloud".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: None,
            })
            .expect("cloud append");

        // Both push concurrently before either pulls -> neither overwrites the other!
        let push_a = remote_push(&laptop, untrusted_remote.path()).expect("push a");
        let push_b = remote_push(&cloud, untrusted_remote.path()).expect("push b");
        assert_eq!(push_a.events_exported, 1);
        assert_eq!(push_b.events_exported, 1);

        // Verify ZERO plaintext appears anywhere in the remote sync directory
        for file in list_bundle_files(untrusted_remote.path()).expect("list") {
            let raw = fs::read_to_string(&file).expect("read bundle");
            assert!(!raw.contains("TopSecretProjectPhoenixArchitecture"));
            assert!(!raw.contains("NeverEnableUnsafeMmapOnNfs"));
            assert!(!raw.contains("Laptop unique"));
        }

        // Both machines sync -> both converge to the exact same 2 capsules
        let sync_a = remote_sync(&mut laptop, untrusted_remote.path()).expect("sync a");
        assert_eq!(sync_a.events_imported, 1);
        let sync_b = remote_sync(&mut cloud, untrusted_remote.path()).expect("sync b");
        assert_eq!(sync_b.events_imported, 1);

        let a_active = laptop.list_active(&repo, &main, false).expect("a active");
        let b_active = cloud.list_active(&repo, &main, false).expect("b active");
        assert_eq!(a_active.len(), 2);
        assert_eq!(b_active.len(), 2);
        let a_ids: std::collections::BTreeSet<_> = a_active.iter().map(|c| &c.id).collect();
        let b_ids: std::collections::BTreeSet<_> = b_active.iter().map(|c| &c.id).collect();
        assert_eq!(a_ids, b_ids);

        // Remote was compacted to 1 converged encrypted bundle
        assert_eq!(
            list_bundle_files(untrusted_remote.path())
                .expect("list after compact")
                .len(),
            1
        );
    }

    #[test]
    fn wrong_key_and_tampered_ciphertext_fail_cleanly_with_crypto_error() {
        let store_a = tempdir().expect("a");
        let store_b = tempdir().expect("b");
        let remote = tempdir().expect("remote");

        let mut ledger_a = MemoryLedger::open(store_a.path()).expect("open a");
        let mut ledger_b = MemoryLedger::open(store_b.path()).expect("open b");
        let repo = RepoId::new("git:github.com/acme/sec").expect("repo");
        let main = BranchName::new("main").expect("main");

        ledger_a
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo,
                branch: main,
                title: "Encrypted note".to_owned(),
                body: "Confidential".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Codex, None, None),
                workstream: None,
            })
            .expect("append");

        let pushed = remote_push(&ledger_a, remote.path()).expect("push");

        // Different operator key -> rejected with KhipuError::Crypto
        let wrong_key_err = remote_pull(&mut ledger_b, remote.path()).expect_err("wrong key");
        assert!(matches!(wrong_key_err, KhipuError::Crypto(_)));

        // Same key, but flip 1 hex char in ciphertext -> Poly1305 AEAD rejects tampering
        let bundle_path = pushed.bundle_written.expect("bundle path");
        let mut bundle: EncryptedBundle =
            serde_json::from_str(&fs::read_to_string(&bundle_path).expect("read")).expect("json");
        let mut chars: Vec<char> = bundle.ciphertext_hex.chars().collect();
        chars[0] = if chars[0] == 'a' { 'b' } else { 'a' };
        bundle.ciphertext_hex = chars.into_iter().collect();
        fs::write(
            &bundle_path,
            serde_json::to_string_pretty(&bundle).expect("ser"),
        )
        .expect("write tampered");

        let tamper_err = remote_pull(&mut ledger_a, remote.path()).expect_err("tampered");
        assert!(matches!(tamper_err, KhipuError::Crypto(_)));
    }

    #[test]
    fn git_backed_remote_sync_pushes_and_pulls_between_clones() {
        let bare = tempdir().expect("bare");
        let clone_a = tempdir().expect("clone a");
        let clone_b = tempdir().expect("clone b");
        let store_a = tempdir().expect("store a");
        let store_b = tempdir().expect("store b");

        let git = |dir: &Path, args: &[&str]| {
            let status = Command::new("git")
                .args(args)
                .current_dir(dir)
                .status()
                .expect("git");
            assert!(status.success(), "git {args:?} failed");
        };

        git(bare.path(), &["init", "-q", "--bare", "-b", "main"]);
        git(
            clone_a.path(),
            &["clone", "-q", bare.path().to_str().expect("bare"), "."],
        );
        git(
            clone_b.path(),
            &["clone", "-q", bare.path().to_str().expect("bare"), "."],
        );

        let mut ledger_a = MemoryLedger::open(store_a.path()).expect("open a");
        fs::copy(
            store_a.path().join("key.ed25519"),
            store_b.path().join("key.ed25519"),
        )
        .expect("copy key");
        let mut ledger_b = MemoryLedger::open(store_b.path()).expect("open b");

        let repo = RepoId::new("git:github.com/acme/gitsync").expect("repo");
        let main = BranchName::new("main").expect("main");
        ledger_a
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Git synced fact".to_owned(),
                body: "Travels through bare Git remote as XChaCha20-Poly1305 ciphertext".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("append a");

        remote_push(&ledger_a, clone_a.path()).expect("push via git");
        let pulled = remote_pull(&mut ledger_b, clone_b.path()).expect("pull via git");
        assert_eq!(pulled.events_imported, 1);
        let b_active = ledger_b.list_active(&repo, &main, false).expect("b active");
        assert_eq!(b_active.len(), 1);
        assert_eq!(b_active[0].title, "Git synced fact");
    }
}
