//! Connections the user has named, and where they are kept.
//!
//! A saved connection is the first thing in `session-manager` that Tervin has to
//! remember. [`Connections::discover`] keeps nothing: it re-reads `~/.ssh/config`,
//! `/etc/shells` and tmux on every call, which is right for a list of what exists
//! on the machine and useless for a list of what the user has chosen to keep.
//!
//! It lives in the workspace database's key-value table — the one behind
//! `settings_get`/`settings_set` — rather than in a fourth config file. The
//! database is already opened at startup, already pruned, already backed up with
//! the session; a new dotfile would be a fourth thing to find, to migrate and to
//! explain.
//!
//! ## Rows this version cannot read are not deleted
//!
//! The stored value is a JSON array, and every read parses it one element at a
//! time. A row that fails — written by a later version, or hand-edited — is
//! reported as a sentence and is *carried through the next write untouched*. The
//! obvious implementation reads `Vec<ConnectionProfile>` and writes back what it
//! read, which silently deletes anything it did not understand the first time
//! somebody renames an unrelated profile. Dropping what cannot be classified is
//! the failure mode the honesty rule names, and it applies to stored rows as much
//! as to events.

use block_engine::Store;
use serde::Serialize;
use serde_json::Value;
use session_manager::{ConnectionProfile, LaunchSpec, ShellProfile};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};
use tervin_core::requests::{asked, Feature, To};

/// The settings key the array is stored under.
///
/// Namespaced like the other keys in that table (`appearance`, `listColumnWidth`)
/// rather than given a table of its own: this is a short list of user choices, not
/// a queryable entity, and a schema migration for it would be ceremony.
pub const STORE_KEY: &str = "connectionProfiles";

/// A saved connection, together with what it would run right now.
///
/// The spec is resolved on read rather than stored, so a row previews the command
/// the current config produces — see [`ConnectionProfile::to_launch`]. `remote`
/// comes from [`session_manager::SessionKind::is_remote`] rather than being
/// decided again in the UI, because two copies of that rule is how a pane ends up
/// treated as local while it is on someone else's machine.
#[derive(Debug, Clone, Serialize)]
pub struct SavedConnection {
    pub profile: ConnectionProfile,
    pub spec: LaunchSpec,
    pub remote: bool,
}

/// Everything in the saved list, including what could not be read.
#[derive(Debug, Clone, Default, Serialize)]
pub struct SavedConnections {
    pub profiles: Vec<SavedConnection>,
    /// One sentence per row that did not parse. Rendered verbatim.
    ///
    /// Never empty *and* silent: a stored connection that has stopped working is
    /// exactly the thing a user would otherwise notice by its absence.
    pub unreadable: Vec<String>,
}

/// Read the saved list, resolving each row into the command it runs.
pub fn load(store: &Store, shells: &[ShellProfile]) -> Result<SavedConnections, String> {
    match read_rows(store)? {
        Rows::Array(rows) => Ok(assemble(rows, Vec::new(), shells)),
        Rows::Unreadable(complaint) => Ok(SavedConnections {
            profiles: Vec::new(),
            unreadable: vec![complaint],
        }),
    }
}

/// Add a connection, or replace the one with the same id.
///
/// Returns the whole list, because the caller is a UI that has just changed it and
/// would otherwise have to ask again — and because the answer includes whether
/// anything else in the list is unreadable, which the caller cannot know.
pub fn save(
    store: &Store,
    profile: ConnectionProfile,
    shells: &[ShellProfile],
) -> Result<SavedConnections, String> {
    if let Some(problem) = profile.problem() {
        return Err(problem);
    }

    let mut rows = writable(store)?;
    let value = serde_json::to_value(&profile).map_err(|e| e.to_string())?;
    match rows.iter().position(|row| id_of(row) == Some(&profile.id)) {
        // Replaced in place: a rename keeps a connection where the user last saw it
        // rather than moving it to the bottom of the list.
        Some(index) => rows[index] = value,
        None => rows.push(value),
    }
    write_rows(store, &rows)?;
    Ok(assemble(rows, Vec::new(), shells))
}

/// Forget one connection.
///
/// An id that is not there is not an error: two windows can delete the same row,
/// and the second one asking for a state that already holds is not a failure.
pub fn delete(
    store: &Store,
    id: &str,
    shells: &[ShellProfile],
) -> Result<SavedConnections, String> {
    let mut rows = writable(store)?;
    rows.retain(|row| id_of(row) != Some(id));
    write_rows(store, &rows)?;
    Ok(assemble(rows, Vec::new(), shells))
}

