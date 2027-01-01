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

pub mod acp_version;
pub mod agent_blocks;
pub mod agent_cli;
pub mod agent_pause;
pub mod agent_questions;
pub mod argument_choices;
pub mod assistant;
pub mod attach;
pub mod block_watch;
pub mod browser_profile;
pub mod checkpoints;
pub mod circuit_breaker;
pub mod clarify;
pub mod cli;
pub mod clipboard_read;
pub mod code_map;
pub mod codex_panes;
pub mod command_file;
pub mod commands;
pub mod config_watch;
pub mod confine;
pub mod connect;
pub mod connection_profiles;
pub mod containers;
pub mod crash;
pub mod ctl;
pub mod deletions;
pub mod dictation;
pub mod disclosure;
pub mod dock_icon;
pub mod drive;
pub mod editor;
pub mod extension_catalogue;
pub mod extension_cli;
pub mod extension_git;
mod extension_listing;
pub mod extension_program;
pub mod extension_update;
pub mod extensions;
pub mod far_shell;
pub mod file_ops;
pub mod file_picture;
pub mod gates;
pub mod ghostty_config;
pub mod grill;
pub mod hand_over;
pub mod handoff_snapshots;
pub mod holds;
pub mod host_plugins;
pub mod hosts;
pub mod hotkey;
pub mod impact;
pub mod isolation_defaults;
pub mod issues;
pub mod kept;
pub mod knowledge;
mod known_programs;
pub mod lane_findings;
pub mod language_server;
pub mod ledger;
pub mod letters;
pub mod login_item;
pub mod macos;
pub mod mcp_door;
pub mod mcp_reach;
pub mod mcp_server;
pub mod mcp_servers;
pub mod mcp_sign_in;
pub mod muse_trust;
pub mod newer_version;
pub mod notice_sound;
pub mod notices;
pub mod open_files;
pub mod opened_links;
pub mod orbit;
pub mod origin;
pub mod other_terminals;
pub mod output_flow;
pub mod page_pane;
pub mod pane_agents;
pub mod pane_move;
pub mod partner;
pub mod past_notices;
pub mod peer;
pub mod phone;
pub mod phone_door;
pub mod phone_passkey;
pub mod ports;
pub mod preview;
pub mod preview_control;
pub mod preview_guard;
#[cfg(target_os = "macos")]
mod preview_keeps;
#[cfg(target_os = "macos")]
mod preview_window;
#[cfg(target_os = "macos")]
mod profile_seal;
pub mod project_extras;
pub mod project_rules;
pub mod proofmesh;
pub mod proofmesh_watch;
pub mod providers;
pub mod publish_guard;
pub mod pull_request;
pub mod quick;
#[cfg(target_os = "macos")]
pub mod quick_panel;
pub mod quit;
pub mod recorder;
pub mod remote;
pub mod review_commit;
pub mod review_git;
pub mod review_voice;
pub mod review_voice_run;
pub mod reviewers;
pub mod route_cli;
pub mod routines;
pub mod runs_in;
pub mod saved_prompts;
pub mod scf;
pub mod scf_runner;
pub mod secret_address;
pub mod settings_file;
pub mod sidecar;
mod sleepy_mode;
pub mod speckit;
pub mod stack;
pub mod state;
pub mod system_load;
pub mod tab_templates;
pub mod tasks;
pub mod terminal_image;
pub mod terminfo;
pub mod text_search;
pub mod thread_export;
pub mod thread_watch;
pub mod tmux_cc;
pub mod toolchain;
pub mod trigger_capture;
pub mod unknot;
pub mod usage_by_work;
pub mod variable_sets;
pub mod verification;
pub mod warden;
pub mod web_links;
mod web_page;
pub mod window;
pub mod window_files;
pub mod work;

use parking_lot::RwLock;
use shell_integration::ShellAliases;
use std::sync::{Arc, LazyLock};
use tauri::{Emitter, Listener, Manager};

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

/// Make the approval banner's buttons answer, and say what an answer did.
///
/// The whole of the wiring for slice 18.1c, and deliberately thin: everything that
/// decides anything is in [`commands::answer_from_banner`], which runs the same
/// `resolve_request` the approval sheet runs. What is here is the three things that
/// need a window or an event and cannot be done from either of those places.
///
/// The emit is the one that would be easy to leave out. The workspace repopulates its
/// pending set when a Thread asks for a permission and never when one stops being
/// pending, because until now every answer came from the webview itself — so without
/// this, approving from a banner leaves the sheet on screen still asking, and the next
/// press of its Approve button reaches a request the engine is no longer holding.
///
/// A refusal to install is logged and nothing else. It is the ordinary case in
/// development and in every test binary — a process with no application bundle has no
/// notification centre — and Settings › macOS states it in the row rather than the
/// workspace stating it at every launch.
///
/// **Off the main thread, since slice 18.4b.** macOS delivers a banner's answer to the
/// notification delegate on the main thread, and `answer_from_banner` runs
/// `commands::resolve_request` — which with Touch ID required waits on the sensor for up
/// to two minutes. Deciding there would freeze every window in the process for the length
/// of the prompt, and worse than that: LocalAuthentication needs the main run loop to
/// present the prompt at all, so the wait would be for something that could never arrive.
/// Same split, and the same reason, as [`refresh_menu_bar`] and [`open_link`].
/// Bring forward the window that holds `pane_id` and put the keyboard in that pane (#330).
fn focus_pane(app: &tauri::AppHandle, state: &state::AppState, pane_id: &str) {
    let owner = window::owner_of(state, &tervin_core::PaneId::from_external(pane_id));
    hotkey::summon_window(app, &owner);
    let _ = app.emit_to(
        owner,
        commands::PANE_FOCUS_REQUEST_EVENT,
        serde_json::json!({ "paneId": pane_id }),
    );
}

fn install_approval_banner(app: &tauri::AppHandle, state: &Arc<state::AppState>) {
    let state = Arc::clone(state);
    let app = app.clone();
    let installed = macos::notify::install(Arc::new(
        move |response: macos::notify::approval::Response| {
            let state = Arc::clone(&state);
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                // The request id travels back out of the response rather than out of the
                // answer, because two of the three outcomes have no answer to carry it.
                let request_id = response.notification.clone();
                match commands::answer_from_banner(&state, &response) {
                    commands::BannerAnswer::Decided(answer) => {
                        let _ = app.emit(
                            commands::APPROVAL_RESOLVED_EVENT,
                            serde_json::json!({
                                "requestId": request_id,
                                "result": answer["result"],
                                // The whole of `resolve_request`'s answer, not the verdict
                                // on its own: the window republishes this to whoever was
                                // waiting on the request, and a waiter that got the word
                                // without the command would be told an action was approved
                                // and not told which one.
                                "command": answer["command"],
                                // The dispatch an approval allows, for the runner to write.
                                "origin": answer["origin"],
                                "notice": answer["notice"],
                                "via": serde_json::Value::Null,
                            }),
                        );
                    }
                    // Not a decision. The request stays pending and the sheet is what the
                    // user is about to be looking at, so there is nothing to tell the
                    // workspace that it does not already know.
                    commands::BannerAnswer::Foreground => hotkey::summon(&app),
                    commands::BannerAnswer::FocusPane(pane_id) => {
                        focus_pane(&app, &state, pane_id.as_str());
                    }
                    commands::BannerAnswer::Ignored(why) => {
                        let _ = app.emit(
                            commands::APPROVAL_RESOLVED_EVENT,
                            serde_json::json!({
                                "requestId": request_id,
                                "result": serde_json::Value::Null,
                                "command": serde_json::Value::Null,
                                "notice": why,
                                "via": serde_json::Value::Null,
                            }),
                        );
                    }
                }
            });
        },
    ));

    match installed {
        macos::notify::Installed::Ready => {
            tracing::info!("approval banners carry Deny and Open thread");
        }
        macos::notify::Installed::NotAttempted(why) => {
            tracing::debug!("no approval banners: {why}")
        }
    }
}

/// The event `commands` emits on every Thread state change.
///
/// Written out here rather than imported, because the emit is a string literal beside
/// the `thread://state` payload in `commands.rs` and there is nothing to import.
/// `tests/menu_bar_extra.rs` holds this against that file's own text, so a renamed event
/// is a failing test rather than a menu bar extra that quietly stops keeping up.
const THREAD_STATE_EVENT: &str = "thread://state";

/// The event `commands` emits for a program's notification; the same arrangement, and
/// the same test, as [`THREAD_STATE_EVENT`].
const PANE_NOTIFICATION_EVENT: &str = "pane://notification";

/// The status item's id. One per application, and this is Tervin's.
const MENU_BAR_EXTRA: &str = "tervin.menu-bar-extra";

/// One `&` in a menu label is a mnemonic marker, and disappears.
///
/// muda strips a single `&` from every macOS menu title and turns `&&` back into one, so
/// `git commit && git push` would be drawn as `git commit  git push` — a menu item that
/// misquotes the command it is asking about, on the surface where the whole point is
/// that the user can see what they are approving. Escaped here rather than in the model
/// because it is an encoding detail of one toolkit, and the model is what the suite reads:
/// a `DeckMenu` whose labels were already muda-encoded would make every assertion about
/// them an assertion about muda.
///
/// `pub` because that leaves it reachable from `tests/menu_bar_extra.rs`, which is the
/// only way this claim can be held at all — the shell operator that makes it matter is
/// the one nothing else in the suite would notice going missing.
pub fn menu_label(text: &str) -> String {
    text.replace('&', "&&")
}

