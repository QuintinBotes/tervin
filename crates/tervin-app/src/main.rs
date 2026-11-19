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
    // Hook mode, checked before anything else.
    //
    // The same binary doubles as the `PreToolUse` hook that Claude Code runs before
    // each tool call: that way the hook's path is exact and there is no second
    // artefact to install or find on `PATH`. It has to be handled here, ahead of any
    // window or database, because this process is started dozens of times during a
    // session and must do nothing but answer and exit.
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Some(socket) = agent_runtime::claude::hooks::hook_socket_from_args(&args) {
        std::process::exit(agent_runtime::claude::hooks::run_hook_client(&socket));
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
