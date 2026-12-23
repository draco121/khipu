//! Typed error definitions for the Vigill memory plane.

use std::path::PathBuf;
use thiserror::Error;

/// Convenience result alias for fallible Vigill operations.
pub type Result<T> = std::result::Result<T, VigillError>;

/// Backward-compatible alias for [`VigillError`].
pub type KhipuError = VigillError;

/// Domain error variants returned by the Vigill library API.
#[derive(Debug, Error)]
#[non_exhaustive]
pub enum VigillError {
    /// Input failed boundary validation.
    #[error("invalid {field}: {reason}")]
    Validation {
        /// Name of the invalid field or parameter.
        field: &'static str,
        /// Human-readable validation failure reason.
        reason: String,
    },

    /// Taint-lattice policy blocked an unsafe write, promotion, or cross-workspace transfer.
    #[error("taint policy violation: {reason}")]
    TaintViolation {
        /// Explanation of the blocked taint transition.
        reason: String,
    },

    /// Content-addressed BLAKE3 digest did not match the capsule payload.
    #[error("tamper detected for capsule {id}: expected {expected}, computed {actual}")]
    TamperDetected {
        /// Declared capsule identifier.
        id: String,
        /// Expected hash stored in the capsule.
        expected: String,
        /// Recomputed hash from canonical serialization.
        actual: String,
    },

    /// Ed25519 signature verification failed for a capsule.
    #[error("invalid signature on capsule {id}")]
    InvalidSignature {
        /// Capsule identifier whose signature failed.
        id: String,
    },

    /// Failed to parse source code or extract AST symbols for an anchor.
    #[error("anchor parse failed for {path}: {reason}")]
    AnchorParse {
        /// File path that failed AST parsing.
        path: PathBuf,
        /// Underlying parser or symbol lookup reason.
        reason: String,
    },

    /// Requested capsule, proposal, or workstream could not be found.
    #[error("item not found: {id}")]
    NotFound {
        /// Missing identifier.
        id: String,
    },

    /// Git subprocess invocation failed.
    #[error("git command `{command}` failed: {stderr}")]
    Git {
        /// Subcommand executed.
        command: String,
        /// Captured standard error output.
        stderr: String,
    },

    /// Filesystem I/O failure.
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),

    /// JSON serialization or deserialization failure.
    #[error("json codec error: {0}")]
    Json(#[from] serde_json::Error),

    /// SQLite materialized view failure.
    #[error("sqlite index error: {0}")]
    Sqlite(#[from] rusqlite::Error),

    /// OS filesystem watcher failure.
    #[error("filesystem watch error: {0}")]
    Watch(String),

    /// End-to-end encryption or decryption failure.
    #[error("crypto error: {0}")]
    Crypto(String),
}