/// The stored value: an array of rows, or a reason it is not one.
enum Rows {
    Array(Vec<Value>),
    Unreadable(String),
}

/// The raw array as stored.
///
/// Kept as `Value`s rather than parsed profiles for the reason in the module
/// header: these are what gets written back, so a row this version cannot read
/// still survives a write.
fn read_rows(store: &Store) -> Result<Rows, String> {
    let Some(raw) = store.kv_get(STORE_KEY).map_err(|e| e.to_string())? else {
        return Ok(Rows::Array(Vec::new()));
    };
    Ok(match serde_json::from_str::<Vec<Value>>(&raw) {
        Ok(rows) => Rows::Array(rows),
        Err(e) => Rows::Unreadable(format!(
            "Your saved connections could not be read ({e}), so none are offered. Nothing \
             has been deleted."
        )),
    })
}

/// The rows, or a refusal — for the two paths that are about to write.
///
/// A value that did not parse cannot be edited: replacing it with a list built from
/// the part this version understood, which is none of it, would delete the user's
/// connections as a side effect of saving an unrelated one. So a write refuses and
/// says so, and the stored value stays where it is until somebody looks at it.
fn writable(store: &Store) -> Result<Vec<Value>, String> {
    match read_rows(store)? {
        Rows::Array(rows) => Ok(rows),
        Rows::Unreadable(complaint) => Err(format!(
            "{complaint} Saving now would replace them, so nothing was saved."
        )),
    }
}

fn write_rows(store: &Store, rows: &[Value]) -> Result<(), String> {
    let text = serde_json::to_string(rows).map_err(|e| e.to_string())?;
    store.kv_set(STORE_KEY, &text).map_err(|e| e.to_string())
}

fn id_of(row: &Value) -> Option<&str> {
    row.get("id").and_then(Value::as_str)
}

/// Turn stored rows into what the UI renders, one row at a time.
fn assemble(
    rows: Vec<Value>,
    mut unreadable: Vec<String>,
    shells: &[ShellProfile],
) -> SavedConnections {
    let mut profiles = Vec::new();
    for row in rows {
        match serde_json::from_value::<ConnectionProfile>(row.clone()) {
            Ok(profile) => {
                let spec = profile.to_launch(shells);
                profiles.push(SavedConnection {
                    remote: profile.kind.is_remote(),
                    profile,
                    spec,
                });
            }
            Err(e) => unreadable.push(match row.get("label").and_then(Value::as_str) {
                // Named where it can be, because "one of your connections" sends
                // somebody looking through all of them.
                Some(label) => format!(
                    "The saved connection \"{label}\" could not be read ({e}), so it is not \
                     offered. It has been left as it is."
                ),
                None => format!(
                    "A saved connection could not be read ({e}), so it is not offered. It has \
                     been left as it is."
                ),
            }),
        }
    }
    SavedConnections {
        profiles,
        unreadable,
    }
}

// ============================================================ port forwards
//
// The other thing this module holds for the Connections panel: the ssh children
// carrying a host's declared forwards. Starting one is spawning the user's own
// `ssh -N <alias>` — ssh reads the same config the panel displayed, so the
// forwards that come up are exactly the declarations the parser listed, proven
// against a real sshd in `session-manager/tests/real_ssh.rs`. The registry's own
// mechanics — one child per alias, an exit observed rather than assumed, a stop
// that is a kill — are proven below against real child processes.

/// How much of ssh's stderr is kept per forward connection.
///
/// ssh's refusals are one or two short sentences — "Permission denied
/// (publickey).", "bind [127.0.0.1]:8080: Address already in use" — so two
/// kilobytes holds everything a user needs to know why a connection died, while
/// being small enough to keep for every forward for the life of the process.
const STDERR_KEPT: usize = 2048;

/// One managed forward connection: the child, and what it has said on stderr.
struct ForwardChild {
    child: Child,
    /// Drained by a thread from the moment of the spawn, for two reasons: a full
    /// pipe would stall ssh silently, and ssh's own words are the difference
    /// between reporting "exit status: 255" and reporting why.
    stderr: Arc<Mutex<Vec<u8>>>,
    /// The drain's own handle, so a reader can wait for it to finish.
    ///
    /// Without this the second reason above is a race rather than a guarantee.
    /// `try_wait` can see the child gone while the drain thread has not yet been
    /// scheduled to read what it wrote, and `exited_detail` then composes the exit
    /// code with no words beside it — the exact half-report the comment above says
    /// this field exists to prevent. macOS happens to win that race and Linux does
    /// not: the first Linux run of this suite failed on
    /// `an_exit_is_observed_with_the_childs_own_words_never_assumed`, with a fake
    /// ssh that wrote "Permission denied (publickey)." and exited 255, and got back
    /// "exited (exit status: 255)".
    drain: Option<std::thread::JoinHandle<()>>,
}

