//! What the main app may tell a preview it opened, and what the preview says back.
//!
//! Spec 044 FR-002, FR-007 to FR-010, and the security design's D5, D9 and D10. A closed
//! list: a line that is not one of these kinds is refused and logged, never ignored, so a
//! kind added on one side and not the other is seen at once. Nothing here carries a cookie,
//! a stored value or a profile path, in either direction (FR-006).
//!
//! One JSON object a line over the inherited socket pair `drive.rs` makes. Pure: the reading,
//! the bounds and the secret-field test, with no window and no socket.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::Url;

/// A form field's worth of text and far below a pasted file (FR-007).
pub const MOST_TYPED_BYTES: usize = 4096;

/// Long enough to outlast a dev server's rebuild after a save, short enough not to hold an
/// agent's turn open on a page that will never say it (FR-008).
pub const LONGEST_WAIT: Duration = Duration::from_secs(30);

/// The answer goes into a model's context, so the same bound as `tervin mcp`'s (FR-009).
pub const MOST_ROWS: usize = crate::mcp_server::MOST_ROWS;

/// Page text handed over in one read, the rest counted (D5).
pub const MOST_PAGE_TEXT: usize = 64 * 1024;

/// An address longer than this is refused outright: past it an address is carrying
/// something other than a place (D3).
pub const LONGEST_ADDRESS: usize = 2048;

/// The session number a read the person attaches is sent under (spec 034 US3). No drive session
/// is numbered 0, and the preview answers only a read under it, whoever is driving.
pub const ATTACHED: u64 = 0;

/// What the app tells the preview. Each is about one session, and `generation` names the
/// document an action was addressed to.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Told {
    pub session: u64,
    /// Which message of the session this is, echoed in the reply, so an answer that comes
    /// after its asker gave up is never taken for the next one's.
    #[serde(default)]
    pub seq: u64,
    /// The document the action was addressed to, where it was addressed to one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub generation: Option<u64>,
    pub message: Message,
    /// When the app stops waiting for the answer, in milliseconds since the epoch. Past it the
    /// preview does not do a click or typing, so a "timed out" in the record means not done.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline_ms: Option<u64>,
}

/// The closed list (FR-002), and `driving`, which only the bar reads.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Message {
    Navigate {
        to: String,
    },
    Click {
        target: String,
    },
    Type {
        target: String,
        text: String,
    },
    WaitForText {
        text: String,
        seconds: u64,
    },
    Console,
    Network,
    Capture,
    /// A picture of the page handed back as PNG bytes, with no file written (spec 034 US3).
    Screenshot,
    /// The page's text, as its body renders it.
    Snapshot,
    /// Which document and address are shown now; nothing is done in the page.
    Document,
    /// The session ends: the window closes, so script the agent set going ends too (D9).
    Stop,
    /// Who the bar names, in Tervin's words; `None` once nobody is.
    Driving {
        by: Option<String>,
    },
    /// About the pane the page is drawn in (#1029). The person's, through the window: no session
    /// carries one, and it is the only kind an internet page's process reads.
    Pane {
        act: PaneAct,
    },
}

/// What the window asks of a page that is drawn in one of its panes.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "kebab-case", deny_unknown_fields)]
pub enum PaneAct {
    /// Be here, for [`PLACE_LEASE`]: left, bottom, width and height on the screen, as macOS
    /// counts them. `front` is while Tervin has the keyboard; otherwise directly above `over`,
    /// the number of Tervin's window.
    Place {
        frame: [f64; 4],
        over: i64,
        front: bool,
    },
    /// Off the screen, answered with [`Said::Off`] and the same mark once it is done.
    Away {
        mark: u64,
    },
    Back,
    Forward,
    Reload,
    /// Stop loading. Not [`Message::Stop`], which ends a session and the window with it.
    StopLoading,
    /// Take the keyboard.
    Keys,
}

/// How long a page stays on the screen after it was last told to be there. The window says so
/// every 400 ms, so this is three missed: a window that has hung, crashed or been reloaded leaves
/// no page behind for longer.
pub const PLACE_LEASE: Duration = Duration::from_millis(1500);

