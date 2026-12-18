//! What one open pane costs this process, and what closing it gives back.
//!
//! Written for a measurement rather than for a threshold: every number here is read
//! off the running process with the same tools a person would use from outside it
//! (`ps` for resident set and threads, `/dev/fd` for descriptors, `pgrep -P` for
//! children), so a figure quoted from this file is one that was observed.
//!
//! Real login shells on real pseudo-terminals, because the question is about a
//! resource the kernel accounts for and a mock accounts for nothing.

use std::collections::HashSet;
use std::process::Command;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use terminal_core::{PtyConfig, PtyEvent, TerminalRegistry};
use tervin_core::PaneId;

/// How many panes each experiment opens.
///
/// Large enough that a per-pane figure is not one measurement's noise divided by one,
/// small enough that a machine already running a build is not asked for 44 login
/// shells at once.
const PANES: usize = 8;

/// How long anything here waits for something to become true.
///
/// A login shell sources the user's rc files, which on a real machine can mean a
/// version manager and a completion framework; the same twenty seconds `pty_roundtrip`
/// gives a prompt, and for the same reason.
const PATIENCE: Duration = Duration::from_secs(20);

/// One experiment at a time, because every figure here is read off *this process*.
///
/// `cargo test` runs the tests in a binary on several threads by default, and these
/// three each measure the process's own threads, descriptors and children against a
/// baseline they take first. Run together they count each other: one pane measured
/// +30 threads instead of +3, because two other experiments had eight login shells
/// open while it was taking its "after" reading.
///
/// A mutex rather than `--test-threads=1`, because the command this repository
/// documents is `cargo test --workspace --no-fail-fast` and a file that is only
/// correct under a flag nobody passes is a file that is red in CI. Other test
/// *binaries* running beside this one cost nothing: `ps -p self` and `/dev/fd` are
/// per-process, and `pgrep -P self` names only this process's own children.
static ALONE: Mutex<()> = Mutex::new(());

/// Take the lock, ignoring a poisoning left by an experiment that already failed —
/// the second failure to report is more useful than a panic about the first.
fn alone() -> MutexGuard<'static, ()> {
    ALONE
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn me() -> u32 {
    std::process::id()
}

/// Resident set in kilobytes, as `ps` reports it.
fn rss_kb() -> u64 {
    let out = Command::new("ps")
        .args(["-o", "rss=", "-p", &me().to_string()])
        .output()
        .expect("ps");
    String::from_utf8_lossy(&out.stdout)
        .trim()
        .parse()
        .unwrap_or(0)
}

/// Threads in this process.
///
/// Two implementations, because there is no portable way to ask and the wrong answer
/// here is silent. `ps -M` is BSD's "print threads" and is what macOS provides; on Linux
/// `-M` means the SELinux security context instead, so the same command returns one line
/// per *process* and this counted 0 extra threads for a pane that had started three. The
/// assertion then failed on a true statement about the wrong number.
///
/// Linux has the better answer anyway: `/proc/self/task` holds one directory per thread,
/// which needs no subprocess and cannot be confused with anything.
fn threads() -> usize {
    #[cfg(target_os = "linux")]
    {
        // `me()` is this process, and `/proc/self` is the same thing without a lookup.
        std::fs::read_dir("/proc/self/task")
            .map(|d| d.count())
            .unwrap_or(0)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let out = Command::new("ps")
            .args(["-M", "-p", &me().to_string()])
            .output()
            .expect("ps -M");
        String::from_utf8_lossy(&out.stdout)
            .lines()
            .count()
            .saturating_sub(1)
    }
}

/// The names of this process's threads, on the platform that can answer.
///
/// `/proc/self/task/<tid>/comm` is where Linux keeps the name a thread was given, so the
/// three this crate spawns can be told apart from anything a library or libc started. It
/// truncates at 15 characters, which is why the match below is a prefix rather than a
/// whole name.
///
/// macOS has no cheap equivalent — `ps -M` prints one line a thread and no names — so
/// this returns nothing there and the assertion falls back to the count alone.
fn thread_names() -> Vec<String> {
    #[cfg(target_os = "linux")]
    {
        let mut names = Vec::new();
        if let Ok(dir) = std::fs::read_dir("/proc/self/task") {
            for task in dir.flatten() {
                if let Ok(name) = std::fs::read_to_string(task.path().join("comm")) {
                    names.push(name.trim().to_string());
                }
            }
        }
        names.sort();
        names
    }
    #[cfg(not(target_os = "linux"))]
    {
        Vec::new()
    }
}

/// Open descriptors. `/dev/fd` lists the *calling* process's own table on macOS, and is
/// a symlink to `/proc/self/fd` on Linux, which is the same thing — so this needs no
/// privilege and no `lsof` on either. The `read_dir` handle itself is one of them, which
/// is why every figure below is a difference rather than an absolute.
fn open_fds() -> usize {
    std::fs::read_dir("/dev/fd").map(|d| d.count()).unwrap_or(0)
}