/// Turn the menu model into AppKit objects, deciding nothing on the way.
///
/// Every constructor below is a blocking round trip to the main thread, which is why
/// [`refresh_menu_bar`] makes one hop and does the whole build inside it.
fn menu_bar_items(
    app: &tauri::AppHandle,
    entries: &[macos::menu_bar::Entry],
) -> tauri::Result<Vec<Box<dyn tauri::menu::IsMenuItem<tauri::Wry>>>> {
    use macos::menu_bar::Entry;
    use tauri::menu::{CheckMenuItem, IsMenuItem, MenuItem, PredefinedMenuItem, Submenu};

    let mut built: Vec<Box<dyn IsMenuItem<tauri::Wry>>> = Vec::new();
    for entry in entries {
        match entry {
            Entry::Separator => built.push(Box::new(PredefinedMenuItem::separator(app)?)),
            // Disabled, which is how macOS draws the line that heads a section. It
            // carries no id, so pressing it cannot happen and cannot mean anything —
            // the disabled control `docs/DESIGN.md` rejects is one that looks like an
            // offer, and a sentence does not.
            Entry::Statement(text) => built.push(Box::new(MenuItem::new(
                app,
                menu_label(text),
                false,
                None::<&str>,
            )?)),
            Entry::Item(item) if item.children.is_empty() => {
                built.push(Box::new(MenuItem::with_id(
                    app,
                    item.id.clone(),
                    menu_label(&item.label),
                    true,
                    // No accelerators anywhere in this menu. A chord that approved a
                    // permission would fire whether or not the person meant to open the
                    // menu at all.
                    None::<&str>,
                )?))
            }
            Entry::Toggle { id, label, on } => built.push(Box::new(CheckMenuItem::with_id(
                app,
                id.clone(),
                menu_label(label),
                true,
                *on,
                None::<&str>,
            )?)),
            // AppKit's own Quit, which is the path ⌘Q takes.
            Entry::Quit => built.push(Box::new(PredefinedMenuItem::quit(
                app,
                Some("Quit Tervin"),
            )?)),
            Entry::Item(item) => {
                let children = menu_bar_items(app, &item.children)?;
                let refs: Vec<&dyn IsMenuItem<tauri::Wry>> =
                    children.iter().map(|c| c.as_ref()).collect();
                built.push(Box::new(Submenu::with_id_and_items(
                    app,
                    item.id.clone(),
                    menu_label(&item.label),
                    true,
                    &refs,
                )?));
            }
        }
    }
    Ok(built)
}

fn menu_bar_menu(
    app: &tauri::AppHandle,
    model: &macos::menu_bar::DeckMenu,
) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    let items = menu_bar_items(app, &model.entries)?;
    let refs: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> =
        items.iter().map(|i| i.as_ref()).collect();
    tauri::menu::Menu::with_items(app, &refs)
}

/// What the menu bar extra last said, so it is only rebuilt when that changes.
type LastMenu = Arc<RwLock<Option<macos::menu_bar::DeckMenu>>>;

/// Bring the menu bar extra up to date, from wherever the news arrived.
///
/// Two halves on two threads, and the split is what keeps a mouse hover off the window's
/// own thread. Reading the model takes the workspace database's lock, which some other
/// query may be holding — a full-text search, a retention prune — and doing that on the
/// main thread would freeze the whole application for as long as it lasted, on nothing
/// worse than the pointer crossing the status item. Building the menu is the opposite: an
/// `NSMenu` can only be created on the main thread, and Tauri makes every constructor a
/// blocking round trip to it, so that half hops once and does all of its work inside the
/// hop rather than twenty times over.
///
/// The comparison in between is not an optimisation. `setMenu:` replaces the menu AppKit
/// may be tracking at that moment, so a rebuild that changed nothing would be a menu
/// closing under the user's cursor for no reason at all.
fn refresh_menu_bar(
    app: &tauri::AppHandle,
    tray: &tauri::tray::TrayIcon,
    state: &Arc<state::AppState>,
    last: &LastMenu,
) {
    let target = app.clone();
    let tray = tray.clone();
    let state = Arc::clone(state);
    let last = Arc::clone(last);

    tauri::async_runtime::spawn_blocking(move || {
        let model = macos::menu_bar::deck_menu_for(&state);
        if last.read().as_ref() == Some(&model) {
            return;
        }

        let building = target.clone();
        // Dropped rather than logged when the loop is gone: the only failure this can
        // have is that there is no application left to draw a menu in. The lock is taken
        // again on the far side rather than held across the hop — two refreshes racing
        // build the same menu twice, which costs a few objects and cannot be wrong.
        let _ = target.run_on_main_thread(move || match menu_bar_menu(&building, &model) {
            Ok(menu) => match tray.set_menu(Some(menu)) {
                Ok(()) => *last.write() = Some(model),
                Err(e) => tracing::warn!("could not replace the menu bar extra's menu: {e}"),
            },
            Err(e) => tracing::warn!("could not build the menu bar extra's menu: {e}"),
        });
    });
}

/// Carry out what a menu item meant, on a thread that is not the one drawing the screen.
///
/// [`macos::menu_bar::answer`] runs the decision — through `commands::resolve_request`,
/// the approval sheet's own body — and everything else here is the three things that need
/// a window, an async runtime, or an event.
///
/// **The hop is the load-bearing part.** Tauri delivers a menu press to every global menu
/// listener from inside the event-loop callback, which on macOS is the main thread, and
/// `answer` blocks: with Touch ID required it waits on the sensor for up to two minutes,
/// and it writes an audit row to SQLite even without one. Answering there would stop the
/// whole application painting for the length of a biometric prompt — and LocalAuthentication
/// needs the main run loop to *present* that prompt, so it would be a freeze waiting for
/// something that could never appear. `commands::rules_resolve` was made `async` for this
/// exact reason; the two surfaces outside the webview have to arrange it themselves.
///
/// What stays on the calling thread is [`macos::menu_bar::action_for`], which is pure and
/// touches nothing: one handler is called for every menu in the application, so the
/// ordinary case — an item that is not Tervin's — must not cost a thread hop.
fn handle_menu_bar_item(
    app: &tauri::AppHandle,
    tray: &tauri::tray::TrayIcon,
    state: &Arc<state::AppState>,
    last: &LastMenu,
    item: &str,
) {
    use macos::menu_bar::{MenuAction, MenuAnswer};

    if matches!(macos::menu_bar::action_for(item), MenuAction::Elsewhere) {
        // The window menu, or another application menu entirely. Nothing to do and
        // nothing to say.
        return;
    }

    let app = app.clone();
    let tray = tray.clone();
    let state = Arc::clone(state);
    let last = Arc::clone(last);
    let item = item.to_string();

    tauri::async_runtime::spawn_blocking(move || {
        match macos::menu_bar::answer(&state, &item) {
            // Refused above, and answered again here because the match is exhaustive: a
            // variant added to `MenuAnswer` should be a compile error in this file.
            MenuAnswer::Elsewhere => return,
            MenuAnswer::Open => {
                hotkey::summon(&app);
                return;
            }
            // Spec 050. Where the window has work to do, it is told through an event it
            // already listens for, or one with a single listener in `App.tsx`.
            MenuAnswer::FocusPane(pane_id) => focus_pane(&app, &state, pane_id.as_str()),
            MenuAnswer::MarkedRead => {
                let _ = app.emit(macos::menu_bar::ATTENTION_CLEARED_EVENT, ());
            }
            MenuAnswer::Window(action) => {
                // One window acts, or a New Tab would open one in each (#330).
                let front = window::front_workspace(&app);
                hotkey::summon_window(&app, &front);
                let _ = app.emit_to(
                    front,
                    macos::menu_bar::MENU_ACTION_EVENT,
                    serde_json::json!({ "action": action }),
                );
                return;
            }
            MenuAnswer::SleepyMode => {
                sleepy_mode::start(&app);
                return;
            }
            MenuAnswer::KeepAwake(Ok(())) => {}
            MenuAnswer::KeepAwake(Err(why)) => state.notice(why),
            MenuAnswer::Decided { request, answer } => {
                let _ = app.emit(
                    commands::APPROVAL_RESOLVED_EVENT,
                    serde_json::json!({
                        "requestId": request,
                        "result": answer["result"],
                        "command": answer["command"],
                        "origin": answer["origin"],
                        "notice": answer["notice"],
                        "via": serde_json::Value::Null,
                    }),
                );
            }
            // The sensor did not confirm, or could not be asked. Nothing was decided and
            // the request is still pending, so this carries a sentence and no result —
            // the same payload the banner's own refusal sends, and the reason the window
            // says anything at all about a press taken where it could not see it.
            MenuAnswer::Ignored { request, why } => {
                let _ = app.emit(
                    commands::APPROVAL_RESOLVED_EVENT,
                    serde_json::json!({
                        "requestId": request,
                        "result": serde_json::Value::Null,
                        "command": serde_json::Value::Null,
                        "notice": why,
                        "via": serde_json::Value::Null,
                    }),
                );
            }
            MenuAnswer::Stop(thread_id) => {
                let app = app.clone();
                let state = Arc::clone(&state);
                tauri::async_runtime::spawn(async move {
                    // The command the Deck's own Stop button calls, not a copy of it: it
                    // shuts the session down, drops the Thread's grants, and decides what
                    // happens to the worktree it was working in.
                    let stopped =
                        commands::thread_stop(app.state(), app.clone(), thread_id.clone()).await;
                    // Settled either way, so the window asks again what is still held (#358).
                    let _ = app.emit(
                        macos::menu_bar::THREAD_STOPPED_EVENT,
                        serde_json::json!({ "threadId": thread_id }),
                    );
                    match stopped {
                        Ok(commands::WorktreeOutcome::Kept { path, reason, .. }) => {
                            // The one outcome that leaves something on disk for the user
                            // to deal with. `state.notice` rather than a banner because
                            // it is not urgent and it must not be lost: the agent's
                            // uncommitted work is still there whenever they next look.
                            state.notice(format!(
                                "A stopped Thread's worktree was kept at {path}: {reason}"
                            ));
                        }
                        Ok(_) => {}
                        Err(e) => {
                            tracing::warn!(
                                "could not stop a Thread from the menu bar: {}",
                                e.message
                            )
                        }
                    }
                });
            }
            MenuAnswer::Stale { request, why } => {
                tracing::info!("the menu bar extra was out of date: {why}");
                // Only when the item was about a permission. The window has a place to
                // put that sentence and a reason to hear it — its own sheet may still be
                // asking the question somebody else answered.
                if let Some(request) = request {
                    let _ = app.emit(
                        commands::APPROVAL_RESOLVED_EVENT,
                        serde_json::json!({
                            "requestId": request,
                            "result": serde_json::Value::Null,
                            "command": serde_json::Value::Null,
                            "notice": why,
                            "via": serde_json::Value::Null,
                        }),
                    );
                }
            }
        }

        // Whatever just happened, the menu is now wrong: the request has been answered,
        // or the Thread is on its way out. Rebuilt here rather than left to the next
        // hover because an answered request must not still be offered — and for a Thread
        // this races its own shutdown, which is why `answer` refuses a second Stop rather
        // than relying on the item having gone.
        refresh_menu_bar(&app, &tray, &state, &last);
    });
}