impl ForwardChild {
    /// Wait for the stderr drain to reach EOF, once the child is known to be gone.
    ///
    /// Only safe to call after the child has exited, which is what closes the write
    /// end of the pipe and lets the drain's `read` return 0. Called before every
    /// reading of `stderr` that accompanies an exit status, and idempotent because
    /// the handle is taken.
    fn settle_stderr(&mut self) {
        if let Some(handle) = self.drain.take() {
            // A drain that panicked has still released the buffer, and its words are
            // whatever reached it. Reporting the exit is worth more than the panic.
            let _ = handle.join();
        }
    }
}

/// Every forward connection this process has started, by alias.
///
/// The invariant is per-process — one managed connection per alias, because a
/// second would race the first for the same listen ports — and a process-wide map
/// is that invariant stated as a type. Module state rather than a field on
/// `AppState` so the tests below exercise the same registry the commands use, with
/// no Tauri context; a `BTreeMap` so status answers arrive in one order.
static FORWARDS: LazyLock<Mutex<BTreeMap<String, ForwardChild>>> =
    LazyLock::new(|| Mutex::new(BTreeMap::new()));

/// The registry, poison ignored on purpose: a panic elsewhere while holding the
/// lock leaves the map intact — the children and their handles are still what they
/// were — so the flag carries nothing this registry would act on, and propagating
/// it would turn one dead thread into a Connections panel that cannot answer.
fn registry() -> MutexGuard<'static, BTreeMap<String, ForwardChild>> {
    match FORWARDS.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    }
}

/// What one forward connection's process is doing, as observed just now.
///
/// Two states and no third: `Running` is `try_wait` returning nothing at the
/// moment the answer was assembled, and `Exited` carries the status the kernel
/// reported plus ssh's own last words. There is deliberately no "forwards
/// established" state — ssh does not report one — which is why the invocation
/// carries `ExitOnForwardFailure`: a connection whose forwards failed becomes an
/// observable exit instead of a live process claiming a tunnel it does not have.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum ForwardState {
    Running { pid: u32 },
    Exited { detail: String },
}

/// One row of the status answer: which alias, and what its process is doing.
#[derive(Debug, Clone, Serialize)]
pub struct ForwardRun {
    pub alias: String,
    pub state: ForwardState,
}

/// Start the connection that carries `alias`'s declared forwards.
///
/// Refused while one is already running: a second `ssh -N` to the same alias would
/// race the first for the same listen ports and lose, and the loser's exit would
/// read as the tunnel dying. An entry that has already exited is replaced — its
/// detail has been on screen since the status poll that observed it.
pub fn forward_start(alias: &str) -> Result<ForwardRun, String> {
    let located = tervin_core::binaries::locate("ssh");
    let Some(program) = located.path().map(Path::to_path_buf) else {
        return Err(located
            .note("ssh")
            .unwrap_or_else(|| "ssh could not be found".to_string()));
    };
    forward_start_with(&program, alias)
}

/// The spawn half of [`forward_start`], with the program as a parameter so the
/// tests can hold the registry against a real child process on a machine whose
/// `ssh` must not be asked to connect anywhere.
fn forward_start_with(program: &Path, alias: &str) -> Result<ForwardRun, String> {
    let mut held = registry();

    if let Some(existing) = held.get_mut(alias) {
        match existing.child.try_wait() {
            Ok(None) => {
                return Err(format!(
                    "A forward connection to \"{alias}\" is already running (pid {}). \
                     Stop it before starting another.",
                    existing.child.id()
                ));
            }
            // Exited, or unobservable — either way this entry is not a live
            // connection, and the new spawn below is what the user asked for.
            Ok(Some(_)) | Err(_) => {
                held.remove(alias);
            }
        }
    }

    let mut child = Command::new(program)
        .args(session_manager::ssh::forward_args(alias))
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not start {}: {e}", program.display()))?;

    let stderr = Arc::new(Mutex::new(Vec::new()));
    let drain = child
        .stderr
        .take()
        .map(|pipe| drain_stderr(pipe, Arc::clone(&stderr)));

    asked(Feature::SshForward, "ssh", To::Alias(alias));

    let pid = child.id();
    held.insert(
        alias.to_string(),
        ForwardChild {
            child,
            stderr,
            drain,
        },
    );

    Ok(ForwardRun {
        alias: alias.to_string(),
        state: ForwardState::Running { pid },
    })
}

