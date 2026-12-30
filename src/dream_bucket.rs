//! Decides when enough worth learning from has built up to run Dreaming early.
//!
//! Works like a leaky bucket: each new note adds points for how useful it is, and points drain away
//! over time. The level is worked out from the notes themselves, so there is nothing to keep in
//! sync between processes and draining never loses a note: the scheduled run still sees them all.

use crate::brain::{AUTO_CAPTURE_LABEL, BrainKind, BrainNote};
use chrono::{DateTime, Duration, Utc};

/// Points a typical useful note adds. Turns the "about N useful notes" setting into a level.
pub(crate) const POINTS_PER_NOTE: f64 = 3.0;
/// Points that drain away each hour.
const DRAIN_PER_HOUR: f64 = 2.0;

/// Text a tool wrote in the user's place.
const MACHINE_TEXT: [&str; 6] = [
    "<",
    "[Request interrupted",
    "[SYSTEM NOTIFICATION",
    "[Image:",
    "Tool loaded",
    "This session is being continued",
];
/// Replies that only tell the agent to carry on.
const GO_AHEADS: [&str; 16] = [
    "yes",
    "no",
    "ok",
    "okay",
    "sure",
    "go",
    "go ahead",
    "continue",
    "proceed",
    "do it",
    "start",
    "next",
    "thanks",
    "thank you",
    "tool loaded",
    "yes please",
];

/// How much `note` is worth learning from.
pub(crate) fn worth(note: &BrainNote) -> f64 {
    let automatic = note.labels.iter().any(|l| l == AUTO_CAPTURE_LABEL);
    match note.kind {
        BrainKind::Inbox if is_machine_text(&note.body) => 0.0,
        BrainKind::Inbox => 4.0,
        // One failed command says little. Someone writing down a dead end says a lot.
        BrainKind::DeadEnd if automatic => 0.25,
        BrainKind::Decision
        | BrainKind::DeadEnd
        | BrainKind::Fact
        | BrainKind::Preference
        | BrainKind::Procedure => 3.0,
        BrainKind::Episodic => said_by_user(&note.body).map(user_text_worth).fold(
            // The agent talking to itself, unless the user said something here.
            if note.body.contains("[USER]") {
                0.0
            } else {
                0.2
            },
            f64::max,
        ),
        // Dreaming writes the rest itself.
        _ => 0.0,
    }
}

fn is_machine_text(text: &str) -> bool {
    let text = text.trim_start();
    MACHINE_TEXT.iter().any(|start| text.starts_with(start))
}

fn said_by_user(body: &str) -> impl Iterator<Item = &str> {
    body.split("[USER]")
        .skip(1)
        .map(|part| part.split("\n[ASSISTANT]").next().unwrap_or(part).trim())
}

fn user_text_worth(text: &str) -> f64 {
    let plain = text.trim_end_matches(['.', '!', '?', ',']).to_lowercase();
    match text.split_whitespace().count() {
        _ if is_machine_text(text) || GO_AHEADS.contains(&plain.as_str()) => 0.0,
        0 | 1 => 0.0,
        // Short, but may be a verdict: "both reels flawless".
        2..=5 => 1.0,
        _ => 2.0,
    }
}

