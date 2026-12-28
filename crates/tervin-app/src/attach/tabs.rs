//! The kept terminals in their tabs and splits, drawn in another terminal (#1031).
//!
//! Each pane that has been on screen here has a [`View`], and only its cells are written out, a
//! whole line of the screen at a time and only the lines that changed. What a pane prints cannot
//! reach this terminal as anything but text and styles.
//!
//! A pane has the size whoever asked last gave it. This asks when it draws one, sees within a
//! second when somebody else did, and gives back the size it found when it leaves.

use std::collections::{HashMap, HashSet};
use std::os::fd::AsRawFd;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use terminal_core::daemon::view::{Modes, View};
use terminal_core::process::{doing, ChildProcess};
use terminal_core::{ClientError, DaemonClient, PtyConfig, PtyEvent, Replay};
use tervin_core::PaneId;

use super::arrange::{self, Drawn, Place, Rect, Tab};
use super::keys::{self, Keys, Typed};
use super::{draw, put_back, size, take_terminal, wake, write_out, A_MOMENT, ENTER, LEAVING};
use crate::kept;

/// The alternate screen, no wrapping at the edge, and every paste bracketed.
const ENTER_TABS: &[u8] = b"\x1b[?1049h\x1b[?7l\x1b[?2004h\x1b[2J";
/// How often the supervisor is asked what each pane's size is and who watches it.
const LOOK: Duration = Duration::from_secs(1);
/// Sixty lines a second is what a display shows, and a slow line gets the newest screen only.
const FRAME: Duration = Duration::from_millis(16);
/// How long an Escape waits for the rest of a sequence. A terminal writes one in one piece.
const REST_OF_A_KEY: Duration = Duration::from_millis(30);
/// A library terminal is not made larger (`terminal-core`'s `MAX_SIDE`).
const LONGEST_SIDE: u16 = 1_000;
/// What a pane was before is drawn within this, or it is shown as it comes.
const REPLAYED: Duration = Duration::from_secs(2);
/// Answers waiting for one pane. A program asks a handful of questions, not thousands.
const MOST_ANSWERS: usize = 16 * 1024;
/// What marks a pane as inside another program's terminal, which a new one here is not.
const NOT_OURS: [&str; 3] = ["TMUX", "TMUX_PANE", "STY"];

const KEYS: &str = "c new tab  n p 1-9 go to a tab  % \" split  arrows o go to a pane  z zoom  \
                    x & close  d leave";

/// A pane that is being drawn, or was.
struct Live {
    view: View,
    /// Past its replay, whose questions were answered long ago.
    live: bool,
    /// Something changed since it was last drawn.
    fresh: bool,
    answers: Vec<u8>,
}

#[derive(Default)]
struct Shared {
    panes: Mutex<HashMap<String, Live>>,
    ended: Mutex<Vec<(String, Option<i32>)>>,
    lost: AtomicBool,
}

enum End {
    Left,
    Lost,
    AllEnded,
}

/// The terminals a question is about.
struct Asking {
    ids: Vec<String>,
    /// It is on the screen. A key typed before that is no answer to it.
    shown: bool,
}

struct Room {
    client: Arc<DaemonClient>,
    socket: PathBuf,
    shared: Arc<Shared>,
    prefix: u8,
    tabs: Vec<Tab>,
    at: usize,
    names: HashMap<String, String>,
    size: (u16, u16),
    drawn: Drawn,
    /// The size each attached pane has.
    sizes: HashMap<String, (u16, u16)>,
    /// The size each has to be given back, which is what somebody else last gave it.
    before: HashMap<String, (u16, u16)>,
    watchers: HashMap<String, u32>,
    children: HashMap<String, ChildProcess>,
    /// Each drawn pane's lines, and the screen as it was last written.
    lines: HashMap<String, Vec<String>>,
    screen: Vec<String>,
    foot: String,
    /// Said in the bottom line until the next key.
    note: Option<String>,
    asking: Option<Asking>,
    /// The pane the paste that is being read goes to, and whether it was given the brackets.
    paste: Option<(String, bool)>,
}