/// Who wrote what comes back. Only the page's word is ever handed on (FR-010).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Observer {
    Page,
}

/// What the preview says about one message. Tervin reports what it did, never what the page
/// did with it (FR-010).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "reply", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Reply {
    Dispatched,
    Refused {
        reason: String,
    },
    TimedOut,
    /// The text waited for is on the page now. Never the text itself (FR-008).
    Found,
    PageText {
        observer: Observer,
        untrusted_page_text: String,
        /// Bytes past [`MOST_PAGE_TEXT`] that were not handed over.
        left_out: usize,
    },
    PageRows {
        observer: Observer,
        rows: Vec<String>,
        /// Rows past [`MOST_ROWS`] that were not handed over.
        left_out: usize,
    },
    /// A picture of the page as the preview drew it, taken by the preview and written to
    /// `path`, a file only this user can read. What it shows is the page's.
    Picture {
        observer: Observer,
        path: String,
    },
    /// A picture of the page as the preview drew it, as base64 PNG, held in memory only.
    Png {
        observer: Observer,
        png_base64: String,
    },
    /// The address the web view shows, for the person to be shown what they are asked to attach.
    Shown {
        address: String,
    },
}

/// What the preview tells the app, one a line.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "said", rename_all = "kebab-case", deny_unknown_fields)]
pub enum Said {
    /// The page is loading and the window is up: the preview opened.
    Ready,
    /// The window could not be opened, and why; the process ends after saying it.
    Failed { reason: String },
    /// The answer to message `seq` of `session`, and the document shown when it was given,
    /// which an action on an element must name.
    Reply {
        session: u64,
        seq: u64,
        reply: Reply,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        document: Option<u64>,
    },
    /// The person pressed Stop in the preview's own bar.
    StoppedHere { session: u64 },
    /// What the bar above a page in a pane shows (#1029).
    Page(PageBar),
    /// The person pressed ⌘L or ⌘W in a page in a pane: the keyboard goes back to Tervin, and
    /// with the second the pane closes. Menu keys, which a page's script cannot press.
    Left { close: bool },
    /// A page in a pane was taken off the screen. Lines are read in order, so nothing it was told
    /// before that is still to come.
    Off { mark: u64 },
    /// The sites that have something in the profile this window keeps (#1038).
    Sites { sites: Vec<String> },
    /// The person pressed Forget everything in that window's bar, twice.
    ForgetAll,
    /// As that window went, what is in it could not be sealed.
    NotKept { why: String },
}

/// What Tervin says above a page in a pane. Nothing in it is the page's own words.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PageBar {
    /// The site and path on this machine, the host alone on the internet.
    pub at: String,
    /// What was refused last, or that the page did not come.
    pub note: Option<String>,
    pub loading: bool,
    pub back: bool,
    pub forward: bool,
    /// The keyboard is in the page.
    pub keys: bool,
}

/// Read one line from the app. Anything that is not one of the kinds above is refused, and
/// the preview logs the refusal.
pub fn read(line: &str) -> Result<Told, Reply> {
    let value = serde_json::from_str::<serde_json::Value>(line).unwrap_or_default();
    let message = &value["message"];
    let reason = match message["kind"].as_str() {
        // Serde ignores extra fields on unit variants.
        Some(
            "console" | "network" | "capture" | "screenshot" | "snapshot" | "document" | "stop",
        ) if message.as_object().is_some_and(|fields| fields.len() > 1) => {
            "unexpected message field".into()
        }
        Some(
            "navigate" | "click" | "type" | "wait-for-text" | "console" | "network" | "capture"
            | "screenshot" | "snapshot" | "document" | "stop" | "driving" | "pane",
        ) => {
            // Read the original so duplicate fields are still refused.
            if let Ok(told) = serde_json::from_str(line) {
                return Ok(told);
            }
            "invalid preview message".into()
        }
        Some(kind) => format!("unknown message kind `{kind}`"),
        None => "missing message kind".into(),
    };
    eprintln!("tervin preview: refused: {reason}");
    Err(Reply::Refused { reason })
}

