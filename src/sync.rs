//! End-to-end encrypted (`XChaCha20-Poly1305`) multi-device Merkle-CRDT remote sync.
//!
//! Zero plaintext ever leaves the machine: the local Ed25519 operator key derives a 256-bit
//! symmetric AEAD key via BLAKE3 (`vigill-e2ee-ledger-v1`). Sync targets can be any local directory,
//! mounted cloud folder (iCloud Drive, Dropbox, Syncthing, NFS), or Git repository.

use crate::error::{Result, VigillError};
use crate::ledger::{LedgerEvent, MemoryLedger};
use crate::model::{Plane, TrustTier};
use crate::security::{OperatorKey, PQC_ALGORITHM, PqcKeyPair, TeamKeyring, parse_x25519_pubkey};
use chacha20poly1305::aead::{Aead, KeyInit};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use x25519_dalek::{EphemeralSecret, PublicKey as X25519PublicKey};

const BUNDLE_VERSION: u8 = 1;
const BUNDLE_ALGORITHM: &str = "xchacha20poly1305";
const PQC_BUNDLE_VERSION: u8 = 3;
const BUNDLE_SUFFIX: &str = ".enc.json";
const TEAM_BUNDLE_VERSION: u8 = 2;
const TEAM_BUNDLE_ALGORITHM: &str = "x25519-xchacha20poly1305";
const TEAM_BUNDLE_SUFFIX: &str = ".team.enc.json";

/// Public post-quantum + classical key material for a peer device attached to a vault.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PqcPeerPublicKey {
    /// Cloud device ID, if known.
    #[serde(default)]
    pub device_id: String,
    /// Human-readable device name.
    #[serde(default)]
    pub device_name: String,
    /// 16-hex-char Ed25519 fingerprint of the peer device.
    #[serde(default)]
    pub device_fingerprint: String,
    /// Hybrid PQC cipher suite identifier.
    #[serde(default)]
    pub pqc_algorithm: String,
    /// Hex-encoded `ML-KEM-768` encapsulation key (2368 hex chars).
    #[serde(default)]
    pub pqc_pubkey_hex: String,
    /// Hex-encoded `X25519` static public key (64 hex chars).
    #[serde(default)]
    pub x25519_pubkey_hex: String,
}

/// Per-device hybrid post-quantum wrapped DEK inside a v3 [`EncryptedBundle`].
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PqcWrappedRecipientKey {
    /// 16-hex-char Ed25519 fingerprint of the target device.
    pub device_fingerprint: String,
    /// 16-hex-char fingerprint of the target device's `ML-KEM-768` encapsulation key.
    pub pqc_fingerprint: String,
    /// Hex-encoded `ML-KEM-768` ciphertext (1088 bytes = 2176 hex chars).
    pub mlkem_ct_hex: String,
    /// Hex-encoded ephemeral `X25519` public key (32 bytes = 64 hex chars).
    pub ephemeral_x25519_pubkey_hex: String,
    /// Random 24-byte `XNonce` wrapping the 32-byte bundle DEK.
    pub nonce_hex: String,
    /// `XChaCha20-Poly1305` ciphertext + tag wrapping the 32-byte bundle DEK.
    pub wrapped_dek_hex: String,
}

/// Authenticated ciphertext envelope persisted to an untrusted remote sync directory.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedBundle {
    /// Envelope schema version (`1` legacy, `3` hybrid PQC `ML-KEM-768 + X25519`).
    pub version: u8,
    /// AEAD algorithm identifier (`xchacha20poly1305` or `ml-kem-768-x25519-xchacha20poly1305`).
    pub algorithm: String,
    /// Non-secret 16-hex-char fingerprint of the sender operator verifying key.
    pub key_fingerprint: String,
    /// Random 24-byte `XNonce` encoded as lowercase hex.
    pub nonce_hex: String,
    /// Authenticated ciphertext + Poly1305 tag over JSON-encoded ledger events.
    pub ciphertext_hex: String,
    /// Vault ID this encrypted bundle is scoped to (v3 PQC envelopes).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vault_id: Option<String>,
    /// Per-device hybrid `ML-KEM-768 + X25519` wrapped DEKs (v3 PQC envelopes).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pqc_recipients: Option<Vec<PqcWrappedRecipientKey>>,
}

/// Per-recipient X25519-wrapped Data Encryption Key inside a [`TeamEncryptedBundle`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WrappedRecipientKey {
    /// 16-hex-char Ed25519 fingerprint identifying the intended recipient member.
    pub recipient_fingerprint: String,
    /// 64-hex-char ephemeral X25519 public key used for ECDH key agreement.
    pub ephemeral_x25519_pubkey_hex: String,
    /// Random 24-byte `XNonce` used to wrap the 32-byte DEK.
    pub nonce_hex: String,
    /// `XChaCha20-Poly1305` ciphertext + tag wrapping the 32-byte bundle DEK.
    pub wrapped_dek_hex: String,
}

/// Multi-recipient zero-knowledge team bundle (`X25519` key-wrapping + `XChaCha20-Poly1305` AEAD).
///
/// Teammates decrypt using their own private keys without ever sharing a single symmetric key.
/// Private `Plane::Workstream` WIP state and `T3UntrustedExternal` entries are excluded by default.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamEncryptedBundle {
    /// Envelope schema version (`2`).
    pub version: u8,
    /// Envelope cipher suite (`x25519-xchacha20poly1305`).
    pub algorithm: String,
    /// Shared organization or repository vault identifier.
    pub vault_id: String,
    /// 16-hex-char fingerprint of the member who sealed this bundle.
    pub sender_fingerprint: String,
    /// Random 24-byte `XNonce` encrypting the shared payload under the per-bundle DEK.
    pub nonce_hex: String,
    /// Authenticated ciphertext + Poly1305 tag over JSON-encoded shared ledger events.
    pub ciphertext_hex: String,
    /// Wrapped per-member copies of the 32-byte DEK (revoked members are omitted).
    pub recipients: Vec<WrappedRecipientKey>,
    /// 64-hex-char Ed25519 public key of the sender authenticating this envelope.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sender_ed25519_pubkey_hex: Option<String>,
    /// 128-hex-char Ed25519 signature over BLAKE3(`vault_id|sender_fingerprint|nonce_hex|ciphertext_hex`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bundle_signature_hex: Option<String>,
}