pub fn run(prefix: Option<&str>) -> Result<(), String> {
    let given = match prefix {
        Some(key) => Some(keys::byte_of(key).ok_or_else(|| {
            format!("`{key}` cannot be the prefix. Write it as ctrl+a, C-a or one sign such as `")
        })?),
        None => None,
    };
    let socket = crate::state::daemon_socket();
    let kept = kept::list(&socket)?;
    if kept.is_empty() || kept.iter().any(|one| !one.showable) {
        return super::list();
    }
    let client = DaemonClient::connect(&socket).map_err(|e| e.to_string())?;

    let db = tervin_core::paths::workspace_db();
    let named: Vec<(String, String)> = kept
        .iter()
        .map(|one| (one.pane_id.clone(), one.name()))
        .collect();
    let ids: HashSet<String> = named.iter().map(|(id, _)| id.clone()).collect();
    let mut notes = Vec::new();
    let saved = arrange::saved(&db, &ids).unwrap_or_else(|why| {
        notes.push(format!("{why}, so each terminal is a tab"));
        Vec::new()
    });
    let places = arrange::places(&arrange::places_file());
    let (tabs, unnamed) = arrange::arranged(saved, &places, &named);
    if notes.is_empty() && unnamed > 0 {
        notes.push(match unnamed {
            1 => "1 terminal is in no tab Tervin saved, and is a tab here".to_string(),
            n => format!("{n} terminals are in no tab Tervin saved, and are tabs here"),
        });
    }
    let prefix = given.unwrap_or_else(|| {
        let (prefix, said) = keys::chosen(arrange::prefix_setting(&db).as_deref());
        notes.extend(said);
        prefix
    });
    notes.push(format!("{} ? lists the keys", keys::name_of(prefix)));

    let taken = take_terminal()?;
    draw(ENTER, false);
    draw(ENTER_TABS, true);
    let mut room = Room {
        client,
        socket,
        shared: Arc::default(),
        prefix,
        tabs,
        at: 0,
        names: named.into_iter().collect(),
        size: size().unwrap_or((80, 24)),
        drawn: Drawn::default(),
        sizes: HashMap::new(),
        before: HashMap::new(),
        watchers: HashMap::new(),
        children: HashMap::new(),
        lines: HashMap::new(),
        screen: Vec::new(),
        foot: String::new(),
        note: Some(notes.join(". ")),
        asking: None,
        paste: None,
    };
    let shared = Arc::clone(&room.shared);
    room.client.on_disconnect(Box::new(move |_| {
        shared.lost.store(true, Ordering::Release);
        wake(super::LOST);
    }));
    let end = room.carry(taken.woken.as_raw_fd());
    if !matches!(end, Ok(End::Lost)) {
        room.give_back_sizes();
    }
    put_back();
    let said = match end? {
        End::Lost => {
            return Err(
                "lost the process that holds these terminals. It cannot say whether they are \
                 still running"
                    .to_string(),
            )
        }
        End::AllEnded => format!(
            "tervin: {}. No terminal is left here\n",
            room.note.as_deref().unwrap_or("the last one ended")
        ),
        End::Left => match room.tabs.iter().map(|t| t.root.panes().len()).sum() {
            1 => "tervin: left 1 terminal, which goes on\n".to_string(),
            n => format!("tervin: left {n} terminals, which go on\n"),
        },
    };
    let deadline = Instant::now() + 5 * A_MOMENT;
    write_out(said.as_bytes(), || Instant::now() >= deadline);
    Ok(())
}