/// Stop the forward connection to `alias`, and say what was observed.
///
/// A running child is killed and reaped; one that had already exited is simply
/// forgotten, with the exit it already reported. An alias this process holds
/// nothing for is a stated refusal rather than a silent success, because the
/// button that calls this only exists beside a row the status answer named.
pub fn forward_stop(alias: &str) -> Result<ForwardRun, String> {
    let mut held = registry();
    let Some(mut entry) = held.remove(alias) else {
        return Err(format!(
            "No forward connection to \"{alias}\" is held by this window."
        ));
    };
    drop(held);

    let detail = match entry.child.try_wait() {
        // Still running: the stop is a kill, and the status reported is the one
        // the kernel hands back for it — observed, not assumed.
        Ok(None) => {
            let _ = entry.child.kill();
            match entry.child.wait() {
                Ok(status) => {
                    entry.settle_stderr();
                    exited_detail("stopped", status, &entry.stderr)
                }
                Err(e) => format!("stopped, but the exit could not be read: {e}"),
            }
        }
        Ok(Some(status)) => {
            entry.settle_stderr();
            exited_detail("had already exited", status, &entry.stderr)
        }
        Err(e) => format!("its state could not be read: {e}"),
    };

    Ok(ForwardRun {
        alias: alias.to_string(),
        state: ForwardState::Exited { detail },
    })
}

/// Kill and reap every forward connection this process holds. Returns how many.
///
/// Called from the run loop's `Exit`, and it is the half without which the registry's
/// invariant is only a claim about one run. `ssh -N` is a child nothing reaps: quitting
/// Tervin reparents it to launchd, and it goes on holding the listen ports with no
/// interface anywhere aware of it — the panel that said "Stop kills that process" is
/// gone, and the next launch's panel shows no forwards while the tunnels are still up.
/// What that costs is not just a stray process: the next Start races the orphan for the
/// same ports and, under `ExitOnForwardFailure`, dies with "Address already in use", so
/// a working tunnel is presented as a connection that failed.
///
/// The same kill-and-wait [`forward_stop`] performs, over the whole map, and nothing is
/// reported anywhere — the window is on its way out and there is no surface left to say
/// it on. A process killed outright still orphans these children, which is the reason
/// this is written as what it is rather than as a guarantee.
pub fn forwards_stop_all() -> usize {
    let mut held = registry();
    let mut ended = 0;
    for (_, mut entry) in std::mem::take(&mut *held) {
        // Only a child still running is killed; one that already exited is reaped by
        // `try_wait` having observed it, and killing a reaped pid could name a
        // process this registry never started.
        if matches!(entry.child.try_wait(), Ok(None)) {
            let _ = entry.child.kill();
            let _ = entry.child.wait();
            ended += 1;
        }
    }
    ended
}

/// Every forward connection this process holds, each observed just now.
///
/// Exited entries stay listed — with ssh's own words — until stopped or replaced,
/// because a tunnel that died while nobody was looking is exactly the row that
/// must not vanish from the panel.
pub fn forwards_status() -> Vec<ForwardRun> {
    let mut held = registry();
    held.iter_mut()
        .map(|(alias, entry)| {
            let state = match entry.child.try_wait() {
                Ok(None) => ForwardState::Running {
                    pid: entry.child.id(),
                },
                Ok(Some(status)) => {
                    // The child is gone, so its end of the pipe is closed and the drain
                    // is about to see EOF. Waiting for it here is what makes "with ssh's
                    // own words" above a guarantee rather than a race.
                    entry.settle_stderr();
                    ForwardState::Exited {
                        detail: exited_detail("exited", status, &entry.stderr),
                    }
                }
                Err(e) => ForwardState::Exited {
                    detail: format!("its state could not be read: {e}"),
                },
            };
            ForwardRun {
                alias: alias.clone(),
                state,
            }
        })
        .collect()
}

