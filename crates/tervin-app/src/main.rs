//! Tervin — the agent-native terminal workspace.

// Windows: keep the console window from appearing behind the app in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
// `panic = "abort"` in the release profile means a panic on any thread ends the
// whole window, so a production panic costs the session rather than one feature.
// Each one that remains carries an `#[allow]` whose `reason` is the argument for
// why it cannot fire; a new one has to make that argument or fail the build. What
// this list covers, and the one route it cannot, is written down in tervin-app's
// `tests/production_panics.rs`.
#![cfg_attr(
    not(test),
    deny(
        clippy::unwrap_used,
        clippy::expect_used,
        clippy::panic,
        clippy::todo,
        clippy::unimplemented,
        clippy::allow_attributes_without_reason
    )
)]

mod daemon;

fn main() {
    // Tervin's stand-in for tmux (#1027), before anything looks for a flag among the arguments: they
    // are tmux's. Before the descriptors too, which the person's tmux is to be handed as they came.
    #[cfg(unix)]
    {
        let args: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
        if let Some(code) = tervin_app::ctl::stand_in::run_from_args(&args) {
            std::process::exit(code);
        }
    }

    // First, so that no mode below hands one on. A descriptor this process inherited without
    // close-on-exec, one a launcher left open on fd 3 say, would otherwise reach every program
    // Tervin starts: agents, git, cargo, ssh. `std::process::Command` opens its own
    // close-on-exec and `env_clear` does nothing about descriptors.
    #[cfg(unix)]
    close_inherited_descriptors_on_exec();

    // Hook mode, checked before anything else that reads the arguments.
    //
    // The same binary doubles as the `PreToolUse` hook that Claude Code runs before
    // each tool call: that way the hook's path is exact and there is no second
    // artefact to install or find on `PATH`. It has to be handled here, ahead of any
    // window or database, because this process is started dozens of times during a
    // session and must do nothing but answer and exit.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(socket) = agent_runtime::claude::hooks::hook_socket_from_args(&args) {
        let held = agent_runtime::claude::hooks::held_by_from_args(&args);
        std::process::exit(agent_runtime::claude::hooks::run_hook_client(
            &socket,
            held.as_ref(),
        ));
    }

    // The stand-in's `TMUX`, where a `claude` that was given it started this. Anything that opens
    // panes must not hand one on (#1027).
    #[cfg(unix)]
    tervin_app::ctl::stand_in::not_inherited();

    // The process that holds one agent's pipes while no window is open (#911). Here for the
    // reason the daemon below is: it must never reach a window or a database.
    #[cfg(unix)]
    if let Some(code) = agent_runtime::holder::serve_from_args(&args) {
        std::process::exit(code);
    }

    // The process that draws one page of a PDF for the file panel (#1014), kept from the app because
    // what it reads is a stranger's file.
    if let Some(code) = tervin_app::file_picture::serve_from_args(&args) {
        std::process::exit(code);
    }

    // Daemon mode, for the same reasons and in the same place. This process owns the
    // pseudo-terminals and outlives the app, so it must reach `serve` without opening a
    // window, a database or a Tauri context — each of which would be a second copy of
    // state that already has an owner.
    if let Some(code) = daemon::serve_from_args(&args) {
        std::process::exit(code);
    }

    // `tervin daemon start|status|stop`. Handled before the app starts because none of
    // them wants a window, and answered here rather than fallen through because a
    // mistyped subcommand opening the workspace is not what was asked for.
    if let Some(code) = daemon::run_subcommand(&args) {
        std::process::exit(code);
    }

    // `tervin attach [id]`, before the app for `ctl`'s reason: it shows a terminal in this one.
    if let Some(code) = tervin_app::attach::run_subcommand(&args) {
        std::process::exit(code);
    }

    // `tervin ctl <verb>`, the client side of the external control socket. Answered
    // before the app starts because its whole point is to reach a Tervin that is
    // already running — a second workspace opening to ask the first one a question is
    // not what anyone typing `ctl` meant — and a mistyped verb is refused with usage
    // for the reason a daemon verb is.
    if let Some(code) = tervin_app::ctl::run_subcommand(&args) {
        std::process::exit(code);
    }

    // `tervin mcp`, which serves Tervin's ledger to an agent over stdin and stdout.
    // Before the app for `ctl`'s reason: a client starts this process to ask a question,
    // and a second workspace window opening to answer it is not what anybody configured.
    if let Some(code) = tervin_app::mcp_server::run_subcommand(&args) {
        std::process::exit(code);
    }

    // `tervin preview open <address>`. Before the app for a reason of its own: the
    // page it shows must be in a process that never starts Tauri, so there is no
    // transport of Tervin's for that page to call.
    if let Some(code) = tervin_app::preview::run_subcommand(&args) {
        std::process::exit(code);
    }

    // `tervin route preview|run <task>`, before the app for `ctl`'s reason: it answers from
    // files and starts at most the agent it names, never a window.
    if let Some(code) = tervin_app::route_cli::run_subcommand(&args) {
        std::process::exit(code);
    }

    // `tervin agent start|list|stop`, before the app for `ctl`'s reason: it is for when no Tervin
    // is open, and starts one agent and no window (#1034).
    if let Some(code) = tervin_app::agent_cli::run_subcommand(&args) {
        std::process::exit(code);
    }

    // `tervin extension new|check|pack|catalogue <folder>`, before the app for `ctl`'s reason: it
    // answers from the folder it is given.
    if let Some(code) = tervin_app::extension_cli::run_subcommand(&args) {
        std::process::exit(code);
    }

    // `tervin man` and `tervin completions <shell>`, for the same reasons: both write
    // to stdout and exit. They are also how the packaging installs a manual and
    // completion scripts that cannot drift from this binary — the Homebrew formula
    // runs the freshly built executable with these words during its install step, so
    // this dispatch has to stay ahead of anything that opens a window.
    if let Some(code) = tervin_app::cli::run_subcommand(&args) {
        std::process::exit(code);
    }

    if let Err(e) = tervin_app::run() {
        eprintln!("tervin: {e}");
        std::process::exit(1);
    }
}

/// Mark every descriptor above stderr close-on-exec, so it ends with this process.
///
/// `/dev/fd` lists this process's open descriptors on macOS, and is `/proc/self/fd` on Linux.
/// Read into a list first, so the directory's own descriptor is closed before the loop and
/// answers `EBADF` like any other number that is not open.
// shortcut: a process that cannot read `/dev/fd` marks nothing; upgrade to walking every number
// below `RLIMIT_NOFILE` if Tervin is ever started where `/dev/fd` is missing.
#[cfg(unix)]
fn close_inherited_descriptors_on_exec() {
    let Ok(entries) = std::fs::read_dir("/dev/fd") else {
        return;
    };
    let open: Vec<i32> = entries
        .filter_map(|entry| entry.ok()?.file_name().to_str()?.parse().ok())
        .filter(|fd| *fd > 2)
        .collect();
    for fd in open {
        // SAFETY: `fcntl` with `F_GETFD` and `F_SETFD` reads and sets one flag on a descriptor
        // number and touches no memory; a number that is not open answers -1 and is skipped.
        unsafe {
            let flags = libc::fcntl(fd, libc::F_GETFD);
            if flags >= 0 && flags & libc::FD_CLOEXEC == 0 {
                libc::fcntl(fd, libc::F_SETFD, flags | libc::FD_CLOEXEC);
            }
        }
    }
}
