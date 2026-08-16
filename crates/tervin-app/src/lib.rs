//! The Tervin desktop host.
//!
//! Assembles the subsystems, owns application state, and exposes the IPC surface
//! the workspace UI calls. Everything domain-specific lives in the other crates;
//! this one is wiring.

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

pub mod agent_blocks;
pub mod commands;
pub mod config_watch;
pub mod connection_profiles;
pub mod hotkey;
pub mod pane_agents;
pub mod state;
pub mod tasks;
pub mod trigger_capture;

use parking_lot::RwLock;
use shell_integration::ShellAliases;
use std::sync::{Arc, LazyLock};
use tauri::Emitter;

/// Cached shell aliases.
///
/// Enumerating aliases means starting the user's shell and sourcing their rc
/// files, which can take hundreds of milliseconds. It is done once at startup and
/// on explicit reload, never on the path of anything interactive.
static ALIASES: LazyLock<RwLock<ShellAliases>> =
    LazyLock::new(|| RwLock::new(ShellAliases::default()));

/// The current alias snapshot.
pub fn aliases_snapshot() -> ShellAliases {
    ALIASES.read().clone()
}

/// Re-read aliases from the shell and replace the snapshot.
pub fn reload_aliases() -> ShellAliases {
    let loaded = ShellAliases::load();
    *ALIASES.write() = loaded.clone();
    loaded
}