impl Room {
    fn carry(&mut self, woken: libc::c_int) -> Result<End, String> {
        let mut keys = Keys::new(self.prefix);
        let mut buffer = [0; 4096];
        let mut looked = Instant::now();
        let mut wrote: Option<Instant> = None;
        let mut read_at = Instant::now();
        self.look();
        self.lay_out();
        loop {
            if self.shared.lost.load(Ordering::Acquire) {
                return Ok(End::Lost);
            }
            if LEAVING.load(Ordering::Acquire) {
                return Ok(End::Left);
            }
            self.hear_ends();
            if let Some(now) = size().filter(|now| *now != self.size) {
                self.size = now;
                self.lay_out();
            }
            self.answer();
            if looked.elapsed() >= LOOK {
                self.look();
                looked = Instant::now();
            }
            if self.tabs.is_empty() {
                return Ok(End::AllEnded);
            }
            let mut wait = LOOK.saturating_sub(looked.elapsed());
            match wrote.map(|at| FRAME.saturating_sub(at.elapsed())) {
                Some(rest) if !rest.is_zero() => wait = wait.min(rest),
                _ => {
                    if self.show() {
                        wrote = Some(Instant::now());
                    }
                }
            }
            if keys.holds() {
                wait = wait.min(REST_OF_A_KEY.saturating_sub(read_at.elapsed()));
            }

            let mut ready = [libc::STDIN_FILENO, woken].map(|fd| libc::pollfd {
                fd,
                events: libc::POLLIN,
                revents: 0,
            });
            // Rounded up, or the last part of a millisecond would be spent asking again.
            let wait = libc::c_int::try_from(wait.as_micros().div_ceil(1_000)).unwrap_or(1_000);
            // SAFETY: an array of two `pollfd`, with its length.
            let answered = unsafe { libc::poll(ready.as_mut_ptr(), 2, wait) };
            if answered < 0 {
                let e = std::io::Error::last_os_error();
                if e.kind() == std::io::ErrorKind::Interrupted {
                    continue;
                }
                return Err(e.to_string());
            }
            if ready[1].revents != 0 {
                // What woke it is read from what it left behind: a full pipe drops a byte.
                // SAFETY: at most the buffer's length into the buffer.
                unsafe { libc::read(woken, buffer.as_mut_ptr().cast(), buffer.len()) };
            }
            let typed = if ready[0].revents != 0 {
                read_at = Instant::now();
                // SAFETY: at most the buffer's length into the buffer.
                let read = unsafe {
                    libc::read(libc::STDIN_FILENO, buffer.as_mut_ptr().cast(), buffer.len())
                };
                match usize::try_from(read) {
                    Ok(read) if read > 0 => keys.read(&buffer[..read]),
                    // The terminal went away.
                    _ => return Ok(End::Left),
                }
            } else if keys.holds() && read_at.elapsed() >= REST_OF_A_KEY {
                keys.flush()
            } else {
                Vec::new()
            };
            for one in typed {
                if self.typed(one) {
                    return Ok(End::Left);
                }
                if self.tabs.is_empty() {
                    return Ok(End::AllEnded);
                }
            }
        }
    }

    // --------------------------------------------------------------------- the panes

    /// Give every pane of the tab in front its part of the screen, and take hold of those that
    /// were not on screen before.
    fn lay_out(&mut self) {
        // A size somebody else set since the last look is theirs to get back.
        self.ask_what_is();
        while let Some(tab) = self.tabs.get(self.at) {
            self.drawn = arrange::drawn(tab, self.within());
            self.screen.clear();
            self.foot.clear();
            let mut gone = None;
            for (id, at) in self.drawn.panes.clone() {
                let want = asked(at);
                if !self.sizes.contains_key(&id) {
                    if let Err(why) = self.attach(&id, want) {
                        gone = Some((id, why));
                        break;
                    }
                } else if self.sizes[&id] != want {
                    if let Some(live) = self.shared.panes.lock().get_mut(&id) {
                        live.view.resize(want.0, want.1);
                    }
                    let _ = self
                        .client
                        .resize(&PaneId::from_external(id.clone()), want.0, want.1);
                    self.sizes.insert(id.clone(), want);
                }
                self.freshen(&id);
            }
            match gone {
                // Said by the loop, and never as an end.
                Some((_, ClientError::Disconnected(_) | ClientError::NoAnswer { .. })) => return,
                Some((id, why)) => {
                    let name = self.name(&id);
                    self.note = Some(format!("{name} cannot be shown: {why}"));
                    self.forget(&id);
                }
                None => return,
            }
        }
    }

    /// The screen without the bottom line.
    fn within(&self) -> Rect {
        Rect {
            x: 0,
            y: 0,
            cols: self.size.0,
            rows: self.size.1.saturating_sub(1).max(1),
        }
    }

    fn attach(&mut self, id: &str, want: (u16, u16)) -> Result<(), ClientError> {
        self.make_live(id, want, false);
        let shared = Arc::clone(&self.shared);
        let (replayed, is_replayed) = std::sync::mpsc::channel();
        let boundary = Box::new(move |replay: Replay| {
            let mut panes = shared.panes.lock();
            if let Some(live) = panes.get_mut(replay.pane_id.as_str()) {
                live.live = true;
                live.view.resize(replay.size.0, replay.size.1);
            }
            let _ = replayed.send(());
        });
        let pane = PaneId::from_external(id.to_string());
        let status = self
            .client
            .attach(&pane, Some(want), self.sink(), boundary)
            .inspect_err(|_| {
                self.shared.panes.lock().remove(id);
            })?;
        // The size it had, since the answer is made before the size is changed.
        if let Some(before) = status.size {
            self.before.insert(id.to_string(), before);
        }
        self.sizes.insert(id.to_string(), want);
        self.note_status(id, status.watchers, status.child);
        // Only then are its modes known, and how a paste is typed goes by them. One that has
        // ended sends no boundary and drops this.
        if status.alive {
            let _ = is_replayed.recv_timeout(REPLAYED);
        }
        Ok(())
    }