/// Read the child's stderr to EOF on a thread of its own, keeping the tail.
fn drain_stderr(
    mut pipe: std::process::ChildStderr,
    kept: Arc<Mutex<Vec<u8>>>,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut buf = [0u8; 256];
        while let Ok(n) = pipe.read(&mut buf) {
            if n == 0 {
                break;
            }
            let Ok(mut held) = kept.lock() else { break };
            held.extend_from_slice(&buf[..n]);
            if held.len() > STDERR_KEPT {
                let excess = held.len() - STDERR_KEPT;
                held.drain(..excess);
            }
        }
    })
}

/// "`verb` (`status`): ssh's last words", or just the first half when it said none.
fn exited_detail(verb: &str, status: std::process::ExitStatus, stderr: &Mutex<Vec<u8>>) -> String {
    let words = match stderr.lock() {
        Ok(held) => String::from_utf8_lossy(&held).to_string(),
        Err(poisoned) => String::from_utf8_lossy(&poisoned.into_inner()).to_string(),
    };
    // The last few lines, because ssh prints its reason last and a banner first.
    let tail: Vec<&str> = words.lines().rev().take(3).collect();
    let tail: Vec<&str> = tail.into_iter().rev().collect();
    if tail.is_empty() {
        format!("{verb} ({status})")
    } else {
        format!("{verb} ({status}): {}", tail.join(" | "))
    }
}

// ============================================================ sftp

/// What the file explorer claims about SFTP, from the one place that knows.
///
/// `Partial` rather than `Unsupported`, because the capability the user actually
/// wants — files moving to and from the host — exists on this machine through the
/// same config Tervin already reads; Tervin just is not the one doing the
/// transfer. The note is shown verbatim in the Connections panel, and
/// `CapabilityLevel::Partial` carrying its note by construction is what keeps this
/// declaration from ever shrinking to an unexplained absence.
pub fn sftp_capability() -> tervin_core::CapabilityLevel {
    tervin_core::CapabilityLevel::partial(
        "Tervin launches your own ssh and does not transfer files; use sftp or scp, \
         which obey the same config.",
    )
}

#[cfg(test)]
mod forward_tests {
    //! The registry against real child processes.
    //!
    //! What is real here is the thing under test: spawn, observe, kill, reap, and
    //! the stderr tail, all against genuine processes. What is deliberately not
    //! real is `ssh` itself — a unit test must not ask the contributor's ssh to
    //! resolve an alias against their own `~/.ssh/config` — and the join this
    //! substitution leaves open is closed by `session-manager/tests/real_ssh.rs`,
    //! where the same invocation runs the real client against a real sshd.

    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::path::PathBuf;
    use std::sync::MutexGuard;
    use std::time::{Duration, Instant};

    /// One registry test at a time.
    ///
    /// The registry is process-global on purpose — that is the invariant it states —
    /// and `forwards_stop_all` empties the whole of it, so a test holding a live child
    /// under its own alias would have it killed out from under it by a concurrent run.
    /// Unique aliases are enough to keep the per-alias tests apart and are not enough
    /// for that one.
    fn one_at_a_time() -> MutexGuard<'static, ()> {
        static LOCK: Mutex<()> = Mutex::new(());
        // A poisoned lock only means an earlier test panicked while holding it; every
        // test here starts by spawning its own children.
        LOCK.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Whether a pid names a live process, asked of the kernel rather than of the
    /// registry — the registry has already forgotten the entry by the time this
    /// matters, and "we removed the row" is not the claim.
    fn still_running(pid: u32) -> bool {
        std::process::Command::new("/bin/ps")
            .args(["-p", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    }

    /// A stand-in ssh: a real executable that ignores its arguments.
    fn fake_ssh(dir: &tempfile::TempDir, body: &str) -> PathBuf {
        let path = dir.path().join("fake-ssh");
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).expect("could not write the script");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
            .expect("could not mark the script executable");
        path
    }

    /// Poll the status answer until `alias` reports the state `accept` recognises.
    fn await_state(alias: &str, accept: impl Fn(&ForwardState) -> bool) -> ForwardState {
        // Long enough for a shell script to run on a loaded machine, short enough
        // that a wrong claim fails the suite rather than stalling it.
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Some(row) = forwards_status().into_iter().find(|r| r.alias == alias) {
                if accept(&row.state) {
                    return row.state;
                }
            }
            assert!(
                Instant::now() < deadline,
                "{alias} never reached the awaited state"
            );
            std::thread::sleep(Duration::from_millis(25));
        }
    }