/// Whether an action may go ahead in the document now shown, and within its bounds.
pub fn check(told: &Told, generation_now: u64) -> Result<(), Reply> {
    if matches!(told.message, Message::Click { .. } | Message::Type { .. }) {
        let generation = told.generation.ok_or_else(|| Reply::Refused {
            reason: "the action names no document".into(),
        })?;
        if generation != generation_now {
            return Err(Reply::Refused {
                reason: "the action names a stale document".into(),
            });
        }
    }
    match &told.message {
        Message::Type { text, .. } if text.len() > MOST_TYPED_BYTES => {
            return Err(Reply::Refused {
                reason: format!("typed text is longer than {MOST_TYPED_BYTES} bytes"),
            });
        }
        Message::Navigate { to } => {
            destination(to)?;
        }
        _ => {}
    }
    Ok(())
}

/// Whether `message` may be sent under [`ATTACHED`]: a read, which changes nothing in the page.
pub fn attachable(message: &Message) -> bool {
    matches!(
        message,
        Message::Console | Message::Snapshot | Message::Screenshot | Message::Document
    )
}

/// The page's text, at most [`MOST_PAGE_TEXT`] bytes cut on a character, saying how many were
/// left out (D5).
pub fn page_text(mut text: String) -> Reply {
    let mut kept = text.len().min(MOST_PAGE_TEXT);
    while !text.is_char_boundary(kept) {
        kept -= 1;
    }
    let left_out = text.len() - kept;
    text.truncate(kept);
    Reply::PageText {
        observer: Observer::Page,
        untrusted_page_text: text,
        left_out,
    }
}

/// Milliseconds since the epoch, as a deadline is carried.
pub fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

/// Whether an action carrying `deadline_ms` is too late to do now.
pub fn past(deadline_ms: Option<u64>) -> bool {
    deadline_ms.is_some_and(|deadline| now_ms() >= deadline)
}

/// What the preview says of a click or typing it did not do because the app had stopped waiting.
pub const TOO_LATE: &str = "Tervin had stopped waiting for it, so it was not done";

/// The address an agent asked for, or the sentence that refuses it.
pub fn destination(to: &str) -> Result<Url, Reply> {
    if to.len() > LONGEST_ADDRESS {
        return Err(Reply::Refused {
            reason: format!("the address is longer than {LONGEST_ADDRESS} bytes"),
        });
    }
    // The address bar trims its input and also accepts a host without a scheme.
    let typed = to.trim();
    let has_user = |url: Url| !url.username().is_empty() || url.password().is_some();
    if Url::parse(typed).is_ok_and(has_user)
        || (!typed.contains("://") && Url::parse(&format!("http://{typed}")).is_ok_and(has_user))
    {
        return Err(Reply::Refused {
            reason: "an address with a user name in it is refused".into(),
        });
    }
    crate::preview::address(to).map_err(|reason| Reply::Refused { reason })
}

/// How long a `wait-for-text` may hold, whatever was asked.
pub fn wait(seconds: u64) -> Duration {
    Duration::from_secs(seconds).min(LONGEST_WAIT)
}

/// Whether a field declares itself secret: by `type="password"`, or by an `autocomplete`
/// token for a password or a one-time code. A field declared `type="text"` that holds a
/// secret is not caught, and `SECURITY.md` says so.
pub fn is_secret_field(declared_type: &str, autocomplete: &str) -> bool {
    declared_type.trim().eq_ignore_ascii_case("password")
        || autocomplete.split_whitespace().any(|token| {
            token.eq_ignore_ascii_case("current-password")
                || token.eq_ignore_ascii_case("new-password")
                || token.eq_ignore_ascii_case("one-time-code")
        })
}

