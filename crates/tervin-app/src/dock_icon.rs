//! Hiding Tervin's Dock icon (#985), off by default.
//!
//! Without the icon there is no application menu and no place in ⌘Tab, so it is hidden only while
//! the menu bar item is there to come back by. Opening Tervin again from Finder is the other way
//! back and needs nothing here: it arrives as `RunEvent::Reopen` (`crate::window`).

use crate::commands::{CommandError, Result};
use crate::state::AppState;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, State};

/// The `kv` row, which `settings_set` refuses: this module checks for a way back first.
pub const KEY: &str = "dock.icon";
pub const SHOW: &str = "show";
pub const HIDE: &str = "hide";

/// What a person reads instead of losing the last way back.
const NO_WAY_BACK: &str =
    "Tervin's menu bar item is not there, so the Dock icon stays: without either, a hidden \
     window would have nothing on screen to bring it back.";

/// Whether the icon may be hidden, given whether the menu bar item exists.
fn may_hide(menu_bar_item: bool) -> std::result::Result<(), &'static str> {
    if !cfg!(target_os = "macos") {
        return Err("Only macOS has a Dock icon to hide.");
    }
    menu_bar_item.then_some(()).ok_or(NO_WAY_BACK)
}

fn wanted(store: &block_engine::Store) -> Result<bool> {
    Ok(store.kv_get(KEY).map_err(CommandError::from)?.as_deref() == Some(HIDE))
}

#[derive(Debug, Serialize)]
pub struct DockIcon {
    /// Whether it is hidden now, which macOS or [`NO_WAY_BACK`] can keep from being what is stored.
    pub hidden: bool,
    /// What is stored, and so what the next start tries.
    pub wanted: bool,
    /// Why it cannot be hidden now, whatever is stored.
    pub refused: Option<&'static str>,
}

/// Whether the Dock icon is hidden, changed first when `hidden` is given.
#[tauri::command]
pub async fn dock_icon(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    hidden: Option<bool>,
) -> Result<DockIcon> {
    let refused = may_hide(crate::menu_bar_item_exists(&app)).err();
    if let Some(hide) = hidden {
        if let (true, Some(why)) = (hide, refused) {
            return Err(CommandError::new("no_way_back", why));
        }
        let store = state.store.clone();
        crate::commands::blocking(move || {
            crate::settings_file::set(&store, KEY, if hide { HIDE } else { SHOW })
                .map_err(CommandError::from)
        })
        .await?;
        put(&app, hide);
    }
    Ok(DockIcon {
        hidden: HIDDEN.load(Ordering::SeqCst),
        wanted: wanted(&state.store)?,
        refused,
    })
}

/// Make the Dock agree with the stored choice: at launch, once the menu bar item was tried, and
/// after `settings.toml` was applied.
pub fn apply(app: &AppHandle, state: &AppState) {
    let hide = wanted(&state.store).unwrap_or(false);
    match may_hide(crate::menu_bar_item_exists(app)) {
        Ok(()) => put(app, hide),
        Err(why) if hide => state.notice(format!("The Dock icon was not hidden. {why}")),
        Err(_) => {}
    }
}

/// Whether the icon is hidden now. macOS starts an application with its icon showing.
static HIDDEN: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "macos")]
fn put(app: &AppHandle, hide: bool) {
    if HIDDEN.swap(hide, Ordering::SeqCst) == hide {
        return;
    }
    let policy = if hide {
        tauri::ActivationPolicy::Accessory
    } else {
        tauri::ActivationPolicy::Regular
    };
    if let Err(e) = app.set_activation_policy(policy) {
        HIDDEN.store(!hide, Ordering::SeqCst);
        tracing::warn!("macOS would not change the Dock icon: {e}");
        return;
    }
    // macOS puts an application's windows behind the others as it leaves the Dock.
    if crate::window::workspace_visible(app) {
        crate::hotkey::summon_window(app, &crate::window::front_workspace(app));
    }
}

#[cfg(not(target_os = "macos"))]
fn put(_: &AppHandle, _: bool) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[cfg(target_os = "macos")]
    fn the_icon_is_not_hidden_when_the_menu_bar_item_is_not_there_either() {
        assert_eq!(may_hide(true), Ok(()));
        assert_eq!(may_hide(false), Err(NO_WAY_BACK));
    }

    #[test]
    fn a_fresh_profile_keeps_its_dock_icon() {
        let store = block_engine::Store::open_in_memory().unwrap();
        assert!(!wanted(&store).unwrap());
    }
}
