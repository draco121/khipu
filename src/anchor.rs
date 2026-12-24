//! Zero-LLM Git & Tree-sitter AST structural anchoring and drift verification.

use crate::error::{Result, VigillError};
use crate::model::{BranchName, CodeAnchor, DriftStatus, RepoId};
use chrono::{DateTime, Utc};
use std::fs;
use std::path::Path;
use std::process::Command;
use tree_sitter::{Language, Node, Parser};

/// Detected Git repository topology for the active working tree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RepoContext {
    /// Canonical repository identifier (`git:<remote>` or `local:<hash>`).
    pub repo_id: RepoId,
    /// Current branch name (defaults to `main` outside Git repos).
    pub branch: BranchName,
    /// Current `HEAD` commit SHA, if available.
    pub head_commit: Option<String>,
    /// BLAKE3 digest of current uncommitted status + diff, if dirty.
    pub dirty_tree_digest: Option<String>,
}

/// Supported Tree-sitter languages for structural symbol anchoring.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SourceLanguage {
    Rust,
    TypeScript,
    Tsx,
    Python,
    Go,
    Java,
    C,
    Cpp,
    Ruby,
}

impl SourceLanguage {
    fn from_path(path: &Path) -> Option<Self> {
        match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "rs" => Some(Self::Rust),
            "ts" | "mts" | "cts" | "js" | "mjs" => Some(Self::TypeScript),
            "tsx" | "jsx" => Some(Self::Tsx),
            "py" => Some(Self::Python),
            "go" => Some(Self::Go),
            "java" => Some(Self::Java),
            "c" | "h" => Some(Self::C),
            "cc" | "cpp" | "cxx" | "hpp" | "hh" => Some(Self::Cpp),
            "rb" => Some(Self::Ruby),
            _ => None,
        }
    }

    fn ts_language(self) -> Language {
        match self {
            Self::Rust => tree_sitter_rust::LANGUAGE.into(),
            Self::TypeScript => tree_sitter_typescript::LANGUAGE_TYPESCRIPT.into(),
            Self::Tsx => tree_sitter_typescript::LANGUAGE_TSX.into(),
            Self::Python => tree_sitter_python::LANGUAGE.into(),
            Self::Go => tree_sitter_go::LANGUAGE.into(),
            Self::Java => tree_sitter_java::LANGUAGE.into(),
            Self::C => tree_sitter_c::LANGUAGE.into(),
            Self::Cpp => tree_sitter_cpp::LANGUAGE.into(),
            Self::Ruby => tree_sitter_ruby::LANGUAGE.into(),
        }
    }

    const fn symbol_node_kinds(self) -> &'static [&'static str] {
        match self {
            Self::Rust => &[
                "function_item",
                "struct_item",
                "enum_item",
                "trait_item",
                "impl_item",
            ],
            Self::TypeScript | Self::Tsx => &[
                "function_declaration",
                "method_definition",
                "class_declaration",
                "interface_declaration",
                "type_alias_declaration",
            ],
            Self::Python => &["function_definition", "class_definition"],
            Self::Go => &["function_declaration", "method_declaration", "type_spec"],
            Self::Java => &[
                "method_declaration",
                "class_declaration",
                "interface_declaration",
                "record_declaration",
                "enum_declaration",
            ],
            Self::C => &["function_definition", "struct_specifier", "enum_specifier"],
            Self::Cpp => &[
                "function_definition",
                "class_specifier",
                "struct_specifier",
                "enum_specifier",
            ],
            Self::Ruby => &["method", "singleton_method", "class", "module"],
        }
    }
}

