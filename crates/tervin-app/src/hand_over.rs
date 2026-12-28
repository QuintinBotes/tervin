//! A picture on its way to an agent (#979): one dropped on the composer, and one pasted into a pane.
//!
//! **An agent in a pane is a program Tervin has no channel to**, so what it is given is a path, typed
//! at the pane by the window with no Return. The picture is therefore a file first: on this machine
//! in a private folder that macOS empties, or on the host the pane is on, where a person is shown
//! what is copied where and presses ([`crate::remote::picture`]).
//!
//! Nothing here sends a picture to an agent Tervin runs. That is an `Attachment::Image`, made in
//! the window and sent with the prompt it is drawn beside.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use base64::Engine as _;
use parking_lot::Mutex;
use serde::Serialize;
use tauri::State;
use tervin_core::PaneId;

use crate::commands::{blocking, CommandError, Result};
use crate::remote::{picture, shell, Ssh};
use crate::state::AppState;
use crate::terminal_image::{drawable, open, read_checked, MAX_BYTES};

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("picture", why)
}

/// A file as it was when it was dropped: device, inode, size and time of the last change.
type Stamp = (u64, u64, u64, i64, i64);

fn stamp(file: &std::fs::Metadata) -> Stamp {
    use std::os::unix::fs::MetadataExt as _;
    (
        file.dev(),
        file.ino(),
        file.size(),
        file.mtime(),
        file.mtime_nsec(),
    )
}

/// What the last drop on each window carried and has not been read, as the system told this process.
static DROPPED: Mutex<Option<HashMap<String, HashMap<PathBuf, Stamp>>>> = Mutex::new(None);

/// Remember what is dropped on a window, so that [`dropped_image`] reads that and nothing else.
pub fn window_event(window: &str, event: &tauri::WindowEvent) {
    match event {
        tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) => {
            dropped(window, paths);
        }
        tauri::WindowEvent::Destroyed => dropped(window, &[]),
        _ => {}
    }
}

fn dropped(window: &str, paths: &[PathBuf]) {
    // Asked about and not opened: this is the window's own thread, and a pipe waits for a writer.
    let files = paths
        .iter()
        .filter_map(|path| Some((path.clone(), stamp(&std::fs::metadata(path).ok()?))))
        .collect();
    DROPPED
        .lock()
        .get_or_insert_default()
        .insert(window.to_string(), files);
}

/// A picture for the window: the kind its bytes are, and those in base64.
#[derive(Debug, PartialEq, Serialize)]
pub struct Picture {
    pub media_type: &'static str,
    pub data: String,
}

/// The picture dropped at `path`, once, and only while it is the file that was dropped.
fn read_dropped(window: &str, path: &Path) -> Result<Picture> {
    let was = DROPPED
        .lock()
        .as_mut()
        .and_then(|all| all.get_mut(window)?.remove(path))
        .ok_or_else(|| refused("That file was not dropped on this window."))?;
    let file = open(path).map_err(|why| refused(format!("{} {why}", path.display())))?;
    if stamp(&file.metadata().map_err(refused)?) != was {
        return Err(refused(format!(
            "{} changed after it was dropped, so it was not read.",
            path.display()
        )));
    }
    let bytes = read_checked(file).map_err(|why| refused(format!("{} {why}", path.display())))?;
    Ok(Picture {
        media_type: kind(&bytes).0,
        data: base64::engine::general_purpose::STANDARD.encode(bytes),
    })
}

/// The media type and the extension of bytes [`drawable`] let through.
fn kind(bytes: &[u8]) -> (&'static str, &'static str) {
    match bytes.starts_with(b"\x89PNG") {
        true => ("image/png", "png"),
        false => ("image/jpeg", "jpg"),
    }
}

/// The picture the window was given on the clipboard, held to the bounds of one read from a file.
fn decoded(data: &str) -> Result<Vec<u8>> {
    // Before it is decoded: four characters for three bytes, and the padding.
    if data.len() as u64 > MAX_BYTES / 3 * 4 + 4 {
        return Err(refused("The picture is larger than 20 MB."));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(refused)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(refused("The picture is larger than 20 MB."));
    }
    drawable(&bytes).map_err(|why| refused(format!("What was pasted {why}")))?;
    Ok(bytes)
}

