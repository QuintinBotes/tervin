//! Named sets of variables for a terminal tab (#984).
//!
//! The person's own, in a file beside `terminals.toml`, and never a project's. The file holds the
//! plain variables and the *names* of the secrets. A secret's value goes into the login Keychain
//! when it is typed and is read in one place, [`environment`], for a pane being started.
//!
//! The value is in no answer, error, log line or audit row: [`Typed`], which carries it in, cannot
//! be printed or serialised, and the window is told names. What it does reach is every program in
//! that tab, and through `ps` any program of the same person's. `SECURITY.md` says both.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};

use crate::commands::{blocking, CommandError, Result};

/// A read, a change and a write are one act: two windows may save at once.
static WRITING: Mutex<()> = Mutex::new(());

/// Longest a value may be. macOS gives a program one megabyte for all of its variables and
/// arguments together, and one of these should not be able to use it up.
const LONGEST_VALUE: usize = 32 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VariableSet {
    /// Made here and never used twice, so a new set cannot meet a deleted one's secrets. Empty
    /// from the window for a set that is new.
    pub id: String,
    pub name: String,
    /// Names only. Their values are in the Keychain.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub secrets: Vec<String>,
    // Last, because TOML writes a table after the plain keys.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub variables: BTreeMap<String, String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct File {
    #[serde(default, rename = "set")]
    sets: Vec<VariableSet>,
}

/// A secret as it was typed. No `Debug`, `Display`, `Clone` or `Serialize`, so it cannot be printed
/// or sent back by accident. It is ordinary memory and is not scrubbed.
#[derive(Deserialize)]
#[serde(transparent)]
pub struct Typed(String);

/// Where secrets are kept. The tests keep theirs in memory and never reach the person's Keychain.
pub trait Secrets {
    fn put(&self, account: &str, value: &str) -> std::result::Result<(), String>;
    fn get(&self, account: &str) -> std::result::Result<Option<String>, String>;
    /// Not an error where there is none.
    fn forget(&self, account: &str) -> std::result::Result<(), String>;
}

fn path() -> PathBuf {
    tervin_core::paths::config_dir().join("variables.toml")
}

fn account(set: &str, name: &str) -> String {
    format!("{set}/{name}")
}

fn refused(why: impl std::fmt::Display) -> CommandError {
    CommandError::new("variable_sets", why)
}