/// Inspects Git metadata for `workspace`, falling back gracefully outside Git repositories.
///
/// # Errors
///
/// Returns [`VigillError::Validation`] if the normalized repository identifier is invalid.
pub fn detect_repo_context(workspace: &Path) -> Result<RepoContext> {
    let remote = run_git(workspace, &["remote", "get-url", "origin"]).ok();
    let repo_id = match remote {
        Some(url) if !url.is_empty() => RepoId::new(normalize_remote_url(&url))?,
        _ => {
            let canonical = workspace
                .canonicalize()
                .unwrap_or_else(|_| workspace.to_path_buf());
            let hash = blake3::hash(canonical.to_string_lossy().as_bytes());
            RepoId::new(format!("local:{}", &hash.to_hex()[..16]))?
        }
    };

    let branch_raw = run_git(workspace, &["rev-parse", "--abbrev-ref", "HEAD"])
        .ok()
        .filter(|b| !b.is_empty() && b != "HEAD")
        .unwrap_or_else(|| "main".to_owned());
    let branch = BranchName::new(branch_raw)?;

    let head_commit = run_git(workspace, &["rev-parse", "HEAD"])
        .ok()
        .filter(|s| !s.is_empty());

    let dirty_tree_digest = compute_dirty_digest(workspace);

    Ok(RepoContext {
        repo_id,
        branch,
        head_commit,
        dirty_tree_digest,
    })
}

/// Returns local Git branch names already merged into `HEAD` (excluding the active branch).
#[must_use]
pub fn list_merged_branches(workspace: &Path) -> Vec<String> {
    let Ok(output) = run_git(
        workspace,
        &["branch", "--merged", "HEAD", "--format=%(refname:short)"],
    ) else {
        return Vec::new();
    };
    output
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .collect()
}

/// Compact summary of a Git commit used by automatic progress tracking.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GitCommitSummary {
    /// Full commit SHA.
    pub sha: String,
    /// Short 7-character commit SHA.
    pub short_sha: String,
    /// Committer UTC timestamp.
    pub timestamp: DateTime<Utc>,
    /// Commit subject line.
    pub subject: String,
    /// Up to 8 touched file paths.
    pub files: Vec<String>,
}

