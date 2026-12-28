//! A program asks to read the clipboard, through OSC 52 (#1025).
//!
//! The person is asked each time, and the text stays in this process: the page gets a size, and
//! sends back a number and a yes or a no. So nothing in the page can hand over what it was not
//! asked about, and the reply is written here or not at all.
//!
//! A program writes these as fast as it can print. A slot is taken before anything else happens,
//! so a loop costs one lock and never a thread, a read of the clipboard or a row on screen.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine;
use parking_lot::Mutex;
use serde::Serialize;
use tauri::{Emitter, Manager};
use tervin_core::{BlockId, PaneId};

use crate::commands::{blocking, CommandError, Result, LOCAL_HOST};
use crate::state::AppState;

/// The hosts whose programs may ask at all. Not the row for writes: being let write says nothing
/// about being let read.
pub const HOSTS_KEY: &str = "clipboardReadHosts";

const ASKED_EVENT: &str = "clipboard://read-asked";
const ENDED_EVENT: &str = "clipboard://read-ended";
const REFUSED_EVENT: &str = "clipboard://read-refused";

/// Long enough to read one sentence and look at the clipboard. A program waits seconds for this
/// reply, so one that comes later than this would be typed at something else.
const OPEN_FOR: Duration = Duration::from_secs(30);

/// How often a question looks whether its program is still there. A person who sees the command
/// end sees the question go with it.
const LOOK_EVERY: Duration = Duration::from_millis(250);

/// Questions on screen at once, over every pane: what is read at a glance at the window's foot.
const MOST_OPEN: usize = 3;

/// After a no, or a question nobody answered, the pane may not ask again for this long.
const QUIET_AFTER_NO: Duration = Duration::from_secs(60);

/// After a yes or a refusal of Tervin's own. Short, because the person may have just come back to
/// the window or allowed the host, and long enough that a loop is not a flicker.
const QUIET_AFTER_OWN: Duration = Duration::from_secs(2);

/// The most that is handed over. A pty takes a reply at the speed its program reads it, and text
/// over this is not something a person looks at a size and agrees to.
const MOST_BYTES: usize = 256 * 1024;

/// Why nothing was handed over.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Refusal {
    /// The pane's own window does not have the keyboard, so nobody is looking at the question.
    NotInFront,
    /// The quick terminal, or a pane tmux holds: no question of ours can stand beside it.
    NoPlaceToAsk,
    /// The pane is on a machine Tervin cannot name, so nobody can have allowed it.
    UnknownHost,
    HostNotAllowed,
    /// The pane's shell reports no command that asked, so a reply could reach another program.
    NoCommand,
    /// The sequence named a selection that is not one of OSC 52's.
    BadRequest,
    NoText,
    TooLarge,
    /// Nobody answered.
    TimedOut,
    /// The program that asked, or its pane, has gone.
    ProgramGone,
    ClipboardChanged,
}

/// What the clipboard holds. `change` is macOS's count, which moves with every copy.
#[derive(Clone, PartialEq, Eq)]
pub struct Board {
    pub change: isize,
    pub text: String,
}

/// What a program printed, and where it stood as it did.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Request {
    pub pane: PaneId,
    pub host: String,
    pub selection: String,
    pub block: Option<BlockId>,
}

/// One question, as it was asked.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asked {
    pub from: Request,
    pub change: isize,
    pub bytes: usize,
    /// A yes after this is no answer, whenever the question is taken away.
    pub until: Instant,
}

/// What holds a slot.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Slot {
    Looking,
    /// The host may not ask, and the person may let it.
    Offer,
    Question(Asked),
}

/// The questions open now, and the panes that have to be quiet.
#[derive(Default)]
pub struct Reads(Mutex<Table>);

#[derive(Default)]
struct Table {
    next: u64,
    open: HashMap<u64, (PaneId, Slot)>,
    quiet: HashMap<PaneId, Instant>,
}

impl Reads {
    /// Take a slot for `pane`, or nothing where it has one, is quiet, or there are enough.
    pub fn begin(&self, pane: &PaneId, now: Instant) -> Option<u64> {
        let mut table = self.0.lock();
        table.quiet.retain(|_, until| *until > now);
        let taken = table.open.values().any(|(one, _)| one == pane);
        if taken || table.quiet.contains_key(pane) || table.open.len() >= MOST_OPEN {
            return None;
        }
        table.next += 1;
        let id = table.next;
        table.open.insert(id, (pane.clone(), Slot::Looking));
        Some(id)
    }