    fn make_live(&self, id: &str, (cols, rows): (u16, u16), live: bool) {
        let one = Live {
            view: View::new(cols, rows),
            live,
            fresh: true,
            answers: Vec::new(),
        };
        self.shared.panes.lock().insert(id.to_string(), one);
    }

    fn sink(&self) -> Arc<dyn Fn(PtyEvent) + Send + Sync> {
        let shared = Arc::clone(&self.shared);
        Arc::new(move |event| {
            match event {
                PtyEvent::Chunk(chunk) => {
                    let mut panes = shared.panes.lock();
                    let Some(live) = panes.get_mut(chunk.pane_id.as_str()) else {
                        return;
                    };
                    let answers = live.view.feed(&chunk.bytes);
                    if live.live && live.answers.len() + answers.len() <= MOST_ANSWERS {
                        live.answers.extend(answers);
                    }
                    live.fresh = true;
                }
                PtyEvent::Exited { pane_id, exit_code } => {
                    shared.ended.lock().push((pane_id.to_string(), exit_code));
                }
                PtyEvent::SecureInput { .. } => return,
            }
            wake(super::ENDED);
        })
    }

    fn note_status(&mut self, id: &str, watchers: Option<u32>, child: Option<ChildProcess>) {
        // Not known is somebody else: a question answered twice is typed at the program.
        self.watchers
            .insert(id.to_string(), watchers.unwrap_or(u32::MAX));
        if let Some(child) = child {
            self.children.insert(id.to_string(), child);
        }
    }

    /// Ask the supervisor what every terminal is like now, and which are running.
    fn ask_what_is(&mut self) -> Option<HashSet<String>> {
        // A connection that ended is told to the loop by its watcher.
        let all = self.client.list().ok()?;
        let mut running = HashSet::new();
        for status in all.into_iter().filter(|status| status.alive) {
            let id = status.pane_id.to_string();
            self.note_status(&id, status.watchers, status.child);
            if let (Some(now), Some(known)) = (status.size, self.sizes.get_mut(&id)) {
                if *known != now {
                    // Somebody else asked last. Theirs is the size it is given back, too.
                    *known = now;
                    self.before.insert(id.clone(), now);
                    if let Some(live) = self.shared.panes.lock().get_mut(&id) {
                        live.view.resize(now.0, now.1);
                        live.fresh = true;
                    }
                }
            }
            running.insert(id);
        }
        Some(running)
    }

    /// [`Self::ask_what_is`], and let go of what ended without being on screen here.
    fn look(&mut self) -> HashSet<String> {
        let Some(running) = self.ask_what_is() else {
            return HashSet::new();
        };
        // One that was on screen here says its end itself, with its status.
        let ended: Vec<String> = self
            .tabs
            .iter()
            .flat_map(|tab| tab.root.panes())
            .filter(|id| !running.contains(id) && !self.sizes.contains_key(id))
            .collect();
        for id in ended {
            self.note = Some(format!("{} ended", self.name(&id)));
            self.forget(&id);
            self.lay_out();
        }
        running
    }

    fn hear_ends(&mut self) {
        let ended = std::mem::take(&mut *self.shared.ended.lock());
        for (id, code) in ended {
            if !self.tabs.iter().any(|tab| tab.root.panes().contains(&id)) {
                continue;
            }
            let name = self.name(&id);
            self.note = Some(match code {
                Some(code) => format!("{name} ended with status {code}"),
                None => format!("{name} ended"),
            });
            self.forget(&id);
            self.lay_out();
        }
    }

