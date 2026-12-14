//! A real panic, on a thread of its own, leaves a report and one sentence for the next
//! launch (#569). Its own test binary, because the panic hook is process-wide.

use tervin_app::crash;

#[test]
fn a_panic_writes_a_report_that_the_next_launch_names_once() {
    let dir = tempfile::tempdir().expect("scratch dir");
    crash::install(dir.path().to_path_buf());

    let ended = std::thread::Builder::new()
        .name("pty-reader".into())
        .spawn(|| panic!("the reader lost its pane"))
        .expect("thread started")
        .join();
    assert!(ended.is_err(), "the thread was meant to panic");

    let notice = crash::take_unread_notice(dir.path()).expect("the next launch is told");
    let report_path = notice
        .split("The report is at ")
        .nth(1)
        .and_then(|rest| rest.split(';').next())
        .expect("the notice names a file");
    let report = std::fs::read_to_string(report_path).expect("the named file exists");
    assert!(report.contains("the reader lost its pane"), "{report}");
    assert!(report.contains("thread: pty-reader"), "{report}");
    assert!(report.contains("crash_report.rs"), "{report}");
    assert!(report.contains(env!("CARGO_PKG_VERSION")), "{report}");
    // No environment: five fixed lines and the sentence that nothing was sent.
    assert_eq!(report.lines().count(), 7, "{report}");

    assert_eq!(
        crash::take_unread_notice(dir.path()),
        None,
        "said at two launches"
    );
}
