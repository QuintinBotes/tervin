//! What Tervin's macOS integration actually is, one row at a time.
//!
//! Slice 18.1a. The mockup's Settings has a macOS tab with four groups and nineteen
//! switches, and this build has `tauri-plugin-opener`, `tauri-plugin-dialog` and one
//! window. Drawing those switches would be the fake feature parity `docs/DESIGN.md`
//! rejects by name, and leaving the tab out would make the largest designed-and-unbuilt
//! surface in the project a silent absence rather than a stated one.
//!
//! So the section exists and every row carries a [`CapabilityLevel`] instead of a
//! toggle. The type is what makes that more than a convention: `Unsupported` cannot be
//! constructed without a reason and `Partial` cannot be constructed without a note, so a
//! row added here has to say what it does not do and where the thing is instead.
//!
//! **The table is the claim, and it is deliberately declarative.** One row is observed
//! rather than declared — following the system light/dark setting, which is `Supported`
//! only when this window answered the question — and the rest are facts about what is in
//! the build. That is the honest split: Tervin cannot probe for a Dock badge it never
//! sets. What keeps the declarations from drifting is `tests/macos_capabilities.rs`,
//! which reads this crate's own manifest and holds each notification row to what the
//! build can actually reach: a row may only claim a banner while something here posts
//! one, and may only claim it as `Partial` while the delivery cannot be observed from a
//! test.
//!
//! Slice 18.1b added the second half of this file, [`notify`], which is the first thing
//! here that does something rather than describes something. Two rows moved with it.
//! [`dock`] and [`menu_bar`] followed, from 18.2a and 18.3, and each moved one more.
//!
//! Twenty-five rows against the mockup's nineteen, and the seven differences are
//! deliberate. "Shortcuts.app and URL scheme" is split, because the two have nothing in
//! common but a line in a mockup: one is blocked by code signing for ever and the other
//! is a bundle declaration with a security constraint attached to it, and a single
//! reason covering both would be true of neither. "Screen Time and Sleep" is renamed to
//! what the row actually describes — Screen Time is parental controls and has no
//! bearing on whether a build finishes. And "AppleScript" answers no mockup switch at
//! all: the scripting dictionary is slice 32.2's, drawn nowhere in the mockup, and a
//! surface other processes can drive that went unstated here would be a capability this
//! table hid.
//!
//! "Close, hide and quit" answers no mockup switch either, and it is here because the
//! behaviour changed underneath the table. The red button used to end the process; it
//! now puts the window away, which is what a Mac application does and what keeps the
//! shells in a window's panes alive. A convention that quietly reversed would be the
//! opposite failure to the one this table exists for — not a capability overclaimed,
//! but a capability nobody was told about, on the one control every user presses.
//!
//! "A program asks to notify you" answers no mockup switch either. It is spec 036's
//! fourth notification switch, and it has a row because it is a switch: a preference
//! with no row would have nowhere to be turned on and nowhere to state its limits.
//! "A command asks for a password" (#976) is there for the same reason, and "Quick terminal"
//! (spec 035) because a window over other applications says here what nobody has seen it do.
//!
//! Later slices upgrade a row by building the thing and re-earning the level. None of
//! them should add a control here without doing that first.

use serde::Serialize;
use tervin_core::CapabilityLevel;

/// The platform this build was compiled for.
///
/// Re-exported from `tervin_core` rather than declared here. There used to be a second
/// `Platform` in this file with two arms — macOS, and a string for everywhere else — and
/// two enums for one question is how a build ends up believing it is on Linux for the
/// purpose of one decision and merely "not macOS" for another. The shared one has the
/// named arms a socket needs in order to choose between a Unix socket and a named pipe.
pub use tervin_core::Platform;

/// What this build was compiled for, for callers that need to ask.
///
/// A thin forward to [`Platform::host`], kept because `window.rs` and this module's own
/// rows read it and a second spelling of the question is the thing removing the local
/// enum was for.
pub fn host() -> Platform {
    Platform::host()
}

/// One row of the macOS section.
#[derive(Debug, Clone, Serialize)]
pub struct MacosRow {
    /// Stable across releases: it is the row's key and its test id in the UI, and a
    /// renamed label must not silently become a different row.
    pub id: &'static str,
    pub label: String,
    /// What the row is about, in one sentence. Never a claim on its own — the level
    /// beside it says whether Tervin does this, and the UI draws the two together.
    pub detail: String,
    pub level: CapabilityLevel,
}

impl MacosRow {
    /// A row Tervin does not do, and the reason.
    ///
    /// The reason is `impl Into<String>` where the other two fields are not, because one
    /// of them is assembled rather than written: the Dock menu names the toolkit
    /// versions its absence was checked against, and a version written into a string
    /// literal is a version nobody re-checks.
    fn absent(
        id: &'static str,
        label: &'static str,
        detail: &'static str,
        reason: impl Into<String>,
    ) -> Self {
        Self {
            id,
            label: label.into(),
            detail: detail.into(),
            level: CapabilityLevel::unsupported(reason),
        }
    }

    /// A row Tervin does part of, and the part it does not.
    fn caveated(
        id: &'static str,
        label: &'static str,
        detail: &'static str,
        note: &'static str,
    ) -> Self {
        Self {
            id,
            label: label.into(),
            detail: detail.into(),
            level: CapabilityLevel::partial(note),
        }
    }

    /// A row Tervin does. `detail` takes the observation that earned it, where there is
    /// one to name.
    fn built(id: &'static str, label: &'static str, detail: String) -> Self {
        Self {
            id,
            label: label.into(),
            detail,
            level: CapabilityLevel::Supported,
        }
    }
}

/// One heading and the rows under it.
#[derive(Debug, Clone, Serialize)]
pub struct MacosGroup {
    pub title: &'static str,
    pub rows: Vec<MacosRow>,
}

/// The macOS section, as this build reads it.
#[derive(Debug, Clone, Serialize)]
pub struct MacosStatus {
    pub on_macos: bool,
    /// `std::env::consts::OS`, so the sentence a non-Mac reader gets names their own
    /// machine rather than saying "not macOS".
    pub platform: &'static str,
    /// Why there are no groups, when there are none.
    ///
    /// Set only off the platform. Twenty rows each explaining that Linux has no Dock
    /// would be twenty copies of one fact, and the row about following the system
    /// appearance would be a false absence — that one does work elsewhere. One sentence
    /// is the true shape of "this section is about a different operating system".
    pub not_applicable: Option<String>,
    pub groups: Vec<MacosGroup>,
}

/// The section for this build.
///
/// `observed_appearance` is `"light"`, `"dark"`, or `None` when the window did not
/// answer or answered with something this build does not recognise — the same reading
/// `commands::system_appearance` takes, where not knowing is reported as not knowing
/// rather than rounded to a guess.
pub fn macos_status(observed_appearance: Option<&str>) -> MacosStatus {
    status_on(Platform::host(), observed_appearance)
}

/// The section as it reads on a named platform.
///
/// Split out from [`macos_status`] so the not-a-Mac answer is exercised by the suite on
/// the Mac this is developed on. A `#[cfg]` arm that cannot be called from the platform
/// it was written on is an arm that only ever gets read.
pub fn status_on(platform: Platform, observed_appearance: Option<&str>) -> MacosStatus {
    if !matches!(platform, Platform::Macos) {
        let os = platform.name();
        return MacosStatus {
            on_macos: false,
            platform: os,
            not_applicable: Some(format!(
                "This build is running on {os}. Everything in this section is macOS \
                 integration (Notification Center, the Dock, the menu bar, the Keychain), \
                 and none of it exists here to report on. One row is a gate rather than a \
                 convenience: Touch ID before a High or Critical approval cannot be \
                 offered here. Nothing in this build asks for a biometric confirmation on \
                 {os}, so turning it on would refuse every high-risk approval rather than \
                 confirm one. Those approvals are held by the sheet, which anyone at an \
                 unlocked keyboard can answer."
            )),
            groups: Vec::new(),
        };
    }

    MacosStatus {
        on_macos: true,
        platform: "macos",
        not_applicable: None,
        groups: vec![
            MacosGroup {
                title: "Notification Center",
                rows: notification_rows(),
            },
            MacosGroup {
                title: "Dock and menu bar",
                rows: dock_rows(),
            },
            MacosGroup {
                title: "Security and system",
                rows: security_rows(),
            },
            MacosGroup {
                title: "System conventions",
                rows: convention_rows(observed_appearance),
            },
        ],
    }
}

/// The six Notification Center rows.
///
/// Each carries its own reason or note rather than sharing one, and after slice 18.1b
/// they no longer share a level either. Four are `Partial`: Tervin posts them, and the
/// caveat is the same for all four — [`notify::post`] refuses to call into Notification
/// Center from a process with no application bundle, so delivery is observable from the
/// built `Tervin.app` and from nothing a test or `tauri dev` can run. That is the
/// honesty rule as written: `Supported` is earned by an observation, and nobody has
/// made the one that would earn it — which is why each note ends by saying so rather
/// than by leaving the level unexplained.
///
/// The other two are stated absences, each for its own reason rather than the module's,
/// and both would still be absent if every banner in the group worked: they are gated
/// on code signing rather than on code.
fn notification_rows() -> Vec<MacosRow> {
    vec![
        MacosRow::caveated(
            "notify_approval",
            "Agent needs approval",
            "A banner carrying Deny and Open thread; approving is done in Tervin.",
            "Posted when an agent's action is held for your decision, with Deny and Open \
             thread on the banner; Deny runs the same Rules path and writes the same audit \
             row as the approval sheet. There is no Approve on it, because a banner shows \
             one line, can hide its body, and a tool request's action is a summary: the \
             approval is given in the window. An action Tervin could only observe reads \
             \"Action observed\", and \
             says on the banner that answering does not undo it. Two limits: only an agent's \
             request is posted, so a command you typed or a trigger fired waits in the sheet \
             as before; and delivery can be observed from the built Tervin.app alone, because \
             macOS gives a process with no application bundle no notification centre at all, \
             which is `pnpm app` and every test binary. What a test can hold is the decision \
             itself, and it does: the audit row a button writes is compared against the \
             sheet's, field by field. Nobody has observed one from the built app.",
        ),
        MacosRow::caveated(
            "notify_thread_end",
            "Thread finished or failed",
            "One notification per Thread, with the outcome in the body.",
            "Posted when a Thread reaches Completed, Failed, Interrupted or Disconnected, \
             grouped by Thread so one agent leaves one entry rather than a pile. Delivery is \
             observed from the built Tervin.app only: macOS gives a process with no \
             application bundle no notification centre at all, which is `tauri dev` and every \
             test binary, and Tervin posts nothing there rather than appearing to. The banner \
             carries no buttons: a Thread waiting on you still needs Tervin brought \
             forward. Nobody has observed one from the built app.",
        ),
        MacosRow::caveated(
            "notify_long_command",
            "Long command completed",
            "For a command that ran longer than the length you choose below, while Tervin was \
             in the background.",
            "Posted for a command that ran that long or longer and finished while Tervin's \
             window was not focused; a command that ended in front of you is left alone, \
             because the shell has already printed the result on the screen you are looking \
             at. Delivery is observed from the built Tervin.app only: macOS gives a process \
             with no application bundle no notification centre at all, which is `tauri dev` \
             and every test binary. Whether a banner then appears is decided by your Focus \
             and per-app notification settings, which Tervin does not read. \
             Nobody has observed one from the built app.",
        ),
        MacosRow::caveated(
            "notify_password",
            "A command asks for a password",
            "For a command waiting on a password while Tervin was in the background.",
            "Posted when a program in a pane has been reading a line without showing it for a \
             second and no Tervin window is in front. It names the program, the tab and the \
             pane, and never what was typed or what the program asked; it goes when the \
             question is answered. With Tervin in front, the tab says so instead, and so does \
             the notice rail. A question inside a shell on another machine cannot be seen from \
             here. Delivery is observed from the built Tervin.app only. Nobody has observed \
             one from the built app.",
        ),
        MacosRow::caveated(
            "notify_program",
            "A program asks to notify you",
            "Off until you turn it on. A program in a pane that sends OSC 9, 99 or 777 \
             always reaches the notice rail; this also raises a macOS banner.",
            "Posted only while Tervin's window is not focused, and at most once per pane \
             every 10 seconds; the rest stay on the notice rail. The title is always \"A \
             program in Tervin asked to notify you\" and the program's words are in the \
             body, with control and text-direction characters removed and each field cut \
             to 80 characters. It carries no buttons, so it cannot ask you to approve \
             anything, and clicking it goes to the pane. Its first line is Tervin's: the \
             tab and pane it came from and, for a pane opened from an SSH profile, that \
             profile's name. Delivery is observed from the built Tervin.app only. Nobody has \
             observed one from the built app.",
        ),
        MacosRow::absent(
            "notify_time_sensitive",
            "Time Sensitive for permissions",
            "Permission requests break through Focus; everything else stays quiet.",
            "A Time Sensitive notification needs the \
             `com.apple.developer.usernotifications.time-sensitive` entitlement, which Apple \
             issues only against a paid Developer provisioning profile, and Tervin is \
             unsigned by decision; SECURITY.md says why. Nothing Tervin sends can break \
             through Focus, so a permission waiting on you waits silently until you look.",
        ),
        MacosRow::absent(
            "notify_focus_filter",
            "Focus filter",
            "Do Not Disturb holds Tervin's non-urgent alerts and lets the urgent ones past.",
            "A Focus filter is a `SetFocusFilterIntent` in an App Intents extension, and an \
             extension has to be code-signed alongside the app hosting it; Tervin is \
             unsigned by decision, and SECURITY.md says why. Allow or silence Tervin as a \
             whole in System Settings under Focus.",
        ),
    ]
}

/// tao's application delegate class: the object macOS asks for a Dock menu.
///
/// Written down because it is the thing a Dock menu would have to be attached to and it
/// is not Tervin's. `NSApplication` has one delegate, tao creates it in
/// `EventLoop::new` before any Tauri code runs, and this is the class it registers —
/// private to that crate, renamed or replaced at its own convenience. See
/// [`dock_rows`].
pub const TAO_APP_DELEGATE: &str = "TaoAppDelegateParent";

/// The toolkit the Dock menu question was put to, and the versions that answered it.
///
/// Not decoration and not a changelog. The `dock_menu` row states an absence whose
/// second half — that nothing between Tervin and AppKit exposes a Dock menu — is a fact
/// about *these* releases and about nothing else, and it is the kind of fact that stops
/// being true without anybody noticing. So the versions travel in the reason the user
/// reads, and `tests/macos_capabilities.rs` holds them against the workspace lock file:
/// bump any of the three and the suite fails, asking for the check to be made again
/// rather than letting a stale sentence go on being shown.
pub const DOCK_MENU_TOOLKIT: [(&str, &str); 3] =
    [("tauri", "2.12.7"), ("muda", "0.20.0"), ("tao", "0.37.3")];

/// `crate` at `version`, for each of [`DOCK_MENU_TOOLKIT`], in a sentence.
fn toolkit_versions() -> String {
    DOCK_MENU_TOOLKIT
        .iter()
        .map(|(name, version)| format!("{name} {version}"))
        .collect::<Vec<_>>()
        .join(", ")
}

/// The four Dock and menu bar rows.
///
/// Slice 18.2a moved the first one and rewrote the second. They are worth reading
/// together, because they are the same question answered two ways: the badge ships
/// because the Deck already holds the number it would draw, and the bar does not ship
/// because nothing in Tervin holds the number *it* would draw.
///
/// Slice 18.3 moved the third. Slice 18.2b went after the fourth and did not move it,
/// and the finding is worth keeping here rather than only in the row, because the next
/// person to pick it up should not have to rediscover it.
///
/// **There would be nothing to put in it, and that is the first obstacle.** All three of
/// the mockup's items — a recent project, a new tab, a new agent profile — are carried
/// out by the workspace window: opening a project reindexes the files and rebuilds the
/// git surface, the Blocks list and the `.tervin/` reading together, which is why
/// `App.tsx`'s `chooseProject` is five calls rather than one, and a tab and the profile
/// editor exist nowhere else. The host has no way to ask the window for any of them;
/// nothing in it listens for one. Three items that quietly did nothing would be the fake
/// feature parity `docs/DESIGN.md` rejects by name, sitting on the surface a user reaches
/// for precisely when the window is not in front of them.
///
/// **Reaching the menu at all is the second.** macOS asks the application delegate for
/// one, through `applicationDockMenu:`; the delegate is [`TAO_APP_DELEGATE`], created by
/// tao before any Tauri code runs, and none of [`DOCK_MENU_TOOLKIT`] exposes a Dock menu
/// of any kind — `tauri::menu` builds the application menu and the tray's, and muda's
/// `ContextMenu` is a popup. The only route is `class_addMethod` on another crate's
/// private class while the application is running, which is a hook that goes wrong
/// quietly on the next tao release rather than failing to compile — and which AppKit may
/// not honour in any case, since `setDelegate:` runs before it and can already have
/// decided which optional methods that delegate answers to.
///
/// So the row states the absence and says where the two things a Dock menu would have
/// been good for already are: the count is on the icon, and answering a permission
/// without switching apps is the menu bar extra.
fn dock_rows() -> Vec<MacosRow> {
    vec![
        MacosRow::caveated(
            "dock_badge",
            "Dock badge",
            "The number of agents waiting on you, on the Dock icon.",
            "Set from the Deck's own \"Waiting on you\" count, so the icon and the chip \
             in the bar cannot report different numbers, and cleared rather than left \
             reading zero once the last one is answered. Two limits. It counts \
             Threads, so a permission held for a command you typed yourself is not in it; \
             that one waits in the approval sheet, in this window. And the badge itself is \
             observed from the built Tervin.app only: a Dock tile belongs to a running \
             application, which no binary `cargo test` builds is, so what the suite can \
             hold is the number handed over and not the icon it lands on.",
        ),
        MacosRow::absent(
            "dock_progress",
            "Dock progress",
            "A progress bar on the Dock icon during builds, tests and long agent runs.",
            "Nothing in this build draws one, and what is missing is the denominator rather \
             than the call. `tervin_core::task::TaskProgress` carries a count and its unit \
             and no total, because no producer has one: a directory walk does not know how \
             many files it will find, no agent runtime reports a completion fraction, and \
             `block://progress` reports bytes written so far against no expected size. A \
             bar filled from any of those would be a promise about when the work ends that \
             Tervin cannot make. The count and its unit are in the status rail instead.",
        ),
        MacosRow::caveated(
            "menu_bar_extra",
            "Menu bar extra",
            "A compact Deck in the menu bar: deny a request or stop a Thread without switching apps.",
            "A status item lists what is waiting for a decision and which Threads are \
             running. Deny on it runs the same Rules path and writes the same audit row as \
             the approval sheet; it has no Approve, because an item shows one line of the \
             action, so approving is done in the window it opens. Two limits, both \
             deliberate. It lists Threads \
             Tervin started: an agent you ran yourself in a pane is in the Deck and not \
             here, because Tervin holds no session for it and \"Stop\" would not stop it. \
             It also lists each pane's latest notification from a program, which only goes \
             to that pane and stays until pressed, marked read, or its pane closes, because \
             Tervin is not told which pane you looked at; bells are not listed. Its other \
             items open the window and run the window's own actions. \
             And the strip itself has been seen by no test, so what the suite holds is \
             the menu Tervin decided on and the decision an item takes, while the item \
             appearing in the bar is a check somebody has to make by hand.",
        ),
        MacosRow::absent(
            "dock_menu",
            "Dock menu",
            "Recent projects, a new tab and a new agent profile, from the Dock icon.",
            format!(
                "Right-clicking the Dock icon offers the entries macOS puts there and nothing \
                 of Tervin's. Opening a project, opening a tab and adding an agent profile \
                 are all carried out by the workspace window, and the host has no way to \
                 ask the window for any of them, so the three items would do nothing on the \
                 one surface you reach for when the window is not in front of you. The menu \
                 is out of reach as well: a Dock menu is `applicationDockMenu:` on the \
                 application delegate, that delegate is tao's `{delegate}` rather than \
                 Tervin's, and {versions} expose no Dock menu of any kind. What the Dock \
                 icon does carry is the badge: the number of agents waiting on you. \
                 Answering one without bringing Tervin forward is the menu bar extra, in \
                 the status bar.",
                delegate = TAO_APP_DELEGATE,
                versions = toolkit_versions(),
            ),
        ),
    ]
}

fn security_rows() -> Vec<MacosRow> {
    vec![
        MacosRow::caveated(
            "keychain",
            "Keychain",
            "Secrets in the system Keychain, with only a reference on disk.",
            "Only the secrets of a variable set are kept there, and Tervin has not checked \
             that this Mac's Keychain takes one: saving one is what shows it. After a \
             rebuild macOS may ask before it gives one back. Each agent still \
             authenticates through its own CLI or environment. SSH passphrases stay refused \
             on purpose: `ssh-agent` with `--apple-use-keychain` already owns them.",
        ),
        touch_id_row(),
        MacosRow::caveated(
            "secure_input",
            "Secure Input awareness",
            "Hold what Tervin persists while a pane is reading a line it does not echo.",
            "The signal is not macOS's own Secure Input, which Tervin does not read: \
             `IsSecureEventInputEnabled()` is process-global and could not say which pane, \
             and a gate needs to know which. What is read is the pane's own line \
             discipline: `ECHO` cleared while `ICANON` is still set, the shape `getpass(3)` \
             uses. While a pane holds one, its screen is refused by the scrollback write and \
             left out of a saved workspace, broadcast stops fanning keystrokes into it, and \
             a paste into it is not kept in the paste history. The pane says so on screen for \
             as long as it holds it, because a capture that stopped without saying so would \
             be a capability claim in reverse. Two limits rather than none: a program that \
             masks its own input clears `ICANON` too and reads here as an ordinary \
             full-screen program, so the claim is that *this read was not echoed* and nothing \
             about passwords in general; and a pane whose supervisor connection drops stops \
             being observed at all, which that pane says rather than keeping the mark. \
             SECURITY.md carries the whole of it.",
        ),
        MacosRow::caveated(
            "hold_sleep",
            "Hold sleep during long runs",
            "Keep the machine awake until a long agent run or build finishes.",
            "Keep Mac Awake in the menu bar extra holds a `PreventUserIdleSystemSleep` \
             assertion while it is ticked, and is remembered across launches. It is switched \
             by hand, not tied to a run ending. It stops idle sleep only: the display can \
             still sleep, and closing the lid still sleeps the Mac. A test has seen the \
             assertion appear in `pmset -g assertions` and go when released; nobody has \
             ticked the item in the built app and watched the Mac stay awake.",
        ),
    ]
}

/// The one security row with an observation behind it.
///
/// Slice 18.4b, and it reads the machine rather than the build: [`touch_id::availability`]
/// asks `canEvaluatePolicy`, which is macOS's own answer to "could you prompt right now"
/// and puts nothing on screen. So the row says what this Mac reports, the way the
/// appearance row says what this window reports.
///
/// `Partial` and not `Supported` where the sensor is ready, and the note says which half
/// is which. The gate around the prompt is asserted — that a High or Critical approval is
/// held, that a verdict short of confirmation resolves nothing and writes no audit row,
/// that the request is still pending afterwards — and the prompt itself is not: a
/// fingerprint needs a finger, so no `cargo test` binary has ever seen one of these
/// appear, and nobody has by hand.
fn touch_id_row() -> MacosRow {
    const LABEL: &str = "Touch ID for high-risk approvals";
    const DETAIL: &str = "A fingerprint before a High or Critical action proceeds.";

    match touch_id::availability() {
        touch_id::Availability::Ready => MacosRow {
            id: "touch_id",
            label: LABEL.into(),
            detail: DETAIL.into(),
            level: CapabilityLevel::partial(
                "Off until you turn it on below. Turned on, every surface that \
                 can answer a permission asks first: the approval sheet, the notification \
                 banner and the menu bar extra all run one decision path, and a decision \
                 that is not confirmed resolves nothing: the action does not run, no audit \
                 row is written, and the request stays waiting. What no test can see is the \
                 prompt itself, because a fingerprint needs a finger; this Mac reports it \
                 could ask, and that report is the whole of the observation.",
            ),
        },
        touch_id::Availability::Unavailable(why) => MacosRow {
            id: "touch_id",
            label: LABEL.into(),
            detail: DETAIL.into(),
            level: CapabilityLevel::unsupported(format!(
                "This Mac reports that it cannot ask for a fingerprint: {why} The gate \
                 itself is built and would refuse every High and Critical approval rather \
                 than gate one, so it is not offered here. Enrol Touch ID in System \
                 Settings → Touch ID & Password and this row changes. Until then a \
                 high-risk action is held by the approval sheet alone, which anyone at an \
                 unlocked keyboard can answer."
            )),
        },
    }
}