/// Build and run the desktop application.
pub fn run() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_env("TERVIN_LOG")
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .with_target(false)
        .init();

    // Who owns the panes, decided here and nowhere else.
    //
    // A daemon already listening is used; nothing else is. Tervin does not start one —
    // `Terminals::connect` says why — and it does not fall back silently either: the
    // reason it is this process instead reaches Settings on `ShellEnvironment`, so
    // "panes end when this window does" is a sentence the user can read rather than a
    // behaviour they discover on quitting.
    let terminals = state::Terminals::connect(&state::daemon_socket());
    tracing::info!("panes are supervised by {:?}", terminals.status().kind);
    // Read before the state takes ownership. `Some` only when a daemon answered and
    // could not be used, which is the case a person can act on — see
    // `Terminals::connect`.
    let supervisor_notice = terminals.startup_notice();
    let state = state::AppState::with_terminals(terminals)?;
    if let Some(notice) = supervisor_notice {
        state.notice(notice);
    }

    // Warm the alias cache off the startup path so the first window paint is not
    // waiting on the user's rc files.
    std::thread::spawn(|| {
        reload_aliases();
    });

    // Keep the bundled shell scripts current with this build.
    if let Err(e) = shell_integration::write_all_scripts(&tervin_core::paths::shell_dir()) {
        state.notice(format!("Could not write shell integration scripts: {e}"));
    }

    let builder = tauri::Builder::default();

    // E2E only. The plugin opens a WebDriver HTTP server on TAURI_WEBDRIVER_PORT
    // that can click, type, and read the window, so it is gated on a feature that
    // is off by default rather than on `debug_assertions` — a developer running
    // `tauri dev` gets no automation socket either, only `pnpm e2e:build` does.
    #[cfg(feature = "e2e")]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());

    // Watch the three hand-edited config files. Started here rather than in
    // `AppState::new` because it needs somewhere to send what it finds, and the handle
    // that can reach the window only exists once Tauri has one.
    let watch_state = Arc::clone(&state);
    let hotkey_state = Arc::clone(&state);
    let task_state = Arc::clone(&state);
    let supervisor_state = Arc::clone(&state);

    builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // The plugin is what owns the OS-level hotkey manager; it registers nothing on
        // its own. Which chord is taken, and what pressing it does, is decided entirely
        // in `hotkey.rs` — none of this plugin's commands are granted to the webview.
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(Arc::clone(&state))
        .setup(move |app| {
            let handle = app.handle().clone();

            // Before anything else in here: the window has already been created by the
            // time this closure runs, and a chord the user set is expected to work from
            // the moment Tervin is up rather than from the first paint of the webview.
            // A profile that never set one — every fresh profile — registers nothing.
            hotkey::restore(&handle, &hotkey_state);

            // Registered here rather than beside `Terminals::connect`, because there is
            // nowhere to send the news until Tauri has a handle. A window that lost its
            // supervisor between those two points is still told: `on_disconnect` runs a
            // watcher registered after the fact immediately, so the gap costs the
            // ordering and not the message.
            let lost_handle = handle.clone();
            let lost_state = Arc::clone(&supervisor_state);
            supervisor_state
                .terminals
                .watch_disconnect(Arc::new(move |lost| {
                    commands::supervisor_lost(&lost_state, &lost_handle, lost);
                }));

            // Background work becomes visible from here on. The startup prune has
            // already finished by now and the first index walk may still be running —
            // both are in `tasks_list`, which is what the UI reads when it mounts, so
            // nothing is replayed and nothing is lost.
            let task_handle = handle.clone();
            task_state.tasks.announce_to(move |task| {
                // Dropped rather than logged when the window is gone, for the reason
                // the config watcher's emit is: the only failure this can have is that
                // there is nothing left to tell.
                let _ = task_handle.emit(tasks::TASK_EVENT, task);
            });

            config_watch::spawn(
                watch_state,
                config_watch::WatchedConfigs::new(
                    agent_runtime::ProfileConfig::path(),
                    session_manager::TerminalProfileConfig::path(),
                    agent_runtime::McpConfig::path(),
                ),
                config_watch::POLL_INTERVAL,
                move |event| {
                    // Dropped rather than logged when the window is gone: the only
                    // failure this can have is that there is nothing left to tell.
                    let _ = handle.emit(config_watch::RELOADED_EVENT, event);
                },
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // terminal
            commands::pty_spawn,
            commands::pty_attach,
            commands::pty_write,
            commands::pty_resize,
            commands::pty_close,
            // blocks
            commands::blocks_query,
            commands::block_get,
            commands::block_output,
            commands::block_set_bookmark,
            commands::block_set_tags,
            commands::block_set_note,
            commands::block_tags_all,
            commands::block_hosts_all,
            commands::block_branches_all,
            commands::block_agents_all,
            commands::annotation_add,
            commands::annotation_list,
            commands::annotation_remove,
            // git
            commands::git_status,
            commands::git_diff,
            commands::git_branches,
            commands::git_log,
            commands::git_stage,
            commands::git_unstage,
            commands::git_apply_hunks,
            commands::review_attribution,
            // universal search
            commands::search_all,
            // rules
            commands::rules_list,
            commands::rules_pending,
            commands::rules_evaluate,
            commands::command_inspect,
            commands::rules_resolve,
            commands::rules_add,
            commands::rules_remove,
            commands::audit_recent,
            // agents
            commands::agents_overview,
            commands::agents_discovery,
            commands::agents_unclassified,
            commands::event_raw_payload,
            commands::project_instructions,
            commands::agents_add_acp,
            commands::agents_add_local_model,
            commands::agents_save_profiles,
            commands::thread_start,
            commands::thread_send,
            commands::thread_interrupt,
            commands::thread_set_permission_mode,
            commands::thread_info,
            commands::thread_events,
            commands::thread_handoff,
            commands::prompts_search,
            commands::history_retention,
            commands::history_set_retention,
            commands::threads_list,
            commands::thread_stop,
            commands::thread_worktrees,
            // background work
            commands::tasks_list,
            // environment and settings
            commands::path_complete,
            commands::shell_complete,
            commands::fs_list_dir,
            commands::fs_read_text,
            commands::path_index_status,
            commands::path_index_rebuild,
            commands::ui_log,
            commands::environment,
            commands::shell_integration_install,
            commands::shell_integration_uninstall,
            commands::remote_integration_plan,
            commands::aliases_reload,
            commands::alias_expand,
            commands::settings_get,
            commands::settings_set,
            commands::color_scheme_set,
            commands::system_appearance,
            commands::hotkey_status,
            commands::hotkey_set,
            commands::scrollback_save,
            commands::scrollback_load,
            commands::scrollback_retain,
            commands::workspace_save,
            commands::workspace_load,
            commands::workspace_list,
            commands::workspace_delete,
            commands::set_project_root,
            commands::workspace_dir,
            commands::workspace_dir_consent,
            // triggers
            commands::triggers_list,
            commands::triggers_save,
            commands::triggers_test,
            commands::workflows,
            commands::workflow_plan,
            commands::notebooks,
            commands::notebook_open,
            commands::notebook_save,
            commands::notebook_plan,
            commands::workflow_export,
            commands::notebook_export,
            commands::open_path,
            commands::theme_export,
            commands::theme_import,
            // history and workflows
            commands::saved_commands,
            commands::saved_command_upsert,
            commands::saved_command_delete,
            commands::saved_command_render,
            commands::command_history,
            commands::recent_directories,
            commands::forget_directory,
            // connections
            commands::connections,
            commands::connection_launch_spec,
            commands::connection_profiles,
            commands::connection_profile_save,
            commands::connection_profile_delete,
            commands::terminal_profiles,
            commands::terminal_profiles_save,
            commands::terminal_profile_launch_spec,
            commands::ssh_probe,
            commands::ssh_key_status,
        ])
        .run(tauri::generate_context!())
        .map_err(|e| anyhow::anyhow!("failed to start Tervin: {e}"))
}
