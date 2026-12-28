//! The sound a macOS notice makes when the person chose one (#1011).
//!
//! macOS's own notification sound goes with the notification. Any other is played here: a
//! notification can carry a volume only as a critical alert, which needs an entitlement Apple
//! gives to few, and it finds a file only in the application or in `~/Library/Sounds`. What
//! that costs is said in Settings: a Focus silences the first and not the second.
//!
//! A file of the person's own is copied, for the reasons in `terminal_image.rs`: no path is
//! stored, and none crosses from the page.

use std::io::Read;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Manager;

use crate::commands::{blocking, CommandError, Result};
use crate::state::AppState;

/// Where the choice is kept.
pub const KEY: &str = "notifications.sound";

/// macOS's own notification sound, which the notification carries.
const DEFAULT: &str = "default";
/// The copy of the person's file.
const OWN: &str = "own";

/// Where macOS keeps the sounds System Settings offers.
const SYSTEM: &str = "/System/Library/Sounds";

/// Ten percent and not none, because `settings.toml` sets it too, and a file any program can write
/// must not silence an agent's request.
pub const QUIETEST: u8 = 10;

/// A notification's own sound may last this long on macOS; a longer one is a song.
const LONGEST_SECS: f64 = 30.0;

/// Half a minute of uncompressed CD stereo is 5.3 MB, and macOS reads it on the main thread.
const MAX_BYTES: u64 = 6 * 1024 * 1024;

/// Told to the window as a sentence for its notice rail.
const FALLBACK_EVENT: &str = "notice://sound-fallback";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Sound {
    /// [`DEFAULT`], [`OWN`], or the name of one of macOS's.
    pub name: String,
    /// Percent of the Mac's own volume.
    pub volume: u8,
}

impl Default for Sound {
    fn default() -> Self {
        Self {
            name: DEFAULT.into(),
            volume: 100,
        }
    }
}

impl Sound {
    /// Whether the notification carries it itself.
    pub fn is_macos_own(&self) -> bool {
        self.name == DEFAULT
    }
}

pub fn chosen(store: &block_engine::Store) -> Sound {
    let mut sound: Sound = store
        .kv_get(KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    sound.volume = sound.volume.clamp(QUIETEST, 100);
    sound
}

fn own_file() -> PathBuf {
    tervin_core::paths::data_dir().join("notice-sound")
}

/// The names of macOS's sounds, or none where there is no such folder.
fn system_sounds(folder: &Path) -> Vec<String> {
    let mut names: Vec<String> = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| Some(entry.path().file_stem()?.to_str()?.to_string()))
        .collect();
    names.sort();
    names
}

/// The sound's bytes. The error finishes a sentence that starts with its name.
fn bytes_of(name: &str, own: &Path) -> std::result::Result<Vec<u8>, String> {
    if name == OWN {
        let kind =
            std::fs::symlink_metadata(own).map_err(|_| "is not there any more".to_string())?;
        if !kind.is_file() {
            return Err("is no longer a file".into());
        }
        let file = tervin_core::paths::open_not_following(own)
            .map_err(|e| format!("cannot be read: {e}"))?;
        return read_bounded(file);
    }
    // Looked for among the names there are, so a name from `settings.toml` is never a path.
    let folder = Path::new(SYSTEM);
    let path = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .find(|path| path.file_stem().and_then(|s| s.to_str()) == Some(name))
        .ok_or("is not one of this Mac's sounds")?;
    read_bounded(crate::terminal_image::open(&path)?)
}

fn read_bounded(file: std::fs::File) -> std::result::Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    file.take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("cannot be read: {e}"))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err("is larger than 6 MB".into());
    }
    Ok(bytes)
}

#[cfg(target_os = "macos")]
mod player {
    use std::cell::RefCell;

    use objc2::rc::Retained;
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSBeep, NSSound};
    use objc2_foundation::NSData;

    thread_local! {
        /// The one being played: a sound that is let go stops. A new one ends it, so several
        /// notices at once are one sound and not a pile.
        static PLAYING: RefCell<Option<Retained<NSSound>>> = const { RefCell::new(None) };
    }

    /// Ready to play at `volume` percent.
    pub fn load(bytes: &[u8], volume: u8) -> Result<Retained<NSSound>, String> {
        let sound = NSSound::initWithData(NSSound::alloc(), &NSData::with_bytes(bytes))
            .ok_or("is not a sound macOS can play")?;
        if sound.duration() > super::LONGEST_SECS {
            return Err("is longer than 30 seconds".into());
        }
        sound.setVolume(f32::from(volume) / 100.0);
        Ok(sound)
    }

    /// On the main thread only, where [`PLAYING`] is.
    pub fn play(bytes: &[u8], volume: u8) -> Result<(), String> {
        let sound = load(bytes, volume)?;
        PLAYING.with(|playing| {
            if let Some(before) = playing.borrow_mut().take() {
                before.stop();
            }
            if !sound.play() {
                return Err("could not be played".into());
            }
            *playing.borrow_mut() = Some(sound);
            Ok(())
        })
    }

    pub fn alert() {
        NSBeep();
    }

    /// macOS shows no banner and plays no sound of the application in front.
    pub fn in_front() -> bool {
        MainThreadMarker::new().is_some_and(|mtm| NSApplication::sharedApplication(mtm).isActive())
    }
}