fn convention_rows(observed_appearance: Option<&str>) -> Vec<MacosRow> {
    vec![
        system_appearance_row(observed_appearance),
        MacosRow::caveated(
            "window_close",
            "Close, hide and quit",
            "What the red button does, and how Tervin comes back afterwards.",
            "Closing the window puts Tervin away rather than ending it, which is the \
             convention every document-less Mac application follows and the reason \
             \u{2318}W and \u{2318}Q are different keys. It matters more here than in most: a \
             Tervin window is holding shells, and closing one used to kill every process \
             in every pane the supervisor daemon was not carrying. \u{2318}Q still quits, \
             asking first when a command or an agent is running, and still stops the ssh forwards this window opened on its way out. Three \
             routes bring it back: the Dock icon, \"Open Tervin\" in the menu bar extra, \
             and the global hotkey if you have set one. Each has a way of not being \
             there: the hotkey is unset on a fresh profile, and the status item is a \
             logged failure rather than a guarantee. What no test has seen is the button \
             itself. A close request reaches an application from the window server, and \
             no binary `cargo test` builds has a connection to one, so what the suite \
             holds is the rule, \
             `closing_the_only_window_on_macos_puts_tervin_away_rather_than_ending_it`, \
             while the red button doing it is a check somebody makes by hand.",
        ),
        MacosRow::caveated(
            "window_behaviour",
            "Native tabs, Split View, Stage Manager",
            "Tervin's window under standard macOS window management.",
            "macOS native window tabs are not set up: the tabs and splits inside Tervin are \
             Tervin's own, and the Window menu will not merge two Tervin windows into one \
             tab bar. Tervin is one ordinary resizable window, which is all Stage Manager and \
             Split View need, but Tervin does not check that either of them worked.",
        ),
        MacosRow::caveated(
            "quick_terminal",
            "Quick terminal",
            "One shell that opens over whatever is in front, on a key of its own.",
            "Its key is off until you set it in Settings, Keyboard. Seen on a Mac: it opens on \
             that key from another application and over one that fills the screen, and goes away on \
             the same key or when you click elsewhere, with its shell still running. Not seen: a second \
             screen, and whether macOS gives Tervin the key while another application is taking a \
             password.",
        ),
        MacosRow::caveated(
            "finder_services",
            "Services and Finder",
            "\"Open in Tervin\" in the Finder context menu and the Services menu.",
            "\"Open in Tervin\" is in the Services submenu, which is one level deeper than \
             the line above it says: right-click a folder in Finder and the entry is under \
             Services, not at the top of that menu. A top-level Finder item is a Finder \
             Sync app extension, and an extension has to be code-signed with the application \
             hosting it; Tervin is unsigned by decision, and SECURITY.md says why. The \
             entry opens one folder as the project root, is offered for folders only because \
             Tervin has nowhere to put a file, and goes through the same checks a \
             `tervin://project/…` link does: a directory outside the open project and your \
             home directory is refused, and the refusal is a line in `TERVIN_LOG` rather \
             than anything on screen. Nothing has seen the entry itself, so the menu \
             appearing is a check somebody makes by hand.",
        ),
        MacosRow::caveated(
            "url_scheme",
            "URL scheme (tervin://)",
            "A link that opens a project, a Thread, a tab, a saved layout or a page of Settings.",
            "The built app claims `tervin://` and answers five verbs, all of them nouns: \
             `project` and `tab` name a directory, `thread` names a conversation already on \
             record, `layout` a layout you saved and `settings` a page of Settings. \
             Everything else is refused by name: another verb, a query or a \
             fragment, a `..`, a control character, a directory outside the open project \
             and your home directory. A link navigates and runs nothing. What is not \
             claimed is the click: a development build registers nothing with \
             LaunchServices, so this works from the built Tervin.app only and no test in \
             the suite has ever opened a link, and nobody has opened one by hand. \
             They do different amounts: `project` \
             changes the directory Tervin is pointed at, `tab` starts your own shell there, \
             `layout` shows its folders and commands and asks before it opens, and `thread` \
             opens a conversation without resuming it. A Thread whose session has ended stays \
             ended.",
        ),
        MacosRow::caveated(
            "applescript",
            "AppleScript",
            "Drive Tervin from osascript: a tab, a workflow's consent surface, three read-only \
             facts.",
            "The built app ships a scripting dictionary with exactly three commands' worth of \
             surface. `new tab` opens a tab through the same door as `tervin ctl open-tab`: \
             the same containment rule, so a directory outside the open project and your home \
             directory is refused, and the same two audit rows, with the actor written as an \
             external tool rather than as you. `run workflow` names a workflow committed in \
             `.tervin/` and asks the window to open that workflow's consent surface, where \
             every line is shown before anything runs; the verb itself runs nothing, and a \
             name that matches no workflow, or two, is an AppleScript error rather than a \
             guess. `pane count`, `project root` and `version` read state and can change \
             none. One half is not claimed, and it is the outer one: nothing in `cargo test` \
             launches the bundled app, so nobody has seen the dictionary answer \
             `osascript` at all. What happens \
             once the event is in is not in that gap: `ui/src/app.scripting.dom.test.tsx` \
             drives the window's listener with the payload the host emits and asserts the \
             named workflow's consent surface opens on it. The reply still claims only \
             that the window was asked.",
        ),
        MacosRow::absent(
            "shortcuts",
            "Shortcuts.app",
            "Run a saved workflow from Shortcuts or an Automation.",
            "Shortcuts reads App Intents from an extension inside the app bundle, and an \
             extension has to be code-signed with the app hosting it; Tervin is unsigned by \
             decision, and SECURITY.md says why. Workflows run from the command palette.",
        ),
        MacosRow::absent(
            "spotlight_quicklook",
            "Spotlight and Quick Look",
            "Exported Blocks and diffs indexed by Spotlight and previewable with Quick Look.",
            "Tervin ships no Spotlight importer and no Quick Look generator; both are app \
             extensions, and an extension has to be code-signed with the app hosting it. What \
             Tervin exports is plain text on disk, which Spotlight indexes and Quick Look \
             previews as text without either of them.",
        ),
        MacosRow::caveated(
            "accessibility",
            "VoiceOver and Reduce Motion",
            "Screen reader semantics throughout, and motion that follows the system setting.",
            "Reduce Motion is honoured: `prefers-reduced-motion: reduce` collapses every \
             transition and animation in the workspace, pane dimming and the bell included. \
             The chrome has had its roles-and-labels pass: the command bar, the Deck, a \
             Thread's timeline, the status rail and the approval sheet carry landmarks, \
             headings and accessible names, the waiting count is a live region, and the \
             approval sheet is labelled by its own heading and traps Tab inside itself. What \
             is not claimed is VoiceOver: those are assertions about the document, no screen \
             reader has been run against this build, and the terminal grid is drawn rather \
             than marked up, readable only through xterm's accessibility buffer, which is a \
             switch in Appearance and off by default.",
        ),
    ]
}

/// Following the system light/dark setting: the one row with an observation behind it.
///
/// `Supported` is earned by this window having answered, not by the feature having been
/// written. A host that cannot report its appearance cannot be followed, and saying so
/// here is the same answer Appearance gives in place of its switch — one fact, told the
/// same way in both places.
fn system_appearance_row(observed: Option<&str>) -> MacosRow {
    match observed {
        Some(theme) => MacosRow::built(
            "system_appearance",
            "Follow system appearance",
            format!(
                "Light and dark follow macOS; this window reports {theme} right now. The \
                 switch and the pair of themes it chooses between are in Appearance; this \
                 row reports, it does not set."
            ),
        ),
        None => MacosRow::absent(
            "system_appearance",
            "Follow system appearance",
            "Light and dark follow macOS.",
            "This window did not report a light or dark setting when asked, so there is \
             nothing for Tervin to follow. The theme stays the one chosen in Appearance.",
        ),
    }
}

/// What the Dock icon is allowed to say.
///
/// Slice 18.2a, and the whole of it is one function, because the badge is the only Dock
/// claim Tervin has the number for. The count itself is not computed here and is not
/// computed in Rust at all: the window already derives it for the chip in the bar, from
/// the same grouping the Deck's "Waiting on you" heading uses, and a second count on
/// this side would be a second answer to a question with one. So this takes the number
/// the window is drawing and decides only what the platform is handed.
///
/// The bar is the interesting half and it is deliberately absent — see the
/// `dock_progress` row. `tauri::Window::set_progress_bar` wants a fraction, and nothing
/// in Tervin has a denominator to make one out of: `tervin_core::task::TaskProgress`
/// carries no total by explicit decision, no runtime reports a completion fraction, and
/// `block://progress` counts bytes against no expected size.
pub mod dock {
    /// What to hand `Window::set_badge_count` for a count of waiting agents.
    ///
    /// `None` at zero rather than `Some(0)`, and that is a decision rather than a
    /// tidy-up. Tauri documents `0` and `None` as equivalent, but on macOS the runtime
    /// maps `Some(0)` onto `dockTile.setBadgeLabel:@"0"` — a badge reading zero, which
    /// is a mark on the icon saying nothing is waiting. The badge exists to be absent
    /// when there is nothing to say, so Tervin decides this rather than inheriting it
    /// from a doc comment about a different platform.
    pub fn badge_for(waiting: usize) -> Option<i64> {
        if waiting == 0 {
            return None;
        }
        // The platform's own type is `i64` and `usize` is the window's. A count this
        // large cannot come from the Deck, so the clamp is not a bound anyone will
        // reach — it is here because `as i64` on the impossible number would wrap to a
        // negative badge, and a badge reading `-1` is worse than one reading a
        // ridiculous truth.
        Some(i64::try_from(waiting).unwrap_or(i64::MAX))
    }
}

/// The compact Deck in the menu bar.
///
/// Slice 18.3, and its whole design is a refusal: **this is not a second workspace.** A
/// menu bar extra that grew a Blocks list and a composer would be a worse copy of the
/// window six inches below it, and every surface added here is one more place a decision
/// can be taken without the risk detail on screen. So the menu says what is waiting,
/// offers Deny for each of them, and offers "Open Tervin" for everything else.
///
/// Same constraint as the notification banner, in the same words spec 18 uses: the
/// decision path is the real one, not a shortcut around Rules. Nothing in this module
/// evaluates a command, records an audit row, or knows what a grant is. It turns a menu
/// item id into an [`ApprovalOutcome`] and hands it to
/// [`crate::commands::resolve_request`] — the body of the call the approval sheet makes —
/// or into a Thread id for [`crate::commands::thread_stop`], which is the function the
/// Deck's own Stop button calls.
///
/// Two consequences of that worth stating where they are decided:
///
/// - **No affirmative at all** (#260). A label has one line and `request.action` is itself a
///   summary for a tool request (`Write notes.txt` releases content nobody was shown), so an
///   approval is given in the window, where the request is in front of the person; this
///   offers Deny, which releases nothing, and a way there.
/// - **Only Threads Tervin holds a session for are listed.** A coding agent started in a
///   pane by hand is in the Deck and is not here, because `thread_stop` cannot end a
///   process Tervin never launched — an item reading "Stop" that did not stop anything
///   would be the fake feature parity `docs/DESIGN.md` rejects by name.
pub mod menu_bar {
    use std::sync::Arc;
    use std::sync::LazyLock;

    use rules_engine::{ApprovalOutcome, ApprovalRequest};
    use tervin_core::{RequestId, ThreadId, ThreadState};

    use crate::commands::{approval_label, first_line, pending_request, resolve_request};
    use crate::state::AppState;

    /// Refuse a request.
    ///
    /// A prefix rather than a whole id, because the request the item is about is the
    /// rest of the string: one item per request, and the answer names the question it
    /// was drawn for. The same reason the notification banner sets its identifier to the
    /// request id.
    pub const DENY: &str = "tervin.menu.deny/";
    /// Bring the workspace forward from one request's submenu, where it is answered.
    pub const REVIEW: &str = "tervin.menu.review/";
    /// End a Thread Tervin started.
    pub const STOP: &str = "tervin.menu.stop/";
    /// The submenu one request's answers live under. Not clickable, and carried in the
    /// model anyway so the section can be asserted rather than inferred from its
    /// children.
    pub const REQUEST: &str = "tervin.menu.request/";
    /// The submenu one Thread's answers live under.
    pub const THREAD: &str = "tervin.menu.thread/";
    /// Bring the workspace forward. The answer to everything this surface refuses to be.
    pub const OPEN: &str = "tervin.menu.open";
    /// Go to the pane a program's notification came from. The pane id follows.
    pub const NOTIFICATION: &str = "tervin.menu.notification/";
    /// Empty the list of program notifications, and clear the window's bell marks.
    pub const MARK_READ: &str = "tervin.menu.mark-read";
    /// Take or release the idle-sleep assertion. A checkmark.
    pub const KEEP_AWAKE: &str = "tervin.menu.keep-awake";
    /// Start the full-screen saver without changing the Keep Mac Awake setting.
    pub const SLEEPY_MODE: &str = "tervin.menu.sleepy-mode";
    /// Run one of [`WINDOW_ACTIONS`] in the window. The keymap action id follows.
    pub const WINDOW: &str = "tervin.menu.window/";

    /// Spec 050: the window's own keymap actions this menu offers, with their labels.
    ///
    /// The id travels to the window on [`MENU_ACTION_EVENT`] and reaches `runAction`, the
    /// function a keystroke reaches, so this list bounds what the event can do: an id not
    /// in it is not one of this menu's items. None of them answers anything.
    pub const WINDOW_ACTIONS: &[(&str, &str)] = &[
        // ⌥⌘U's own action, so the menu and the chord read one derivation, `paneWantsYou`,
        // which lives in the window. Offered whatever the host knows: when nothing waits
        // the window says so, rather than this being a silent disabled item.
        ("pane.focus.waiting", "Go to the Pane Waiting on You"),
        ("search.everywhere", "Search Everywhere…"),
        ("surface.agents", "Show Agents"),
        // Spec 048 renamed the Debug surface Diagnostics, and its keymap id with it.
        ("surface.diagnostics", "Diagnostics…"),
        ("settings.open", "Settings…"),
    ];

    /// `{ action }`: run this keymap action in the window. One of [`WINDOW_ACTIONS`].
    pub const MENU_ACTION_EVENT: &str = "menu://action";
    /// The program notifications were marked read: the window clears every bell mark.
    pub const ATTENTION_CLEARED_EVENT: &str = "pane://attention-cleared";
    /// `{ threadId }`: a Stop pressed here has settled. The window re-reads `thread_info`,
    /// as its own End Thread does, so it stops offering an end for a session that is gone.
    pub const THREAD_STOPPED_EVENT: &str = "menu://thread-stopped";

    /// What sits under the Keep Mac Awake checkmark. An idle-sleep assertion holds
    /// neither the display nor a closed lid, and the checkmark alone would claim both.
    const KEEP_AWAKE_LIMITS: &str =
        "Stops idle sleep only. The display can still sleep, and closing the lid still \
         sleeps the Mac.";

    /// How many requests, and how many Threads, the menu draws before it stops.
    ///
    /// Eight of each is about twenty items once the headings and the rules between them
    /// are counted, which at macOS's ~22pt menu row is some 440pt — comfortably inside
    /// the shortest screen anyone runs this on, so the menu never scrolls. The bound is
    /// as much about the surface as about the pixels: past eight things waiting, triage
    /// is a workspace job and not a menu one, and the line that replaces the ninth says
    /// so rather than hiding it.
    pub const MOST_SHOWN: usize = 8;

