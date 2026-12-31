//! Every row of the macOS section reports the level it has actually earned.
//!
//! Slice 18.1a. The section is nineteen switches in the mockup and almost nothing in the
//! build, so what it ships is a table of [`CapabilityLevel`]s. That makes the honesty
//! rule structural — `Unsupported` cannot be built without a reason, `Partial` cannot be
//! built without a note — and it makes this file the check on the half a type cannot
//! reach: whether the reason is an *answer*.
//!
//! "Not supported" is a valid `String` and a useless sentence. So the assertions below
//! are about the content: a reason long enough to have said something, and, for the two
//! rows whose absence is a permanent consequence of a decision recorded in SECURITY.md,
//! the word that decision turns on.
//!
//! Two tests are the ones that will fail on somebody else's branch, and deliberately.
//! They hold the Notification Center rows to what this build can actually reach: one
//! reads this crate's own `Cargo.toml` — the same bytes cargo reads — and one calls the
//! delivery path and asks what it did.
//!
//! The first of them has already been wrong once, which is why it is written the way it
//! is. Its original version matched the string `tauri-plugin-notification` anywhere in
//! the manifest; slice 18.1b posts through `UNUserNotificationCenter` instead and
//! explained why in a comment naming that plugin — so the test matched a comment,
//! returned early and went on passing while asserting nothing at all. A check that can
//! be satisfied by prose is a check that will be, so it now matches a dependency key at
//! the start of a line.
//!
//! Named `macos_capabilities` inside, because cargo's `--` filter matches test paths
//! rather than file names: without the module, `cargo test -p tervin-app --
//! macos_capabilities` reports a cheerful green run of zero tests.

//! **Every assertion here names the platform rather than reading the host's.** `status_on`
//! was already split out from `macos_status` so the not-a-Mac answer could be exercised on
//! a Mac; the seventeen call sites below used the host-reading form, which was invisible
//! for as long as the only host was a Mac. Building on Linux for the first time turned
//! fifteen of these red — they were asserting macOS rows against a `MacosStatus` that had
//! correctly answered "this build is running on Linux".
//!
//! Naming the platform is better than gating the file behind `cfg(target_os = "macos")`:
//! it keeps the macOS section under test everywhere, which is what the split was for.
use tervin_app::macos::{
    dock, notify, status_on, MacosRow, MacosStatus, Platform, DOCK_MENU_TOOLKIT, TAO_APP_DELEGATE,
};
use tervin_core::CapabilityLevel;

mod macos_capabilities {
    use super::*;

    /// Shortest reason that could be an answer rather than a verdict.
    ///
    /// "Not supported" is thirteen characters and says nothing; the shortest reason in
    /// the table is over a hundred. Forty is well clear of the first and well under the
    /// second, so it catches a placeholder without becoming a word count nobody can
    /// satisfy honestly.
    const SHORTEST_USEFUL_REASON: usize = 40;

    /// Every row of a status, in the order the section draws them.
    fn rows(status: &MacosStatus) -> Vec<&MacosRow> {
        status.groups.iter().flat_map(|g| g.rows.iter()).collect()
    }

