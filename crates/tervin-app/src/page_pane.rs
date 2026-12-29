//! A browser page in one of Tervin's panes (#1029): a window of the page's own process, kept over
//! the pane and taken off the screen for anything Tervin draws there.
//!
//! The page is not in this process, for the reasons `preview.rs` gives, so Tervin cannot take its
//! window away itself. What stands in for that is three things, and the first two are what keep a
//! page from lying on top of a question (`specs/page-pane-1029/plan.md`):
//!
//! - asked to go, a page has to answer that it has done all it was told, and is then **looked for**
//!   in macOS's own list of windows on screen. One that does not do both within [`GOES_WITHIN`]
//!   has its process ended;
//! - `pages_away` answers only once they have gone, and the approval sheet waits for it;
//! - a page is on the screen for [`crate::preview_control::PLACE_LEASE`] at a time, so one whose
//!   window stops saying where it is goes by itself.
//!
//! Nothing here is asked by `tervin ctl`, `tervin mcp` or a grant. Where an internet page is goes
//! to the window its pane is in and is kept nowhere.

use std::collections::HashMap;
use std::io::Write;
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tauri::{Emitter, Manager, State};

use crate::commands::{blocking, CommandError, Result};
use crate::drive::{PageHeard, PageProcess, PageSaid, Previews};
use crate::preview_control::{now_ms, Message, PageBar, PaneAct, Told, ATTACHED};
use crate::state::AppState;

/// How long a page may take to leave the screen. Seen to take 11 ms, and 37 ms at the most over
/// 300 tries with a page that never stops working; six times that is a process that does not hear.
const GOES_WITHIN: Duration = Duration::from_millis(250);

/// How long its window may take to go once its process has been ended: seen to take 8 ms.
const ENDED_WITHIN: Duration = Duration::from_secs(1);

/// How often the list of windows is looked at meanwhile. One look takes about 1 ms.
const LOOK_EVERY: Duration = Duration::from_millis(4);

/// How long a window has to stand still before a page is put over it again: a drag says that it
/// moved every few milliseconds, and the page would always be a step behind.
const STILL_FOR: Duration = Duration::from_millis(200);

/// How long a write to a page may wait. Tervin's window waits with it, and a line fits the socket
/// many times over, so one that does not go at once is to a process that has stopped reading.
const WRITE_WAIT: Duration = Duration::from_millis(20);

/// How late a page may take the keyboard after it was asked to: a person who presses Return and then
/// a terminal takes longer than this to type there.
const KEYS_WITHIN: Duration = Duration::from_millis(250);

/// The event a page's bar is drawn from.
pub const PAGE_STATE_EVENT: &str = "page://state";

/// Where the pane is in its window, each as a part of the window's width or height, so that
/// neither the interface's zoom nor the display's scale has to be known.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
pub struct PaneRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl PaneRect {
    /// Inside the window, with something to see. A page is put nowhere else, whatever the
    /// interface says.
    fn inside(&self) -> bool {
        let Self {
            x,
            y,
            width,
            height,
        } = *self;
        [x, y, width, height].iter().all(|n| n.is_finite())
            && x >= 0.0
            && y >= 0.0
            && width > 0.0
            && height > 0.0
            && x + width <= 1.0001
            && y + height <= 1.0001
    }

    /// On the screen, as macOS counts it: from the bottom, where the interface counts from the
    /// top. `content` is the window's inside: left, bottom, width, height.
    fn on_screen(&self, content: [f64; 4]) -> [f64; 4] {
        let [left, bottom, width, height] = content;
        [
            left + self.x * width,
            bottom + (1.0 - self.y - self.height) * height,
            self.width * width,
            self.height * height,
        ]
    }
}

/// Where Tervin's window is, and whether it has the keyboard.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stance {
    pub content: [f64; 4],
    pub number: i64,
    pub front: bool,
}