    /// Take a terminal off the screen, and its tab with it if it was alone.
    fn forget(&mut self, id: &str) {
        if let Some(at) = self
            .tabs
            .iter()
            .position(|tab| tab.root.panes().iter().any(|pane| pane == id))
        {
            if !self.tabs[at].remove(id) {
                self.tabs.remove(at);
                if at < self.at || self.at >= self.tabs.len() {
                    self.at = self.at.saturating_sub(1);
                }
            }
        }
        // A question about closing was about what was there.
        self.asking = None;
        self.shared.panes.lock().remove(id);
        self.sizes.remove(id);
        self.before.remove(id);
        self.lines.remove(id);
    }

    /// What the programs asked their terminal, where nobody else is there to answer.
    fn answer(&mut self) {
        let waiting: Vec<(String, Vec<u8>)> = self
            .shared
            .panes
            .lock()
            .iter_mut()
            .filter(|(_, live)| !live.answers.is_empty())
            .map(|(id, live)| (id.clone(), std::mem::take(&mut live.answers)))
            .collect();
        // Asked now and not a second ago: a window that opened since answers by itself.
        if waiting.is_empty() || self.ask_what_is().is_none() {
            return;
        }
        for (id, answers) in waiting {
            if self.watchers.get(&id) == Some(&1) {
                let _ = self.client.write(&PaneId::from_external(id), &answers);
            }
        }
    }

    fn give_back_sizes(&mut self) {
        self.look();
        for (id, before) in &self.before {
            if self.sizes.get(id).is_some_and(|now| now != before) {
                let pane = PaneId::from_external(id.clone());
                let _ = self.client.resize(&pane, before.0, before.1);
            }
        }
        // Answered in its turn, so the sizes have been set before this hangs up.
        let _ = self.client.list();
    }

    fn name(&self, id: &str) -> String {
        self.names
            .get(id)
            .cloned()
            .unwrap_or_else(|| "a terminal".to_string())
    }

    // --------------------------------------------------------------------- what is typed

    /// Act on one thing typed. True to leave.
    fn typed(&mut self, typed: Typed) -> bool {
        // What a paste comes to is said while it is read, and its end is no key.
        let key = !matches!(typed, Typed::Pasted(_) | Typed::PasteEnds);
        if key && self.asking.as_ref().is_none_or(|asking| asking.shown) {
            self.note = None;
        }
        if let Some(asking) = self.asking.take() {
            if !asking.shown && matches!(typed, Typed::Send(_) | Typed::Command(_)) {
                self.asking = Some(asking);
                return false;
            }
            match typed {
                Typed::Send(key) if key == b"y" || key == b"Y" => {
                    self.close(asking.ids);
                    return false;
                }
                // A key that answers no is only that.
                Typed::Send(_) | Typed::Command(_) => return false,
                // A paste answers no, and goes where it goes.
                _ => self.note = None,
            }
        }
        match typed {
            Typed::Send(bytes) => self.send(&bytes),
            Typed::PasteStarts => {
                let bracketed = self.modes().bracketed_paste;
                let focus = self.tabs.get(self.at).map(|tab| tab.focus.clone());
                self.paste = focus.map(|pane| (pane, bracketed));
                if bracketed {
                    self.send_paste(b"\x1b[200~");
                }
            }
            Typed::Pasted(bytes) => self.send_paste(&bytes),
            Typed::PasteEnds => {
                if self.paste.as_ref().is_some_and(|(_, bracketed)| *bracketed) {
                    self.send_paste(b"\x1b[201~");
                }
                self.paste = None;
            }
            Typed::Command(key) => return self.command(&key),
        }
        false
    }