/// Put a compact Deck in the menu bar, and make its answers the real ones.
///
/// Slice 18.3. The menu itself is [`macos::menu_bar`]; this is the wiring, and the only
/// decisions in it are about *when* to rebuild.
///
/// **Three signals, and each covers what the others cannot.** Hovering the icon is the
/// just-in-time one: the pointer has to reach the status item before it can open the
/// menu, and macOS delivers `mouseEntered:` first — so a menu opened with the mouse is
/// built from state that is at most one event loop turn old. It cannot be the only
/// signal, because a permission can arrive while the pointer is already sitting on the
/// icon, and because the menu bar can be reached from the keyboard. So `thread://state`
/// and `rules://resolved` rebuild it as well: the first is what the Deck's own waiting
/// count follows, and the second is every answer taken somewhere this window could not
/// see. What none of the three cover is an answer taken in the sheet, which emits
/// nothing — the hover catches that one, and it is the reason there is a hover signal at
/// all rather than only the two events.
///
/// A refusal to install is logged and nothing else, for the reason
/// [`install_approval_banner`] gives: it is what happens on a platform with no status
/// bar, and Settings › macOS states it in the row rather than the workspace stating it
/// at every launch.
fn install_menu_bar_extra(app: &tauri::AppHandle, state: &Arc<state::AppState>) {
    let model = macos::menu_bar::deck_menu_for(state);
    let menu = match menu_bar_menu(app, &model) {
        Ok(menu) => menu,
        Err(e) => {
            tracing::warn!("no menu bar extra: its menu could not be built: {e}");
            return;
        }
    };

    let built = tauri::tray::TrayIconBuilder::with_id(MENU_BAR_EXTRA)
        .icon(tauri::image::Image::new(
            macos::menu_bar::mark_rgba(),
            macos::menu_bar::MARK_WIDTH,
            macos::menu_bar::MARK_HEIGHT,
        ))
        // The mark is drawn in whatever colour the menu bar is using, which is what
        // makes it legible in a light bar, a dark one, and under a desktop tint.
        .icon_as_template(true)
        // Deliberately no title beside it. A count there would be a second opinion about
        // the number the Dock badge already carries, in the one place a user cannot
        // dismiss it.
        .tooltip("Tervin")
        .menu(&menu)
        .build(app);

    let tray = match built {
        Ok(tray) => tray,
        Err(e) => {
            tracing::warn!("no menu bar extra: the status item could not be created: {e}");
            return;
        }
    };

    let last: LastMenu = Arc::new(RwLock::new(Some(model)));

    let pressed_tray = tray.clone();
    let pressed_state = Arc::clone(state);
    let pressed_last = Arc::clone(&last);
    tray.on_menu_event(move |app, event| {
        handle_menu_bar_item(
            app,
            &pressed_tray,
            &pressed_state,
            &pressed_last,
            event.id.as_ref(),
        );
    });

    let hover_state = Arc::clone(state);
    let hover_last = Arc::clone(&last);
    tray.on_tray_icon_event(move |tray, event| {
        if matches!(event, tauri::tray::TrayIconEvent::Enter { .. }) {
            refresh_menu_bar(tray.app_handle(), tray, &hover_state, &hover_last);
        }
    });

    // `pane://notification` since spec 050: a program's notification is a row here now.
    for signal in [
        THREAD_STATE_EVENT,
        commands::APPROVAL_RESOLVED_EVENT,
        ctl::REQUESTS_EVENT,
        PANE_NOTIFICATION_EVENT,
    ] {
        let tray = tray.clone();
        let state = Arc::clone(state);
        let last = Arc::clone(&last);
        let listening = app.clone();
        // `listen_any`: `pane://notification` is sent to one window since #330, and an
        // app-target listener does not hear an event sent to a window.
        app.listen_any(signal, move |_| {
            refresh_menu_bar(&listening, &tray, &state, &last);
        });
    }

    tracing::info!("the menu bar extra lists what is waiting");
}

/// Whether the menu bar item was created in this process.
pub(crate) fn menu_bar_item_exists(app: &tauri::AppHandle) -> bool {
    app.tray_by_id(MENU_BAR_EXTRA).is_some()
}

/// The urls in a run event, and nothing else the loop is told about.
///
/// `RunEvent::Opened` is how a `tervin://` link reaches this process: macOS delivers it
/// to the application delegate and Tauri forwards it here, whether Tervin was already
/// running or was launched by the click. The url is taken as its own string rather than
/// held as a `Url`, because everything downstream is `crate::commands::link_for`, which
/// takes text — a parser handed an already-parsed value would be asserting about
/// whatever parsed it.
#[cfg(target_os = "macos")]
fn opened_urls(event: &tauri::RunEvent) -> Vec<String> {
    match event {
        tauri::RunEvent::Opened { urls } => urls.iter().map(|url| url.to_string()).collect(),
        _ => Vec::new(),
    }
}

/// The same question where nothing delivers one.
///
/// `RunEvent::Opened` exists only on macOS, iOS and Android, so on any other platform
/// this is not "no links arrived" but "there is no such event" — and the caller's loop
/// stays one shape rather than gaining a `cfg` around it.
#[cfg(not(target_os = "macos"))]
fn opened_urls(_event: &tauri::RunEvent) -> Vec<String> {
    Vec::new()
}

/// Whether this event is the Dock icon being clicked, and what macOS saw when it was.
///
/// `Some(false)` is the case that matters — the tile was clicked and the application has
/// no window on screen — and it is deliberately not collapsed into a bare `bool`: `None`
/// means "not a reopen at all", and a function that answered `false` to both would make
/// every unrelated event in the loop look like a click on an already-visible Tervin.
#[cfg(target_os = "macos")]
fn reopen_has_visible_windows(event: &tauri::RunEvent) -> Option<bool> {
    match event {
        tauri::RunEvent::Reopen {
            has_visible_windows,
            ..
        } => Some(*has_visible_windows),
        _ => None,
    }
}

/// The same question where nothing asks it.
///
/// `RunEvent::Reopen` is `applicationShouldHandleReopen:`, which exists on macOS and
/// nowhere else — so this is "there is no such event" rather than "the Dock was not
/// clicked", and the caller's loop stays one shape for the reason [`opened_urls`] gives.
#[cfg(not(target_os = "macos"))]
fn reopen_has_visible_windows(_event: &tauri::RunEvent) -> Option<bool> {
    None
}

/// Act on a `tervin://` link, or write down why it was not acted on.
///
/// Slice 18.5a, and the whole of what a link can cause. Every decision is in
/// [`commands::navigation_for`]; what is here is the three things that need a window, an
/// event, or a thread that is not the one drawing the screen.
///
/// **Off the main thread.** Deciding means canonicalising a path and reading a row of
/// the workspace database, and the event loop this arrives on is what draws every window
/// in the process — a link naming a directory on a sleeping network volume would freeze
/// the application for as long as the filesystem took to answer. Same split, and the
/// same reason, as [`refresh_menu_bar`].
///
/// **A refusal is logged and nothing else.** Not a notice on the rail: the rail is
/// Tervin's own voice, and a sentence there chosen by whatever sent the link would be a
/// web page writing into the workspace. It does not raise the window either, so a page
/// that guesses at paths cannot use the guesses to make Tervin flash. What the user sees
/// is nothing at all, which is what "the link did not work" should look like; `TERVIN_LOG`
/// has the reason.
fn open_link(app: &tauri::AppHandle, state: &Arc<state::AppState>, url: String) {
    let app = app.clone();
    let state = Arc::clone(state);

    tauri::async_runtime::spawn_blocking(move || {
        let navigation = match commands::navigation_for(&state, &url) {
            Ok(navigation) => navigation,
            Err(refusal) => {
                tracing::warn!(
                    "a {}:// link was refused ({}): {}",
                    commands::URL_SCHEME,
                    refusal.code,
                    refusal.reason
                );
                return;
            }
        };

        // Exhaustive on purpose. Another variant of `Navigation` would fail to compile
        // here, which is where a reader should be made to think about what a link is now
        // able to cause.
        let payload = match &navigation {
            commands::Navigation::Project { path } => {
                // The host's half of opening a project, and the same call the palette's
                // own chooser makes. What it does not do is repaint: the surfaces
                // describing a project are the window's, which is what the event below
                // is for.
                let opened = commands::open_project(&state, path);
                tracing::info!("a {}:// link opened {opened}", commands::URL_SCHEME);
                serde_json::json!({ "kind": "project", "path": opened })
            }
            commands::Navigation::Thread { id } => {
                // Nothing to do on this side: a Thread's timeline is a surface, and the
                // host does not have one. The Thread is known to exist — that is what
                // `navigation_for` checked — so the event is the whole of what happens
                // here, and `App.tsx` loads the conversation out of the event store and
                // brings the Agents surface up when it arrives. Deliberately not a
                // resume: a Thread whose session has ended stays ended, and a link that
                // restarted an agent would be a web page starting a process.
                tracing::info!(
                    "a {}:// link asked for the Thread {}",
                    commands::URL_SCHEME,
                    id.as_str()
                );
                serde_json::json!({ "kind": "thread", "threadId": id.as_str() })
            }
            // Three more that are the window's, which has the tabs, the sheet that shows a
            // layout's commands and asks, and the page (#1003).
            commands::Navigation::Tab { path } => {
                serde_json::json!({ "kind": "tab", "path": path })
            }
            commands::Navigation::Layout { id } => {
                serde_json::json!({ "kind": "layout", "layoutId": id })
            }
            commands::Navigation::Settings { page } => {
                serde_json::json!({ "kind": "settings", "page": page })
            }
        };

        // Dropped rather than logged when there is no window: the only failure an emit
        // has is that there is nothing left to tell.
        // Anything else opens in one window (#330), the one brought forward, and is held until
        // that window asks; a project is the process's root, so every window adopts it.
        let front = window::front_workspace(&app);
        if payload["kind"] == "project" {
            let _ = app.emit(commands::LINK_OPENED_EVENT, payload);
        } else {
            opened_links::hold(&app, &state, &front, payload);
        }
        // Last, so the window comes forward to a workspace that has already been told.
        hotkey::summon_window(&app, &front);
    });
}