/// What a page's process has done, kept apart from its slot so that it is still known after that
/// has gone.
#[derive(Default)]
struct Life {
    /// The last [`PaneAct::Away`] it answered. It reads its lines in order, so everything it was
    /// told before that one is done too, and no older place can still put it on the screen.
    off: AtomicU64,
    /// Counts each time it was put somewhere.
    puts: AtomicU64,
    /// Its process has ended, and was reaped.
    dead: AtomicBool,
}

struct Page {
    pid: u32,
    channel: UnixStream,
    /// Where it was last put; `None` while it is off the screen.
    at: Option<PaneRect>,
    bar: PageBar,
}

/// What a pane has: a page, or a process that is starting to be one.
struct Slot {
    /// Which opening this is. A pane that has let one page go can open another before the first
    /// one's process has ended, and what the first says is not about the second.
    id: u64,
    window: String,
    /// The window that asked for the same pane: it is moving there. The page is this window's
    /// until it lets the pane go, since a move can still fail and leave the pane where it was.
    next: Option<String>,
    page: Option<Page>,
    life: Arc<Life>,
    hears: Hears,
}

/// One page taken off the screen, to be looked for.
struct Off {
    pane: String,
    id: u64,
    pid: u32,
    mark: u64,
    puts: u64,
    life: Arc<Life>,
}

impl Off {
    /// Off the screen, as far as this asking goes: put there again since is not what was asked about.
    fn gone(&self, shown: &Option<Vec<u32>>) -> bool {
        if self.life.dead.load(Ordering::SeqCst) {
            // Its window goes a few milliseconds after it. With no list to look in, that is all
            // there is to know, and there is nothing left that could be ended.
            return shown
                .as_ref()
                .is_none_or(|shown| !shown.contains(&self.pid));
        }
        self.life.off.load(Ordering::SeqCst) >= self.mark
            && (self.life.puts.load(Ordering::SeqCst) != self.puts || !still_there(shown, self.pid))
    }
}

/// Every page in a pane, by its pane.
#[derive(Default)]
pub struct Pages {
    slots: Mutex<HashMap<String, Slot>>,
    /// When each window last moved or changed its size.
    moved: Mutex<HashMap<String, Instant>>,
    /// The last turn at which each window had its pages taken away for a question. The window
    /// counts everything it asks, so a place asked before that and heard after it is refused.
    barred: Mutex<HashMap<String, u64>>,
    /// Numbers the openings, and the askings to go.
    count: AtomicU64,
}

/// Hears what a page said, with the window its pane is in now.
pub type Hears = Arc<dyn Fn(&str, &str, &PageSaid) + Send + Sync>;

fn tell(page: &mut Page, act: PaneAct) {
    // A page behind with its lines must not take the keyboard after the person has gone on to
    // type somewhere else.
    let deadline_ms =
        matches!(act, PaneAct::Keys).then(|| now_ms() + KEYS_WITHIN.as_millis() as u64);
    let told = Told {
        session: ATTACHED,
        seq: 0,
        generation: None,
        message: Message::Pane { act },
        deadline_ms,
    };
    let sent = serde_json::to_vec(&told).is_ok_and(|mut line| {
        line.push(b'\n');
        page.channel.write_all(&line).is_ok()
    });
    if !sent {
        end(page);
    }
}

fn put(page: &mut Page, life: &Life, rect: PaneRect, stance: Stance) {
    page.at = Some(rect);
    life.puts.fetch_add(1, Ordering::SeqCst);
    let act = PaneAct::Place {
        frame: rect.on_screen(stance.content),
        over: stance.number,
        front: stance.front,
    };
    tell(page, act);
}

/// End a page's process. Its channel closing is what ends it: the thread that reads the other
/// half kills it before it is reaped, so no number is ever killed that might be another's by now.
fn end(page: &Page) {
    let _ = page.channel.shutdown(Shutdown::Both);
}