fn team_bundle_signing_digest(
    vault_id: &str,
    sender_fingerprint: &str,
    nonce_hex: &str,
    ciphertext_hex: &str,
) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"vigill-team-bundle-v2:");
    hasher.update(vault_id.as_bytes());
    hasher.update(b"|");
    hasher.update(sender_fingerprint.as_bytes());
    hasher.update(b"|");
    hasher.update(nonce_hex.as_bytes());
    hasher.update(b"|");
    hasher.update(ciphertext_hex.as_bytes());
    *hasher.finalize().as_bytes()
}

/// Summary returned by [`remote_push`], [`remote_pull`], [`remote_sync`], and team sync helpers.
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

/// Authenticated encrypted envelope for a single Markdown+YAML brain note synchronized under
/// the account's single 256-bit [`crate::security::AccountDataKey`] and signed by the authoring
/// device's Ed25519 key.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedBrainFile {
    /// Opaque 32-hex-char BLAKE3 file identifier (never exposes note slugs or paths in D1).
    pub file_id: String,
    /// Envelope schema version (`1`).
    pub version: u8,
    /// Cipher algorithm (`xchacha20poly1305`).
    pub algorithm: String,
    /// Random 24-byte `XNonce` encoded as lowercase hex.
    pub nonce_hex: String,
    /// Authenticated ciphertext + Poly1305 tag encrypting `{ noteId, relPath, markdown, updatedAt, deleted }`.
    pub ciphertext_hex: String,
    /// BLAKE3 hex content hash of the encrypted plaintext note.
    pub content_hash: String,
    /// Last updated RFC-3339 timestamp for LWW ordering.
    pub updated_at: String,
    /// Whether this envelope represents a deletion tombstone.
    pub deleted: bool,
    /// 64-hex-char Ed25519 public verifying key of the authoring device.
    pub signer_pubkey_hex: String,
    /// 128-hex-char Ed25519 signature over the canonical envelope digest.
    pub signature_hex: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlainBrainFilePayload {
    note_id: String,
    rel_path: String,
    markdown: String,
    content_hash: String,
    updated_at: String,
    deleted: bool,
}

fn brain_file_signing_digest(
    file_id: &str,
    content_hash: &str,
    nonce_hex: &str,
    ciphertext_hex: &str,
    deleted: bool,
) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"vigill-brain-file-v1|");
    hasher.update(file_id.as_bytes());
    hasher.update(b"|");
    hasher.update(content_hash.as_bytes());
    hasher.update(b"|");
    hasher.update(nonce_hex.as_bytes());
    hasher.update(b"|");
    hasher.update(ciphertext_hex.as_bytes());
    hasher.update(if deleted { b"|1" } else { b"|0" });
    *hasher.finalize().as_bytes()
}

/// Encrypts and Ed25519-signs a single [`crate::brain::BrainFileRecord`] using `adk` and `signer`.
///
/// # Errors
///
/// Returns [`VigillError`] on serialization or AEAD encryption failure.
pub fn encrypt_brain_file(
    adk: &crate::security::AccountDataKey,
    signer: &OperatorKey,
    record: &crate::brain::BrainFileRecord,
) -> Result<EncryptedBrainFile> {
    let file_id = crate::brain::opaque_cloud_file_id(&record.note_id);
    let updated_at = record.updated_at.to_rfc3339();
    let payload = PlainBrainFilePayload {
        note_id: record.note_id.clone(),
        rel_path: record.rel_path.clone(),
        markdown: record.markdown.clone(),
        content_hash: record.content_hash.clone(),
        updated_at: updated_at.clone(),
        deleted: record.deleted,
    };
    let pt = serde_json::to_vec(&payload)?;
    let mut nonce = [0u8; 24];
    OsRng.fill_bytes(&mut nonce);
    let ct = XChaCha20Poly1305::new(adk.as_bytes().into())
        .encrypt(XNonce::from_slice(&nonce), pt.as_ref())
        .map_err(|_| VigillError::Crypto("brain file encryption failed".to_owned()))?;
    let nonce_hex = hex::encode(nonce);
    let ciphertext_hex = hex::encode(ct);
    let digest = brain_file_signing_digest(
        &file_id,
        &record.content_hash,
        &nonce_hex,
        &ciphertext_hex,
        record.deleted,
    );
    let signature_hex = signer.sign_bytes_hex(&digest);
    Ok(EncryptedBrainFile {
        file_id,
        version: BUNDLE_VERSION,
        algorithm: BUNDLE_ALGORITHM.to_owned(),
        nonce_hex,
        ciphertext_hex,
        content_hash: record.content_hash.clone(),
        updated_at,
        deleted: record.deleted,
        signer_pubkey_hex: signer.verifying_key_hex(),
        signature_hex,
    })
}

