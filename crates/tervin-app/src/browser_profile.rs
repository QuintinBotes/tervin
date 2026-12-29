//! The profile an internet window may keep sign-ins in (#1038, spec 059), as Tervin's own process
//! has it: whether there is one, opening its window, and forgetting it.
//!
//! What is in the profile is never read here. The window's own process holds the key and the seal
//! (`profile_seal.rs`); this one knows that a file and a Keychain item are there, when the file was
//! last written, and the sites' names while the window is open, in memory alone. Nothing here
//! logs, and no audit row says a site.

use std::ffi::OsStr;
use std::fs::File;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use serde::Serialize;
use tauri::{Emitter, State};
use tervin_core::paths::CheckedDir;

use crate::commands::{blocking, CommandError, Result};
use crate::drive::ProfileSaid;
use crate::state::AppState;
use crate::variable_sets::{Login, Secrets};

/// The owner's answer to the spec's Q5: long enough for a holiday, and short enough that a
/// sign-in nobody uses is not kept for good.
const UNUSED: Duration = Duration::from_secs(30 * 24 * 60 * 60);

/// How often an unused profile is looked for: thirty days are not measured in minutes.
const LOOK_EVERY: Duration = Duration::from_secs(60 * 60);

/// The first macOS whose WebKit hands out what a page stored.
const KEPT_FROM: u32 = 26;

const FOLDER: &str = "browser-profile";
const FILE: &str = "profile.sealed";
const LOCK: &str = "lock";

/// The window of the one profile is open in some Tervin.
pub(crate) const IN_USE: &str = "The window that keeps sign-ins is open already. One window at a \
     time holds what is kept.";

/// The key's item, by what Keychain Access shows it as.
pub(crate) const KEYCHAIN: Login = Login("Tervin browser profile");

/// Where the profile is: a folder of its own in Tervin's data folder, and a Keychain account.
pub(crate) struct Place {
    data: PathBuf,
    pub(crate) account: String,
}

