//! Hiding Tervin's Dock icon (#985), off by default, and which picture it has (#1020).
//!
//! Without the icon there is no application menu and no place in ⌘Tab, so it is hidden only while
//! the menu bar item is there to come back by. Opening Tervin again from Finder is the other way
//! back and needs nothing here: it arrives as `RunEvent::Reopen` (`crate::window`).
//!
//! The picture is the running application's only. Finder and the tile of a closed Tervin draw the
//! file in the bundle, which is signed and is not written.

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

/// The `kv` row of the picture, which `settings_set` refuses: this module puts it in the Dock too.
pub const PICTURE_KEY: &str = "app.icon";
/// The icon Tervin was built with.
pub const BUILT: &str = "standard";
pub const PICTURES: &[&str] = &[BUILT, "light", "grey", "mono"];

/// The file of each picture: the built one at the size Settings draws, since macOS has the rest, and
/// the others as `scripts/app-icons.mjs` draws them.
fn picture(name: &str) -> Option<&'static [u8]> {
    match name {
        BUILT => Some(include_bytes!("../icons/128x128.png")),
        "light" => Some(include_bytes!("../icons/choices/light.png")),
        "grey" => Some(include_bytes!("../icons/choices/grey.png")),
        "mono" => Some(include_bytes!("../icons/choices/mono.png")),
        _ => None,
    }
}

/// The picture chosen: the built one where nothing, or nothing Tervin has, is stored.
fn chosen(store: &block_engine::Store) -> Result<&'static str> {
    let stored = store.kv_get(PICTURE_KEY).map_err(CommandError::from)?;
    let known = PICTURES.iter().find(|p| Some(**p) == stored.as_deref());
    Ok(known.copied().unwrap_or(BUILT))
}

#[derive(Debug, Serialize)]
pub struct AppIcon {
    pub choice: &'static str,
    /// Each picture's name and the picture, as a `data:` address the window can draw.
    pub pictures: Vec<(&'static str, String)>,
}

/// Which picture the Dock icon has, changed first when `choice` is given.
#[tauri::command]
pub async fn app_icon(
    state: State<'_, Arc<AppState>>,
    app: AppHandle,
    choice: Option<String>,
) -> Result<AppIcon> {
    if let Some(choice) = choice {
        let Some(name) = PICTURES.iter().copied().find(|p| *p == choice) else {
            return Err(CommandError::new("app_icon", "Tervin has no such icon."));
        };
        let store = state.store.clone();
        crate::commands::blocking(move || {
            crate::settings_file::set(&store, PICTURE_KEY, name).map_err(CommandError::from)
        })
        .await?;
        draw(&app, &state.store);
    }
    use base64::Engine as _;
    let address = |name| {
        let png = picture(name).unwrap_or_default();
        let text = base64::engine::general_purpose::STANDARD.encode(png);
        (name, format!("data:image/png;base64,{text}"))
    };
    Ok(AppIcon {
        choice: chosen(&state.store)?,
        pictures: PICTURES.iter().copied().map(address).collect(),
    })
}

/// Whether the Dock has a picture Tervin put there. Until it has, the built one is left alone.
static DRAWN: AtomicBool = AtomicBool::new(false);

/// Give the Dock icon the picture stored when the main thread comes to it, so of two changes at once
/// the one stored last is the one drawn last.
///
/// Also from `RunEvent::Ready`: under `tauri dev` Tauri sets an icon of its own after `setup`.
#[cfg(target_os = "macos")]
pub fn draw(app: &AppHandle, store: &Arc<block_engine::Store>) {
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;
    let store = Arc::clone(store);
    let drawn = app.run_on_main_thread(move || {
        let Some(mtm) = MainThreadMarker::new() else {
            return;
        };
        let name = chosen(&store).unwrap_or(BUILT);
        if !DRAWN.swap(name != BUILT, Ordering::SeqCst) && name == BUILT {
            return;
        }
        // The program `tauri dev` starts has no bundle to take the built one from.
        let png = picture(name).filter(|_| name != BUILT || tauri::is_dev());
        let image =
            png.and_then(|png| NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(png)));
        // SAFETY: AppKit documents nil as "the icon in the bundle again".
        unsafe { NSApplication::sharedApplication(mtm).setApplicationIconImage(image.as_deref()) };
    });
    if let Err(e) = drawn {
        tracing::warn!("the app icon was not changed: {e}");
    }
}

#[cfg(not(target_os = "macos"))]
pub fn draw(_: &AppHandle, _: &Arc<block_engine::Store>) {}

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
        // Shown again, the tile is a new one.
        draw(&app, &state.store);
    }
    Ok(DockIcon {
        hidden: HIDDEN.load(Ordering::SeqCst),
        wanted: wanted(&state.store)?,
        refused,
    })
}

/// Make the Dock agree with the stored choices: at launch, once the menu bar item was tried, and
/// after `settings.toml` was applied.
pub fn apply(app: &AppHandle, state: &AppState) {
    let hide = wanted(&state.store).unwrap_or(false);
    match may_hide(crate::menu_bar_item_exists(app)) {
        Ok(()) => put(app, hide),
        Err(why) if hide => state.notice(format!("The Dock icon was not hidden. {why}")),
        Err(_) => {}
    }
    draw(app, &state.store);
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
    fn every_icon_to_choose_is_a_picture_and_a_row_that_names_none_is_the_built_one() {
        for name in PICTURES {
            let png = picture(name).unwrap_or_else(|| panic!("{name} has no picture"));
            assert!(png.starts_with(b"\x89PNG"), "{name}");
        }
        let store = block_engine::Store::open_in_memory().unwrap();
        for (stored, drawn) in [("", BUILT), ("neon", BUILT), ("grey", "grey")] {
            store.kv_set(PICTURE_KEY, stored).unwrap();
            assert_eq!(chosen(&store).unwrap(), drawn, "{stored:?}");
        }
    }

    #[test]
    fn a_fresh_profile_keeps_its_dock_icon() {
        let store = block_engine::Store::open_in_memory().unwrap();
        assert!(!wanted(&store).unwrap());
    }
}