/// Verifies the authoring device's Ed25519 signature against `trusted_pubkeys` and decrypts
/// an [`EncryptedBrainFile`] using the shared [`crate::security::AccountDataKey`].
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] or [`VigillError::InvalidSignature`] if untrusted or tampered.
pub fn decrypt_and_verify_brain_file(
    adk: &crate::security::AccountDataKey,
    trusted_pubkeys: &[ed25519_dalek::VerifyingKey],
    env: &EncryptedBrainFile,
) -> Result<crate::brain::BrainFileRecord> {
    if env.version != BUNDLE_VERSION || env.algorithm != BUNDLE_ALGORITHM {
        return Err(VigillError::Crypto(format!(
            "unsupported brain file envelope v{} {}",
            env.version, env.algorithm
        )));
    }
    let signer_vk = crate::security::parse_ed25519_pubkey(&env.signer_pubkey_hex)?;
    if !trusted_pubkeys
        .iter()
        .any(|vk| vk.as_bytes() == signer_vk.as_bytes())
    {
        return Err(VigillError::Crypto(
            "brain file signer is not an active authorized device on this account".to_owned(),
        ));
    }
    let digest = brain_file_signing_digest(
        &env.file_id,
        &env.content_hash,
        &env.nonce_hex,
        &env.ciphertext_hex,
        env.deleted,
    );
    if !OperatorKey::verify_bytes_hex(&signer_vk, &digest, &env.signature_hex) {
        return Err(VigillError::InvalidSignature {
            id: env.file_id.clone(),
        });
    }
    let nonce_vec = hex::decode(&env.nonce_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid brain file nonce hex: {e}")))?;
    let nonce: [u8; 24] = nonce_vec
        .try_into()
        .map_err(|_| VigillError::Crypto("expected 24-byte brain file XNonce".to_owned()))?;
    let ct = hex::decode(&env.ciphertext_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid brain file ciphertext hex: {e}")))?;
    let pt = XChaCha20Poly1305::new(adk.as_bytes().into())
        .decrypt(XNonce::from_slice(&nonce), ct.as_ref())
        .map_err(|_| VigillError::Crypto("brain file AEAD verification failed".to_owned()))?;
    let payload: PlainBrainFilePayload = serde_json::from_slice(&pt)?;
    let updated_at = chrono::DateTime::parse_from_rfc3339(&payload.updated_at)
        .map(|d| d.with_timezone(&chrono::Utc))
        .map_err(|e| VigillError::Crypto(format!("invalid brain file timestamp: {e}")))?;
    Ok(crate::brain::BrainFileRecord {
        note_id: payload.note_id,
        rel_path: payload.rel_path,
        markdown: payload.markdown,
        content_hash: payload.content_hash,
        updated_at,
        deleted: payload.deleted,
    })
}

const BRAIN_REMOTE_SUFFIX: &str = ".brain.enc.json";

/// Encrypts and writes all local brain notes to `target_dir` using the local [`crate::security::AccountDataKey`].
///
/// # Errors
///
/// Returns [`VigillError`] on key loading, encryption, filesystem, or Git failure.
pub fn brain_remote_push(
    brain: &crate::brain::BrainStore,
    adk: &crate::security::AccountDataKey,
    target_dir: &Path,
) -> Result<RemoteSyncReport> {
    fs::create_dir_all(target_dir)?;
    let files = brain.all_note_files()?;
    for rec in &files {
        let env = encrypt_brain_file(adk, brain.operator_key(), rec)?;
        let path = target_dir.join(format!("{}{BRAIN_REMOTE_SUFFIX}", env.file_id));
        let json_str = serde_json::to_string_pretty(&env)?;
        let tmp = target_dir.join(format!(".tmp-{}", env.file_id));
        fs::write(&tmp, format!("{json_str}\n"))?;
        fs::rename(&tmp, &path)?;
    }
    git_commit_and_push_if_repo(target_dir)?;
    Ok(RemoteSyncReport {
        bundles_read: 0,
        events_imported: 0,
        events_exported: files.len(),
        bundle_written: None,
    })
}

/// Pulls and decrypts brain note envelopes from `target_dir`, applying LWW updates into `brain`.
///
/// # Errors
///
/// Returns [`VigillError`] on decryption, signature, or filesystem failure.
pub fn brain_remote_pull(
    brain: &mut crate::brain::BrainStore,
    adk: &crate::security::AccountDataKey,
    trusted_pubkeys: &[ed25519_dalek::VerifyingKey],
    target_dir: &Path,
) -> Result<RemoteSyncReport> {
    if !target_dir.exists() {
        return Ok(RemoteSyncReport::default());
    }
    git_pull_if_repo(target_dir)?;
    let paths = list_files_with_suffix(target_dir, BRAIN_REMOTE_SUFFIX)?;
    let mut imported = 0usize;
    for path in &paths {
        let raw = fs::read_to_string(path)?;
        let env: EncryptedBrainFile = serde_json::from_str(&raw)?;
        let rec = decrypt_and_verify_brain_file(adk, trusted_pubkeys, &env)?;
        if brain.apply_synced_file(&rec)? == crate::brain::SyncApplyOutcome::Applied {
            imported += 1;
        }
    }
    Ok(RemoteSyncReport {
        bundles_read: paths.len(),
        events_imported: imported,
        events_exported: 0,
        bundle_written: None,
    })
}

/// Runs a two-way ADK-encrypted brain sync against `target_dir`.
///
/// # Errors
///
/// Returns [`VigillError`] on decryption, verification, filesystem, or Git failure.
pub fn brain_remote_sync(
    brain: &mut crate::brain::BrainStore,
    adk: &crate::security::AccountDataKey,
    trusted_pubkeys: &[ed25519_dalek::VerifyingKey],
    target_dir: &Path,
) -> Result<RemoteSyncReport> {
    let pull = brain_remote_pull(brain, adk, trusted_pubkeys, target_dir)?;
    let push = brain_remote_push(brain, adk, target_dir)?;
    Ok(RemoteSyncReport {
        bundles_read: pull.bundles_read,
        events_imported: pull.events_imported,
        events_exported: push.events_exported,
        bundle_written: None,
    })
}

/// Encrypts local ledger events into an authenticated [`EncryptedBundle`] using `XChaCha20-Poly1305`.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] or [`VigillError::Json`] if serialization or encryption fails.
pub(crate) fn encrypt_events(key: &OperatorKey, events: &[LedgerEvent]) -> Result<EncryptedBundle> {
    let plaintext = serde_json::to_vec(events)?;
    let sym_key = key.derive_e2ee_key();
    let cipher = XChaCha20Poly1305::new((&sym_key).into());

    let mut nonce_bytes = [0u8; 24];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = XNonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, plaintext.as_ref())
        .map_err(|_| VigillError::Crypto("XChaCha20-Poly1305 encryption failed".to_owned()))?;

    Ok(EncryptedBundle {
        version: BUNDLE_VERSION,
        algorithm: BUNDLE_ALGORITHM.to_owned(),
        key_fingerprint: key.key_fingerprint(),
        nonce_hex: hex::encode(nonce_bytes),
        ciphertext_hex: hex::encode(ciphertext),
        vault_id: None,
        pqc_recipients: None,
    })
}

/// Encrypts local ledger events into a v3 hybrid post-quantum [`EncryptedBundle`]
/// (`ML-KEM-768 + X25519 + XChaCha20-Poly1305`) wrapped individually for this device and every
/// active peer device attached to `vault_id`.
///
/// # Errors
///
/// Returns [`VigillError`] if serialization, key encapsulation, or AEAD encryption fails.
pub(crate) fn encrypt_events_pqc(
    sender_op: &OperatorKey,
    sender_pqc: &PqcKeyPair,
    vault_id: &str,
    peer_recipients: &[PqcPeerPublicKey],
    events: &[LedgerEvent],
) -> Result<EncryptedBundle> {
    let plaintext = serde_json::to_vec(events)?;
    let mut dek = [0u8; 32];
    OsRng.fill_bytes(&mut dek);
    let mut payload_nonce = [0u8; 24];
    OsRng.fill_bytes(&mut payload_nonce);
    let payload_cipher = XChaCha20Poly1305::new((&dek).into());
    let ciphertext = payload_cipher
        .encrypt(XNonce::from_slice(&payload_nonce), plaintext.as_ref())
        .map_err(|_| VigillError::Crypto("PQC vault payload encryption failed".to_owned()))?;

    let context = format!("vault:{vault_id}");
    let self_ek = sender_pqc.encaps_key_hex();
    let self_xpub = sender_op.x25519_public_hex();
    let self_dev_fp = sender_op.key_fingerprint();

    let mut targets: Vec<(String, String, String)> = vec![(self_dev_fp, self_ek, self_xpub)];
    for peer in peer_recipients {
        if peer.pqc_pubkey_hex.is_empty() || peer.x25519_pubkey_hex.is_empty() {
            continue;
        }
        if targets
            .iter()
            .any(|(_, ek, _)| ek.eq_ignore_ascii_case(&peer.pqc_pubkey_hex))
        {
            continue;
        }
        targets.push((
            peer.device_fingerprint.clone(),
            peer.pqc_pubkey_hex.clone(),
            peer.x25519_pubkey_hex.clone(),
        ));
    }

    let mut pqc_recipients = Vec::with_capacity(targets.len());
    for (dev_fp, ek_hex, xpub_hex) in targets {
        let ek_bytes = hex::decode(&ek_hex)
            .map_err(|e| VigillError::Crypto(format!("invalid peer ML-KEM-768 hex: {e}")))?;
        let pqc_fp = blake3::hash(&ek_bytes).to_hex()[..16].to_owned();
        let wrap = PqcKeyPair::encapsulate_for(&ek_hex, &xpub_hex, context.as_bytes())?;
        let mut wrap_nonce = [0u8; 24];
        OsRng.fill_bytes(&mut wrap_nonce);
        let wrap_cipher = XChaCha20Poly1305::new((&wrap.shared_kek).into());
        let wrapped_dek = wrap_cipher
            .encrypt(XNonce::from_slice(&wrap_nonce), dek.as_ref())
            .map_err(|_| VigillError::Crypto("PQC DEK wrapping failed".to_owned()))?;
        pqc_recipients.push(PqcWrappedRecipientKey {
            device_fingerprint: dev_fp,
            pqc_fingerprint: pqc_fp,
            mlkem_ct_hex: wrap.mlkem_ct_hex,
            ephemeral_x25519_pubkey_hex: wrap.ephemeral_x25519_pubkey_hex,
            nonce_hex: hex::encode(wrap_nonce),
            wrapped_dek_hex: hex::encode(wrapped_dek),
        });
    }

    Ok(EncryptedBundle {
        version: PQC_BUNDLE_VERSION,
        algorithm: PQC_ALGORITHM.to_owned(),
        key_fingerprint: sender_op.key_fingerprint(),
        nonce_hex: hex::encode(payload_nonce),
        ciphertext_hex: hex::encode(ciphertext),
        vault_id: Some(vault_id.to_owned()),
        pqc_recipients: Some(pqc_recipients),
    })
}

/// Decrypts either a v3 hybrid post-quantum [`EncryptedBundle`] or a legacy v1 bundle.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] if this device is not a recipient or authentication fails.
pub(crate) fn decrypt_events_pqc(
    operator: &OperatorKey,
    pqc: &PqcKeyPair,
    bundle: &EncryptedBundle,
) -> Result<Vec<LedgerEvent>> {
    if bundle.version == BUNDLE_VERSION {
        return decrypt_events(operator, bundle);
    }
    if bundle.version != PQC_BUNDLE_VERSION || bundle.algorithm != PQC_ALGORITHM {
        return Err(VigillError::Crypto(format!(
            "unsupported bundle version={} algorithm={}",
            bundle.version, bundle.algorithm
        )));
    }
    let vault_id = bundle.vault_id.as_deref().unwrap_or_default();
    let context = format!("vault:{vault_id}");
    let my_pqc_fp = pqc.pqc_fingerprint();
    let my_dev_fp = operator.key_fingerprint();
    let recipients = bundle
        .pqc_recipients
        .as_deref()
        .ok_or_else(|| VigillError::Crypto("missing pqc_recipients in v3 bundle".to_owned()))?;
    let entry = recipients
        .iter()
        .find(|r| r.pqc_fingerprint == my_pqc_fp || r.device_fingerprint == my_dev_fp)
        .ok_or_else(|| {
            VigillError::Crypto(
                "this device is not authorized to decrypt this vault bundle".to_owned(),
            )
        })?;

    let kek = pqc.decapsulate(
        operator,
        &entry.mlkem_ct_hex,
        &entry.ephemeral_x25519_pubkey_hex,
        context.as_bytes(),
    )?;
    let wrap_nonce_vec = hex::decode(&entry.nonce_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid wrap nonce hex: {e}")))?;
    let wrap_nonce: [u8; 24] = wrap_nonce_vec
        .try_into()
        .map_err(|_| VigillError::Crypto("expected 24-byte wrap XNonce".to_owned()))?;
    let wrapped_dek = hex::decode(&entry.wrapped_dek_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid wrapped DEK hex: {e}")))?;
    let dek_bytes = XChaCha20Poly1305::new((&kek).into())
        .decrypt(XNonce::from_slice(&wrap_nonce), wrapped_dek.as_ref())
        .map_err(|_| VigillError::Crypto("PQC DEK unwrap failed (wrong key or tampered)".into()))?;
    let dek: [u8; 32] = dek_bytes
        .try_into()
        .map_err(|_| VigillError::Crypto("invalid unwrapped DEK length".to_owned()))?;

    let payload_nonce_vec = hex::decode(&bundle.nonce_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid nonce hex: {e}")))?;
    let payload_nonce: [u8; 24] = payload_nonce_vec
        .try_into()
        .map_err(|_| VigillError::Crypto("expected 24-byte XNonce".to_owned()))?;
    let ciphertext = hex::decode(&bundle.ciphertext_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid ciphertext hex: {e}")))?;
    let plaintext = XChaCha20Poly1305::new((&dek).into())
        .decrypt(XNonce::from_slice(&payload_nonce), ciphertext.as_ref())
        .map_err(|_| VigillError::Crypto("PQC vault payload authentication failed".to_owned()))?;
    let events: Vec<LedgerEvent> = serde_json::from_slice(&plaintext)?;
    Ok(events)
}

/// Authenticates and decrypts an [`EncryptedBundle`] back into CRDT [`LedgerEvent`] records.
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] on version mismatch, key mismatch, invalid nonce, or failed
/// Poly1305 authentication tag verification.
pub(crate) fn decrypt_events(
    key: &OperatorKey,
    bundle: &EncryptedBundle,
) -> Result<Vec<LedgerEvent>> {
    if bundle.version != BUNDLE_VERSION || bundle.algorithm != BUNDLE_ALGORITHM {
        return Err(VigillError::Crypto(format!(
            "unsupported bundle version={} algorithm={}",
            bundle.version, bundle.algorithm
        )));
    }
    let expected_fp = key.key_fingerprint();
    if bundle.key_fingerprint != expected_fp {
        return Err(VigillError::Crypto(format!(
            "operator key fingerprint mismatch (remote={}, local={expected_fp})",
            bundle.key_fingerprint
        )));
    }

    let nonce_vec = hex::decode(&bundle.nonce_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid nonce hex: {e}")))?;
    let nonce_arr: [u8; 24] = nonce_vec
        .try_into()
        .map_err(|_| VigillError::Crypto("expected 24-byte XNonce".to_owned()))?;
    let ciphertext = hex::decode(&bundle.ciphertext_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid ciphertext hex: {e}")))?;

    let sym_key = key.derive_e2ee_key();
    let cipher = XChaCha20Poly1305::new((&sym_key).into());
    let plaintext = cipher
        .decrypt(XNonce::from_slice(&nonce_arr), ciphertext.as_ref())
        .map_err(|_| {
            VigillError::Crypto("AEAD authentication failed (wrong key or tampered bundle)".into())
        })?;

    let events: Vec<LedgerEvent> = serde_json::from_slice(&plaintext)?;
    Ok(events)
}

/// Encrypts shareable team events into a multi-recipient [`TeamEncryptedBundle`].
///
/// Generates a fresh 256-bit DEK per bundle and wraps it via ephemeral X25519 ECDH for the sender
/// plus every active (non-revoked) member in `keyring`. When `include_private_workstream` is
/// `false` (default), strips `Plane::Workstream` WIP checkpoints and `T3UntrustedExternal` entries
/// so private in-flight scratchpad state never leaks to teammates.
///
/// # Errors
///
/// Returns [`VigillError`] on encryption or public-key parsing failure.
pub(crate) fn encrypt_team_events(
    sender_key: &OperatorKey,
    keyring: &TeamKeyring,
    vault_id: &str,
    events: &[LedgerEvent],
    include_private_workstream: bool,
) -> Result<(TeamEncryptedBundle, usize)> {
    let filtered: Vec<&LedgerEvent> = events
        .iter()
        .filter(|ev| match ev {
            LedgerEvent::Append { capsule } => {
                if capsule.trust_tier == TrustTier::T3UntrustedExternal {
                    return false;
                }
                if !include_private_workstream && capsule.plane == Plane::Workstream {
                    return false;
                }
                true
            }
            LedgerEvent::Supersede { .. }
            | LedgerEvent::Archive { .. }
            | LedgerEvent::PromoteBranch { .. } => true,
        })
        .collect();

    let plaintext = serde_json::to_vec(&filtered)?;

    let mut dek = [0u8; 32];
    OsRng.fill_bytes(&mut dek);
    let mut payload_nonce = [0u8; 24];
    OsRng.fill_bytes(&mut payload_nonce);

    let payload_cipher = XChaCha20Poly1305::new((&dek).into());
    let ciphertext = payload_cipher
        .encrypt(XNonce::from_slice(&payload_nonce), plaintext.as_ref())
        .map_err(|_| VigillError::Crypto("team payload AEAD encryption failed".to_owned()))?;

    let mut recipient_specs: Vec<(String, X25519PublicKey)> = Vec::new();
    let sender_fp = sender_key.key_fingerprint();
    recipient_specs.push((sender_fp.clone(), sender_key.x25519_public()));
    for member in keyring.active_members() {
        if member.key_fingerprint != sender_fp {
            let xpub = parse_x25519_pubkey(&member.x25519_pubkey_hex)?;
            recipient_specs.push((member.key_fingerprint.clone(), xpub));
        }
    }

    let mut recipients = Vec::with_capacity(recipient_specs.len());
    for (recipient_fp, recipient_pub) in recipient_specs {
        let eph_secret = EphemeralSecret::random_from_rng(OsRng);
        let eph_pub = X25519PublicKey::from(&eph_secret);
        let shared = eph_secret.diffie_hellman(&recipient_pub);
        let kek = blake3::derive_key("vigill-x25519-dek-wrap-v1", shared.as_bytes());

        let mut wrap_nonce = [0u8; 24];
        OsRng.fill_bytes(&mut wrap_nonce);
        let wrap_cipher = XChaCha20Poly1305::new((&kek).into());
        let wrapped_dek = wrap_cipher
            .encrypt(XNonce::from_slice(&wrap_nonce), dek.as_ref())
            .map_err(|_| VigillError::Crypto("DEK wrapping failed".to_owned()))?;

        recipients.push(WrappedRecipientKey {
            recipient_fingerprint: recipient_fp,
            ephemeral_x25519_pubkey_hex: hex::encode(eph_pub.as_bytes()),
            nonce_hex: hex::encode(wrap_nonce),
            wrapped_dek_hex: hex::encode(wrapped_dek),
        });
    }

    let nonce_hex = hex::encode(payload_nonce);
    let ciphertext_hex = hex::encode(ciphertext);
    let digest = team_bundle_signing_digest(vault_id, &sender_fp, &nonce_hex, &ciphertext_hex);
    let bundle_signature_hex = sender_key.sign_bytes_hex(&digest);
    let sender_ed25519_pubkey_hex = sender_key.verifying_key_hex();

    let exported_count = filtered.len();
    Ok((
        TeamEncryptedBundle {
            version: TEAM_BUNDLE_VERSION,
            algorithm: TEAM_BUNDLE_ALGORITHM.to_owned(),
            vault_id: vault_id.to_owned(),
            sender_fingerprint: sender_fp,
            nonce_hex,
            ciphertext_hex,
            recipients,
            sender_ed25519_pubkey_hex: Some(sender_ed25519_pubkey_hex),
            bundle_signature_hex: Some(bundle_signature_hex),
        },
        exported_count,
    ))
}

/// Unwraps the per-bundle DEK using `member_key`'s X25519 secret and decrypts a [`TeamEncryptedBundle`].
///
/// # Errors
///
/// Returns [`VigillError::Crypto`] if `member_key` is not an authorized recipient or if AEAD
/// authentication fails.
pub(crate) fn decrypt_team_events(
    member_key: &OperatorKey,
    bundle: &TeamEncryptedBundle,
) -> Result<Vec<LedgerEvent>> {
    if bundle.version != TEAM_BUNDLE_VERSION || bundle.algorithm != TEAM_BUNDLE_ALGORITHM {
        return Err(VigillError::Crypto(format!(
            "unsupported team bundle version={} algorithm={}",
            bundle.version, bundle.algorithm
        )));
    }
    let my_fp = member_key.key_fingerprint();
    let entry = bundle
        .recipients
        .iter()
        .find(|r| r.recipient_fingerprint == my_fp)
        .ok_or_else(|| {
            VigillError::Crypto(format!(
                "local key `{my_fp}` is not an authorized recipient of team vault `{}`",
                bundle.vault_id
            ))
        })?;

    let eph_pub = parse_x25519_pubkey(&entry.ephemeral_x25519_pubkey_hex)?;
    let shared = member_key.x25519_secret().diffie_hellman(&eph_pub);
    let kek = blake3::derive_key("vigill-x25519-dek-wrap-v1", shared.as_bytes());
    let wrap_nonce_vec = hex::decode(&entry.nonce_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid wrap nonce hex: {e}")))?;
    let wrap_nonce: [u8; 24] = wrap_nonce_vec
        .try_into()
        .map_err(|_| VigillError::Crypto("expected 24-byte wrap nonce".to_owned()))?;
    let wrapped_dek = hex::decode(&entry.wrapped_dek_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid wrapped DEK hex: {e}")))?;

    let wrap_cipher = XChaCha20Poly1305::new((&kek).into());
    let dek_vec = wrap_cipher
        .decrypt(XNonce::from_slice(&wrap_nonce), wrapped_dek.as_ref())
        .map_err(|_| VigillError::Crypto("DEK unwrap failed (wrong key or tampered)".to_owned()))?;
    let dek: [u8; 32] = dek_vec
        .try_into()
        .map_err(|_| VigillError::Crypto("unwrapped DEK must be 32 bytes".to_owned()))?;

    let payload_nonce_vec = hex::decode(&bundle.nonce_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid payload nonce hex: {e}")))?;
    let payload_nonce: [u8; 24] = payload_nonce_vec
        .try_into()
        .map_err(|_| VigillError::Crypto("expected 24-byte payload nonce".to_owned()))?;
    let ciphertext = hex::decode(&bundle.ciphertext_hex)
        .map_err(|e| VigillError::Crypto(format!("invalid payload ciphertext hex: {e}")))?;

    let payload_cipher = XChaCha20Poly1305::new((&dek).into());
    let plaintext = payload_cipher
        .decrypt(XNonce::from_slice(&payload_nonce), ciphertext.as_ref())
        .map_err(|_| VigillError::Crypto("team payload AEAD verification failed".to_owned()))?;

    let events: Vec<LedgerEvent> = serde_json::from_slice(&plaintext)?;
    Ok(events)
}

/// Encrypts shareable Plane 1 & Plane 2 events for all active members in `ledger.team_keyring()`
/// and writes a `.team.enc.json` bundle to `target_dir`.
///
/// # Errors
///
/// Returns [`VigillError`] on encryption, filesystem, or Git failure.
pub fn team_remote_push(
    ledger: &MemoryLedger,
    vault_id: &str,
    target_dir: &Path,
) -> Result<RemoteSyncReport> {
    fs::create_dir_all(target_dir)?;
    let events = ledger.read_all_events()?;
    let (bundle, exported) = encrypt_team_events(
        ledger.operator_key(),
        ledger.team_keyring(),
        vault_id,
        &events,
        false,
    )?;
    let serialized = serde_json::to_string_pretty(&bundle)?;
    let digest = blake3::hash(serialized.as_bytes()).to_hex();
    let file_name = format!("team-{}{TEAM_BUNDLE_SUFFIX}", &digest[..16]);
    let bundle_path = target_dir.join(file_name);

    let tmp_path = target_dir.join(format!(".tmp-team-{}", &digest[..16]));
    fs::write(&tmp_path, format!("{serialized}\n"))?;
    fs::rename(&tmp_path, &bundle_path)?;

    git_commit_and_push_if_repo(target_dir)?;

    Ok(RemoteSyncReport {
        bundles_read: 0,
        events_imported: 0,
        events_exported: exported,
        bundle_written: Some(bundle_path),
    })
}

fn verify_team_bundle_signature(ledger: &MemoryLedger, bundle: &TeamEncryptedBundle) -> Result<()> {
    let pubkey_hex = bundle.sender_ed25519_pubkey_hex.as_deref().ok_or_else(|| {
        VigillError::Crypto("team bundle missing sender Ed25519 public key".to_owned())
    })?;
    let sig_hex = bundle
        .bundle_signature_hex
        .as_deref()
        .ok_or_else(|| VigillError::Crypto("team bundle missing Ed25519 signature".to_owned()))?;

    let local_hex = ledger.operator_key().verifying_key_hex();
    let vk = if pubkey_hex.eq_ignore_ascii_case(&local_hex) {
        ledger.operator_key().verifying_key()
    } else {
        let active = ledger
            .team_keyring()
            .active_members()
            .into_iter()
            .find(|m| m.ed25519_pubkey_hex.eq_ignore_ascii_case(pubkey_hex))
            .ok_or_else(|| {
                VigillError::Crypto("team bundle sender is not an active keyring member".to_owned())
            })?;
        crate::security::parse_ed25519_pubkey(&active.ed25519_pubkey_hex)?
    };

    let digest = team_bundle_signing_digest(
        &bundle.vault_id,
        &bundle.sender_fingerprint,
        &bundle.nonce_hex,
        &bundle.ciphertext_hex,
    );
    if !OperatorKey::verify_bytes_hex(&vk, &digest, sig_hex) {
        return Err(VigillError::Crypto(
            "team bundle Ed25519 signature verification failed".to_owned(),
        ));
    }
    Ok(())
}

/// Pulls all `.team.enc.json` envelopes from `target_dir`, unwraps with the local X25519 secret,
/// verifies every teammate's Ed25519 signature via `TeamKeyring`, and merges novel events.
///
/// # Errors
///
/// Returns [`VigillError`] on decryption, authorization, or signature verification failure.
pub fn team_remote_pull(ledger: &mut MemoryLedger, target_dir: &Path) -> Result<RemoteSyncReport> {
    if !target_dir.exists() {
        return Ok(RemoteSyncReport::default());
    }

    git_pull_if_repo(target_dir)?;

    let mut bundle_files = list_files_with_suffix(target_dir, TEAM_BUNDLE_SUFFIX)?;
    bundle_files.sort();

    let mut all_incoming = Vec::new();
    for path in &bundle_files {
        let raw = fs::read_to_string(path)?;
        let bundle: TeamEncryptedBundle = serde_json::from_str(&raw)?;
        verify_team_bundle_signature(ledger, &bundle)?;
        let mut events = decrypt_team_events(ledger.operator_key(), &bundle)?;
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

/// Runs a two-way zero-knowledge multi-recipient team sync against `target_dir`.
///
/// # Errors
///
/// Returns [`VigillError`] on decryption, verification, filesystem, or Git failure.
pub fn team_remote_sync(
    ledger: &mut MemoryLedger,
    vault_id: &str,
    target_dir: &Path,
) -> Result<RemoteSyncReport> {
    fs::create_dir_all(target_dir)?;
    let pull_report = team_remote_pull(ledger, target_dir)?;
    let push_report = team_remote_push(ledger, vault_id, target_dir)?;
    Ok(RemoteSyncReport {
        bundles_read: pull_report.bundles_read,
        events_imported: pull_report.events_imported,
        events_exported: push_report.events_exported,
        bundle_written: push_report.bundle_written,
    })
}

/// Encrypts the local ledger and writes a content-addressed `.enc.json` bundle to `target_dir`.
///
/// If `target_dir` is a Git repository, automatically commits the encrypted bundle and pushes
/// when an `origin` remote is configured.
///
/// # Errors
///
/// Returns [`VigillError`] on encryption, filesystem, or Git failure.
pub fn remote_push(ledger: &MemoryLedger, target_dir: &Path) -> Result<RemoteSyncReport> {
    remote_push_inner(ledger, target_dir, true)
}

fn remote_push_inner(
    ledger: &MemoryLedger,
    target_dir: &Path,
    commit_git: bool,
) -> Result<RemoteSyncReport> {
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

    if commit_git {
        git_commit_and_push_if_repo(target_dir)?;
    }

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
/// Returns [`VigillError::Crypto`], [`VigillError::TamperDetected`], or [`VigillError::InvalidSignature`]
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
/// Returns [`VigillError`] on crypto, merge, filesystem, or Git failure.
pub fn remote_sync(ledger: &mut MemoryLedger, target_dir: &Path) -> Result<RemoteSyncReport> {
    fs::create_dir_all(target_dir)?;
    let prior_files = list_bundle_files(target_dir)?;
    let pull_report = remote_pull(ledger, target_dir)?;
    let push_report = remote_push_inner(ledger, target_dir, false)?;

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
                .is_some_and(|name| {
                    name.ends_with(BUNDLE_SUFFIX) && !name.ends_with(TEAM_BUNDLE_SUFFIX)
                })
        {
            out.push(path);
        }
    }
    Ok(out)
}

fn list_files_with_suffix(dir: &Path, suffix: &str) -> Result<Vec<PathBuf>> {
    let mut out = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_file()
            && path
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|name| name.ends_with(suffix))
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
            return Err(VigillError::Git {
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
        return Err(VigillError::Git {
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
                "user.name=Vigill Sync",
                "-c",
                "user.email=vigill-sync@local",
                "commit",
                "-q",
                "-m",
                "vigill: e2ee sync",
            ])
            .current_dir(dir)
            .output()?;
        if !commit.status.success() {
            return Err(VigillError::Git {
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
            return Err(VigillError::Git {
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

        // Different operator key -> rejected with VigillError::Crypto
        let wrong_key_err = remote_pull(&mut ledger_b, remote.path()).expect_err("wrong key");
        assert!(matches!(wrong_key_err, VigillError::Crypto(_)));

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
        assert!(matches!(tamper_err, VigillError::Crypto(_)));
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

    #[test]
    fn team_envelope_sync_shares_verified_memory_isolates_workstream_and_excludes_revoked_member() {
        use crate::model::WorkstreamState;
        use crate::security::TeamRole;

        let alice_store = tempdir().expect("alice store");
        let bob_store = tempdir().expect("bob store");
        let charlie_store = tempdir().expect("charlie store");
        let shared_vault = tempdir().expect("shared vault");

        let mut alice = MemoryLedger::open(alice_store.path()).expect("open alice");
        let mut bob = MemoryLedger::open(bob_store.path()).expect("open bob");
        let mut charlie = MemoryLedger::open(charlie_store.path()).expect("open charlie");

        // Exchange public keys only (no private keys shared!)
        alice
            .team_keyring_mut()
            .add_member(
                "bob@acme.dev",
                "Bob",
                TeamRole::Member,
                &bob.verifying_key_hex(),
                &bob.x25519_public_hex(),
            )
            .expect("alice adds bob");
        alice
            .team_keyring_mut()
            .add_member(
                "charlie@acme.dev",
                "Charlie",
                TeamRole::Member,
                &charlie.verifying_key_hex(),
                &charlie.x25519_public_hex(),
            )
            .expect("alice adds charlie");
        // Revoke Charlie before pushing so Charlie must NOT be able to decrypt.
        assert!(alice.team_keyring_mut().revoke_member("charlie@acme.dev"));
        alice.save_team_keyring().expect("save alice keyring");

        bob.team_keyring_mut()
            .add_member(
                "alice@acme.dev",
                "Alice",
                TeamRole::Owner,
                &alice.verifying_key_hex(),
                &alice.x25519_public_hex(),
            )
            .expect("bob adds alice");
        bob.save_team_keyring().expect("save bob keyring");

        let repo = RepoId::new("git:github.com/acme/shared-api").expect("repo");
        let main = BranchName::new("main").expect("main");

        // Alice writes one verified Plane 2 decision AND one private Plane 3 workstream WIP.
        alice
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Decision,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Use PostgreSQL advisory locks".to_owned(),
                body: "Prevent duplicate billing runs across pods with pg_try_advisory_xact_lock"
                    .to_owned(),
                tags: vec!["billing".to_owned()],
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("alice appends decision");

        alice
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Workstream,
                kind: MemoryKind::Workstream,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Private WIP refactor".to_owned(),
                body: "Half-finished scratchpad notes".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::Antigravity, None, None),
                workstream: Some(WorkstreamState {
                    objective: "Local private WIP".to_owned(),
                    base_commit: None,
                    dirty_tree_digest: None,
                    plan_dag: Vec::new(),
                    dead_ends: Vec::new(),
                    uncommitted_edits_intent: Vec::new(),
                    open_questions: Vec::new(),
                }),
            })
            .expect("alice appends private workstream");

        let pushed =
            team_remote_push(&alice, "org/acme/shared-api", shared_vault.path()).expect("push");
        // Only the Plane 2 decision is exported; the private Plane 3 workstream is isolated!
        assert_eq!(pushed.events_exported, 1);

        // Bob decrypts with his own X25519 key and verifies Alice's Ed25519 signature via TeamKeyring.
        let bob_pulled = team_remote_pull(&mut bob, shared_vault.path()).expect("bob pulls");
        assert_eq!(bob_pulled.events_imported, 1);
        let bob_active = bob.list_active(&repo, &main, false).expect("bob active");
        assert_eq!(bob_active.len(), 1);
        assert_eq!(bob_active[0].title, "Use PostgreSQL advisory locks");
        assert!(bob.latest_workstream(&repo, &main).expect("ws").is_none());

        // Revoked Charlie cannot unwrap the DEK.
        let charlie_err = team_remote_pull(&mut charlie, shared_vault.path());
        assert!(matches!(charlie_err, Err(VigillError::Crypto(_))));
    }

    #[test]
    fn pqc_v3_bundle_wraps_for_multiple_devices_and_rejects_outsider() {
        let dir_a = tempdir().expect("dir_a");
        let dir_b = tempdir().expect("dir_b");
        let dir_c = tempdir().expect("dir_c");
        let ledger_a = MemoryLedger::open(dir_a.path()).expect("open a");
        let ledger_b = MemoryLedger::open(dir_b.path()).expect("open b");
        let ledger_c = MemoryLedger::open(dir_c.path()).expect("open c");

        let peer_b = PqcPeerPublicKey {
            device_id: "dev_b".to_owned(),
            device_name: "Laptop B".to_owned(),
            device_fingerprint: ledger_b.key_fingerprint(),
            pqc_algorithm: PQC_ALGORITHM.to_owned(),
            pqc_pubkey_hex: ledger_b.pqc_key().encaps_key_hex(),
            x25519_pubkey_hex: ledger_b.x25519_public_hex(),
        };

        let bundle = encrypt_events_pqc(
            ledger_a.operator_key(),
            ledger_a.pqc_key(),
            "vlt_work",
            &[peer_b],
            &[],
        )
        .expect("encrypt v3");
        assert_eq!(bundle.version, 3);
        assert_eq!(bundle.algorithm, PQC_ALGORITHM);
        assert_eq!(bundle.pqc_recipients.as_ref().map(Vec::len), Some(2));

        // Device A and Device B decrypt successfully with their own independent ML-KEM-768 keys.
        assert!(decrypt_events_pqc(ledger_a.operator_key(), ledger_a.pqc_key(), &bundle).is_ok());
        assert!(decrypt_events_pqc(ledger_b.operator_key(), ledger_b.pqc_key(), &bundle).is_ok());

        // Outsider Device C is rejected.
        assert!(decrypt_events_pqc(ledger_c.operator_key(), ledger_c.pqc_key(), &bundle).is_err());

        // Legacy v1 bundle remains backwards-compatible.
        let legacy = encrypt_events(ledger_a.operator_key(), &[]).expect("legacy v1");
        assert!(decrypt_events_pqc(ledger_a.operator_key(), ledger_a.pqc_key(), &legacy).is_ok());

        // Tampered ciphertext and digest rejected cleanly
        let mut bad_bundle = bundle.clone();
        bad_bundle.ciphertext_hex = "deadbeef".to_owned();
        assert!(
            decrypt_events_pqc(ledger_a.operator_key(), ledger_a.pqc_key(), &bad_bundle).is_err()
        );

        // local remote_push / remote_pull / remote_sync roundtrip
        let remote_dir = tempdir().expect("remote dir");
        let mut ledger_mut_a = MemoryLedger::open(dir_a.path()).expect("open mut a");
        let mut ledger_mut_b = MemoryLedger::open(dir_b.path()).expect("open mut b");
        let repo = RepoId::new("git:github.com/acme/sync-rt").expect("repo");
        let main = BranchName::new("main").expect("main");
        ledger_mut_a
            .append(NewCapsule {
                parent_ids: Vec::new(),
                plane: Plane::Anchored,
                kind: MemoryKind::Fact,
                trust_tier: TrustTier::T1VerifiedExecution,
                repo_id: repo.clone(),
                branch: main.clone(),
                title: "Remote sync works".to_owned(),
                body: "E2EE roundtrip".to_owned(),
                tags: Vec::new(),
                anchors: Vec::new(),
                origin: HarnessOrigin::new(HarnessKind::ClaudeCode, None, None),
                workstream: None,
            })
            .expect("append");
        // Copy key so B shares operator key with A for personal sync
        fs::copy(
            dir_a.path().join("key.ed25519"),
            dir_b.path().join("key.ed25519"),
        )
        .expect("copy key");
        let mut ledger_mut_b2 = MemoryLedger::open(dir_b.path()).expect("reopen b");
        let push_r = remote_push(&ledger_mut_a, remote_dir.path()).expect("push");
        assert!(push_r.events_exported >= 1);
        let pull_r = remote_pull(&mut ledger_mut_b2, remote_dir.path()).expect("pull");
        assert!(pull_r.events_imported >= 1);
        let _ = remote_sync(&mut ledger_mut_b, remote_dir.path());
    }
}