/// Whether notes saved after `since` filled the bucket to `capacity`, and saving has now been quiet
/// for `quiet`, so that one run covers the whole burst.
pub(crate) fn is_due(
    notes: &[BrainNote],
    since: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
    capacity: f64,
    quiet: Duration,
) -> bool {
    let mut added: Vec<(DateTime<Utc>, f64)> = notes
        .iter()
        .filter(|n| n.created_at <= now && since.is_none_or(|s| n.created_at > s))
        .map(|n| (n.created_at, worth(n)))
        .filter(|(_, points)| *points > 0.0)
        .collect();
    added.sort_by_key(|(at, _)| *at);

    let mut level = 0.0_f64;
    let mut filled = false;
    let mut last: Option<DateTime<Utc>> = None;
    for (at, points) in added {
        if let Some(last) = last {
            let hours = (at - last).num_seconds() as f64 / 3600.0;
            level = (level - DRAIN_PER_HOUR * hours).max(0.0);
        }
        level += points;
        // Once full it stays due, even if it drains while waiting for a quiet moment.
        filled |= level >= capacity;
        last = Some(at);
    }
    filled && last.is_some_and(|last| now - last >= quiet)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::brain::{BrainStore, SaveNoteInput};

    fn note(kind: BrainKind, body: &str, labels: &[&str]) -> BrainNote {
        let dir = tempfile::tempdir().expect("dir");
        let mut brain = BrainStore::open(dir.path()).expect("open");
        let saved = brain
            .save(SaveNoteInput {
                kind,
                title: "Title".to_owned(),
                body: body.to_owned(),
                labels: labels.iter().map(|&l| l.to_owned()).collect(),
                ..Default::default()
            })
            .expect("save");
        saved.note().clone()
    }

    #[test]
    fn useful_notes_score_and_noise_does_not() {
        use BrainKind::{DeadEnd, Decision, Episodic, Inbox, Synaptic};
        let cases: [(BrainKind, &str, &[&str], f64); 13] = [
            (Inbox, "No, use pnpm here, not npm.", &["tap"], 4.0),
            (Inbox, "<system-reminder> The date changed.", &["tap"], 0.0),
            (Decision, "Payments use Stripe.", &[], 3.0),
            (DeadEnd, "Raising the timeout caused retries.", &[], 3.0),
            (DeadEnd, "Exit code 1", &["tap"], 0.25),
            (
                Episodic,
                "[USER] make every page fit phones and tablets",
                &[],
                2.0,
            ),
            (Episodic, "[USER] both reels flawless", &[], 1.0),
            (Episodic, "[USER] go ahead", &[], 0.0),
            (Episodic, "[USER] Yes.", &[], 0.0),
            (Episodic, "[USER] Tool loaded.", &[], 0.0),
            (
                Episodic,
                "[USER] <task-notification> build finished with exit code 0",
                &[],
                0.0,
            ),
            (Episodic, "[ASSISTANT] Now the full engine files.", &[], 0.2),
            (Synaptic, "Both projects verify before release.", &[], 0.0),
        ];
        for (kind, body, labels, expected) in cases {
            let got = worth(&note(kind, body, labels));
            assert!((got - expected).abs() < 1e-9, "{kind:?} {body:?}: {got}");
        }
        let both =
            "[USER] ok\n[ASSISTANT] Done.\n[USER] now move the billing page to its own route";
        assert!((worth(&note(Episodic, both, &[])) - 2.0).abs() < 1e-9);
    }

    /// `count` decisions, `every` apart, the last one saved at `end`.
    fn decisions(count: i32, every: Duration, end: DateTime<Utc>) -> Vec<BrainNote> {
        let one = note(BrainKind::Decision, "Payments use Stripe.", &[]);
        (0..count)
            .map(|i| BrainNote {
                created_at: end - every * i,
                ..one.clone()
            })
            .collect()
    }

    #[test]
    fn a_burst_fills_the_bucket_and_a_trickle_drains_away() {
        let now = Utc::now();
        let quiet = Duration::minutes(10);
        let end = now - quiet;
        let burst = decisions(12, Duration::minutes(1), end);
        // 36 points, minus a third of a point drained over 11 minutes.
        assert!(is_due(&burst, None, now, 35.0, quiet));
        assert!(!is_due(&burst, None, now, 37.0, quiet));
        let trickle = decisions(40, Duration::hours(2), end);
        assert!(!is_due(&trickle, None, now, 35.0, quiet));
    }

    #[test]
    fn a_full_bucket_waits_for_quiet_and_is_emptied_by_a_run() {
        let now = Utc::now();
        let quiet = Duration::minutes(10);
        let burst = decisions(20, Duration::minutes(1), now - Duration::minutes(9));
        assert!(!is_due(&burst, None, now, 35.0, quiet));
        let later = now + Duration::minutes(1);
        assert!(is_due(&burst, None, later, 35.0, quiet));
        // Waiting overnight does not drain it back below full.
        assert!(is_due(&burst, None, now + Duration::hours(12), 35.0, quiet));
        assert!(!is_due(&burst, Some(now), later, 35.0, quiet));
    }
}
