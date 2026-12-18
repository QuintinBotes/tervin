//! A panic leaves a report on this machine, and the next launch says where it is (#569).
//!
//! Nothing is sent anywhere. What a report holds is decided here and nowhere else: the
//! version, the time, the thread, where the panic was raised and the first line of its
//! message. No scrollback, no file contents, no environment, which is the same promise
//! SECURITY.md makes about everything else.
//!
//! The hook runs before the release profile's `panic = "abort"` ends the process, so
//! the report is written even though nothing unwinds. A crash that is not a panic, a
//! signal from native code, ends the process without running Rust at all and leaves no
//! report; macOS keeps its own in `~/Library/Logs/DiagnosticReports`.

use std::fmt::Write as _;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// Where reports are written: `crashes` under the data directory.
pub fn dir() -> PathBuf {
    tervin_core::paths::data_dir().join("crashes")
}

/// The file naming the newest report nobody has been told about yet.
const UNREAD: &str = "unread";

/// The most of a panic's message a report keeps.
///
/// A message is formatted by whatever code panicked, from whatever values it held, so a
/// long one can carry a path's contents or a buffer into the report. The first line,
/// capped, is enough to say what went wrong.
const MESSAGE_CHARS: usize = 300;

/// Write a report under `dir` for every panic from now on, then do what was done before.
pub fn install(dir: PathBuf) {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let payload = info.payload();
        let message = payload
            .downcast_ref::<&str>()
            .copied()
            .or_else(|| payload.downcast_ref::<String>().map(String::as_str))
            .unwrap_or("a panic with no message");
        let location = info
            .location()
            .map(|at| format!("{}:{}:{}", at.file(), at.line(), at.column()));
        let thread = std::thread::current();
        // A report that cannot be written must not stop the panic being reported on
        // stderr, which is what `previous` does.
        let _ = write_report(&dir, message, location.as_deref(), thread.name());
        previous(info);
    }));
}

/// Write one report and mark it unread; the path of the report.
pub fn write_report(
    dir: &Path,
    message: &str,
    location: Option<&str>,
    thread: Option<&str>,
) -> io::Result<PathBuf> {
    fs::create_dir_all(dir)?;
    let now = jiff::ZonedDateTime::now();
    let path = dir.join(format!(
        "panic-{}-{}.txt",
        now.strftime("%Y%m%d-%H%M%S"),
        std::process::id()
    ));
    let first_line: String = message
        .lines()
        .next()
        .unwrap_or_default()
        .chars()
        .take(MESSAGE_CHARS)
        .collect();
    let mut report = String::new();
    let _ = writeln!(report, "Tervin {} panicked.", env!("CARGO_PKG_VERSION"));
    let _ = writeln!(report, "when: {}", tervin_core::local_rfc3339(&now));
    let _ = writeln!(report, "thread: {}", thread.unwrap_or("unnamed"));
    let _ = writeln!(report, "where: {}", location.unwrap_or("unknown"));
    let _ = writeln!(report, "what: {first_line}");
    let _ = writeln!(
        report,
        "\nThis file was written on this machine and has not been sent anywhere."
    );
    fs::write(&path, report)?;
    fs::write(dir.join(UNREAD), path.to_string_lossy().as_bytes())?;
    Ok(path)
}

/// The sentence for this launch when the last one ended in a panic, said once.
pub fn take_unread_notice(dir: &Path) -> Option<String> {
    let unread = dir.join(UNREAD);
    let report = fs::read_to_string(&unread).ok()?;
    // Removed before it is said, so a launch that cannot remove it does not repeat the
    // sentence at every launch after.
    fs::remove_file(&unread).ok()?;
    Some(format!(
        "Tervin stopped after a panic last time. The report is at {}; nothing was sent.",
        report.trim()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_report_is_announced_once_and_names_its_file() {
        let dir = tempfile::tempdir().expect("scratch dir");
        let path = write_report(dir.path(), "boom", Some("src/x.rs:1:2"), Some("pty"))
            .expect("report written");
        let notice = take_unread_notice(dir.path()).expect("first launch is told");
        assert!(
            notice.contains(&path.to_string_lossy().into_owned()),
            "{notice}"
        );
        assert!(notice.contains("nothing was sent"), "{notice}");
        assert_eq!(take_unread_notice(dir.path()), None, "said twice");
        assert!(path.exists(), "the report itself is kept");
    }

    #[test]
    fn a_report_keeps_only_the_first_line_of_the_message_capped() {
        let dir = tempfile::tempdir().expect("scratch dir");
        let long = format!("{}\nsecond line from a file", "x".repeat(1000));
        let path = write_report(dir.path(), &long, None, None).expect("report written");
        let text = fs::read_to_string(path).expect("report read");
        assert!(!text.contains("second line"), "{text}");
        assert!(text.contains(&"x".repeat(MESSAGE_CHARS)), "{text}");
        assert!(!text.contains(&"x".repeat(MESSAGE_CHARS + 1)), "{text}");
        assert!(text.contains(env!("CARGO_PKG_VERSION")), "{text}");
    }
}
