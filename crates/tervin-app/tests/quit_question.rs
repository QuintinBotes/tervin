//! Quitting asks, driven through AppKit's own `terminate:` (#976).
//!
//! A real `NSApplication` in a process of its own, whose delegate implements what tao's does
//! and no more. No window opens and no alert is shown: the answer is the test's. What this
//! cannot show is the alert on a screen, or a log out sent by macOS itself; the event a log
//! out sends is built here and dispatched to the process that is asked.

#[cfg(not(target_os = "macos"))]
fn main() {}

#[cfg(target_os = "macos")]
fn main() {
    if let Ok(mode) = std::env::var("TERVIN_QUIT_CHILD") {
        return child::run(&mode);
    }
    let run = |mode: &str| {
        let out = std::process::Command::new(std::env::current_exe().unwrap())
            .env("TERVIN_QUIT_CHILD", mode)
            .output()
            .expect("the child runs");
        let said = String::from_utf8_lossy(&out.stdout).into_owned();
        assert!(
            out.status.success(),
            "{mode}: {:?}\n{said}{}",
            out.status,
            String::from_utf8_lossy(&out.stderr)
        );
        said.lines().map(str::to_string).collect::<Vec<_>>()
    };

    // a_cancelled_quit_leaves_tervin_running_and_a_confirmed_one_ends_it
    assert_eq!(run("person"), ["asked", "still running", "asked", "ended"]);
    // a_shutdown_is_not_asked_about_even_while_the_question_is_open
    assert_eq!(run("shutdown"), ["asked", "ended"]);
    // a_second_quit_while_the_question_is_open_does_not_quit
    assert_eq!(run("twice"), ["asked", "still running"]);
    // a_key_can_cancel_and_none_can_quit. Which key is Cancel's is macOS's choice: Escape here.
    let keys = run("keys");
    assert!(keys[0] != "Cancel=" && keys[1] == "Quit=", "{keys:?}");
    // with_nothing_running_quit_just_quits
    assert_eq!(run("idle"), ["ended"]);
    // ending_the_terminals_is_offered_only_where_some_go_on_and_has_no_key
    assert_eq!(keys.len(), 2, "{keys:?}");
    let keys = run("keys with terminals");
    assert_eq!(keys[1..], ["Quit=", "Quit and End Terminals="], "{keys:?}");
    // a_shutdown_waits_only_where_unsaved_text_would_be_lost
    assert_eq!(run("shutdown at once"), ["ended"]);
    assert_eq!(
        run("shutdown with unsaved text"),
        ["asked", "still running"]
    );
    // and_so_it_does_while_the_question_about_that_text_is_open
    assert_eq!(
        run("unsaved text, then shutdown"),
        ["asked", "still running"]
    );
    // In libtest's form, which is what reads a `cargo test` log: a binary that started and reported
    // no result is a log Warden refuses. Reached only where every assertion above held.
    let held = [
        "a_cancelled_quit_leaves_tervin_running_and_a_confirmed_one_ends_it",
        "a_shutdown_is_not_asked_about_even_while_the_question_is_open",
        "a_second_quit_while_the_question_is_open_does_not_quit",
        "a_key_can_cancel_and_none_can_quit",
        "with_nothing_running_quit_just_quits",
        "ending_the_terminals_is_offered_only_where_some_go_on_and_has_no_key",
        "a_shutdown_waits_only_where_unsaved_text_would_be_lost",
        "and_so_it_does_while_the_question_about_that_text_is_open",
    ];
    println!("\nrunning {} tests", held.len());
    for name in held {
        println!("test {name} ... ok");
    }
    println!(
        "\ntest result: ok. {} passed; 0 failed; 0 ignored; 0 measured; 0 filtered out\n",
        held.len()
    );
}

