//! What the secret filter must remove, and what it must leave alone.

use vigill::{BrainKind, BrainStore, SaveNoteInput, SecretScrubber};

/// Joined at run time so secret scanners do not flag this file.
fn j(parts: &[&str]) -> String {
    parts.concat()
}

#[test]
fn removes_secrets_however_they_are_written() {
    let r = "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8";
    // (text, the part that must be gone)
    let cases = [
        ("DB_PASSWORD=hunter2hunter2".to_owned(), "hunter2hunter2"),
        (
            "export DB_PASSWORD='s3cr3t pass phrase'".to_owned(),
            "s3cr3t pass phrase",
        ),
        ("POSTGRES_PASSWORD=swordfish".to_owned(), "swordfish"),
        (format!("OPENAI_API_KEY={r}"), r),
        (format!("AWS_SECRET_ACCESS_KEY={r}/+x"), r),
        (format!("RESEND_API_KEY: {r}"), r),
        (format!("STRIPE_WEBHOOK_SECRET={r}"), r),
        (
            r#"{"password": "hunter2hunter2"}"#.to_owned(),
            "hunter2hunter2",
        ),
        (
            r#"{"password":"correct horse battery"}"#.to_owned(),
            "correct horse battery",
        ),
        (format!(r#"{{"clientSecret": "{r}"}}"#), r),
        (format!("const apiKey = '{r}';"), r),
        (format!("accessToken := \"{r}\""), r),
        ("password: letmein99".to_owned(), "letmein99"),
        (
            "postgres://app:p4ssw0rd@db.internal:5432/app".to_owned(),
            "p4ssw0rd",
        ),
        ("redis://:p4ssw0rd@cache:6379".to_owned(), "p4ssw0rd"),
        (format!("Authorization: Bearer {r}"), r),
        (j(&["sk", "_live_", r]), r),
        (j(&["rk", "_test_", r]), r),
        (j(&["whsec", "_", r]), r),
        (j(&["xox", "b-123456789012-", r]), r),
        (
            j(&["https://hooks.slack", ".com/services/T000/B000/", r]),
            r,
        ),
        (j(&["npm", "_", r]), r),
        (j(&["glp", "at-", r]), r),
        (j(&["ASIA", "ABCDEFGHIJKLMNOP"]), "ABCDEFGHIJKLMNOP"),
        (j(&["-----BEGIN RSA PRIV", "ATE KEY-----\n", r, r, "\n"]), r),
    ];
    for (text, secret) in cases {
        let report = SecretScrubber::scrub(&text);
        assert!(
            !report.sanitized.contains(secret),
            "{text} -> {}",
            report.sanitized
        );
        assert!(report.redactions > 0, "{text}");
        let again = SecretScrubber::scrub(&report.sanitized);
        assert_eq!(again.sanitized, report.sanitized, "not stable");
        assert_eq!(again.redactions, 0, "counted twice: {}", report.sanitized);
    }
}

#[test]
fn leaves_ordinary_text_alone() {
    for text in [
        "Set max_tokens: 8192000 for long answers",
        "total_token = 123456789",
        "DB_PASSWORD=${DB_PASSWORD}",
        "DB_PASSWORD=$DB_PASSWORD_FROM_VAULT",
        "api_key = os.environ[\"OPENAI_API_KEY\"]",
        "const token = process.env.GITHUB_TOKEN2;",
        "Set OPENAI_API_KEY=<your-key-here1> first",
        "{\"password\": \"string\", \"token\": \"string\"}",
        "The refresh token: rotated on every use",
        "primary_key: user_id_and_tenant_1",
        "See https://example.com:8080/a@b and git@github.com:acme/app.git",
        "The tokenizer: potion-retrieval-32M",
        "Bearer tokens expire after 15 minutes",
        "if password == confirm_password2 { ok() }",
    ] {
        let report = SecretScrubber::scrub(text);
        assert_eq!(report.sanitized, text);
        assert_eq!(report.redactions, 0, "{text}");
    }
}

#[test]
fn labels_are_filtered_too() {
    let dir = tempfile::tempdir().expect("dir");
    let mut brain = BrainStore::open(dir.path()).expect("open");
    let key = j(&["AKIA", "ABCDEFGHIJKLMNOP"]);
    let saved = brain
        .save(SaveNoteInput {
            kind: BrainKind::Fact,
            title: "Deploy user".to_owned(),
            body: "Used by CI.".to_owned(),
            labels: vec![key.clone()],
            ..Default::default()
        })
        .expect("save");
    let labels = saved.note().labels.join(" ");
    assert!(!labels.contains(&key.to_lowercase()), "{labels}");
}
