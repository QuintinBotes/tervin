//! A tmux client that stops reading, and what it may hold up: itself (#998).
//!
//! The client is stood in for, because a real tmux will not stop reading on request. The pipes,
//! the control client, the registry, the window's own write path and the other pane's PTY are real.

mod throwaway_home;

use std::path::Path;
use std::sync::{mpsc, Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use session_manager::tmux_control::{Attach, ControlError};
use tervin_app::commands::write_to_pane;
use tervin_app::state::AppState;
use tervin_app::tmux_cc::{CcEvent, CcEventSink};
use tervin_core::PaneId;

/// Longer than anything here takes that does not wait for the client.
const PROMPT: Duration = Duration::from_secs(5);

/// Acknowledges the attach, answers the three commands an attach makes, and then becomes a program
/// that never reads. `exec`, so that the process the client is killed as is the one with the pipes.
/// Bounded, so that a failed run leaves nothing behind for long.
const STUCK: &str = r#"#!/bin/sh
echo $$ > "$(dirname "$0")/pid"
printf '%%begin 0 0 1\n%%end 0 0 1\n'
n=0
while [ "$n" -lt 3 ]; do
  IFS= read -r line || exit 0
  n=$((n + 1))
  printf '%%begin 0 %s 1\n' "$n"
  case "$line" in
    list-windows*) printf '%s\n' '@0,1,shell' ;;
    list-panes*) printf '%s\n' '%0,@0,1,80,24,0,0,1,/dev/no-tty,/tmp' ;;
  esac
  printf '%%end 0 %s 1\n' "$n"
done
exec sleep 60
"#;

/// `HOME` is the process's, so one test at a time.
fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

/// The same for a followed session, whose attach asks seven questions. It says a window was added
/// once `say` is there, and reads again, into `read`, once `go` is.
const STUCK_FOR_A_WHILE: &str = r#"#!/bin/sh
cd "$(dirname "$0")"
echo $$ > pid
printf '%%begin 0 0 1\n%%end 0 0 1\n'
n=0
while [ "$n" -lt 7 ]; do
  IFS= read -r line || exit 0
  n=$((n + 1))
  printf '%%begin 0 %s 1\n' "$n"
  case "$line" in
    list-windows*) printf '%s\n' '@0 1 0 b25d,80x24,0,0,0 shell' ;;
    list-panes*) printf '%s\n' '%0,@0,1,80,24,0,0,1,/dev/no-tty,/tmp' ;;
  esac
  printf '%%end 0 %s 1\n' "$n"
done
n=0
while [ ! -e say ] && [ "$n" -lt 600 ]; do n=$((n + 1)); sleep 0.1; done
printf '%%window-add @9\n'
while [ ! -e go ] && [ "$n" -lt 600 ]; do n=$((n + 1)); sleep 0.1; done
exec 3>&1
exec cat > read
"#;

struct Stuck {
    dir: tempfile::TempDir,
    _home: throwaway_home::ThrowawayHome,
    state: Arc<AppState>,
    connection: String,
    pane: PaneId,
    events: Arc<Mutex<Vec<CcEvent>>>,
}

impl Stuck {
    fn attach() -> Self {
        Self::attach_to(STUCK, false)
    }

    fn attach_to(program: &str, follow: bool) -> Self {
        use std::os::unix::fs::PermissionsExt;
        let home = throwaway_home::ThrowawayHome::new();
        std::env::set_var("HOME", home.path());
        let state = AppState::new().expect("could not build application state");
        let dir = tempfile::tempdir().unwrap();
        let binary = dir.path().join("tmux");
        std::fs::write(&binary, program).unwrap();
        std::fs::set_permissions(&binary, std::fs::Permissions::from_mode(0o755)).unwrap();
        let events: Arc<Mutex<Vec<CcEvent>>> = Arc::default();
        let heard = Arc::clone(&events);
        let sink: CcEventSink = Arc::new(move |event| heard.lock().unwrap().push(event));
        let spec = Attach {
            session: "stuck".to_string(),
            binary: Some(binary),
            own: true,
            follow,
            ..Attach::default()
        };
        // Linux refuses to run a file another process still holds open for writing (`ETXTBSY`), and
        // a child forked by another test's thread holds a copy until it execs.
        let attached = (0..50)
            .find_map(|_| {
                match state
                    .tmux_cc
                    .attach_with(spec.clone(), 80, 24, Arc::clone(&sink))
                {
                    Err(ControlError::Spawn(why)) if why.contains("os error 26") => {
                        std::thread::sleep(Duration::from_millis(20));
                        None
                    }
                    attached => Some(attached.expect("the stand-in acknowledged the attach")),
                }
            })
            .expect("the stand-in could not be run");
        Self {
            dir,
            _home: home,
            state,
            connection: attached.connection_id,
            pane: PaneId::from_external(attached.panes[0].pane_id.clone()),
            events,
        }
    }

    /// `act`, on a thread of its own so that one that never returns fails the test and does not
    /// hang it.
    fn promptly<T: Send + 'static>(
        &self,
        what: &str,
        act: impl FnOnce(&AppState) -> T + Send + 'static,
    ) -> T {
        let (send, done) = mpsc::channel();
        let state = Arc::clone(&self.state);
        std::thread::spawn(move || {
            let _ = send.send(act(&state));
        });
        done.recv_timeout(PROMPT)
            .unwrap_or_else(|_| panic!("{what} waited for a client that does not read"))
    }

    fn write(&self, bytes: usize) -> Result<(), (String, String)> {
        let pane = self.pane.clone();
        self.promptly("a write", move |state| {
            write_to_pane(state, &pane, &vec![b'x'; bytes], None).map_err(|e| (e.code, e.message))
        })
    }

    /// Input until some of it is refused, and the code and sentence that say so.
    fn fill(&self) -> (String, String) {
        for _ in 0..200 {
            if let Err(why) = self.write(1024 * 1024) {
                return why;
            }
        }
        panic!("200 MiB of input were taken for a client that reads none")
    }

    /// The window was told once that control mode ended, and the client is no longer there.
    fn ended(&self) {
        let ends = || {
            let events = self.events.lock().unwrap();
            let ended = |e: &&CcEvent| matches!(e, CcEvent::Ended { .. });
            events.iter().filter(ended).count()
        };
        until("the connection's end", || (ends() > 0).then_some(()));
        assert_eq!(ends(), 1);
        assert!(!self.state.tmux_cc.holds(self.pane.as_str()));
        assert!(!runs(self.dir.path()), "the client was left running");
    }
}