impl Pages {
    fn next(&self) -> u64 {
        self.count.fetch_add(1, Ordering::SeqCst) + 1
    }

    /// Open a page for `pane`, or find the one it has: a pane that is drawn again somewhere else,
    /// in this window or another, keeps its page. Answers its bar, or `None` while it opens.
    pub fn open(
        self: &Arc<Self>,
        previews: &Previews,
        window: &str,
        pane: &str,
        address: &str,
        internet: bool,
        hears: Hears,
    ) -> std::result::Result<Option<PageBar>, String> {
        let (id, life) = (self.next(), Arc::new(Life::default()));
        {
            let mut slots = self.slots.lock();
            if let Some(slot) = slots.get_mut(pane) {
                if slot.window != window {
                    slot.next = Some(window.to_string());
                }
                return Ok(slot.page.as_ref().map(|page| page.bar.clone()));
            }
            let slot = Slot {
                id,
                window: window.to_string(),
                next: None,
                page: None,
                life: Arc::clone(&life),
                hears,
            };
            slots.insert(pane.to_string(), slot);
        }
        let heard: PageHeard = {
            let (pages, pane) = (Arc::downgrade(self), pane.to_string());
            Arc::new(move |said| match said {
                PageSaid::Off { mark } => drop(life.off.fetch_max(mark, Ordering::SeqCst)),
                said => {
                    if said == PageSaid::Gone {
                        life.dead.store(true, Ordering::SeqCst);
                    }
                    if let Some(pages) = pages.upgrade() {
                        pages.heard(&pane, id, said);
                    }
                }
            })
        };
        match previews.open_page(address, internet, heard) {
            Ok(process) => self.opened(pane, id, process).map(Some),
            Err(why) => {
                let mut slots = self.slots.lock();
                if slots.get(pane).is_some_and(|slot| slot.id == id) {
                    slots.remove(pane);
                }
                Err(why)
            }
        }
    }

    fn opened(
        &self,
        pane: &str,
        id: u64,
        process: PageProcess,
    ) -> std::result::Result<PageBar, String> {
        let PageProcess { pid, channel } = process;
        let _ = channel.set_write_timeout(Some(WRITE_WAIT));
        let mut slots = self.slots.lock();
        // Taken away meanwhile: the pane was closed, or the page closed as it opened.
        let Some(slot) = slots.get_mut(pane).filter(|slot| slot.id == id) else {
            let _ = channel.shutdown(Shutdown::Both);
            return Err("the page closed as it opened".to_string());
        };
        slot.page = Some(Page {
            pid,
            channel,
            at: None,
            bar: PageBar::default(),
        });
        Ok(PageBar::default())
    }

    fn heard(&self, pane: &str, id: u64, said: PageSaid) {
        let mut slots = self.slots.lock();
        let Some(slot) = slots.get_mut(pane).filter(|slot| slot.id == id) else {
            return;
        };
        if let (PageSaid::Bar(bar), Some(page)) = (&said, &mut slot.page) {
            page.bar = bar.clone();
        }
        let (window, hears) = (slot.window.clone(), Arc::clone(&slot.hears));
        if said == PageSaid::Gone {
            slots.remove(pane);
        }
        drop(slots);
        hears(&window, pane, &said);
    }

    /// Put a page over its pane, or say that it cannot be there now. `turn` is when the window
    /// asked, by its own count.
    pub fn place(
        &self,
        window: &str,
        pane: &str,
        rect: PaneRect,
        turn: u64,
        stance: Stance,
    ) -> bool {
        let moving = (self.moved.lock().get(window)).is_some_and(|at| at.elapsed() < STILL_FOR);
        let mut slots = self.slots.lock();
        // Read with the slots held, as `away` writes it: after one of them the other is known.
        let barred = (self.barred.lock().get(window)).is_some_and(|last| turn <= *last);
        let Some(slot) = slots.get_mut(pane) else {
            return false;
        };
        // The window a pane has left has no say in where its page is, nor the one it is going to.
        if slot.window != window || moving || barred || !rect.inside() {
            return false;
        }
        let Some(page) = &mut slot.page else {
            return false;
        };
        put(page, &slot.life, rect, stance);
        true
    }

