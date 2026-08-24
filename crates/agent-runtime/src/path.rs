//! The shared PATH resolution, reached from async code.
//!
//! The resolution itself is [`tervin_core::binaries`] — one implementation for every
//! crate, because `session-manager` looks up `tmux` and `picocom` against the same
//! launchd PATH that made this crate report its agents missing. What lives here is
//! the one thing that is specific to this crate: every caller arrives from an
//! `async fn` behind a `#[tauri::command]`, and the login-shell probe is blocking.
//!
//! So these are thin wrappers rather than a second implementation. They exist to put
//! the probe somewhere it cannot park a thread that other IPC commands are waiting
//! on, and they keep the names the adapters already call.

use crate::runtime::RuntimeError;
use tervin_core::binaries as core;

pub use tervin_core::binaries::{resolve_in, Located};

/// Resolve a binary against both PATHs Tervin knows about.
pub(crate) fn locate(binary: &str) -> Located {
    pay_for_the_login_shell_off_the_worker();
    core::locate(binary)
}

/// Resolve a binary to an absolute path, on either PATH Tervin can see.
pub(crate) fn which(binary: &str) -> Option<String> {
    pay_for_the_login_shell_off_the_worker();
    core::which(binary)
}

/// The program to hand `Command::new` for `binary`.
pub(crate) fn spawn_name(binary: &str) -> String {
    pay_for_the_login_shell_off_the_worker();
    core::spawn_name(binary)
}

/// [`spawn_name`] for a child that will be given `env`.
///
/// A profile that sets `PATH` is choosing an install, and that choice decides which
/// executable runs — see [`tervin_core::binaries::spawn_name_for`].
///
/// This is also where a login shell that would not answer gets asked a second time,
/// and this function rather than [`spawn_name`] because the `_for` spelling is the
/// launch path: a child is about to be started with an environment. A failed probe is
/// otherwise cached for the life of the process, which is right for the picker and
/// wrong here — a person clicking Start Thread is the one moment where ten seconds
/// buys something, and where the alternative is telling them their agent is missing.
/// Retrying on every lookup would run a login shell per agent in Settings, which is
/// the cost the cache exists to avoid.
///
/// Skipped when the profile pins a `PATH`: that path is then the only one consulted,
/// so no answer from the shell could change the result and the wait would buy nothing.
pub(crate) fn spawn_name_for(binary: &str, env: &[(String, String)]) -> String {
    if core::path_override(env).is_none() {
        core::retry_login_search_path();
    }
    pay_for_the_login_shell_off_the_worker();
    core::spawn_name_for(binary, env)
}

/// The error for a spawn of `binary` that failed with `ErrorKind::NotFound`.
///
/// The OS reports one thing — "no such file" — and Tervin knows three, which is the
/// whole reason this is not a fixed sentence. The binary may genuinely be absent; it
/// may be installed somewhere this process's PATH does not reach; or absence may never
/// have been *established*, because the login shell did not answer in time and the only
/// PATH searched was the four directories launchd hands a `.app`. Only the first is the
/// user's to fix, and stating it for the third is how a released Tervin came to call a
/// working install missing.
///
/// [`Located`] owns that wording, so this adds none of its own beyond the two cases
/// `Located` cannot speak to: a pinned `PATH`, and a lookup that contradicts the spawn.
pub(crate) fn not_installed(binary: &str, env: &[(String, String)]) -> RuntimeError {
    RuntimeError::NotInstalled {
        binary: binary.to_string(),
        message: why_it_did_not_start(binary, env),
    }
}

fn why_it_did_not_start(binary: &str, env: &[(String, String)]) -> String {
    // A profile that pins `PATH` is asking for that search path and no other, so a
    // sentence about Tervin's PATH or the login shell's would name directories that
    // were deliberately not consulted.
    if let Some(pinned) = core::path_override(env) {
        return match core::resolve_in(binary, &pinned) {
            Some(found) => moved_between_lookup_and_spawn(binary, &found),
            None => format!(
                "`{binary}` is not in the PATH this agent profile sets, which is the \
                 only search path a profile that pins one asks Tervin to use."
            ),
        };
    }

    match core::locate(binary) {
        // Found by the same resolution the spawn used, and then not found by the
        // spawn. Repeating `Located`'s note would insist it is installed at a path
        // that just failed to start, so say what actually differs instead.
        Located::OnPath(found) | Located::OnLoginPath(found) => {
            moved_between_lookup_and_spawn(binary, &found)
        }
        // Absent, or unestablished. Two different things to tell a reader, and
        // `Located` is the one place that writes either of them down.
        other => other
            .note(binary)
            .unwrap_or_else(|| format!("`{binary}` could not be started.")),
    }
}