/// At most [`MOST_ROWS`] rows, saying how many were left out.
pub fn rows(all: Vec<String>) -> Reply {
    let mut rows = all;
    // At most MOST_ROWS of them, and MOST_PAGE_TEXT bytes in all.
    let mut bytes = 0;
    let kept = rows
        .iter()
        .take(MOST_ROWS)
        .take_while(|row| {
            bytes += row.len();
            bytes <= MOST_PAGE_TEXT
        })
        .count();
    let left_out = rows.len() - kept;
    rows.truncate(kept);
    Reply::PageRows {
        observer: Observer::Page,
        rows,
        left_out,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_rows_stop_at_the_page_text_bound_and_say_how_many_were_left_out() {
        match rows(vec!["é".repeat(500); 100]) {
            Reply::PageRows { rows, left_out, .. } => {
                assert!(rows.iter().map(String::len).sum::<usize>() <= MOST_PAGE_TEXT);
                assert!(left_out > 0);
                assert_eq!(rows.len() + left_out, 100);
            }
            other => panic!("{other:?}"),
        }
    }

    fn refusal(reply: Reply) -> String {
        match reply {
            Reply::Refused { reason } => reason,
            other => panic!("not a refusal: {other:?}"),
        }
    }

    fn action(message: Message) -> Told {
        Told {
            deadline_ms: None,
            session: 1,
            seq: 1,
            generation: Some(3),
            message,
        }
    }

    #[test]
    fn an_unknown_message_kind_is_refused_and_logged() {
        let reason = refusal(
            read(r#"{"session":1,"message":{"kind":"set-cookie","name":"sid"}}"#).unwrap_err(),
        );
        assert!(reason.contains("set-cookie"), "{reason}");
        for line in [
            "",
            "not json",
            r#"{"session":1}"#,
            r#"{"session":1,"message":{"kind":"click"}}"#,
            r#"{"session":1,"message":{"kind":"stop"},"profile":"/tmp"}"#,
        ] {
            assert!(read(line).is_err(), "{line:?} was read");
        }
        let told =
            read(r##"{"session":7,"generation":2,"message":{"kind":"click","target":"#b"}}"##)
                .unwrap();
        assert_eq!(told.session, 7);
        assert_eq!(
            told.message,
            Message::Click {
                target: "#b".into()
            }
        );
    }

    /// Every kind, by an exhaustive match: a kind added without a line here does not compile.
    fn every_message() -> Vec<Message> {
        let all = vec![
            Message::Navigate {
                to: "http://localhost:3000/".into(),
            },
            Message::Click {
                target: "#b".into(),
            },
            Message::Type {
                target: "#i".into(),
                text: "a".into(),
            },
            Message::WaitForText {
                text: "Saved".into(),
                seconds: 3,
            },
            Message::Console,
            Message::Network,
            Message::Capture,
            Message::Screenshot,
            Message::Snapshot,
            Message::Document,
            Message::Stop,
            Message::Driving {
                by: Some("Claude Code".into()),
            },
            Message::Pane {
                act: PaneAct::Place {
                    frame: [1.0, 2.0, 3.0, 4.0],
                    over: 7,
                    front: true,
                },
            },
            Message::Pane {
                act: PaneAct::Away { mark: 1 },
            },
        ];
        for message in &all {
            match message {
                Message::Navigate { .. }
                | Message::Click { .. }
                | Message::Type { .. }
                | Message::WaitForText { .. }
                | Message::Console
                | Message::Network
                | Message::Capture
                | Message::Screenshot
                | Message::Snapshot
                | Message::Document
                | Message::Stop
                | Message::Driving { .. }
                | Message::Pane { .. } => {}
            }
        }
        all
    }

    fn every_said() -> Vec<Said> {
        let replies = vec![
            Reply::Dispatched,
            Reply::Refused {
                reason: "no".into(),
            },
            Reply::TimedOut,
            Reply::Found,
            Reply::PageText {
                observer: Observer::Page,
                untrusted_page_text: "hi".into(),
                left_out: 0,
            },
            Reply::PageRows {
                observer: Observer::Page,
                rows: vec!["GET /".into()],
                left_out: 0,
            },
            Reply::Picture {
                observer: Observer::Page,
                path: "/tmp/page.png".into(),
            },
            Reply::Png {
                observer: Observer::Page,
                png_base64: "iVBORw0KGgo=".into(),
            },
            Reply::Shown {
                address: "http://localhost:3000/".into(),
            },
        ];
        let mut all: Vec<Said> = replies
            .into_iter()
            .map(|reply| {
                match &reply {
                    Reply::Dispatched
                    | Reply::Refused { .. }
                    | Reply::TimedOut
                    | Reply::Found
                    | Reply::PageText { .. }
                    | Reply::PageRows { .. }
                    | Reply::Picture { .. }
                    | Reply::Png { .. }
                    | Reply::Shown { .. } => {}
                }
                Said::Reply {
                    session: 1,
                    seq: 1,
                    reply,
                    document: Some(2),
                }
            })
            .collect();
        all.push(Said::StoppedHere { session: 1 });
        all.push(Said::Ready);
        all.push(Said::Failed {
            reason: "no".into(),
        });
        all.push(Said::Page(PageBar {
            at: "localhost:3000/app".into(),
            note: Some("refused".into()),
            ..PageBar::default()
        }));
        all.push(Said::Left { close: true });
        all.push(Said::Off { mark: 1 });
        all.push(Said::Sites {
            sites: vec!["a.test".into()],
        });
        all.push(Said::ForgetAll);
        all.push(Said::NotKept { why: "no".into() });
        for said in &all {
            match said {
                Said::Ready
                | Said::Failed { .. }
                | Said::Reply { .. }
                | Said::StoppedHere { .. }
                | Said::Page(_)
                | Said::Left { .. }
                | Said::Off { .. }
                | Said::Sites { .. }
                | Said::ForgetAll
                | Said::NotKept { .. } => {}
            }
        }
        all
    }

    fn keys(value: &serde_json::Value, out: &mut Vec<String>) {
        match value {
            serde_json::Value::Object(map) => {
                for (key, inner) in map {
                    out.push(key.clone());
                    if let serde_json::Value::String(word) = inner {
                        out.push(word.clone());
                    }
                    keys(inner, out);
                }
            }
            serde_json::Value::Array(items) => items.iter().for_each(|i| keys(i, out)),
            _ => {}
        }
    }

    #[test]
    fn no_message_kind_carries_a_cookie_a_storage_value_or_a_profile_path() {
        let mut names = Vec::new();
        for message in every_message() {
            keys(&serde_json::to_value(action(message)).unwrap(), &mut names);
        }
        for said in every_said() {
            keys(&serde_json::to_value(said).unwrap(), &mut names);
        }
        // The kind names are among the words read: a `set-cookie` kind would be caught too.
        assert!(names.iter().any(|n| n == "wait-for-text"));
        for name in &names {
            let name = name.to_ascii_lowercase();
            for banned in [
                "cookie",
                "storage",
                "profile",
                "credential",
                "password",
                "session_id",
            ] {
                assert!(!name.contains(banned), "`{name}` names {banned}");
            }
        }
    }

    #[test]
    fn typed_text_over_4096_bytes_is_refused() {
        let typed = |text: String| {
            check(
                &action(Message::Type {
                    target: "#i".into(),
                    text,
                }),
                3,
            )
        };
        assert_eq!(typed("é".repeat(2048)), Ok(()));
        let reason = refusal(typed(format!("{}a", "é".repeat(2048))).unwrap_err());
        assert!(reason.contains("4096"), "{reason}");
    }

    #[test]
    fn a_field_declaring_password_current_password_new_password_or_one_time_code_is_refused() {
        assert!(is_secret_field("password", ""));
        assert!(is_secret_field("PASSWORD", ""));
        assert!(is_secret_field("text", "current-password"));
        assert!(is_secret_field("text", "section-login new-password"));
        assert!(is_secret_field("", "one-time-code"));
        assert!(is_secret_field("tel", "  ONE-TIME-CODE "));
        assert!(!is_secret_field("text", "username"));
        assert!(!is_secret_field("email", "email"));
        // The word inside another token is not the token.
        assert!(!is_secret_field("text", "not-a-password-hint"));
    }

    #[test]
    fn an_action_addressed_to_an_older_document_generation_is_stale() {
        let click = action(Message::Click {
            target: "#b".into(),
        });
        assert_eq!(check(&click, 3), Ok(()));
        let reason = refusal(check(&click, 4).unwrap_err());
        assert!(reason.contains("stale"), "{reason}");
        // An action on an element with no document named is refused, not taken as current.
        let unaddressed = Told {
            deadline_ms: None,
            generation: None,
            ..click
        };
        assert!(check(&unaddressed, 0).is_err());
        // What addresses no element needs no generation.
        let stop = Told {
            deadline_ms: None,
            session: 1,
            seq: 2,
            generation: None,
            message: Message::Stop,
        };
        assert_eq!(check(&stop, 9), Ok(()));
    }

    #[test]
    fn a_summary_over_100_rows_keeps_100_and_says_how_many_were_left_out() {
        let all: Vec<String> = (0..130).map(|n| format!("row {n}")).collect();
        match rows(all) {
            Reply::PageRows {
                observer,
                rows,
                left_out,
            } => {
                assert_eq!(observer, Observer::Page);
                assert_eq!(rows.len(), 100);
                assert_eq!(rows[0], "row 0");
                assert_eq!(left_out, 30);
            }
            other => panic!("{other:?}"),
        }
        match rows(vec!["one".into()]) {
            Reply::PageRows { rows, left_out, .. } => {
                assert_eq!((rows.len(), left_out), (1, 0));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_navigate_off_this_machine_is_refused_with_the_sentence_address_returns() {
        let sentence = crate::preview::address("https://example.com/").unwrap_err();
        assert_eq!(
            refusal(destination("https://example.com/").unwrap_err()),
            sentence
        );
        assert_eq!(
            destination("http://localhost:3000/next").map(|u| u.to_string()),
            Ok("http://localhost:3000/next".to_string())
        );
        // A user name, or an address that carries more than a place, is refused outright.
        assert!(destination("http://me:pw@localhost:3000/").is_err());
        let long = format!("http://localhost:3000/?q={}", "a".repeat(LONGEST_ADDRESS));
        assert!(destination(&long).is_err());
        // And it is checked again where the message is read.
        let navigate = action(Message::Navigate {
            to: "https://example.com/".into(),
        });
        assert_eq!(refusal(check(&navigate, 3).unwrap_err()), sentence);
    }

    #[test]
    fn a_read_the_person_attaches_is_sent_outside_any_session_and_only_a_read_may_be() {
        for message in every_message() {
            let reads = matches!(
                message,
                Message::Console | Message::Snapshot | Message::Screenshot | Message::Document
            );
            assert_eq!(attachable(&message), reads, "{message:?}");
        }
        let told = read(r#"{"session":0,"seq":3,"message":{"kind":"screenshot"}}"#).unwrap();
        assert_eq!(
            (told.session, told.message),
            (ATTACHED, Message::Screenshot)
        );
        for kind in ["snapshot", "document"] {
            let line = format!(r#"{{"session":0,"message":{{"kind":"{kind}","x":1}}}}"#);
            assert!(read(&line).is_err(), "{line} was read");
        }
    }

    #[test]
    fn page_text_past_64_kib_is_cut_on_a_character_and_says_how_much_was_left_out() {
        match page_text(format!("a{}", "é".repeat(MOST_PAGE_TEXT / 2))) {
            Reply::PageText {
                observer,
                untrusted_page_text,
                left_out,
            } => {
                assert_eq!(observer, Observer::Page);
                assert_eq!(untrusted_page_text.len(), MOST_PAGE_TEXT - 1);
                assert_eq!(untrusted_page_text.len() + left_out, MOST_PAGE_TEXT + 1);
            }
            other => panic!("{other:?}"),
        }
        assert_eq!(
            page_text("short".into()),
            Reply::PageText {
                observer: Observer::Page,
                untrusted_page_text: "short".into(),
                left_out: 0,
            }
        );
    }

    #[test]
    fn wait_for_text_is_capped_at_30_seconds() {
        assert_eq!(wait(3), Duration::from_secs(3));
        assert_eq!(wait(30), LONGEST_WAIT);
        assert_eq!(wait(31), LONGEST_WAIT);
        assert_eq!(wait(u64::MAX), LONGEST_WAIT);
    }
}