    /// Put this window's pages where they are, as the window stands now. One that was taken off is
    /// left off, asked under the lock that takes it off: a question may be waiting for that.
    pub fn again(&self, window: &str, stance: Stance) {
        for slot in self.slots.lock().values_mut() {
            let Some(page) = slot.page.as_mut().filter(|_| slot.window == window) else {
                continue;
            };
            if let Some(rect) = page.at {
                put(page, &slot.life, rect, stance);
            }
        }
    }

    /// Ask for something in a page of this window.
    pub fn act(&self, window: &str, pane: &str, act: PaneAct) {
        if let Some(slot) = self.slots.lock().get_mut(pane) {
            if let Some(page) = slot.page.as_mut().filter(|_| slot.window == window) {
                tell(page, act);
            }
        }
    }

    /// Ask the pages that `which` picks, by window and pane, to leave the screen. The second
    /// answer is whether one of them had the keyboard. Every page is asked and not only those that
    /// are known to be there, so an answer never rests on what was last said.
    fn take_off(
        &self,
        slots: &mut HashMap<String, Slot>,
        which: impl Fn(&str, &str) -> bool,
    ) -> (Vec<Off>, bool) {
        let mut keys = false;
        let mut off = Vec::new();
        for (pane, slot) in slots.iter_mut() {
            let Some(page) = slot
                .page
                .as_mut()
                .filter(|_| which(&slot.window, pane.as_str()))
            else {
                continue;
            };
            keys |= page.at.is_some() && page.bar.keys;
            page.at = None;
            let mark = self.next();
            tell(page, PaneAct::Away { mark });
            off.push(Off {
                pane: pane.clone(),
                id: slot.id,
                pid: page.pid,
                mark,
                puts: slot.life.puts.load(Ordering::SeqCst),
                life: Arc::clone(&slot.life),
            });
        }
        (off, keys)
    }

    /// Look until these are off the screen, and end the ones that do not go. Whether all of them
    /// were seen to have gone.
    fn see_gone(&self, off: &[Off]) -> bool {
        if off.is_empty() || all_gone(off, GOES_WITHIN) {
            return true;
        }
        let shown = windows_on_screen();
        let slots = self.slots.lock();
        for one in off.iter().filter(|one| !one.gone(&shown)) {
            if let Some(slot) = slots.get(&one.pane).filter(|slot| slot.id == one.id) {
                slot.page.iter().for_each(end);
            }
        }
        drop(slots);
        all_gone(off, ENDED_WITHIN)
    }

    /// Every page off the screen for a question in this window, looked at before it answers.
    /// Another window's as well, which can lie over this one. Whether that was seen, and whether
    /// one of them had the keyboard.
    pub fn away(&self, window: &str, turn: u64) -> (bool, bool) {
        let (off, keys) = {
            let mut slots = self.slots.lock();
            let mut barred = self.barred.lock();
            let last = barred.entry(window.to_string()).or_default();
            *last = turn.max(*last);
            drop(barred);
            self.take_off(&mut slots, |_, _| true)
        };
        (self.see_gone(&off), keys)
    }

    /// This window no longer shows the panes `which` picks: a page of one goes to the window that
    /// asked for the pane, and is closed where none did.
    fn let_go(&self, window: &str, which: impl Fn(&str) -> bool) {
        let mut handed = Vec::new();
        self.slots.lock().retain(|pane, slot| {
            if !which(pane) {
                return true;
            }
            if slot.next.as_deref() == Some(window) {
                slot.next = None;
            }
            if slot.window != window {
                return true;
            }
            let Some(next) = slot.next.take() else {
                slot.page.iter().for_each(end);
                return false;
            };
            slot.window = next;
            if let Some(page) = &mut slot.page {
                page.at = None;
                tell(page, PaneAct::Away { mark: self.next() });
                let bar = PageSaid::Bar(page.bar.clone());
                handed.push((
                    Arc::clone(&slot.hears),
                    slot.window.clone(),
                    pane.clone(),
                    bar,
                ));
            }
            true
        });
        // It heard nothing since it asked, because all of it went to the window before.
        for (hears, window, pane, bar) in handed {
            hears(&window, &pane, &bar);
        }
    }