#[cfg(not(target_os = "macos"))]
mod player {
    const NOT_HERE: &str = "can only be played on macOS";

    pub fn load(_bytes: &[u8], _volume: u8) -> Result<(), String> {
        Err(NOT_HERE.into())
    }
    pub fn play(_bytes: &[u8], _volume: u8) -> Result<(), String> {
        Err(NOT_HERE.into())
    }
    pub fn alert() {}
    pub fn in_front() -> bool {
        true
    }
}

fn called(name: &str) -> String {
    if name == OWN {
        "Your notice sound".into()
    } else {
        format!("The notice sound {name}")
    }
}

/// Play the chosen sound for a notice macOS was just given, where macOS would play its own.
/// `still` is asked once macOS has answered, because quiet hours or a mute can begin meanwhile.
pub fn ring(
    app: &tauri::AppHandle,
    sound: Sound,
    still: impl Fn(&AppState) -> bool + Send + Sync + 'static,
) {
    let app = app.clone();
    crate::macos::notify::if_sound_allowed(move || {
        let read = bytes_of(&sound.name, &own_file());
        if !still(&app.state::<std::sync::Arc<AppState>>()) {
            return;
        }
        let (sound, told) = (sound.clone(), app.clone());
        let _ = app.run_on_main_thread(move || {
            if player::in_front() {
                return;
            }
            if let Err(why) = read.and_then(|bytes| player::play(&bytes, sound.volume)) {
                use tauri::Emitter;
                player::alert();
                let said = format!(
                    "{} {why}, so a notice came with this Mac's alert sound. Choose another in \
                     Settings, Notifications.",
                    called(&sound.name)
                );
                let _ = told.emit(FALLBACK_EVENT, said);
            }
        });
    });
}

/// The choice as Settings draws it.
#[derive(Debug, Clone, Serialize)]
pub struct SoundRow {
    #[serde(flatten)]
    sound: Sound,
    /// macOS's own, by name.
    system: Vec<String>,
    /// Whether there is a copy of the person's file.
    own: bool,
    /// Why the chosen one cannot be played, as a sentence.
    problem: Option<String>,
}

fn row(store: &block_engine::Store) -> SoundRow {
    let sound = chosen(store);
    let own = own_file();
    let problem = (!sound.is_macos_own())
        .then(|| bytes_of(&sound.name, &own).and_then(|b| player::load(&b, sound.volume).map(drop)))
        .and_then(std::result::Result::err)
        .map(|why| {
            format!(
                "{} {why}. Notices use this Mac's alert sound.",
                called(&sound.name)
            )
        });
    SoundRow {
        system: system_sounds(Path::new(SYSTEM)),
        own: own.is_file(),
        problem,
        sound,
    }
}

fn save(store: &block_engine::Store, sound: &Sound) -> Result<()> {
    crate::settings_file::set(store, KEY, &serde_json::to_string(sound)?)?;
    Ok(())
}

type App<'a> = tauri::State<'a, std::sync::Arc<AppState>>;

/// The sound chosen, and what else there is to choose.
#[tauri::command]
pub async fn notice_sound(state: App<'_>) -> Result<SoundRow> {
    let store = state.store.clone();
    blocking(move || Ok(row(&store))).await
}

/// Choose one of macOS's sounds or the person's own file, or how loud. Only what is named is
/// changed: another window can have chosen the other meanwhile.
#[tauri::command]
pub async fn notice_sound_save(
    state: App<'_>,
    name: Option<String>,
    volume: Option<u8>,
) -> Result<SoundRow> {
    let store = state.store.clone();
    blocking(move || {
        let now = chosen(&store);
        let sound = Sound {
            name: name.unwrap_or(now.name),
            volume: volume.unwrap_or(now.volume),
        };
        if !(QUIETEST..=100).contains(&sound.volume) {
            return Err(CommandError::new("notice_sound", "A volume is 10 to 100."));
        }
        if ![DEFAULT, OWN].contains(&sound.name.as_str())
            && !system_sounds(Path::new(SYSTEM)).contains(&sound.name)
        {
            return Err(CommandError::new(
                "notice_sound",
                "That is not one of this Mac's sounds.",
            ));
        }
        save(&store, &sound)?;
        Ok(row(&store))
    })
    .await
}

