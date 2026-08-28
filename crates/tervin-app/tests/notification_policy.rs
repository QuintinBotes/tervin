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
    describe_duration, post, should_notify_approval, should_notify_long_command,
    should_notify_thread_end, Delivery, Notification, NotificationPrefs, LONG_COMMAND_MS,
};
// Gated, because the one test that reads it is. `NO_BUNDLE` is the *macOS* reason for
// declining delivery, and the last test below asserts it only inside its macOS arm —
// the non-macOS arm asserts a different reason, which is the whole point that arm is
// making. Imported unconditionally it resolves fine on Linux and is simply unused, and
// `-D warnings` fails the build on that rather than on anything about notifications.
#[cfg(target_os = "macos")]
use tervin_app::macos::notify::NO_BUNDLE;
use tervin_core::ThreadState;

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

    /// Every switch on, which is what a profile that has never opened Settings has.
    fn wanted() -> NotificationPrefs {
        NotificationPrefs::default()
    }

    /// Every switch on except the named one.
    fn without(key: &str) -> NotificationPrefs {
        let mut prefs = wanted();
        match key {
            "long_command" => prefs.long_command = false,
            "approval" => prefs.approval = false,
            "thread_end" => prefs.thread_end = false,
            other => panic!("no such switch: {other}"),
        }
        prefs
    }

    #[test]
    fn a_command_shorter_than_the_threshold_is_not_worth_a_notification() {
        // The failure this prevents is the one that teaches people to switch
        // notifications off: a banner for a `git status` that happened to run in a
        // window behind the browser.
        assert!(!should_notify_long_command(SHORT, AWAY, wanted()));
    }

    #[test]
    fn a_long_command_that_ended_while_you_were_away_is_worth_one() {
        assert!(should_notify_long_command(LONG, AWAY, wanted()));
    }

    #[test]
    fn a_long_command_that_ended_in_front_of_you_is_not() {
        // The shell has already printed the result on the screen the user is looking at.
        // A banner here is a notification about something visible, and every long
        // command in a normal working session would produce one.
        assert!(!should_notify_long_command(LONG, WATCHING, wanted()));
    }

    #[test]
    fn the_threshold_itself_counts_as_long() {
        // Thirty seconds is stated in the spec as the line, so the comparison is `>=`.
        // A millisecond under it is not, which is the half that says the boundary was
        // thought about rather than landed on.
        assert!(should_notify_long_command(
            Some(LONG_COMMAND_MS),
            AWAY,
            wanted()
        ));
        assert!(!should_notify_long_command(
            Some(LONG_COMMAND_MS - 1),
            AWAY,
            wanted()
        ));
    }

    #[test]
    fn a_command_with_no_recorded_duration_is_never_treated_as_a_long_one() {
        // A Block whose end was never seen — the shell exited mid-command, or shell
        // integration was turned off part-way. Tervin does not know how long it ran, and
        // an unknown duration read as a long one would post a banner for a pane that was
        // sitting idle when its shell was killed.
        assert!(!should_notify_long_command(None, AWAY, wanted()));
        assert!(!should_notify_long_command(None, WATCHING, wanted()));
    }

    #[test]
    fn a_profile_that_has_never_opened_settings_gets_all_three_notifications() {
        // The default is stated here rather than only in the type, because the direction
        // is the safety argument: an unset switch that read as "off" would be a
        // permission request that never announced itself, and on Claude Code that is a
        // five-second window closing on nobody.
        let prefs = NotificationPrefs::default();
        assert!(prefs.long_command);
        assert!(prefs.approval);
        assert!(prefs.thread_end);
    }

    #[test]
    fn a_long_command_the_user_switched_off_is_not_announced_however_long_it_ran() {
        // The switch is asked before the two conditions Tervin guesses with, so no
        // combination of duration and focus can talk its way past it.
        assert!(!should_notify_long_command(
            LONG,
            AWAY,
            without("long_command")
        ));
        assert!(!should_notify_long_command(
            Some(60 * 60 * 1000),
            AWAY,
            without("long_command")
        ));
    }

    #[test]
    fn switching_off_finished_commands_leaves_a_permission_request_announced() {
        // The whole reason there are three switches rather than one. A person silencing
        // build-finished banners has not asked to stop being told that an agent is
        // waiting on them, and conflating the two would silence the one notification
        // that is a question rather than a report.
        assert!(should_notify_approval(without("long_command")));
        assert!(should_notify_thread_end(
            ThreadState::Completed,
            without("long_command")
        ));
    }

    #[test]
    fn switching_off_permission_banners_is_honoured_and_nothing_else_is() {
        assert!(!should_notify_approval(without("approval")));
        assert!(should_notify_long_command(LONG, AWAY, without("approval")));
        assert!(should_notify_thread_end(
            ThreadState::Failed,
            without("approval")
        ));
    }

    #[test]
    fn a_thread_that_has_not_finished_is_never_announced_however_the_switch_is_set() {
        // Both halves of the question live in one function so a caller cannot satisfy
        // the switch and forget the state. `Editing` is the one that would arrive most
        // often if the check were dropped — it is emitted many times inside a single
        // turn — and `WaitingForPermission` is the one that would be worst: a banner
        // saying a Thread had stopped, posted at the moment it started waiting for you.
        assert!(!should_notify_thread_end(ThreadState::Editing, wanted()));
        assert!(!should_notify_thread_end(
            ThreadState::WaitingForPermission,
            wanted()
        ));
        assert!(!should_notify_thread_end(
            ThreadState::Editing,
            without("thread_end")
        ));
    }

    #[test]
    fn a_finished_thread_is_announced_until_the_user_says_otherwise() {
        assert!(should_notify_thread_end(ThreadState::Completed, wanted()));
        assert!(!should_notify_thread_end(
            ThreadState::Completed,
            without("thread_end")
        ));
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

        // **The claim is "nothing was posted, and the reason is legible", and that is
        // true on every platform — but the reason is not the same one.** This asserted
        // `NO_BUNDLE` unconditionally, which was correct for as long as the only host was
        // a Mac and went red the first time the suite was built on Linux, where `post`'s
        // non-macOS arm answers "Notification Center is macOS only". Both are honest
        // `NotAttempted`s with a reason, and asserting only the macOS one made a portable
        // claim look like a macOS one.
        let Delivery::NotAttempted(reason) = delivery else {
            panic!("a process with no bundle posted a notification: {delivery:?}");
        };
        assert!(
            !reason.trim().is_empty(),
            "delivery was declined with no reason, which is the one thing the honesty \
             rule does not allow"
        );

        #[cfg(target_os = "macos")]
        {
            assert_eq!(reason, NO_BUNDLE);
            // And the reason is one a reader learns something from, which is the same
            // standard `tests/macos_capabilities.rs` holds every stated absence to.
            assert!(
                NO_BUNDLE.contains("Tervin.app"),
                "the reason does not say where delivery does happen: {NO_BUNDLE}"
            );
        }
        #[cfg(not(target_os = "macos"))]
        {
            // Not "not supported": the rule is that an absence says what the reader
            // should understand instead, and this arm names the platform boundary.
            assert!(
                reason.contains("macOS"),
                "the non-macOS reason does not say why nothing was posted: {reason}"
            );
        }
    }
}