    /// The panes of `window` that show a page, whole each time: any other page of it is let go.
    pub fn keep_only(&self, window: &str, panes: &[&str]) {
        self.let_go(window, |pane| !panes.contains(&pane));
    }

    pub fn window_closed(&self, window: &str) {
        self.keep_only(window, &[]);
        self.moved.lock().remove(window);
        self.barred.lock().remove(window);
    }

    /// Tervin quits. A page that hears nothing would stay on the screen after it, since only this
    /// process ends one, so its ending is waited for.
    pub fn end_all(&self) {
        let ended: Vec<Slot> = self.slots.lock().drain().map(|(_, slot)| slot).collect();
        let opened: Vec<&Slot> = ended.iter().filter(|slot| slot.page.is_some()).collect();
        for slot in &opened {
            slot.page.iter().for_each(end);
        }
        let until = Instant::now() + ENDED_WITHIN;
        while opened.iter().any(|s| !s.life.dead.load(Ordering::SeqCst)) && Instant::now() < until {
            std::thread::sleep(LOOK_EVERY);
        }
    }

    /// Whether a page of this window is on the screen, as far as was last asked.
    fn any_there(&self, window: &str) -> bool {
        (self.slots.lock().values()).any(|slot| {
            slot.window == window && slot.page.as_ref().is_some_and(|page| page.at.is_some())
        })
    }
}

fn all_gone(off: &[Off], within: Duration) -> bool {
    let until = Instant::now() + within;
    loop {
        let shown = windows_on_screen();
        if off.iter().all(|one| one.gone(&shown)) {
            return true;
        }
        if Instant::now() >= until {
            return false;
        }
        std::thread::sleep(LOOK_EVERY);
    }
}

/// `None` is a list that could not be read, and then nothing is known to have gone.
fn still_there(shown: &Option<Vec<u32>>, pid: u32) -> bool {
    shown.as_ref().is_none_or(|shown| shown.contains(&pid))
}

/// The process behind each window on the screen, as macOS lists them. It asks for no permission:
/// only a window's title and its picture are kept from a program that has none.
#[cfg(target_os = "macos")]
pub fn windows_on_screen() -> Option<Vec<u32>> {
    use objc2::rc::{autoreleasepool, Retained};
    use objc2::runtime::AnyObject;
    use objc2_foundation::{ns_string, NSArray, NSDictionary, NSNumber, NSString};

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> *mut libc::c_void;
    }
    const ON_SCREEN_ONLY: u32 = 1;
    autoreleasepool(|_| {
        // SAFETY: the call hands over a CFArray of CFDictionary, which are these Foundation
        // classes, and its owner is whoever asked.
        let list: Retained<NSArray<NSDictionary<NSString, AnyObject>>> =
            unsafe { Retained::from_raw(CGWindowListCopyWindowInfo(ON_SCREEN_ONLY, 0).cast())? };
        let owner = ns_string!("kCGWindowOwnerPID");
        let pids = list.iter().filter_map(|window| {
            let pid = window.objectForKey(owner)?;
            u32::try_from(pid.downcast_ref::<NSNumber>()?.as_i64()).ok()
        });
        Some(pids.collect())
    })
}

/// There are no pages in panes elsewhere, so none is ever looked for.
#[cfg(not(target_os = "macos"))]
pub fn windows_on_screen() -> Option<Vec<u32>> {
    Some(Vec::new())
}