/// Answer "Open in Tervin" in the Services submenu.
///
/// Slice 18.5b, and thinner than it looks: the folder Finder was pointing at becomes the
/// `tervin://project/…` link that names it, and that link goes to [`open_link`] — the
/// same function, on the same thread, with the same refusals, that a link typed into a
/// browser reaches. Which is the whole point of building it this way. A Service cannot
/// open a directory outside the open project and the home directory, cannot follow a
/// symlink out of them, and cannot name anything that is not a directory, because none of
/// those decisions are taken here; they are taken in `commands::navigation_for`, once.
///
/// A refusal is a line in `TERVIN_LOG` and nothing on screen, which is
/// [`open_link`]'s rule and is kept rather than relaxed. The temptation to relax it is
/// real — unlike a link, a Service invocation *is* a gesture the user made, so there
/// would be somebody to tell — but a service provider reports a failure by writing to an
/// out-parameter before it returns, and by then nothing has been decided: the deciding is
/// off this thread on purpose. What could be shown instead is a notice chosen before the
/// answer is known, which is worse than silence. Settings › macOS states it.
///
/// A refusal to install is logged and nothing else, for the reason
/// [`install_approval_banner`] gives: a process with no application bundle is the
/// ordinary case in development and in every test binary, and macOS reads no `NSServices`
/// for one.
fn install_services_menu(app: &tauri::AppHandle, state: &Arc<state::AppState>) {
    let state = Arc::clone(state);
    let app = app.clone();
    let installed = macos::services::install(Arc::new(move |paths: Vec<std::path::PathBuf>| {
        match macos::services::requested(&paths) {
            macos::services::Requested::Open { link } => open_link(&app, &state, link),
            // Not a failure of anything: no folder, or more than one, and neither is a
            // question Tervin gets to answer by picking. The sentence says which.
            macos::services::Requested::Nothing(why) => {
                tracing::info!("\"{}\" did nothing: {why}", macos::services::MENU_ITEM)
            }
        }
    }));

    match installed {
        macos::services::Installed::Ready => {
            tracing::info!(
                "\"{}\" answers from the Services submenu",
                macos::services::MENU_ITEM
            );
        }
        macos::services::Installed::NotAttempted(why) => {
            tracing::debug!("no Services entry: {why}")
        }
    }
}

/// Answer the scripting dictionary.
///
/// Slice 32.2, and thin the way [`install_services_menu`] is thin: nothing is decided
/// here. `new tab` is [`ctl::open_tab`] — the verb `tervin ctl` serves — reached over a
/// different transport, so the containment rule, the audit rows and the "handed to the
/// window" epistemics are one implementation rather than two agreeing for now. `run
/// workflow` resolves the name against the project's real `.tervin/` in
/// [`macos::scripting::workflow_named`], writes the same two audit rows every external
/// verb writes, and asks the window for the consent surface; the sentence it returns to
/// the script claims asking and nothing more, because asking is all this function
/// observed. Both act as the external tool the audit names — never the user, never an
/// agent.
///
/// Slice 34.1d moved both decisions out into [`scripting_new_tab`] and
/// [`scripting_run_workflow`], where a test can drive them, and put the switch in front
/// of each. Registration happens once here and the setting flips at runtime, so the
/// question has to be asked per verb rather than answered at setup — see
/// [`ctl::SWITCHED_OFF`].
///
/// A refusal to install is logged and nothing else, for [`install_approval_banner`]'s
/// reason: a process with no application bundle — development, every test binary — has
/// `NSAppleScriptEnabled` declared nowhere, so no Apple event will arrive to answer.
fn install_scripting(app: &tauri::AppHandle, state: &Arc<state::AppState>) {
    use macos::scripting;

    // The same deps the socket serves with, built the same way. `open_tab_emitter`
    // rather than a scripting-specific path, so a tab asked for by AppleScript and a
    // tab asked for over the socket are indistinguishable past this point.
    let deps = ctl::CtlDeps::for_state(
        state,
        ctl::open_tab_emitter(app.clone()),
        ctl::approval_resolved_emitter(app.clone()),
    );

    let tab_deps = deps.clone();
    let workflow_deps = deps.clone();
    let workflow_app = app.clone();
    let count_state = Arc::clone(state);
    let root_state = Arc::clone(state);

    let installed = scripting::install(scripting::Deps {
        new_tab: Arc::new(move |cwd, sender| scripting_new_tab(&tab_deps, cwd, sender)),
        run_workflow: Arc::new(move |name, sender| {
            scripting_run_workflow(&workflow_deps, name, sender, &|found| {
                // Dropped rather than logged when the window is gone: the only
                // failure an emit has is that there is nothing left to tell.
                let _ = workflow_app.emit_to(
                    window::front_workspace(&workflow_app),
                    scripting::RUN_WORKFLOW_EVENT,
                    serde_json::json!({ "name": found.name, "path": found.path }),
                );
            })
        }),
        pane_count: Arc::new(move || count_state.ctl_pane_rows().len()),
        project_root: Arc::new(move || root_state.project_root().display().to_string()),
    });

    match installed {
        scripting::Installed::Ready => {
            tracing::info!(
                "the scripting dictionary is answered: `new tab`, `run workflow`, three \
                 read-only properties"
            );
        }
        scripting::Installed::NotAttempted(why) => {
            tracing::debug!("no AppleScript handlers: {why}")
        }
    }
}

/// `new tab`, decided: the switch, then [`ctl::open_tab`] and nothing of its own.
///
/// Public because it is the half worth driving from a test — `tests/scripting_dictionary.rs`
/// calls it with the setting off and on, which is the only way to reach this decision
/// without an application bundle and a real Apple event.
///
/// The refusal is audited with the same two rows the verb writes when it acts, and with
/// the path exactly as the script named it, because a denial that left no record would
/// make "external control is off" a claim with nothing behind it. Nothing is
/// canonicalised first: the containment rule belongs to the verb, and a switched-off
/// door should not be touching the disk to answer.
pub fn scripting_new_tab(
    deps: &ctl::CtlDeps,
    cwd: Option<&str>,
    sender: Option<&peer::AuditToken>,
) -> Result<(), String> {
    use macos::scripting;

    if !ctl::is_enabled(&deps.store) {
        let ctx = rules_engine::ActionContext::external(
            scripting::TOOL,
            (deps.project_root)().display().to_string(),
        );
        let action = match cwd {
            Some(named) => format!("open-tab {named}"),
            None => "open-tab".to_string(),
        };
        ctl::audit(deps, &ctx.actor, &action, "denied", ctl::SWITCHED_OFF);
        return Err(ctl::SWITCHED_OFF.to_string());
    }
    let deps = &apple_event_admitted(deps, sender)?;

    let reply = ctl::open_tab(deps, cwd, scripting::TOOL);
    if reply["ok"].as_bool() == Some(true) {
        Ok(())
    } else {
        // `error` is always set on a refusal; the fallback is for a reply shape this
        // crate no longer writes, not a case that occurs.
        Err(reply["error"]
            .as_str()
            .unwrap_or("The tab could not be opened.")
            .to_string())
    }
}

/// The access mode in front of the two Apple event verbs (spec 040 T031): the event's sender,
/// walked as a socket caller is, through its audit token, so a sender that exited and whose id
/// was given to a pane's program is not read as that program. A refusal writes no audit row,
/// as the socket's does not. The deps returned carry the origin their audit rows record.
fn apple_event_admitted(
    deps: &ctl::CtlDeps,
    sender: Option<&peer::AuditToken>,
) -> Result<ctl::CtlDeps, String> {
    // Judged on a thread of its own and waited for briefly: this runs on Cocoa's event
    // handler, and a daemon that stopped answering would hold it for the list's whole patience.
    // shortcut: a judgment past the wait is refused, not resumed; suspend the script command
    // (NSScriptCommand suspendExecution) if a slow daemon is ever ordinary.
    let (judging, token) = (deps.clone(), sender.copied());
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(match token {
            Some(token) => ctl::admit(&judging, &|| peer::token_pid(&token)),
            None => ctl::admit(&judging, &|| {
                Err("the Apple event named no sender".to_string())
            }),
        });
    });
    let origin = rx
        .recv_timeout(std::time::Duration::from_secs(1))
        .unwrap_or_else(|_| {
            Err(format!(
                "Tervin could not establish in time whether this program was started in one \
                 of its panes, so it answered nothing. {}",
                ctl::WIDEN
            ))
        })?;
    let mut admitted = deps.clone();
    admitted.origin = Some(origin);
    Ok(admitted)
}