    fn put(&self, id: u64, now: Slot) {
        if let Some((_, slot)) = self.0.lock().open.get_mut(&id) {
            *slot = now;
        }
    }

    /// Whether the question still waits for an answer.
    fn waits(&self, id: u64) -> bool {
        self.0.lock().open.contains_key(&id)
    }

    /// Close a question, and keep its pane quiet from now. Whoever gets `Some` is the only one
    /// who may act on it, so a yes and a time-out never both happen.
    fn end(&self, id: u64, quiet: Duration, now: Instant) -> Option<Slot> {
        let mut table = self.0.lock();
        let (pane, slot) = table.open.remove(&id)?;
        table.quiet.insert(pane, now + quiet);
        Some(slot)
    }
}

/// What a pane is now, as far as handing it the clipboard goes.
struct Standing {
    host: String,
    /// `None` at a prompt, where a reply would be typed at the shell.
    block: Option<BlockId>,
    window: String,
}

fn standing(state: &AppState, pane: &PaneId) -> Option<Standing> {
    let panes = state.panes.read();
    let pane = panes.get(pane)?;
    if pane.exited || pane.supervisor_lost.is_some() {
        return None;
    }
    Some(Standing {
        host: pane.builder.host().to_string(),
        block: pane.builder.command_id(),
        window: pane.window.clone(),
    })
}

/// Whether programs on `host` may ask. This machine's always may; a row that cannot be read
/// allows nobody.
fn may_ask(state: &AppState, host: &str) -> std::result::Result<(), Refusal> {
    if host == LOCAL_HOST {
        return Ok(());
    }
    if host.is_empty() {
        return Err(Refusal::UnknownHost);
    }
    let row = state.store.kv_get(HOSTS_KEY).ok().flatten();
    let hosts: Vec<String> = row
        .and_then(|json| serde_json::from_str(&json).ok())
        .unwrap_or_default();
    let named = hosts.iter().any(|one| one == host);
    named.then_some(()).ok_or(Refusal::HostNotAllowed)
}

/// OSC 52's own set, and no longer than all of it. It goes back into the pane as it came, so
/// nothing else may be in it. Empty is the sequence's default, the clipboard.
fn selection_is_known(selection: &str) -> bool {
    selection.len() <= 12
        && selection
            .bytes()
            .all(|b| matches!(b, b'c' | b'p' | b'q' | b's' | b'0'..=b'7'))
}

/// Whether the program that asked is, as far as Tervin can see, still the one that would read.
fn still_there(state: &AppState, from: &Request) -> bool {
    from.block.is_some()
        && standing(state, &from.pane)
            .is_some_and(|now| now.host == from.host && now.block == from.block)
}

/// Whether to put `from` to the person, and as what question.
pub fn ask(
    state: &AppState,
    from: &Request,
    in_front: impl Fn(&str) -> bool,
    board: impl FnOnce() -> Option<Board>,
) -> std::result::Result<Asked, Refusal> {
    let now = standing(state, &from.pane).ok_or(Refusal::ProgramGone)?;
    if !crate::window::is_workspace(&now.window) || state.tmux_cc.holds(from.pane.as_str()) {
        return Err(Refusal::NoPlaceToAsk);
    }
    if !in_front(&now.window) {
        return Err(Refusal::NotInFront);
    }
    if from.block.is_none() {
        return Err(Refusal::NoCommand);
    }
    may_ask(state, &from.host)?;
    if !selection_is_known(&from.selection) {
        return Err(Refusal::BadRequest);
    }
    // Last, so a request refused for anything above is no reason to look at the clipboard.
    let board = board().filter(|b| !b.text.is_empty());
    let board = board.ok_or(Refusal::NoText)?;
    if board.text.len() > MOST_BYTES {
        return Err(Refusal::TooLarge);
    }
    // Again, because the clipboard's owner can take its time.
    if !in_front(&now.window) {
        return Err(Refusal::NotInFront);
    }
    if !still_there(state, from) {
        return Err(Refusal::ProgramGone);
    }
    Ok(Asked {
        from: from.clone(),
        change: board.change,
        bytes: board.text.len(),
        until: Instant::now() + OPEN_FOR,
    })
}