/// Where this window is, or `None` where no page may be over it: hidden, minimised, in another
/// space, or under a question of the system's own that Tervin asks with. On the main thread only.
#[cfg(target_os = "macos")]
fn stance(window: &tauri::Window) -> Option<Stance> {
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSApplication, NSWindow};

    let app = NSApplication::sharedApplication(MainThreadMarker::new()?);
    // SAFETY: Tauri answers with its live NSWindow, and this is the thread it lives on.
    let native = unsafe { &*window.ns_window().ok()?.cast::<NSWindow>() };
    if !native.isVisible()
        || native.isMiniaturized()
        || !native.isOnActiveSpace()
        || native.attachedSheet().is_some()
        || app.modalWindow().is_some()
    {
        return None;
    }
    let content = native.contentView()?;
    let at = native.convertRectToScreen(content.convertRect_toView(content.bounds(), None));
    Some(Stance {
        content: [at.origin.x, at.origin.y, at.size.width, at.size.height],
        number: native.windowNumber() as i64,
        // With a page's window holding the keyboard, Tervin has no window that does. The one it
        // was in last is its main one, and there is only one of those.
        front: app.isActive()
            && (native.isKeyWindow() || (app.keyWindow().is_none() && native.isMainWindow())),
    })
}

#[cfg(not(target_os = "macos"))]
fn stance(_window: &tauri::Window) -> Option<Stance> {
    None
}

/// Take a page off, and look for it on another thread than the window's.
fn take_off(state: &AppState, window: &tauri::Window, pane: Option<&str>) {
    let (off, keys) = {
        let mut slots = state.pages.slots.lock();
        (state.pages).take_off(&mut slots, |at, one| {
            at == window.label() && pane.is_none_or(|pane| pane == one)
        })
    };
    if off.is_empty() {
        return;
    }
    let pages = Arc::clone(&state.pages);
    std::thread::spawn(move || {
        pages.see_gone(&off);
    });
    if keys {
        let _ = window.set_focus();
    }
}

/// What the window itself does to its pages: it moved, or something else has the keyboard now.
pub fn window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    let state = Arc::clone(&window.state::<Arc<AppState>>());
    match event {
        tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
            (state.pages.moved.lock()).insert(window.label().to_string(), Instant::now());
            if state.pages.any_there(window.label()) {
                take_off(&state, window, None);
            }
        }
        tauri::WindowEvent::Focused(_) => {
            // macOS says which window has the keyboard before it says which app is in front.
            let window = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(30));
                let told = window.clone();
                let _ = told.run_on_main_thread(move || again(&window));
            });
        }
        _ => {}
    }
}

/// Put this window's pages where they are, as the window stands now.
fn again(window: &tauri::Window) {
    let state = Arc::clone(&window.state::<Arc<AppState>>());
    if !state.pages.any_there(window.label()) {
        return;
    }
    match stance(window) {
        Some(stance) => state.pages.again(window.label(), stance),
        None => take_off(&state, window, None),
    }
}

/// Open the page of a pane, on the person's press there or as their session comes back. The one
/// route to one: no `ctl` verb, MCP tool, trigger or layout in `.tervin/` reaches this.
#[tauri::command]
pub async fn page_open(
    app: tauri::AppHandle,
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    pane: String,
    address: String,
    internet: bool,
) -> Result<Option<PageBar>> {
    if !crate::window::is_workspace(window.label()) {
        return Err(CommandError::new(
            "not_a_workspace_window",
            "A page is opened in a pane of a Tervin workspace window.",
        ));
    }
    let here = window.clone();
    let hears: Hears = Arc::new(move |label, pane, said| {
        let told = match said {
            PageSaid::Bar(bar) => json!({ "pane": pane, "bar": bar }),
            PageSaid::Gone => json!({ "pane": pane, "gone": true }),
            PageSaid::Left { close } => {
                if let Some(window) = app.get_webview_window(label) {
                    let _ = window.set_focus();
                }
                json!({ "pane": pane, "left": if *close { "close" } else { "back" } })
            }
            // Between the page and this module.
            PageSaid::Off { .. } => return,
        };
        let _ = app.emit_to(label, PAGE_STATE_EVENT, told);
    });
    let (state, label) = (Arc::clone(&state), window.label().to_string());
    blocking(move || {
        let opened = (state.pages)
            .open(&state.previews, &label, &pane, &address, internet, hears)
            .map_err(|e| CommandError::new("preview", e));
        // Closed while its page was opening, and what a closed window leaves was swept before that.
        if here.get_webview_window(&label).is_none() {
            state.pages.window_closed(&label);
        }
        opened
    })
    .await
}