    fn command(&mut self, key: &[u8]) -> bool {
        let tabs = self.tabs.len();
        match key {
            b"d" => return true,
            b"c" => self.open(None),
            b"%" => self.open(Some(false)),
            b"\"" => self.open(Some(true)),
            b"n" => self.go_to_tab((self.at + 1) % tabs),
            b"p" => self.go_to_tab((self.at + tabs - 1) % tabs),
            [digit @ b'1'..=b'9'] => self.go_to_tab(usize::from(digit - b'1')),
            b"o" => {
                let panes = self.tabs[self.at].root.panes();
                let at = panes.iter().position(|id| *id == self.tabs[self.at].focus);
                let next = panes[at.map_or(0, |at| (at + 1) % panes.len())].clone();
                self.go_to_pane(&next);
            }
            b"\x1b[C" | b"\x1bOC" => self.go(1, 0),
            b"\x1b[D" | b"\x1bOD" => self.go(-1, 0),
            b"\x1b[B" | b"\x1bOB" => self.go(0, 1),
            b"\x1b[A" | b"\x1bOA" => self.go(0, -1),
            b"z" => {
                let tab = &mut self.tabs[self.at];
                tab.zoomed = !tab.zoomed && tab.root.panes().len() > 1;
                self.lay_out();
            }
            b"x" => {
                let name = self.name(&self.tabs[self.at].focus);
                let focus = self.tabs[self.at].focus.clone();
                self.ask(vec![focus], &format!("End {name}?"));
            }
            b"&" => {
                let question = match self.tabs[self.at].root.panes().len() {
                    1 => format!("End {}?", self.name(&self.tabs[self.at].focus)),
                    n => format!("End the {n} terminals of this tab?"),
                };
                self.ask(self.tabs[self.at].root.panes(), &question);
            }
            b"?" => self.note = Some(format!("{} and then: {KEYS}", keys::name_of(self.prefix))),
            // Escape takes the prefix back.
            b"\x1b" => {}
            // As Tervin's own keymap has it: what comes to nothing is the program's.
            other => {
                let both = [&[self.prefix], other].concat();
                self.send(&both);
            }
        }
        false
    }

    fn ask(&mut self, ids: Vec<String>, question: &str) {
        self.asking = Some(Asking { ids, shown: false });
        self.note = Some(format!(
            "{question} What runs in it ends too. y ends it, any other key does not"
        ));
    }

    fn send(&mut self, bytes: &[u8]) {
        let Some(tab) = self.tabs.get(self.at) else {
            return;
        };
        self.send_to(tab.focus.clone(), bytes);
    }

    /// To the pane the paste began in, and to no other if that one ended meanwhile.
    fn send_paste(&mut self, bytes: &[u8]) {
        let Some((pane, _)) = self.paste.clone() else {
            return;
        };
        if self.sizes.contains_key(&pane) {
            self.send_to(pane, bytes);
        } else {
            self.note = Some("The rest of the paste was sent nowhere: its terminal ended".into());
        }
    }

    fn send_to(&mut self, pane: String, bytes: &[u8]) {
        match self.client.write(&PaneId::from_external(pane), bytes) {
            Ok(()) | Err(ClientError::Disconnected(_)) => {}
            Err(why) => self.note = Some(format!("That was not sent: {why}")),
        }
    }

    fn go_to_tab(&mut self, at: usize) {
        if at < self.tabs.len() && at != self.at {
            self.at = at;
            self.lay_out();
        }
    }

    fn go_to_pane(&mut self, id: &str) {
        let tab = &mut self.tabs[self.at];
        tab.zoomed = false;
        tab.go_to(id);
        self.lay_out();
    }

    fn go(&mut self, dx: i32, dy: i32) {
        let tab = &self.tabs[self.at];
        // From where they stand without the zoom, which going to another one ends.
        let all = arrange::drawn(
            &Tab {
                zoomed: false,
                ..tab.clone()
            },
            self.within(),
        );
        if let Some(next) = arrange::towards(&all, &tab.focus, dx, dy) {
            self.go_to_pane(&next);
        }
    }