/// Returns recent commits on `HEAD` since `since_sha` (inclusive of merges), ordered newest-first.
///
/// Gracefully returns an empty `Vec` outside Git repositories or when `since_sha == HEAD`.
/// If `since_sha` is unknown (e.g. after force-push/rebase), falls back to the latest commit only.
#[must_use]
pub fn recent_commits_since(
    workspace: &Path,
    since_sha: Option<&str>,
    limit: usize,
) -> Vec<GitCommitSummary> {
    let max_count = limit.clamp(1, 50);
    let max_arg = format!("--max-count={max_count}");
    let range_arg;
    let raw_log = match since_sha.map(str::trim).filter(|s| !s.is_empty()) {
        Some(base) => {
            if let Ok(head) = run_git(workspace, &["rev-parse", "HEAD"])
                && head.trim() == base
            {
                return Vec::new();
            }
            range_arg = format!("{base}..HEAD");
            run_git(
                workspace,
                &["log", &max_arg, "--format=%H\x1f%cI\x1f%s", &range_arg],
            )
            .or_else(|_| {
                run_git(
                    workspace,
                    &["log", "--max-count=1", "--format=%H\x1f%cI\x1f%s", "HEAD"],
                )
            })
        }
        None => run_git(
            workspace,
            &["log", &max_arg, "--format=%H\x1f%cI\x1f%s", "HEAD"],
        ),
    };

    let Ok(output) = raw_log else {
        return Vec::new();
    };

    let mut commits = Vec::new();
    for line in output.lines() {
        let mut parts = line.split('\x1f');
        let Some(sha) = parts.next().map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let ts_raw = parts.next().unwrap_or("").trim();
        let subject = parts.next().unwrap_or("").trim().to_owned();
        if subject.is_empty() {
            continue;
        }
        let timestamp = DateTime::parse_from_rfc3339(ts_raw)
            .map(|dt| dt.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now());
        let short_sha = sha.chars().take(7).collect();
        let files = run_git(
            workspace,
            &["diff-tree", "--no-commit-id", "--name-only", "-r", sha],
        )
        .map(|f| {
            f.lines()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .take(8)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default();
        commits.push(GitCommitSummary {
            sha: sha.to_owned(),
            short_sha,
            timestamp,
            subject,
            files,
        });
    }
    commits
}

/// Returns all currently existing local Git branch names (`None` if `workspace` is not a Git repo).
#[must_use]
pub fn list_local_branches(workspace: &Path) -> Option<Vec<String>> {
    let output = run_git(workspace, &["branch", "--format=%(refname:short)"]).ok()?;
    Some(
        output
            .lines()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect(),
    )
}

/// Resolves `rel_path` strictly inside `repo_root` to prevent path traversal and arbitrary file reads.
fn resolve_safe_repo_path(repo_root: &Path, rel_path: &str) -> Result<std::path::PathBuf> {
    if Path::new(rel_path).is_absolute() {
        return Err(VigillError::Validation {
            field: "file_path",
            reason: format!("absolute path not allowed: `{rel_path}`"),
        });
    }
    let canonical_root = repo_root.canonicalize()?;
    let candidate = repo_root.join(rel_path);
    let canonical_target = candidate.canonicalize()?;
    if !canonical_target.starts_with(&canonical_root) {
        return Err(VigillError::Validation {
            field: "file_path",
            reason: format!("path escapes repository root: `{rel_path}`"),
        });
    }
    Ok(canonical_target)
}

/// Creates a structural [`CodeAnchor`] for `rel_path` and an optional Tree-sitter symbol name.
///
/// # Errors
///
/// Returns [`VigillError::Io`] if the file cannot be read, [`VigillError::Validation`] if `rel_path`
/// escapes `repo_root`, or [`VigillError::AnchorParse`] if `symbol_fqn` is requested but cannot be
/// located in the parsed AST.
pub fn build_anchor(
    repo_root: &Path,
    rel_path: &str,
    symbol_fqn: Option<&str>,
) -> Result<CodeAnchor> {
    let full_path = resolve_safe_repo_path(repo_root, rel_path)?;
    let content = fs::read_to_string(&full_path)?;
    let file_blob_hash = format!("blake3:{}", blake3::hash(content.as_bytes()).to_hex());

    let ast_subtree_hash = match symbol_fqn {
        Some(symbol) => {
            let hash = extract_symbol_ast_hash(&full_path, &content, symbol)?;
            Some(hash)
        }
        None => None,
    };

    Ok(CodeAnchor {
        file_path: rel_path.replace('\\', "/"),
        file_blob_hash,
        symbol_fqn: symbol_fqn.map(str::to_owned),
        ast_subtree_hash,
    })
}

/// Verifies a single [`CodeAnchor`] against the current working tree in `O(file_size)` with zero LLM tokens.
#[must_use]
pub fn verify_anchor(repo_root: &Path, anchor: &CodeAnchor) -> DriftStatus {
    let Ok(full_path) = resolve_safe_repo_path(repo_root, &anchor.file_path) else {
        return DriftStatus::OrphanedRed;
    };
    let Ok(content) = fs::read_to_string(&full_path) else {
        return DriftStatus::OrphanedRed;
    };

    let current_blob_hash = format!("blake3:{}", blake3::hash(content.as_bytes()).to_hex());
    if current_blob_hash == anchor.file_blob_hash {
        return DriftStatus::ValidGreen;
    }

    // File changed: check whether the anchored AST symbol itself survived unchanged!
    if let (Some(symbol), Some(expected_ast_hash)) = (
        anchor.symbol_fqn.as_deref(),
        anchor.ast_subtree_hash.as_deref(),
    ) {
        return match extract_symbol_ast_hash(&full_path, &content, symbol) {
            Ok(current_ast_hash) if current_ast_hash == expected_ast_hash => {
                // Other parts of the file changed, but the anchored symbol's AST is identical.
                DriftStatus::ValidGreen
            }
            Ok(_) => DriftStatus::DriftedAmber,
            Err(_) => DriftStatus::OrphanedRed,
        };
    }

    // Whole-file anchor whose contents changed.
    DriftStatus::DriftedAmber
}

/// Aggregates drift verification across all anchors attached to a capsule.
///
/// Worst status wins: `OrphanedRed > DriftedAmber > ValidGreen`.
#[must_use]
pub fn verify_anchors(repo_root: &Path, anchors: &[CodeAnchor]) -> DriftStatus {
    if anchors.is_empty() {
        return DriftStatus::Unanchored;
    }
    let mut aggregate = DriftStatus::ValidGreen;
    for anchor in anchors {
        match verify_anchor(repo_root, anchor) {
            DriftStatus::OrphanedRed => return DriftStatus::OrphanedRed,
            DriftStatus::DriftedAmber => aggregate = DriftStatus::DriftedAmber,
            DriftStatus::ValidGreen | DriftStatus::Unanchored => {}
        }
    }
    aggregate
}

/// Parses `source` with Tree-sitter and returns a whitespace/comment-normalized BLAKE3 hash for `symbol`.
fn extract_symbol_ast_hash(path: &Path, source: &str, symbol: &str) -> Result<String> {
    let Some(lang) = SourceLanguage::from_path(path) else {
        return Err(VigillError::AnchorParse {
            path: path.to_path_buf(),
            reason: "unsupported source language for AST anchoring".to_owned(),
        });
    };

    let mut parser = Parser::new();
    parser
        .set_language(&lang.ts_language())
        .map_err(|e| VigillError::AnchorParse {
            path: path.to_path_buf(),
            reason: format!("failed to initialize tree-sitter grammar: {e}"),
        })?;

    let tree = parser
        .parse(source, None)
        .ok_or_else(|| VigillError::AnchorParse {
            path: path.to_path_buf(),
            reason: "tree-sitter returned no syntax tree".to_owned(),
        })?;

    let target_name = symbol.rsplit("::").next().unwrap_or(symbol);
    let node = find_symbol_node(tree.root_node(), source.as_bytes(), lang, target_name)
        .ok_or_else(|| VigillError::AnchorParse {
            path: path.to_path_buf(),
            reason: format!("symbol `{symbol}` not found in syntax tree"),
        })?;

    let mut hasher = blake3::Hasher::new();
    hash_normalized_subtree(node, source.as_bytes(), &mut hasher);
    Ok(format!("blake3:{}", hasher.finalize().to_hex()))
}

fn find_symbol_node<'a>(
    node: Node<'a>,
    src: &[u8],
    lang: SourceLanguage,
    target_name: &str,
) -> Option<Node<'a>> {
    if lang.symbol_node_kinds().contains(&node.kind())
        && extract_symbol_name(node, src).is_some_and(|name| name == target_name)
    {
        return Some(node);
    }

    let mut cursor = node.walk();
    for child in node.children(&mut cursor) {
        if let Some(found) = find_symbol_node(child, src, lang, target_name) {
            return Some(found);
        }
    }
    None
}