/// A file that cannot be read is an error and never an empty list, which a save would then write
/// over a hand edit.
fn read(path: &Path) -> Result<File> {
    match std::fs::read_to_string(path) {
        // The parser quotes the line it stopped at, and a value may be on it.
        Ok(text) => toml::from_str(&text).map_err(|e: toml::de::Error| {
            let at = e.span().map_or(0, |s| s.start.min(text.len()));
            let line = text.as_bytes()[..at]
                .iter()
                .filter(|b| **b == b'\n')
                .count()
                + 1;
            refused(format!(
                "{} could not be parsed, at line {line}.",
                path.display()
            ))
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(File::default()),
        Err(e) => Err(refused(format!(
            "{} could not be read: {e}",
            path.display()
        ))),
    }
}

fn write(path: &Path, file: &File) -> Result<()> {
    let text = toml::to_string_pretty(file).map_err(refused)?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(refused)?;
    }
    let header = "# Sets of variables you open a tab with. `secrets` holds names only: their values\n\
                  # are in your login Keychain. Everything under `variables` is in this file as it\n\
                  # is, so a password does not belong there.\n\n";
    tervin_core::paths::write_private(path, format!("{header}{text}")).map_err(refused)
}

/// Why `set` cannot be used, about names and never about a value.
fn problem(set: &VariableSet) -> Option<String> {
    let name = set.name.trim();
    if name.is_empty() || name.chars().count() > 200 || !block_engine::extension::plain(name) {
        return Some("A set needs a name of one line, at most 200 characters.".into());
    }
    let mut seen = Vec::new();
    for name in set.variables.keys().chain(&set.secrets) {
        let mut letters = name.chars();
        let fits = letters
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && letters.all(|c| c.is_ascii_alphanumeric() || c == '_');
        if !fits {
            return Some(format!(
                "{name:?} cannot be a variable's name: letters, digits and _, not starting with a \
                 digit."
            ));
        }
        // How a pane finds this Tervin, which a set may not point at another.
        if name.starts_with("TERVIN_") {
            return Some(format!("{name} is one Tervin sets itself."));
        }
        if seen.contains(&name) {
            return Some(format!("{name} is in the set twice."));
        }
        seen.push(name);
    }
    set.variables
        .iter()
        .find(|(_, v)| v.contains('\0') || v.len() > LONGEST_VALUE)
        .map(|(name, _)| format!("The value of {name} is too long, or has a NUL in it."))
}

/// Keep `set`, and the secrets typed for it. One it already holds and that was not typed again
/// stays as it is.
fn save(
    path: &Path,
    keychain: &dyn Secrets,
    mut set: VariableSet,
    typed: &BTreeMap<String, Typed>,
) -> Result<()> {
    let _writing = WRITING.lock();
    set.name = set.name.trim().to_string();
    if let Some(why) = problem(&set) {
        return Err(refused(why));
    }
    let mut file = read(path)?;
    let at = file.sets.iter().position(|s| s.id == set.id);
    if set.id.is_empty() {
        set.id = format!("vs_{}", uuid::Uuid::new_v4().simple());
    } else if at.is_none() {
        return Err(refused(
            "That set is not there any more, so nothing was saved.",
        ));
    }
    if file
        .sets
        .iter()
        .any(|s| s.name == set.name && s.id != set.id)
    {
        return Err(refused(format!(
            "There is a set called “{}” already.",
            set.name
        )));
    }
    let held = at.map_or(Vec::new(), |at| file.sets[at].secrets.clone());
    for name in &set.secrets {
        match typed.get(name) {
            Some(Typed(v)) if v.is_empty() || v.contains('\0') || v.len() > LONGEST_VALUE => {
                return Err(refused(format!(
                    "What was typed for {name} is empty, too long, or has a NUL in it."
                )))
            }
            None if !held.contains(name) => return Err(refused(format!("{name} needs a value."))),
            _ => {}
        }
    }

    // Values first, so the file never names a secret that was not kept. What was put for a name
    // that is new goes again if a later step fails.
    let mut put: Vec<&String> = Vec::new();
    let undo = |put: &[&String]| {
        for name in put.iter().filter(|name| !held.contains(name)) {
            let _ = keychain.forget(&account(&set.id, name));
        }
    };
    for name in &set.secrets {
        let Some(Typed(value)) = typed.get(name) else {
            continue;
        };
        if let Err(why) = keychain.put(&account(&set.id, name), value) {
            undo(&put);
            return Err(refused(format!("{name} was not kept. {why}")));
        }
        put.push(name);
    }
    for name in held.iter().filter(|name| !set.secrets.contains(name)) {
        if let Err(why) = keychain.forget(&account(&set.id, name)) {
            undo(&put);
            return Err(refused(format!("{name} is still in your Keychain. {why}")));
        }
    }
    match at {
        Some(at) => file.sets[at] = set.clone(),
        None => file.sets.push(set.clone()),
    }
    write(path, &file).inspect_err(|_| undo(&put))
}

/// Delete a set, its secrets first: one that would not go keeps the set, which still names it.
fn delete(path: &Path, keychain: &dyn Secrets, id: &str) -> Result<()> {
    let _writing = WRITING.lock();
    let mut file = read(path)?;
    for name in file
        .sets
        .iter()
        .filter(|s| s.id == id)
        .flat_map(|s| &s.secrets)
    {
        keychain
            .forget(&account(id, name))
            .map_err(|why| refused(format!("{name} is still in your Keychain. {why}")))?;
    }
    file.sets.retain(|s| s.id != id);
    write(path, &file)
}

/// What a pane opened with the set `id` is started with. All of it or a refusal: a tab that came
/// up without one of its variables would say nothing about it.
fn environment(path: &Path, keychain: &dyn Secrets, id: &str) -> Result<Vec<(String, String)>> {
    let file = read(path)?;
    let set = file.sets.iter().find(|s| s.id == id).ok_or_else(|| {
        refused(
            "The set of variables this tab was opened with is not there any more, so nothing was \
             started. Open a new tab.",
        )
    })?;
    if let Some(why) = problem(set) {
        return Err(refused(format!(
            "The set “{}” cannot be used. {why}",
            set.name
        )));
    }
    let mut env: Vec<_> = set.variables.clone().into_iter().collect();
    for name in &set.secrets {
        let value = keychain
            .get(&account(id, name))
            .and_then(|found| found.ok_or_else(|| "It is not in your Keychain.".to_string()))
            .map_err(|why| {
                refused(format!(
                    "Nothing was started, because {name} of the set “{}” could not be read. {why}",
                    set.name
                ))
            })?;
        env.push((name.clone(), value));
    }
    Ok(env)
}

/// [`environment`] from the person's own file and Keychain, for `pty_spawn`. macOS may ask the
/// person first, so not on a thread anything else waits for.
pub(crate) async fn for_a_pane(id: String) -> Result<Vec<(String, String)>> {
    blocking(move || environment(&path(), &Login, &id)).await
}

/// The sets by name, with the names of their secrets.
#[tauri::command]
pub async fn variable_sets() -> Result<Vec<VariableSet>> {
    blocking(|| read(&path()).map(|file| file.sets)).await
}

/// Save a set. `typed` holds the secrets typed now, and nothing gives one back.
#[tauri::command]
pub async fn variable_set_save(set: VariableSet, typed: BTreeMap<String, Typed>) -> Result<()> {
    blocking(move || save(&path(), &Login, set, &typed)).await
}

#[tauri::command]
pub async fn variable_set_delete(id: String) -> Result<()> {
    blocking(move || delete(&path(), &Login, &id)).await
}

/// The person's login Keychain. Each item is one macOS lets this program read without asking; a
/// build with another signature is another program to macOS, which then asks the person.
struct Login;

#[cfg(target_os = "macos")]
mod login {
    use objc2_core_foundation::{CFBoolean, CFData, CFDictionary, CFRetained, CFString, CFType};
    use objc2_security::{
        errSecItemNotFound, errSecSuccess, errSecUserCanceled, kSecAttrAccount, kSecAttrService,
        kSecClass, kSecClassGenericPassword, kSecReturnData, kSecValueData, SecItemAdd,
        SecItemCopyMatching, SecItemDelete, SecItemUpdate,
    };

    /// What Keychain Access shows an item as.
    const SERVICE: &str = "Tervin variable set";

    fn dictionary(pairs: &[(&CFString, &CFType)]) -> CFRetained<CFDictionary<CFString, CFType>> {
        let (keys, values): (Vec<_>, Vec<_>) = pairs.iter().copied().unzip();
        CFDictionary::from_slices(&keys, &values)
    }

    /// Call `act` with what names the item, and `more`.
    fn with<T>(
        account: &str,
        more: &[(&CFString, &CFType)],
        act: impl FnOnce(&CFDictionary) -> T,
    ) -> T {
        let (service, account) = (CFString::from_str(SERVICE), CFString::from_str(account));
        // SAFETY: constants of the Security framework, set before any code of ours runs.
        let mut pairs: Vec<(&CFString, &CFType)> = unsafe {
            vec![
                (kSecClass, kSecClassGenericPassword.as_ref()),
                (kSecAttrService, service.as_ref()),
                (kSecAttrAccount, account.as_ref()),
            ]
        };
        pairs.extend_from_slice(more);
        act(dictionary(&pairs).as_opaque())
    }

    fn said(status: i32) -> Result<(), String> {
        match status {
            s if s == errSecSuccess => Ok(()),
            s if s == errSecUserCanceled => Err("You answered no to macOS.".into()),
            s => Err(format!("The Keychain answered with error {s}.")),
        }
    }

    impl super::Secrets for super::Login {
        fn put(&self, account: &str, value: &str) -> Result<(), String> {
            let data = CFData::from_bytes(value.as_bytes());
            // SAFETY: a constant, as above.
            let value: (&CFString, &CFType) = (unsafe { kSecValueData }, data.as_ref());
            let change = dictionary(&[value]);
            // SAFETY: every key is a `kSec` constant with a value of the type it asks for.
            let changed = with(account, &[], |item| unsafe {
                SecItemUpdate(item, change.as_opaque())
            });
            if changed != errSecItemNotFound {
                return said(changed);
            }
            // SAFETY: as above, and a null result asks for no reference back.
            said(with(account, &[value], |item| unsafe {
                SecItemAdd(item, std::ptr::null_mut())
            }))
        }

        fn get(&self, account: &str) -> Result<Option<String>, String> {
            let yes = CFBoolean::new(true);
            // SAFETY: a constant, as above.
            let wanted: (&CFString, &CFType) = (unsafe { kSecReturnData }, yes.as_ref());
            let mut found: *const CFType = std::ptr::null();
            // SAFETY: as in `put`, and `found` is ours to write to.
            let status = with(account, &[wanted], |item| unsafe {
                SecItemCopyMatching(item, &mut found)
            });
            if status == errSecItemNotFound {
                return Ok(None);
            }
            said(status)?;
            let found = std::ptr::NonNull::new(found.cast_mut())
                .ok_or("The Keychain answered with nothing.")?;
            // SAFETY: a "Copy" function's result is owned by its caller.
            let found: CFRetained<CFType> = unsafe { CFRetained::from_raw(found) };
            let data = found
                .downcast::<CFData>()
                .map_err(|_| "The Keychain answered with something that is not a value.")?;
            String::from_utf8(data.to_vec())
                .map(Some)
                .map_err(|_| "The value there is not text.".into())
        }

        fn forget(&self, account: &str) -> Result<(), String> {
            // SAFETY: as in `put`.
            match with(account, &[], |item| unsafe { SecItemDelete(item) }) {
                s if s == errSecItemNotFound => Ok(()),
                s => said(s),
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
impl Secrets for Login {
    fn put(&self, _: &str, _: &str) -> std::result::Result<(), String> {
        Err("Secrets are kept in the macOS Keychain, and this is not macOS.".into())
    }
    fn get(&self, _: &str) -> std::result::Result<Option<String>, String> {
        Err("Secrets are kept in the macOS Keychain, and this is not macOS.".into())
    }
    fn forget(&self, _: &str) -> std::result::Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A Keychain in memory, which can be told to refuse a name.
    #[derive(Default)]
    struct Memory {
        items: Mutex<BTreeMap<String, String>>,
        refuses: Option<&'static str>,
    }

    impl Memory {
        fn check(&self, account: &str) -> std::result::Result<(), String> {
            match self.refuses {
                Some(name) if account.ends_with(name) => Err("No.".into()),
                _ => Ok(()),
            }
        }
    }

    impl Secrets for Memory {
        fn put(&self, account: &str, value: &str) -> std::result::Result<(), String> {
            self.check(account)?;
            self.items.lock().insert(account.into(), value.into());
            Ok(())
        }
        fn get(&self, account: &str) -> std::result::Result<Option<String>, String> {
            self.check(account)?;
            Ok(self.items.lock().get(account).cloned())
        }
        fn forget(&self, account: &str) -> std::result::Result<(), String> {
            self.check(account)?;
            self.items.lock().remove(account);
            Ok(())
        }
    }

    const VALUE: &str = "correct-horse-battery";

    fn set(id: &str, secrets: &[&str]) -> VariableSet {
        VariableSet {
            id: id.into(),
            name: "Staging".into(),
            secrets: secrets.iter().map(|s| s.to_string()).collect(),
            variables: BTreeMap::from([
                ("REGION".into(), "eu west".into()),
                ("EMPTY".into(), String::new()),
            ]),
        }
    }

    fn typed(pairs: &[(&str, &str)]) -> BTreeMap<String, Typed> {
        pairs
            .iter()
            .map(|(k, v)| (k.to_string(), Typed(v.to_string())))
            .collect()
    }

    #[test]
    fn a_secret_is_in_the_tab_and_in_no_file_or_answer() {
        let dir = tempfile::tempdir().unwrap();
        let (path, keychain) = (dir.path().join("variables.toml"), Memory::default());
        save(
            &path,
            &keychain,
            set("", &["TOKEN"]),
            &typed(&[("TOKEN", VALUE)]),
        )
        .unwrap();

        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("TOKEN") && !text.contains(VALUE), "{text}");
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        // What the window is told.
        let sets = read(&path).unwrap().sets;
        assert!(!serde_json::to_string(&sets).unwrap().contains(VALUE));

        let env = environment(&path, &keychain, &sets[0].id).unwrap();
        let out = std::process::Command::new("/bin/sh")
            .args([
                "-c",
                "printf '%s|%s|%s' \"$TOKEN\" \"$REGION\" \"${EMPTY-unset}\"",
            ])
            .envs(env)
            .output()
            .unwrap();
        assert_eq!(
            String::from_utf8_lossy(&out.stdout),
            format!("{VALUE}|eu west|")
        );
    }

    #[test]
    fn a_tab_whose_set_or_secret_is_gone_starts_nothing_and_says_which() {
        let dir = tempfile::tempdir().unwrap();
        let (path, keychain) = (dir.path().join("variables.toml"), Memory::default());
        save(
            &path,
            &keychain,
            set("", &["TOKEN"]),
            &typed(&[("TOKEN", VALUE)]),
        )
        .unwrap();
        let id = read(&path).unwrap().sets[0].id.clone();
        keychain.items.lock().clear();
        let why = environment(&path, &keychain, &id).unwrap_err().message;
        assert!(why.contains("TOKEN") && why.contains("Staging"), "{why}");
        delete(&path, &keychain, &id).unwrap();
        let why = environment(&path, &keychain, &id).unwrap_err().message;
        assert!(why.contains("nothing was started"), "{why}");
    }

    #[test]
    fn an_edit_keeps_a_secret_not_typed_again_and_forgets_one_taken_out() {
        let dir = tempfile::tempdir().unwrap();
        let (path, keychain) = (dir.path().join("variables.toml"), Memory::default());
        let both = typed(&[("A", "one"), ("B", "two")]);
        save(&path, &keychain, set("", &["A", "B"]), &both).unwrap();
        let id = read(&path).unwrap().sets[0].id.clone();
        save(&path, &keychain, set(&id, &["A"]), &typed(&[])).unwrap();
        let held: Vec<_> = keychain.items.lock().clone().into_iter().collect();
        assert_eq!(held, [(format!("{id}/A"), "one".to_string())]);
        // A name that is new has to come with its value.
        assert!(save(&path, &keychain, set(&id, &["A", "C"]), &typed(&[])).is_err());
        // One made after it is deleted starts with nothing of its.
        delete(&path, &keychain, &id).unwrap();
        assert!(keychain.items.lock().is_empty());
        save(&path, &keychain, set("", &["A"]), &both).unwrap();
        assert_ne!(read(&path).unwrap().sets[0].id, id);
    }

    #[test]
    fn a_keychain_that_refuses_leaves_the_file_and_nothing_half_kept() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("variables.toml");
        let keychain = Memory {
            refuses: Some("/B"),
            ..Memory::default()
        };
        let both = typed(&[("A", VALUE), ("B", VALUE)]);
        let why = save(&path, &keychain, set("", &["A", "B"]), &both)
            .unwrap_err()
            .message;
        assert!(why.contains('B') && !why.contains(VALUE), "{why}");
        assert!(keychain.items.lock().is_empty() && !path.exists());
    }

    #[test]
    fn a_file_that_does_not_parse_is_kept_and_its_line_is_not_quoted() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("variables.toml");
        let edit = format!("[[set]]\nid = \"{VALUE}\n");
        std::fs::write(&path, &edit).unwrap();
        let why = save(&path, &Memory::default(), set("", &[]), &typed(&[]))
            .unwrap_err()
            .message;
        assert!(why.contains("line 2") && !why.contains(VALUE), "{why}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), edit);
    }

    #[test]
    fn a_name_no_shell_could_use_or_that_is_tervins_own_is_refused() {
        for name in ["", "1A", "A-B", "A=B", "É", "TERVIN_SOCKET", "REGION"] {
            assert!(problem(&set("x", &[name])).is_some(), "{name}");
        }
        assert_eq!(problem(&set("x", &["_a1"])), None);
    }
}