/// The person said yes: write the clipboard to the pane, if it is all still what they said yes to.
///
/// Everything is read after the clipboard, which another application can be slow to give, and
/// with nothing else written to a pane in between. What stays open is the terminal's own queue: a
/// program that ends without reading leaves what was sent to it for the next reader, as it does
/// with a paste.
pub fn hand_over(
    state: &AppState,
    asked: &Asked,
    board: impl FnOnce() -> Option<Board>,
) -> std::result::Result<(), Refusal> {
    let from = &asked.from;
    let board = board().ok_or(Refusal::NoText)?;
    if board.change != asked.change || board.text.len() != asked.bytes {
        return Err(Refusal::ClipboardChanged);
    }
    let selection = if from.selection.is_empty() {
        "c"
    } else {
        &from.selection
    };
    let text = base64::engine::general_purpose::STANDARD.encode(board.text);
    let reply = format!("\x1b]52;{selection};{text}\x1b\\");

    let _order = state.pane_order();
    if Instant::now() > asked.until {
        return Err(Refusal::TimedOut);
    }
    may_ask(state, &from.host)?;
    // On its way to another window, what the pane is was read from older output (#980).
    if state.moves.is_held(&from.pane) || !still_there(state, from) {
        return Err(Refusal::ProgramGone);
    }
    state
        .terminals
        .write(&from.pane, reply.as_bytes())
        .map_err(|_| Refusal::ProgramGone)
}

/// A program asked. Called from the pane's own output, which it never holds up.
pub fn requested(state: &Arc<AppState>, app: &tauri::AppHandle, from: Request) {
    let Some(id) = state.clipboard_reads.begin(&from.pane, Instant::now()) else {
        return;
    };
    let (state, app) = (Arc::clone(state), app.clone());
    std::thread::spawn(move || {
        let reads = &state.clipboard_reads;
        let (pane, host) = (from.pane.as_str(), &from.host);
        let refused = |why: Refusal| {
            let said = serde_json::json!({ "paneId": pane, "host": host, "reason": why });
            let window = crate::window::owner_of(&state, &from.pane);
            let _ = app.emit_to(window, REFUSED_EVENT, said);
        };
        let in_front = |label: &str| {
            let window = app.get_webview_window(label);
            window.is_some_and(|w| w.is_focused().unwrap_or(false))
        };
        // An offer holds the slot as a question does, so one is as rare as the other.
        let (slot, bytes) = match ask(&state, &from, in_front, board) {
            Ok(asked) => (Slot::Question(asked.clone()), Some(asked.bytes)),
            Err(Refusal::HostNotAllowed) => (Slot::Offer, None),
            Err(why) => {
                reads.end(id, QUIET_AFTER_OWN, Instant::now());
                return refused(why);
            }
        };
        reads.put(id, slot);
        let said = serde_json::json!({ "id": id, "paneId": pane, "host": host, "bytes": bytes });
        let _ = app.emit_to(
            crate::window::owner_of(&state, &from.pane),
            ASKED_EVENT,
            said,
        );
        let until = Instant::now() + OPEN_FOR;
        let why = loop {
            std::thread::sleep(LOOK_EVERY);
            if !reads.waits(id) {
                return;
            }
            if !still_there(&state, &from) {
                break Refusal::ProgramGone;
            }
            if Instant::now() >= until {
                break Refusal::TimedOut;
            }
        };
        let quiet = match why {
            Refusal::TimedOut => QUIET_AFTER_NO,
            _ => QUIET_AFTER_OWN,
        };
        if reads.end(id, quiet, Instant::now()).is_some() {
            let _ = app.emit(ENDED_EVENT, serde_json::json!({ "id": id }));
            refused(why);
        }
    });
}

/// The person's answer to question `id`. An error is why a yes handed nothing over.
#[tauri::command]
pub async fn clipboard_read_answer(
    state: tauri::State<'_, Arc<AppState>>,
    window: tauri::Window,
    id: u64,
    allow: bool,
) -> Result<()> {
    let state = Arc::clone(&state);
    let from = window.label().to_string();
    // Off the main thread: the clipboard's owner can be another application, and slow.
    blocking(move || {
        answer(&state, &from, id, allow, board)
            .map_err(|why| CommandError::new("clipboard_read_answer", sentence(why)))
    })
    .await
}