/// Where the program in a pane runs, as far as Tervin saw.
#[derive(Debug, PartialEq)]
enum Place {
    Here,
    /// Something was run, or was running already, that may have gone to another machine.
    Unseen,
    Host(String),
}

/// The alias in the command that took a pane to a host.
///
/// Only a command Tervin can repeat: options that change where `ssh` goes or who it is there would
/// have to be repeated too, and one left out is a file on a machine nobody named.
fn alias_in(command: &str) -> Result<String> {
    let not_repeated = || {
        refused(format!(
            "This pane went to its host with `{command}`. Tervin copies a picture only where that is \
             `ssh` and a name from your ssh config, with no user and no other option, so nothing \
             was sent."
        ))
    };
    let words = shell_words::split(command).map_err(|_| not_repeated())?;
    let mut words = words.iter().map(String::as_str);
    if words.next().map(|program| program.rsplit('/').next()) != Some(Some("ssh")) {
        return Err(not_repeated());
    }
    while let Some(word) = words.next() {
        match word {
            // What Tervin's own ssh panes add, which decides nothing about the way there.
            "-o" if words.next().is_some_and(|o| o.starts_with("SendEnv=")) => {}
            "-t" | "-tt" | "-A" | "-a" | "-C" | "-q" | "-v" | "-X" | "-Y" | "-x" => {}
            _ if session_manager::tmux_control::host_argv(word, None, &[]).is_ok() => {
                return Ok(word.to_string())
            }
            _ => return Err(not_repeated()),
        }
    }
    Err(not_repeated())
}

fn place(state: &AppState, id: &PaneId) -> Result<Place> {
    use block_engine::NestedKind;
    if state.is_secure_input(id) {
        return Err(refused(
            "This pane is reading something it does not show, such as a password. Nothing was typed.",
        ));
    }
    if let Some(host) = state.tmux_cc.host_of(id.as_str()) {
        // What runs inside a session of this machine's own tmux is not seen from out here.
        return Ok(host.map_or(Place::Unseen, Place::Host));
    }
    let panes = state.panes.read();
    let pane = panes
        .get(id)
        .filter(|pane| !pane.exited && pane.supervisor_lost.is_none())
        .ok_or_else(|| refused("This pane has no program this window can reach."))?;
    let builder = &pane.builder;
    match builder.far_kind() {
        Some(NestedKind::Ssh | NestedKind::Mosh) => {
            alias_in(builder.far_command().unwrap_or_default()).map(Place::Host)
        }
        Some(NestedKind::Container | NestedKind::Cluster) => Err(refused(
            "This pane is inside a container, which cannot read a file on this Mac. Nothing was \
             typed.",
        )),
        // The one host a pane on this machine has a name for.
        Some(NestedKind::Subshell | NestedKind::Elevated) | None => Ok(match builder.host() {
            "local" => Place::Here,
            _ => Place::Unseen,
        }),
    }
}

/// What a picture pasted into a pane comes to.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Offer {
    /// It is a file on this machine now. `unseen` where the pane may be on another.
    Here { path: String, unseen: bool },
    /// Nothing was made anywhere: this is what a press would do.
    Host { sheet: picture::Sheet },
}

/// Blocking.
pub fn offer(state: &AppState, id: &PaneId, data: &str, ssh: &Ssh) -> Result<Offer> {
    let place = place(state, id)?;
    let bytes = decoded(data)?;
    let extension = kind(&bytes).1;
    if let Place::Host(alias) = place {
        let sheet = picture::sheet(&alias, extension, &bytes, ssh)?;
        return Ok(Offer::Host { sheet });
    }
    // The account's own temporary folder and not Tervin's: nothing there has a space in its path,
    // which an agent reads as text, and macOS empties it of what nobody opens for three days.
    let dir = std::env::temp_dir().join("tervin-pasted");
    let path = dir.join(format!("{}.{extension}", uuid::Uuid::new_v4().simple()));
    // It refuses a folder that is another account's, or a link to one.
    tervin_core::paths::create_socket_dir(&dir)
        .and_then(|()| tervin_core::paths::write_private_within(&dir, &path, &bytes))
        .map_err(|e| refused(format!("The picture could not be written: {e}")))?;
    Ok(Offer::Here {
        path: path.display().to_string(),
        unseen: place == Place::Unseen,
    })
}

