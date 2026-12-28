//! Named sets of variables for a terminal tab (#984).
//!
//! The person's own, in a file beside `terminals.toml`, and never a project's. The file holds the
//! plain variables and the *names* of the secrets. A secret's value goes into the person's Keychain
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

/// A set as the window has it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VariableSet {
    /// Made here and never used twice. Empty from the window for a set that is new.
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub variables: BTreeMap<String, String>,
    /// Names only. No answer has a value in it.
    #[serde(default)]
    pub secrets: Vec<String>,
}

/// A set as the file has it.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct Kept {
    id: String,
    name: String,
    // Last, because TOML writes a table after the plain keys.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    variables: BTreeMap<String, String>,
    /// Each secret's name, and the Keychain account its value is under. A value typed again gets a
    /// new account, so what the file names stays readable until the file names something else.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    secrets: BTreeMap<String, String>,
}

impl Kept {
    fn view(&self) -> VariableSet {
        VariableSet {
            id: self.id.clone(),
            name: self.name.clone(),
            variables: self.variables.clone(),
            secrets: self.secrets.keys().cloned().collect(),
        }
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct File {
    #[serde(default, rename = "set")]
    sets: Vec<Kept>,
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
    let header = "# Sets of variables you open a tab with. `secrets` holds no value: they\n\
                  # are in your Keychain. Everything under `variables` is in this file as it\n\
                  # is, so a password does not belong there.\n\n";
    tervin_core::paths::write_private(path, format!("{header}{text}")).map_err(refused)
}

/// Why `set` cannot be used, about names and never about a value.
fn problem(set: &VariableSet) -> Option<String> {
    let name = set.name.trim();
    if name.is_empty() || name.chars().count() > 200 || !block_engine::extension::plain(name) {
        return Some("A set needs a name of one line, at most 200 characters.".into());
    }
    // Starting a program reads these, and says what they hold when it cannot.
    if let Some(name) = set
        .secrets
        .iter()
        .find(|name| ["PATH", "SHELL", "HOME"].contains(&&***name))
    {
        return Some(format!(
            "{name} cannot be a secret: it is in what Tervin says when a program does not start."
        ));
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
        // How a pane finds this Tervin, and what the shell hooks are loaded through.
        if name.starts_with("TERVIN_") || ["ZDOTDIR", "ENV", "XDG_DATA_DIRS"].contains(&&**name) {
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

/// Take `accounts` out of the Keychain. The names of those that would not go, to be told: the file
/// does not hold them any more, so nothing else would.
fn forget<'a>(
    keychain: &dyn Secrets,
    accounts: impl IntoIterator<Item = (&'a String, &'a String)>,
) -> Option<String> {
    let left: Vec<_> = accounts
        .into_iter()
        .filter_map(|(name, account)| {
            let why = keychain.forget(account).err()?;
            Some(format!("{name} ({account}): {why}"))
        })
        .collect();
    (!left.is_empty()).then(|| {
        format!(
            "Still in your Keychain, where Keychain Access lists it under “Tervin variable set”: {}",
            left.join(" ")
        )
    })
}

/// Keep `set`, and the secrets typed for it. One it already holds and that was not typed again
/// stays as it is. `was` is the set as it was read before the edit, so that an edit of an older one
/// does not take out what another window has put in since.
///
/// New values go in first and old ones out last, with the file written between, so a set is whole
/// at every step. The answer is what could not be taken out of the Keychain afterwards.
fn save(
    path: &Path,
    keychain: &dyn Secrets,
    set: VariableSet,
    typed: &BTreeMap<String, Typed>,
    was: Option<&VariableSet>,
) -> Result<Option<String>> {
    let _writing = WRITING.lock();
    if let Some(why) = problem(&set) {
        return Err(refused(why));
    }
    let mut file = read(path)?;
    let at = file.sets.iter().position(|s| s.id == set.id);
    if at.map(|at| file.sets[at].view()).as_ref() != was || at.is_some() == set.id.is_empty() {
        return Err(refused(
            "That set was changed or deleted since you opened it, so nothing was saved. Cancel, \
             and edit it again.",
        ));
    }
    let name = set.name.trim();
    if file.sets.iter().any(|s| s.name == name && s.id != set.id) {
        return Err(refused(format!("There is a set called “{name}” already.")));
    }
    let held = at.map_or_else(BTreeMap::new, |at| file.sets[at].secrets.clone());
    let mut new = Kept {
        id: match at {
            Some(_) => set.id,
            None => format!("vs_{}", uuid::Uuid::new_v4().simple()),
        },
        name: name.to_string(),
        variables: set.variables,
        secrets: BTreeMap::new(),
    };
    for name in &set.secrets {
        let account = match (typed.get(name), held.get(name)) {
            (Some(Typed(v)), _) if v.is_empty() || v.contains('\0') || v.len() > LONGEST_VALUE => {
                return Err(refused(format!(
                    "What was typed for {name} is empty, too long, or has a NUL in it."
                )))
            }
            (Some(_), _) => format!("{}/{name}/{}", new.id, uuid::Uuid::new_v4().simple()),
            (None, Some(account)) => account.clone(),
            (None, None) => return Err(refused(format!("{name} needs a value."))),
        };
        new.secrets.insert(name.clone(), account);
    }

    let fresh = |(name, account): &(&String, &String)| held.get(*name) != Some(*account);
    let kept = new
        .secrets
        .iter()
        .filter(fresh)
        .try_for_each(|(name, account)| {
            keychain
                .put(account, &typed[name].0)
                .map_err(|why| refused(format!("{name} was not kept. {why}")))
        })
        .and_then(|()| {
            match at {
                Some(at) => file.sets[at] = new.clone(),
                None => file.sets.push(new.clone()),
            }
            write(path, &file)
        });
    if let Err(mut failed) = kept {
        // Every new one, the refused one too: a refusal may have come after it was written.
        if let Some(left) = forget(keychain, new.secrets.iter().filter(fresh)) {
            failed.message = format!("{} {left}", failed.message);
        }
        return Err(failed);
    }
    Ok(forget(
        keychain,
        held.iter()
            .filter(|(name, account)| new.secrets.get(*name) != Some(*account)),
    ))
}

/// Delete a set, then its secrets. The answer is what could not be taken out of the Keychain.
fn delete(path: &Path, keychain: &dyn Secrets, id: &str) -> Result<Option<String>> {
    let _writing = WRITING.lock();
    let mut file = read(path)?;
    let Some(at) = file.sets.iter().position(|s| s.id == id) else {
        return Ok(None);
    };
    let gone = file.sets.remove(at);
    write(path, &file)?;
    Ok(forget(keychain, &gone.secrets))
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
    if let Some(why) = problem(&set.view()) {
        return Err(refused(format!(
            "The set “{}” cannot be used. {why}",
            set.name
        )));
    }
    let mut env: Vec<_> = set.variables.clone().into_iter().collect();
    for (name, account) in &set.secrets {
        let value = keychain
            .get(account)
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
    blocking(move || environment(&path(), &SETS, &id)).await
}

/// The sets by name, with the names of their secrets.
#[tauri::command]
pub async fn variable_sets() -> Result<Vec<VariableSet>> {
    blocking(|| read(&path()).map(|file| file.sets.iter().map(Kept::view).collect())).await
}

/// Save a set that was `was` when its edit began. `typed` holds the secrets typed now, and nothing
/// gives one back. An answer with a sentence in it saved, and left something in the Keychain.
#[tauri::command]
pub async fn variable_set_save(
    set: VariableSet,
    typed: BTreeMap<String, Typed>,
    was: Option<VariableSet>,
) -> Result<Option<String>> {
    blocking(move || save(&path(), &SETS, set, &typed, was.as_ref())).await
}

#[tauri::command]
pub async fn variable_set_delete(id: String) -> Result<Option<String>> {
    blocking(move || delete(&path(), &SETS, &id)).await
}

/// The person's default Keychain, which is the login one unless they chose another. Each item is one macOS lets this program read without asking; a
/// build with another signature is another program to macOS, which then asks the person.
pub(crate) struct Login(
    /// What Keychain Access shows an item as.
    pub(crate) &'static str,
);

const SETS: Login = Login("Tervin variable set");

#[cfg(target_os = "macos")]
mod login {
    use objc2_core_foundation::{CFBoolean, CFData, CFDictionary, CFRetained, CFString, CFType};
    use objc2_security::{
        errSecDuplicateItem, errSecInvalidOwnerEdit, errSecItemNotFound, errSecSuccess,
        errSecUserCanceled, kSecAttrAccount, kSecAttrService, kSecClass, kSecClassGenericPassword,
        kSecReturnData, kSecValueData, SecItemAdd, SecItemCopyMatching, SecItemDelete,
        SecItemUpdate,
    };

    fn dictionary(pairs: &[(&CFString, &CFType)]) -> CFRetained<CFDictionary<CFString, CFType>> {
        let (keys, values): (Vec<_>, Vec<_>) = pairs.iter().copied().unzip();
        CFDictionary::from_slices(&keys, &values)
    }

    /// Call `act` with what names the item, and `more`.
    fn with<T>(
        service: &str,
        account: &str,
        more: &[(&CFString, &CFType)],
        act: impl FnOnce(&CFDictionary) -> T,
    ) -> T {
        let (service, account) = (CFString::from_str(service), CFString::from_str(account));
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
            // Each unsigned build is another program to macOS, and only an item's maker may
            // delete or change it.
            s if s == errSecInvalidOwnerEdit => Err(
                "Another build of Tervin made it, so macOS does not let this one change it. \
                 Delete it in Keychain Access, under that name."
                    .into(),
            ),
            s => Err(format!("The Keychain answered with error {s}.")),
        }
    }

    impl super::Login {
        /// Put a new item in, and never change one: an item another program made keeps that
        /// program's right to read it.
        pub(crate) fn add(&self, account: &str, value: &str) -> Result<(), String> {
            let data = CFData::from_bytes(value.as_bytes());
            // SAFETY: a constant, as above.
            let value: (&CFString, &CFType) = (unsafe { kSecValueData }, data.as_ref());
            // SAFETY: as in `put`.
            match with(self.0, account, &[value], |item| unsafe {
                SecItemAdd(item, std::ptr::null_mut())
            }) {
                s if s == errSecDuplicateItem => Err("The Keychain has one already.".into()),
                s => said(s),
            }
        }

        /// Whether there is one. Its value is not asked for, so macOS asks the person nothing.
        pub(crate) fn has(&self, account: &str) -> Result<bool, String> {
            // SAFETY: as in `put`, and a null result asks for nothing back.
            match with(self.0, account, &[], |item| unsafe {
                SecItemCopyMatching(item, std::ptr::null_mut())
            }) {
                s if s == errSecItemNotFound => Ok(false),
                s => said(s).map(|()| true),
            }
        }
    }

    impl super::Secrets for super::Login {
        fn put(&self, account: &str, value: &str) -> Result<(), String> {
            let data = CFData::from_bytes(value.as_bytes());
            // SAFETY: a constant, as above.
            let value: (&CFString, &CFType) = (unsafe { kSecValueData }, data.as_ref());
            let change = dictionary(&[value]);
            // SAFETY: every key is a `kSec` constant with a value of the type it asks for.
            let changed = with(self.0, account, &[], |item| unsafe {
                SecItemUpdate(item, change.as_opaque())
            });
            if changed != errSecItemNotFound {
                return said(changed);
            }
            // SAFETY: as above, and a null result asks for no reference back.
            said(with(self.0, account, &[value], |item| unsafe {
                SecItemAdd(item, std::ptr::null_mut())
            }))
        }

        fn get(&self, account: &str) -> Result<Option<String>, String> {
            let yes = CFBoolean::new(true);
            // SAFETY: a constant, as above.
            let wanted: (&CFString, &CFType) = (unsafe { kSecReturnData }, yes.as_ref());
            let mut found: *const CFType = std::ptr::null();
            // SAFETY: as in `put`, and `found` is ours to write to.
            let status = with(self.0, account, &[wanted], |item| unsafe {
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
            match with(self.0, account, &[], |item| unsafe { SecItemDelete(item) }) {
                s if s == errSecItemNotFound => Ok(()),
                s => said(s),
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
impl Login {
    pub(crate) fn has(&self, _: &str) -> std::result::Result<bool, String> {
        Ok(false)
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
                Some(name) if account.contains(name) => Err("No.".into()),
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

    /// Save a new set and read it back as the window would.
    fn saved(path: &Path, keychain: &Memory, secrets: &[(&str, &str)]) -> VariableSet {
        let names: Vec<_> = secrets.iter().map(|(name, _)| *name).collect();
        let left = save(path, keychain, set("", &names), &typed(secrets), None).unwrap();
        assert_eq!(left, None);
        read(path).unwrap().sets.last().unwrap().view()
    }

    fn values(keychain: &Memory) -> Vec<String> {
        keychain.items.lock().values().cloned().collect()
    }

    fn value(path: &Path, keychain: &Memory, id: &str, name: &str) -> String {
        let env = environment(path, keychain, id).unwrap();
        env.into_iter().find(|(k, _)| k == name).unwrap().1
    }

    #[test]
    fn a_secret_is_in_the_tab_and_in_no_file_or_answer() {
        let dir = tempfile::tempdir().unwrap();
        let (path, keychain) = (dir.path().join("variables.toml"), Memory::default());
        let told = saved(&path, &keychain, &[("TOKEN", VALUE)]);

        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.contains("TOKEN") && !text.contains(VALUE), "{text}");
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        assert!(!serde_json::to_string(&told).unwrap().contains(VALUE));

        let env = environment(&path, &keychain, &told.id).unwrap();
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
        let id = saved(&path, &keychain, &[("TOKEN", VALUE)]).id;
        keychain.items.lock().clear();
        let why = environment(&path, &keychain, &id).unwrap_err().message;
        assert!(why.contains("TOKEN") && why.contains("Staging"), "{why}");
        assert_eq!(delete(&path, &keychain, &id).unwrap(), None);
        let why = environment(&path, &keychain, &id).unwrap_err().message;
        assert!(why.contains("nothing was started"), "{why}");
    }

    #[test]
    fn an_edit_keeps_a_secret_not_typed_again_and_forgets_one_taken_out_or_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let (path, keychain) = (dir.path().join("variables.toml"), Memory::default());
        let was = saved(&path, &keychain, &[("A", "one"), ("B", "two")]);
        let id = was.id.clone();
        save(&path, &keychain, set(&id, &["A"]), &typed(&[]), Some(&was)).unwrap();
        assert_eq!(values(&keychain), ["one"]);
        let was = set(&id, &["A"]);
        // A name that is new has to come with its value.
        assert!(save(
            &path,
            &keychain,
            set(&id, &["A", "C"]),
            &typed(&[]),
            Some(&was)
        )
        .is_err());
        let again = typed(&[("A", "three")]);
        save(&path, &keychain, set(&id, &["A"]), &again, Some(&was)).unwrap();
        assert_eq!(value(&path, &keychain, &id, "A"), "three");
        assert_eq!(values(&keychain), ["three"]);
        delete(&path, &keychain, &id).unwrap();
        assert!(values(&keychain).is_empty());
        assert_ne!(saved(&path, &keychain, &[("A", "one")]).id, id);
    }

    #[test]
    fn a_keychain_that_refuses_a_new_value_leaves_the_set_as_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("variables.toml");
        let mut keychain = Memory::default();
        let was = saved(&path, &keychain, &[("A", "one"), ("B", "two")]);
        let before = std::fs::read_to_string(&path).unwrap();
        keychain.refuses = Some("/B/");
        let both = typed(&[("A", VALUE), ("B", VALUE)]);
        let why = save(
            &path,
            &keychain,
            set(&was.id, &["A", "B"]),
            &both,
            Some(&was),
        )
        .unwrap_err()
        .message;
        // It could not be told whether B went in, so that is said, and never what it was.
        assert!(
            why.contains("B was not kept") && why.contains("Still in"),
            "{why}"
        );
        assert!(!why.contains(VALUE), "{why}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);
        assert_eq!(values(&keychain), ["one", "two"]);
        keychain.refuses = None;
        assert_eq!(value(&path, &keychain, &was.id, "A"), "one");
    }

    #[test]
    fn a_save_whose_file_cannot_be_written_loses_no_secret() {
        let dir = tempfile::tempdir().unwrap();
        let (path, keychain) = (dir.path().join("variables.toml"), Memory::default());
        let was = saved(&path, &keychain, &[("A", "one"), ("B", "two")]);
        use std::os::unix::fs::PermissionsExt;
        let mode = |m| std::fs::set_permissions(dir.path(), PermissionsExt::from_mode(m)).unwrap();
        mode(0o500);
        let again = typed(&[("A", VALUE)]);
        let failed = save(&path, &keychain, set(&was.id, &["A"]), &again, Some(&was));
        let deleted = delete(&path, &keychain, &was.id);
        mode(0o700);
        assert!(failed.is_err() && deleted.is_err());
        assert_eq!(values(&keychain), ["one", "two"]);
        assert_eq!(value(&path, &keychain, &was.id, "B"), "two");
    }

    #[test]
    fn a_secret_that_would_not_go_is_named_after_the_set_is_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("variables.toml");
        let mut keychain = Memory::default();
        let was = saved(&path, &keychain, &[("A", "one"), ("B", "two")]);
        keychain.refuses = Some("/B/");
        let left = delete(&path, &keychain, &was.id).unwrap().unwrap();
        assert!(left.contains("B (") && !left.contains("two"), "{left}");
        assert!(read(&path).unwrap().sets.is_empty());
    }

    #[test]
    fn an_edit_of_a_set_another_window_changed_takes_nothing_out() {
        let dir = tempfile::tempdir().unwrap();
        let (path, keychain) = (dir.path().join("variables.toml"), Memory::default());
        let was = saved(&path, &keychain, &[("A", "one")]);
        let more = typed(&[("B", "two")]);
        save(
            &path,
            &keychain,
            set(&was.id, &["A", "B"]),
            &more,
            Some(&was),
        )
        .unwrap();
        let why = save(
            &path,
            &keychain,
            set(&was.id, &["A"]),
            &typed(&[]),
            Some(&was),
        )
        .unwrap_err()
        .message;
        assert!(why.contains("nothing was saved"), "{why}");
        assert_eq!(values(&keychain), ["one", "two"]);
    }

    #[test]
    fn a_file_that_does_not_parse_is_kept_and_its_line_is_not_quoted() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("variables.toml");
        let edit = format!("[[set]]\nid = \"{VALUE}\n");
        std::fs::write(&path, &edit).unwrap();
        let why = save(&path, &Memory::default(), set("", &[]), &typed(&[]), None)
            .unwrap_err()
            .message;
        assert!(why.contains("line 2") && !why.contains(VALUE), "{why}");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), edit);
    }

    #[test]
    fn a_name_no_shell_could_use_or_that_is_tervins_own_is_refused() {
        for name in [
            "",
            "1A",
            "A-B",
            "A=B",
            "É",
            "TERVIN_SOCKET",
            "REGION",
            "ZDOTDIR",
            "PATH",
            "SHELL",
        ] {
            assert!(problem(&set("x", &[name])).is_some(), "{name}");
        }
        assert_eq!(problem(&set("x", &["_a1"])), None);
    }
}
