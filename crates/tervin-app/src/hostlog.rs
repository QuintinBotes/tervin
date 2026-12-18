//! The host's own log lines, shown in the window's Diagnostics log (spec 016 T034, T035).
//!
//! A `tracing` layer beside the `fmt` one, under the same `TERVIN_LOG` filter. A line goes to
//! the main window as `log://line` and nowhere else: no other window, no socket, no file.
//!
//! Only a message on [`ALLOWED`] is sent, matched whole. A `tracing` message can quote what
//! Tervin did not write (a TOML parse error quotes a line of `settings.toml`; `ui_log`
//! interpolates an error's detail), so filtering fields cannot keep file contents, prompts or
//! secrets out; a fixed list of fixed sentences can. A message with anything interpolated
//! never equals one of them, so it stays on stdout only. No structured field or span is read.

use std::cell::Cell;
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tracing::field::{Field, Visit};
use tracing::{Event, Subscriber};
use tracing_subscriber::layer::{Context, Layer};

/// The window's event name for one host line.
pub const LOG_LINE_EVENT: &str = "log://line";

/// Lines sent per wall-clock second; the rest are dropped and counted.
pub const PER_SECOND: u32 = 50;

/// The messages that may reach the window: fixed sentences written in this code base, with
/// nothing interpolated. A new one is added here by hand, after reading what it can carry.
pub const ALLOWED: &[&str] = &[
    "a permission decision was not recorded: its job panicked",
    "Tervin quit with permission decisions still unrecorded",
    "an approved line failed after its dispatch had been dropped",
    "approval banners carry Deny and Open thread",
    "the menu bar extra lists what is waiting",
    "container sweep",
    "the container reaper could not start",
    "the launch's route was not recorded",
    "no screen to place the quick terminal on; showing it where it was",
    "this WebKit has no occlusion switch; a covered e2e window stops drawing",
];

/// One line as the window receives it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LogLine {
    pub level: String,
    pub target: String,
    pub message: String,
    /// Lines dropped by the bound since the last one sent.
    pub dropped: u32,
}

/// The per-second bound. `admit` answers how many were dropped before this line, or `None`
/// when this line is dropped itself; `settle` clears that count once the window had the line.
#[derive(Debug, Default)]
pub struct Bound {
    second: u64,
    sent: u32,
    dropped: u32,
}

impl Bound {
    pub fn admit(&mut self, second: u64) -> Option<u32> {
        // Only forward: a clock set back must not open a second fifty.
        if second > self.second {
            self.second = second;
            self.sent = 0;
        }
        if self.sent >= PER_SECOND {
            self.dropped = self.dropped.saturating_add(1);
            return None;
        }
        self.sent += 1;
        Some(self.dropped)
    }

    pub fn settle(&mut self, delivered: bool) {
        self.dropped = if delivered {
            0
        } else {
            self.dropped.saturating_add(1)
        };
    }
}

/// The layer. `ready` says whether there is a window to send to yet; `sink` sends an admitted
/// line and answers whether it went: the main window in the app, a list in a test.
pub struct HostLog<R, F> {
    bound: Mutex<Bound>,
    ready: R,
    sink: F,
}

impl<R: Fn() -> bool, F: Fn(LogLine) -> bool> HostLog<R, F> {
    pub fn new(ready: R, sink: F) -> Self {
        Self {
            bound: Mutex::new(Bound::default()),
            ready,
            sink,
        }
    }
}

thread_local! {
    /// Set while a line is being sent, so whatever sending it logs is not sent in turn.
    static SENDING: Cell<bool> = const { Cell::new(false) };
}

/// The event's `message`, formatted, and no other field.
#[derive(Default)]
struct Message(Option<String>);

impl Visit for Message {
    fn record_str(&mut self, field: &Field, value: &str) {
        if field.name() == "message" {
            self.0 = Some(value.to_string());
        }
    }

    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        if field.name() == "message" {
            self.0 = Some(format!("{value:?}"));
        }
    }
}

impl<S, R, F> Layer<S> for HostLog<R, F>
where
    S: Subscriber,
    R: Fn() -> bool + Send + Sync + 'static,
    F: Fn(LogLine) -> bool + Send + Sync + 'static,
{
    fn on_event(&self, event: &Event<'_>, _ctx: Context<'_, S>) {
        // Before the window exists a line is dropped uncounted: nobody missed it, stdout has it.
        if SENDING.with(Cell::get) || !(self.ready)() {
            return;
        }
        let mut message = Message::default();
        event.record(&mut message);
        let Some(message) = message.0.filter(|m| ALLOWED.contains(&m.as_str())) else {
            return;
        };
        // Held until the line is sent, so the clock is read, the line counted and sent in one
        // order across threads, and the count reaches the window ahead of any later line.
        let Ok(mut bound) = self.bound.lock() else {
            return;
        };
        let second = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        let Some(dropped) = bound.admit(second) else {
            return;
        };
        let meta = event.metadata();
        SENDING.with(|s| s.set(true));
        let delivered = (self.sink)(LogLine {
            level: meta.level().to_string(),
            target: meta.target().to_string(),
            message,
            dropped,
        });
        SENDING.with(|s| s.set(false));
        bound.settle(delivered);
    }
}

