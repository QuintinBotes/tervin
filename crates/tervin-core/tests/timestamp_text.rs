//! The exact text of every timestamp format Tervin writes.
//!
//! The ledger seal hashes `to_rfc3339`, SQLite rows hold it, IPC and the board's JSON carry
//! the serde form, and handoff and provider rows carry the `to_rfc3339_opts` forms. A clock
//! library that printed `.12` where the last one printed `.120`, or `Z` where it printed
//! `+00:00`, would break every seal on disk and every text comparison in SQL, so these
//! strings were taken from the chrono build and must not move (#386).

use tervin_core::SecondsFormat;
use tervin_core::Timestamp;

/// Whole seconds, milliseconds, microseconds (what macOS gives `now`), and nanoseconds.
fn instants() -> [Timestamp; 5] {
    [
        Timestamp::from_timestamp(1_757_000_010, 0).unwrap(),
        Timestamp::from_timestamp(1_757_000_010, 120_000_000).unwrap(),
        Timestamp::from_timestamp(1_757_000_010, 924_544_000).unwrap(),
        Timestamp::from_timestamp(1_757_000_010, 123_400_000).unwrap(),
        Timestamp::from_timestamp(1_757_000_010, 5).unwrap(),
    ]
}

#[test]
fn rfc3339_is_auto_precision_with_a_numeric_offset() {
    let got: Vec<String> = instants().iter().map(|t| t.to_rfc3339()).collect();
    assert_eq!(
        got,
        [
            "2025-09-04T15:33:30+00:00",
            "2025-09-04T15:33:30.120+00:00",
            "2025-09-04T15:33:30.924544+00:00",
            "2025-09-04T15:33:30.123400+00:00",
            "2025-09-04T15:33:30.000000005+00:00",
        ]
    );
}

#[test]
fn serde_and_debug_are_auto_precision_with_z() {
    let want = [
        "2025-09-04T15:33:30Z",
        "2025-09-04T15:33:30.120Z",
        "2025-09-04T15:33:30.924544Z",
        "2025-09-04T15:33:30.123400Z",
        "2025-09-04T15:33:30.000000005Z",
    ];
    for (t, want) in instants().iter().zip(want) {
        assert_eq!(serde_json::to_string(t).unwrap(), format!("\"{want}\""));
        assert_eq!(format!("{t:?}"), want);
    }
}

#[test]
fn the_fixed_precision_forms_used_by_handoff_providers_and_orbit() {
    let [_, millis, micros, ..] = instants();
    assert_eq!(
        micros.to_rfc3339_opts(SecondsFormat::Secs, true),
        "2025-09-04T15:33:30Z"
    );
    assert_eq!(
        micros.to_rfc3339_opts(SecondsFormat::Millis, true),
        "2025-09-04T15:33:30.924Z"
    );
    assert_eq!(
        millis.to_rfc3339_opts(SecondsFormat::Millis, true),
        "2025-09-04T15:33:30.120Z"
    );
    assert_eq!(
        millis.to_rfc3339_opts(SecondsFormat::AutoSi, true),
        "2025-09-04T15:33:30.120Z"
    );
}

#[test]
fn every_form_tervin_ever_wrote_reads_back_to_the_same_instant() {
    for t in instants() {
        let rfc = t.to_rfc3339();
        let json = serde_json::to_string(&t).unwrap();
        assert_eq!(serde_json::from_str::<Timestamp>(&json).unwrap(), t);
        assert_eq!(
            serde_json::from_str::<Timestamp>(&format!("\"{rfc}\"")).unwrap(),
            t
        );
    }
    // Rows in the committed SQLite fixtures, and an offset a hand-written file could carry.
    for (stored, secs, nanos) in [
        ("2025-09-04T15:33:30+00:00", 1_757_000_010, 0),
        (
            "2026-12-10T16:48:21.924544+00:00",
            1_796_921_301,
            924_544_000,
        ),
        ("2026-10-26T15:01:07.500Z", 1_793_026_867, 500_000_000),
        ("2025-09-04T17:33:30+02:00", 1_757_000_010, 0),
    ] {
        let read: Timestamp = serde_json::from_str(&format!("\"{stored}\"")).unwrap();
        assert_eq!(
            read,
            Timestamp::from_timestamp(secs, nanos).unwrap(),
            "{stored}"
        );
    }
}

#[test]
fn the_default_instant_is_the_unix_epoch() {
    assert_eq!(
        Timestamp::default().to_rfc3339(),
        "1970-01-01T00:00:00+00:00"
    );
}