/// Where a page's pane is, or null to take the page off the screen. Answers whether it is there.
/// Not async, so it runs on the main thread, where a window can be asked where it is.
#[tauri::command]
pub fn page_place(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    pane: String,
    rect: Option<PaneRect>,
    turn: u64,
) -> bool {
    let placed = rect.zip(stance(&window)).is_some_and(|(rect, stance)| {
        (state.pages).place(window.label(), &pane, rect, turn, stance)
    });
    if !placed {
        take_off(&state, &window, Some(&pane));
    }
    placed
}

/// What the bar above a page asks of it.
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum BarAct {
    Back,
    Forward,
    Reload,
    Stop,
    Keys,
    /// The pane closed while its page was opening.
    Close,
}

#[tauri::command]
pub fn page_act(window: tauri::Window, state: State<'_, Arc<AppState>>, pane: String, act: BarAct) {
    let act = match act {
        BarAct::Back => PaneAct::Back,
        BarAct::Forward => PaneAct::Forward,
        BarAct::Reload => PaneAct::Reload,
        BarAct::Stop => PaneAct::StopLoading,
        BarAct::Keys => PaneAct::Keys,
        BarAct::Close => return state.pages.let_go(window.label(), |one| one == pane),
    };
    state.pages.act(window.label(), &pane, act);
}

/// Every page off the screen, before it answers. A question is not drawn until it has: a page must
/// not be able to lie on top of one. An error is a page that was not seen to go, and is asked again.
#[tauri::command]
pub async fn pages_away(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    turn: u64,
) -> Result<()> {
    let (state, label) = (Arc::clone(&state), window.label().to_string());
    let (gone, keys) = blocking(move || Ok(state.pages.away(&label, turn))).await?;
    if keys {
        let _ = window.set_focus();
    }
    if gone {
        Ok(())
    } else {
        Err(CommandError::new(
            "page_still_there",
            "a web page has not left the screen",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HALF: PaneRect = PaneRect {
        x: 0.5,
        y: 0.25,
        width: 0.5,
        height: 0.5,
    };

    #[test]
    fn a_pane_is_found_on_the_screen_from_the_bottom_whatever_the_interfaces_zoom() {
        assert_eq!(
            HALF.on_screen([100.0, 40.0, 800.0, 600.0]),
            [500.0, 190.0, 400.0, 300.0]
        );
    }

    #[test]
    fn a_page_is_put_nowhere_but_inside_its_own_window() {
        assert!(HALF.inside());
        for wrong in [
            PaneRect { x: -0.1, ..HALF },
            PaneRect { x: 0.6, ..HALF },
            PaneRect {
                height: 0.0,
                ..HALF
            },
            PaneRect {
                y: f64::NAN,
                ..HALF
            },
        ] {
            assert!(!wrong.inside(), "{wrong:?}");
        }
    }

    #[test]
    fn a_list_that_could_not_be_read_is_not_a_page_that_has_gone() {
        assert!(still_there(&None, 7));
        assert!(still_there(&Some(vec![1, 7]), 7));
        assert!(!still_there(&Some(vec![1]), 7));
    }
}