#[cfg(target_os = "macos")]
mod child {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject};
    use objc2::{class, define_class, msg_send, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{NSApplication, NSApplicationDelegate};
    use objc2_foundation::{NSDate, NSRunLoop};
    use tervin_app::quit::{platform, Answer, Question};
    use tervin_app::window_files::{AllFiles, WindowFiles};

    define_class!(
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "TervinQuitTestDelegate"]
        struct Delegate;

        unsafe impl NSObjectProtocol for Delegate {}

        unsafe impl NSApplicationDelegate for Delegate {
            #[unsafe(method(applicationWillTerminate:))]
            fn will_terminate(&self, _: Option<&AnyObject>) {
                println!("ended");
            }
        }
    );

    static ASKED: AtomicUsize = AtomicUsize::new(0);

    pub fn run(mode: &str) {
        let mtm = MainThreadMarker::new().expect("the main thread");
        let app = NSApplication::sharedApplication(mtm);
        let question = |title: &str| Question {
            title: title.to_string(),
            text: String::new(),
            ends_terminals: match title {
                "keys with terminals" => vec![tervin_core::PaneId::new()],
                _ => vec![],
            },
        };
        if mode.starts_with("keys") {
            for button in platform::alert(mtm, &question(mode)).buttons().iter() {
                let key = button.keyEquivalent().to_string();
                println!("{}={}", button.title(), key.escape_debug());
            }
            return;
        }
        let delegate: Retained<Delegate> = unsafe { msg_send![Delegate::alloc(mtm), init] };
        app.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
        app.finishLaunching();

        let mode = mode.to_string();
        let asks = move || (mode != "idle").then(|| question(&mode));
        platform::install(Box::new(asks), answer).expect("the question is installed");

        let mode = std::env::var("TERVIN_QUIT_CHILD").unwrap();
        if mode.contains("unsaved text") {
            AllFiles::default().told(
                "main",
                WindowFiles {
                    panes: vec![],
                    unsaved: vec!["/p/notes.md".into()],
                },
            );
        }
        if mode.starts_with("shutdown ") {
            shut_down();
        } else {
            app.terminate(None);
        }
        turn();
        println!("still running");
        if ASKED.load(Ordering::SeqCst) == 1 && mode == "person" {
            app.terminate(None);
            turn();
            println!("not reached");
        }
    }

    /// Stands where the alert does. The second answer is Quit.
    fn answer(question: &Question) -> Answer {
        println!("asked");
        let nth = ASKED.fetch_add(1, Ordering::SeqCst);
        match question.title.as_str() {
            "shutdown" | "unsaved text, then shutdown" => shut_down(),
            "twice" => {
                NSApplication::sharedApplication(MainThreadMarker::new().unwrap()).terminate(None);
                turn();
            }
            _ => {}
        }
        if nth == 1 {
            Answer::Quit
        } else {
            Answer::Stay
        }
    }

    /// Let the run loop do what is waiting on it.
    fn turn() {
        NSRunLoop::currentRunLoop().runUntilDate(&NSDate::dateWithTimeIntervalSinceNow(0.2));
    }

    /// The quit event macOS sends when the Mac shuts down, dispatched to this process.
    fn shut_down() {
        let code = |text: &[u8; 4]| u32::from_be_bytes(*text);
        unsafe {
            let class = class!(NSAppleEventDescriptor);
            let target: Retained<AnyObject> = msg_send![class, currentProcessDescriptor];
            let event: Retained<AnyObject> = msg_send![
                class,
                appleEventWithEventClass: code(b"aevt"),
                eventID: code(b"quit"),
                targetDescriptor: &*target,
                returnID: -1i16,
                transactionID: 0i32
            ];
            let why: Retained<AnyObject> = msg_send![class, descriptorWithTypeCode: code(b"shut")];
            let _: () =
                msg_send![&*event, setAttributeDescriptor: &*why, forKeyword: code(b"why?")];
            // `kAENoReply`.
            let _: Option<Retained<AnyObject>> = msg_send![
                &*event,
                sendEventWithOptions: 1usize,
                timeout: 5.0f64,
                error: std::ptr::null_mut::<*mut AnyObject>()
            ];
        }
    }
}