/// Direct child processes of this one.
fn children() -> HashSet<u32> {
    let out = Command::new("pgrep")
        .args(["-P", &me().to_string()])
        .output()
        .expect("pgrep");
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|l| l.trim().parse().ok())
        .collect()
}

/// `pgrep` and `ps` are themselves children while they run, so a count taken during
/// one is off by one. Settle first.
fn settled_children() -> HashSet<u32> {
    let mut last = children();
    let deadline = Instant::now() + Duration::from_secs(2);
    loop {
        std::thread::sleep(Duration::from_millis(60));
        let now = children();
        if now == last || Instant::now() > deadline {
            return now;
        }
        last = now;
    }
}

fn wait_until(mut done: impl FnMut() -> bool) -> bool {
    let deadline = Instant::now() + PATIENCE;
    while Instant::now() < deadline {
        if done() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    done()
}

/// Open `count` login shells and wait until every one of them has spoken.
fn open_panes(registry: &TerminalRegistry, count: usize) -> Vec<PaneId> {
    let spoke: Arc<parking_lot::Mutex<HashSet<String>>> = Arc::default();
    let mut ids = Vec::new();
    for _ in 0..count {
        let id = PaneId::new();
        let spoke = Arc::clone(&spoke);
        let sink: Arc<dyn Fn(PtyEvent) + Send + Sync> = Arc::new(move |event| {
            if let PtyEvent::Chunk(chunk) = event {
                spoke.lock().insert(chunk.pane_id.to_string());
            }
        });
        registry
            .spawn(PtyConfig::login_shell(id.clone(), None), sink)
            .expect("spawn a login shell");
        ids.push(id);
    }
    // A pane that has not printed a prompt has not finished starting, and measuring
    // there would count a shell still sourcing its rc files as a shell at rest.
    let all_spoke = wait_until(|| spoke.lock().len() == count);
    assert!(
        all_spoke,
        "only {} of {count} panes produced output within {PATIENCE:?}",
        spoke.lock().len()
    );
    ids
}

#[test]
fn closing_a_pane_returns_the_shell_the_threads_and_the_descriptors_it_took() {
    let _alone = alone();
    let registry = TerminalRegistry::new();

    let base_children = settled_children();
    let base_threads = threads();
    let base_fds = open_fds();
    let base_rss = rss_kb();

    let ids = open_panes(&registry, PANES);

    let open_children = settled_children();
    let open_threads = threads();
    let fds_open = open_fds();
    let open_rss = rss_kb();

    let new_children = open_children.difference(&base_children).count();
    println!("--- {PANES} panes open ---");
    println!(
        "children  {} -> {} (+{new_children}, {:.1}/pane)",
        base_children.len(),
        open_children.len(),
        new_children as f64 / PANES as f64
    );
    println!(
        "threads   {base_threads} -> {open_threads} (+{}, {:.1}/pane)",
        open_threads - base_threads,
        (open_threads - base_threads) as f64 / PANES as f64
    );
    println!(
        "fds       {base_fds} -> {fds_open} (+{}, {:.1}/pane)",
        fds_open - base_fds,
        (fds_open - base_fds) as f64 / PANES as f64
    );
    println!(
        "rss       {base_rss} KB -> {open_rss} KB (+{} KB, {:.0} KB/pane)",
        open_rss.saturating_sub(base_rss),
        open_rss.saturating_sub(base_rss) as f64 / PANES as f64
    );

    assert_eq!(
        new_children, PANES,
        "each pane should be exactly one direct child"
    );
    assert_eq!(registry.len(), PANES);

    for id in &ids {
        registry.close(id).expect("close");
    }

    // A killed shell is reaped by the pump thread, which is watching for the reader's
    // EOF. Waiting on the *process* going is what makes this a claim about the shell
    // rather than about the map.
    let gone = wait_until(|| settled_children().difference(&base_children).count() == 0);
    let after_children = settled_children();
    let after_threads = threads();
    let after_fds = open_fds();
    let after_rss = rss_kb();

    println!("--- after closing all {PANES} ---");
    println!(
        "children  {} (leaked {})",
        after_children.len(),
        after_children.difference(&base_children).count()
    );
    println!("threads   {after_threads} (baseline {base_threads})");
    println!("fds       {after_fds} (baseline {base_fds})");
    println!("rss       {after_rss} KB (baseline {base_rss} KB, open {open_rss} KB)");

    assert!(gone, "shells survived their panes being closed");
    assert_eq!(registry.len(), 0, "registry still holds closed panes");
    assert_eq!(
        after_children.difference(&base_children).count(),
        0,
        "closing every pane left a shell behind"
    );
    assert_eq!(
        after_threads, base_threads,
        "closing every pane left a thread behind"
    );
    assert_eq!(
        after_fds, base_fds,
        "closing every pane left a descriptor behind"
    );
}

/// Ten open-and-close cycles, so a leak too small to see once is visible ten times over.
#[test]
fn repeated_open_and_close_returns_to_the_same_baseline() {
    let _alone = alone();
    const CYCLES: usize = 6;
    /// Fewer than `PANES` per cycle: this test is about what is left behind, and six
    /// cycles of four is the same 24 shells started and stopped as three of eight, at
    /// a quarter of the peak load on a machine that may also be building.
    const PER_CYCLE: usize = 4;
    let registry = TerminalRegistry::new();

    // One warm-up cycle first: the first shell a process opens pulls in libraries and
    // grows the allocator's arenas, and counting that as a leak would be reading
    // start-up cost as growth.
    for id in open_panes(&registry, PER_CYCLE) {
        registry.close(&id).expect("close");
    }
    wait_until(|| registry.is_empty() && settled_children().is_empty());

    let base_children = settled_children();
    let base_threads = threads();
    let base_fds = open_fds();
    let base_rss = rss_kb();

    for cycle in 0..CYCLES {
        for id in open_panes(&registry, PER_CYCLE) {
            registry.close(&id).expect("close");
        }
        wait_until(|| settled_children().difference(&base_children).count() == 0);
        println!(
            "cycle {cycle}: rss {} KB, threads {}, fds {}, children {}",
            rss_kb(),
            threads(),
            open_fds(),
            settled_children().len()
        );
    }

    let after_rss = rss_kb();
    println!(
        "--- {CYCLES} cycles of {PER_CYCLE} panes ({} panes total) ---",
        CYCLES * PER_CYCLE
    );
    println!("rss     {base_rss} KB -> {after_rss} KB");
    println!("threads {base_threads} -> {}", threads());
    println!("fds     {base_fds} -> {}", open_fds());

    assert_eq!(
        settled_children().difference(&base_children).count(),
        0,
        "{CYCLES} cycles left shells behind"
    );
    assert_eq!(
        threads(),
        base_threads,
        "{CYCLES} cycles left threads behind"
    );
    assert_eq!(
        open_fds(),
        base_fds,
        "{CYCLES} cycles left descriptors behind"
    );
}

/// What a pane costs while it is open, stated per pane so the report has a number.
///
/// Not an assertion about a budget: there is no figure in the product that this is
/// allowed to exceed, and inventing one here would turn a measurement into a gate.
#[test]
fn a_pane_costs_four_threads_and_three_descriptors_while_it_is_open() {
    let _alone = alone();
    let registry = TerminalRegistry::new();
    let base_threads = threads();
    let base_fds = open_fds();

    let id = PaneId::new();
    let spoke: Arc<parking_lot::Mutex<bool>> = Arc::default();
    let flag = Arc::clone(&spoke);
    let sink: Arc<dyn Fn(PtyEvent) + Send + Sync> = Arc::new(move |event| {
        if matches!(event, PtyEvent::Chunk(_)) {
            *flag.lock() = true;
        }
    });
    registry
        .spawn(PtyConfig::login_shell(id.clone(), None), sink)
        .expect("spawn");
    assert!(wait_until(|| *spoke.lock()), "the shell never spoke");

    let threads_open = threads() - base_threads;
    let fds_open = open_fds() - base_fds;
    let names = thread_names();
    println!("one pane: +{threads_open} threads, +{fds_open} descriptors");
    if !names.is_empty() {
        println!("threads now: {}", names.join(", "));
    }

    // Reader, pump, writer, termios watcher — the four `thread::Builder` calls in
    // `pty.rs`, and named in the assertion because a change here is a change in what a
    // pane costs and should have to be written down again. It was three until spec 037:
    // the writer is what keeps a pane whose program is not reading from stopping every
    // other pane on its daemon connection.
    //
    // **Counted by name where the platform will say them, and as a difference only where
    // it will not.** A difference is what this used to be on both, and on Linux it is not
    // a measurement of this pane: the harness runs several tests in one process, so
    // `/proc/self/task` gains and loses their threads between the two readings. The first
    // Linux run of this suite measured +4 and the second +2, with the names showing three
    // of ours beside `a_pane_costs_th`, `pane_lifecycle_` and `repeated_open_a` — other
    // tests in this binary, caught mid-flight. Neither number was about a pane, and
    // pinning either would have pinned the scheduler.
    //
    // Names make it exact rather than approximate, which is why this is not simply a
    // looser bound: four threads whose names begin `tervin-pty-` is the claim the test
    // title makes, and nothing another test does can move it.
    if names.is_empty() {
        // macOS: `ps -M` prints one line a thread and no names, and the suite is quiet
        // enough here that the difference has always been exact.
        assert_eq!(threads_open, 4, "reader, pump, writer and termios watcher");
    } else {
        let ours: Vec<&String> = names
            .iter()
            .filter(|n| n.starts_with("tervin-pty-"))
            .collect();
        assert_eq!(
            ours.len(),
            4,
            "reader, pump, writer and termios watcher; ours: {ours:?}; all: {}",
            names.join(", ")
        );
    }
    // Master, the reader's clone of it, and the writer's. Three because the reader
    // thread and the writer both need one they own; the slave is closed after the
    // fork.
    assert_eq!(fds_open, 3, "master, reader clone, writer clone");

    registry.close(&id).expect("close");
}