/// The body of [`clipboard_read_answer`].
pub fn answer(
    state: &AppState,
    from: &str,
    id: u64,
    allow: bool,
    board: impl FnOnce() -> Option<Board>,
) -> std::result::Result<(), Refusal> {
    let quiet = if allow {
        QUIET_AFTER_OWN
    } else {
        QUIET_AFTER_NO
    };
    let slot = state.clipboard_reads.end(id, quiet, Instant::now());
    let asked = match slot {
        _ if !allow => return Ok(()),
        // The page has put the host on the list, and there is nothing to hand over yet.
        Some(Slot::Offer) => return Ok(()),
        Some(Slot::Question(asked)) => asked,
        Some(Slot::Looking) | None => return Err(Refusal::ProgramGone),
    };
    // Only the window the pane is in: any other was never shown this question.
    if standing(state, &asked.from.pane).is_none_or(|now| now.window != from) {
        return Err(Refusal::ProgramGone);
    }
    hand_over(state, &asked, board)
}

fn sentence(why: Refusal) -> &'static str {
    match why {
        Refusal::ClipboardChanged => {
            "The clipboard changed after the question, so nothing was handed over."
        }
        Refusal::HostNotAllowed | Refusal::UnknownHost => {
            "That host may not ask any more, so nothing was handed over."
        }
        Refusal::TimedOut => "The question was too old, so nothing was handed over.",
        Refusal::NoText => "The clipboard holds no text now, so nothing was handed over.",
        _ => "The program that asked has gone, so nothing was handed over.",
    }
}

/// The clipboard now, or `None` where it holds no text.
#[cfg(target_os = "macos")]
fn board() -> Option<Board> {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
    objc2::rc::autoreleasepool(|_| {
        let general = NSPasteboard::generalPasteboard();
        // The count on both sides of the text, or a copy made in between would be handed over as
        // the one that was asked about. Three goes, for an application that copies twice.
        (0..3).find_map(|_| {
            let change = general.changeCount();
            // SAFETY: an `extern` constant of AppKit's, which is loaded.
            let text = general.stringForType(unsafe { NSPasteboardTypeString })?;
            let text = text.to_string();
            (general.changeCount() == change).then_some(Board { change, text })
        })
    })
}

#[cfg(not(target_os = "macos"))]
fn board() -> Option<Board> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_that_asks_in_a_loop_gets_one_question() {
        let reads = Reads::default();
        let pane = PaneId::new();
        let now = Instant::now();
        let id = reads.begin(&pane, now).expect("the first is asked");
        assert!((0..1000).all(|_| reads.begin(&pane, now).is_none()));

        // A no holds for a minute, and a yes for the next one.
        reads.end(id, QUIET_AFTER_NO, now);
        assert_eq!(reads.begin(&pane, now + Duration::from_secs(59)), None);
        let again = reads.begin(&pane, now + Duration::from_secs(61));
        assert!(again.is_some());
    }

    #[test]
    fn many_panes_cannot_fill_the_window_with_questions() {
        let reads = Reads::default();
        let now = Instant::now();
        let asked: Vec<_> = (0..10)
            .filter_map(|_| reads.begin(&PaneId::new(), now))
            .collect();
        assert_eq!(asked.len(), MOST_OPEN);
        reads.end(asked[0], QUIET_AFTER_OWN, now);
        assert!(reads.begin(&PaneId::new(), now).is_some());
    }

    #[test]
    fn a_question_is_closed_once_whoever_closes_it() {
        let reads = Reads::default();
        let pane = PaneId::new();
        let id = reads.begin(&pane, Instant::now()).unwrap();
        reads.put(id, Slot::Offer);
        let ended = reads.end(id, QUIET_AFTER_NO, Instant::now());
        assert_eq!(ended, Some(Slot::Offer));
        assert_eq!(reads.end(id, QUIET_AFTER_NO, Instant::now()), None);
    }

    #[test]
    fn a_selection_that_could_carry_another_sequence_back_is_refused() {
        assert!(selection_is_known("") && selection_is_known("c") && selection_is_known("ps0"));
        for bad in ["c\x1b", "x", "c;", "ccccccccccccccccc", "c\n"] {
            assert!(!selection_is_known(bad), "{bad:?}");
        }
    }
}