/// `run workflow`, decided: the switch, then the name against the project's `.tervin/`.
///
/// `ask_window` is the one thing only a window can do, taken as a closure for the reason
/// [`ctl::CtlDeps`] takes its `open_tab` that way — production emits
/// [`macos::scripting::RUN_WORKFLOW_EVENT`], and a test records instead, which is what
/// makes "the window was not asked" assertable rather than merely likely.
///
/// The returned sentence claims asking and never opening, because asking is all this
/// function observed.
pub fn scripting_run_workflow(
    deps: &ctl::CtlDeps,
    name: &str,
    sender: Option<&peer::AuditToken>,
    ask_window: &dyn Fn(&macos::scripting::FoundWorkflow),
) -> Result<String, String> {
    use macos::scripting;

    let root = (deps.project_root)();
    let ctx = rules_engine::ActionContext::external(scripting::TOOL, root.display().to_string());

    if !ctl::is_enabled(&deps.store) {
        ctl::audit(
            deps,
            &ctx.actor,
            &format!("run-workflow {name}"),
            "denied",
            ctl::SWITCHED_OFF,
        );
        return Err(ctl::SWITCHED_OFF.to_string());
    }
    let deps = &apple_event_admitted(deps, sender)?;

    match scripting::workflow_named(&root, name) {
        Err(reason) => {
            ctl::audit(
                deps,
                &ctx.actor,
                &format!("run-workflow {name}"),
                "denied",
                &reason,
            );
            Err(reason)
        }
        Ok(found) => {
            if !ctl::audit(
                deps,
                &ctx.actor,
                &format!("run-workflow {}", found.path),
                "allowed",
                "Asked the window to open the workflow's consent surface.",
            ) {
                return Err(recorder::NOT_RECORDED.to_string());
            }
            ask_window(&found);
            Ok(format!(
                "Asked the window to open the consent surface for “{}”. \
                 Nothing was run.",
                found.name
            ))
        }
    }
}

/// The sentence a store composed when it refused a database a newer Tervin wrote, if
/// that is why startup failed (spec 046, US4).
pub fn refused_database(err: &anyhow::Error) -> Option<&str> {
    match (err.downcast_ref(), err.downcast_ref()) {
        (Some(block_engine::StoreError::FutureSchema { message, .. }), _)
        | (_, Some(tervin_work::WorkError::FutureSchema { message, .. })) => Some(message),
        _ => None,
    }
}

/// Say why Tervin is quitting where a person launching it from the Dock will see it: no
/// window opens over a refused database, and stderr goes nowhere they can read (T013).
fn alert_before_quitting(message: &str) {
    #[cfg(target_os = "macos")]
    if let Some(mtm) = objc2::MainThreadMarker::new() {
        objc2_app_kit::NSApplication::sharedApplication(mtm);
        let alert = objc2_app_kit::NSAlert::new(mtm);
        alert.setMessageText(&objc2_foundation::NSString::from_str(
            "Tervin cannot open its data",
        ));
        alert.setInformativeText(&objc2_foundation::NSString::from_str(message));
        alert.runModal();
    }
    #[cfg(not(target_os = "macos"))]
    let _ = message;
}

