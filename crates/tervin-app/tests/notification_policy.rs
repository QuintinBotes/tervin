//! When a finished command is worth interrupting someone for, and when nothing is sent.
//!
//! Slice 18.1b. Delivery is the half of this feature that cannot be tested:
//! `UNUserNotificationCenter` raises in a process with no application bundle, which is
//! every binary `cargo test` builds, so [`macos::notify::post`] refuses to call it and a
//! test that drove the real thing would only ever assert that nothing happened.
//!
//! That is asserted here too, because it is a real claim rather than a gap — the last
//! test drives the actual delivery path against the actual `NSBundle` of this actual
//! process, and holds it to saying so instead of raising. But the claim the *feature*
//! rests on is the rule, which is pure and lives in
//! [`macos::notify::should_notify_long_command`]: over thirty seconds, and only while
//! Tervin was not the window in front of you. The three numbers below are the spec's,
//! and each one is a different mistake if it is wrong. Whether a banner then appears on
//! the screen of a built `Tervin.app` is `docs/MANUAL-TEST.md`, and there is nothing in
//! `cargo test` that can stand in for it.
//!
//! Named `notification_policy` inside, because cargo's `--` filter matches test paths
//! rather than file names: without the module, `cargo test -p tervin-app --
//! notification_policy` reports a cheerful green run of zero tests.

use tervin_app::macos::notify::{
    describe_duration, post, should_notify_long_command, Delivery, Notification, LONG_COMMAND_MS,
    NO_BUNDLE,
};

mod notification_policy {
    use super::*;

    /// Just under the threshold, and just over it.
    ///
    /// A second either side rather than a minute, because the interesting failure is an
    /// off-by-one in the comparison and a wide margin would pass with `>` where the spec
    /// says thirty seconds counts.
    const SHORT: Option<u64> = Some(29_000);
    const LONG: Option<u64> = Some(31_000);

    /// The window was not in front of the user when the command ended.
    const AWAY: bool = false;
    /// It was.
    const WATCHING: bool = true;

    #[test]
    fn a_command_shorter_than_the_threshold_is_not_worth_a_notification() {
        // The failure this prevents is the one that teaches people to switch
        // notifications off: a banner for a `git status` that happened to run in a
        // window behind the browser.
        assert!(!should_notify_long_command(SHORT, AWAY));
    }

    #[test]
    fn a_long_command_that_ended_while_you_were_away_is_worth_one() {
        assert!(should_notify_long_command(LONG, AWAY));
    }

    #[test]
    fn a_long_command_that_ended_in_front_of_you_is_not() {
        // The shell has already printed the result on the screen the user is looking at.
        // A banner here is a notification about something visible, and every long
        // command in a normal working session would produce one.
        assert!(!should_notify_long_command(LONG, WATCHING));
    }

    #[test]
    fn the_threshold_itself_counts_as_long() {
        // Thirty seconds is stated in the spec as the line, so the comparison is `>=`.
        // A millisecond under it is not, which is the half that says the boundary was
        // thought about rather than landed on.
        assert!(should_notify_long_command(Some(LONG_COMMAND_MS), AWAY));
        assert!(!should_notify_long_command(Some(LONG_COMMAND_MS - 1), AWAY));
    }

    #[test]
    fn a_command_with_no_recorded_duration_is_never_treated_as_a_long_one() {
        // A Block whose end was never seen — the shell exited mid-command, or shell
        // integration was turned off part-way. Tervin does not know how long it ran, and
        // an unknown duration read as a long one would post a banner for a pane that was
        // sitting idle when its shell was killed.
        assert!(!should_notify_long_command(None, AWAY));
        assert!(!should_notify_long_command(None, WATCHING));
    }

    #[test]
    fn the_duration_a_banner_reports_is_one_a_reader_does_not_have_to_convert() {
        // Under a minute, seconds. Over it, both parts: `134s` is a division the reader
        // performs at a glance from the corner of a screen, which is the one moment they
        // are least willing to.
        assert_eq!(describe_duration(31_000), "31s");
        assert_eq!(describe_duration(59_999), "59s");
        assert_eq!(describe_duration(60_000), "1m 0s");
        assert_eq!(describe_duration(134_000), "2m 14s");
        // Truncated rather than rounded, so the number never claims more time than the
        // command took.
        assert_eq!(describe_duration(89_900), "1m 29s");
    }

    #[test]
    fn nothing_is_posted_from_a_process_that_macos_does_not_treat_as_an_application() {
        // The real delivery path, in the real process this test is running in, against
        // the real `NSBundle`. A `cargo test` binary has no `Info.plist` and therefore no
        // bundle identifier, which is exactly the case where
        // `UNUserNotificationCenter::currentNotificationCenter` raises — so this is the
        // guard, asserted where the raise would happen rather than reasoned about.
        //
        // It is also the reason the two Notification Center rows in the macOS section are
        // `Partial` and not `Supported`. Delivery is not observable from here, and a
        // capability is upgraded by an observation.
        let delivery = post(&Notification {
            title: "Succeeded after 42s".to_string(),
            body: "cargo test --workspace\n/tmp/somewhere".to_string(),
            group: "tervin.long-command".to_string(),
            category: None,
            id: None,
        });

        assert_eq!(delivery, Delivery::NotAttempted(NO_BUNDLE));
        // And the reason is one a reader learns something from, which is the same
        // standard `tests/macos_capabilities.rs` holds every stated absence to.
        assert!(
            NO_BUNDLE.contains("Tervin.app"),
            "the reason does not say where delivery does happen: {NO_BUNDLE}"
        );
    }
}