/// Held for as long as this is: the one window that has the profile, or the one forgetting it.
/// The system lets it go when the process ends, however it ends.
pub(crate) struct Lock(#[allow(dead_code, reason = "held, not read")] File);

impl Place {
    /// The person's own. A debug build's tests name another, whose key is an item of its own.
    pub(crate) fn mine() -> Self {
        #[cfg(debug_assertions)]
        if let Some(dir) = std::env::var_os("TERVIN_PREVIEW_PROFILE") {
            return Self::at(PathBuf::from(dir));
        }
        Self {
            data: tervin_core::paths::data_dir(),
            account: "key".into(),
        }
    }

    #[cfg(any(debug_assertions, test))]
    pub(crate) fn at(data: PathBuf) -> Self {
        let account = format!("test {}", data.display());
        Self { data, account }
    }

    fn folder(&self) -> PathBuf {
        self.data.join(FOLDER)
    }

    pub(crate) fn lock(&self) -> std::result::Result<Lock, String> {
        let no = |e: std::io::Error| format!("What is kept could not be locked: {e}");
        std::fs::create_dir_all(&self.data).map_err(no)?;
        let folder = self.folder();
        match std::fs::DirBuilder::new().create(&folder) {
            Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => return Err(no(e)),
            _ => {}
        }
        // First, so a link there is an error and nothing is made in what it names.
        CheckedDir::open(&self.data, &folder).map_err(no)?;
        std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o700)).map_err(no)?;
        let file = std::fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .mode(0o600)
            // A pipe put at this name must not hold the window up.
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
            .open(folder.join(LOCK))
            .map_err(no)?;
        // A program this process starts holds what it has open for the instant before it runs, so
        // one let go just now can still look held.
        let end = Instant::now() + Duration::from_millis(500);
        loop {
            match file.try_lock() {
                Ok(()) => return Ok(Lock(file)),
                Err(std::fs::TryLockError::Error(e)) => return Err(no(e)),
                Err(std::fs::TryLockError::WouldBlock) if Instant::now() >= end => {
                    return Err(IN_USE.into())
                }
                Err(std::fs::TryLockError::WouldBlock) => {
                    std::thread::sleep(Duration::from_millis(20));
                }
            }
        }
    }

    /// The sealed bytes, or `None` where there is no file. At most `most`.
    pub(crate) fn read(&self, most: u64) -> std::io::Result<Option<Vec<u8>>> {
        use std::io::Read;
        let folder = match CheckedDir::open(&self.data, &self.folder()) {
            Ok(folder) => folder,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        let file = match folder.open_file(OsStr::new(FILE)) {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        let mut bytes = Vec::new();
        file.take(most + 1).read_to_end(&mut bytes)?;
        if bytes.len() as u64 > most {
            return Err(std::io::Error::other(
                "it is too large to be one of Tervin's",
            ));
        }
        Ok(Some(bytes))
    }

    /// The old file or the new one is there at every moment, and only its owner reads it.
    pub(crate) fn write(&self, sealed: &[u8]) -> std::io::Result<()> {
        tervin_core::paths::write_private_within(&self.data, &self.folder().join(FILE), sealed)
    }

    fn written(&self) -> Option<SystemTime> {
        std::fs::symlink_metadata(self.folder().join(FILE))
            .and_then(|m| m.modified())
            .ok()
    }

    /// A file or a key: either alone is something to forget.
    fn there(&self) -> std::result::Result<bool, String> {
        Ok(self.written().is_some() || KEYCHAIN.has(&self.account)?)
    }

    /// The file, and any a write was cut off in, which `write_private_within` names. The answer
    /// is each that is still there, and why.
    fn delete_files(&self) -> Vec<String> {
        let at = |name: &str, why: std::io::Error| {
            format!(
                "the sealed file, {}: {why}",
                self.folder().join(name).display()
            )
        };
        let named = CheckedDir::open(&self.data, &self.folder())
            .and_then(|folder| folder.names().map(|names| (folder, names)));
        let (folder, names) = match named {
            Ok(both) => both,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Vec::new(),
            Err(e) => return vec![at(FILE, e)],
        };
        let cut_off = format!("{FILE}.tmp-");
        let ours = |name: &str| name == FILE || name.starts_with(&cut_off);
        names
            .iter()
            .filter(|name| ours(&name.to_string_lossy()))
            .filter_map(|name| {
                let gone = folder.remove(name);
                gone.err().map(|why| at(&name.to_string_lossy(), why))
            })
            .collect()
    }
}

/// Delete the key and then the file, with the lock held. Without its key the file is noise, so
/// the key goes first; a key that will not go does not save the file. The answer names what is
/// left, where something is.
fn delete(place: &Place, keychain: &dyn Secrets, _held: &Lock) -> std::result::Result<(), String> {
    let mut left = Vec::new();
    if let Err(why) = keychain.forget(&place.account) {
        left.push(format!(
            "the key, in your Keychain as “{}”: {why}",
            KEYCHAIN.0
        ));
    }
    left.extend(place.delete_files());
    if left.is_empty() {
        return Ok(());
    }
    Err(format!(
        "Not everything was deleted. Still there: {}.",
        left.join("; ")
    ))
}

/// What Settings and the palette draw.
#[derive(Debug, Default, Serialize)]
pub struct ProfileStatus {
    /// Why this Mac cannot keep sign-ins, or `None` where it can.
    unavailable: Option<String>,
    /// Something is kept, whether or not it can be opened.
    there: bool,
    /// In milliseconds since 1970: when the file was last written.
    last_used_ms: Option<u64>,
    open: bool,
    /// Only while the window is open, and `None` until it has said: the list is inside the
    /// sealed file.
    sites: Option<Vec<String>>,
}

fn unavailable(macos: Option<u32>) -> Option<String> {
    let has = match macos {
        Some(major) if major >= KEPT_FROM => return None,
        Some(major) => format!("this Mac has {major}"),
        None => "this is not macOS, or it would not say".into(),
    };
    Some(format!(
        "Keeping sign-ins needs macOS {KEPT_FROM} or later, whose WebKit hands Tervin what a \
         site stored; {has}."
    ))
}

fn macos() -> Option<u32> {
    #[cfg(target_os = "macos")]
    return crate::preview_window::macos_major();
    #[cfg(not(target_os = "macos"))]
    None
}

/// One audit row: what was done and by whom, and never where a page was.
fn audit(state: &AppState, actor: &str, action: &str, detail: Option<&str>) {
    let kept = state.store.append_audit(
        None,
        actor,
        action,
        "decided",
        Some("done"),
        Some("tervin"),
        None,
        None,
        detail,
    );
    if let Err(e) = kept {
        // What the person did stands, and they are told it went unrecorded (#587).
        say(
            state,
            format!("Tervin could not write “{action}” to its audit log: {e}"),
        );
    }
}

/// End the window, then delete the key and the file. Said by the person, in Settings, in the
/// sheet, or in the window's own bar.
pub(crate) fn forget(state: &AppState) -> std::result::Result<(), String> {
    let place = Place::mine();
    state.previews.end_profile()?;
    let held = place.lock()?;
    let gone = delete(&place, &KEYCHAIN, &held);
    audit(
        state,
        "user",
        "browser profile deleted",
        gone.as_ref()
            .err()
            .map(|_| "not all of it could be deleted"),
    );
    gone
}

/// Whether a file last written at `written` has gone unused for thirty days.
fn unused(written: Option<SystemTime>, now: SystemTime) -> bool {
    written
        .and_then(|at| now.duration_since(at).ok())
        .is_some_and(|age| age > UNUSED)
}

/// Said in every window now, and by one that opens later.
fn say(state: &AppState, why: String) {
    if let Some(app) = crate::work::ORBIT_APP.get() {
        let _ = app.emit("browser-profile://said", &why);
    }
    state.notice(why);
}

/// Delete what has gone unused for thirty days. `None` where there was nothing to.
fn expire(place: &Place, keychain: &dyn Secrets) -> Option<std::result::Result<(), String>> {
    if !unused(place.written(), SystemTime::now()) {
        return None;
    }
    // Held by a window that is open, which is in use whatever the date says.
    let held = place.lock().ok()?;
    // Again under the lock: a window that has closed since wrote it last.
    if !unused(place.written(), SystemTime::now()) {
        return None;
    }
    Some(delete(place, keychain, &held))
}

/// [`expire`], with its audit row. Before a window opens too, so that none opens what is due.
fn empty_unused(state: &AppState) {
    let Some(gone) = expire(&Place::mine(), &KEYCHAIN) else {
        return;
    };
    audit(
        state,
        "tervin",
        "browser profile emptied",
        Some(match gone {
            Ok(()) => "not used for 30 days",
            Err(_) => "not used for 30 days; not all of it could be deleted",
        }),
    );
    if let Err(left) = gone {
        say(state, left);
    }
}

/// [`empty_unused`], now and then. Called on the app's timer.
pub fn sweep(state: &AppState) {
    static LOOKED: parking_lot::Mutex<Option<Instant>> = parking_lot::Mutex::new(None);
    {
        let mut looked = LOOKED.lock();
        if looked.is_some_and(|at| at.elapsed() < LOOK_EVERY) {
            return;
        }
        *looked = Some(Instant::now());
    }
    empty_unused(state);
}

fn from_a_workspace(window: &tauri::Window) -> Result<()> {
    if crate::window::is_workspace(window.label()) {
        return Ok(());
    }
    Err(CommandError::new(
        "not_a_workspace_window",
        "What is kept of internet pages is the business of a Tervin workspace window alone.",
    ))
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("browser_profile", why)
}

#[tauri::command]
pub async fn browser_profile_status(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
) -> Result<ProfileStatus> {
    from_a_workspace(&window)?;
    let state = Arc::clone(&state);
    blocking(move || {
        let place = Place::mine();
        let sites = state.previews.profile_sites();
        Ok(ProfileStatus {
            unavailable: unavailable(macos()),
            there: place.there().map_err(refused)?,
            last_used_ms: place
                .written()
                .and_then(|at| at.duration_since(SystemTime::UNIX_EPOCH).ok())
                .and_then(|since| u64::try_from(since.as_millis()).ok()),
            open: sites.is_some(),
            sites: sites.flatten(),
        })
    })
    .await
}

/// The person opens the window that keeps sign-ins. `make` is their Make the profile, and is
/// refused where something is kept already. Answers once the window is up, which waits for Touch
/// ID and perhaps the Keychain, or with why it is not.
#[tauri::command]
pub async fn browser_profile_open(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
    address: String,
    make: bool,
) -> Result<()> {
    from_a_workspace(&window)?;
    let state = Arc::clone(&state);
    blocking(move || {
        if let Some(why) = unavailable(macos()) {
            return Err(refused(why));
        }
        let asked = Arc::downgrade(&state);
        let heard = move |said| {
            let Some(state) = asked.upgrade() else { return };
            match said {
                ProfileSaid::ForgetAll => {
                    if let Err(left) = forget(&state) {
                        say(&state, left);
                    }
                }
                ProfileSaid::NotKept(why) => say(
                    &state,
                    format!(
                        "The window that keeps sign-ins closed, and what was new in it is not \
                         kept: {why}."
                    ),
                ),
            }
        };
        empty_unused(&state);
        state
            .previews
            .open_profile(&address, make, Arc::new(heard))
            .map_err(refused)?;
        audit(&state, "user", "browser profile opened", None);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn browser_profile_forget(
    window: tauri::Window,
    state: State<'_, Arc<AppState>>,
) -> Result<()> {
    from_a_workspace(&window)?;
    let state = Arc::clone(&state);
    blocking(move || forget(&state).map_err(refused)).await
}

/// For `tests/preview_profile.rs`, which has no `AppState`: what [`forget`] does after the window
/// has ended, and whether anything is there.
#[cfg(debug_assertions)]
#[doc(hidden)]
pub mod rehearsal {
    use super::*;

    /// Nobody is there to be asked in a test: macOS refuses where it would have put up a question.
    pub fn quiet() {
        #[cfg(target_os = "macos")]
        {
            #[link(name = "Security", kind = "framework")]
            extern "C" {
                fn SecKeychainSetUserInteractionAllowed(allowed: u8) -> i32;
            }
            // SAFETY: takes a flag, and changes only this process.
            unsafe { SecKeychainSetUserInteractionAllowed(0) };
        }
    }

    pub fn forget_at(data: &Path) -> std::result::Result<(), String> {
        quiet();
        let place = Place::at(data.to_path_buf());
        let held = place.lock()?;
        delete(&place, &KEYCHAIN, &held)
    }

    pub fn there(data: &Path) -> bool {
        Place::at(data.to_path_buf()).there().unwrap_or(true)
    }

    pub fn file(data: &Path) -> PathBuf {
        data.join(FOLDER).join(FILE)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    /// A Keychain that writes down what it was asked, and what was on disk at that moment.
    struct Watched<'a> {
        place: &'a Place,
        refuses: bool,
        file_was_there: RefCell<Option<bool>>,
    }

    impl Secrets for Watched<'_> {
        fn put(&self, _: &str, _: &str) -> std::result::Result<(), String> {
            unreachable!("forgetting keeps nothing")
        }
        fn get(&self, _: &str) -> std::result::Result<Option<String>, String> {
            unreachable!("forgetting reads no key")
        }
        fn forget(&self, account: &str) -> std::result::Result<(), String> {
            assert_eq!(account, self.place.account);
            *self.file_was_there.borrow_mut() = Some(self.place.written().is_some());
            match self.refuses {
                true => Err("The Keychain is locked.".into()),
                false => Ok(()),
            }
        }
    }

    #[test]
    fn forgetting_deletes_the_key_and_the_file_and_names_what_is_left() {
        let dir = tempfile::tempdir().unwrap();
        let place = Place::at(dir.path().join("data"));
        let held = place.lock().unwrap();
        let leftover = place.folder().join(format!("{FILE}.tmp-1-cut-off"));
        let watched = |refuses| Watched {
            place: &place,
            refuses,
            file_was_there: RefCell::new(None),
        };

        place.write(b"sealed").unwrap();
        std::fs::write(&leftover, b"half").unwrap();
        let another = place.folder().join(format!("{FILE}.notes"));
        std::fs::write(&another, b"the person's").unwrap();
        let keychain = watched(false);
        assert_eq!(delete(&place, &keychain, &held), Ok(()));
        // The key went first, while the file was still there.
        assert_eq!(*keychain.file_was_there.borrow(), Some(true));
        assert!(place.written().is_none() && !leftover.exists());
        assert!(another.exists());

        // A key that will not go is named, and the file goes all the same.
        place.write(b"sealed").unwrap();
        let left = delete(&place, &watched(true), &held).unwrap_err();
        assert!(
            left.contains("the key") && left.contains("locked"),
            "{left}"
        );
        assert!(!left.contains("the sealed file"), "{left}");
        assert!(place.written().is_none());

        // And one that will not go: a folder at its name, which no unlink removes. It alone is
        // named, and the file goes all the same.
        place.write(b"sealed").unwrap();
        std::fs::create_dir(&leftover).unwrap();
        let left = delete(&place, &watched(false), &held).unwrap_err();
        assert!(
            left.contains("the sealed file") && left.contains("cut-off"),
            "{left}"
        );
        assert!(!left.contains(&format!("{FILE}:")), "{left}");
        assert!(place.written().is_none());
        assert!(!left.contains("the key"), "{left}");
    }

    #[test]
    fn one_at_a_time_holds_what_is_kept() {
        let dir = tempfile::tempdir().unwrap();
        let place = Place::at(dir.path().to_path_buf());
        let held = place.lock().unwrap();
        assert_eq!(place.lock().err().as_deref(), Some(IN_USE));
        drop(held);
        assert!(place.lock().is_ok());
    }

    #[test]
    fn a_link_at_the_folder_or_the_file_is_not_followed() {
        let dir = tempfile::tempdir().unwrap();
        let other = dir.path().join("other");
        std::fs::create_dir(&other).unwrap();
        std::fs::write(other.join(FILE), b"somebody's").unwrap();
        let place = Place::at(dir.path().join("data"));
        std::fs::create_dir(&place.data).unwrap();
        std::os::unix::fs::symlink(&other, place.folder()).unwrap();
        assert!(place.lock().is_err());
        assert!(place.read(100).is_err());
        assert!(place.write(b"sealed").is_err());
        assert_eq!(place.delete_files().len(), 1);

        std::fs::remove_file(place.folder()).unwrap();
        let _held = place.lock().unwrap();
        std::os::unix::fs::symlink(other.join(FILE), place.folder().join(FILE)).unwrap();
        assert!(place.read(100).is_err());
        assert!(place.write(b"sealed").is_err());
        // Forgetting takes the link and not what it names.
        assert_eq!(place.delete_files(), Vec::<String>::new());
        assert_eq!(std::fs::read(other.join(FILE)).unwrap(), b"somebody's");
    }

    #[test]
    fn thirty_days_without_use_is_unused_and_a_day_is_not() {
        let now = SystemTime::now();
        let day = Duration::from_secs(24 * 60 * 60);
        assert!(unused(Some(now - 31 * day), now));
        assert!(!unused(Some(now - 29 * day), now));
        // No file, and one dated in the future.
        assert!(!unused(None, now));
        assert!(!unused(Some(now + day), now));

        let dir = tempfile::tempdir().unwrap();
        let place = Place::at(dir.path().to_path_buf());
        let keychain = Watched {
            place: &place,
            refuses: false,
            file_was_there: RefCell::new(None),
        };
        place.write(b"sealed").unwrap();
        assert_eq!(expire(&place, &keychain), None);
        let file = std::fs::File::open(place.folder().join(FILE)).unwrap();
        file.set_modified(now - 31 * day).unwrap();
        // In a window that is open it is in use.
        let held = place.lock().unwrap();
        assert_eq!(expire(&place, &keychain), None);
        assert!(place.written().is_some());
        drop(held);
        assert_eq!(expire(&place, &keychain), Some(Ok(())));
        assert!(place.written().is_none() && keychain.file_was_there.borrow().is_some());
    }

    #[test]
    fn below_macos_26_it_is_not_offered_and_says_why() {
        assert_eq!(unavailable(Some(26)), None);
        assert_eq!(unavailable(Some(27)), None);
        let why = unavailable(Some(15)).unwrap();
        assert!(why.contains("macOS 26") && why.contains("15"), "{why}");
        assert!(unavailable(None).is_some());
    }
}