    #[test]
    fn a_second_start_for_the_same_alias_is_refused_while_the_first_runs() {
        let _lock = one_at_a_time();
        let dir = tempfile::tempdir().expect("no tempdir");
        // Sleeps far longer than any test run: the child is alive until killed.
        let script = fake_ssh(&dir, "sleep 600");
        let alias = "unit-refuse-double-start";

        let first = forward_start_with(&script, alias).expect("first start failed");
        assert!(matches!(first.state, ForwardState::Running { .. }));

        let second = forward_start_with(&script, alias);
        // The refused one asked `ssh` for nothing.
        let listed = tervin_core::requests::read().requests;
        let to = |row: &&tervin_core::requests::Request| row.to.as_deref() == Some(alias);
        assert_eq!(listed.iter().filter(to).count(), 1);
        let refusal = second.expect_err("a second start was not refused");
        assert!(
            refusal.contains("already running"),
            "the refusal does not say why: {refusal}"
        );

        let stopped = forward_stop(alias).expect("stop failed");
        assert!(matches!(stopped.state, ForwardState::Exited { .. }));
        assert!(
            !forwards_status().iter().any(|r| r.alias == alias),
            "a stopped forward is still listed"
        );
    }

    #[test]
    fn an_exit_is_observed_with_the_childs_own_words_never_assumed() {
        let _lock = one_at_a_time();
        let dir = tempfile::tempdir().expect("no tempdir");
        let script = fake_ssh(&dir, "echo 'Permission denied (publickey).' >&2\nexit 255");
        let alias = "unit-exit-observed";

        forward_start_with(&script, alias).expect("start failed");
        let state = await_state(alias, |s| matches!(s, ForwardState::Exited { .. }));

        let ForwardState::Exited { detail } = state else {
            unreachable!("await_state only accepts Exited here");
        };
        assert!(
            detail.contains("255"),
            "the exit code is not reported: {detail}"
        );
        assert!(
            detail.contains("Permission denied"),
            "the child's own words are not reported: {detail}"
        );

        // Gone once stopped: the row was read, the entry is not kept forever.
        forward_stop(alias).expect("stop of an exited forward failed");
        assert!(!forwards_status().iter().any(|r| r.alias == alias));
    }

    #[test]
    fn stopping_an_alias_nothing_is_held_for_is_a_stated_refusal() {
        let _lock = one_at_a_time();
        let refusal =
            forward_stop("unit-never-started").expect_err("a stop with nothing to stop succeeded");
        assert!(refusal.contains("No forward connection"), "{refusal}");
    }

    #[test]
    fn quitting_kills_the_forward_children_rather_than_leaving_them_to_launchd() {
        let _lock = one_at_a_time();
        let dir = tempfile::tempdir().expect("no tempdir");
        // Outlives any test run, so anything still alive at the end is alive because
        // nothing killed it.
        let script = fake_ssh(&dir, "sleep 600");

        let first = forward_start_with(&script, "unit-exit-a").expect("first start failed");
        let second = forward_start_with(&script, "unit-exit-b").expect("second start failed");
        let (ForwardState::Running { pid: pid_a }, ForwardState::Running { pid: pid_b }) =
            (first.state, second.state)
        else {
            panic!("a fresh start did not report a running process");
        };
        assert!(still_running(pid_a) && still_running(pid_b));

        // What the run loop calls on the way out.
        assert_eq!(forwards_stop_all(), 2, "not every held forward was ended");

        // Asked of the kernel: an emptied registry proves only that Tervin stopped
        // knowing about the children, which is precisely the failure — a tunnel
        // holding its listen ports with no interface anywhere aware of it.
        assert!(
            !still_running(pid_a) && !still_running(pid_b),
            "an ssh forward outlived the process that started it"
        );
        assert!(
            forwards_status().is_empty(),
            "a stopped forward is still listed"
        );

        // And the invariant survives it: the alias is startable again, which is the
        // thing the orphan used to take away by holding the ports.
        let again = forward_start_with(&script, "unit-exit-a").expect("restart after exit failed");
        assert!(matches!(again.state, ForwardState::Running { .. }));
        forwards_stop_all();
    }

    #[test]
    fn sftp_is_declared_partial_and_the_note_names_what_to_use_instead() {
        // The honesty rule as a type: Partial cannot exist without its note, and
        // the note has to hand the user their actual next step.
        match sftp_capability() {
            tervin_core::CapabilityLevel::Partial { note } => {
                assert!(note.contains("sftp"), "{note}");
                assert!(note.contains("scp"), "{note}");
                assert!(note.contains("does not transfer files"), "{note}");
            }
            other => panic!("sftp must be declared Partial, not {other:?}"),
        }
    }
}