impl Drop for Stuck {
    fn drop(&mut self) {
        self.state.tmux_cc.cut(&self.connection);
    }
}

fn runs(dir: &Path) -> bool {
    let pid = std::fs::read_to_string(dir.join("pid")).unwrap();
    std::process::Command::new("ps")
        .args(["-p", pid.trim()])
        .output()
        .unwrap()
        .status
        .success()
}

fn until<T>(what: &str, mut ready: impl FnMut() -> Option<T>) -> T {
    let deadline = Instant::now() + Duration::from_secs(20);
    loop {
        if let Some(it) = ready() {
            return it;
        }
        assert!(Instant::now() < deadline, "no {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

#[test]
fn a_client_that_stops_reading_holds_up_no_other_pane_and_its_own_can_be_closed() {
    let _one = one_at_a_time();
    let stuck = Stuck::attach();
    let refused = stuck.fill();
    assert_eq!(refused.0, "pane_not_sent", "{refused:?}");
    assert!(refused.1.contains("was not sent"), "{refused:?}");

    // A real terminal beside it, through the same call and the same locks.
    let other = PaneId::new();
    let shown = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&shown);
    stuck
        .state
        .terminals
        .spawn(
            terminal_core::PtyConfig::command(other.clone(), "/bin/cat", Vec::new(), None),
            Arc::new(move |event| {
                if let terminal_core::PtyEvent::Chunk(chunk) = event {
                    sink.lock().unwrap().extend_from_slice(&chunk.bytes);
                }
            }),
        )
        .unwrap();
    let to = other.clone();
    stuck
        .promptly("another pane's write", move |state| {
            write_to_pane(state, &to, b"still-here\n", None).map_err(|e| e.message)
        })
        .unwrap();
    until("the other pane's text", || {
        String::from_utf8_lossy(&shown.lock().unwrap())
            .contains("still-here")
            .then_some(())
    });

    let pane = stuck.pane.clone();
    // A size is not input, so a queue full of input does not refuse it.
    let sized = pane.clone();
    stuck
        .promptly("a resize", move |state| state.pane_resize(&sized, 100, 30))
        .unwrap();
    stuck
        .promptly("the close", move |state| state.pane_close(&pane))
        .unwrap();
    stuck.ended();
    stuck.state.terminals.close(&other).unwrap();
}

#[test]
fn a_detach_from_a_client_that_stopped_reading_ends_the_connection_and_who_waits_on_it() {
    let _one = one_at_a_time();
    let stuck = Stuck::attach();
    stuck.fill();
    let (state, connection) = (Arc::clone(&stuck.state), stuck.connection.clone());
    let waiting = std::thread::spawn(move || {
        state
            .tmux_cc
            .command(&connection, "display-message -p here")
    });
    let connection = stuck.connection.clone();
    let (send, done) = mpsc::channel();
    let state = Arc::clone(&stuck.state);
    std::thread::spawn(move || {
        let _ = send.send(state.tmux_cc.detach(&connection));
    });
    done.recv_timeout(Duration::from_secs(20))
        .expect("the detach waited for a client that does not read")
        .unwrap();
    stuck.ended();
    let answer = waiting.join().unwrap();
    assert!(matches!(answer, Err(ControlError::Ended(_))), "{answer:?}");
}

#[test]
fn a_followed_session_catches_up_with_what_its_full_queue_refused() {
    let _one = one_at_a_time();
    let stuck = Stuck::attach_to(STUCK_FOR_A_WHILE, true);
    stuck.write(1024 * 1024).unwrap();
    let cc = &stuck.state.tmux_cc;
    let open = || cc.open_pane(stuck.pane.as_str(), Arc::new(|_: &[u8]| {}));
    let refused = (0..20_000).find_map(|_| open().err());
    assert!(
        matches!(refused, Some(ControlError::NotSent)),
        "{refused:?}"
    );

    // The last few hundred bytes of room, which one size would still fit in.
    for _ in 0..40 {
        let (state, connection) = (Arc::clone(&stuck.state), stuck.connection.clone());
        std::thread::spawn(move || state.tmux_cc.command(&connection, "display-message"));
    }
    std::thread::sleep(Duration::from_millis(500));

    // A divider dragged here, and a window opened in another client.
    stuck.state.pane_resize(&stuck.pane, 70, 20).unwrap();
    std::fs::write(stuck.dir.path().join("say"), "").unwrap();
    std::thread::sleep(Duration::from_millis(500));
    std::fs::write(stuck.dir.path().join("go"), "").unwrap();

    until("the size with its layout, and the question", || {
        let read = std::fs::read_to_string(stuck.dir.path().join("read")).unwrap_or_default();
        let sized = read.split_once("\nrefresh-client -C @0:70x20\n");
        let arranged = sized.is_some_and(|(_, next)| next.starts_with("select-layout -t @0 "));
        (arranged && read.contains("\nlist-windows ")).then_some(())
    });
}