/// The one case where the lookup and the spawn disagree.
///
/// Nothing here is a claim about PATH: PATH found it. Between that answer and the
/// `execve` the file was removed, replaced, or lost its executable bit — a `brew
/// upgrade` mid-launch does exactly this — and naming the path is what lets someone
/// check which.
fn moved_between_lookup_and_spawn(binary: &str, found: &std::path::Path) -> String {
    format!(
        "`{binary}` resolved to {} and then could not be started; it may have been \
         moved or replaced since Tervin looked.",
        found.display()
    )
}

/// Resolve the login shell's PATH without parking a thread async work is waiting on.
///
/// Every route into this module arrives from an `async fn` behind a
/// `#[tauri::command]` — `discover` for each adapter, and `spawn_name` on the launch
/// path — and the probe waits up to five seconds for a login shell that sources the
/// user's rc files. Left where it lands, it holds a Tauri IPC worker for the length
/// of somebody's nvm or conda init, and every other command scheduled onto that
/// worker waits behind an rc file. It is the first Settings → Agents open and the
/// first Start Thread click that pay it, which are the two clicks least able to
/// afford an unexplained stall.
///
/// `commands.rs` solves the same problem for `profile::import_candidates()` by
/// wrapping the call in `blocking(…)`. That cannot be done for these: the callers are
/// `async fn`s that do other work as well, so the hop belongs at the blocking part
/// rather than around the whole command — and putting it here covers every caller at
/// once, which is the point of there being one resolution.
///
/// Checked rather than always hopping, because `block_in_place` is not free and this
/// is on the path of every lookup: after the first call the answer is cached and a
/// lookup is a search over a string.
fn pay_for_the_login_shell_off_the_worker() {
    if core::login_path_is_resolved() {
        return;
    }
    off_the_async_worker(core::prime_login_search_path);
}

/// Run a blocking call on a thread that is not carrying other async work.
fn off_the_async_worker<T>(probe: impl FnOnce() -> T) -> T {
    match tokio::runtime::Handle::try_current() {
        // `block_in_place` moves the worker's other tasks to a sibling thread before
        // this one blocks, which is exactly the situation. It panics on a
        // current-thread runtime, so that flavour — and no runtime at all, which is
        // how the tests call this — takes the plain call.
        Ok(handle) if handle.runtime_flavor() == tokio::runtime::RuntimeFlavor::MultiThread => {
            tokio::task::block_in_place(probe)
        }
        _ => probe(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn a_slow_login_shell_does_not_park_the_worker_its_caller_runs_on() {
        // The probe waits up to five seconds for a shell that sources rc files, and
        // every caller reaches it from a `#[tauri::command] async fn`. On a worker
        // that other IPC commands are scheduled onto, that is a stall with nothing on
        // screen to explain it.
        let runtime = tokio::runtime::Builder::new_multi_thread()
            // One worker, so a blocked worker is the whole runtime: if the probe holds
            // it, the task below cannot run and the assertion fails.
            .worker_threads(1)
            .enable_all()
            .build()
            .expect("runtime");

        let progressed = runtime.block_on(async {
            let other = tokio::spawn(async { "the other command ran" });

            // Long enough that a parked worker could not have reached the task above
            // by chance, short enough not to slow the suite.
            off_the_async_worker(|| std::thread::sleep(Duration::from_millis(300)));

            tokio::time::timeout(Duration::from_millis(500), other).await
        });

        assert!(
            progressed.is_ok(),
            "another command scheduled onto the same worker waited behind the login shell"
        );
    }

    #[test]
    fn the_wrappers_answer_the_same_thing_the_shared_resolution_does() {
        // The wrappers add the hop and nothing else. If one of them ever grew a second
        // opinion about where a binary is, discovery and launch would disagree again —
        // which is the bug the shared module was extracted to end.
        assert_eq!(which("sh"), core::which("sh"));
        assert_eq!(spawn_name("sh"), core::spawn_name("sh"));
        assert_eq!(spawn_name_for("sh", &[]), core::spawn_name_for("sh", &[]));
        assert_eq!(locate("sh"), core::locate("sh"));

        // Not asserted here: that each wrapper pays for the probe *before* answering.
        // The probe is a process-wide `OnceLock`, so by the time any test in this
        // binary runs it may already be resolved, and a check that cannot fail is
        // worse than none. What is tested is the hop itself, above.
    }
}