/// Ask the person for a sound file and copy it. The one in use stays where the new one cannot
/// be played, and where nothing was picked.
#[tauri::command]
pub async fn notice_sound_choose(state: App<'_>, window: tauri::WebviewWindow) -> Result<SoundRow> {
    use tauri_plugin_dialog::DialogExt;
    let store = state.store.clone();
    blocking(move || {
        let picked = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("Choose a sound of at most 30 seconds")
            .blocking_pick_file();
        if let Some(picked) = picked {
            keep(&picked.into_path()?, &own_file())
                .map_err(|why| CommandError::new("notice_sound", why))?;
            save(
                &store,
                &Sound {
                    name: OWN.into(),
                    ..chosen(&store)
                },
            )?;
        }
        Ok(row(&store))
    })
    .await
}

/// Copy the file somebody picked, if macOS can play it.
fn keep(from: &Path, dest: &Path) -> std::result::Result<(), String> {
    let bytes = crate::terminal_image::open(from)
        .and_then(read_bounded)
        .and_then(|bytes| player::load(&bytes, 100).map(|_| bytes))
        .map_err(|why| {
            // Without its path, which is not the page's to know.
            format!("That file {}.", why.trim_end_matches('.'))
        })?;
    tervin_core::paths::write_private_within(dest.parent().unwrap_or(dest), dest, bytes)
        .map_err(|e| format!("The sound could not be copied: {e}"))
}

/// Play the chosen sound once, so that a person can hear how loud it is.
#[tauri::command]
pub async fn notice_sound_play(state: App<'_>, app: tauri::AppHandle) -> Result<()> {
    let store = state.store.clone();
    blocking(move || {
        let sound = chosen(&store);
        let fail = |why: String| {
            CommandError::new("notice_sound", format!("{} {why}.", called(&sound.name)))
        };
        let bytes = bytes_of(&sound.name, &own_file()).map_err(fail)?;
        let (tell, told) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let _ = tell.send(player::play(&bytes, sound.volume));
        })?;
        told.recv()?.map_err(fail)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A silent WAV: eight bits, one channel, a thousand samples a second.
    fn wav(seconds: u32) -> Vec<u8> {
        let samples = seconds * 1000;
        let mut out = b"RIFF".to_vec();
        out.extend((36 + samples).to_le_bytes());
        out.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
        out.extend(1000u32.to_le_bytes());
        out.extend(1000u32.to_le_bytes());
        out.extend(b"\x01\0\x08\0data");
        out.extend(samples.to_le_bytes());
        out.resize(out.len() + samples as usize, 0x80);
        out
    }

    #[test]
    fn a_name_from_a_file_is_never_a_path_and_a_missing_sound_says_so() {
        let dir = tempfile::tempdir().unwrap();
        let own = dir.path().join("notice-sound");
        for name in ["../../../etc/passwd", "/etc/passwd", "", "Nope"] {
            let why = bytes_of(name, &own).unwrap_err();
            assert!(
                why.contains("not one of this Mac's sounds"),
                "{name}: {why}"
            );
        }
        assert!(bytes_of(OWN, &own).unwrap_err().contains("not there"));
        std::fs::create_dir(&own).unwrap();
        assert!(bytes_of(OWN, &own)
            .unwrap_err()
            .contains("no longer a file"));
    }

    #[test]
    fn a_volume_that_would_silence_is_raised() {
        let store = block_engine::Store::open_in_memory().unwrap();
        assert!(chosen(&store).is_macos_own());
        store.kv_set(KEY, r#"{"name":"Ping","volume":0}"#).unwrap();
        assert_eq!(
            chosen(&store),
            Sound {
                name: "Ping".into(),
                volume: QUIETEST
            }
        );
    }

    /// Up to the call that would be heard, and not past it.
    #[cfg(target_os = "macos")]
    #[test]
    fn macos_reads_each_of_its_sounds_and_takes_the_volume_given() {
        let names = system_sounds(Path::new(SYSTEM));
        assert!(names.contains(&"Ping".to_string()), "{names:?}");
        for name in &names {
            let sound = player::load(&bytes_of(name, Path::new("/none")).unwrap(), 30).unwrap();
            assert!((sound.volume() - 0.3).abs() < 0.001, "{name}");
            assert!(sound.duration() > 0.0, "{name}");
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_file_of_your_own_is_copied_only_when_it_can_be_played() {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("kept").join("notice-sound");
        let from = dir.path().join("mine");
        std::fs::write(&from, wav(1)).unwrap();
        keep(&from, &dest).unwrap();
        for (bytes, why) in [
            (b"AWS_SECRET=1".to_vec(), "not a sound"),
            (wav(31), "longer than 30 seconds"),
            (vec![0; MAX_BYTES as usize + 1], "larger than 6 MB"),
        ] {
            std::fs::write(&from, bytes).unwrap();
            let said = keep(&from, &dest).unwrap_err();
            assert!(said.contains(why) && !said.contains("SECRET"), "{said}");
            // Nor where it is, which the page is never told.
            assert!(!said.contains('/'), "{said}");
        }
        assert!(keep(dir.path(), &dest).unwrap_err().contains("not a file"));
        // The original may change or go: what is read is the copy.
        assert_eq!(bytes_of(OWN, &dest).unwrap(), wav(1));
    }
}