    /// A new shell in the folder of the one in front: a tab, or a split of it.
    fn open(&mut self, column: Option<bool>) {
        let running = self.look();
        let Some(tab) = self.tabs.get(self.at).cloned() else {
            return;
        };
        let cwd = self
            .children
            .get(&tab.focus)
            .and_then(|child| doing(child).cwd)
            .or_else(|| Some(dirs::home_dir()?.display().to_string()));
        let pane = PaneId::new();
        let id = pane.to_string();
        let mut config = PtyConfig::login_shell(pane, cwd.clone());
        let shell = std::path::Path::new(&config.program).file_name();
        let shell = shell.map_or_else(String::new, |name| name.to_string_lossy().into_owned());
        let mut new = match column {
            None => Tab::alone(&id, &shell),
            Some(column) => {
                let mut tab = tab.clone();
                tab.zoomed = false;
                tab.root.split(&tab.focus, &id, column);
                tab
            }
        };
        new.go_to(&id);
        let drawn = arrange::drawn(&new, self.within());
        let least = |r: &Rect| r.cols >= 2 && (column != Some(true) || r.rows >= 1);
        let room = drawn.panes.iter().find(|(one, _)| *one == id);
        let fits = drawn.panes.iter().all(|(_, r)| least(r))
            && (column.is_none() || drawn.panes.iter().any(|(one, _)| *one == tab.focus));
        let Some((_, at)) = room.filter(|_| fits) else {
            self.note = Some("There is no room for another terminal here".to_string());
            return;
        };
        let want = asked(*at);
        (config.cols, config.rows) = want;
        // What a pane opened in Tervin gets: this process's environment and not the supervisor's.
        config.env = crate::state::app_environment()
            .into_iter()
            .filter(|(name, _)| !NOT_OURS.contains(&name.as_str()))
            .chain(crate::ctl::discovery::pane_env(&id))
            .collect();
        self.make_live(&id, want, true);
        let status = match self.client.spawn(config, self.sink()) {
            Ok(status) => status,
            Err(why) => {
                self.shared.panes.lock().remove(&id);
                self.note = Some(format!("No terminal was opened: {why}"));
                return;
            }
        };
        self.sizes.insert(id.clone(), want);
        self.note_status(&id, status.watchers, status.child);
        let folder = cwd.as_deref().map(std::path::Path::new);
        let folder = folder.and_then(std::path::Path::file_name);
        let name = match folder {
            Some(folder) => format!("{shell} in {}", folder.to_string_lossy()),
            None => shell,
        };
        let name = crate::macos::notify::program::clean_to(&name, 80);
        self.names.insert(id.clone(), name);

        let place = Place {
            pane: id.clone(),
            beside: column.map(|_| tab.focus.clone()),
            column: column == Some(true),
        };
        let mut kept = running;
        kept.insert(id);
        if let Err(why) = arrange::remember(&arrange::places_file(), place, &kept) {
            self.note = Some(format!(
                "Where this one stands could not be kept, so it is a tab the next time: {why}"
            ));
        }
        match column {
            None => {
                self.tabs.push(new);
                self.at = self.tabs.len() - 1;
            }
            Some(_) => self.tabs[self.at] = new,
        }
        self.lay_out();
    }

    fn close(&mut self, ids: Vec<String>) {
        for id in ids {
            // Asked on a connection of its own, which waits for the end: this one can only end
            // what it has had on screen.
            if let Err(why) = kept::end(&self.socket, &PaneId::from_external(id.clone())) {
                self.note = Some(format!("{} was not ended: {why}", self.name(&id)));
                break;
            }
            // It also answers so where no supervisor is left, and then nobody saw an end. The
            // loop says that one was lost.
            if self.client.list().is_err() {
                return;
            }
            self.note = Some(format!("{} ended", self.name(&id)));
            self.forget(&id);
        }
        self.lay_out();
    }

    // --------------------------------------------------------------------- the screen

    fn freshen(&self, id: &str) {
        if let Some(live) = self.shared.panes.lock().get_mut(id) {
            live.fresh = true;
        }
    }

    fn modes(&self) -> Modes {
        let panes = self.shared.panes.lock();
        let front = self.tabs.get(self.at).and_then(|tab| panes.get(&tab.focus));
        front.map(|live| live.view.modes()).unwrap_or_default()
    }