/// Do what `shown` says, if the pane is still on that host. Whether it is still there once the
/// picture is, which can be two minutes later: the path means nothing anywhere else. Blocking.
pub fn copy(
    state: &AppState,
    id: &PaneId,
    shown: &picture::Sheet,
    data: &str,
    ssh: &Ssh,
) -> Result<bool> {
    let there = Place::Host(shown.alias.clone());
    if place(state, id)? != there {
        return Err(refused(format!(
            "This pane is no longer on {}, so nothing was sent.",
            shown.alias
        )));
    }
    picture::copy(shown, decoded(data)?, ssh)?;
    Ok(place(state, id).is_ok_and(|now| now == there))
}

/// The bytes of a PNG or JPEG the last drop on this window carried.
#[tauri::command]
pub async fn dropped_image(window: tauri::WebviewWindow, path: String) -> Result<Picture> {
    let label = window.label().to_string();
    blocking(move || read_dropped(&label, Path::new(&path))).await
}

/// Make a pasted picture a file the program in this pane can open, or say what a press would copy.
#[tauri::command]
pub async fn pane_image_offer(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    data: String,
) -> Result<Offer> {
    let state = Arc::clone(&state);
    blocking(move || {
        offer(
            &state,
            &PaneId::from_external(pane_id),
            &data,
            &shell::ssh(),
        )
    })
    .await
}

/// Copy the picture to the host as the person was shown. False where the pane has left it since.
#[tauri::command]
pub async fn pane_image_copy(
    state: State<'_, Arc<AppState>>,
    pane_id: String,
    sheet: picture::Sheet,
    data: String,
) -> Result<bool> {
    let state = Arc::clone(&state);
    let pane = PaneId::from_external(pane_id);
    blocking(move || copy(&state, &pane, &sheet, &data, &shell::ssh())).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_is_read_only_where_it_was_dropped_on_that_window() {
        let dir = tempfile::tempdir().unwrap();
        let [one, other, text] = ["one.png", "other.png", "a.txt"].map(|n| dir.path().join(n));
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
        png.extend([0, 0, 0, 1, 0, 0, 0, 1]);
        for path in [&one, &other] {
            std::fs::write(path, &png).unwrap();
        }
        std::fs::write(&text, "secret").unwrap();
        assert!(read_dropped("main", &one).is_err());

        dropped("main", &[one.clone(), text.clone()]);
        let read = read_dropped("main", &one).unwrap();
        assert_eq!(read.media_type, "image/png");
        assert_eq!(decoded(&read.data).unwrap(), png);
        assert!(read_dropped("main", &other).is_err());
        assert!(read_dropped("quick", &one).is_err());
        let why = read_dropped("main", &text).unwrap_err().message;
        assert!(why.contains("is not a PNG or JPEG"), "{why}");

        // Once for each drop, and only the file that was dropped.
        assert!(read_dropped("main", &one).is_err());
        dropped("main", std::slice::from_ref(&one));
        std::fs::rename(&other, &one).unwrap();
        let why = read_dropped("main", &one).unwrap_err().message;
        assert!(why.contains("changed after it was dropped"), "{why}");
    }

    #[test]
    fn only_an_ssh_to_a_plain_name_is_one_tervin_can_repeat() {
        for command in [
            "ssh prod",
            "/usr/bin/ssh -t prod",
            "ssh -t -o SendEnv=LC_TERVIN prod",
            "ssh -A prod zsh",
        ] {
            assert_eq!(alias_in(command).unwrap(), "prod", "{command}");
        }
        for command in [
            "ssh you@prod",
            "ssh -p 2222 prod",
            "ssh -l you prod",
            "ssh -F other prod",
            "ssh -J jump prod",
            "ssh -o HostName=elsewhere prod",
            "ssh -oHostName=elsewhere prod",
            "ssh ssh://prod:22",
            "ssh",
            "mosh prod",
            "sudo ssh prod",
            "HOME=/x ssh prod",
        ] {
            let why = alias_in(command).unwrap_err().message;
            assert!(why.contains(command), "{why}");
        }
    }
}