fn extract_symbol_name<'a>(node: Node<'a>, src: &'a [u8]) -> Option<&'a str> {
    if let Some(name_node) = node.child_by_field_name("name")
        && let Ok(text) = name_node.utf8_text(src)
    {
        return Some(text.rsplit("::").next().unwrap_or(text));
    }
    // C and C++ `function_definition` nest the identifier inside `declarator` -> `function_declarator`.
    let mut current = node.child_by_field_name("declarator")?;
    for _ in 0..8 {
        if matches!(
            current.kind(),
            "identifier" | "field_identifier" | "destructor_name" | "type_identifier"
        ) {
            return current.utf8_text(src).ok();
        }
        if current.kind() == "qualified_identifier"
            && let Some(name_node) = current.child_by_field_name("name")
        {
            return name_node.utf8_text(src).ok();
        }
        if let Some(next) = current.child_by_field_name("declarator") {
            current = next;
        } else {
            break;
        }
    }
    None
}

/// Hashes AST node kinds and leaf tokens while ignoring comments and trivia whitespace.
fn hash_normalized_subtree(node: Node<'_>, src: &[u8], hasher: &mut blake3::Hasher) {
    let kind = node.kind();
    if kind.contains("comment") {
        return;
    }
    hasher.update(kind.as_bytes());
    hasher.update(b"(");
    if node.child_count() == 0 {
        if let Ok(text) = node.utf8_text(src) {
            hasher.update(text.trim().as_bytes());
        }
    } else {
        let mut cursor = node.walk();
        for child in node.children(&mut cursor) {
            hash_normalized_subtree(child, src, hasher);
        }
    }
    hasher.update(b")");
}

