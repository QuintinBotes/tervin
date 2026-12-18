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
/// when this line is dropped itself.
#[derive(Debug, Default)]
pub struct Bound {
    second: u64,
    sent: u32,
    dropped: u32,
}

impl Bound {
    pub fn admit(&mut self, second: u64) -> Option<u32> {
        if second != self.second {
            self.second = second;
            self.sent = 0;
        }
        if self.sent >= PER_SECOND {
            self.dropped = self.dropped.saturating_add(1);
            return None;
        }
        self.sent += 1;
        Some(std::mem::take(&mut self.dropped))
    }
}

/// The layer. `sink` is where an admitted line goes: the main window in the app, a list in a
/// test.
pub struct HostLog<F> {
    bound: Mutex<Bound>,
    sink: F,
}

impl<F: Fn(LogLine) + Send + Sync + 'static> HostLog<F> {
    pub fn new(sink: F) -> Self {
        Self {
            bound: Mutex::new(Bound::default()),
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

impl<S: Subscriber, F: Fn(LogLine) + Send + Sync + 'static> Layer<S> for HostLog<F> {
    fn on_event(&self, event: &Event<'_>, _ctx: Context<'_, S>) {
        if SENDING.with(Cell::get) {
            return;
        }
        let mut message = Message::default();
        event.record(&mut message);
        let Some(message) = message.0.filter(|m| ALLOWED.contains(&m.as_str())) else {
            return;
        };
        let second = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        let Some(dropped) = self.bound.lock().ok().and_then(|mut b| b.admit(second)) else {
            return;
        };
        let meta = event.metadata();
        SENDING.with(|s| s.set(true));
        (self.sink)(LogLine {
            level: meta.level().to_string(),
            target: meta.target().to_string(),
            message,
            dropped,
        });
        SENDING.with(|s| s.set(false));
    }
}

/// Where the app's lines go once it has a window. Until then they are dropped: there is
/// nobody to show them to, and stdout has them.
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();

pub fn attach(app: tauri::AppHandle) {
    let _ = APP.set(app);
}

/// The layer as the app installs it.
pub fn layer() -> HostLog<impl Fn(LogLine) + Send + Sync + 'static> {
    HostLog::new(|line: LogLine| {
        if let Some(app) = APP.get() {
            use tauri::Emitter;
            let _ = app.emit_to(crate::window::MAIN_WINDOW, LOG_LINE_EVENT, line);
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use tracing_subscriber::layer::SubscriberExt;

    fn captured(log: impl FnOnce()) -> Vec<LogLine> {
        let lines = Arc::new(Mutex::new(Vec::new()));
        let into = Arc::clone(&lines);
        let subscriber = tracing_subscriber::registry().with(HostLog::new(move |line| {
            into.lock().unwrap().push(line);
        }));
        tracing::subscriber::with_default(subscriber, log);
        let out = lines.lock().unwrap().clone();
        out
    }

    #[test]
    fn lines_beyond_the_per_second_bound_are_dropped_and_counted() {
        let mut bound = Bound::default();
        for _ in 0..PER_SECOND {
            assert_eq!(bound.admit(7), Some(0));
        }
        assert_eq!(bound.admit(7), None);
        assert_eq!(bound.admit(7), None);
        // The next second's first line says how many went missing, once.
        assert_eq!(bound.admit(8), Some(2));
        assert_eq!(bound.admit(8), Some(0));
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