/// Whether to end a supervisor of another version, asked before there is a window.
///
/// Keeping it is the first button, so Return ends nothing.
fn ask_to_replace(question: &str) -> bool {
    #[cfg(target_os = "macos")]
    if let Some(mtm) = objc2::MainThreadMarker::new() {
        use objc2_foundation::NSString;
        objc2_app_kit::NSApplication::sharedApplication(mtm);
        let alert = objc2_app_kit::NSAlert::new(mtm);
        alert.setMessageText(&NSString::from_str("Close the terminals that still run?"));
        alert.setInformativeText(&NSString::from_str(question));
        alert.addButtonWithTitle(&NSString::from_str("Keep Them Running"));
        alert.addButtonWithTitle(&NSString::from_str("Close Them"));
        return alert.runModal() == objc2_app_kit::NSAlertSecondButtonReturn;
    }
    let _ = question;
    false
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

    let refused = |err: anyhow::Error| {
        if let Some(message) = refused_database(&err) {
            alert_before_quitting(message);
        }
        err
    };
    // Before the crash notice is taken, so a launch that stops here leaves it for the next.
    state::refuse_newer_databases().map_err(refused)?;

    // Read before the hook goes in, so a panic in this launch is never taken for the last.
    let crashes = crash::dir();
    let crash_notice = crash::take_unread_notice(&crashes);
    crash::install(crashes);

    // Who owns the panes, decided here and nowhere else.
    //
    // A supervisor already listening is used, and one is started where none is, unless the
    // person switched that off (#992). Whatever could not be had is said: the reason panes
    // are in this process instead reaches Settings on `ShellEnvironment`, and startup once.
    let state = state::AppState::open(|store| {
        let socket = state::daemon_socket();
        if !kept::wanted(store) {
            return state::Terminals::connect(&socket).keeping_no_more();
        }
        if !kept::MAY_START {
            return state::Terminals::connect(&socket);
        }
        match std::env::current_exe() {
            Ok(exe) => kept::open(&socket, &exe, &ask_to_replace),
            Err(why) => state::Terminals::fallen_back(
                &socket,
                format!("Terminals end when Tervin quits, because it could not find its own program: {why}"),
            ),
        }
    })
    .map_err(refused)?;
    tracing::info!(
        "panes are supervised by {:?}",
        state.terminals.status().kind
    );
    if let Some(notice) = state.terminals.startup_notice() {
        state.notice(notice);
    }
    if let Some(notice) = crash_notice {
        state.notice(notice);
    }

    // Before the window asks for the agents left running: one being started is waited for.
    if let Err(e) = holds::opened(&state) {
        state.notice(format!(
            "Tervin could not write down that it is open: {e}. Do not use `tervin agent start` \
             until Tervin was opened again."
        ));
    }

    // Before any launch can be asked for: a question filed late is one a launch did not see.
    grill::recover(&state.work, &state.store);

    // Spec 044 D9: a drive session ends when its Thread does or when it sits idle, whether
    // or not the window is looking.
    {
        let state = Arc::clone(&state);
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_secs(5));
            commands::drive_sweep(&state);
            browser_profile::sweep(&state);
            assistant::sweep(&state);
        });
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
    #[cfg(any(feature = "e2e", feature = "e2e-live"))]
    let builder = builder.plugin(tauri_plugin_wdio_webdriver::init());

    // Watch the three hand-edited config files. Started here rather than in
    // `AppState::new` because it needs somewhere to send what it finds, and the handle
    // that can reach the window only exists once Tauri has one.
    let watch_state = Arc::clone(&state);
    let dock_state = Arc::clone(&state);
    let open_files_state = Arc::clone(&state);
    let hotkey_state = Arc::clone(&state);
    let banner_state = Arc::clone(&state);
    let menu_bar_state = Arc::clone(&state);
    let task_state = Arc::clone(&state);
    let orbit_state = Arc::clone(&state);
    let supervisor_state = Arc::clone(&state);
    let link_state = Arc::clone(&state);
    let services_state = Arc::clone(&state);
    let scripting_state = Arc::clone(&state);
    let ctl_state = Arc::clone(&state);

    let app = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        // The plugin is what owns the OS-level hotkey manager; it registers nothing on
        // its own. Which chord is taken, and what pressing it does, is decided entirely
        // in `hotkey.rs` — none of this plugin's commands are granted to the webview.
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_page_load(|webview, _| dictation::left(webview.label()))
        // The red button. Registered on the builder rather than on the window, because
        // this has to be in force before the first frame — a close request answered by
        // the default is the process ending, and there is no second chance to intercept
        // it. `window::close_intent` holds the whole of the decision; everything here is
        // the two lines that carry it out.
        .on_window_event(|window, event| {
            sleepy_mode::window_event(window, event);
            hand_over::window_event(window.label(), event);
            page_pane::window_event(window, event);
            if matches!(
                event,
                tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
            ) {
                dictation::left(window.label());
            }
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window
                    .state::<Arc<state::AppState>>()
                    .language_servers
                    .left(window.label());
                let state = window.state::<Arc<state::AppState>>();
                state.open_files.lock().remove(window.label());
                state.window_files.window_closed(window.label());
                state.pages.window_closed(window.label());
            }
            let tauri::WindowEvent::CloseRequested { api, .. } = event else {
                return;
            };
            // Order in both hiding arms: refuse the close first, then hide. The reverse
            // leaves a window that is both hidden and on its way out, and whether it
            // survives that is the runtime's business rather than something this can
            // assert.
            match window::close_intent(macos::host(), window.label()) {
                window::CloseIntent::HideToBackground => {
                    api.prevent_close();
                    window::hide(window.app_handle());
                }
                window::CloseIntent::HideOnly => {
                    api.prevent_close();
                    let _ = window.hide();
                }
                // `main` closing where that is the quit. The hidden quick window would
                // otherwise keep the event loop, and the process, alive with nothing
                // on screen.
                window::CloseIntent::LetItClose if window.label() == window::MAIN_WINDOW => {
                    window.app_handle().exit(0);
                }
                // A later workspace window the person closed: only its own panes end (#330).
                window::CloseIntent::LetItClose if window::is_workspace(window.label()) => {
                    if window::waits_for_a_move(window) || quit::asks_to_close(window) {
                        api.prevent_close();
                        return;
                    }
                    window::closed(window.app_handle(), window.label());
                }
                window::CloseIntent::LetItClose => {}
            }
        })
        .manage(Arc::clone(&state))
        .setup(move |app| {
            let handle = app.handle().clone();
            connect::attach(handle.clone());

            // First, and the reason it is first is in `window::build_main`: the window is
            // built here rather than by Tauri's own startup so that a navigation handler
            // can be attached to it, and everything below that reaches for the window by
            // label would find nothing until this has run. A failure here leaves Tervin
            // with no window at all, which is not a state to continue quietly into.
            if let Err(e) = window::build_main(app) {
                tracing::error!("could not create the workspace window: {e}");
                return Err(e.into());
            }
            window::restore_others(app);

            // Then, and before the rest: a chord the user set is expected to work from
            // the moment Tervin is up rather than from the first paint of the webview.
            // A profile that never set one — every fresh profile — registers nothing.
            hotkey::restore(&handle, &hotkey_state);

            // Beside it for the same reason: the buttons on an approval banner have to
            // be registered with macOS before the first banner is posted, and an agent
            // can ask for permission before the webview has finished mounting.
            install_approval_banner(&handle, &banner_state);

            // ⌘Q and every other Quit asks first when something runs (#976).
            quit::install(&banner_state);

            // Keep Mac Awake is taken again before the menu is built, so the menu's first
            // checkmark is already the assertion actually held (spec 050).
            macos::keep_awake::restore(&menu_bar_state);

            // And beside that: the menu bar extra is the surface that answers a
            // permission when the window is not on screen, so it has to be there before
            // the window has been anywhere.
            install_menu_bar_extra(&handle, &menu_bar_state);
            // After it, because the Dock icon goes only where that item came.
            dock_icon::apply(&handle, &menu_bar_state);
            sleepy_mode::install(&handle);

            // And beside those two: a service message can be the launch that started
            // this process — somebody chose "Open in Tervin" with Tervin not running —
            // and macOS sends it as soon as the application finishes launching. A
            // provider set later than that is a first invocation that opens nothing.
            install_services_menu(&handle, &services_state);

            // And for the Services provider's reason one more time: `osascript` can be
            // what launched this process, and macOS delivers the pending Apple event as
            // soon as the application finishes launching. Handlers registered later
            // than that answer the second script and lose the first.
            install_scripting(&handle, &scripting_state);

            // Registered here rather than beside `kept::open`, because there is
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

            let pause_handle = handle.clone();
            supervisor_state
                .agent_pause
                .announce_to(move |pane, paused| {
                    let _ = pause_handle.emit(
                        agent_pause::PAUSED_EVENT,
                        serde_json::json!({ "paneId": pane.as_str(), "paused": paused }),
                    );
                });
            if let Err(e) = agent_pause::start(Arc::clone(&supervisor_state)) {
                tracing::warn!("idle agents will not be paused: {e}");
            }
            let codex_handle = handle.clone();
            let told = codex_panes::start(Arc::clone(&supervisor_state), move |found| {
                let _ = codex_handle.emit(codex_panes::SESSIONS_EVENT, found);
            });
            if let Err(e) = told {
                tracing::warn!("no Codex session of a pane will be offered again: {e}");
            }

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

            // A follow of an SCF run the last window closed on gets its Ledger row (spec 042).
            scf::reconcile(&orbit_state.store);
            // And a lease it held is said to be lost (#328).
            scf_runner::reconcile(&orbit_state.store, &orbit_state.work);
            // So does a review-voice review whose end was missed (spec 020).
            review_voice_run::reconcile(&orbit_state.store);

            // Every project opened from now on is reconciled too (`open_project`).
            let _ = work::ORBIT_APP.set(handle.clone());
            work::orbit_opened(&orbit_state);

            // Ask in one workspace only. Stop or expiry withdraws the same sheet
            // even if the person has since moved to another window.
            let forms = handle.clone();
            ctl_state.thread_forms.show_with(Box::new(move |request| {
                let window = window::front_workspace(&forms);
                forms.get_webview_window(&window)?;
                forms.emit_to(&window, "thread://form", request).ok()?;
                let id = request.form_id.clone();
                let forms = forms.clone();
                Some(Box::new(move || {
                    let _ = forms.emit_to(window, "thread://form-closed", id);
                }))
            }));

            // The external control socket, exactly when the stored setting says on —
            // which a fresh profile never does. Started here rather than in
            // `AppState::with_terminals` because `open-tab` needs a window to hand
            // its event to, and because a constructor that bound a socket would open
            // one behind every test that builds state.
            let ctl_deps = ctl::CtlDeps::for_state(
                &ctl_state,
                ctl::open_tab_emitter(handle.clone()),
                ctl::approval_resolved_emitter(handle.clone()),
            )
            .windowed(ctl::window_emitter(handle.clone(), Arc::clone(&ctl_state)))
            .launching(ctl::task_launcher(handle.clone(), Arc::clone(&ctl_state)))
            .telling(ctl::requests_emitter(
                handle.clone(),
                ctl_state.store.clone(),
            ));
            // An agent's request, held whichever adapter it came through.
            {
                use tauri::Emitter;
                let tell = handle.clone();
                ctl_state.holds.set_tell(move || {
                    let tell = tell.clone();
                    // Off the decision: an emit takes the window's locks and runs its listeners,
                    // and a hook's hold is counted in seconds.
                    tauri::async_runtime::spawn_blocking(move || {
                        let _ =
                            tell.emit(ctl::REQUESTS_EVENT, serde_json::json!({ "notice": null }));
                    });
                });
            }
            // A held sidecar launch goes on the approval sheet, and contributions to the
            // window, through the same events the socket uses (spec 041).
            {
                use tauri::Emitter;
                let tell = handle.clone();
                let tell: sidecar::Tell = Arc::new(move |event, payload| {
                    let _ = tell.emit(event, payload);
                });
                ctl_state.sidecars.set_tell(Arc::clone(&tell));
                ctl_state.language_servers.set_tell(Arc::clone(&tell));
                ctl_state.programs.set_tell(tell);
            }
            match ctl::start_if_enabled(&ctl_state, ctl_deps) {
                Ok(true) => tracing::info!(
                    "external control socket serving on {}",
                    ctl::socket_path().display()
                ),
                Ok(false) => {}
                // The setting says on and the socket is not there. The row is the gate
                // for the Apple event verbs too, so this is not "external control is
                // off": it is one of the two routes missing while the other answers,
                // and the notice says which — a sentence naming only the socket would
                // leave the reader believing nothing outside can reach Tervin.
                Err(e) => ctl_state.notice(format!(
                    "The external control socket could not be started: {e}. External \
                     control is still on, so the two AppleScript verbs still answer the programs \
                     the access mode admits, and \
                     the tervin ctl command has nothing to connect to; switch it off in \
                     Settings, in Bridge, or toggle it there to try the socket again."
                )),
            }

            // The files the panel has open, which is a different set from the three
            // above and a much smaller one: it is empty until somebody opens a file and
            // it holds exactly what is on screen. `crate::open_files` opens with why
            // this is not the file watching the explorer refuses to do.
            let open_files_handle = handle.clone();
            open_files::spawn(open_files_state, open_files::POLL_INTERVAL, move |event| {
                // Dropped rather than logged when the window is gone, for the config
                // watcher's reason: the only failure this can have is that there is
                // nothing left to tell.
                let _ = open_files_handle.emit_to(
                    event.window.clone(),
                    open_files::CHANGED_EVENT,
                    event,
                );
            });

            // After the project is known and the window is there: a fire's Threads are drawn in it.
            routines::watch(Arc::clone(&ctl_state), handle.clone());
            newer_version::watch(Arc::clone(&ctl_state.store));
            phone::start(&ctl_state, handle.clone());

            config_watch::spawn(
                watch_state,
                config_watch::WatchedConfigs::new(
                    agent_runtime::ProfileConfig::path(),
                    session_manager::TerminalProfileConfig::path(),
                    agent_runtime::McpConfig::path(),
                ),
                config_watch::POLL_INTERVAL,
                move |event| {
                    if event.file == config_watch::ConfigFile::Settings && event.applied {
                        dock_icon::apply(&handle, &dock_state);
                    }
                    // Dropped rather than logged when the window is gone: the only
                    // failure this can have is that there is nothing left to tell.
                    let recorder = config_watch::recorder(handle.webview_windows().into_keys());
                    let heard = config_watch::Heard { event, recorder };
                    let _ = handle.emit(config_watch::RELOADED_EVENT, heard);
                },
            );
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // terminal
            commands::pty_spawn,
            commands::pty_attach,
            commands::pty_write,
            commands::pty_write_not_run,
            ctl::command_line::command_line,
            far_shell::far_shell_offer,
            far_shell::far_shell_set_up,
            far_shell::far_shell_complete,
            far_shell::far_shell_fill,
            runs_in::pane_runs_in,
            hand_over::dropped_image,
            hand_over::pane_image_offer,
            hand_over::pane_image_copy,
            dictation::dictation_start,
            dictation::dictation_open,
            dictation::dictation_stop,
            dictation::dictation_type,
            dictation::dictation_languages,
            commands::pty_resize,
            commands::pty_close,
            commands::pane_places,
            clipboard_read::clipboard_read_answer,
            past_notices::notices_past,
            past_notices::notice_open,
            past_notices::notice_mutes,
            past_notices::notice_project_mute,
            past_notices::notice_project_unmute,
            past_notices::notice_muted_panes,
            project_extras::project_extras_get,
            project_extras::project_extras_agents,
            project_extras::project_extras_set,
            notice_sound::notice_sound,
            notice_sound::notice_sound_save,
            notice_sound::notice_sound_choose,
            notice_sound::notice_sound_play,
            commands::pane_looked_at,
            commands::window_new,
            commands::window_opening_take,
            commands::workspace_windows,
            tab_templates::template_questions,
            tab_templates::template_fill,
            tab_templates::template_worktree_cut,
            pane_move::pane_move_begin,
            pane_move::pane_move_emptied,
            pane_move::pane_move_give_up,
            pane_move::pane_move_listening,
            pane_move::pane_move_parcel,
            pane_move::pane_move_send,
            pane_move::pane_move_take,
            pane_move::pane_move_windows,
            output_flow::pty_output_read,
            // tmux control mode
            commands::tmux_cc_attach,
            commands::tmux_cc_run,
            commands::tmux_host_sessions,
            commands::tmux_cc_open_pane,
            commands::tmux_cc_detach,
            // a shell kept on a host
            commands::remote_shells,
            commands::remote_shell_preview,
            commands::remote_shell_open,
            commands::remote_shell_reconnect,
            commands::remote_shell_end,
            commands::remote_shell_forget,
            commands::remote_shell_line,
            commands::remote_read_sheet,
            commands::remote_read_agree,
            commands::remote_read,
            remote::board::remote_board,
            remote::board::remote_board_file,
            remote::board::remote_board_step,
            remote::board::remote_board_look,
            remote::board::remote_board_preview,
            remote::board::remote_board_launch,
            remote::board::remote_board_reconnect,
            // blocks
            commands::blocks_query,
            commands::block_get,
            commands::block_output,
            commands::command_correction,
            commands::block_output_page,
            commands::block_export,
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
            commands::git_identity,
            commands::git_diff,
            commands::git_branches,
            commands::git_log,
            commands::git_stage,
            commands::git_unstage,
            commands::git_apply_hunks,
            commands::review_attribution,
            commands::overlap_report,
            commands::proofmesh_reach,
            commands::proofmesh_freshness,
            commands::circuit_breaker_found,
            commands::circuit_breaker_session,
            commands::circuit_breaker_phases,
            commands::circuit_breaker_run_log,
            commands::circuit_breaker_verb,
            commands::unknot_status,
            commands::unknot_reach,
            commands::unknot_architecture,
            commands::unknot_explain,
            commands::unknot_diagnose,
            commands::unknot_campaign,
            commands::unknot_campaign_spec,
            commands::unknot_bundle,
            commands::warden_probe,
            commands::warden_coverage,
            commands::proofmesh_watch_start,
            commands::extension_list,
            commands::ghostty_config,
            commands::other_terminal_settings,
            commands::extension_inspect,
            commands::extension_install,
            commands::extension_fetch,
            commands::extension_install_fetched,
            commands::extension_check,
            commands::extension_go_back,
            commands::extension_remove,
            commands::extension_programs,
            commands::extension_start,
            commands::extension_stop,
            commands::extension_log,
            commands::extension_ask,
            commands::extension_form_answer,
            commands::extension_contributions,
            commands::extension_switch,
            commands::catalogue_list,
            commands::catalogue_look,
            commands::catalogue_add,
            commands::catalogue_read,
            commands::catalogue_remove,
            commands::catalogue_fetch,
            commands::sidecar_list,
            commands::sidecar_start,
            commands::sidecar_stop,
            commands::sidecar_log,
            commands::sidecar_contributions,
            commands::form_answer,
            commands::thread_form_answer,
            commands::proofmesh_watch_stop,
            commands::proofmesh_recipe,
            commands::proofmesh_recipe_run,
            commands::git_conflicts,
            commands::git_resolve_conflict,
            commands::git_operation_continue,
            commands::git_operation_abort,
            commands::git_checkouts,
            commands::git_graph,
            commands::git_blame_with_agent,
            commands::git_stash_list,
            commands::git_stash_show,
            commands::git_stash_apply,
            commands::git_stash_pop,
            commands::git_stash_drop,
            commands::checkpoint_list,
            commands::checkpoint_restore,
            commands::checkpoint_blocks,
            commands::git_rebase_plan,
            commands::git_rebase_run,
            review_commit::git_commit_offer,
            review_commit::git_commit,
            review_commit::git_push_offer,
            review_commit::git_push,
            review_commit::git_compare,
            review_commit::git_edit_lines,
            pull_request::branch::git_pull_offer,
            pull_request::branch::git_pull_create,
            commands::code_map_read,
            // universal search
            commands::search_all,
            // rules
            commands::rules_list,
            commands::rules_pending,
            commands::approval_impact,
            commands::review_deletions,
            commands::rules_evaluate,
            commands::command_inspect,
            commands::rules_resolve,
            commands::rules_add,
            commands::rules_remove,
            commands::rules_switch,
            commands::rules_preview,
            commands::rules_project,
            commands::rules_project_answer,
            commands::muse_workspace_trust,
            commands::muse_workspace_trust_answer,
            commands::audit_recent,
            commands::audit_unrecorded,
            // agents
            commands::agents_overview,
            commands::runtime_read_models,
            commands::agents_discovery,
            commands::host_plugins,
            commands::providers_status,
            commands::provider_test,
            commands::agents_unclassified,
            commands::event_raw_payload,
            commands::project_instructions,
            commands::skills_list,
            commands::acp_registry_read,
            newer_version::newer_version_read,
            newer_version::newer_version_switch,
            newer_version::newer_version_check,
            phone::phone_status,
            phone::phone_switch,
            phone::phone_pair,
            phone::phone_pair_answer,
            phone::phone_forget,
            commands::agents_add_acp,
            commands::agent_acp_version,
            commands::agents_add_local_model,
            commands::agents_save_profiles,
            commands::thread_start,
            commands::thread_send,
            letters::agent_letters,
            letters::agent_letter_send,
            letters::agent_letter_discard,
            assistant::assistant_status,
            assistant::assistant_start,
            assistant::assistant_stop,
            commands::thread_interrupt,
            commands::preview_open,
            commands::internet_open,
            browser_profile::browser_profile_status,
            browser_profile::browser_profile_open,
            browser_profile::browser_profile_forget,
            commands::drive_list,
            commands::drive_grant,
            commands::drive_stop,
            commands::thread_set_permission_mode,
            agent_questions::agent_question,
            commands::thread_question_engaged,
            commands::thread_info,
            commands::thread_events,
            commands::thread_handoff,
            commands::thread_handoff_send,
            commands::prompts_search,
            commands::history_retention,
            commands::history_set_retention,
            // the ledger
            commands::ledger_recent,
            commands::ledger_verify,
            work::run_list,
            work::run_trace,
            work::run_trace_markdown,
            work::run_trace_statement,
            work::orbit_doctor,
            work::orbit_init,
            work::orbit_preview,
            work::orbit_launch,
            work::orbit_resume,
            work::orbit_refresh,
            work::orbit_runs,
            work::orbit_report,
            work::orbit_verify,
            work::partner_check,
            work::partner_launch,
            work::partner_stop,
            work::partner_answer,
            work::stack_status,
            work::stack_doctor,
            work::pr_compose,
            work::pr_status,
            pull_request::tab_pull_request,
            work::pr_create,
            work::pr_check_log,
            work::pr_merge,
            // notifications
            commands::notification_settings,
            commands::notification_settings_save,
            commands::threads_list,
            commands::thread_stop,
            commands::thread_resume,
            commands::threads_take_back,
            commands::thread_fork,
            commands::thread_compact,
            web_page::web_page_fetch,
            commands::thread_worktrees,
            commands::threads_recent,
            commands::plan_read,
            commands::plan_save,
            thread_export::thread_export,
            commands::thread_rename,
            commands::thread_forget,
            commands::threads_forget_all,
            // background work
            commands::tasks_list,
            commands::system_load,
            commands::toolchain,
            // the work model: a Spec is its file and its review state
            work::spec_list,
            work::spec_read,
            work::spec_trace_warden,
            work::spec_save,
            work::spec_approve,
            work::question_resolve,
            work::spec_validate,
            grill::spec_grills,
            grill::grill_overturn,
            clarify::clarify_sheet,
            clarify::clarify_run,
            // the work model: a Task is a card on one project's board
            work::task_list,
            work::launch_preview,
            work::task_launch,
            work::remote_reconnect,
            remote::moving::agent_move_check,
            remote::moving::agent_move,
            remote::moving::agent_move_give_up,
            work::remote_fetch,
            work::remote_resume,
            work::remote_disconnect_settings,
            work::remote_disconnect_setting_save,
            work::arena::arena_preview,
            work::arena::arena_launch,
            work::arena::arena_pick,
            work::judge::arena_judge_sheet,
            work::judge::arena_judge_run,
            work::route_rate,
            work::route_show,
            work::isolation_probe,
            work::isolation_defaults_save,
            work::project_gates_list,
            work::project_gates_save,
            work::task_gates_run,
            work::speckit_import,
            work::speckit_save_ticks,
            work::clarifications_write,
            work::speckit_issues,
            work::speckit_issues_create,
            work::launchpad_list,
            work::launchpad_take,
            work::task_create,
            work::task_update,
            work::task_token_limit,
            work::task_move,
            work::task_archive,
            work::task_delete,
            work::task_criteria_set,
            work::plan_gate_approve,
            work::task_change,
            work::task_verdict,
            work::gate_list,
            work::gate_answer,
            work::merge_queue::merge_queue_list,
            work::merge_queue::merge_queue_next,
            work::merge_queue::merge_set_look,
            work::merge_queue::merge_set_make,
            work::merge_queue::merge_set_break,
            // the work model: a Role is what a Task is launched as, per project
            work::role_list,
            knowledge::memory_list,
            connect::integration_list,
            connect::integration_save,
            connect::integration_test,
            connect::notification_list,
            scf::scf_settings_get,
            scf::scf_settings_save,
            scf::scf_read,
            scf::scf_deciding_hold,
            scf::scf_deciding_forget,
            scf::scf_deciding_held,
            secret_address::secret_address_state,
            secret_address::secret_address_set,
            secret_address::secret_address_forget,
            secret_address::secret_address_remove,
            mcp_servers::mcp_servers,
            mcp_servers::mcp_server_add,
            mcp_servers::mcp_server_remove,
            mcp_servers::mcp_server_older,
            mcp_servers::mcp_look,
            mcp_servers::mcp_sign_in,
            mcp_servers::mcp_sign_in_cancel,
            mcp_servers::mcp_sign_out,
            mcp_servers::mcp_choices,
            mcp_servers::mcp_choice_found,
            mcp_servers::mcp_registry_read,
            scf::scf_approval,
            scf::scf_decide,
            scf::scf_start_sheet,
            scf::scf_start,
            scf::scf_follow,
            scf::scf_unfollow,
            scf_runner::scf_runner_state,
            scf_runner::scf_runner_register,
            scf_runner::scf_runner_list,
            scf_runner::scf_runner_remove,
            scf_runner::scf_lease_look,
            scf_runner::scf_lease_take,
            scf_runner::scf_result_sheet,
            scf_runner::scf_result_send,
            scf_runner::scf_lease_give_back,
            scf_runner::scf_lease_ask,
            knowledge::memory_append,
            knowledge::memory_decide,
            knowledge::memory_promote,
            knowledge::knowledge_status,
            knowledge::knowledge_reindex,
            knowledge::knowledge_search,
            text_search::text_search,
            text_search::text_search_stop,
            knowledge::knowledge_settings_save,
            work::role_save,
            work::board_rule_list,
            work::board_rule_save,
            routines::routine_list,
            routines::routine_save,
            work::role_delete,
            work::comment_list,
            work::comment_save,
            work::comment_delete,
            review_voice::review_voice_status,
            review_voice::review_voice_policy,
            review_voice::review_voice_feedback,
            review_voice::review_voice_explain,
            review_voice::review_voice_queue,
            review_voice_run::review_voice_prepare,
            review_voice_run::review_voice_run,
            review_voice_run::review_voice_stop,
            review_voice_run::review_voice_discard,
            reviewers::reviewer_list,
            reviewers::reviewer_run,
            reviewers::reviewer_stop,
            reviewers::finding_list,
            lane_findings::check_sheet,
            lane_findings::check_run,
            reviewers::finding_judge,
            // Usage: verdict outcomes, board gate waits and Task times over a window (spec 011)
            work::insights_series,
            usage_by_work::usage_by_work,
            // History's Decisions view: the open project's verdicts (spec 011 T005)
            work::verdict_recent,
            // environment and settings
            commands::path_complete,
            commands::shell_complete,
            commands::fs_list_dir,
            commands::fs_read_text,
            commands::fs_read_picture,
            commands::fs_pdf_page,
            commands::fs_write_text,
            commands::fs_watch_open,
            commands::fs_watch_close,
            window_files::window_files,
            page_pane::page_open,
            page_pane::page_place,
            page_pane::page_act,
            page_pane::pages_away,
            commands::fs_create,
            commands::fs_rename,
            commands::fs_trash,
            commands::lsp_state,
            commands::lsp_switch,
            commands::lsp_sync,
            commands::lsp_ask,
            commands::lsp_format,
            commands::path_index_status,
            commands::path_index_rebuild,
            commands::ui_log,
            commands::environment,
            commands::daemon_status,
            commands::kept_terminals,
            commands::kept_terminal_end,
            commands::shell_integration_install,
            commands::shell_integration_uninstall,
            commands::aliases_reload,
            commands::alias_expand,
            commands::program_missing,
            commands::settings_get,
            commands::settings_set,
            commands::settings_merge,
            commands::ctl_status,
            commands::ctl_set,
            commands::agent_teams_set,
            commands::ctl_attach_screen,
            commands::ctl_take_screen_back,
            commands::ctl_watched_screen,
            commands::color_scheme_set,
            commands::system_appearance,
            commands::macos_status,
            commands::dock_badge_set,
            commands::hotkey_status,
            commands::hotkey_set,
            commands::quick_terminal_status,
            commands::quick_terminal_set_chord,
            commands::quick_terminal_hold,
            commands::scrollback_save,
            commands::scrollback_load,
            commands::scrollback_retain,
            commands::workspace_save,
            commands::workspace_load,
            commands::workspace_list,
            commands::workspace_delete,
            commands::set_project_root,
            commands::follow_project_root,
            commands::workspace_dir,
            commands::workspace_dir_consent,
            // triggers
            commands::triggers_list,
            commands::triggers_save,
            commands::triggers_test,
            commands::workflows,
            commands::workflow_plan,
            commands::workspace_layout_read,
            commands::workspace_layout_dirs,
            commands::notebooks,
            commands::notebook_open,
            commands::notebook_save,
            commands::notebook_plan,
            commands::workflow_export,
            commands::notebook_export,
            commands::open_path,
            commands::reveal_path,
            editor::editors_list,
            editor::editor_choose,
            editor::open_in_editor,
            web_links::web_link_rules,
            web_links::web_link_rule_choose,
            web_links::web_link_rule_remove,
            web_links::web_link_open,
            opened_links::link_next,
            login_item::login_item,
            dock_icon::dock_icon,
            dock_icon::app_icon,
            command_file::command_file_next,
            command_file::command_file_ask,
            command_file::command_file_check,
            command_file::command_file_close,
            commands::theme_export,
            commands::theme_import,
            commands::terminal_image_choose,
            commands::terminal_image_keep,
            commands::terminal_image_remove,
            commands::terminal_image_read,
            // history and workflows
            commands::saved_commands,
            commands::saved_command_upsert,
            commands::saved_command_delete,
            commands::saved_command_render,
            saved_prompts::saved_prompts,
            saved_prompts::saved_prompt_save,
            saved_prompts::saved_prompt_delete,
            saved_prompts::saved_prompt_render,
            argument_choices::argument_choices_offer,
            argument_choices::argument_choices_run,
            variable_sets::variable_sets,
            variable_sets::variable_set_save,
            variable_sets::variable_set_delete,
            commands::command_history,
            commands::propose_command_line,
            commands::recent_directories,
            commands::forget_directory,
            // connections
            commands::connections,
            commands::requests_read,
            commands::connection_launch_spec,
            commands::connection_profiles,
            commands::connection_profile_save,
            commands::connection_profile_delete,
            commands::terminal_profiles,
            commands::terminal_profiles_save,
            commands::terminal_profile_launch_spec,
            commands::ssh_probe,
            hosts::host_copy_plan,
            hosts::host_copy_folder,
            hosts::tailscale_machines,
            commands::ssh_key_status,
            commands::ssh_forward_start,
            commands::ssh_forward_stop,
            commands::ssh_forwards_status,
            commands::sftp_capability,
        ])
        // Built rather than run, so the event loop's own events can be answered. There
        // is exactly one Tervin answers — a `tervin://` link — and it cannot be reached
        // any other way: `RunEvent` is delivered to this callback and to nothing else,
        // and it is not a window event, so no `Listener` registered in `setup` would
        // ever see it.
        .build(tauri::generate_context!())
        .map_err(|e| anyhow::anyhow!("failed to start Tervin: {e}"))?;

    app.run(move |app, event| {
        for url in opened_urls(&event) {
            if let Some(path) = command_file::path_in(&url) {
                command_file::opened(app, &link_state, path);
                continue;
            }
            open_link(app, &link_state, url);
        }
        if matches!(event, tauri::RunEvent::Ready) {
            dock_icon::draw(app, &link_state.store);
        }
        // The Dock icon, which is the route back that macOS provides itself and the only
        // one a person finds without being told. `RunEvent::Reopen` is
        // `applicationShouldHandleReopen:` and, like `Opened` above, reaches this
        // callback and nothing else.
        if let Some(visible) = reopen_has_visible_windows(&event) {
            window::reopened(app, visible);
        }
        // The children this process started and nothing else will reap. `ssh -N` is
        // the first: PTYs die with their session, the daemon is deliberately
        // outlived, and a forward is neither — it is a tunnel the user asked this
        // window for, and a window that is gone can no longer be asked to stop it.
        // Here rather than in a `Drop` because the registry is process-global and the
        // run loop is the only thing that observes the process ending at all.
        if matches!(event, tauri::RunEvent::Exit) {
            // A banner quiet hours still hold would come from a Tervin that is gone.
            macos::notify::drop_waiting();
            // First, while everything these agents' rows are written with is still there (#911).
            let going_on =
                tauri::async_runtime::block_on(holds::quit(&link_state, recorder::QUIT_WAIT));
            if going_on > 0 {
                tracing::info!("left {going_on} agent(s) running on the way out");
            }
            // An answer an agent has already taken is on the board before the process goes (#828).
            let answers = agent_questions::quit(&link_state, recorder::QUIT_WAIT);
            if !tauri::async_runtime::block_on(answers) {
                tracing::warn!("Tervin quit with an answer to an agent still unrecorded");
            }
            // Before anything is ended, so what is ended can clean up (#1006).
            link_state.agent_pause.go_on_all();
            // After the hand-over above and with every window's session saved (#992).
            quit::end_terminals(&link_state);
            link_state.pages.end_all();
            let ended = connection_profiles::forwards_stop_all();
            if ended > 0 {
                tracing::info!("stopped {ended} ssh forward connection(s) on the way out");
            }
            // The other: a `proofmesh mcp` ends at the end of its stdin, which this
            // process dying is, unless it is too busy to read.
            link_state.proofmesh.stop_all();
            link_state.proofmesh_watch.stop_all();
            link_state.sidecars.stop_all("Stopped because Tervin quit.");
            link_state.programs.stop_all("Stopped because Tervin quit.");
            link_state.language_servers.stop_all();
            gates::stop_all();
            // The wait partner runs get, for the same reason: the review's Run is sealed at its end.
            review_voice_run::stop_all(std::time::Duration::from_secs(8));
            // A partner run's Run is sealed when its process ends, so it is ended here.
            partner::stop_all(std::time::Duration::from_secs(8));
            // macOS drops a process's assertions when it exits; released here rather than
            // left to that.
            sleepy_mode::shutdown();
            drop(link_state.keep_awake.lock().take());
            // Withdraws the commands from outside still waiting on the person, while the
            // recorder below can still take the rows that say so (#555).
            drop(link_state.ctl.lock().take());
            // A denial reaches its agent before it is recorded, so a quit can arrive in
            // between; from here on one is recorded first (#523).
            if !link_state.close_recorder(recorder::QUIT_WAIT) {
                tracing::warn!("Tervin quit with permission decisions still unrecorded");
            }
        }
    });

    // Not reached on macOS, where the event loop above ends the process rather than
    // returning. Written out because `run` is typed as though it returns.
    Ok(())
}