fn run_git(workspace: &Path, args: &[&str]) -> Result<String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(workspace)
        .output()?;
    if !output.status.success() {
        return Err(VigillError::Git {
            command: format!("git {}", args.join(" ")),
            stderr: String::from_utf8_lossy(&output.stderr).trim().to_owned(),
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn compute_dirty_digest(workspace: &Path) -> Option<String> {
    let status = run_git(workspace, &["status", "--porcelain"]).ok()?;
    if status.is_empty() {
        return None;
    }
    let diff = run_git(workspace, &["diff", "HEAD"]).unwrap_or_default();
    let mut hasher = blake3::Hasher::new();
    hasher.update(status.as_bytes());
    hasher.update(b"\n---\n");
    hasher.update(diff.as_bytes());
    Some(format!("blake3:{}", hasher.finalize().to_hex()))
}

fn normalize_remote_url(url: &str) -> String {
    let trimmed = url.trim().trim_end_matches(".git");
    if let Some(rest) = trimmed.strip_prefix("git@") {
        return format!("git:{}", rest.replace(':', "/"));
    }
    if let Some(rest) = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .or_else(|| trimmed.strip_prefix("ssh://git@"))
    {
        return format!("git:{rest}");
    }
    format!("git:{trimmed}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn ast_anchor_survives_unrelated_edits_and_detects_symbol_drift() {
        let dir = tempdir().expect("tempdir");
        let file = dir.path().join("payments.rs");
        fs::write(
            &file,
            "fn helper() -> i32 { 1 }\n\npub fn process_webhook(id: u64) -> bool { id > 0 }\n",
        )
        .expect("write initial");

        let anchor =
            build_anchor(dir.path(), "payments.rs", Some("process_webhook")).expect("build anchor");
        assert_eq!(verify_anchor(dir.path(), &anchor), DriftStatus::ValidGreen);

        // Insert unrelated lines and comments above process_webhook: line numbers shift, AST unchanged!
        fs::write(
            &file,
            "// New header\nfn helper() -> i32 { 42 }\nfn extra() {}\n\npub fn process_webhook(id: u64) -> bool { /* comment */ id > 0 }\n",
        )
        .expect("write shifted");
        assert_eq!(verify_anchor(dir.path(), &anchor), DriftStatus::ValidGreen);

        // Mutate the anchored function's logic -> DriftedAmber!
        fs::write(
            &file,
            "pub fn process_webhook(id: u64) -> bool { id > 100 }\n",
        )
        .expect("write mutated");
        assert_eq!(
            verify_anchor(dir.path(), &anchor),
            DriftStatus::DriftedAmber
        );

        // Delete the anchored symbol -> OrphanedRed!
        fs::write(&file, "fn something_else() {}\n").expect("write deleted");
        assert_eq!(verify_anchor(dir.path(), &anchor), DriftStatus::OrphanedRed);
    }

    #[test]
    fn ast_anchoring_supports_java_c_cpp_and_ruby() {
        let dir = tempdir().expect("tempdir");

        // Java
        fs::write(
            dir.path().join("Ledger.java"),
            "public class Ledger { public int settle(int x) { return x + 1; } }\n",
        )
        .expect("write java");
        let java_anchor =
            build_anchor(dir.path(), "Ledger.java", Some("settle")).expect("java anchor");
        assert_eq!(
            verify_anchor(dir.path(), &java_anchor),
            DriftStatus::ValidGreen
        );

        // C
        fs::write(
            dir.path().join("hash.c"),
            "int compute_hash(int x) { return x * 31; }\n",
        )
        .expect("write c");
        let c_anchor = build_anchor(dir.path(), "hash.c", Some("compute_hash")).expect("c anchor");
        assert_eq!(
            verify_anchor(dir.path(), &c_anchor),
            DriftStatus::ValidGreen
        );

        // C++
        fs::write(
            dir.path().join("engine.cpp"),
            "class Engine { public: int run(int v) { return v + 2; } };\nint Engine::run(int v) { return v + 2; }\n",
        )
        .expect("write cpp");
        let cpp_anchor =
            build_anchor(dir.path(), "engine.cpp", Some("Engine::run")).expect("cpp anchor");
        assert_eq!(
            verify_anchor(dir.path(), &cpp_anchor),
            DriftStatus::ValidGreen
        );

        // Ruby
        fs::write(
            dir.path().join("worker.rb"),
            "class Worker\n  def perform(id)\n    id.to_s\n  end\nend\n",
        )
        .expect("write rb");
        let rb_anchor = build_anchor(dir.path(), "worker.rb", Some("perform")).expect("rb anchor");
        assert_eq!(
            verify_anchor(dir.path(), &rb_anchor),
            DriftStatus::ValidGreen
        );
    }

    #[test]
    fn remote_url_normalizes_ssh_and_https_identically() {
        assert_eq!(
            normalize_remote_url("git@github.com:acme/payments.git"),
            "git:github.com/acme/payments"
        );
        assert_eq!(
            normalize_remote_url("https://github.com/acme/payments.git"),
            "git:github.com/acme/payments"
        );
        assert_eq!(
            normalize_remote_url("http://git.local/acme/app"),
            "git:git.local/acme/app"
        );
        assert_eq!(
            normalize_remote_url("ssh://git@github.com/acme/app.git"),
            "git:github.com/acme/app"
        );
        assert_eq!(normalize_remote_url("plain/path"), "git:plain/path");
    }

    #[test]
    fn anchor_edge_cases_traversal_unanchored_git_commits_and_fallback() {
        let dir = tempdir().expect("dir");
        assert!(build_anchor(dir.path(), "/etc/passwd", None).is_err());

        let outside = tempdir().expect("outside");
        fs::write(outside.path().join("secret.rs"), "fn s() {}\n").expect("write");
        let escape_rel = format!(
            "../{}/secret.rs",
            outside.path().file_name().expect("name").to_string_lossy()
        );
        assert!(build_anchor(dir.path(), &escape_rel, None).is_err());

        // Unsupported file extension error when requesting symbol AST
        fs::write(dir.path().join("notes.txt"), "hello world\n").expect("txt");
        assert!(build_anchor(dir.path(), "notes.txt", Some("sym")).is_err());

        // Whole-file anchor detects drift when contents change
        let whole = build_anchor(dir.path(), "notes.txt", None).expect("whole");
        fs::write(dir.path().join("notes.txt"), "changed\n").expect("txt2");
        assert_eq!(verify_anchor(dir.path(), &whole), DriftStatus::DriftedAmber);
        assert_eq!(verify_anchors(dir.path(), &[]), DriftStatus::Unanchored);

        // Non-git dir returns graceful defaults
        assert!(list_merged_branches(dir.path()).is_empty());
        assert!(list_local_branches(dir.path()).is_none());
        assert!(recent_commits_since(dir.path(), None, 5).is_empty());

        // Git repo with commits + dirty tree + recent_commits_since variations
        let init = Command::new("git")
            .args(["init", "-b", "main"])
            .current_dir(dir.path())
            .output()
            .expect("git init");
        assert!(init.status.success());
        let _ = Command::new("git")
            .args(["config", "user.email", "t@example.com"])
            .current_dir(dir.path())
            .output();
        let _ = Command::new("git")
            .args(["config", "user.name", "Test"])
            .current_dir(dir.path())
            .output();
        let _ = Command::new("git")
            .args(["add", "."])
            .current_dir(dir.path())
            .output();
        let _ = Command::new("git")
            .args(["commit", "-m", "initial commit"])
            .current_dir(dir.path())
            .output();
        let head1 = run_git(dir.path(), &["rev-parse", "HEAD"]).expect("head1");
        assert!(recent_commits_since(dir.path(), Some(&head1), 5).is_empty());

        fs::write(dir.path().join("notes.txt"), "commit2\n").expect("c2");
        let _ = Command::new("git")
            .args(["add", "."])
            .current_dir(dir.path())
            .output();
        let _ = Command::new("git")
            .args(["commit", "-m", "second commit"])
            .current_dir(dir.path())
            .output();
        let commits = recent_commits_since(dir.path(), Some(&head1), 5);
        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].subject, "second commit");
        let fallback_commits = recent_commits_since(
            dir.path(),
            Some("0000000000000000000000000000000000000000"),
            5,
        );
        assert_eq!(fallback_commits.len(), 1);

        fs::write(dir.path().join("dirty.txt"), "uncommitted\n").expect("dirty");
        let ctx = detect_repo_context(dir.path()).expect("ctx");
        assert!(ctx.dirty_tree_digest.is_some());
        assert!(ctx.head_commit.is_some());
        assert_eq!(
            list_local_branches(dir.path()).expect("branches"),
            vec!["main"]
        );
    }
}
