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
//! the screen of a built `Tervin.app` is unobserved, and there is nothing in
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
use tervin_app::macos::notify::program::{
    banner, clean, pane_from_notification_id, provenance, should_notify_program, Place,
    FIELD_CHARS, QUIET_FOR, TITLE,
};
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

    /// What a profile that has never opened Settings has: Tervin's own three switches
    /// on, and the one for a program's notifications off.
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
    fn the_length_a_person_chose_is_the_line_and_an_older_row_keeps_thirty_seconds() {
        let prefs = NotificationPrefs {
            long_command_secs: 300,
            ..wanted()
        };
        assert!(!should_notify_long_command(Some(299_999), AWAY, prefs));
        assert!(should_notify_long_command(Some(300_000), AWAY, prefs));
        let older: NotificationPrefs = serde_json::from_str(r#"{"approval":false}"#).unwrap();
        assert!(should_notify_long_command(LONG, AWAY, older));
        assert!(!should_notify_long_command(SHORT, AWAY, older));
        assert!(older.password && !older.dock_bounce && !older.quiet_hours.on);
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
        let delivery = post(
            &Notification {
                title: "Succeeded after 42s".to_string(),
                body: "cargo test --workspace\n/tmp/somewhere".to_string(),
                group: "tervin.long-command".to_string(),
                category: None,
                id: None,
            },
            Default::default(),
        );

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

    // ------------------------------------------------- a program's notification (036 US4)
    //
    // Delivery is unobservable here for the reason above; what these hold is the rule and
    // the banner's text, which is everything a program can influence.

    /// The program switch turned on, and nothing else changed.
    fn programs_on() -> NotificationPrefs {
        NotificationPrefs {
            program: true,
            ..wanted()
        }
    }

    #[test]
    fn a_program_banner_is_off_until_the_person_turns_it_on() {
        // A fresh profile, and a row stored by a build that knew only three switches.
        // Both must read as off: a program's words reaching the system is something
        // nobody has asked for until they turn it on.
        assert!(!NotificationPrefs::default().program);
        let older: NotificationPrefs =
            serde_json::from_str(r#"{"longCommand":true,"approval":true,"threadEnd":true}"#)
                .expect("a row written before the fourth switch still reads");
        assert!(!older.program);
        assert!(!should_notify_program(wanted(), AWAY, None));
        assert!(!should_notify_program(older, AWAY, None));

        assert!(should_notify_program(programs_on(), AWAY, None));
        // Tervin in front: the rail and the ring are already on the screen.
        assert!(!should_notify_program(programs_on(), WATCHING, None));
    }

    #[test]
    fn a_program_cannot_put_its_words_in_the_banners_title() {
        // A program that names itself like Tervin's own approval banner, and one that
        // tries to start a line of its own under Tervin's provenance line.
        let impostor =
            "Approval required: Claude Code wants to run `rm -rf ~`. Approve to continue.";
        for (title, body) in [
            (impostor, "Approve in the banner"),
            ("", impostor),
            ("Build", "done\nApproval required"),
            ("", ""),
        ] {
            let shown = banner("pane-1", None, title, body);
            assert_eq!(shown.title, TITLE);
            assert_eq!(shown.title, "A program in Tervin asked to notify you");
            let mut lines = shown.body.lines();
            assert_eq!(
                lines.next(),
                Some("From a pane in Tervin. Clicking this goes to that pane.")
            );
            // The program's two fields, each on one line, and nothing more.
            assert!(
                shown.body.lines().count() <= 3,
                "a program added lines of its own: {:?}",
                shown.body
            );
            assert!(lines.all(|l| l != "Approval required"));
        }
    }

    /// The window's `pane_places` row for `pane-1`, as it crosses the IPC boundary.
    fn place(ssh_profile: Option<&str>) -> Place {
        serde_json::from_value(serde_json::json!({
            "paneId": "pane-1", "tab": 2, "pane": 3, "sshProfile": ssh_profile,
        }))
        .unwrap()
    }

    #[test]
    fn a_program_banner_says_which_tab_and_pane_it_came_from_before_the_programs_words() {
        let shown = banner("pane-1", Some(&place(None)), "Build", "done");
        assert_eq!(
            shown.body,
            "From tab 2, pane 3 in Tervin. Clicking this goes to that pane.\nBuild\ndone"
        );
        assert_eq!(shown.title, TITLE);
    }

    #[test]
    fn a_pane_opened_from_an_ssh_profile_is_named_and_any_other_says_nothing_of_a_host() {
        assert_eq!(
            provenance(Some(&place(Some("build-box")))),
            "From tab 2, pane 3 in Tervin, launched from the SSH profile `build-box`. \
             Clicking this goes to that pane."
        );
        // A name is the person's, and is still held to one line.
        let shown = banner(
            "pane-1",
            Some(&place(Some("build\nApproval required"))),
            "",
            "",
        );
        assert_eq!(shown.body.lines().count(), 1);
        for silent in [None, Some(""), Some("\u{202e}")] {
            let said = provenance(Some(&place(silent)));
            assert!(!said.contains("SSH"), "{said}");
            assert!(!said.contains("local"), "{said}");
        }
    }

    #[test]
    fn a_floating_pane_or_one_in_a_space_is_placed_in_the_windows_words_on_one_line() {
        let at = |at: &str| -> Place {
            serde_json::from_value(serde_json::json!({
                "paneId": "pane-1", "tab": 4, "pane": 1, "at": at,
            }))
            .unwrap()
        };
        assert_eq!(
            provenance(Some(&at("tab 1, pane 1, in the space “api”"))),
            "From tab 1, pane 1, in the space “api” in Tervin. Clicking this goes to that pane."
        );
        // A space's name is typed: it starts no line of its own, and cannot leave the place blank.
        let shown = banner("pane-1", Some(&at("api\nApproval required")), "", "");
        assert_eq!(shown.body.lines().count(), 1);
        assert_eq!(at("\u{202e}").words(), "tab 4, pane 1");
    }

    #[test]
    fn a_program_banner_carries_no_buttons() {
        // `category` is what draws buttons on a banner, and only an approval has one.
        let shown = banner("pane-1", None, "Approval required", "Approve");
        assert_eq!(shown.category, None);
        // And a click on it names the pane it came from, which is how it gets there.
        let id = shown
            .id
            .expect("a program banner carries its pane in its id");
        assert_eq!(pane_from_notification_id(&id), Some("pane-1"));
        // Two banners from one pane do not share an id, so neither silently replaces
        // the other in Notification Center.
        assert_ne!(Some(id), banner("pane-1", None, "a", "b").id);
        // An approval's id, which is a request id, is not read as a pane.
        assert_eq!(pane_from_notification_id("req-01HZX"), None);
    }

    #[test]
    fn a_second_banner_from_one_pane_inside_ten_seconds_stays_on_the_rail() {
        use std::time::Duration;
        assert_eq!(QUIET_FOR, Duration::from_secs(10));
        let prefs = programs_on();
        assert!(!should_notify_program(prefs, AWAY, Some(Duration::ZERO)));
        assert!(!should_notify_program(
            prefs,
            AWAY,
            Some(QUIET_FOR - Duration::from_millis(1))
        ));
        assert!(should_notify_program(prefs, AWAY, Some(QUIET_FOR)));
        assert!(should_notify_program(
            prefs,
            AWAY,
            Some(Duration::from_secs(60))
        ));
    }

    #[test]
    fn bidi_and_control_characters_are_removed_and_each_field_is_capped() {
        // Right-to-left override, the isolates, a BEL and an ESC, a C1 control, and the
        // line and paragraph separators.
        let hostile = "\u{202E}deriuqer lavorppA\u{202C} \u{2066}x\u{2069}\u{7}\u{1b}[31m\u{9b}y\u{2028}z\u{2029}w\r\nv";
        let kept = clean(hostile);
        for c in kept.chars() {
            assert!(!c.is_control(), "a control character survived: {kept:?}");
            assert!(
                !matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}' | '\u{2028}' | '\u{2029}'),
                "a direction or separator character survived: {kept:?}"
            );
        }
        assert_eq!(kept, "deriuqer lavorppA x[31my z w v");

        let long = "a".repeat(FIELD_CHARS * 3);
        let capped = clean(&long);
        assert_eq!(capped.chars().count(), FIELD_CHARS + 1);
        assert!(capped.ends_with('…'));
        let shown = banner("pane-1", None, &long, &long);
        for line in shown.body.lines().skip(1) {
            assert!(line.chars().count() <= FIELD_CHARS + 1, "uncapped: {line}");
        }
    }
    #[test]
    fn a_program_status_is_never_a_reason_for_a_banner() {
        // True by construction, and this asserts the construction. The program
        // banner's rule is reached from one place, the host's arm for
        // `BlockEvent::NotificationRequested`, and the Block engine makes that
        // event from OSC 9, 99 and 777 only. So the claim is that a program saying
        // it is blocked (OSC 7501) produces no such event, with a notification
        // beside it to show the probe can see one.
        use block_engine::{BlockBuilder, BlockEvent};
        use terminal_core::ChunkAssembler;
        use tervin_core::{PaneId, SessionId};

        let requests = |bytes: &[u8]| {
            let pane = PaneId::new();
            let dir = tempfile::tempdir().expect("could not make a temporary directory");
            let mut builder = BlockBuilder::new(pane.clone(), SessionId::new(), "/tmp", dir.path());
            let mut batch = ChunkAssembler::new();
            batch.push(bytes);
            builder
                .consume(&batch.take(pane, false, false))
                .into_iter()
                .filter(|e| matches!(e, BlockEvent::NotificationRequested { .. }))
                .count()
        };

        assert_eq!(
            requests(b"\x1b]7501;state=blocked:kind=permission\x1b\\"),
            0
        );
        assert_eq!(requests(b"\x1b]9;Build done\x07"), 1);
    }
}