    /// One line of the menu.
    ///
    /// `Statement` is a line that says something and cannot be clicked — macOS draws it
    /// disabled, which is the ordinary idiom for a menu section heading. It carries no
    /// id because it is not a control: `docs/DESIGN.md` rejects a silent disabled
    /// control, and the answer to that is not to give this one an id but to make sure
    /// every one of them is a sentence rather than a greyed-out button.
    ///
    /// `Toggle` is a checkmark item and `on` is what is true now, not what was chosen.
    /// `Quit` is macOS's own Quit item, the path ⌘Q takes, so it carries no id here.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Entry {
        Separator,
        Statement(String),
        Item(Item),
        Toggle { id: String, label: String, on: bool },
        Quit,
    }

    /// A named line: clickable when `children` is empty, a submenu when it is not.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct Item {
        pub id: String,
        pub label: String,
        pub children: Vec<Entry>,
    }

    /// The menu as Tervin decided it, before AppKit has seen any of it.
    ///
    /// A model rather than a `tauri::menu::Menu` because a `Menu` can only be built on
    /// the main thread of a running application, so a suite that asserted about one
    /// would be asserting about nothing. This is the half that carries every decision —
    /// which requests are listed, which word each item uses, what is offered for a
    /// Thread Tervin cannot stop — and `crate::menu_bar_menu` is the half that turns it
    /// into AppKit objects and decides nothing.
    #[derive(Debug, Clone, Default, PartialEq, Eq)]
    pub struct DeckMenu {
        pub entries: Vec<Entry>,
    }

    impl DeckMenu {
        /// Every item id, in the order the menu draws them, submenus included.
        pub fn ids(&self) -> Vec<&str> {
            fn walk<'a>(entries: &'a [Entry], out: &mut Vec<&'a str>) {
                for entry in entries {
                    match entry {
                        Entry::Item(item) => {
                            out.push(&item.id);
                            walk(&item.children, out);
                        }
                        Entry::Toggle { id, .. } => out.push(id),
                        _ => {}
                    }
                }
            }
            let mut out = Vec::new();
            walk(&self.entries, &mut out);
            out
        }

        /// The label on one item, wherever it sits.
        pub fn label(&self, id: &str) -> Option<&str> {
            fn walk<'a>(entries: &'a [Entry], id: &str) -> Option<&'a str> {
                for entry in entries {
                    match entry {
                        Entry::Item(item) => {
                            if item.id == id {
                                return Some(&item.label);
                            }
                            if let Some(found) = walk(&item.children, id) {
                                return Some(found);
                            }
                        }
                        Entry::Toggle { id: own, label, .. } if own == id => return Some(label),
                        _ => {}
                    }
                }
                None
            }
            walk(&self.entries, id)
        }

        /// Whether the checkmark item `id` is ticked, or `None` when there is no such item.
        pub fn toggled(&self, id: &str) -> Option<bool> {
            self.entries.iter().find_map(|entry| match entry {
                Entry::Toggle { id: own, on, .. } if own == id => Some(*on),
                _ => None,
            })
        }

        /// Every line that only says something, in order. What the menu states rather
        /// than offers.
        pub fn statements(&self) -> Vec<&str> {
            fn walk<'a>(entries: &'a [Entry], out: &mut Vec<&'a str>) {
                for entry in entries {
                    match entry {
                        Entry::Statement(text) => out.push(text),
                        Entry::Item(item) => walk(&item.children, out),
                        Entry::Separator | Entry::Toggle { .. } | Entry::Quit => {}
                    }
                }
            }
            let mut out = Vec::new();
            walk(&self.entries, &mut out);
            out
        }
    }

    /// A Thread as the menu needs it: enough to name it, and nothing else.
    ///
    /// Deliberately not `tervin_core::thread::Thread`. Everything the menu can offer for
    /// a Thread is "stop it", and everything it can say is what the Deck's own row says —
    /// so the three fields here are the whole of the surface, and a change to the Thread
    /// record does not become a change to this one.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct MenuThread {
        pub id: String,
        pub title: String,
        /// The runtime's customer-facing name. Empty when Tervin has no record of the
        /// Thread yet, which is the gap between launching one and its first event.
        pub agent: String,
        pub state: ThreadState,
    }

    /// Spec 050: the latest notification a program in one pane sent, as the menu lists it.
    ///
    /// One per pane, held in `AppState::program_notices`, so the list is bounded by the
    /// panes open. `title` and `body` are the program's words after
    /// [`super::notify::program::clean`]; `folder` is the last component of the pane's
    /// working directory, which is what the host observed, and not a project.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct ProgramNotice {
        pub title: String,
        pub body: String,
        pub folder: Option<String>,
        pub at: jiff::ZonedDateTime,
    }

    /// Remember a program's notification for the menu, replacing that pane's last one.
    ///
    /// Called before `pane://notification` is emitted, because that event is one the
    /// menu rebuilds on and the rebuild must find this already here.
    pub fn note_program_notification(
        state: &AppState,
        pane: &tervin_core::PaneId,
        title: &str,
        body: &str,
    ) {
        use super::notify::program::clean;
        let folder = state.panes.read().get(pane).and_then(|p| {
            std::path::Path::new(p.builder.cwd())
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
        });
        state.program_notices.lock().insert(
            pane.clone(),
            ProgramNotice {
                title: clean(title),
                body: clean(body),
                folder,
                at: jiff::ZonedDateTime::now(),
            },
        );
    }

    /// The menu, from what is waiting, what is running, what programs said, and whether
    /// the Mac is being held awake.
    ///
    /// Pure, and takes every list rather than reading them, so the shape of the surface
    /// can be asserted against real requests from a real engine without a running
    /// application anywhere. [`deck_menu_for`] is the one-line reader that supplies them.
    /// `notices` arrive newest first.
    pub fn deck_menu(
        pending: &[ApprovalRequest],
        threads: &[MenuThread],
        notices: &[(String, ProgramNotice)],
        keep_awake: bool,
    ) -> DeckMenu {
        let mut entries = Vec::new();

        if pending.is_empty() && threads.is_empty() {
            // An empty menu would look broken, and "no items" is a fact worth one line:
            // it is the answer to the question the user opened the menu to ask.
            entries.push(Entry::Statement("Nothing is waiting on you.".to_string()));
        }

        if !pending.is_empty() {
            // The Deck's own heading for the same group, so the two surfaces name one
            // thing one way.
            entries.push(Entry::Statement("Waiting on you".to_string()));
            for request in pending.iter().take(MOST_SHOWN) {
                entries.push(Entry::Item(request_item(request)));
            }
            if let Some(more) = overflow(pending.len()) {
                entries.push(Entry::Statement(format!(
                    "{more} more waiting. Open Tervin to answer them."
                )));
            }
        }

        if !threads.is_empty() {
            if !pending.is_empty() {
                entries.push(Entry::Separator);
            }
            entries.push(Entry::Statement("Threads".to_string()));
            for thread in threads.iter().take(MOST_SHOWN) {
                entries.push(Entry::Item(thread_item(thread)));
            }
            if let Some(more) = overflow(threads.len()) {
                entries.push(Entry::Statement(format!("{more} more running in Tervin.")));
            }
        }

        entries.push(Entry::Separator);
        if notices.is_empty() {
            entries.push(Entry::Statement("No program has notified you.".to_string()));
        } else {
            // A program's words are only ever shown under this heading, so nothing one
            // prints can read as Tervin's own line in this menu.
            entries.push(Entry::Statement("From programs in your panes".to_string()));
            for (pane, notice) in notices.iter().take(MOST_SHOWN) {
                entries.push(Entry::Item(Item {
                    id: format!("{NOTIFICATION}{pane}"),
                    label: notice_label(notice),
                    children: Vec::new(),
                }));
            }
            if let Some(more) = overflow(notices.len()) {
                entries.push(Entry::Statement(format!(
                    "{more} more panes notified you. Open Tervin to see them."
                )));
            }
        }
        let (focus_waiting, label) = WINDOW_ACTIONS[0];
        entries.push(window_item(focus_waiting, label));
        if !notices.is_empty() {
            entries.push(Entry::Item(Item {
                id: MARK_READ.to_string(),
                label: "Mark Program Notifications Read".to_string(),
                children: Vec::new(),
            }));
        }

        entries.push(Entry::Separator);
        for (action, label) in &WINDOW_ACTIONS[1..4] {
            entries.push(window_item(action, label));
        }

        entries.push(Entry::Separator);
        entries.push(Entry::Item(Item {
            id: SLEEPY_MODE.to_string(),
            label: "Sleepy Mode".to_string(),
            children: Vec::new(),
        }));
        entries.push(Entry::Toggle {
            id: KEEP_AWAKE.to_string(),
            label: "Keep Mac Awake".to_string(),
            on: keep_awake,
        });
        entries.push(Entry::Statement(KEEP_AWAKE_LIMITS.to_string()));

        entries.push(Entry::Separator);
        entries.push(Entry::Item(Item {
            id: OPEN.to_string(),
            label: "Open Tervin".to_string(),
            children: Vec::new(),
        }));
        let (settings, label) = WINDOW_ACTIONS[4];
        entries.push(window_item(settings, label));
        entries.push(Entry::Quit);

        DeckMenu { entries }
    }

    fn window_item(action: &str, label: &str) -> Entry {
        Entry::Item(Item {
            id: format!("{WINDOW}{action}"),
            label: label.to_string(),
            children: Vec::new(),
        })
    }

    /// "title: body · folder · 14:02", leaving out whatever the program or the host did
    /// not supply. The program's half is cut by `first_line` for the reason the request
    /// rows are.
    fn notice_label(notice: &ProgramNotice) -> String {
        let said = [notice.title.as_str(), notice.body.as_str()]
            .into_iter()
            .filter(|part| !part.is_empty())
            .collect::<Vec<_>>()
            .join(": ");
        let said = if said.is_empty() {
            "A notification with no text".to_string()
        } else {
            first_line(&said)
        };
        let mut parts = vec![said];
        parts.extend(notice.folder.clone());
        parts.push(notice.at.strftime("%H:%M").to_string());
        parts.join(" · ")
    }

    /// How many were left out, or `None` when none were.
    fn overflow(total: usize) -> Option<usize> {
        total.checked_sub(MOST_SHOWN).filter(|left| *left > 0)
    }

    /// One waiting request: the action, what Tervin makes of it, Deny, and the way to the
    /// window where it is approved.
    fn request_item(request: &ApprovalRequest) -> Item {
        let mut children = vec![
            Entry::Item(Item {
                id: format!("{DENY}{}", request.id.as_str()),
                label: "Deny".to_string(),
                children: Vec::new(),
            }),
            Entry::Item(Item {
                id: format!("{REVIEW}{}", request.id.as_str()),
                label: "Open Tervin".to_string(),
                children: Vec::new(),
            }),
            Entry::Separator,
            Entry::Statement(format!(
                "{} · {} risk",
                request.actor,
                request.risk.level.label()
            )),
        ];
        if !request.interceptable {
            // The banner's sentence, word for word. The sheet has a disclosure block to
            // explain this in, a banner has a line, and a menu has this line — and the
            // one place it may not appear is the surface where the user cannot see the
            // rest of the request.
            children.push(Entry::Statement(
                "Tervin could not have stopped this. Your answer is recorded and does not \
                 undo it."
                    .to_string(),
            ));
        } else if request.unconfirmed {
            children.push(Entry::Statement(crate::commands::PASSED_ON.to_string()));
        }

        Item {
            // The same bound the three notification bodies use, for the same reason and
            // from the same function: a heredoc pasted into a command would otherwise
            // stretch the menu across the screen. Eighty characters of the menu font is
            // some 420pt, which fits under any menu bar this runs on.
            label: approval_label(&request.action),
            id: format!("{REQUEST}{}", request.id.as_str()),
            children,
        }
    }

    /// One running Thread: what it is doing, and the one answer this surface has for it.
    fn thread_item(thread: &MenuThread) -> Item {
        Item {
            id: format!("{THREAD}{}", thread.id),
            label: first_line(&thread.title),
            children: vec![
                Entry::Item(Item {
                    id: format!("{STOP}{}", thread.id),
                    label: "Stop".to_string(),
                    children: Vec::new(),
                }),
                Entry::Separator,
                Entry::Statement(if thread.agent.is_empty() {
                    thread.state.label().to_string()
                } else {
                    format!("{} · {}", thread.agent, thread.state.label())
                }),
            ],
        }
    }

    /// The menu for the workspace as it stands.
    pub fn deck_menu_for(state: &Arc<AppState>) -> DeckMenu {
        deck_menu(
            &state.rules.pending_requests(),
            &held_threads(state),
            &open_notices(state),
            state.keep_awake.lock().is_some(),
        )
    }

    /// The program notices whose pane is still open, newest first.
    ///
    /// A closed pane's notice is dropped here rather than in `pty_close`: the pane
    /// registry is what says a pane is open, so this cannot disagree with it.
    fn open_notices(state: &AppState) -> Vec<(String, ProgramNotice)> {
        let panes = state.panes.read();
        let mut notices = state.program_notices.lock();
        notices.retain(|pane, _| panes.contains_key(pane));
        let mut open: Vec<(String, ProgramNotice)> = notices
            .iter()
            .map(|(pane, notice)| (pane.as_str().to_string(), notice.clone()))
            .collect();
        // Newest first; the pane id breaks a tie so two openings draw one order.
        open.sort_by(|a, b| b.1.at.cmp(&a.1.at).then_with(|| a.0.cmp(&b.0)));
        open
    }

    /// The Threads Tervin is holding a session for, in the order the menu draws them.
    ///
    /// `state.threads` and not the Threads table, and that is the honest half of this
    /// surface rather than a shortcut. The table holds every Thread Tervin has ever
    /// seen, including the ones it merely *observed* running in a pane — and
    /// `thread_stop` cannot end one of those, because there is no session handle to shut
    /// down. Listing them here with a Stop item would be offering an answer that does
    /// nothing; listing them without one would be a menu of rows that cannot be
    /// interacted with. They are in the Deck, which is where a Thread nobody can stop
    /// from here is a row rather than an offer.
    fn held_threads(state: &Arc<AppState>) -> Vec<MenuThread> {
        let held: Vec<ThreadId> = state.threads.read().keys().cloned().collect();

        let mut threads: Vec<MenuThread> = held
            .into_iter()
            .map(|id| {
                let known = state.store.get_thread(&id).ok().flatten();
                match known {
                    // A finished Thread is listed too while its session is held (#358):
                    // Stop is what ends that session and retires its worktree, and its
                    // state line says it has finished.
                    Some(thread) => MenuThread {
                        id: id.as_str().to_string(),
                        // A Thread launched a moment ago may have no title yet. The id
                        // is what the Deck lists it under until one arrives.
                        title: if thread.task_title.trim().is_empty() {
                            id.as_str().to_string()
                        } else {
                            thread.task_title.clone()
                        },
                        agent: thread.agent.display_name.clone(),
                        state: thread.state,
                    },
                    // Launched, and not yet written down. `Unknown` is a first-class
                    // state in this vocabulary and is the true one here: Tervin holds
                    // the session and has heard nothing from it.
                    None => MenuThread {
                        id: id.as_str().to_string(),
                        title: id.as_str().to_string(),
                        agent: String::new(),
                        state: ThreadState::Unknown,
                    },
                }
            })
            .collect();

        // A `HashMap` has no order, so without this the items move between two openings
        // of the same menu — and a menu whose Stop item is somewhere new each time is a
        // menu that will eventually stop the wrong Thread. Sorted by what the reader
        // sees, with the id breaking ties so two Threads on one task stay put.
        threads.sort_by(|a, b| a.title.cmp(&b.title).then_with(|| a.id.cmp(&b.id)));
        threads
    }

    /// What a menu item means, before anything has been looked up.
    #[derive(Debug)]
    pub enum MenuAction {
        /// Answer a request, through the path the sheet uses.
        Decide {
            request: String,
            outcome: ApprovalOutcome,
        },
        /// End a Thread, through the call the Deck's Stop button makes.
        Stop(String),
        /// Bring the workspace forward.
        Open,
        /// Go to the pane a program's notification came from.
        Notification(String),
        /// Empty the program notifications.
        MarkRead,
        /// Take or release the idle-sleep assertion.
        KeepAwake,
        /// Start the full-screen saver.
        SleepyMode,
        /// Run one of [`WINDOW_ACTIONS`] in the window.
        Window(&'static str),
        /// Not one of this menu's items.
        Elsewhere,
    }

    /// The item, as an intention.
    ///
    /// Pure, and separate from [`answer`] for the reason
    /// `notify::approval::action_for` is separate from `answer_from_banner`: this is the
    /// half that can be asserted without a workspace, and the half where a wrong string
    /// would otherwise be invisible — a menu item whose id nothing recognises is a menu
    /// item that silently does nothing.
    pub fn action_for(item: &str) -> MenuAction {
        if let Some(request) = item.strip_prefix(DENY) {
            return MenuAction::Decide {
                request: request.to_string(),
                outcome: ApprovalOutcome::Deny {
                    // The banner's constant, which is the sheet's own sentence. Three
                    // surfaces refusing one command must leave one reason in the audit
                    // log, or the log records where the user was standing rather than
                    // what they decided.
                    reason: Some(super::notify::approval::DENIED_BY_THE_USER.to_string()),
                },
            };
        }
        if let Some(thread) = item.strip_prefix(STOP) {
            return MenuAction::Stop(thread.to_string());
        }
        if item == OPEN || item.starts_with(REVIEW) {
            return MenuAction::Open;
        }
        if let Some(pane) = item.strip_prefix(NOTIFICATION) {
            return MenuAction::Notification(pane.to_string());
        }
        if item == MARK_READ {
            return MenuAction::MarkRead;
        }
        if item == SLEEPY_MODE {
            return MenuAction::SleepyMode;
        }
        if item == KEEP_AWAKE {
            return MenuAction::KeepAwake;
        }
        // Matched against the list rather than passed through: the id reaches the
        // window's `runAction`, and only these are this menu's to send.
        if let Some((action, _)) = item
            .strip_prefix(WINDOW)
            .and_then(|asked| WINDOW_ACTIONS.iter().find(|(action, _)| *action == asked))
        {
            return MenuAction::Window(action);
        }
        // Including the two submenu ids, which macOS never sends because a submenu is
        // not a control — and which would still mean nothing if it did.
        MenuAction::Elsewhere
    }

    /// What happened when a menu item was pressed.
    #[derive(Debug)]
    pub enum MenuAnswer {
        /// The request was answered. `answer` is what [`resolve_request`] returned,
        /// which is the same JSON the sheet gets back, and `request` is the id it was
        /// about — the window needs both to stop asking a question that has been
        /// answered.
        Decided {
            request: String,
            answer: serde_json::Value,
        },
        /// End this Thread. Returned rather than done, because `thread_stop` is an
        /// `async` command and this function has none of the things it would take to run
        /// one.
        Stop(String),
        /// Show the workspace.
        Open,
        /// Bring the window forward and put the keyboard in this pane, through
        /// `pane://focus-request`, the event a banner click already sends.
        FocusPane(String),
        /// The program notifications were emptied; the window clears its bell marks.
        MarkedRead,
        /// The assertion was taken or released, or why it could not be.
        KeepAwake(Result<(), String>),
        /// Open the saver on the main thread.
        SleepyMode,
        /// Bring the window forward and run this keymap action there.
        Window(&'static str),
        /// The decision was put to [`resolve_request`] and not put through, and why.
        ///
        /// Slice 18.4b's gate is the only thing that produces this: the sensor did not
        /// confirm, or could not be asked. Nothing ran, no audit row was written, and the
        /// request is still in the pending set — so the window is told the sentence
        /// rather than told a verdict. `crate::commands::BannerAnswer::Ignored` is the
        /// same answer to the same fact, and both carry the same sentences, from
        /// `crate::commands::not_decided`.
        Ignored { request: String, why: &'static str },
        /// One of Tervin's items that could not be acted on, and why.
        ///
        /// `request` is the permission it was about, when it was about one. A stale
        /// Thread item leaves it `None`: the sentence has nowhere useful to go, and the
        /// Thread disappearing from the menu on the next opening is the honest report
        /// that it had already stopped.
        Stale {
            request: Option<String>,
            why: &'static str,
        },
        /// Not this menu's item at all. One menu event handler serves every menu in the
        /// application, so this is the ordinary case and says nothing.
        Elsewhere,
    }

    /// Answer a permission, or end a Thread, from the menu bar.
    ///
    /// The same shape as [`crate::commands::answer_from_banner`] and for the same
    /// reason: this decides nothing. It reads which item was pressed, refuses the two
    /// cases where the menu has gone stale under the user's hand, and hands the rest to
    /// [`resolve_request`] — the body `rules_resolve` runs for the approval sheet.
    ///
    /// The staleness checks are the interesting part, because this surface is the one
    /// most likely to be out of date: a menu is built when it is opened and answered
    /// some seconds later, and in between an agent can be answered in the window or stop
    /// on its own. Both refusals report rather than proceed. Putting a late answer
    /// through would reach `ResolveResult::Unknown` and be harmless, but the user would
    /// have no way to tell a decision that was taken from one that was not.
    ///
    /// Slice 18.4b's gate is inherited rather than repeated: `resolve_request` asks for a
    /// fingerprint where the setting requires one, so a menu item cannot be a way around
    /// it. A decision the sensor did not confirm comes back as [`MenuAnswer::Ignored`]
    /// rather than as a `Decided` carrying the word, which is the banner's own split and
    /// exists for the same reason: the sheet may not be on screen at all, and a press
    /// that says nothing is a menu item that looks broken.
    ///
    /// **This blocks, and its caller must not be the main thread.** With Touch ID
    /// required, `resolve_request` waits on the sensor for up to
    /// [`touch_id::ANSWER_TIMEOUT`]; the SQLite audit write is short but is still a
    /// write. AppKit delivers a menu press on the thread that draws every window in the
    /// process, so `crate::handle_menu_bar_item` hops off it before calling this — and
    /// the prompt needs that thread's run loop to appear on, so a call from it would not
    /// merely freeze the window, it would freeze it waiting for a prompt that never came.
    pub fn answer(state: &Arc<AppState>, item: &str) -> MenuAnswer {
        match action_for(item) {
            MenuAction::Elsewhere => MenuAnswer::Elsewhere,
            MenuAction::Open => MenuAnswer::Open,
            MenuAction::Notification(pane) => {
                state
                    .program_notices
                    .lock()
                    .remove(&tervin_core::PaneId::from_external(pane.clone()));
                MenuAnswer::FocusPane(pane)
            }
            MenuAction::MarkRead => {
                state.program_notices.lock().clear();
                MenuAnswer::MarkedRead
            }
            MenuAction::SleepyMode => MenuAnswer::SleepyMode,
            MenuAction::KeepAwake => {
                let held = state.keep_awake.lock().is_some();
                MenuAnswer::KeepAwake(super::keep_awake::set(state, !held))
            }
            MenuAction::Window(action) => MenuAnswer::Window(action),
            MenuAction::Stop(thread) => {
                if !state
                    .threads
                    .read()
                    .contains_key(&ThreadId::from_external(thread.clone()))
                {
                    return MenuAnswer::Stale {
                        request: None,
                        why: "That Thread had already stopped, so there was nothing left to end.",
                    };
                }
                MenuAnswer::Stop(thread)
            }
            MenuAction::Decide { request, outcome } => {
                if pending_request(state, &RequestId::from_external(request.clone())).is_none() {
                    return MenuAnswer::Stale {
                        request: Some(request),
                        why: "That request was already answered in Tervin, so the menu had \
                              nothing left to decide.",
                    };
                }
                let answer = resolve_request(state, &request, outcome, "user");
                match crate::commands::not_decided(&answer) {
                    Some(why) => MenuAnswer::Ignored { request, why },
                    None => MenuAnswer::Decided { request, answer },
                }
            }
        }
    }

    /// The status item's icon, as raw RGBA.
    ///
    /// [`MARK_WIDTH`] by [`MARK_HEIGHT`], four bytes a pixel, and every colour channel
    /// zero: this is a **template image**, so macOS reads the alpha and paints the shape
    /// in whatever colour the menu bar is using. That is the whole reason it is drawn
    /// rather than shipped as a picture — a coloured icon looks wrong in a light menu
    /// bar, wrong again in a dark one, and wrong a third time under an accent tint. No
    /// count is drawn into it either: the number waiting is the Dock badge's job, and a
    /// number rendered into a template image would be painted in the menu bar's own
    /// colour with no way to make it legible against a busy desktop.
    pub fn mark_rgba() -> &'static [u8] {
        &MARK
    }

    /// Four times the 18-point height macOS draws a status item at.
    ///
    /// The bitmap is scaled to 18 points tall whatever its pixel size, so the question
    /// is only which direction it is scaled in: an 18-pixel bitmap is stretched on a
    /// Retina display and blurs, and a 72-pixel one is reduced, which AppKit does with
    /// filtering. The width follows the mark's own proportions.
    pub const MARK_HEIGHT: u32 = 72;
    /// 77, which is the mark's own proportions at that height and not a choice: the T is
    /// 240 units by 222 in the logo's box, and with the clear space [`VIEW_TOP`] leaves
    /// around it that is 260 by 242. It has been 48 for the seam mark, which was tall and
    /// narrow, and 69 for the chevron and for the tilted T after it; a bitmap sized for
    /// either would squeeze this one.
    pub const MARK_WIDTH: u32 = 77;

    /// One bar of the mark in the logo's 512-unit box: x, y, width, height, corner radius.
    type Bar = (f32, f32, f32, f32, f32);

    /// The Tervin mark: the logo's two bars, upright, and nothing else of it.
    ///
    /// **These are the two `<rect>`s of `docs/superpowers/specs/assets/tervin-mark.svg`,
    /// number for number**, in that file's own box. The logo's tile, gradient and glow are
    /// left out because a template image is alpha only: macOS paints the shape in whatever
    /// colour the menu bar is using, which is what keeps it legible in a light bar, a dark
    /// one and under a desktop tint, and a tile would be painted as a solid square.
    ///
    /// **This is the fourth mark this constant has held and the third time it was found
    /// behind the brand.** The first comment here said the mark was "copied rather than
    /// derived, which is what let them drift". Then the accent went violet, `Mark.tsx`
    /// became a tilted two-bar T, and this rasteriser went on drawing a prompt chevron for
    /// two phases. The rewrite that fixed that derived two sixty-point polygons from the
    /// asset by hand, said so, and was left behind again on 2026-11-15 when the logo became
    /// an upright T on a tile: the app icon was regenerated and the menu bar still drew
    /// the tilted one, which its owner saw before any test did.
    ///
    /// Nothing compares these numbers with the SVG, and that is still true. What changed
    /// is that there is no longer a derivation to get wrong: an upright rounded rectangle
    /// needs no polygon, so the ten numbers below can be read against the file's by eye.
    /// `the_menu_bar_mark_is_an_upright_t_of_two_bars_that_do_not_touch` holds the shape.
    const CROSSBAR: Bar = (136.0, 150.0, 240.0, 44.0, 22.0);
    const STEM: Bar = (220.0, 222.0, 72.0, 150.0, 16.0);

    /// The horizontal centre of the mark, which is the centre of the logo's box.
    ///
    /// Stated rather than assumed, because it was not always the middle: the chevron's
    /// caret hung off its right and the window had to follow it.
    const MARK_CENTRE_X: f32 = 256.0;

    /// The vertical slice of the box the bitmap shows: the mark, which runs from 150 to
    /// 372, plus ten units of clear space above and below it. Any less and the mark
    /// touches the menu bar's edges; any more and it shrinks inside a status item that is
    /// already small.
    const VIEW_TOP: f32 = 140.0;
    const VIEW_HEIGHT: f32 = 242.0;

    /// Samples per pixel edge, so sixteen per pixel.
    ///
    /// The bars' corners are arcs, and an arc drawn without anti-aliasing at this size is
    /// a staircase the eye reads as a different shape. Sixteen levels of
    /// coverage is enough that the step is invisible at 18 points; sixty-four would cost
    /// four times as much for a difference nothing can see.
    const SAMPLES: u32 = 4;

    /// Rendered once, on first use. A menu bar icon is set at startup and never again,
    /// so this runs one time in the life of the process.
    static MARK: LazyLock<Vec<u8>> = LazyLock::new(render_mark);

    fn render_mark() -> Vec<u8> {
        // The horizontal window follows from the vertical one, so the mark keeps its own
        // proportions rather than being stretched to fill the bitmap.
        let view_width = VIEW_HEIGHT * MARK_WIDTH as f32 / MARK_HEIGHT as f32;
        let view_left = MARK_CENTRE_X - view_width / 2.0;

        let mut rgba = Vec::with_capacity((MARK_WIDTH * MARK_HEIGHT * 4) as usize);
        for py in 0..MARK_HEIGHT {
            for px in 0..MARK_WIDTH {
                let mut covered = 0u32;
                for sy in 0..SAMPLES {
                    for sx in 0..SAMPLES {
                        let x =
                            view_left + view_width * (px as f32 + subpixel(sx)) / MARK_WIDTH as f32;
                        let y = VIEW_TOP
                            + VIEW_HEIGHT * (py as f32 + subpixel(sy)) / MARK_HEIGHT as f32;
                        if inside(CROSSBAR, x, y) || inside(STEM, x, y) {
                            covered += 1;
                        }
                    }
                }
                let alpha = (255 * covered / (SAMPLES * SAMPLES)) as u8;
                // Black, and the alpha is the picture. macOS ignores the colour of a
                // template image entirely; writing anything else here would only mislead
                // whoever reads this next.
                rgba.extend_from_slice(&[0, 0, 0, alpha]);
            }
        }
        rgba
    }

    /// The centre of one sub-sample, as a fraction of a pixel.
    fn subpixel(step: u32) -> f32 {
        (step as f32 + 0.5) / SAMPLES as f32
    }

    /// Whether a point is inside a rounded rectangle.
    ///
    /// Written out rather than pulled in, because the alternative is a 2-D graphics
    /// crate in a terminal's dependency graph to fill two rectangles once at startup.
    fn inside((left, top, width, height, radius): Bar, x: f32, y: f32) -> bool {
        // How far the point is outside the rectangle the corner centres make. Zero on
        // both axes is the body; anything else is in a corner or past an edge, and is
        // inside exactly when it is within one radius of that inner rectangle.
        let dx = ((x - (left + width / 2.0)).abs() - (width / 2.0 - radius)).max(0.0);
        let dy = ((y - (top + height / 2.0)).abs() - (height / 2.0 - radius)).max(0.0);
        dx.hypot(dy) <= radius
    }
}

/// Spec 050: Keep Mac Awake, an IOKit power assertion that stops idle system sleep.
///
/// `PreventUserIdleSystemSleep`, the type cmux's item holds (observed in `pmset -g
/// assertions` on 2026-11-15), and deliberately not display sleep: an agent needs the
/// machine running, not the screen lit. macOS drops a process's assertions when it
/// exits, so a crash cannot leave the Mac held awake; `RunEvent::Exit` releases it
/// anyway. The choice is stored under [`SETTING`] and taken again at launch, and
/// whether it is *held* is `AppState::keep_awake`, which is what the checkmark reads.
pub mod keep_awake {
    use crate::state::AppState;

    /// The name `pmset -g assertions` lists it under.
    pub const NAME: &str = "Tervin Keep Mac Awake";
    const DISPLAY_NAME: &str = "Tervin Sleepy Mode";
    const IDLE_SYSTEM: &str = "PreventUserIdleSystemSleep";
    const IDLE_DISPLAY: &str = "PreventUserIdleDisplaySleep";
    /// The settings-table row: `"on"` takes it at launch, anything else does not.
    pub const SETTING: &str = "power.keep_awake";

    /// A held assertion. Dropping it releases it.
    #[derive(Debug)]
    pub struct Assertion(u32);

    impl Assertion {
        /// Ask the power manager to stop idle system sleep until this is dropped.
        pub fn take() -> Result<Self, String> {
            platform::create(IDLE_SYSTEM, NAME, "keep the Mac awake").map(Self)
        }

        /// A lit display also prevents idle system sleep, as documented by IOPMLib.
        /// This assertion has no relationship to the persisted Keep Mac Awake choice.
        pub fn take_display() -> Result<Self, String> {
            platform::create(
                IDLE_DISPLAY,
                DISPLAY_NAME,
                "keep the display awake for Sleepy Mode",
            )
            .map(Self)
        }
    }

    impl Drop for Assertion {
        fn drop(&mut self) {
            platform::release(self.0);
        }
    }

    /// Take or release it, and remember the choice.
    pub fn set(state: &AppState, on: bool) -> Result<(), String> {
        let mut held = state.keep_awake.lock();
        if on && held.is_none() {
            *held = Some(Assertion::take()?);
        } else if !on {
            held.take();
        }
        state
            .store
            .kv_set(SETTING, if on { "on" } else { "off" })
            .map_err(|e| format!("Keep Mac Awake could not be remembered: {e}"))
    }

    /// At launch: take it again if it was on. A refusal reaches the notice rail, so a
    /// Mac that is not being held awake is not believed to be.
    pub fn restore(state: &AppState) {
        let on = matches!(state.store.kv_get(SETTING), Ok(Some(v)) if v == "on");
        let mut held = state.keep_awake.lock();
        if !on {
            held.take();
        } else if held.is_none() {
            match Assertion::take() {
                Ok(assertion) => *held = Some(assertion),
                Err(why) => {
                    drop(held);
                    state.notice(why);
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    mod platform {
        use std::ffi::c_void;

        use objc2_foundation::NSString;

        /// `kIOPMAssertionLevelOn`.
        const LEVEL_ON: u32 = 255;
        /// `kIOReturnSuccess`.
        const SUCCESS: i32 = 0;

        #[link(name = "IOKit", kind = "framework")]
        extern "C" {
            // The two strings are `CFStringRef`; an `NSString` is the same object
            // (toll-free bridged), which keeps a CoreFoundation crate out of the graph.
            fn IOPMAssertionCreateWithName(
                assertion_type: *const c_void,
                level: u32,
                name: *const c_void,
                id: *mut u32,
            ) -> i32;
            fn IOPMAssertionRelease(id: u32) -> i32;
        }

        pub fn create(kind: &str, name: &str, purpose: &str) -> Result<u32, String> {
            let kind = NSString::from_str(kind);
            let name = NSString::from_str(name);
            let mut id = 0u32;
            // SAFETY: both strings outlive the call, and `id` is a valid out pointer.
            let status = unsafe {
                IOPMAssertionCreateWithName(
                    &*kind as *const NSString as *const c_void,
                    LEVEL_ON,
                    &*name as *const NSString as *const c_void,
                    &mut id,
                )
            };
            if status == SUCCESS {
                Ok(id)
            } else {
                Err(format!(
                    "macOS refused to {purpose} (IOKit returned {status:#x})."
                ))
            }
        }

        pub fn release(id: u32) {
            // SAFETY: `id` came from a successful create and is released once, on drop.
            let status = unsafe { IOPMAssertionRelease(id) };
            if status != SUCCESS {
                tracing::warn!("the keep-awake assertion was not released: {status:#x}");
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    mod platform {
        pub fn create(_kind: &str, _name: &str, _purpose: &str) -> Result<u32, String> {
            Err("Keep Mac Awake exists only on macOS.".to_string())
        }

        pub fn release(_id: u32) {}
    }
}

/// Posting to Notification Center, and saying so when nothing was posted.
///
/// Slice 18.1b, and two of the five rows above. The decision to talk to
/// `UNUserNotificationCenter` here rather than to add `tauri-plugin-notification` is
/// argued in this crate's `Cargo.toml`; what matters at this level is the shape it
/// leaves behind. Tervin decides what is worth a banner in Rust, and the webview is
/// given no route to that decision at all — no IPC command, no capability grant. A
/// program's OSC 9, 99 or 777 is always surfaced on Tervin's own notice rail, and
/// becomes a banner only when the person has turned on [`NotificationPrefs::program`]:
/// a process asking for a notification is not the same as the person wanting one, so
/// the person's switch is what decides, and [`program`] is what keeps such a banner
/// from passing for Tervin's own.
///
/// **What this module cannot claim.** `UNUserNotificationCenter::currentNotificationCenter`
/// raises when the process it is asked in has no application bundle, which is every
/// `cargo test` binary and the binary `tauri dev` runs. So the bundle is checked first
/// and the call is not made otherwise — an `@throw` cannot be caught in the shipped
/// build, where `[profile.release]` sets `panic = "abort"`, so not making the call is
/// the only guard that holds everywhere. The consequence is that delivery is observable
/// from the assembled `Tervin.app` and nowhere else, which is why both rows above are
/// `Partial` and why the check no test can make has not been made.
pub mod notify {
    use serde::{Deserialize, Serialize};

    /// How long a command has to run before finishing it is worth an interruption.
    ///
    /// The length a profile starts with; the person's own is
    /// [`NotificationPrefs::long_command_secs`] (#976). Thirty seconds is the spec's number, and the reasoning is what makes it that
    /// rather than five or three hundred. Below it, a banner arrives for work the user
    /// was still sitting through — `git status` in a window that happened not to be in
    /// front — and a notification for something you were about to look at anyway is the
    /// kind that teaches people to switch notifications off. Far above it, the banner
    /// arrives after they have already given up waiting and come back to check. Thirty
    /// seconds is roughly the point at which a person stops watching a command and goes
    /// to do something else, which is exactly the moment there is something to tell them.
    pub const LONG_COMMAND_MS: u64 = 30_000;

    /// Which classes of notification the user has left switched on.
    ///
    /// **Three switches rather than one, and that is the whole point of the type.** A
    /// single "notifications off" is the setting people actually reach for, and here it
    /// would take the approval banner with it — the one notification that is load-bearing
    /// rather than informational. An agent blocked on a permission you never saw is an
    /// agent that sits there, and on Claude Code it is worse than that: the `PreToolUse`
    /// hook gives up after five seconds and the tool runs anyway. Silencing a report
    /// about a build that finished and silencing a question about a command about to run
    /// are not the same request, so they are not the same switch.
    ///
    /// Tervin's own three default to `true`, and `#[serde(default)]` is what makes that
    /// survive: a profile written by a build that knew two switches must not read as a
    /// profile that switched the third one off. The direction matters — the failure of
    /// defaulting to `true` is one unwanted banner, and the failure of defaulting to
    /// `false` is a permission request that never announced itself.
    ///
    /// [`program`](Self::program) is the exception and defaults to `false`, through the
    /// same `#[serde(default)]`: a row written before the switch existed reads as off.
    /// That one is a program's words reaching the system, and nobody has asked for that
    /// until they turn it on.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
    #[serde(default, rename_all = "camelCase")]
    pub struct NotificationPrefs {
        /// A command that ran for [`long_command_secs`](Self::long_command_secs) finishing
        /// while you were away.
        pub long_command: bool,
        /// How long that is, in seconds. For Slack's cell too.
        pub long_command_secs: u32,
        /// An agent asking for permission.
        pub approval: bool,
        /// A Thread reaching a terminal state.
        pub thread_end: bool,
        /// A program in a pane asking to notify you (OSC 9, 99 or 777). See [`program`].
        pub program: bool,
        /// A command asking for a password in a pane you are away from (#976).
        pub password: bool,
        /// Which kinds make a sound. How a notice goes out is [`crate::notices`]'s.
        pub sounds: crate::notices::Sounds,
        /// The Dock icon bounces once with a notice.
        pub dock_bounce: bool,
        pub quiet_hours: crate::notices::QuietHours,
        /// The Slack column of the matrix (spec 015). The fields above are the desktop
        /// column, kept flat so a row a build before the matrix wrote reads unchanged.
        pub slack: SlackCells,
    }

    impl Default for NotificationPrefs {
        fn default() -> Self {
            Self {
                long_command: true,
                long_command_secs: (LONG_COMMAND_MS / 1_000) as u32,
                approval: true,
                thread_end: true,
                program: false,
                password: true,
                sounds: Default::default(),
                dock_bounce: false,
                quiet_hours: Default::default(),
                slack: SlackCells::default(),
            }
        }
    }

    /// Which events are posted to Slack. Every cell defaults to off, through
    /// `#[serde(default)]` as well, because each is a send off this machine and nobody has
    /// asked for one until they switch it on. A program's text has no cell: it stays on this
    /// Mac (owner, 2026-12-10). Email has no column: not built (owner, 2026-12-10).
    #[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
    #[serde(default, rename_all = "camelCase")]
    pub struct SlackCells {
        pub approval: bool,
        /// A Thread that ended Failed.
        pub run_failed: bool,
        /// Tervin Rules refused a command (`enforced_deny`), and never an observed refusal.
        pub gate_refused: bool,
        /// A Thread that ended Completed, Interrupted or Disconnected.
        pub thread_end: bool,
        pub long_command: bool,
        /// Whether a post carries the command text. Off unless switched on (owner,
        /// 2026-12-10).
        pub include_command: bool,
    }

    /// What macOS said when Tervin asked to be allowed to post.
    ///
    /// Recorded rather than only logged, because of what the alternative does to
    /// Settings. Three switches drawn as though they work, over a system that has been
    /// told not to deliver anything from Tervin, are three silent disabled controls —
    /// which `docs/DESIGN.md` rejects by name and which is the honesty rule applied to a
    /// preference rather than to a capability. Settings says which of the two is
    /// stopping a banner.
    ///
    /// `NotAsked` is not a synonym for `Refused`. The prompt is asked for once, on the
    /// first post, so an application that has not yet had anything to say has genuinely
    /// not been answered — and a process with no bundle never asks at all.
    #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
    #[serde(rename_all = "camelCase")]
    pub enum Authorisation {
        /// Nothing has tried to post yet, or this process has no application bundle.
        NotAsked,
        Granted,
        /// The user said no, in the system prompt or in System Settings afterwards.
        Refused,
        /// Asked, and the system answered with an error rather than a decision.
        Unknown,
    }

    /// Whether an agent asking for permission earns a banner.
    ///
    /// No focus check, and that is deliberate rather than an omission. The approval
    /// sheet is already on screen when Tervin is in front of you, so a banner is
    /// redundant — but redundant is the safe failure here, and macOS suppresses a banner
    /// for a frontmost application on its own unless something implements
    /// `willPresentNotification`, which slice 18.1c deliberately did not. So the one
    /// condition is the switch.
    pub fn should_notify_approval(prefs: NotificationPrefs) -> bool {
        prefs.approval
    }

    /// Whether a Thread reaching `state` earns a banner.
    ///
    /// The terminal-state check lives here rather than at the call site, so that both
    /// halves of "should this be said" are in one function and a caller cannot satisfy
    /// one and forget the other.
    pub fn should_notify_thread_end(
        state: tervin_core::ThreadState,
        prefs: NotificationPrefs,
    ) -> bool {
        if !prefs.thread_end {
            return false;
        }
        state.is_terminal()
    }

    /// Whether a finished command earns a system notification.
    ///
    /// The whole of the rule the spec states, as one pure function, because none of it
    /// can be observed from a test binary: `post` below refuses to do anything in a
    /// process with no bundle, so a test that drove the real thing would assert only
    /// that nothing happened. `tests/notification_policy.rs` asserts the policy where
    /// the delivery cannot be asserted at all; nobody has watched the other half.
    ///
    /// `duration_ms` is an `Option` because a Block's is. A command whose end was never
    /// seen has no duration, and an unknown duration is not a long one — guessing it was
    /// would post a banner for a shell that was killed while idle.
    pub fn should_notify_long_command(
        duration_ms: Option<u64>,
        window_focused: bool,
        prefs: NotificationPrefs,
    ) -> bool {
        // First, because it is the user's own answer to this exact question and the two
        // conditions below are Tervin's guesses at it.
        if !prefs.long_command {
            return false;
        }
        // The user is looking at the pane the command just finished in. The shell has
        // already printed the result on the screen in front of them, and a banner would
        // be a notification about something visible.
        if window_focused {
            return false;
        }
        duration_ms.is_some_and(|ms| ms >= u64::from(prefs.long_command_secs) * 1_000)
    }

    /// How long a command took, in the shortest form that stays exact to the second.
    ///
    /// Seconds under a minute and `2m 14s` over it, because a banner is read at a
    /// glance from the corner of a screen and `134s` makes the reader do the division.
    /// Never milliseconds: nothing reaches this that ran for less than a second, and three
    /// more digits would be precision the number does
    /// not have — a shell reports when a command ended, not when it stopped working.
    pub fn describe_duration(ms: u64) -> String {
        let seconds = ms / 1_000;
        if seconds < 60 {
            format!("{seconds}s")
        } else {
            format!("{}m {}s", seconds / 60, seconds % 60)
        }
    }

    /// One notification Tervin has decided to post.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct Notification {
        pub title: String,
        pub body: String,
        /// macOS's `categoryIdentifier`: which set of buttons the banner carries.
        ///
        /// `None` for a banner that only reports — a finished Thread, a long command —
        /// because a button under one of those would have nothing to do. The two
        /// values that are not `None` are [`approval::CATEGORY_GATE`] and
        /// [`approval::CATEGORY_OBSERVED`], and both are only answerable once
        /// [`install`] has registered them: a category identifier macOS has never been
        /// told about draws a banner with no buttons rather than failing, which is why
        /// registration happens at startup and not at the first post.
        pub category: Option<&'static str>,
        /// macOS's `threadIdentifier`: notifications sharing one are collapsed into a
        /// single stack in Notification Center, and a new one replaces its predecessor's
        /// banner rather than adding to a pile.
        ///
        /// A Thread uses its own id, so an agent that finishes, is resumed and finishes
        /// again leaves one entry. Long commands share a single group for the same
        /// reason: five commands ending while the user is away is five lines they have
        /// to dismiss, and the last one is the one they wanted.
        pub group: String,
        /// The notification's own identifier, for a banner whose answer has to name
        /// something.
        ///
        /// `None` takes a fresh UUID per post, which is what a report wants: a repeated
        /// identifier replaces the earlier notification silently, so a second finished
        /// Thread would overwrite the first one's text with no banner at all. An
        /// approval banner sets it to the request id and wants exactly that replacement
        /// — one request is one question however often it is posted — and it is also
        /// how the delegate learns which request a button was pressed on.
        pub id: Option<String>,
    }

    /// What happened to a notification Tervin tried to post.
    ///
    /// `Handed` is deliberately not called `Shown`. Whether a banner appears after this
    /// point is decided by the user's Focus and per-app notification settings, which
    /// Tervin does not read — so the strongest true statement is that the request
    /// reached Notification Center.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Delivery {
        Handed,
        /// Nothing was posted, and the reason, in the language the capability rows use.
        NotAttempted(&'static str),
    }

    /// The reason a process with no bundle gets no notification.
    ///
    /// Shared by the two builds below so the sentence a log line carries in a dev run is
    /// the same one the capability row carries, rather than two paraphrases of one fact.
    pub const NO_BUNDLE: &str =
        "This process has no application bundle, so macOS provides it no notification \
         centre to post to. Notifications are delivered from the built Tervin.app only.";

    /// The one banner that is a question rather than a report.
    ///
    /// Slice 18.1c, and spec 18's own sentence about it: *an approval answered from a
    /// banner must be the same decision path as the in-app sheet — same Rules
    /// classification, same audit entry, same `enforceable` flag.* Everything in this
    /// module exists to keep that true, which mostly means keeping decisions **out** of
    /// it. Nothing here consults Rules, records an audit row, or knows what a grant is:
    /// it names the buttons, turns the one the user pressed into an
    /// [`ApprovalOutcome`], and hands that to `commands::resolve_request`, which is the
    /// same function `rules_resolve` runs for the sheet.
    ///
    /// **No affirmative** (#260). The banner offered Approve after showing the action's
    /// first line, and no check over that line can establish that the person saw the
    /// operation: Show Previews set to Never hides the whole body with no sign in the
    /// response, and `request.action` is itself a summary for a tool request. So a banner
    /// carries Deny, which releases nothing, and Open thread, and approving is done in the
    /// window.
    ///
    /// **Two categories, because the headings differ** ("Approval required", "Action
    /// observed"), and because a banner already in Notification Center names one of them.
    pub mod approval {
        use rules_engine::{ApprovalOutcome, ApprovalRequest};

        /// A request Tervin can actually stop: Deny, Open thread.
        pub const CATEGORY_GATE: &str = "tervin.approval.gate";
        /// A request Tervin only observed: Deny, Open thread.
        pub const CATEGORY_OBSERVED: &str = "tervin.approval.observed";

        /// The buttons, by identifier. `APPROVE` is no longer registered; it is named so
        /// that a press on a banner an earlier build posted is recognised and refused.
        ///
        /// The identifier is what comes back on the response, and it is deliberately
        /// not the button's label: the label differs between the two categories above,
        /// and a mapper keyed on words would answer a request differently depending on
        /// which sentence macOS happened to draw.
        pub const APPROVE: &str = "tervin.approval.approve";
        pub const DENY: &str = "tervin.approval.deny";
        pub const OPEN: &str = "tervin.approval.open";

        /// macOS's own two response identifiers.
        ///
        /// Written out rather than read from the framework because the mapper below has
        /// to be callable from a test binary, where `UserNotifications` is linked but
        /// nothing can post. `the_system_action_identifiers_are_the_ones_the_framework_names`
        /// holds these against `UNNotificationDefaultActionIdentifier` and
        /// `UNNotificationDismissActionIdentifier` themselves, so a wrong string is a
        /// failing test rather than a banner whose buttons quietly do nothing.
        pub const SYSTEM_DEFAULT: &str = "com.apple.UNNotificationDefaultActionIdentifier";
        pub const SYSTEM_DISMISS: &str = "com.apple.UNNotificationDismissActionIdentifier";

        /// Word for word what the sheet's Deny button sends.
        ///
        /// It lands in the audit row's `detail`, which is the only place a refusal
        /// records why. Two surfaces writing two different sentences for one decision
        /// would make the log say where the user was standing rather than what they
        /// decided, so this is the sentence and
        /// `an_approval_answered_outside_the_sheet_writes_the_sheets_audit_row` compares
        /// the row against the sheet's own payload rather than against this constant.
        pub const DENIED_BY_THE_USER: &str = "Denied by the user.";

        /// A button pressed on a banner, and nothing else about it.
        ///
        /// One notification centre delegate serves every banner Tervin posts, so this
        /// arrives for a finished Thread and a long command too. `category` is what
        /// separates them: only an approval banner carries one of the two above.
        #[derive(Debug, Clone, PartialEq, Eq)]
        pub struct Response {
            /// The `categoryIdentifier` the banner was posted under. Empty for a banner
            /// that carried none.
            pub category: String,
            /// The notification's own identifier — the request id, for an approval.
            pub notification: String,
            /// Which button, or one of macOS's two.
            pub action: String,
        }

        /// What Tervin does about a button.
        ///
        /// `Foreground` and `Ignore` are both non-decisions and are kept apart anyway,
        /// because they are non-decisions for different reasons and the difference is
        /// visible: one brings the window forward with the request still pending, the
        /// other leaves everything exactly as it was.
        #[derive(Debug)]
        pub enum BannerAction {
            /// Answer the request, through the path the sheet uses.
            Decide(ApprovalOutcome),
            /// Bring Tervin forward. The request stays pending — the same non-decision
            /// the sheet's "Answer in the inspector" button already is.
            Foreground,
            /// Nothing happens, and why.
            Ignore(&'static str),
        }

        /// The button, as a decision or as the absence of one.
        ///
        /// The whole of what the delegate does with an identifier, as a pure function,
        /// because the delegate itself cannot run anywhere the suite can reach it — a
        /// process with no application bundle has no notification centre to receive a
        /// response from. So this is asserted directly, and the half that needs a
        /// person and a banner is unobserved.
        pub fn action_for(identifier: &str) -> BannerAction {
            match identifier {
                // A banner an earlier build posted, still in Notification Center. It showed
                // one line of the action, which is what #260 is about, so it approves nothing.
                APPROVE => BannerAction::Ignore(
                    "Nothing was approved from this banner. Open Tervin to review the request.",
                ),
                DENY => BannerAction::Decide(ApprovalOutcome::Deny {
                    reason: Some(DENIED_BY_THE_USER.to_string()),
                }),
                // Pressing "Open thread", and tapping the body of the banner, are the
                // same request: show me this in Tervin. macOS activates the application
                // for its own default action anyway, so the only thing left to do is
                // make sure the window is the thing that comes up.
                OPEN | SYSTEM_DEFAULT => BannerAction::Foreground,
                // Swiping a banner away, or pressing Clear in Notification Center. This
                // is the arm that matters most in the whole module: reading a question
                // and putting it down is not answering it, and a dismissal recorded as
                // a denial would put a decision in the audit log that nobody took.
                SYSTEM_DISMISS => BannerAction::Ignore(
                    "The banner was dismissed. Dismissing is not deciding, so the request \
                     is still waiting in Tervin.",
                ),
                // A category or an action from a build that is not this one — a
                // notification left in Notification Center across an upgrade is the
                // ordinary way this happens. Not classified, so not acted on.
                _ => BannerAction::Ignore(
                    "This build does not recognise that notification action, so nothing \
                     was decided. The request is still waiting in Tervin.",
                ),
            }
        }

        /// The banner for a request that is waiting on somebody.
        ///
        /// Reads `interceptable` and says two different things, in the sheet's own
        /// words. The heading is "Approval required" or "Action observed". And when
        /// Tervin could not have stopped the action the body says so outright, because
        /// the sheet's disclosure block has a paragraph to explain it in and a banner
        /// has one line — a banner that skipped it would be presenting an observation
        /// as a gate, in the one place the user cannot see the rest of the sheet.
        pub fn banner(request: &ApprovalRequest) -> super::Notification {
            let mut body = format!(
                "{}\n{} · {} risk",
                crate::commands::approval_label(&request.action),
                request.actor,
                request.risk.level.label()
            );
            if !request.interceptable {
                body.push_str(
                    "\nTervin could not have stopped this. Your answer is recorded and does \
                     not undo it.",
                );
            } else if request.unconfirmed {
                body.push('\n');
                body.push_str(crate::commands::PASSED_ON);
            }

            super::Notification {
                title: if request.interceptable {
                    "Approval required".to_string()
                } else {
                    "Action observed".to_string()
                },
                body,
                // Grouped by Thread, so an agent asking about four commands in a row
                // leaves one stack rather than four banners. A request with no Thread —
                // a trigger's, or a command typed at the prompt — groups under the
                // constant instead, which is the only honest answer: there is nothing
                // else about it that two such requests share.
                group: match &request.thread_id {
                    Some(thread) => thread.as_str().to_string(),
                    None => "tervin.approval".to_string(),
                },
                category: Some(if request.interceptable {
                    CATEGORY_GATE
                } else {
                    CATEGORY_OBSERVED
                }),
                // The request id, so the answer names the question. It also means a
                // request posted twice replaces its own banner rather than stacking.
                id: Some(request.id.as_str().to_string()),
            }
        }
    }

    /// A program's notification, as a banner the person switched on.
    ///
    /// Spec 036 US4. A program in a pane can write OSC 9, 99 or 777 and Tervin always
    /// shows it on the notice rail; this module is the part that may hand it to macOS,
    /// and everything in it exists so that such a banner can never pass for one of
    /// Tervin's own. The title is Tervin's sentence with no program text in it, the
    /// program's words go in the body under a line Tervin wrote, and there is no
    /// category, so no buttons: an approval banner is the one with buttons, and a
    /// program must never be able to draw one.
    pub mod program {
        use std::time::Duration;

        /// The banner's whole title, whatever the program said.
        ///
        /// Fixed rather than built from the pane's title, because a pane's title is set
        /// by the program with OSC 0 or 2: a program that named itself "Approval
        /// required" would otherwise put those words where Tervin's own approval banner
        /// puts them.
        pub const TITLE: &str = "A program in Tervin asked to notify you";

        /// Where a pane sits, as the window last said it.
        ///
        /// Two positions, words for a pane they do not place, and the name of the SSH profile
        /// the pane was launched from. None of it can be set by the program in the pane, and that is why there is no
        /// title here: a pane's title and a tab's are the program's own words, through
        /// OSC 0 and 2.
        #[derive(Debug, Clone, PartialEq, Eq, serde::Deserialize)]
        #[serde(rename_all = "camelCase")]
        pub struct Place {
            /// The host's own id for the pane's session.
            pub pane_id: String,
            /// Counted from 1, as "Go to tab 2" and a pane's "pane 1" count them.
            pub tab: u32,
            pub pane: u32,
            /// Where it is in the window's words, for a pane the two numbers do not place:
            /// floating, docked, or in a space (#930). It can hold a space's name.
            #[serde(default)]
            pub at: Option<String>,
            /// The profile Tervin launched the pane's `ssh` from, and only that: absent says
            /// nothing about where the pane's program runs.
            pub ssh_profile: Option<String>,
            /// The person muted this tab: no banner, sound or bounce from it (#1011).
            #[serde(default)]
            pub muted: bool,
        }

        impl Place {
            /// Where the pane is, on one line and bounded, since a space's name is typed.
            pub fn words(&self) -> String {
                let at = self.at.as_deref().map(clean).filter(|at| !at.is_empty());
                at.unwrap_or_else(|| format!("tab {}, pane {}", self.tab, self.pane))
            }
        }

        /// Take back what is still held about a pane that is gone.
        pub fn drop_held(pane: &tervin_core::PaneId) {
            let pane = pane.to_string();
            super::platform::withdraw_held(move |held| {
                pane_from_notification_id(held) == Some(pane.as_str())
            })
        }

        /// The first line of the body: where it came from, in Tervin's words.
        ///
        /// "A pane" where the window has not said, which is the quick terminal's and any
        /// pane's first moment.
        pub fn provenance(place: Option<&Place>) -> String {
            let at = place.map_or_else(|| "a pane".to_string(), Place::words);
            let launched = place
                .and_then(|p| p.ssh_profile.as_deref())
                .map(clean)
                .filter(|name| !name.is_empty())
                .map(|name| format!(", launched from the SSH profile `{name}`"))
                .unwrap_or_default();
            format!("From {at} in Tervin{launched}. Clicking this goes to that pane.")
        }

        /// How long one pane's banner keeps the next one from that pane on the rail.
        ///
        /// Ten seconds is long enough that a loop printing OSC 9 — the ordinary way a
        /// script goes wrong — raises one banner rather than a flood the person turned
        /// on by accident, and short enough that two real events a minute apart, a build
        /// and then its tests, each get theirs. Nothing is lost inside the window: every
        /// one of them is still on the notice rail and still rings the pane.
        pub const QUIET_FOR: Duration = Duration::from_secs(10);

        /// The longest a program's title or body may be in a banner, in characters.
        ///
        /// Eighty is the bound `commands::first_line` puts on the banners beside this
        /// one, for the same reason: a body wraps to about three lines before
        /// Notification Center truncates it, and Tervin's provenance line is the first of
        /// them. A longer field would push the program's own body out of sight, or let a
        /// program fill the banner with text that reads like a second heading.
        pub const FIELD_CHARS: usize = 80;

        /// What a program banner's notification id starts with.
        ///
        /// The pane id follows it, so a click names the pane it was about; a fresh
        /// suffix after a `/` keeps two banners from one pane from silently replacing
        /// each other (see `Notification::id`).
        pub const ID_PREFIX: &str = "tervin.pane.";

        /// Whether a program's notification earns a banner.
        ///
        /// The whole rule, as one pure function, because the half that posts cannot be
        /// observed from a test binary. `since_last_banner` is how long ago this pane's
        /// last banner was raised, `None` if it has not had one.
        pub fn should_notify_program(
            prefs: super::NotificationPrefs,
            window_focused: bool,
            since_last_banner: Option<Duration>,
        ) -> bool {
            // First, because it is the person's own answer, and it is off until given.
            if !prefs.program {
                return false;
            }
            // Tervin is in front, so the rail and the ring are on the screen being
            // looked at. The host cannot tell which pane has the keyboard; the window is
            // the most it knows, and it errs towards quiet.
            if window_focused {
                return false;
            }
            !matches!(since_last_banner, Some(elapsed) if elapsed < QUIET_FOR)
        }

        /// A program's text with everything that could disguise it removed, then capped.
        ///
        /// C0 and C1 controls go, because a banner has no use for an escape or a bell
        /// and a stray one renders as a box. The bidi overrides and isolates (U+202A to
        /// U+202E, U+2066 to U+2069) and the marks (U+061C, U+200E, U+200F) go, because
        /// they let text display in an order other than the one it was written in, which is how a program would make its body
        /// read as something Tervin said. Line breaks, including U+2028 and U+2029,
        /// become spaces, so a program cannot start a line of its own under Tervin's.
        pub fn clean(text: &str) -> String {
            clean_to(text, FIELD_CHARS)
        }

        /// [`clean`], for a place with room for more than a banner has.
        pub fn clean_to(text: &str, longest: usize) -> String {
            let joined = clean_text(text);
            if joined.chars().count() > longest {
                joined.chars().take(longest).collect::<String>() + "…"
            } else {
                joined
            }
        }

        /// Clean before measuring. A sidecar contribution over its limit must be refused whole.
        pub(crate) fn clean_text(text: &str) -> String {
            let kept: String = text
                .chars()
                .map(|c| if c.is_whitespace() { ' ' } else { c })
                .filter(|c| {
                    !c.is_control()
                        && !matches!(
                            c,
                            '\u{061C}'
                                | '\u{200E}'
                                | '\u{200F}'
                                | '\u{202A}'..='\u{202E}'
                                | '\u{2066}'..='\u{2069}'
                        )
                })
                .collect();
            kept.split_whitespace().collect::<Vec<_>>().join(" ")
        }

        /// The banner for one program notification from `pane`, which sits at `place`.
        pub fn banner(
            pane: &str,
            place: Option<&Place>,
            title: &str,
            body: &str,
        ) -> super::Notification {
            let mut lines = vec![provenance(place)];
            lines.extend(
                [clean(title), clean(body)]
                    .into_iter()
                    .filter(|l| !l.is_empty()),
            );
            super::Notification {
                title: TITLE.to_string(),
                body: lines.join("\n"),
                category: None,
                // One stack per pane in Notification Center.
                group: format!("{ID_PREFIX}{pane}"),
                id: Some(format!("{ID_PREFIX}{pane}/{}", uuid::Uuid::new_v4())),
            }
        }

        /// The pane a clicked banner was about, or `None` for any other banner.
        pub fn pane_from_notification_id(id: &str) -> Option<&str> {
            let (pane, _) = id.strip_prefix(ID_PREFIX)?.split_once('/')?;
            (!pane.is_empty()).then_some(pane)
        }
    }

    #[cfg(target_os = "macos")]
    mod platform {
        use std::ptr::NonNull;

        use super::approval::{Response, CATEGORY_GATE, CATEGORY_OBSERVED};
        use super::{Delivery, Installed, Notification, Responder, NO_BUNDLE};
        use block2::RcBlock;
        use objc2::rc::Retained;
        use objc2::runtime::{Bool, NSObject, NSObjectProtocol, ProtocolObject};
        use objc2::{define_class, msg_send, AnyThread, DefinedClass};
        use objc2_foundation::{NSArray, NSBundle, NSDateComponents, NSError, NSSet, NSString};
        use objc2_user_notifications::{
            UNAuthorizationOptions, UNAuthorizationStatus, UNCalendarNotificationTrigger,
            UNMutableNotificationContent, UNNotificationAction, UNNotificationActionOptions,
            UNNotificationCategory, UNNotificationCategoryOptions, UNNotificationContent,
            UNNotificationRequest, UNNotificationResponse, UNNotificationSetting,
            UNNotificationSettings, UNNotificationSound, UNUserNotificationCenter,
            UNUserNotificationCenterDelegate,
        };

        /// Asked for once per process, not once per notification.
        ///
        /// The first request puts the system prompt on screen; every later one is a
        /// no-op that still crosses into Notification Center. Once is also what makes
        /// the answer the user's: a denial stays denied, and Tervin does not ask again.
        static AUTHORISATION: std::sync::Once = std::sync::Once::new();

        /// What came back, for Settings to read.
        ///
        /// An integer rather than the enum because it is written from a completion block
        /// on whatever thread Notification Center calls back on and read from the IPC
        /// thread; [`answer_from`] and [`remember`] are the only two places the mapping
        /// exists, so the encoding cannot drift between writer and reader.
        static ANSWER: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

        /// The three answers, plus the absence of one, as the byte [`ANSWER`] holds.
        fn remember(answer: super::Authorisation) {
            let code = match answer {
                super::Authorisation::NotAsked => 0,
                super::Authorisation::Granted => 1,
                super::Authorisation::Refused => 2,
                super::Authorisation::Unknown => 3,
            };
            ANSWER.store(code, std::sync::atomic::Ordering::Relaxed);
        }

        /// The same mapping read back. An unrecognised byte cannot be written by
        /// [`remember`], so it can only be a future build's answer read by this one —
        /// which is "asked, and the answer means nothing here" rather than a refusal.
        fn answer_from(code: u8) -> super::Authorisation {
            match code {
                1 => super::Authorisation::Granted,
                2 => super::Authorisation::Refused,
                3 => super::Authorisation::Unknown,
                0 => super::Authorisation::NotAsked,
                _ => super::Authorisation::Unknown,
            }
        }

        /// What macOS said, or that it has not been asked.
        pub fn authorisation() -> super::Authorisation {
            if !is_bundled() {
                // Not `NotAsked` by accident: a process with no bundle has no
                // notification centre to ask, and saying "not asked yet" would read as
                // something that is about to happen.
                return super::Authorisation::Unknown;
            }
            answer_from(ANSWER.load(std::sync::atomic::Ordering::Relaxed))
        }

        /// Whether this process is something macOS will treat as an application.
        ///
        /// `NSBundle.mainBundle` answers for a bare executable too — it hands back the
        /// directory the binary sits in — so the identifier is the question that
        /// separates the two: only a real bundle has an `Info.plist` with one. This is
        /// the same thing `currentNotificationCenter` looks up before it raises, asked
        /// somewhere it can be answered instead of thrown.
        fn is_bundled() -> bool {
            NSBundle::mainBundle().bundleIdentifier().is_some()
        }

        pub fn post(notification: &Notification, how: crate::notices::How) -> Delivery {
            if !is_bundled() {
                return Delivery::NotAttempted(NO_BUNDLE);
            }

            let center = UNUserNotificationCenter::currentNotificationCenter();

            AUTHORISATION.call_once(|| {
                // Alert and Sound, and deliberately not Badge. Badge authorises a
                // *notification* to change the app's badge, and Tervin's badge is not
                // set by one: `dock::badge_for` goes to the Dock tile directly, from
                // the window's own waiting count, whether or not any banner was ever
                // allowed. Asking for it would put a line in System Settings describing
                // something Tervin does not do, and would let a refusal there appear to
                // switch off a badge it has no bearing on.
                let answered = RcBlock::new(|granted: Bool, error: *mut NSError| {
                    if !error.is_null() {
                        // An error is not a refusal. The system was asked and answered
                        // with neither yes nor no, and Settings says that rather than
                        // telling the user to go and switch something back on.
                        remember(super::Authorisation::Unknown);
                        tracing::debug!("notification authorisation returned an error");
                    } else if granted.as_bool() {
                        remember(super::Authorisation::Granted);
                    } else {
                        // Recorded as well as logged, which is the difference between a
                        // line in `TERVIN_LOG` and a sentence in Settings. Three switches
                        // drawn over a system that will deliver nothing are three silent
                        // disabled controls.
                        remember(super::Authorisation::Refused);
                        tracing::debug!("notifications are not authorised for Tervin");
                    }
                });
                center.requestAuthorizationWithOptions_completionHandler(
                    UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
                    &answered,
                );
            });

            let content = UNMutableNotificationContent::new();
            content.setTitle(&NSString::from_str(&notification.title));
            content.setBody(&NSString::from_str(&notification.body));
            content.setThreadIdentifier(&NSString::from_str(&notification.group));
            if let Some(category) = notification.category {
                // Which buttons the banner carries, by the identifier `install`
                // registered. Left unset for a banner that only reports, rather than
                // set to an empty string: an empty category identifier is a real
                // category identifier that matches nothing, and the two read the same
                // in Notification Center but not in Console.
                content.setCategoryIdentifier(&NSString::from_str(category));
            }

            if how.sound {
                // macOS's own, so its volume, Focus and per-app switch all still decide. One the
                // person chose is played by `notice_sound`.
                content.setSound(Some(&UNNotificationSound::defaultSound()));
            }

            // Unique per post unless the caller named one. A repeated identifier
            // replaces the earlier notification silently, which is the grouping
            // `threadIdentifier` does properly — a UUID here is what stops a second
            // finished Thread overwriting the first one's text with no banner at all.
            // An approval banner names the request id instead, and wants the
            // replacement: see `Notification::id`.
            let identifier = notification
                .id
                .clone()
                .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
            let request = request(&NSString::from_str(&identifier), &content, how.until);
            // No completion handler. The only thing it reports is a request macOS
            // rejected, which is not something Tervin can act on or the user can fix,
            // and holding a block across an async callback to log it would outlive the
            // command that caused it.
            let closed = CLOSED.lock();
            if *closed {
                return Delivery::NotAttempted("Tervin is quitting.");
            }
            center.addNotificationRequest_withCompletionHandler(&request, None);

            Delivery::Handed
        }

        /// Run `then`, on a thread of macOS's, where the person lets Tervin post with a sound.
        pub fn if_sound_allowed(then: impl Fn() + Send + Sync + 'static) {
            if !is_bundled() {
                return;
            }
            let asked = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
                let settings = unsafe { settings.as_ref() };
                if settings.authorizationStatus() == UNAuthorizationStatus::Authorized
                    && settings.soundSetting() == UNNotificationSetting::Enabled
                {
                    then();
                }
            });
            UNUserNotificationCenter::currentNotificationCenter()
                .getNotificationSettingsWithCompletionHandler(&asked);
        }

        /// Set as Tervin quits. The recorder still works through its queue then, and a banner
        /// it held for quiet hours would come up with nothing behind its buttons.
        static CLOSED: parking_lot::Mutex<bool> = parking_lot::Mutex::new(false);

        fn request(
            identifier: &NSString,
            content: &UNNotificationContent,
            until: Option<jiff::civil::Time>,
        ) -> Retained<UNNotificationRequest> {
            let trigger = until.map(|end| {
                // The clock's reading and not a number of seconds, so macOS follows a changed
                // clock while it holds it. Five seconds past the minute, because a trigger
                // set just as the end comes would otherwise wait for tomorrow's.
                let at = NSDateComponents::new();
                at.setHour(end.hour().into());
                at.setMinute(end.minute().into());
                at.setSecond(5);
                UNCalendarNotificationTrigger::triggerWithDateMatchingComponents_repeats(&at, false)
            });
            UNNotificationRequest::requestWithIdentifier_content_trigger(
                identifier,
                content,
                // No trigger delivers now.
                trigger.as_deref().map(|t| t.as_ref()),
            )
        }

        /// Run `each` on every notification still held, on a thread of macOS's.
        fn each_held(each: impl Fn(&UNUserNotificationCenter, &UNNotificationRequest) + 'static) {
            if !is_bundled() {
                return;
            }
            let found = RcBlock::new(move |held: NonNull<NSArray<UNNotificationRequest>>| {
                let center = UNUserNotificationCenter::currentNotificationCenter();
                for request in unsafe { held.as_ref() }.iter() {
                    each(&center, &request);
                }
            });
            UNUserNotificationCenter::currentNotificationCenter()
                .getPendingNotificationRequestsWithCompletionHandler(&found);
        }

        pub fn hold_until(until: Option<jiff::civil::Time>) {
            each_held(move |center, held| {
                // The same identifier replaces it.
                let again = request(&held.identifier(), &held.content(), until);
                center.addNotificationRequest_withCompletionHandler(&again, None);
            });
        }

        pub fn withdraw_held(is_it: impl Fn(&str) -> bool + 'static) {
            each_held(move |center, held| {
                let id = held.identifier();
                if is_it(&id.to_string()) {
                    center.removePendingNotificationRequestsWithIdentifiers(
                        &NSArray::from_retained_slice(&[id]),
                    );
                }
            });
        }

        pub fn withdraw(identifier: &str) {
            if !is_bundled() {
                return;
            }
            let center = UNUserNotificationCenter::currentNotificationCenter();
            let identifiers = NSArray::from_retained_slice(&[NSString::from_str(identifier)]);
            // Both: one still being added is pending, and one on screen is delivered.
            center.removePendingNotificationRequestsWithIdentifiers(&identifiers);
            center.removeDeliveredNotificationsWithIdentifiers(&identifiers);
        }

        pub fn drop_waiting() {
            let mut closed = CLOSED.lock();
            *closed = true;
            if is_bundled() {
                UNUserNotificationCenter::currentNotificationCenter()
                    .removeAllPendingNotificationRequests();
            }
        }

        define_class!(
            /// The object macOS calls when somebody presses a button on a banner.
            ///
            /// SAFETY:
            /// - `NSObject` imposes no subclassing requirements.
            /// - This type does not implement `Drop`; the one instance is leaked on
            ///   purpose (see `install`), so `dealloc` is never reached.
            #[unsafe(super(NSObject))]
            #[ivars = Responder]
            struct Delegate;

            unsafe impl NSObjectProtocol for Delegate {}

            unsafe impl UNUserNotificationCenterDelegate for Delegate {
                #[unsafe(method(userNotificationCenter:didReceiveNotificationResponse:withCompletionHandler:))]
                fn did_receive(
                    &self,
                    _center: &UNUserNotificationCenter,
                    response: &UNNotificationResponse,
                    completion: &block2::DynBlock<dyn Fn()>,
                ) {
                    let request = response.notification().request();
                    let content = request.content();
                    (self.ivars())(Response {
                        category: content.categoryIdentifier().to_string(),
                        notification: request.identifier().to_string(),
                        action: response.actionIdentifier().to_string(),
                    });
                    // macOS holds the response open until this is called and complains
                    // in Console if it never is. Called after the decision rather than
                    // before it, so the audit row is written before the system considers
                    // the banner finished with — the ordering that matters if the
                    // machine is going to sleep on the same keystroke.
                    completion.call(());
                }

                // `userNotificationCenter:willPresentNotification:withCompletionHandler:`
                // is deliberately not implemented. Without it macOS keeps its own
                // default, which is to suppress a banner while Tervin is the frontmost
                // application — and that default is the right one: the approval sheet is
                // already on screen, and the long-command rule has its own focus check.
                // Implementing it to force a banner through would notify people about
                // what they are looking at.
            }
        );

        /// Register the buttons and take delivery of the answers.
        ///
        /// Both halves have to happen before the first approval banner is posted, which
        /// is why this runs at startup rather than lazily: a category identifier macOS
        /// has not been told about produces a banner with no buttons, and a response
        /// arriving with no delegate set is dropped. Neither fails loudly, and both look
        /// exactly like a banner nobody pressed.
        pub fn install(responder: Responder) -> Installed {
            if !is_bundled() {
                return Installed::NotAttempted(NO_BUNDLE);
            }

            let center = UNUserNotificationCenter::currentNotificationCenter();
            // Held for quiet hours by a Tervin that did not quit in order: its questions
            // are not this one's, so their buttons would answer nothing.
            center.removeAllPendingNotificationRequests();
            center.setNotificationCategories(&NSSet::from_retained_slice(&[
                category(CATEGORY_GATE),
                category(CATEGORY_OBSERVED),
            ]));

            let delegate = Delegate::alloc().set_ivars(responder);
            let delegate: Retained<Delegate> = unsafe { msg_send![super(delegate), init] };
            center.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
            // `UNUserNotificationCenter.delegate` is a weak property, so the only strong
            // reference is this one and dropping it would leave the centre pointing at
            // nothing — every button press silently ignored, which is the worst way for
            // a permission gate to fail. One object leaked for the life of the process
            // is the cost of not having a place to store it: `install` is called once
            // from `setup` and the centre outlives everything Tervin owns.
            std::mem::forget(delegate);

            Installed::Ready
        }

        /// One category: Deny and Open thread. No affirmative; see `approval`'s docs.
        fn category(identifier: &str) -> Retained<UNNotificationCategory> {
            let deny = UNNotificationAction::actionWithIdentifier_title_options(
                &NSString::from_str(super::approval::DENY),
                &NSString::from_str("Deny"),
                // Not `Destructive`. That option paints the button red, and red is for
                // the action that loses something — refusing to run a command is the
                // careful answer, and colouring it as the dangerous one would push
                // people towards Approve.
                UNNotificationActionOptions::empty(),
            );
            let open = UNNotificationAction::actionWithIdentifier_title_options(
                &NSString::from_str(super::approval::OPEN),
                &NSString::from_str("Open thread"),
                // Brings Tervin forward, which is the whole of what this button does.
                UNNotificationActionOptions::Foreground,
            );

            UNNotificationCategory::categoryWithIdentifier_actions_intentIdentifiers_options(
                &NSString::from_str(identifier),
                &NSArray::from_retained_slice(&[deny, open]),
                // No intent identifiers: those are for Siri and App Intents, which need
                // a signed extension Tervin does not ship.
                &NSArray::from_slice(&[]),
                // Without `CustomDismissAction` macOS does not tell the delegate that a
                // banner was swiped away, and Tervin would be unable to distinguish a
                // question somebody put down from one nobody ever saw. Asked for so the
                // workspace can say the one thing a user of this surface has to know:
                // dismissing a permission banner is not answering it.
                UNNotificationCategoryOptions::CustomDismissAction,
            )
        }
    }

    #[cfg(not(target_os = "macos"))]
    mod platform {
        use super::{Delivery, Installed, Notification, Responder};

        pub fn post(_notification: &Notification, _how: crate::notices::How) -> Delivery {
            Delivery::NotAttempted("Notification Center is macOS only; this build posts nothing.")
        }

        pub fn if_sound_allowed(_then: impl Fn() + 'static) {}

        pub fn withdraw(_identifier: &str) {}

        pub fn drop_waiting() {}

        pub fn hold_until(_until: Option<jiff::civil::Time>) {}

        pub fn withdraw_held(_is_it: impl Fn(&str) -> bool + 'static) {}

        pub fn install(_responder: Responder) -> Installed {
            Installed::NotAttempted(
                "Notification Center is macOS only; this build registers no notification \
                 actions and receives no answers from one.",
            )
        }

        /// Nothing was asked, because there is nothing here to ask.
        ///
        /// `Unknown` rather than `NotAsked` for the reason the macOS arm gives about a
        /// process with no bundle: "not asked yet" reads as something still to come.
        pub fn authorisation() -> super::Authorisation {
            super::Authorisation::Unknown
        }
    }

    /// Hand a notification to Notification Center, or say why nothing was handed over.
    ///
    /// Never fails and never blocks the caller on a user's answer: the authorisation
    /// prompt is asked for once and its result arrives on a callback nothing waits for.
    /// A caller that gets `NotAttempted` has lost nothing it needed — the same fact is
    /// already on screen in the Deck or on the tab strip, which is where it was before
    /// this module existed.
    ///
    /// [`crate::notices::deliver`] is the one caller outside a test: it decides `how`.
    pub fn post(notification: &Notification, how: crate::notices::How) -> Delivery {
        platform::post(notification, how)
    }

    /// Run `then` where macOS would play a sound of Tervin's: it is allowed to post, and its sound
    /// switch in System Settings is on. A Focus is not in that answer, and macOS tells nobody.
    pub fn if_sound_allowed(then: impl Fn() + Send + Sync + 'static) {
        platform::if_sound_allowed(then)
    }

    /// Give everything still held a new time, or show it now.
    pub fn hold_until(until: Option<jiff::civil::Time>) {
        platform::hold_until(until)
    }

    /// Take back a notification still held for quiet hours, and leave one on screen.
    pub fn withdraw_held(identifier: &str) {
        let identifier = identifier.to_string();
        platform::withdraw_held(move |held| held == identifier)
    }

    /// Take back every notification still waiting for quiet hours to end.
    pub fn drop_waiting() {
        platform::drop_waiting()
    }

    /// Take back the notification posted under `identifier`, on screen or still on its way.
    /// For an approval banner, the request id: a request answered elsewhere leaves no banner
    /// whose buttons answer nothing (#501).
    pub fn withdraw(identifier: &str) {
        platform::withdraw(identifier)
    }

    /// Who gets told that a button was pressed.
    ///
    /// A callback rather than a direct call into `commands`, so that nothing in this
    /// module has to know what an approval is worth. It is invoked on whichever thread
    /// macOS delivers the response on — the main thread, in practice — and must not
    /// block: the completion handler beside it is what tells the system the banner has
    /// been dealt with.
    pub type Responder = std::sync::Arc<dyn Fn(approval::Response) + Send + Sync + 'static>;

    /// What happened when Tervin tried to make its banners answerable.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Installed {
        /// The categories are registered and the delegate is set.
        Ready,
        /// Nothing was installed, and the reason, in the language the rows use.
        NotAttempted(&'static str),
    }

    /// Register the approval banner's buttons and start receiving their answers.
    ///
    /// Called once, from `setup`. Returning `NotAttempted` is the ordinary case in
    /// development and in every test binary, and it is not an error: there is no
    /// notification centre in a process with no application bundle, so there is nothing
    /// to register with and nothing that could send an answer.
    /// What macOS said when Tervin asked to be allowed to post, as Settings reads it.
    ///
    /// The whole reason this is a value rather than a log line: three switches drawn
    /// over a system that has been told to deliver nothing from Tervin are three
    /// controls that do not do what they say. Settings reports which of the two — the
    /// user's switch here, or the system's answer — is stopping a banner.
    pub fn authorisation() -> Authorisation {
        platform::authorisation()
    }

    pub fn install(responder: Responder) -> Installed {
        platform::install(responder)
    }
}

/// A fingerprint in front of a High or Critical approval, and nothing at all until it is
/// asked for.
///
/// Slice 18.4b. Spec 18.4 puts it as *"require biometric confirmation for `sudo`,
/// production targets and destructive SQL"*, and the observation that makes it a small
/// slice rather than a large one is that Tervin already knows which those are: every
/// `ApprovalRequest` carries a `RiskAssessment`, and `rules-engine`'s classifier reaches
/// `Critical` for exactly that list. This is a gate on a signal that already exists.
///
/// **Where the check lives is the whole of the security argument.** It is inside
/// [`crate::commands::resolve_request`] — the one function every answering surface runs —
/// and deliberately not in `ApprovalSheet.tsx`. A check in the sheet is a check the
/// notification banner of 18.1c and the menu bar extra of 18.3 walk straight past, and
/// both of those answer the same requests with the same authority. Here, a surface added
/// later inherits it by construction instead of by somebody remembering.
///
/// **Off by default, and the mockup is wrong about that.** `tervin-workspace-v2.dc.html`
/// draws this row with `on: true`. A biometric prompt nobody asked for is hostile — it
/// arrives at the worst moment, on an action the person was already in the middle of
/// answering — so nothing is asked for until [`SETTING_KEY`] holds `"true"`.
///
/// **Neither failure is silent, and neither is an approval.** A prompt that is cancelled
/// or does not match refuses the *resolution*: nothing runs, no audit row is written, and
/// the request is still in the sheet where it was. A machine that cannot ask at all — no
/// enrolled biometric, biometry locked out, no sensor, no answer from the framework —
/// refuses the same way and says which. Approving anyway would make the setting a claim
/// Tervin does not honour; blocking with nothing on screen would be the silent dead end
/// `docs/DESIGN.md` rejects.
///
/// Nothing in this module decides what happens to a request. It answers two questions —
/// is a confirmation wanted here, and did one arrive — and `commands` does the rest.
pub mod touch_id {
    use std::sync::Arc;

    use parking_lot::RwLock;
    use rules_engine::{ApprovalOutcome, ApprovalRequest};
    use tervin_core::RiskLevel;

    /// Where the user's answer is kept.
    ///
    /// Spelled the same way in `ui/src/surfaces/settings/macos.tsx`, as `TOUCH_ID_KEY`,
    /// which is the only other place that reads or writes it. There is no shared source
    /// for a key across the two languages, so the pair is held together by a test on each
    /// side, which is the arrangement `commands::HELP_PARSING_KEY` already uses. Absent
    /// means off and nothing writes a default row, so "off" and "never asked" behave
    /// identically while staying distinguishable in the database.
    pub const SETTING_KEY: &str = "security.touch_id_high_risk";

    /// How long a caller waits for the sensor before giving up on it.
    ///
    /// Two minutes, and it is a backstop rather than a deadline on the person. macOS's
    /// own prompt waits as long as whoever is in front of it does, so a short limit here
    /// would refuse a decision somebody was in the middle of taking — and a refusal that
    /// arrived because a timer expired would be indistinguishable, from the sheet, from
    /// one that arrived because a finger did not match. What this guards against is the
    /// other failure: a reply block that never arrives at all would otherwise hold the
    /// calling thread for the rest of the process's life.
    pub const ANSWER_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(120);

    /// Whether a level is one this gate is about.
    ///
    /// `High` and `Critical`. The spec names `sudo`, production targets and destructive
    /// SQL, all of which the classifier puts at `Critical`; `High` is in because that is
    /// where "touches history, credentials, networks, or state Git cannot recover" lands
    /// — a force push and an `rm -rf` outside the working tree are the same kind of
    /// decision as the three named, and a gate that let them past would be drawing a line
    /// the user cannot see and did not choose.
    ///
    /// An exhaustive match rather than `level >= RiskLevel::High`, so a level inserted
    /// into the middle of the enum is a compile error here rather than a silent change to
    /// what needs a fingerprint.
    pub fn is_high_risk(level: RiskLevel) -> bool {
        match level {
            RiskLevel::High | RiskLevel::Critical => true,
            RiskLevel::Low | RiskLevel::Moderate => false,
        }
    }

    /// What the stored setting says.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Requirement {
        /// Nothing is asked for. The row is absent, or holds anything but `"true"`.
        Off,
        /// A confirmation before a High or Critical approval is put through.
        On,
        /// The setting could not be read, and what the database said about it.
        Unreadable(String),
    }

    /// The stored value, read the only way it is allowed to be read.
    ///
    /// Exactly `"true"` is on and everything else is off, which is the reading
    /// `HelpParsing` takes of its own row. A value this build does not recognise was
    /// written by a build that is not this one, and turning a security gate *on* because
    /// a string was unfamiliar is the wrong direction to guess in — somebody would be
    /// prompted for something they never asked for. An unreadable *table* is a different
    /// thing and is not this function's to represent; see [`Requirement::Unreadable`].
    pub fn requirement(stored: Option<&str>) -> Requirement {
        match stored {
            Some("true") => Requirement::On,
            _ => Requirement::Off,
        }
    }

    /// What has to happen before a decision is put through.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Gate {
        /// Nothing. Resolve the request exactly as every build before this one did.
        Proceed,
        /// Ask the sensor first, with this sentence on the system's own prompt.
        Confirm(String),
        /// Do not ask and do not resolve, and say this. The request stays pending.
        Refuse(String),
    }

    /// Whether this decision needs a fingerprint, and what to put on the prompt.
    ///
    /// Pure, and it is where every judgement in the slice is made — the sensor below
    /// cannot be driven from a test binary, so anything decided inside it would be
    /// decided somewhere nothing can assert.
    ///
    /// The order of the checks is deliberate. The risk level is read first, so an
    /// unreadable setting has no bearing at all on a Low or Moderate request: this gate
    /// is about High and Critical, and refusing an ordinary approval because a database
    /// row would not parse would be a failure with no relationship to the thing that
    /// failed.
    pub fn gate(
        requirement: &Requirement,
        request: &ApprovalRequest,
        outcome: &ApprovalOutcome,
    ) -> Gate {
        if !changes_what_runs(outcome) || !is_high_risk(request.risk.level) {
            return Gate::Proceed;
        }

        match requirement {
            Requirement::Off => Gate::Proceed,
            Requirement::On => Gate::Confirm(prompt_reason(request)),
            // Neither answer is available: Tervin does not know whether it promised to
            // ask. Putting the approval through would break that promise silently, on the
            // one class of action the promise was made about; refusing costs an approval
            // that can be taken again as soon as the table can be read.
            Requirement::Unreadable(why) => Gate::Refuse(format!(
                "Tervin could not read whether a fingerprint is required for {} actions, \
                 so it did not put this decision through: {why}. Nothing has run and the \
                 request is still waiting.",
                request.risk.level.label()
            )),
        }
    }

    /// Whether an outcome makes something happen that a fingerprint should stand in front
    /// of.
    ///
    /// One of the three does and two do not, each for its own reason rather than for one.
    /// (A fourth, adding a rule from the sheet, was gated here until spec 006 deleted it: a
    /// rule is added in Settings.)
    fn changes_what_runs(outcome: &ApprovalOutcome) -> bool {
        match outcome {
            // The action runs.
            ApprovalOutcome::Approve { .. } => true,
            // Nothing runs and nothing is granted. Requiring a fingerprint to say no
            // would make the safe answer the one that can fail, and a sensor that would
            // not confirm would leave somebody unable to refuse an action at all.
            ApprovalOutcome::Deny { .. } => false,
            // Not a decision. The edited text goes back through the classifier from
            // scratch and is held again if it is still high risk, so the approval that
            // follows is the one this gate is about — asking here would ask twice for one
            // action, and the first time about text that is being replaced.
            ApprovalOutcome::EditAndRun { .. } => false,
        }
    }

    /// The sentence macOS puts in its own prompt.
    ///
    /// macOS prefixes it with the application's name, so it reads as a verb phrase:
    /// *"Tervin is trying to approve a Critical action — sudo launchctl unload …"*. The
    /// command is in it because the prompt is the last thing between a person and the
    /// action, and one naming only a risk level would be asking for consent to something
    /// it had not described. One line and eighty characters — `commands::first_line`,
    /// the bound the notification banners use — because the prompt is a small box.
    pub fn prompt_reason(request: &ApprovalRequest) -> String {
        format!(
            "approve a {} action: {}",
            request.risk.level.label(),
            crate::commands::first_line(&request.action)
        )
    }

    /// Whether this machine could ask for a fingerprint, and what came back when it did.
    ///
    /// Defined in `tervin_core::platform::biometrics` and re-exported here rather than
    /// declared twice. They were declared here first, when Touch ID was the only prompt
    /// anybody had thought about; the three arms of [`Verdict`] turn out to be the shape
    /// of the question rather than of the framework — Windows Hello refuses, is cancelled
    /// and is unavailable in exactly the same three ways — so they moved to the crate
    /// that holds the vocabulary, where the [`tervin_core::platform::Biometrics`] trait
    /// can name them.
    ///
    /// The names are unchanged on purpose. `touch_id::Verdict` is what every caller and
    /// every test in this workspace writes, and a rename would have been churn in
    /// exchange for nothing a reader gains.
    pub use tervin_core::platform::biometrics::{Availability, Verdict};

    /// The thing that asks.
    ///
    /// A trait with one implementation in the shipping build, and it exists for a reason
    /// the honesty rule makes unavoidable: a fingerprint needs a finger. No `cargo test`
    /// binary can produce one, so a suite that drove the real sensor would be asserting
    /// that nothing happened. What [`crate::commands::resolve_request`] does with each of
    /// the three verdicts is the part that matters and the part that is asserted, and
    /// `tests/approval_decision_path.rs` asserts it by installing a sensor that answers
    /// on command and counts how often it was asked — including the case where the
    /// correct count is zero.
    ///
    /// Nothing reaches this from the webview: no IPC command installs a sensor, and
    /// `capabilities/default.json` gains nothing for this slice.
    ///
    /// One method, and [`availability`] is deliberately not on it. What Settings reports
    /// is a fact about the machine, and a trait method would let an installed sensor
    /// answer it — a row claiming this Mac has Touch ID on the strength of a test double
    /// is the fake feature parity the whole section exists to avoid.
    ///
    /// **This is not [`tervin_core::platform::Biometrics`], and the difference is that
    /// sentence.** That trait is the platform seam: one implementation per platform,
    /// both questions, nothing able to replace it — LocalAuthentication here, Windows
    /// Hello through `UserConsentVerifier` there, and an honest absence on Linux. This
    /// one is the injection point, and it has the single method a double may answer
    /// without claiming anything about the machine it is running on. `platform::Device`
    /// implements both, and its `Sensor` impl is a forward to its `Biometrics` one, so
    /// there is still exactly one piece of code that asks a real sensor anything.
    pub trait Sensor: Send + Sync + 'static {
        /// Ask, and block until there is an answer or [`ANSWER_TIMEOUT`] passes.
        fn confirm(&self, reason: &str) -> Verdict;
    }

    /// The sensor this process asks.
    ///
    /// Process-global because the thing it stands for is: there is one Touch ID sensor on
    /// a Mac, and threading a handle to it through `AppState` would suggest a machine
    /// could have two. Filled in on first use with the platform's own, so a build that
    /// never calls [`install`] behaves exactly as if this were not here.
    static SENSOR: RwLock<Option<Arc<dyn Sensor>>> = RwLock::new(None);

    /// Replace the sensor. Called by the suite, and by nothing in the shipping build.
    pub fn install(sensor: Arc<dyn Sensor>) {
        *SENSOR.write() = Some(sensor);
    }

    /// The sensor in force.
    pub fn sensor() -> Arc<dyn Sensor> {
        let mut slot = SENSOR.write();
        Arc::clone(slot.get_or_insert_with(|| Arc::new(platform::Device) as Arc<dyn Sensor>))
    }

    /// What this machine reports about its own biometrics, right now.
    ///
    /// Read by `security_rows` so that the Settings row is an observation rather than a
    /// declaration — the same split "Follow system appearance" makes. It asks
    /// `canEvaluatePolicy`, which puts nothing on screen and waits for nobody.
    ///
    /// Straight to the platform, past [`sensor`] and past anything [`install`] put there.
    /// It is also the one part of this module a test on a Mac can drive for real: no
    /// finger is involved, so the answer is the framework's own.
    pub fn availability() -> Availability {
        platform::availability()
    }

    #[cfg(target_os = "macos")]
    pub(crate) use platform::none_here;

    #[cfg(target_os = "macos")]
    mod platform {
        use super::{Availability, Sensor, Verdict, ANSWER_TIMEOUT};
        use block2::RcBlock;
        use objc2::rc::Retained;
        use objc2::runtime::{Bool, NSObject};
        use objc2::{extern_class, extern_methods};
        use objc2_foundation::{NSError, NSString};

        // The framework `LAContext` lives in, and the reason it is linked this way rather
        // than pulled in as a crate. `objc2-local-authentication` exists, and it is in
        // neither this workspace's lock file nor the local registry cache — so adding it
        // would mean a network fetch, a new lock file entry and a whole generated
        // framework binding, for one class and three selectors that are declared in full
        // twenty lines below and can be read in one sitting. Every other AppKit edge this
        // crate has was already resolved through Tauri's own graph; this is the one
        // framework nothing else pulls in, which is why it needs saying at all. Without
        // the link the class is simply not in the process and the lookup below fails at
        // runtime rather than at build time.
        #[link(name = "LocalAuthentication", kind = "framework")]
        extern "C" {}

        /// `LAPolicyDeviceOwnerAuthenticationWithBiometrics`.
        ///
        /// Biometrics and nothing else. `LAPolicyDeviceOwnerAuthentication` (2) is the
        /// other candidate and it falls back to the login password, which would make the
        /// row's own label — "Touch ID for high-risk approvals" — false, and would let
        /// the gate be answered with the same knowledge that unlocked the machine in the
        /// first place. The point of the setting is to require something a person has to
        /// be present for.
        const POLICY_BIOMETRICS: isize = 1;

        extern_class!(
            /// One authentication attempt's worth of state.
            ///
            /// Built fresh per [`Device::confirm`] rather than held, because `LAContext`
            /// can reuse a successful evaluation for
            /// `touchIDAuthenticationAllowableReuseDuration` — zero by default, and a
            /// property, so a shared context is a route by which a second Critical
            /// approval could inherit the first one's fingerprint.
            #[unsafe(super(NSObject))]
            #[derive(Debug)]
            struct LAContext;
        );

        // The three selectors, under Rust names. The selector is what the attribute
        // carries, so the method names below are free to read as Rust rather than as
        // Objective-C — which is the difference between a `#[allow(non_snake_case)]` over
        // the block and no suppression at all.
        impl LAContext {
            extern_methods!(
                #[unsafe(method(new))]
                #[unsafe(method_family = new)]
                fn new() -> Retained<Self>;

                /// Whether a prompt would appear if one were asked for. Puts nothing on
                /// screen and waits for nobody.
                #[unsafe(method(canEvaluatePolicy:error:_))]
                #[unsafe(method_family = none)]
                fn can_evaluate(&self, policy: isize) -> Result<(), Retained<NSError>>;

                /// # Safety
                ///
                /// `reply` is called once, on a queue of the framework's choosing, and
                /// has to stay alive until then. The caller below holds the `RcBlock`
                /// across the whole wait, and `evaluatePolicy` copies the block besides.
                #[unsafe(method(evaluatePolicy:localizedReason:reply:))]
                #[unsafe(method_family = none)]
                unsafe fn evaluate(
                    &self,
                    policy: isize,
                    reason: &NSString,
                    reply: &block2::DynBlock<dyn Fn(Bool, *mut NSError)>,
                );
            );
        }

        /// What this Mac would do if it were asked, asked without asking.
        pub fn availability() -> Availability {
            match LAContext::new().can_evaluate(POLICY_BIOMETRICS) {
                Ok(()) => Availability::Ready,
                Err(error) => Availability::Unavailable(describe(&error)),
            }
        }

        /// Whether this Mac has no Touch ID at all, as against one that will not answer now. Only
        /// the first may be gone on without; locked out after wrong fingers is the second.
        pub fn none_here() -> bool {
            const NOT_AVAILABLE: isize = -6;
            const NOT_ENROLLED: isize = -7;
            const NOT_PAIRED: isize = -12;
            LAContext::new()
                .can_evaluate(POLICY_BIOMETRICS)
                .is_err_and(|e| [NOT_AVAILABLE, NOT_ENROLLED, NOT_PAIRED].contains(&e.code()))
        }

        /// The real sensor.
        #[derive(Debug)]
        pub struct Device;

        /// The injectable trait, forwarded to the platform one.
        ///
        /// The body lives under `Biometrics` because that is the seam a Windows or Linux
        /// implementation fills; this impl exists so `install`'s slot can hold the real
        /// device as well as a double, and it deliberately adds nothing.
        impl Sensor for Device {
            fn confirm(&self, reason: &str) -> Verdict {
                <Self as tervin_core::platform::Biometrics>::confirm(self, reason)
            }
        }

        impl tervin_core::platform::Biometrics for Device {
            fn availability(&self) -> Availability {
                // The free function, not a second call into the framework: `security_rows`
                // asks it directly and this asks the same one, so a Settings row and a
                // gate cannot come to different conclusions about the same Mac.
                availability()
            }

            fn confirm(&self, reason: &str) -> Verdict {
                let context = LAContext::new();
                // Asked before the prompt rather than inferred from its failure, because
                // the two are different sentences to whoever reads them: "you did not
                // confirm this" and "this Mac has no enrolled fingerprint" call for
                // different actions, and only the second is worth sending anybody to
                // System Settings for.
                if let Err(error) = context.can_evaluate(POLICY_BIOMETRICS) {
                    return Verdict::Unavailable(describe(&error));
                }

                // A channel rather than a callback carried onwards, because the caller is
                // in the middle of a decision: `resolve_request` has read the request out
                // of the pending set and has not yet told the engine anything, and that
                // is exactly the state a refusal has to leave intact. Turning the whole
                // decision path inside out to be asynchronous would mean the sheet, the
                // banner and the menu bar extra each holding a half-made decision across
                // a callback — three more places for one to be dropped.
                let (answered, answer) = std::sync::mpsc::channel();
                let reply = RcBlock::new(move |success: Bool, error: *mut NSError| {
                    let verdict = if success.as_bool() {
                        Verdict::Confirmed
                    // SAFETY: on failure the framework passes an autoreleased `NSError`
                    // that outlives this block, and null when it passes none.
                    } else if let Some(error) = unsafe { error.as_ref() } {
                        classify(error)
                    } else {
                        // The framework's contract says one of the two is set. If neither
                        // is, the only safe reading is that nothing confirmed anything.
                        Verdict::Refused(
                            "macOS reported neither a confirmation nor a reason, so \
                             nothing was decided."
                                .to_string(),
                        )
                    };
                    let _ = answered.send(verdict);
                });

                // SAFETY: `reply` is kept alive by the local `RcBlock` until this
                // function returns, and `evaluatePolicy` copies the block onto the heap
                // besides, so it outlives the call whichever way the wait below ends.
                unsafe {
                    context.evaluate(POLICY_BIOMETRICS, &NSString::from_str(reason), &reply);
                }

                answer.recv_timeout(ANSWER_TIMEOUT).unwrap_or_else(|_| {
                    Verdict::Unavailable(format!(
                        "macOS did not answer the Touch ID prompt within {} seconds, so \
                         nothing was decided.",
                        ANSWER_TIMEOUT.as_secs()
                    ))
                })
            }
        }

        /// Whether an evaluation failure is the person's answer or the machine's.
        ///
        /// The distinction is the reason this function exists and it is not cosmetic: a
        /// refusal tells somebody nothing needs fixing, and an unavailability tells them
        /// the setting they turned on cannot work until they do something. An `LAError`
        /// this build has not seen before is reported as a refusal carrying macOS's own
        /// sentence — the direction that decides nothing, which is the honest answer for
        /// a code Tervin cannot classify.
        fn classify(error: &NSError) -> Verdict {
            // From `LAError.h`. Written out rather than imported because the enum is the
            // whole of what is needed and importing it would mean the generated framework
            // crate this module exists to avoid.
            const AUTHENTICATION_FAILED: isize = -1;
            const USER_CANCEL: isize = -2;
            const USER_FALLBACK: isize = -3;
            const SYSTEM_CANCEL: isize = -4;
            const PASSCODE_NOT_SET: isize = -5;
            const BIOMETRY_NOT_AVAILABLE: isize = -6;
            const BIOMETRY_NOT_ENROLLED: isize = -7;
            const BIOMETRY_LOCKOUT: isize = -8;
            const APP_CANCEL: isize = -9;
            const INVALID_CONTEXT: isize = -10;
            const NOT_INTERACTIVE: isize = -1004;

            let said = describe(error);
            match error.code() {
                AUTHENTICATION_FAILED
                | USER_CANCEL
                | USER_FALLBACK
                | SYSTEM_CANCEL
                | APP_CANCEL => Verdict::Refused(said),
                PASSCODE_NOT_SET
                | BIOMETRY_NOT_AVAILABLE
                | BIOMETRY_NOT_ENROLLED
                | BIOMETRY_LOCKOUT
                | INVALID_CONTEXT
                | NOT_INTERACTIVE => Verdict::Unavailable(said),
                _ => Verdict::Refused(said),
            }
        }

        /// macOS's own sentence for an error, verbatim.
        ///
        /// Verbatim because it is localised, and because it is more specific than
        /// anything written here could be: "Biometry is locked out" and "No identities
        /// are enrolled" call for two different things from the reader, and a paraphrase
        /// covering both would say neither.
        fn describe(error: &NSError) -> String {
            error.localizedDescription().to_string()
        }
    }

    #[cfg(not(target_os = "macos"))]
    mod platform {
        use super::{Availability, Sensor, Verdict};

        /// The sensor on a machine with no LocalAuthentication framework.
        ///
        /// It refuses rather than confirming, and the direction is the point: this arm is
        /// reached only when the setting is on, which means somebody asked for a gate,
        /// and a gate that waves everything through on the platforms it was not written
        /// for is worse than no gate at all. Settings › macOS states the whole section as
        /// not applicable off the platform, so nothing here should ever be turned on to
        /// begin with.
        #[derive(Debug)]
        pub struct Device;

        /// Why nothing can be asked here.
        const WHY: &str = "Touch ID is a macOS framework and this build is not macOS, so \
                           there is nothing here to ask.";

        pub fn availability() -> Availability {
            Availability::Unavailable(WHY.to_string())
        }

        impl Sensor for Device {
            fn confirm(&self, reason: &str) -> Verdict {
                <Self as tervin_core::platform::Biometrics>::confirm(self, reason)
            }
        }

        /// The seam, answered honestly by a platform that has nothing behind it.
        ///
        /// It is written rather than left out, and that is the point of the trait: an
        /// implementation that refuses with a reason is a thing a caller can hold, and a
        /// `#[cfg]` hole is not. When Windows Hello lands it replaces this arm on Windows
        /// and leaves the Linux one exactly as it reads now — there is no equivalent
        /// Tervin uses there, and saying so is the whole of what can be said.
        impl tervin_core::platform::Biometrics for Device {
            fn availability(&self) -> Availability {
                availability()
            }

            fn confirm(&self, _reason: &str) -> Verdict {
                Verdict::Unavailable(WHY.to_string())
            }
        }
    }
}

/// "Open in Tervin", in the Services submenu.
///
/// Slice 18.5b, and the smallest module in this file that does anything — on purpose.
/// Everything a Service is allowed to open was already decided by
/// [`crate::commands::navigation_for`], which is what a `tervin://project/…` link goes
/// through. What is here is the two things macOS needs that cannot be written as a
/// declaration — an object to send a selector to, and a way to read the pasteboard the
/// folder arrives on — plus one pure function turning a folder into the link naming it.
///
/// **A Service is not a Finder context menu item, and the row beside it says so.** The
/// mockup's line reads *"Open in Tervin" in the Finder context menu and Services menu*.
/// What an unsigned bundle can actually put there is the entry in the right-click
/// **Services submenu**, in any application's own Services menu, and in System Settings ›
/// Keyboard › Keyboard Shortcuts › Services, where it can be given a chord. A top-level
/// item in Finder's own context menu is a Finder Sync app extension, and an extension has
/// to be code-signed with the application hosting it; Tervin is unsigned by decision, and
/// SECURITY.md carries the reasoning. The difference is one submenu deep, which is
/// exactly the size of overclaim the honesty rule exists to catch, so `finder_services`
/// is `Partial` and its note names both.
///
/// **The link is the seam.** Nothing here calls into the workspace. [`requested`] builds
/// the `tervin://project/…` link that names the folder and the caller hands it to the
/// same `crate::open_link` a real link goes to, so a Service inherits every refusal the
/// scheme has — a path outside the open project and the home directory, a symlink that
/// leaves them, something that is not a directory, a `..`, a control character — instead
/// of being a second route with answers of its own. The Service gains Tervin nothing
/// except a way to say one of the two sentences a link can say, with the mouse.
pub mod services {
    use std::path::{Path, PathBuf};

    /// The words on the entry, which `crates/tervin-app/Info.plist` carries too.
    ///
    /// Written here as well so `tests/url_scheme.rs` can hold the two against each
    /// other: a menu item declared in the bundle and unknown to this code is an entry
    /// that does nothing, which is the failure this whole module is arranged to avoid.
    pub const MENU_ITEM: &str = "Open in Tervin";

    /// The selector macOS sends, without its three arguments.
    ///
    /// `NSMessage` in the bundle is this string; the selector it forms is
    /// `openInTervin:userData:error:`, which is what `platform::Provider` implements. A
    /// disagreement between the two is a menu entry that raises `doesNotRecognizeSelector`
    /// rather than opening anything.
    pub const MESSAGE: &str = "openInTervin";

    /// The one thing the entry is offered for.
    ///
    /// `public.folder` is the UTI for a browsable directory, so macOS shows the entry
    /// when every selected item is one and shows nothing otherwise. A file type is
    /// deliberately not declared: [`crate::commands::Navigation`] has no variant naming a
    /// file, and opening the containing directory as a *project root* would be Tervin
    /// guessing at an intent on somebody's behalf. An entry that appeared beside a `.txt`
    /// and then did nothing would be the silent dead end `docs/DESIGN.md` rejects; no
    /// entry is the same fact told honestly.
    pub const SEND_FILE_TYPE: &str = "public.folder";

    /// What a Service invocation amounts to, before anything on disk is asked.
    ///
    /// Separate from the pasteboard for the reason [`crate::commands::LinkTarget`] is
    /// separate from `Navigation`: this half is decided by the paths alone and can be
    /// driven from a test, and the half after it belongs to the link parser that already
    /// exists.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Requested {
        /// One folder, named by the link that opens it.
        Open { link: String },
        /// Nothing Tervin acts on, and the sentence for the log.
        Nothing(String),
    }

    /// Decide what the folders on a Service's pasteboard ask for.
    ///
    /// One folder or none. A project root is singular — opening a project rebuilds the
    /// file index, the git surface, the Blocks list and the `.tervin/` reading against
    /// exactly one directory — so a selection of three would be two of them silently
    /// discarded and a third chosen by whatever order the pasteboard happened to be in.
    /// Refusing says which of the three Tervin would have had to guess at.
    pub fn requested(paths: &[PathBuf]) -> Requested {
        match paths {
            [] => Requested::Nothing(
                "a Services invocation carried no folder at all, so there was nothing to \
                 open"
                    .to_string(),
            ),
            [one] => match project_link(one) {
                Some(link) => Requested::Open { link },
                // Finder hands over absolute file urls, so this is not a case that
                // arrives from the menu; it is what stops a relative path from being
                // pasted onto the front of the link and read as a verb.
                None => Requested::Nothing(format!(
                    "a Services invocation named {}, which is not an absolute path",
                    one.display()
                )),
            },
            many => Requested::Nothing(format!(
                "a Services invocation named {} folders. \"{MENU_ITEM}\" opens one \
                 project, and Tervin will not choose which of them you meant",
                many.len()
            )),
        }
    }

    /// Every byte a link may carry unescaped.
    ///
    /// The unreserved set of RFC 3986, and `/`, which is the path separator the link
    /// keeps. Everything else is percent-encoded, including the three characters that
    /// would otherwise change what the link *means*: `%` starts an escape, `?` starts a
    /// query and `#` starts a fragment, and all three are legal in a macOS directory
    /// name.
    fn unescaped(byte: u8) -> bool {
        byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~' | b'/')
    }

    /// The `tervin://project/…` link naming `path`, or `None` if there is not one.
    ///
    /// The inverse of `commands::percent_decoded`, and written rather than reached for
    /// so that the one property that matters is visible: **an encoding mistake here
    /// cannot widen what a Service can open.** Containment is measured after the link
    /// has been decoded *and* canonicalised, against the open project and the home
    /// directory, so a byte left unescaped by accident produces either a refusal — `?`
    /// and `#` end the path early, a stray `%` is a malformed escape — or a different
    /// path inside the same two roots. Nothing it can do reaches outside them.
    ///
    /// Built from [`crate::commands::URL_SCHEME`] and the verb list rather than from a
    /// literal, so renaming either is a compile-time move rather than a Service that
    /// quietly starts producing links the parser refuses.
    fn project_link(path: &Path) -> Option<String> {
        use std::os::unix::ffi::OsStrExt;

        // The link's own leading `/` is the separator the verb is split on, so what it
        // can carry is an absolute path and nothing else. A relative one has no spelling
        // here rather than a wrong one.
        if !path.is_absolute() {
            return None;
        }

        const HEX: [u8; 16] = *b"0123456789ABCDEF";
        let mut link = format!(
            "{}://{}",
            crate::commands::URL_SCHEME,
            crate::commands::VERBS[0]
        );
        for byte in path.as_os_str().as_bytes() {
            if unescaped(*byte) {
                link.push(*byte as char);
            } else {
                link.push('%');
                link.push(HEX[(byte >> 4) as usize] as char);
                link.push(HEX[(byte & 0x0f) as usize] as char);
            }
        }
        Some(link)
    }

    /// Who is told which folders a Service was invoked on.
    ///
    /// A callback rather than a direct call into `commands`, for [`notify::Responder`]'s
    /// reason: nothing in this module should have to know what opening a project costs.
    /// It is invoked on the main thread, because that is where macOS delivers a service
    /// message, and must not block — `crate::open_link` is what puts the deciding on
    /// another thread.
    pub type Handler = std::sync::Arc<dyn Fn(Vec<PathBuf>) + Send + Sync + 'static>;

    /// What happened when Tervin tried to answer the Services menu.
    ///
    /// The same two cases as [`notify::Installed`] and deliberately its own type: they
    /// are answers to different questions, and one enum shared between them would make a
    /// reason written for one appear in the other's log line.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Installed {
        /// The provider is set, and the selector in `Info.plist` has something to reach.
        Ready,
        /// Nothing was installed, and the reason, in the language the rows use.
        NotAttempted(&'static str),
    }

    /// Why a development build never answers a Service.
    pub const NO_BUNDLE: &str =
        "This process has no application bundle, so macOS reads no `NSServices` for it \
         and offers no entry to send anywhere. The Services entry exists in the built \
         Tervin.app only.";

    /// Why a provider set from the wrong thread would not be set at all.
    ///
    /// Gated, where `NO_BUNDLE` above is not, and the asymmetry is the difference between
    /// the two strings rather than an oversight. `NO_BUNDLE` is the answer the
    /// non-macOS arm of `platform::install` gives, so it is read on every platform;
    /// this one is only ever returned from inside the macOS submodule, so off macOS it
    /// is a constant nothing can reach and `-D warnings` fails the build on it.
    ///
    /// Found by building on Linux for the first time, which is what that CI job is for.
    #[cfg(target_os = "macos")]
    const NOT_MAIN_THREAD: &str =
        "`NSApplication` is main-thread-only, so the services provider was not set. \
         Tervin installs it from `setup`, which runs on the main thread.";

    /// Answer the Services menu, or say why nothing will.
    ///
    /// Called once, from `setup`, and before the window has been anywhere: a service
    /// message can arrive as the launch that started the process, and a selector with no
    /// provider behind it is a menu entry that raises rather than opens.
    pub fn install(handler: Handler) -> Installed {
        platform::install(handler)
    }

    #[cfg(target_os = "macos")]
    mod platform {
        use super::{Handler, Installed, NOT_MAIN_THREAD, NO_BUNDLE};
        use objc2::rc::Retained;
        use objc2::runtime::{NSObject, NSObjectProtocol};
        use objc2::{define_class, msg_send, AnyThread, ClassType, DefinedClass, MainThreadMarker};
        use objc2_app_kit::{NSApplication, NSPasteboard};
        use objc2_foundation::{NSArray, NSBundle, NSString, NSURL};
        use std::path::PathBuf;

        /// Whether this process is something macOS will treat as an application.
        ///
        /// The same question, asked the same way and for the same reason, as
        /// `notify::platform::is_bundled`: `NSBundle.mainBundle` answers for a bare
        /// executable too, and only a real bundle has an `Info.plist` with an identifier
        /// in it. A `cargo test` binary is the ordinary `false`.
        fn is_bundled() -> bool {
            NSBundle::mainBundle().bundleIdentifier().is_some()
        }

        /// Every file url on `pasteboard`, as paths.
        ///
        /// `readObjectsForClasses:options:` rather than either pasteboard type by name,
        /// because it is the one call that covers both shapes a Service can arrive in:
        /// AppKit converts the older `NSFilenamesPboardType` a services declaration used
        /// to produce into `public.file-url` items on the way out, and a reader written
        /// against one of the two would work on some macOS versions and silently return
        /// nothing on the others. `services_read_both_pasteboard_shapes` drives a real
        /// `NSPasteboard` filled each way and is what holds that claim.
        ///
        /// `options` is `None` and the filtering is done here instead, so that a url
        /// which is not a file — a Service can be invoked by any application, not only
        /// Finder — is dropped by a line a reader can see rather than by a dictionary key.
        /// Turning it into a path is `NSURL`'s own job: a file url is percent-encoded,
        /// and hand-decoding one beside a decoder that already exists would be a second
        /// answer to the same question.
        pub(super) fn file_paths_on(pasteboard: &NSPasteboard) -> Vec<PathBuf> {
            let classes = NSArray::from_slice(&[NSURL::class()]);
            // SAFETY: the class array holds exactly `NSURL`, which conforms to
            // `NSPasteboardReading`, and no options dictionary is passed.
            let Some(read) = (unsafe { pasteboard.readObjectsForClasses_options(&classes, None) })
            else {
                return Vec::new();
            };

            read.to_vec()
                .iter()
                .filter_map(|object| object.downcast_ref::<NSURL>())
                .filter(|url| url.isFileURL())
                .filter_map(|url| url.path())
                .map(|path| PathBuf::from(path.to_string()))
                .collect()
        }

        define_class!(
            /// The object macOS sends `openInTervin:userData:error:` to.
            ///
            /// SAFETY:
            /// - `NSObject` imposes no subclassing requirements.
            /// - This type does not implement `Drop`; the one instance is leaked on
            ///   purpose (see `install`), so `dealloc` is never reached.
            #[unsafe(super(NSObject))]
            #[ivars = Handler]
            struct Provider;

            unsafe impl NSObjectProtocol for Provider {}

            impl Provider {
                #[unsafe(method(openInTervin:userData:error:))]
                fn open_in_tervin(
                    &self,
                    pasteboard: &NSPasteboard,
                    _user_data: *const NSString,
                    // Left as macOS handed it over, which is `nil`. Setting it is how a
                    // service provider reports a failure, and there is nothing to report
                    // at the point this returns: what a folder opens is decided off this
                    // thread, for the reason `crate::open_link` gives, and by then the
                    // out-parameter is long gone. A refusal is a line in `TERVIN_LOG`,
                    // exactly as a refused link is, and the capability row says so.
                    _error: *mut *mut NSString,
                ) {
                    (self.ivars())(file_paths_on(pasteboard));
                }
            }
        );

        pub fn install(handler: Handler) -> Installed {
            if !is_bundled() {
                return Installed::NotAttempted(NO_BUNDLE);
            }
            let Some(mtm) = MainThreadMarker::new() else {
                return Installed::NotAttempted(NOT_MAIN_THREAD);
            };

            let provider = Provider::alloc().set_ivars(handler);
            let provider: Retained<Provider> = unsafe { msg_send![super(provider), init] };
            // SAFETY: `Provider` implements the selector `Info.plist`'s `NSMessage`
            // names, with the three arguments the Services machinery sends.
            unsafe { NSApplication::sharedApplication(mtm).setServicesProvider(Some(&provider)) };
            // Leaked for the life of the process, as `notify::platform::install` leaks
            // the notification delegate and for the same reason: `install` is called once
            // from `setup`, there is nowhere to keep it that outlives every service
            // message, and AppKit does not document the property as strong. An object
            // that went away would leave the menu entry raising on the next click.
            std::mem::forget(provider);

            // `NSUpdateDynamicServices` is deliberately not called. It re-reads services
            // installed at *runtime* into `~/Library/Services`; Tervin's is declared in
            // its bundle, which LaunchServices reads when it registers the app, so the
            // call would buy nothing and would make every launch wait on a system-wide
            // rescan. What to do when a fresh build's entry has not appeared yet is
            // `pbs -flush`.
            Installed::Ready
        }

        #[cfg(test)]
        mod tests {
            use super::*;
            use objc2_app_kit::NSPasteboardType;
            use objc2_foundation::ns_string;

            /// One pasteboard test at a time.
            ///
            /// `pasteboardWithUniqueName` asks the login session's pasteboard server for
            /// a board, and a name it has handed out is reusable once the previous holder
            /// is released — which, with no autorelease pool around a `cargo test`
            /// thread, happens at a time neither test controls. Run together, the two
            /// below could be handed the same board, and the one asserting that a `https`
            /// url yields no path would read the *other* test's `/tmp` and fail while
            /// describing a defect that is not there. Serialised rather than made to
            /// retry, because a flaky test in a suite about honesty is the worst kind:
            /// it teaches people that a red run means nothing.
            fn one_at_a_time() -> std::sync::MutexGuard<'static, ()> {
                static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
                // A poisoned lock only means the other test panicked while holding it.
                // Each takes a fresh board, so there is no shared state to have been
                // corrupted.
                LOCK.lock().unwrap_or_else(|e| e.into_inner())
            }

            /// A real pasteboard of this process's own, emptied.
            ///
            /// The pasteboard belongs to the login session, so a suite run where there
            /// is no pasteboard server has none and every write below returns `false`.
            /// Both tests treat that as a skip rather than a failure, the way a missing
            /// `vim` is a skip in `terminal-core`.
            fn scratch() -> Retained<NSPasteboard> {
                let pasteboard = NSPasteboard::pasteboardWithUniqueName();
                pasteboard.clearContents();
                pasteboard
            }

            #[test]
            fn services_read_both_pasteboard_shapes() {
                let _guard = one_at_a_time();
                let pasteboard = scratch();

                // The modern shape: file url items, which is what a service declared
                // with `NSSendFileTypes` produces today.
                let url = NSURL::fileURLWithPath(ns_string!("/tmp"));
                let written = pasteboard.writeObjects(&NSArray::from_slice(&[
                    objc2::runtime::ProtocolObject::from_ref(&*url),
                ]));
                if !written {
                    // No pasteboard server answered. Nothing is claimed about a machine
                    // that has none.
                    return;
                }
                assert_eq!(
                    file_paths_on(&pasteboard),
                    vec![PathBuf::from("/tmp")],
                    "a file url on the pasteboard did not come back as a path, so a \
                     Services invocation would reach Tervin carrying nothing"
                );

                // The older shape, which services used to be handed and which AppKit
                // converts. If this ever stops being true the entry silently opens
                // nothing on the macOS versions that still send it.
                pasteboard.clearContents();
                let filenames: &NSPasteboardType = ns_string!("NSFilenamesPboardType");
                unsafe {
                    pasteboard.declareTypes_owner(&NSArray::from_slice(&[filenames]), None);
                    pasteboard.setPropertyList_forType(
                        &NSArray::from_slice(&[ns_string!("/tmp")]),
                        filenames,
                    );
                }
                assert_eq!(
                    file_paths_on(&pasteboard),
                    vec![PathBuf::from("/tmp")],
                    "a filenames pasteboard did not come back as a path"
                );
            }

            #[test]
            fn a_pasteboard_carrying_no_file_yields_no_path() {
                let _guard = one_at_a_time();
                let pasteboard = scratch();
                // A url that is not a file, which is what an application other than
                // Finder could put on a Service's pasteboard.
                let url = NSURL::URLWithString(ns_string!("https://example.com/"));
                let Some(url) = url else { return };
                if !pasteboard.writeObjects(&NSArray::from_slice(&[
                    objc2::runtime::ProtocolObject::from_ref(&*url),
                ])) {
                    return;
                }
                assert!(
                    file_paths_on(&pasteboard).is_empty(),
                    "a https url was read as a path, so a Service could name something \
                     that is not on this machine at all"
                );
            }
        }
    }

    /// The same two answers where nothing sends a service message.
    ///
    /// `NSServices` is a macOS declaration and `NSApplication` is a macOS class, so off
    /// the platform this is not "no provider was installed" but "there is nothing to
    /// install one with" — and the caller stays one shape rather than gaining a `cfg`
    /// around it.
    #[cfg(not(target_os = "macos"))]
    mod platform {
        use super::{Handler, Installed};

        pub fn install(_handler: Handler) -> Installed {
            Installed::NotAttempted(
                "The Services menu is macOS's. Nothing on this platform sends a service \
                 message, so no provider was installed.",
            )
        }
    }
}

/// AppleScript entry points: three commands' worth of surface, gated like the socket.
///
/// Slice 32.2, and the non-refused half of macOS scripting — Shortcuts.app stays a
/// stated absence because its extension must be code-signed, while a scripting
/// dictionary is a bundle declaration any app may make. `crates/tervin-app/Tervin.sdef`
/// declares exactly what this module answers: `new tab`, `run workflow`, and three
/// read-only properties (`pane count`, `project root`, `version`). Nothing else. There
/// is deliberately no `do script`, no `write text`, no property that is settable:
/// Terminal.app's `do script` is the verb this dictionary exists to not have, because a
/// script running commands in somebody's terminal is exactly what Tervin Rules gates
/// everywhere else.
///
/// **The same doors, not new ones.** `new tab` is handed to [`crate::ctl::open_tab`] —
/// the verb `tervin ctl` already serves — so the containment rule, the audit rows and
/// the "handed to the window" epistemics are one implementation. `run workflow` opens a
/// consent surface and runs nothing itself: `steprunner`'s consent is a surface listing
/// every line before any is sent, and a verb that submitted around it would be the one
/// dishonest form of this feature. Both act as `ActionContext::external`'s actor —
/// the audit reads `external tool “AppleScript”`, never the user, never an agent.
///
/// **What arriving proves.** An Apple event is delivered by macOS on behalf of any
/// process running as this user, so a command here proves what a socket connection
/// proves and no more. That is why neither verb does more than the socket's own
/// `open-tab` — and why the reply never claims more than what this process observed.
///
/// **The same switch, since slice 34.1d.** Both verbs are behind `ctl.enabled`, the
/// setting the Bridge toggle writes, and they ask it themselves: these handlers are
/// registered once during setup and macOS keeps delivering to them for the life of the
/// process, so a check at registration would answer a question the user can change
/// afterwards. Until 34.1d there was no check at all, which made `new tab` a second and
/// ungated door onto [`crate::ctl::open_tab`] while Settings said external control was
/// off. [`crate::scripting_new_tab`] and [`crate::scripting_run_workflow`] hold that
/// decision, out in `lib.rs` where a test binary can drive it.
///
/// **The three properties are not behind it, and that is a decision rather than an
/// omission.** They disclose and cannot act: `pane count` is how many panes are open,
/// `project root` is the path of the open project, `version` is the bundle's own
/// `CFBundleShortVersionString`. Each is a fact already available to any process running
/// as this user — the workspace database is a file it can open, a pane's working
/// directory is readable from the process table, and the version is read out of a
/// world-readable `Info.plist` — which is the argument `ctl.rs` writes for leaving
/// `read-block` ungated by the rules. Gating them would need a "no answer" each type can
/// express, and `pane count` is an `NSInteger` for which every value is a count:
/// answering `0` with the switch off would say there are no panes, which is the lie the
/// honesty rule exists to refuse, and returning `missing value` means boxing the number
/// in a Foundation class this crate deliberately does not build. So the switch covers
/// what a script can *do*, the Bridge copy says exactly that, and SECURITY.md carries
/// the sentence.
///
/// The wiring is [`crate::install_scripting`] in `lib.rs`; the split between this
/// module and `platform` is [`notify`]'s: everything that can be decided from a test
/// binary lives out here, and the Objective-C is behind the `cfg`.
/// `tests/scripting_dictionary.rs` holds the sdef, `Info.plist`, `tauri.conf.json` and
/// the constants below against each other, both directions.
pub mod scripting {
    use std::path::Path;
    use std::sync::Arc;

    /// The dictionary's file name, in the bundle's `Resources/`.
    ///
    /// Three places must spell it identically: `Info.plist`'s `OSAScriptingDefinition`
    /// (how macOS finds it), `tauri.conf.json`'s `bundle.resources` (how it gets into
    /// the bundle at all), and this constant (how the test holds the other two).
    pub const SDEF_FILE: &str = "Tervin.sdef";

    /// What this transport reports as the asking tool.
    ///
    /// The Apple event's sender is not read: it would be a second self-report, and
    /// pretending to know which script asked would be attribution Tervin cannot back.
    /// Naming the transport is what `tervin ctl` does for the same reason, and
    /// [`ActionContext::external`]'s frame keeps even this from reading as the user or
    /// an agent in the audit table.
    ///
    /// [`ActionContext::external`]: rules_engine::ActionContext::external
    pub const TOOL: &str = "AppleScript";

    /// The verb that opens a tab, spelled as the dictionary spells it.
    pub const VERB_NEW_TAB: &str = "new tab";
    /// The Objective-C class registered for [`VERB_NEW_TAB`]. The sdef's
    /// `cocoa class` attribute names it; a disagreement is a verb that compiles in
    /// Script Editor and fails at runtime with "the command could not be created".
    pub const CLASS_NEW_TAB: &str = "TervinNewTabCommand";
    /// The `cocoa key` the sdef gives `new tab`'s optional directory parameter, which
    /// is the key it arrives under in the command's evaluated arguments.
    pub const NEW_TAB_CWD_KEY: &str = "cwd";

    /// The verb that opens a workflow's consent surface, spelled as the dictionary
    /// spells it.
    pub const VERB_RUN_WORKFLOW: &str = "run workflow";
    /// The Objective-C class registered for [`VERB_RUN_WORKFLOW`].
    pub const CLASS_RUN_WORKFLOW: &str = "TervinRunWorkflowCommand";

    /// Every command the dictionary declares, paired with the class that answers it.
    ///
    /// The whole list, so `tests/scripting_dictionary.rs` can hold "the sdef declares
    /// exactly these" and "each of these is registered" as one claim in each direction
    /// — a verb in the sdef with no class is a script error at the user, and a class
    /// with no verb is dead code wearing a capability's name.
    pub const COMMANDS: [(&str, &str); 2] = [
        (VERB_NEW_TAB, CLASS_NEW_TAB),
        (VERB_RUN_WORKFLOW, CLASS_RUN_WORKFLOW),
    ];

    /// The three read-only properties, each with the KVC key the sdef's `cocoa key`
    /// names. The getters are added to the application object's own class at install
    /// time; a key listed here and never added is `osascript` raising
    /// `NSUnknownKeyScriptError` at the user.
    ///
    /// These answer whether or not external control is switched on, unlike the two
    /// verbs. The module doc above gives the argument in full; the short of it is that
    /// they disclose facts a process running as this user already has, and that the one
    /// returning a scalar has no value that means "no answer".
    pub const PROPERTIES: [(&str, &str); 3] = [
        ("pane count", KEY_PANE_COUNT),
        ("project root", KEY_PROJECT_ROOT),
        ("version", KEY_VERSION),
    ];
    pub const KEY_PANE_COUNT: &str = "tervinPaneCount";
    pub const KEY_PROJECT_ROOT: &str = "tervinProjectRoot";
    pub const KEY_VERSION: &str = "tervinVersion";

    /// The event `run workflow` hands to the window, carrying
    /// `{ "name": string, "path": string }` — the path relative to `.tervin/`, which
    /// is how the Workflows surface names its entries.
    ///
    /// Emitted only after the name resolved to exactly one committed workflow, so a
    /// listener has nothing left to decide about which. The listener landed with slice
    /// 32.2's other half and is `App.tsx`'s `setWorkflowsOpen(true, path)` and nothing
    /// else — the consent surface it opens lists every line before any is sent, and
    /// `ui/src/app.scripting.dom.test.tsx` drives this payload into it. What is still
    /// unproven by any test binary is the link before this one: whether an Apple event
    /// reaches the process at all, which needs a bundle and is unobserved.
    pub const RUN_WORKFLOW_EVENT: &str = "scripting://run-workflow";

    /// Open a tab, or say why not. `Ok` claims only "handed to the window" — the
    /// same epistemics as the socket's `open-tab` reply.
    ///
    /// Both take the event's sender as its audit token, `None` where the event carried none,
    /// for the access mode (spec 040 T031).
    pub type NewTab = Arc<
        dyn Fn(Option<&str>, Option<&crate::peer::AuditToken>) -> Result<(), String> + Send + Sync,
    >;
    /// Ask the window for a workflow's consent surface, or say why not. `Ok` carries
    /// the sentence the script gets back, which claims asking and never opening.
    pub type RunWorkflow =
        Arc<dyn Fn(&str, Option<&crate::peer::AuditToken>) -> Result<String, String> + Send + Sync>;

    /// Everything the handlers need, as closures for [`notify`]'s reason one module
    /// up: the Objective-C below can stay ignorant of `AppState`, and the deciding
    /// halves are functions a test can call without a bundle.
    ///
    /// [`notify`]: super::notify
    pub struct Deps {
        pub new_tab: NewTab,
        pub run_workflow: RunWorkflow,
        /// How many panes this window is holding right now.
        pub pane_count: Arc<dyn Fn() -> usize + Send + Sync>,
        /// The open project's root, as an absolute path.
        pub project_root: Arc<dyn Fn() -> String + Send + Sync>,
    }

    /// What happened when Tervin tried to answer its dictionary.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Installed {
        /// The command classes are registered and the property getters are in place.
        Ready,
        /// Nothing was installed, and the reason, in the language the rows use.
        NotAttempted(&'static str),
    }

    /// Register the handlers the dictionary names. Called once, from `setup`.
    ///
    /// `NotAttempted` is the ordinary case in development and in every test binary:
    /// `NSAppleScriptEnabled` lives in the bundle's `Info.plist`, so a process with no
    /// bundle is never sent an Apple event worth answering, and registering handlers
    /// for it would be claiming a surface that cannot be reached.
    pub fn install(deps: Deps) -> Installed {
        platform::install(deps)
    }

    /// One committed workflow, named the way the Workflows surface names it.
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct FoundWorkflow {
        pub name: String,
        /// Relative to `.tervin/`, exactly as the workflow listing's `path` field
        /// spells it — this is what a listener hands to the Workflows surface.
        pub path: String,
    }

    /// How many workflow names a refusal will list before summarising.
    ///
    /// The sentence goes back to `osascript` as one error string; eight names is
    /// enough to correct a typo against, and a `.tervin/` at the discovery cap would
    /// otherwise put hundreds of names into a dialog box.
    const NAMED_IN_A_REFUSAL: usize = 8;

    /// Resolve a workflow name against the project's real `.tervin/`, or say
    /// precisely why not.
    ///
    /// Exact match on the name the workflow gives itself, and refusal everywhere
    /// short of exactly one: no `.tervin/`, no such name, or two files claiming the
    /// same name — choosing between those would be Tervin deciding which commands the
    /// script meant, on the strength of directory order. Out here rather than behind
    /// the `cfg` so `tests/scripting_dictionary.rs` can drive it against a real
    /// temporary project.
    pub fn workflow_named(project_root: &Path, name: &str) -> Result<FoundWorkflow, String> {
        let asked = name.trim();
        if asked.is_empty() {
            return Err("A workflow is asked for by its name, and no name was given.".to_string());
        }

        let found = block_engine::workspace_dir::discover(project_root);
        if !found.present {
            return Err(
                "This project has no .tervin/ directory, so there is no workflow to ask \
                 for."
                    .to_string(),
            );
        }

        let relative = |path: &Path| {
            path.strip_prefix(&found.root)
                .unwrap_or(path)
                .display()
                .to_string()
        };

        let mut names = Vec::new();
        let mut matches = Vec::new();
        for entry in &found.entries {
            let block_engine::Document::Workflow(workflow) = &entry.document else {
                continue;
            };
            if workflow.name == asked {
                matches.push(FoundWorkflow {
                    name: workflow.name.clone(),
                    path: relative(&entry.path),
                });
            }
            names.push(workflow.name.clone());
        }

        match matches.len() {
            1 => Ok(matches.remove(0)),
            0 if names.is_empty() => Err(
                "This project's .tervin/ holds no workflows, so there is nothing to ask \
                 for."
                    .to_string(),
            ),
            0 => {
                let listed = names
                    .iter()
                    .take(NAMED_IN_A_REFUSAL)
                    .map(|n| format!("“{n}”"))
                    .collect::<Vec<_>>()
                    .join(", ");
                let rest = names.len().saturating_sub(NAMED_IN_A_REFUSAL);
                let and_more = if rest > 0 {
                    format!(" and {rest} more")
                } else {
                    String::new()
                };
                Err(format!(
                    "No workflow named “{asked}” in this project's .tervin/. It holds \
                     {listed}{and_more}."
                ))
            }
            found_twice => {
                let paths = matches
                    .iter()
                    .map(|m| m.path.as_str())
                    .collect::<Vec<_>>()
                    .join(", ");
                Err(format!(
                    "{found_twice} workflows in this project are named “{asked}” \
                     ({paths}), and Tervin will not choose between them. Rename one, or \
                     run it from the Workflows surface."
                ))
            }
        }
    }

    #[cfg(target_os = "macos")]
    mod platform {
        use super::{Deps, Installed};
        use objc2::rc::Retained;
        use objc2::runtime::{AnyClass, AnyObject, Sel};
        use objc2::{define_class, msg_send, sel, ClassType, MainThreadMarker};
        use objc2_app_kit::NSApplication;
        use objc2_foundation::{
            ns_string, NSAppleEventDescriptor, NSArgumentsWrongScriptError, NSBundle, NSInteger,
            NSScriptCommand, NSString,
        };
        use std::sync::OnceLock;

        /// Set once by [`install`], before any handler it enables can be reached: the
        /// getters are added to the application's class after this holds a value, and
        /// the command classes are registered with the runtime after that. A command
        /// object macOS builds can therefore never observe the empty state — the
        /// fallback arms below exist because the type cannot prove that, not because
        /// the case occurs.
        static DEPS: OnceLock<Deps> = OnceLock::new();

        /// A script error number of Tervin's own, for a request that was understood
        /// and refused. Cocoa reserves 0–10 (`NSNoScriptError`…) for the machinery's
        /// failures; using one of those for a policy refusal would make "outside the
        /// open project" read as "the command was malformed" in a caller's error
        /// handler.
        const REFUSED: NSInteger = 1000;

        /// Whether this process is something macOS will treat as an application —
        /// the same question `notify::platform::is_bundled` asks, for the same
        /// reason: only a real bundle has an `Info.plist`, and only that plist's
        /// `NSAppleScriptEnabled` makes an Apple event arrive here at all.
        fn is_bundled() -> bool {
            NSBundle::mainBundle().bundleIdentifier().is_some()
        }

        /// `keySenderAuditTokenAttr`, `'tokn'`: the sender's audit token, which the kernel
        /// stamped on the event when it was sent.
        const SENDER_AUDIT_TOKEN: u32 = u32::from_be_bytes(*b"tokn");

        /// The audit token of the process that sent the command's event, or `None` where the
        /// event carried none of the right size.
        fn sender(command: &NSScriptCommand) -> Option<crate::peer::AuditToken> {
            let event = command.appleEvent()?;
            // SAFETY: `attributeDescriptorForKeyword:` takes an `AEKeyword` (a `u32`) and
            // returns a descriptor or nil.
            let attribute: Option<Retained<NSAppleEventDescriptor>> =
                unsafe { msg_send![&*event, attributeDescriptorForKeyword: SENDER_AUDIT_TOKEN] };
            let bytes: [u8; 32] = attribute?.data().to_vec().try_into().ok()?;
            Some(std::array::from_fn(|i| {
                u32::from_ne_bytes([
                    bytes[4 * i],
                    bytes[4 * i + 1],
                    bytes[4 * i + 2],
                    bytes[4 * i + 3],
                ])
            }))
        }

        /// Refuse the current command, with the number that says which kind of no.
        ///
        /// Setting the error string is the whole of the mechanism: `osascript` prints
        /// it and exits non-zero, which is the stated refusal this surface owes — a
        /// verb that swallowed its reason would be the silent dead end the design
        /// rules reject, worn by a script instead of a control.
        fn refuse(command: &NSScriptCommand, number: NSInteger, reason: &str) {
            command.setScriptErrorNumber(number);
            command.setScriptErrorString(Some(&NSString::from_str(reason)));
        }

        define_class!(
            /// The object Cocoa scripting builds when `new tab` arrives.
            ///
            /// SAFETY:
            /// - `NSScriptCommand` imposes no subclassing requirements.
            /// - No ivars and no `Drop`, deliberately: instances are allocated and
            ///   initialised by the scripting machinery, which never runs
            ///   `set_ivars`, so state lives in [`DEPS`] instead.
            #[unsafe(super(NSScriptCommand))]
            #[name = "TervinNewTabCommand"]
            struct NewTabCommand;

            impl NewTabCommand {
                #[unsafe(method_id(performDefaultImplementation))]
                fn perform(&self) -> Option<Retained<AnyObject>> {
                    // A delegation, because the macro converts only the method's tail
                    // expression to Cocoa's return convention: an early `return` inside
                    // this body would hand the runtime an unconverted value, so the
                    // returns live in a plain method where `return` means `return`.
                    self.answer()
                }
            }
        );

        impl NewTabCommand {
            fn answer(&self) -> Option<Retained<AnyObject>> {
                let Some(deps) = DEPS.get() else {
                    refuse(self, REFUSED, "Tervin is still starting.");
                    return None;
                };

                // Coerced to text by the sdef's own type before it gets here, so
                // the downcast failing means a raw Apple event bypassed the
                // terminology — refused as malformed, not guessed at.
                let cwd = match self
                    .evaluatedArguments()
                    .and_then(|args| args.objectForKey(ns_string!("cwd")))
                {
                    None => None,
                    Some(any) => match any.downcast::<NSString>() {
                        Ok(text) => Some(text.to_string()),
                        Err(_) => {
                            refuse(
                                self,
                                NSArgumentsWrongScriptError,
                                "The directory must be text.",
                            );
                            return None;
                        }
                    },
                };

                if let Err(reason) = (deps.new_tab)(cwd.as_deref(), sender(self).as_ref()) {
                    refuse(self, REFUSED, &reason);
                }
                None
            }
        }

        define_class!(
            /// The object Cocoa scripting builds when `run workflow` arrives.
            ///
            /// SAFETY: as `NewTabCommand`'s.
            #[unsafe(super(NSScriptCommand))]
            #[name = "TervinRunWorkflowCommand"]
            struct RunWorkflowCommand;

            impl RunWorkflowCommand {
                #[unsafe(method_id(performDefaultImplementation))]
                fn perform(&self) -> Option<Retained<AnyObject>> {
                    // A delegation, for `NewTabCommand::answer`'s reason.
                    self.answer()
                }
            }
        );

        impl RunWorkflowCommand {
            fn answer(&self) -> Option<Retained<AnyObject>> {
                let Some(deps) = DEPS.get() else {
                    refuse(self, REFUSED, "Tervin is still starting.");
                    return None;
                };

                let name = match self.directParameter().map(|any| any.downcast::<NSString>()) {
                    Some(Ok(text)) => text.to_string(),
                    Some(Err(_)) | None => {
                        refuse(
                            self,
                            NSArgumentsWrongScriptError,
                            "A workflow is asked for by its name, as text.",
                        );
                        return None;
                    }
                };

                match (deps.run_workflow)(&name, sender(self).as_ref()) {
                    // The sentence says what was done — asked, not opened — and
                    // it is the command's result so the script can read it back.
                    Ok(sentence) => Some(Retained::into_super(Retained::into_super(
                        NSString::from_str(&sentence),
                    ))),
                    Err(reason) => {
                        refuse(self, REFUSED, &reason);
                        None
                    }
                }
            }
        }

        /// `tervinPaneCount`, on the application object.
        extern "C-unwind" fn pane_count(_this: *mut AnyObject, _cmd: Sel) -> NSInteger {
            let Some(deps) = DEPS.get() else { return 0 };
            // A count past what NSInteger holds cannot occur — it would be one pane
            // per few bytes of address space — but a wrapped negative would be a lie
            // where a clamp is merely conservative.
            NSInteger::try_from((deps.pane_count)()).unwrap_or(NSInteger::MAX)
        }

        /// `tervinProjectRoot`, on the application object.
        extern "C-unwind" fn project_root(_this: *mut AnyObject, _cmd: Sel) -> *mut NSString {
            let root = match DEPS.get() {
                Some(deps) => (deps.project_root)(),
                None => String::new(),
            };
            Retained::autorelease_return(NSString::from_str(&root))
        }

        /// `tervinVersion`, on the application object.
        ///
        /// Read from the bundle rather than compiled in, because the question a
        /// script is asking is "which Tervin is this" and `CFBundleShortVersionString`
        /// is the answer everything else on the machine — Finder, the updater, About —
        /// already gives. Nil when there is no bundle, which AppleScript reads as
        /// `missing value`: the honest answer from a process that has no version to
        /// its name.
        extern "C-unwind" fn version(_this: *mut AnyObject, _cmd: Sel) -> *mut NSString {
            match NSBundle::mainBundle()
                .objectForInfoDictionaryKey(ns_string!("CFBundleShortVersionString"))
                .and_then(|any| any.downcast::<NSString>().ok())
            {
                Some(version) => Retained::autorelease_return(version),
                None => std::ptr::null_mut(),
            }
        }

        /// Add one KVC getter to the application object's own class.
        ///
        /// The *runtime* class of the shared application rather than `NSApplication`
        /// itself, because Tauri's event loop subclasses it — and plain key-value
        /// coding walks the class the object actually has. Adding a method is enough:
        /// `NSApplication` forwards scripting keys it does not handle to ordinary
        /// KVC, which finds a zero-argument method by the key's own name.
        ///
        /// # Safety
        /// `imp` must be a function whose ABI matches `types` — both are written
        /// beside each other at the two call sites below.
        unsafe fn add_getter(
            class: &AnyClass,
            selector: Sel,
            imp: objc2::runtime::Imp,
            types: &core::ffi::CStr,
        ) -> bool {
            objc2::ffi::class_addMethod(
                class as *const AnyClass as *mut AnyClass,
                selector,
                imp,
                types.as_ptr(),
            )
            .as_bool()
        }

        pub(super) fn install(deps: Deps) -> Installed {
            if !is_bundled() {
                return Installed::NotAttempted(
                    "no application bundle, so `NSAppleScriptEnabled` is declared \
                     nowhere and no Apple event will arrive to answer",
                );
            }
            let Some(mtm) = MainThreadMarker::new() else {
                return Installed::NotAttempted(
                    "not on the main thread, which is where the application object \
                     lives",
                );
            };
            if DEPS.set(deps).is_err() {
                return Installed::NotAttempted(
                    "scripting handlers were already installed once in this process",
                );
            }

            // The getters first, then the command classes: DEPS is already set above,
            // so nothing macOS can now reach observes a half-built state.
            let app = NSApplication::sharedApplication(mtm);
            let object: &AnyObject = &app;
            let class = object.class();
            // Type encodings, written beside the functions they describe: `q@:` is
            // "returns NSInteger, takes self and _cmd", `@@:` is the same returning
            // an object. A wrong encoding is memory unsafety at the first `get`, not
            // a compile error, which is why the pairs live in one place.
            let added = unsafe {
                add_getter(
                    class,
                    sel!(tervinPaneCount),
                    std::mem::transmute::<
                        extern "C-unwind" fn(*mut AnyObject, Sel) -> NSInteger,
                        objc2::runtime::Imp,
                    >(pane_count),
                    c"q@:",
                ) && add_getter(
                    class,
                    sel!(tervinProjectRoot),
                    std::mem::transmute::<
                        extern "C-unwind" fn(*mut AnyObject, Sel) -> *mut NSString,
                        objc2::runtime::Imp,
                    >(project_root),
                    c"@@:",
                ) && add_getter(
                    class,
                    sel!(tervinVersion),
                    std::mem::transmute::<
                        extern "C-unwind" fn(*mut AnyObject, Sel) -> *mut NSString,
                        objc2::runtime::Imp,
                    >(version),
                    c"@@:",
                )
            };
            if !added {
                // `class_addMethod` refuses only when the selector already has an
                // implementation on this class — something else claimed a `tervin…`
                // key on the application. Answering through it would be answering
                // through code this module has never read.
                return Installed::NotAttempted(
                    "the application class already implements a tervin-prefixed \
                     scripting key, so the getters were not installed over it",
                );
            }

            // Registration is what makes the sdef's `cocoa class` names resolve:
            // `define_class!` registers with the runtime on first use, and the
            // scripting machinery looks the names up by string when a command
            // arrives. Touching each class here is that first use, at setup, before
            // any event can.
            let _ = NewTabCommand::class();
            let _ = RunWorkflowCommand::class();

            Installed::Ready
        }
    }

    #[cfg(not(target_os = "macos"))]
    mod platform {
        use super::{Deps, Installed};

        pub fn install(_deps: Deps) -> Installed {
            Installed::NotAttempted(
                "AppleScript is macOS's. Nothing on this platform sends an Apple \
                 event, so no handler was installed.",
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // ------------------------------------------------- spec 015: the notification matrix

    #[test]
    fn four_stored_booleans_migrate_into_the_desktop_column() {
        // The row a build before the matrix wrote: the desktop column, and no other.
        let stored = r#"{"longCommand":false,"approval":true,"threadEnd":false,"program":true}"#;
        let prefs: notify::NotificationPrefs = serde_json::from_str(stored).expect("the old row");
        assert!(!prefs.long_command && prefs.approval && !prefs.thread_end && prefs.program);
        assert_eq!(prefs.slack, notify::SlackCells::default());
    }

    #[test]
    fn a_missing_cell_reads_off() {
        let prefs: notify::NotificationPrefs =
            serde_json::from_str(r#"{"slack":{"approval":true}}"#).expect("a partial row");
        assert!(prefs.slack.approval);
        let notify::SlackCells {
            approval: _,
            run_failed,
            gate_refused,
            thread_end,
            long_command,
            include_command,
        } = prefs.slack;
        assert!(!(run_failed || gate_refused || thread_end || long_command || include_command));
        assert_eq!(
            notify::SlackCells::default(),
            serde_json::from_str("{}").expect("an empty column"),
            "a Slack cell nobody switched on is off"
        );
    }

    #[test]
    fn the_matrix_round_trips_through_notification_settings_save() {
        let mut prefs = notify::NotificationPrefs::default();
        prefs.slack.gate_refused = true;
        prefs.slack.include_command = true;
        let json = serde_json::to_value(prefs).expect("serialised");
        assert_eq!(json["slack"]["gateRefused"], true);
        assert_eq!(json["slack"]["includeCommand"], true);
        assert_eq!(json["slack"]["runFailed"], false);
        let back: notify::NotificationPrefs = serde_json::from_value(json).expect("read back");
        assert_eq!(back, prefs);
    }

    #[test]
    fn the_rows_this_build_shows_are_the_rows_for_the_platform_it_was_built_for() {
        // The one thing `#[cfg]` decides here. Everything else about the table is the
        // same source on every platform, which is why the rest of the claims can be
        // asserted from one machine.
        assert_eq!(macos_status(None).on_macos, cfg!(target_os = "macos"));
    }

    /// A `Partial` in this group is upgraded by an observation, and the note has to say
    /// nobody has made it. Slice 29.4 pointed each note at a written walk instead; the
    /// walk went with the checklist it lived in, so the absence is what a note owes the
    /// reader now. One that stops saying it has gone back to telling the owner only that
    /// somebody should observe something, somewhere.
    #[test]
    fn each_partly_notification_row_says_the_observation_has_not_been_made() {
        // Keyed by id rather than swept: the claim is about these three rows, and a
        // sweep for "some row says it" passes while two of them say nothing.
        for id in [
            "notify_approval",
            "notify_thread_end",
            "notify_long_command",
            "notify_password",
            "notify_program",
        ] {
            let status = status_on(Platform::Macos, None);
            let row = status
                .groups
                .iter()
                .flat_map(|g| g.rows.iter())
                .find(|r| r.id == id)
                .unwrap_or_else(|| panic!("the notification group has no row `{id}`"));
            let CapabilityLevel::Partial { note } = &row.level else {
                panic!(
                    "row `{id}` is no longer `Partial`, so this test's claim is stale: \
                     if the level moved on an observation, say so in whatever text the \
                     new level carries, or retire this row with the level"
                );
            };
            assert!(
                note.contains("Nobody has observed"),
                "row `{id}` does not say the observation that would upgrade it is \
                 missing: {note}"
            );
        }
    }

    /// The two identifiers Tervin did not choose, checked against the ones it did not
    /// choose them from.
    ///
    /// `notify::approval::action_for` is a pure function over strings so that it can be
    /// driven from a test binary, and two of the strings it matches on are macOS's own.
    /// Written out, they are a guess until something compares them with the framework's
    /// — and a wrong guess is invisible: the dismiss identifier would fall through to
    /// the unrecognised arm, which also ignores it, and the default one would stop
    /// bringing the window forward with nothing to say why.
    ///
    /// Reading the constants needs UserNotifications linked, which it is here, and not a
    /// bundle, which there is not. This is the one thing about the delegate that a test
    /// on this machine can actually check.
    #[cfg(target_os = "macos")]
    #[test]
    fn the_system_action_identifiers_are_the_ones_the_framework_names() {
        use objc2_user_notifications::{
            UNNotificationDefaultActionIdentifier, UNNotificationDismissActionIdentifier,
        };

        assert_eq!(
            unsafe { UNNotificationDefaultActionIdentifier.to_string() },
            notify::approval::SYSTEM_DEFAULT,
            "macOS's identifier for tapping the body of a banner is not the one \
             `action_for` matches on, so tapping one no longer brings Tervin forward"
        );
        assert_eq!(
            unsafe { UNNotificationDismissActionIdentifier.to_string() },
            notify::approval::SYSTEM_DISMISS,
            "macOS's identifier for dismissing a banner is not the one `action_for` \
             matches on, so a dismissal is no longer recognised as the non-decision it is"
        );
    }
}