    /// One named row, or a failure naming what was there instead.
    fn row<'a>(status: &'a MacosStatus, id: &str) -> &'a MacosRow {
        rows(status)
            .into_iter()
            .find(|r| r.id == id)
            .unwrap_or_else(|| {
                panic!(
                    "no row `{id}`; the section has {:?}",
                    rows(status).iter().map(|r| r.id).collect::<Vec<_>>()
                )
            })
    }

    /// Both readings of the section: the window answered, and the window did not.
    ///
    /// One row differs between them, and it is the only row in the table whose level is
    /// an observation — so a claim about "every row" has to hold for both or it is a
    /// claim about one of them.
    fn both_readings() -> [MacosStatus; 2] {
        [
            status_on(Platform::Macos, Some("dark")),
            status_on(Platform::Macos, None),
        ]
    }

    #[test]
    fn every_stated_absence_says_why_and_every_caveat_says_what() {
        for status in both_readings() {
            for row in rows(&status) {
                match &row.level {
                    CapabilityLevel::Unsupported { reason } => {
                        assert!(
                            reason.len() >= SHORTEST_USEFUL_REASON,
                            "row `{}` states an absence in {} characters: {reason}",
                            row.id,
                            reason.len()
                        );
                        // The one phrasing this repository names as wrong. A user reading
                        // it learns only that they already knew.
                        assert!(
                            !reason.to_lowercase().starts_with("not supported"),
                            "row `{}` answers with a verdict rather than a reason: {reason}",
                            row.id
                        );
                    }
                    CapabilityLevel::Partial { note } => {
                        assert!(
                            note.len() >= SHORTEST_USEFUL_REASON,
                            "row `{}` claims a partial capability with a {}-character note: \
                             {note}",
                            row.id,
                            note.len()
                        );
                    }
                    // `Supported` carries no text by design, and `Unknown` is the level
                    // this table never uses: every row here is a question that has been
                    // answered, even where the answer is no.
                    CapabilityLevel::Supported => {}
                    CapabilityLevel::Unknown => {
                        panic!(
                            "row `{}` reports Unknown; a row in this section is either \
                             built, caveated, or absent with a reason",
                            row.id
                        )
                    }
                }
            }
        }
    }

    #[test]
    fn the_time_sensitive_row_names_code_signing_as_what_it_would_take() {
        let status = status_on(Platform::Macos, Some("dark"));
        let level = &row(&status, "notify_time_sensitive").level;
        let CapabilityLevel::Unsupported { reason } = level else {
            panic!("Time Sensitive is not a stated absence: {level:?}");
        };
        // The whole reason it can never be earned by writing code. The entitlement is
        // issued against a paid provisioning profile, and SECURITY.md records unsigned
        // as a permanent decision rather than a gap — so a row that only said "not
        // built" would read as a to-do.
        assert!(
            reason.to_lowercase().contains("sign"),
            "the reason does not name code signing: {reason}"
        );
        assert!(
            reason.contains("com.apple.developer.usernotifications.time-sensitive"),
            "the reason does not name the entitlement it needs: {reason}"
        );
    }

    #[test]
    fn the_focus_filter_row_names_code_signing_as_what_it_would_take() {
        let status = status_on(Platform::Macos, Some("dark"));
        let level = &row(&status, "notify_focus_filter").level;
        let CapabilityLevel::Unsupported { reason } = level else {
            panic!("Focus filter is not a stated absence: {level:?}");
        };
        assert!(
            reason.to_lowercase().contains("sign"),
            "the reason does not name code signing: {reason}"
        );
        assert!(
            reason.contains("SetFocusFilterIntent"),
            "the reason does not name what a Focus filter actually is: {reason}"
        );
    }

    #[test]
    fn following_the_system_appearance_is_supported_only_once_the_window_has_answered() {
        // The one row in the section that is observed rather than declared, and the
        // reason the whole table takes an argument. Answered:
        let observed = status_on(Platform::Macos, Some("dark"));
        let answered = row(&observed, "system_appearance");
        assert_eq!(answered.level, CapabilityLevel::Supported);
        assert!(
            answered.detail.contains("dark"),
            "a Supported row should name the observation that earned it: {}",
            answered.detail
        );

        // Not answered. A host that cannot report its appearance cannot be followed, and
        // claiming otherwise would be the upgrade-on-configuration this codebase refuses:
        // the feature is written either way, and only one of these is a capability.
        let silent = status_on(Platform::Macos, None);
        let unanswered = row(&silent, "system_appearance");
        let CapabilityLevel::Unsupported { reason } = &unanswered.level else {
            panic!(
                "an unanswered window still claims the capability: {:?}",
                unanswered.level
            );
        };
        // Says what happens instead, which is what makes it an answer rather than a dead
        // end — and it is the same answer Appearance gives in place of its own switch.
        assert!(
            reason.contains("Appearance"),
            "the reason does not say where the theme comes from instead: {reason}"
        );
    }

    #[test]
    fn no_two_rows_share_an_id() {
        // The id is the row's key in the UI and its test id. Two rows sharing one is a
        // React list that drops a row and a test that asserts about the wrong one.
        let status = status_on(Platform::Macos, Some("light"));
        let mut seen = std::collections::BTreeSet::new();
        for row in rows(&status) {
            assert!(seen.insert(row.id), "two rows share the id `{}`", row.id);
        }
        assert_eq!(
            seen.len(),
            rows(&status).len(),
            "the section lost a row between two reads"
        );
    }

    /// The mockup's macOS tab, which this section answers switch for switch.
    const SWITCHES_IN_THE_MOCKUP: usize = 19;

    #[test]
    fn the_section_answers_every_switch_the_mockup_drew_and_names_each_difference() {
        // Written because the count was prose and nothing else. `macos.rs` and
        // `ARCHITECTURE.md` both say twenty against nineteen and both name the two
        // reasons; a row quietly added or dropped would leave three documents stating a
        // number none of them could still derive, and a reviewer counting by hand got
        // nineteen — the security group has four rows and reads like three, because
        // `touch_id_row()` is a call rather than a literal.
        //
        // The number is deliberately not `assert!(>= 19)`. A floor would pass while the
        // section grew a row that answers nothing in the mockup, which is the fake
        // feature parity this table exists instead of.
        let status = status_on(Platform::Macos, Some("dark"));
        let rows = rows(&status);
        assert_eq!(
            rows.len(),
            SWITCHES_IN_THE_MOCKUP + 6,
            "the section is {} rows against the mockup's {SWITCHES_IN_THE_MOCKUP}. The \
             six extras are the Shortcuts/URL-scheme split, the AppleScript row the \
             mockup never drew (slice 32.2 — a scriptable surface the table did not \
             state would be a hidden capability), \"Close, hide and quit\", which \
             states what the red button does now that it puts Tervin away instead of \
             ending it, spec 036's switch for a program's notifications, #976's for a password question and spec 035's quick terminal; a further extra needs its own sentence in the module header and \
             in ARCHITECTURE.md before it lands, and a missing one is a designed switch \
             this build stopped answering: {:?}",
            rows.len(),
            rows.iter().map(|r| r.id).collect::<Vec<_>>()
        );

        // The three differences, held to the rows that are them rather than to the
        // sentence describing them: one mockup switch became two, one was renamed to
        // what it actually does, and one answers no mockup switch at all. All are named
        // in `macos.rs`'s header — a fourth difference arriving unnamed is what this
        // catches.
        for id in [
            "shortcuts",
            "url_scheme",
            "hold_sleep",
            "applescript",
            "notify_program",
            "notify_password",
            "quick_terminal",
        ] {
            assert!(
                rows.iter().any(|r| r.id == id),
                "row `{id}` is gone, and the count above is only true with it"
            );
        }
    }

    #[test]
    fn the_dock_progress_row_names_the_total_it_does_not_have() {
        // Slice 18.2a shipped the badge beside this row and deliberately not the bar.
        // The distinction is the honesty rule at its narrowest: the badge is a number
        // Tervin already holds, and a determinate bar is a fraction — so it needs a
        // denominator, and every source that could supply one refuses to. The reason has
        // to say that, or the row reads as a to-do somebody will helpfully close by
        // dividing by something.
        let status = status_on(Platform::Macos, Some("dark"));
        let level = &row(&status, "dock_progress").level;
        let CapabilityLevel::Unsupported { reason } = level else {
            panic!("Dock progress is not a stated absence: {level:?}");
        };
        assert!(
            reason.contains("TaskProgress"),
            "the reason does not name the type that carries no total: {reason}"
        );
        assert!(
            reason.contains("no total"),
            "the reason does not say the total is what is missing: {reason}"
        );
        assert!(
            reason.contains("block://progress"),
            "the reason does not account for the other thing that reports progress: \
             {reason}"
        );
    }

    #[test]
    fn the_dock_badge_row_claims_the_count_and_not_the_icon() {
        // The badge ships, and what ships is one half of it: the window's own waiting
        // count is handed to the platform. Nothing in this process has a Dock tile — a
        // Dock tile belongs to a running application and `cargo test` builds a binary —
        // so the row may not be `Supported`, for exactly the reason the notification
        // rows may not be.
        let status = status_on(Platform::Macos, Some("dark"));
        let badge = row(&status, "dock_badge");
        let CapabilityLevel::Partial { note } = &badge.level else {
            panic!(
                "the Dock badge row claims a level no test here can see: {:?}",
                badge.level
            );
        };
        assert!(
            note.contains("Waiting on you"),
            "the note does not say which count the badge is: {note}"
        );
        assert!(
            note.contains("Tervin.app"),
            "the note does not say where the badge can actually be observed: {note}"
        );
    }

    #[test]
    fn nothing_waiting_clears_the_badge_rather_than_drawing_a_zero() {
        // `Some(0)` is not the same instruction as `None` on macOS, whatever Tauri's
        // doc comment says: the runtime maps it onto `setBadgeLabel:@"0"`, which is a
        // mark on the icon announcing that nothing needs you. The badge exists to be
        // absent then.
        assert_eq!(dock::badge_for(0), None);
    }

    #[test]
    fn the_badge_carries_the_number_of_agents_waiting() {
        assert_eq!(dock::badge_for(1), Some(1));
        assert_eq!(dock::badge_for(7), Some(7));
    }

    #[test]
    fn a_count_too_large_for_the_platform_is_clamped_rather_than_wrapped() {
        // Unreachable from the Deck and asserted anyway, because the failure mode is
        // not "a wrong number" but a negative one: `as i64` on a `usize` past the
        // signed range wraps, and macOS would draw the result.
        let badge = dock::badge_for(usize::MAX).expect("a count that large is still a badge");
        assert!(
            badge > 0,
            "a count past what the platform's type holds wrapped to {badge}"
        );
    }

    /// The `dock_menu` row's reason, or a failure saying the row stopped being an
    /// absence.
    ///
    /// Three tests read it, and each is about a different half of one answer, so a
    /// single test asserting all of them would report "the Dock menu reason is wrong"
    /// for three unrelated failures.
    fn dock_menu_reason(status: &MacosStatus) -> String {
        let level = &row(status, "dock_menu").level;
        let CapabilityLevel::Unsupported { reason } = level else {
            panic!(
                "the Dock menu row no longer states an absence: {level:?}. If a Dock menu \
                 was built, these three tests are about a claim that is no longer being \
                 made and should be replaced by tests about the menu"
            );
        };
        reason.clone()
    }

    #[test]
    fn the_dock_menu_row_names_the_delegate_the_menu_would_have_had_to_be_attached_to() {
        // Slice 18.2b. The row was already an absence and the old reason said only that
        // Tervin adds nothing, which reads as an oversight — so the next person to reach
        // for it starts from nothing. What actually stands in the way is specific: macOS
        // asks the *application delegate* for a Dock menu, and that object belongs to
        // tao. A reason that does not name it leaves the reader to rediscover which of
        // four crates owns the thing.
        let reason = dock_menu_reason(&status_on(Platform::Macos, Some("dark")));
        assert!(
            reason.contains("applicationDockMenu:"),
            "the reason does not name the delegate method a Dock menu is: {reason}"
        );
        assert!(
            reason.contains(TAO_APP_DELEGATE),
            "the reason does not name the class that owns that method: {reason}"
        );
        // An absence in this table has to say what happens instead, and this one has two
        // answers rather than none: the number is already on the icon, and the surface
        // that answers a permission without switching apps shipped in 18.3.
        assert!(
            reason.contains("badge"),
            "the reason does not say what the Dock icon does carry: {reason}"
        );
        assert!(
            reason.contains("menu bar extra"),
            "the reason does not say where a permission can be answered instead: {reason}"
        );
    }

    #[test]
    fn the_dock_menu_row_says_the_items_are_missing_before_it_says_the_menu_is() {
        // The order matters and is the honest half. A reason that named only the toolkit
        // gap would read as "we could not reach the API", which invites somebody to
        // reach it — and they would arrive at a menu with nothing to put in it, because
        // all three items are actions only the workspace window carries out and nothing
        // in that window listens for a request to.
        let reason = dock_menu_reason(&status_on(Platform::Macos, Some("dark")));
        for item in ["project", "tab", "profile"] {
            assert!(
                reason.contains(item),
                "the reason does not account for the {item} the row offers: {reason}"
            );
        }
        let items = reason
            .find("workspace window")
            .expect("the reason says which surface carries the three items out");
        let toolkit = reason
            .find("applicationDockMenu:")
            .expect("the reason names the delegate method");
        assert!(
            items < toolkit,
            "the reason leads with the API it could not reach rather than with the items \
             there would have been nothing to put in the menu: {reason}"
        );
    }

    #[test]
    fn the_dock_menu_absence_is_re_checked_when_the_toolkit_that_would_carry_it_moves() {
        // The half of the reason that has a shelf life. "Nothing between Tervin and
        // AppKit exposes a Dock menu" was checked by reading these three crates, and it
        // is exactly the kind of sentence that goes on being displayed years after it
        // stopped being true. So the versions are in the reason the user reads, and the
        // lock file cargo actually resolves is what holds them: bump one and this fails,
        // which is a request to look again rather than an accusation.
        let locked = locked_versions();
        for (name, checked) in DOCK_MENU_TOOLKIT {
            let now = locked.get(name).unwrap_or_else(|| {
                panic!(
                    "`{name}` is no longer in the workspace lock file; the Dock menu row \
                     names it as one of the crates that expose no Dock menu"
                )
            });
            assert_eq!(
                now, checked,
                "the Dock menu row says {name} {checked} exposes no Dock menu, and the lock \
                 file now resolves {name} {now}. Read that release before this row is \
                 trusted again: a Dock menu API arriving in the toolkit is the one thing \
                 that turns this absence into a slice somebody can finish"
            );
        }

        let reason = dock_menu_reason(&status_on(Platform::Macos, Some("dark")));
        for (name, version) in DOCK_MENU_TOOLKIT {
            assert!(
                reason.contains(&format!("{name} {version}")),
                "the reason does not say which {name} was checked: {reason}"
            );
        }
    }

    /// Every crate in the workspace lock file, by the version cargo resolves for it.
    ///
    /// The lock file rather than any manifest, because the manifests name ranges and the
    /// claim being held is about the code that actually gets compiled.
    fn locked_versions() -> std::collections::BTreeMap<String, String> {
        let lock =
            std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../Cargo.lock"))
                .expect("the workspace has a Cargo.lock beside its root manifest");

        let mut versions = std::collections::BTreeMap::new();
        let mut name: Option<String> = None;
        for line in lock.lines() {
            let line = line.trim();
            if line == "[[package]]" {
                // A package block that carried no version would otherwise pair its name
                // with the next block's.
                name = None;
            } else if let Some(rest) = line.strip_prefix("name = ") {
                name = Some(rest.trim_matches('"').to_string());
            } else if let Some(rest) = line.strip_prefix("version = ") {
                // The lock file's own format version is `version = 4` at the top, before
                // any package, so it pairs with no name and is dropped here.
                if let Some(name) = name.take() {
                    versions.insert(name, rest.trim_matches('"').to_string());
                }
            }
        }
        versions
    }

    /// The rows under "Notification Center", in the order the section draws them.
    fn notification_rows(status: &MacosStatus) -> &[MacosRow] {
        &status
            .groups
            .iter()
            .find(|g| g.title == "Notification Center")
            .expect("the section has a Notification Center group")
            .rows
    }

    #[test]
    fn a_notification_row_cannot_claim_a_banner_while_nothing_here_can_post_one() {
        // The manifest cargo actually reads, not a copy of the intent. `crate::macos::notify`
        // speaks to `UNUserNotificationCenter` through `objc2-user-notifications`, so
        // without that edge nothing in this build can post anything and every row in the
        // group is an absence.
        let manifest = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/Cargo.toml"))
            .expect("this crate has a Cargo.toml");
        // A dependency key at the start of a line, never the crate name anywhere in the
        // file: the name also appears in the paragraph explaining why it is there, and
        // matching that is how the previous version of this test went quietly vacuous.
        let can_post = manifest
            .lines()
            .any(|line| line.trim_start().starts_with("objc2-user-notifications"));
        // One-directional on purpose. Having the dependency is not evidence that a banner
        // works, so its presence proves nothing and is not asserted; its absence proves
        // the rows, and that is the direction that goes stale silently.
        if can_post {
            return;
        }

        let status = status_on(Platform::Macos, Some("dark"));
        for row in notification_rows(&status) {
            assert!(
                !row.level.is_usable(),
                "row `{}` offers a notification while nothing in this crate can post one; \
                 either the delivery was removed and this row was not re-stated, or the row \
                 claims something no code here does",
                row.id
            );
        }
    }

    #[test]
    fn no_notification_row_claims_a_delivery_that_could_not_be_observed() {
        // Asked of the delivery path itself rather than of a manifest: what did it do
        // when it was actually called, in this process, a moment ago?
        let delivered = notify::post(
            &notify::Notification {
                title: "Thread completed".to_string(),
                body: "the Thread this test invented".to_string(),
                group: "tervin.macos-capabilities-test".to_string(),
                category: None,
                id: None,
            },
            Default::default(),
        );

        let status = status_on(Platform::Macos, Some("dark"));
        for row in notification_rows(&status) {
            match delivered {
                // Nothing was posted, which is the case in every binary `cargo test`
                // builds: macOS gives a process with no application bundle no notification
                // centre at all. A row may still say the built app posts one — that is a
                // different process — but it may not claim the capability as earned, because
                // this is the only place the suite is able to look.
                notify::Delivery::NotAttempted(_) => assert_ne!(
                    row.level,
                    CapabilityLevel::Supported,
                    "row `{}` is Supported, and nothing in this process was able to post a \
                     notification to earn it. A capability is upgraded by an observation, and \
                     nothing has observed this one.",
                    row.id
                ),
                // A bundled process running the suite. Then delivery is observable here and
                // this test has nothing to say; the rows would be wrong in the other
                // direction, which is a claim about a build nobody has made yet.
                notify::Delivery::Handed => {}
            }
        }
    }

    /// One file in the repository, read from this crate's own manifest directory.
    ///
    /// Three rows below make a claim about something outside this crate, and the honest
    /// way to hold one of those is to read the thing itself — the shape
    /// `no_row_claims_a_services_entry_the_bundle_does_not_offer` already uses on
    /// `Info.plist`.
    fn repo_file(relative: &str) -> String {
        let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../..")
            .join(relative);
        std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("could not read {}: {e}", path.display()))
    }

    /// The `secure_input` row's note, or a failure saying what the row claims instead.
    fn secure_input_note(status: &MacosStatus) -> String {
        match &row(status, "secure_input").level {
            CapabilityLevel::Partial { note } => note.clone(),
            // Both directions are wrong and they are wrong differently. `Unsupported` is
            // the stale reading this test exists for. `Supported` would be the opposite
            // overclaim: the row is named for macOS's Secure Input, which Tervin does not
            // read at all.
            other => panic!(
                "the Secure Input row is {other:?}. Tervin gates on a pane's own line \
                 discipline and does not read macOS's Secure Input state, which is \
                 `Partial` with a note saying which is which."
            ),
        }
    }

    #[test]
    fn the_secure_input_row_cannot_state_an_absence_while_a_pane_can_report_one() {
        // Named rather than described, so a build that took the signal away is a
        // compile error here instead of a test still asserting about a row whose subject
        // has gone. This is the whole of what the row is a claim about.
        let signal = terminal_core::PtyEvent::SecureInput {
            pane_id: tervin_core::PaneId::from("pane_this_test_invented".to_string()),
            active: true,
        };
        assert!(
            matches!(
                signal,
                terminal_core::PtyEvent::SecureInput { active: true, .. }
            ),
            "the event a pane reports a password prompt with changed shape"
        );

        for status in both_readings() {
            let note = secure_input_note(&status);
            // The reason a reader can act on: which signal it is, and therefore what it
            // does and does not cover. A note that only said "this works" would leave
            // somebody believing a masked prompt in a full-screen program is covered.
            assert!(
                note.contains("ECHO") && note.contains("ICANON"),
                "the note does not name the signal the gate reads: {note}"
            );
            assert!(
                note.contains("IsSecureEventInputEnabled"),
                "the note does not say that macOS's own Secure Input is *not* what this \
                 reads, which is what the row's title would otherwise promise: {note}"
            );
        }
    }

    #[test]
    fn the_secure_input_row_says_the_same_thing_security_md_does() {
        // A user deciding whether to type a password into Tervin reads one of these two,
        // and they may not disagree. The row was an absence saying the protection rested
        // "entirely on the program not echoing it" while SECURITY.md documented the
        // protection as shipped — the same release telling somebody both.
        let security = repo_file("SECURITY.md");
        let documented =
            security.contains("A password typed at a prompt reaches nothing that persists");
        let note = secure_input_note(&status_on(Platform::Macos, Some("dark")));

        assert!(
            documented,
            "SECURITY.md no longer documents the secure-input gate, and Settings › macOS \
             still claims it in the `secure_input` row: {note}"
        );
        // The three things SECURITY.md says are held. Named individually because a row
        // that dropped one would be understating a security property, which is the one
        // direction of drift that costs somebody something.
        for held in ["scrollback", "broadcast", "paste"] {
            assert!(
                note.contains(held),
                "the note does not say what happens to the pane's {held}: {note}"
            );
        }
    }

    /// The `accessibility` row's note, or a failure saying the row stopped being one.
    fn accessibility_note(status: &MacosStatus) -> String {
        match &row(status, "accessibility").level {
            CapabilityLevel::Partial { note } => note.clone(),
            // `Supported` is this row's likely drift and would be the honesty rule
            // broken outright: a suite asserting roles in jsdom is not VoiceOver reading
            // the workspace, and nobody here has watched it do that.
            other => panic!(
                "the accessibility row is {other:?}. Reduce Motion is honoured and the \
                 chrome carries roles and names; VoiceOver itself has been observed by \
                 nothing, which is `Partial` with a note."
            ),
        }
    }

    #[test]
    fn the_accessibility_row_and_the_appearance_tab_describe_one_build() {
        // Two sections of one Settings panel, two screens apart. The macOS row said the
        // chrome had had no roles-and-labels pass while Appearance said it carries roles
        // and names — and a screen-reader user is exactly the reader who acts on the
        // answer, so the false half was the one that costs something.
        //
        // Two files rather than one, because Appearance's words moved: the string
        // catalogue pass took every sentence out of the panel and left `t("…")` keys
        // behind, so a scan of the component alone stopped finding a claim that is still
        // on screen and reported drift that had not happened. Where the sentence is
        // stored is not what this test is about, that Appearance and the macOS row make
        // one claim is, so both places Appearance's words can live are read.
        //
        // The panel is `ui/src/surfaces/settings/appearance.tsx` since phase 2c, where it
        // was `ui/src/components/SettingsPanel.tsx` until 2c's retirement task deleted
        // that file.
        let panel = repo_file("ui/src/surfaces/settings/appearance.tsx");
        let catalogue = repo_file("ui/src/lib/strings.ts");
        let appearance_claims_names = panel.contains("carries roles and names")
            || catalogue.contains("carries roles and names");
        let note = accessibility_note(&status_on(Platform::Macos, Some("dark")));

        assert!(
            appearance_claims_names,
            "Appearance no longer says the chrome carries roles and names, and the macOS \
             row still does: {note}"
        );
        assert!(
            note.contains("roles"),
            "the macOS row does not say what Appearance says two sections away: {note}"
        );
        // And the half neither of them may claim. The assertions in
        // `ui/src/components/accessibility.dom.test.tsx` are about the document; no
        // screen reader has read this build, and a row that said otherwise would be a
        // capability upgraded by configuration.
        assert!(
            note.contains("screen reader") && note.contains("VoiceOver"),
            "the note claims the roles pass without saying that VoiceOver itself has been \
             observed by nothing: {note}"
        );
    }

    /// The `finder_services` row's note, or a failure saying the row stopped being one.
    ///
    /// Slice 18.5b. Two tests read it and each is about a different half — where the
    /// entry is, and what it is not — so one test asserting both would report "the
    /// Services note is wrong" for two unrelated failures.
    fn services_note(status: &MacosStatus) -> String {
        match &row(status, "finder_services").level {
            CapabilityLevel::Partial { note } => note.clone(),
            // `Supported` is the failure this row is most likely to drift into. Nothing
            // in this process has seen the entry: a Service belongs to a registered
            // application bundle, and a test binary is not one.
            other => panic!(
                "the Services row is {other:?}. The entry exists and has been seen by \
                 nothing, which is `Partial` with a note."
            ),
        }
    }

    #[test]
    fn the_services_row_names_the_submenu_the_entry_is_actually_in() {
        for status in both_readings() {
            let note = services_note(&status);
            assert!(
                note.contains("Services submenu"),
                "the Services note does not say where the entry is: {note}"
            );
            assert!(
                note.contains("folder") && note.contains("project root"),
                "the Services note does not say what choosing the entry does: {note}"
            );
        }
    }

    #[test]
    fn the_services_row_does_not_claim_the_finder_context_menu_the_mockup_asked_for() {
        for status in both_readings() {
            let note = services_note(&status);
            // The whole of this slice's honesty. The mockup's line is a top-level item
            // in Finder's own context menu; what an unsigned bundle gets is one submenu
            // deeper. The note has to name the extension that would be required and the
            // signing that would be required with it, or "Services and Finder" reads as
            // the row the mockup drew.
            assert!(
                note.contains("Finder Sync"),
                "the Services note does not name what a top-level Finder item would take: \
                 {note}"
            );
            assert!(
                note.contains("signed"),
                "the Services note does not say why the Finder Sync extension is not \
                 there, so the row reads as an oversight rather than a decision: {note}"
            );
            // The scheme's row is the one it shares its refusals with, and a reader who
            // does not know that will read the two as separate grants.
            assert!(
                note.contains("tervin://"),
                "the Services note does not say the entry goes through the same checks a \
                 link does: {note}"
            );
        }
    }

    #[test]
    fn no_row_claims_a_services_entry_the_bundle_does_not_offer() {
        // The other direction of the same claim, and the one a note cannot make on its
        // own: the row says an entry exists, and what puts an entry in the Services menu
        // is the bundle declaration rather than any Rust in this crate. A note left
        // behind after the plist lost its `NSServices` would be the row claiming a menu
        // item nobody can see.
        let manifest = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let plist = std::fs::read_to_string(manifest.join("Info.plist"))
            .expect("crates/tervin-app/Info.plist could not be read");
        assert!(
            plist.contains("<key>NSServices</key>"),
            "the Services row claims an entry and Info.plist declares no NSServices, so \
             the built app offers none"
        );
        assert!(
            plist.contains(tervin_app::macos::services::MESSAGE),
            "Info.plist does not name the selector `macos::services` implements, so the \
             entry would raise rather than open anything"
        );
    }

    #[test]
    fn away_from_the_mac_the_section_is_one_stated_absence_rather_than_twenty_wrong_rows() {
        // Called with the platform rather than compiled for it, so the sentence a Linux
        // reader gets is exercised on the Mac this is developed on. Twenty rows each
        // explaining that Linux has no Dock would be twenty copies of one fact — and the
        // appearance row would be a false absence, because following the system theme
        // does work there.
        let status = status_on(Platform::Linux, Some("dark"));

        assert!(!status.on_macos);
        assert!(
            status.groups.is_empty(),
            "a non-Mac build listed macOS rows"
        );
        let sentence = status
            .not_applicable
            .expect("a section with no rows must say why it has none");
        // Read off the enum rather than written as a literal. The platform's own spelling
        // is `Platform::name`'s to decide — it says "Linux" where `std::env::consts::OS`
        // says "linux" — and a literal here would be a second opinion that goes stale the
        // moment that spelling is corrected.
        assert!(
            sentence.contains(Platform::Linux.name()),
            "the sentence does not name the platform it is talking about: {sentence}"
        );

        // And asked about a Mac the rows are there, which is the other half of the same
        // claim: the section above is empty because of the platform it was asked about,
        // not because it is empty.
        //
        // **This used to compare against `cfg!(target_os = "macos")` and was wrong the
        // moment anything ran it off a Mac.** `status_on` is a pure function of the
        // platform it is *handed* — it returns `on_macos: true` for `Platform::Macos` and
        // never consults the host — so on Linux the left side was `true`, the right side
        // `false`, and the first Linux run in this project's history failed here. The
        // header of this file states the rule the line broke: every assertion here names
        // the platform rather than reading the host's. The version that legitimately reads
        // the host is `macos.rs`'s own unit test, because `macos_status` goes through
        // `Platform::host()`; this one does not, and must not.
        assert!(
            status_on(Platform::Macos, Some("dark")).on_macos,
            "asked about a Mac, the section must report itself applicable"
        );
    }

    #[test]
    fn the_one_row_that_is_a_gate_is_named_off_the_mac_rather_than_dropped_with_the_rest() {
        // The exception to the test above, and the reason it is an exception. Nineteen of
        // those rows are conveniences — a Dock badge, a Services entry, a notification —
        // and collapsing them into one sentence loses a reader nothing. Touch ID before a
        // High or Critical approval is a *gate*: the switch is stored per machine, the
        // section that would draw it is not drawn here, and a person who turned it on
        // once and moved to another machine would otherwise find a control that has
        // silently stopped existing with nothing said. Worse, the answer is not "it does
        // nothing": with it on and nothing able to ask, every high-risk approval is
        // refused rather than gated.
        //
        // So the sentence names it, says what is missing, and says what holds a high-risk
        // action instead. Checked on both platforms that are not this one, because the
        // reason differs — Linux has no equivalent Tervin uses, and Windows has Windows
        // Hello and no code calling it — and the sentence has to be true of both.
        for platform in [Platform::Linux, Platform::Windows] {
            let sentence = status_on(platform, Some("dark"))
                .not_applicable
                .expect("a section with no rows must say why it has none");
            assert!(
                sentence.contains("Touch ID"),
                "the biometric gate is dropped without a word on {}: {sentence}",
                platform.name()
            );
            assert!(
                sentence.contains("refuse every high-risk approval"),
                "the sentence does not say what turning it on here would do: {sentence}"
            );
            assert!(
                sentence.contains("sheet"),
                "the sentence names no surface that still holds a high-risk action: \
                 {sentence}"
            );
        }
    }
}