    /// Write what changed. False if nothing did.
    fn show(&mut self) -> bool {
        let Some(tab) = self.tabs.get(self.at) else {
            return false;
        };
        let mut cursor = None;
        {
            let mut panes = self.shared.panes.lock();
            for (id, at) in &self.drawn.panes {
                let Some(live) = panes.get_mut(id) else {
                    continue;
                };
                let ((x, y), shown) = live.view.cursor();
                // A pane somebody gave more rows than there is room for: the ones with the cursor.
                let top = match live.view.size().1 > at.rows {
                    true => (y + 1).saturating_sub(at.rows),
                    false => 0,
                };
                if std::mem::take(&mut live.fresh) {
                    let lines = match live.view.failed() {
                        Some(why) => vec![format!("This terminal cannot be drawn: {why}")
                            .chars()
                            .take(usize::from(at.cols))
                            .collect()],
                        None => live.view.rows(top, at.rows, at.cols),
                    };
                    self.lines.insert(id.clone(), lines);
                }
                if *id == tab.focus && shown && x < at.cols {
                    cursor = Some((at.x + x, at.y + y - top));
                }
            }
        }

        let mut parts: Vec<Vec<(u16, String)>> = vec![Vec::new(); usize::from(self.size.1)];
        let nothing = String::new();
        for (id, at) in &self.drawn.panes {
            let lines = self.lines.get(id);
            for i in 0..at.rows {
                let line = lines.and_then(|lines| lines.get(usize::from(i)));
                let line = line.unwrap_or(&nothing);
                parts[usize::from(at.y + i)]
                    .push((at.x, format!("\x1b[0m\x1b[{}X{line}", at.cols)));
            }
        }
        for at in &self.drawn.lines {
            let across = at.rows == 1 && at.cols > 1;
            for i in 0..at.rows {
                let line = match across {
                    true => "─".repeat(usize::from(at.cols)),
                    false => "│".to_string(),
                };
                parts[usize::from(at.y + i)].push((at.x, format!("\x1b[0m\x1b[2m{line}")));
            }
        }
        // A question is shown whatever it covers: a key answers it.
        if self.size.1 > 1 || self.asking.is_some() {
            if let Some(last) = parts.last_mut() {
                *last = vec![(0, format!("\x1b[0m\x1b[7m{}", self.bottom()))];
            }
        }
        let screen: Vec<String> = parts
            .into_iter()
            .enumerate()
            .map(|(y, mut parts)| {
                parts.sort_by_key(|(x, _)| *x);
                parts
                    .iter()
                    .map(|(x, text)| format!("\x1b[{};{}H{text}", y + 1, x + 1))
                    .collect()
            })
            .collect();

        let modes = {
            let panes = self.shared.panes.lock();
            panes.get(&tab.focus).map(|live| live.view.modes())
        }
        .unwrap_or_default();
        // This program's own sequences, chosen by what the pane's model says.
        let mut foot = format!(
            "\x1b[0m\x1b[?1{}\x1b{}\x1b[{} q",
            if modes.cursor_keys { 'h' } else { 'l' },
            if modes.keypad { '=' } else { '>' },
            modes.cursor_shape,
        );
        if let Some((x, y)) = cursor {
            foot += &format!("\x1b[{};{}H\x1b[?25h", y + 1, x + 1);
        }
        let mut out = String::new();
        for (y, line) in screen.iter().enumerate() {
            if self.screen.get(y) != Some(line) {
                out += line;
            }
        }
        if let Some(asking) = &mut self.asking {
            asking.shown = true;
        }
        if out.is_empty() && foot == self.foot {
            return false;
        }
        let whole = format!("\x1b[?2026h\x1b[?25l{out}{foot}\x1b[?2026l");
        self.screen = screen;
        self.foot = foot;
        draw(whole.as_bytes(), true);
        true
    }

    /// The bottom line: what there is to say, or the tabs and which pane has the keyboard.
    fn bottom(&self) -> String {
        let cols = usize::from(self.size.0);
        let mut line = match &self.note {
            Some(note) => format!(" {note}"),
            None => {
                let titles = self.tabs.iter().enumerate().map(|(i, tab)| {
                    let title = format!("{} {}", i + 1, tab.title);
                    match i == self.at {
                        true => format!("[{title}]"),
                        false => format!(" {title} "),
                    }
                });
                let mut titles: Vec<String> = titles.collect();
                let to_front = |t: &[String], n: usize| {
                    t[..n].iter().map(|t| t.chars().count()).sum::<usize>()
                };
                let mut first = 0;
                while first < self.at && to_front(&titles[first..], self.at + 1 - first) > cols {
                    first += 1;
                }
                titles.drain(..first);
                let mut line = titles.concat();
                if let Some(tab) = self.tabs.get(self.at) {
                    let panes = tab.root.panes();
                    if let Some(at) = panes.iter().position(|id| *id == tab.focus) {
                        let zoomed = if tab.zoomed { ", zoomed" } else { "" };
                        line += &format!(
                            "  {} of {}{zoomed}: {}",
                            at + 1,
                            panes.len(),
                            self.name(&tab.focus)
                        );
                    }
                }
                line
            }
        };
        // A reason or a key can quote a file, and this line is written as it is.
        line.retain(|c| !c.is_control());
        let long = line.chars().count();
        if long > cols {
            line = line.chars().take(cols).collect();
        } else {
            line.extend(std::iter::repeat_n(' ', cols - long));
        }
        line
    }
}

fn asked(at: Rect) -> (u16, u16) {
    (at.cols.min(LONGEST_SIDE), at.rows.min(LONGEST_SIDE))
}
