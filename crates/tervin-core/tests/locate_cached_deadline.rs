//! `binaries::locate_cached` returns by its caller's deadline, whatever is holding it up.
//!
//! A test binary of its own because what is under test is the process's one login-PATH
//! cache and the process-wide bound on lookup workers: another binary's tests filling the
//! cache, or leaving workers alive, would change what these observe. Within this binary the
//! tests take `one_at_a_time`, and each establishes the cache state it needs: the in-flight
//! test needs a cache that holds no answer, and every other test primes it with a cached
//! *failure*, which `retry_login_search_path` can forget, rather than a success, which
//! nothing in a running process forgets.
//!
//! **No filesystem is stalled here.** The resolver `locate_cached` runs on its worker is
//! replaced, through `locate_cached_over`, by one that blocks until the test releases it.
//! It stands in for `metadata` on a mount that does not answer: what is under test is the
//! deadline, not a mount.

use std::path::PathBuf;
use std::sync::mpsc;
use std::sync::{Arc, Barrier, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use tervin_core::binaries::{self, Located};

/// How long a stalled resolver holds before it answers on its own.
const STALL: Duration = Duration::from_secs(30);

/// How late past its deadline a lookup may return and still be shown not to have waited.
///
/// Large next to a loaded runner's scheduling delay, which put one return 150 ms late on
/// CI (#392), and small next to [`STALL`] and to every deadline here, so a lookup that
/// waited for its resolver or its deadline still fails.
const SLACK: Duration = Duration::from_secs(2);

fn one_at_a_time() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|e| e.into_inner())
}

fn in_time() -> Option<Located> {
    Some(Located::Unproven {
        reason: "could not check in time".to_string(),
    })
}

/// Leave the cache holding an answer: a failure, primed without starting a shell.
fn prime_a_cached_failure() {
    if binaries::login_path_is_resolved() {
        return;
    }
    let shell = std::env::var_os("SHELL");
    std::env::remove_var("SHELL");
    binaries::prime_login_search_path();
    if let Some(shell) = shell {
        std::env::set_var("SHELL", shell);
    }
    assert!(binaries::login_path_is_resolved());
}

/// Wait until every worker a test started has ended, so the next test starts with all
/// eight slots free.
fn workers_drain() {
    let until = Instant::now() + Duration::from_secs(10);
    while binaries::lookup_workers_alive() > 0 {
        assert!(Instant::now() < until, "a lookup worker never ended");
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// A resolver that does not answer until `release` is dropped or sent to.
fn stalled(
    release: mpsc::Receiver<()>,
) -> impl FnOnce(&str, Option<&std::ffi::OsStr>, Result<&std::ffi::OsStr, &str>) -> Located
       + Send
       + 'static {
    move |_, _, _| {
        let _ = release.recv_timeout(STALL);
        Located::OnPath(PathBuf::from("/late/answer"))
    }
}

#[test]
fn a_cached_lookup_returns_by_its_deadline_while_the_login_shell_is_being_read() {
    let _one = one_at_a_time();
    workers_drain();
    // The cache must hold no answer for a probe to be in flight; a failure can be forgotten.
    binaries::retry_login_search_path();
    if binaries::login_path_is_resolved() {
        eprintln!("skipped: this process's login PATH is already answered");
        return;
    }
    let home = tempfile::tempdir().unwrap();
    std::fs::write(home.path().join(".profile"), "sleep 5\n").unwrap();
    std::env::set_var("SHELL", "/bin/sh");
    std::env::set_var("HOME", home.path());

    let probe = std::thread::spawn(binaries::prime_login_search_path);
    std::thread::sleep(Duration::from_millis(100));

    let started = Instant::now();
    let answer = binaries::locate_cached("sh", started + Duration::from_millis(200));
    let took = started.elapsed();
    assert_eq!(answer, in_time());
    assert!(took < Duration::from_secs(1), "took {took:?}");

    // Let the probe finish so the next test does not find the lock held.
    probe.join().unwrap();
    workers_drain();
}

#[test]
fn a_cached_lookup_returns_by_its_deadline_while_the_filesystem_does_not_answer() {
    let _one = one_at_a_time();
    workers_drain();
    prime_a_cached_failure();
    let (release, wait) = mpsc::channel();
    let deadline = Instant::now() + Duration::from_millis(300);
    let answer = binaries::locate_cached_over("claude", deadline, stalled(wait));
    let late = Instant::now().saturating_duration_since(deadline);
    assert_eq!(answer, in_time());
    assert!(late < SLACK, "{late:?} past the deadline");
    drop(release);
    workers_drain();
}

#[test]
fn a_second_lookup_behind_a_stalled_one_says_could_not_check_in_time_and_nothing_about_discovery() {
    let _one = one_at_a_time();
    workers_drain();
    prime_a_cached_failure();
    let (first_release, first_wait) = mpsc::channel();
    let (second_release, second_wait) = mpsc::channel();
    let deadline = Instant::now() + Duration::from_millis(300);
    let first = binaries::locate_cached_over("claude", deadline, stalled(first_wait));
    let deadline = Instant::now() + Duration::from_millis(300);
    let second = binaries::locate_cached_over("codex", deadline, stalled(second_wait));
    let late = Instant::now().saturating_duration_since(deadline);
    assert_eq!(first, in_time());
    assert_eq!(second, in_time());
    assert!(late < SLACK, "{late:?} past the deadline");
    // The reason claims no cause: nothing about a discovery or a probe in flight.
    let Some(Located::Unproven { reason }) = second else {
        unreachable!()
    };
    assert!(!reason.contains("discovery") && !reason.contains("flight"));
    drop(first_release);
    drop(second_release);
    workers_drain();
}

#[test]
fn at_most_eight_lookups_wait_at_once() {
    let _one = one_at_a_time();
    workers_drain();
    prime_a_cached_failure();
    let barrier = Arc::new(Barrier::new(9));
    let callers: Vec<_> = (0..8)
        .map(|_| {
            let barrier = barrier.clone();
            std::thread::spawn(move || {
                binaries::locate_cached_over(
                    "claude",
                    Instant::now() + Duration::from_secs(10),
                    move |_, _, _| {
                        barrier.wait();
                        Located::NotInstalled
                    },
                )
            })
        })
        .collect();
    let until = Instant::now() + Duration::from_secs(5);
    while binaries::lookup_workers_alive() < 8 {
        assert!(Instant::now() < until, "eight workers never started");
        std::thread::sleep(Duration::from_millis(5));
    }

    let started = Instant::now();
    let ninth = binaries::locate_cached_over(
        "codex",
        Instant::now() + Duration::from_secs(5),
        |_, _, _| unreachable!("a ninth worker started"),
    );
    assert_eq!(ninth, in_time());
    assert!(started.elapsed() < SLACK, "took {:?}", started.elapsed());
    assert_eq!(binaries::lookup_workers_alive(), 8);

    barrier.wait();
    for caller in callers {
        assert_eq!(caller.join().unwrap(), Some(Located::NotInstalled));
    }
    workers_drain();
}