/// Where the app's lines go once it has a window. Until then they are dropped: there is
/// nobody to show them to, and stdout has them.
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

pub fn attach(app: tauri::AppHandle) {
    let _ = APP.set(app);
}

/// The layer as the app installs it.
pub fn layer() -> HostLog<impl Fn() -> bool + Send + Sync, impl Fn(LogLine) -> bool + Send + Sync> {
    HostLog::new(
        || APP.get().is_some(),
        |line: LogLine| {
            use tauri::Emitter;
            APP.get().is_some_and(|app| {
                app.emit_to(crate::window::MAIN_WINDOW, LOG_LINE_EVENT, line)
                    .is_ok()
            })
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tracing_subscriber::layer::SubscriberExt;

    fn captured(log: impl FnOnce()) -> Vec<LogLine> {
        let lines = Arc::new(Mutex::new(Vec::new()));
        let into = Arc::clone(&lines);
        let subscriber = tracing_subscriber::registry().with(HostLog::new(
            || true,
            move |line| {
                into.lock().unwrap().push(line);
                true
            },
        ));
        tracing::subscriber::with_default(subscriber, log);
        let out = lines.lock().unwrap().clone();
        out
    }

    #[test]
    fn lines_beyond_the_per_second_bound_are_dropped_and_counted() {
        let mut bound = Bound::default();
        for _ in 0..PER_SECOND {
            assert_eq!(bound.admit(7), Some(0));
            bound.settle(true);
        }
        assert_eq!(bound.admit(7), None);
        assert_eq!(bound.admit(7), None);
        // The next second's first line says how many went missing, once.
        assert_eq!(bound.admit(8), Some(2));
        bound.settle(true);
        assert_eq!(bound.admit(8), Some(0));
    }

    #[test]
    fn a_clock_set_back_does_not_open_a_new_second() {
        let mut bound = Bound::default();
        for _ in 0..PER_SECOND {
            bound.admit(8);
        }
        assert_eq!(bound.admit(7), None);
    }

    #[test]
    fn the_count_is_cleared_only_by_a_line_the_window_had() {
        let mut bound = Bound::default();
        for _ in 0..PER_SECOND + 2 {
            bound.admit(7);
        }
        assert_eq!(bound.admit(8), Some(2));
        bound.settle(false);
        // The line that did not arrive is one more the window did not get.
        assert_eq!(bound.admit(8), Some(3));
        bound.settle(true);
        assert_eq!(bound.admit(8), Some(0));
    }

    #[test]
    fn lines_before_the_window_exists_are_dropped_uncounted() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let window = Arc::new(AtomicBool::new(false));
        let lines = Arc::new(Mutex::new(Vec::new()));
        let (open, into) = (Arc::clone(&window), Arc::clone(&lines));
        let subscriber = tracing_subscriber::registry().with(HostLog::new(
            move || open.load(Ordering::SeqCst),
            move |line| {
                into.lock().unwrap().push(line);
                true
            },
        ));
        tracing::subscriber::with_default(subscriber, || {
            for _ in 0..PER_SECOND + 5 {
                tracing::info!("container sweep");
            }
            window.store(true, Ordering::SeqCst);
            tracing::info!("container sweep");
        });
        let lines = lines.lock().unwrap();
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].dropped, 0);
    }

    #[test]
    fn a_line_carries_level_target_and_message() {
        let lines = captured(|| tracing::warn!("the container reaper could not start"));
        assert_eq!(
            lines,
            vec![LogLine {
                level: "WARN".to_string(),
                target: module_path!().to_string(),
                message: "the container reaper could not start".to_string(),
                dropped: 0,
            }]
        );
    }

    #[test]
    fn a_message_off_the_allowlist_or_with_anything_interpolated_is_not_sent() {
        let secret = "sk-live-not-for-the-window";
        let lines = captured(|| {
            tracing::warn!("settings.toml: expected `=` at {secret}");
            tracing::warn!("the container reaper could not start: {secret}");
            tracing::warn!(token = secret, "container sweep {}", "");
        });
        assert!(lines.is_empty(), "{lines:?}");
    }

    #[test]
    fn fields_beside_an_allowed_message_are_not_sent() {
        let lines = captured(|| tracing::info!(token = "sk-live-x", "container sweep"));
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].message, "container sweep");
        assert!(!format!("{lines:?}").contains("sk-live-x"));
    }
}
