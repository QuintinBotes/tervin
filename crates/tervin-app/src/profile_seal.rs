//! The seal on what an internet window keeps (#1038, spec 059): one file, encrypted and
//! authenticated, whose key is in the Keychain.
//!
//! Only the window's own process comes here, from `preview_window.rs` and `preview_keeps.rs`, and a test reads the
//! source to hold it. Tervin's own process never has the key nor what the file holds.
//!
//! The file is `TVNPROF1`, 16 random bytes, the plaintext under AES-256-CBC, and an HMAC-SHA256 of
//! everything before it, which is checked before anything is decrypted. Both are macOS's
//! CommonCrypto: none of the dependencies has authenticated encryption, and CommonCrypto's own is
//! not public.

use std::cell::Cell;
use std::ffi::c_void;
use std::sync::Arc;

use crate::browser_profile::{Lock, Place, KEYCHAIN};
use crate::macos::touch_id::{self, Sensor, Verdict};
use crate::variable_sets::Secrets;

const MAGIC: &[u8; 8] = b"TVNPROF1";
const IV: usize = 16;
const KEY: usize = 32;
const TAG: usize = 32;

/// Most a file may hold. WebKit gives a site a few megabytes of local storage, so this is
/// dozens of sites that each filled theirs; without a bound a file put there could take all of
/// this Mac's memory.
const MOST: u64 = 256 * 1024 * 1024;

const FORGET: &str =
    "Nothing was changed. “Forget everything” deletes it, and you can then start again.";

/// `<CommonCrypto/CommonCryptor.h>` and `<CommonCrypto/CommonHMAC.h>`, in libSystem.
const ENCRYPT: u32 = 0;
const DECRYPT: u32 = 1;
const AES: u32 = 0;
const PKCS7: u32 = 1;
const SHA256: u32 = 2;
extern "C" {
    #[allow(clippy::too_many_arguments, reason = "the system's own signature")]
    fn CCCrypt(
        op: u32,
        algorithm: u32,
        options: u32,
        key: *const c_void,
        key_length: usize,
        iv: *const c_void,
        data: *const c_void,
        data_length: usize,
        out: *mut c_void,
        out_available: usize,
        out_moved: *mut usize,
    ) -> i32;
    fn CCHmac(
        algorithm: u32,
        key: *const c_void,
        key_length: usize,
        data: *const c_void,
        data_length: usize,
        out: *mut c_void,
    );
}

fn hmac(key: &[u8; KEY], data: &[u8]) -> [u8; TAG] {
    let mut out = [0; TAG];
    // SAFETY: both slices are as long as they say, and SHA-256 writes the 32 bytes `out` has.
    unsafe {
        CCHmac(
            SHA256,
            key.as_ptr().cast(),
            key.len(),
            data.as_ptr().cast(),
            data.len(),
            out.as_mut_ptr().cast(),
        );
    }
    out
}

fn aes(op: u32, key: &[u8; KEY], iv: &[u8], data: &[u8]) -> Option<Vec<u8>> {
    debug_assert_eq!(iv.len(), IV);
    // A block more than went in, which is the most padding adds.
    let mut out = vec![0; data.len() + IV];
    let mut moved = 0;
    // SAFETY: every pointer is to a buffer of the length passed with it, and `iv` is one block.
    let status = unsafe {
        CCCrypt(
            op,
            AES,
            PKCS7,
            key.as_ptr().cast(),
            key.len(),
            iv.as_ptr().cast(),
            data.as_ptr().cast(),
            data.len(),
            out.as_mut_ptr().cast(),
            out.len(),
            &mut moved,
        )
    };
    out.truncate(moved);
    (status == 0).then_some(out)
}

/// The two keys the one in the Keychain stands for. Neither can be printed.
struct Keys {
    cipher: [u8; KEY],
    tag: [u8; KEY],
}

impl Keys {
    fn of(kept: &[u8; KEY]) -> Self {
        Self {
            cipher: hmac(kept, b"tervin browser profile, cipher"),
            tag: hmac(kept, b"tervin browser profile, tag"),
        }
    }

    fn seal(&self, plain: &[u8]) -> Result<Vec<u8>, String> {
        let mut iv = [0; IV];
        getrandom::fill(&mut iv).map_err(|e| format!("macOS gave no random bytes: {e}"))?;
        let body = aes(ENCRYPT, &self.cipher, &iv, plain).ok_or("macOS would not encrypt it")?;
        let mut sealed = [&MAGIC[..], &iv, &body].concat();
        let tag = hmac(&self.tag, &sealed);
        sealed.extend(tag);
        Ok(sealed)
    }

    /// What tells one sealed file from any other, a damaged copy of it included.
    fn mark(&self, sealed: &[u8]) -> [u8; TAG] {
        hmac(&self.tag, sealed)
    }

    /// `None` for anything these keys did not seal, one bit's difference included.
    fn open(&self, sealed: &[u8]) -> Option<Vec<u8>> {
        let (said, tag) = sealed.split_at_checked(sealed.len().checked_sub(TAG)?)?;
        // Every byte is looked at, so the time it takes says nothing of which was wrong.
        let differs = hmac(&self.tag, said)
            .iter()
            .zip(tag)
            .fold(0, |differs, (a, b)| differs | (a ^ b));
        let (iv, body) = said.strip_prefix(MAGIC)?.split_at_checked(IV)?;
        (std::hint::black_box(differs) == 0).then_some(())?;
        aes(DECRYPT, &self.cipher, iv, body)
    }
}

/// The key as the Keychain holds it: text, because that is what the rest of Tervin keeps there.
fn read_key(text: &str) -> Option<[u8; KEY]> {
    let byte = |at: usize| u8::from_str_radix(text.get(at * 2..at * 2 + 2)?, 16).ok();
    if text.len() != KEY * 2 {
        return None;
    }
    let mut key = [0; KEY];
    for (at, to) in key.iter_mut().enumerate() {
        *to = byte(at)?;
    }
    Some(key)
}

/// The profile, open, and nobody else's until this is dropped.
pub(crate) struct Seal {
    place: Place,
    keys: Keys,
    /// [`Keys::mark`] of the file as this window last left it.
    file: Cell<[u8; TAG]>,
    _held: Lock,
}

impl Seal {
    /// Take the lock, ask for a finger, and open what is kept, or make it where the person asked
    /// for that. The plaintext is empty for one just made.
    pub(crate) fn open(make: bool) -> Result<(Self, Vec<u8>), String> {
        let place = Place::mine();
        let (sensor, none_here) = sensor();
        Self::open_at(
            place,
            make,
            &*sensor,
            none_here,
            &KEYCHAIN,
            |account, key| KEYCHAIN.add(account, key),
        )
    }

    fn open_at(
        place: Place,
        make: bool,
        sensor: &dyn Sensor,
        none_here: bool,
        keychain: &dyn Secrets,
        add: impl FnOnce(&str, &str) -> Result<(), String>,
    ) -> Result<(Self, Vec<u8>), String> {
        // Before the question: a window that cannot have it anyway asks for nothing.
        let held = place.lock()?;
        if !none_here {
            match sensor.confirm("open the window that keeps your sign-ins") {
                Verdict::Confirmed => {}
                Verdict::Refused(why) => {
                    return Err(format!("Touch ID did not confirm it was you: {why}"))
                }
                Verdict::Unavailable(why) => {
                    return Err(format!("Touch ID could not ask you: {why}"))
                }
            }
        }
        let sealed = place
            .read(MOST)
            .map_err(|e| format!("What was kept could not be read: {e}. {FORGET}"))?;
        let key = keychain
            .get(&place.account)
            .map_err(|e| format!("The key could not be read from your Keychain. {e}"))?;
        let (keys, plain, file) = match (sealed, key) {
            (None, None) if make => {
                let mut key = [0; KEY];
                getrandom::fill(&mut key)
                    .map_err(|e| format!("macOS gave no random bytes: {e}"))?;
                let text: String = key.iter().map(|b| format!("{b:02x}")).collect();
                add(&place.account, &text)
                    .map_err(|e| format!("The key could not be put in your Keychain. {e}"))?;
                let keys = Keys::of(&key);
                // Written at once, so a key without a file always means that the file is gone.
                let made = keys.seal(&[]).and_then(|sealed| {
                    place.write(&sealed).map_err(|e| e.to_string())?;
                    Ok(keys.mark(&sealed))
                });
                let file = made.map_err(|e| {
                    let left = keychain.forget(&place.account).err();
                    let left = left.map(|why| format!(" Its key is still in your Keychain: {why}"));
                    format!(
                        "The sealed file could not be made: {e}.{}",
                        left.unwrap_or_default()
                    )
                })?;
                (keys, Vec::new(), file)
            }
            (None, None) => return Err("Nothing is kept yet, so there was nothing to open.".into()),
            (Some(_), _) if make => {
                return Err("Something is kept already, so no new profile was made.".into())
            }
            (None, Some(_)) => {
                return Err(format!(
                    "What was kept is gone from this Mac: its key is there and its file is not. \
                     {FORGET}"
                ))
            }
            (Some(_), None) => {
                return Err(format!(
                    "What was kept cannot be opened: its key is not in your Keychain. {FORGET}"
                ))
            }
            (Some(sealed), Some(text)) => {
                let keys = read_key(&text).as_ref().map(Keys::of);
                let opened = keys.and_then(|keys| {
                    let plain = keys.open(&sealed)?;
                    let file = keys.mark(&sealed);
                    Some((keys, plain, file))
                });
                opened.ok_or_else(|| {
                    format!(
                        "What was kept cannot be opened: the file was changed or damaged, or the \
                         key is another one. {FORGET}"
                    )
                })?
            }
        };
        Ok((
            Self {
                place,
                keys,
                file: Cell::new(file),
                _held: held,
            },
            plain,
        ))
    }

    /// Seal `plain` in place of what was kept. Where that fails, what was kept is still there.
    pub(crate) fn keep(&self, plain: &[u8]) -> Result<(), String> {
        let sealed = self.keys.seal(plain)?;
        if sealed.len() as u64 > MOST {
            return Err("sites stored more than Tervin keeps".into());
        }
        // Looked at again each time: one that something else changed, put there or took away
        // since is the person's to see, and is not written over.
        let there = self.place.read(MOST).map_err(|e| e.to_string())?;
        if there.map(|there| self.keys.mark(&there)) != Some(self.file.get()) {
            return Err("something else changed the sealed file, so it was left as it is".into());
        }
        self.place.write(&sealed).map_err(|e| e.to_string())?;
        self.file.set(self.keys.mark(&sealed));
        Ok(())
    }
}

/// Who asks for a finger, and whether this Mac has nothing to ask with.
fn sensor() -> (Arc<dyn Sensor>, bool) {
    #[cfg(debug_assertions)]
    if let Some(pretend) = rehearsal::sensor() {
        return pretend;
    }
    (touch_id::sensor(), touch_id::none_here())
}

#[cfg(debug_assertions)]
mod rehearsal {
    use super::*;

    struct Answers(Verdict);

    impl Sensor for Answers {
        fn confirm(&self, _reason: &str) -> Verdict {
            self.0.clone()
        }
    }

    /// In a test no person is there to be asked, by Touch ID or by the Keychain, so neither may
    /// put anything on the screen: macOS refuses where it would have asked.
    pub fn sensor() -> Option<(Arc<dyn Sensor>, bool)> {
        std::env::var_os("TERVIN_PREVIEW_PROFILE")?;
        crate::browser_profile::rehearsal::quiet();
        let said = std::env::var("TERVIN_PREVIEW_TOUCH_ID").unwrap_or_default();
        let verdict = match said.as_str() {
            "yes" => Verdict::Confirmed,
            // Only the program that made a Keychain item may delete it, and that is this binary,
            // which the app is as well, and never the test's.
            "forget" => {
                let place = std::env::var_os("TERVIN_PREVIEW_PROFILE").unwrap_or_default();
                let gone = crate::browser_profile::rehearsal::forget_at(place.as_ref());
                Verdict::Refused(gone.err().unwrap_or_else(|| "all forgotten".into()))
            }
            _ => Verdict::Refused("the test said no".into()),
        };
        Some((Arc::new(Answers(verdict)), false))
    }
}

#[cfg(all(test, debug_assertions))]
mod tests {
    use super::*;
    use parking_lot::Mutex;
    use std::collections::BTreeMap;
    use std::path::Path;

    #[derive(Default)]
    struct Memory(Mutex<BTreeMap<String, String>>);

    impl Secrets for Memory {
        fn put(&self, _: &str, _: &str) -> Result<(), String> {
            unreachable!("a key is added and never changed")
        }
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            Ok(self.0.lock().get(account).cloned())
        }
        fn forget(&self, account: &str) -> Result<(), String> {
            self.0.lock().remove(account);
            Ok(())
        }
    }

    /// Says what it is told to, and counts how often it was asked.
    struct Finger(Verdict, Mutex<u32>);

    impl Sensor for Finger {
        fn confirm(&self, _: &str) -> Verdict {
            *self.1.lock() += 1;
            self.0.clone()
        }
    }

    fn yes() -> Finger {
        Finger(Verdict::Confirmed, Mutex::default())
    }

    fn open_with(
        dir: &Path,
        make: bool,
        finger: &Finger,
        none_here: bool,
        keychain: &Memory,
    ) -> Result<(Seal, Vec<u8>), String> {
        let place = Place::at(dir.to_path_buf());
        Seal::open_at(place, make, finger, none_here, keychain, |account, key| {
            keychain.0.lock().insert(account.into(), key.into());
            Ok(())
        })
    }

    fn open(dir: &Path, make: bool, keychain: &Memory) -> Result<(Seal, Vec<u8>), String> {
        open_with(dir, make, &yes(), false, keychain)
    }

    fn file(dir: &Path) -> std::path::PathBuf {
        crate::browser_profile::rehearsal::file(dir)
    }

    #[test]
    fn a_changed_profile_file_is_refused_and_never_replaced_by_an_empty_one() {
        let dir = tempfile::tempdir().unwrap();
        let keychain = Memory::default();
        let (seal, plain) = open(dir.path(), true, &keychain).unwrap();
        assert!(plain.is_empty());
        seal.keep(b"what was kept").unwrap();
        drop(seal);
        let good = std::fs::read(file(dir.path())).unwrap();
        assert_eq!(
            open(dir.path(), false, &keychain).unwrap().1,
            b"what was kept"
        );

        // Nor by a window that had opened the good one.
        let (seal, _) = open(dir.path(), false, &keychain).unwrap();
        seal.keep(b"and more").unwrap();
        std::fs::write(file(dir.path()), b"damaged").unwrap();
        assert!(seal.keep(b"later").is_err());
        assert_eq!(std::fs::read(file(dir.path())).unwrap(), b"damaged");
        std::fs::remove_file(file(dir.path())).unwrap();
        assert!(seal.keep(b"later").is_err());
        assert!(!file(dir.path()).exists());
        drop(seal);

        let refused = |bytes: &[u8], what: &str| {
            std::fs::write(file(dir.path()), bytes).unwrap();
            for make in [false, true] {
                let why = open(dir.path(), make, &keychain).err();
                assert!(why.is_some(), "{what} was opened, make: {make}");
                assert!(make || why.unwrap().contains("Forget everything"), "{what}");
                assert_eq!(std::fs::read(file(dir.path())).unwrap(), bytes, "{what}");
            }
        };
        // One bit, in each of its parts.
        for at in [
            0,
            MAGIC.len(),
            MAGIC.len() + IV,
            good.len() - TAG,
            good.len() - 1,
        ] {
            let mut changed = good.clone();
            changed[at] ^= 1;
            refused(&changed, &format!("a bit at {at}"));
        }
        for cut in [0, 5, TAG, good.len() - 1] {
            refused(&good[..cut], &format!("the first {cut} bytes"));
        }
        refused(&[&good[..], b"x"].concat(), "a byte more");

        // Without the key, with another, and with a key and no file.
        std::fs::write(file(dir.path()), &good).unwrap();
        let key = std::mem::take(&mut *keychain.0.lock());
        refused(&good, "one whose key is gone");
        for other in ["00".repeat(KEY), "é".repeat(KEY), String::new()] {
            let account = key.keys().next().unwrap().clone();
            keychain.0.lock().insert(account, other);
            refused(&good, "one with another key");
        }
        *keychain.0.lock() = key.clone();
        std::fs::remove_file(file(dir.path())).unwrap();
        for make in [false, true] {
            assert!(open(dir.path(), make, &keychain).is_err());
            assert!(!file(dir.path()).exists());
            assert_eq!(*keychain.0.lock(), key);
        }
    }

    #[test]
    fn the_same_words_are_never_sealed_the_same_way_twice() {
        let keys = Keys::of(&[7; KEY]);
        let (one, two) = (keys.seal(b"words").unwrap(), keys.seal(b"words").unwrap());
        assert_ne!(one, two);
        assert_eq!(keys.open(&one), keys.open(&two));
        // Every length a block's padding can meet.
        for length in 0..50 {
            let plain = vec![9; length];
            assert_eq!(keys.open(&keys.seal(&plain).unwrap()), Some(plain));
        }
        assert_eq!(Keys::of(&[8; KEY]).open(&one), None);
    }

    /// Published vectors: RFC 4231's second for the tag, and NIST SP 800-38A F.2.5 for the
    /// cipher. A round trip alone would hold with a cipher that did nothing.
    #[test]
    fn the_cipher_and_the_tag_are_the_published_ones() {
        let hex = |text: &str| -> Vec<u8> {
            (0..text.len() / 2)
                .map(|at| u8::from_str_radix(&text[at * 2..at * 2 + 2], 16).unwrap())
                .collect()
        };
        let mut jefe = [0; KEY];
        jefe[..4].copy_from_slice(b"Jefe");
        // HMAC pads a short key with zeros, so the padded one is the same key.
        assert_eq!(
            hmac(&jefe, b"what do ya want for nothing?").to_vec(),
            hex("5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843")
        );
        let key = hex("603deb1015ca71be2b73aef0857d77811f352c073b6108d72d9810a30914dff4");
        let out = aes(
            ENCRYPT,
            &key.try_into().unwrap(),
            &hex("000102030405060708090a0b0c0d0e0f"),
            &hex("6bc1bee22e409f96e93d7e117393172a"),
        )
        .unwrap();
        assert_eq!(out[..IV], hex("f58c4c04d6e5f1ba779eabfb5f7bfbd6"));
    }

    #[test]
    fn a_refused_touch_id_opens_no_profile() {
        let dir = tempfile::tempdir().unwrap();
        let keychain = Memory::default();
        drop(open(dir.path(), true, &keychain).unwrap());
        for no in [
            Verdict::Refused("cancelled".into()),
            // Locked out after wrong fingers is not a Mac without Touch ID.
            Verdict::Unavailable("locked out".into()),
        ] {
            let why = open_with(
                dir.path(),
                false,
                &Finger(no, Mutex::default()),
                false,
                &keychain,
            );
            assert!(why.err().unwrap().contains("Touch ID"));
        }
        // Nor does one make a profile.
        let empty = tempfile::tempdir().unwrap();
        let no = Finger(Verdict::Refused("cancelled".into()), Mutex::default());
        assert!(open_with(empty.path(), true, &no, false, &keychain).is_err());
        assert!(!file(empty.path()).exists());
        assert_eq!(keychain.0.lock().len(), 1);
        // A Mac that has none is not asked, and one that has it is, each time.
        let asked = yes();
        assert!(open_with(dir.path(), false, &asked, true, &keychain).is_ok());
        assert_eq!(*asked.1.lock(), 0);
        for _ in 0..2 {
            assert!(open_with(dir.path(), false, &asked, false, &keychain).is_ok());
        }
        assert_eq!(*asked.1.lock(), 2);
    }

    #[test]
    fn a_second_window_never_opens_a_profile_in_use() {
        let dir = tempfile::tempdir().unwrap();
        let keychain = Memory::default();
        let first = open(dir.path(), true, &keychain).unwrap();
        let asked = yes();
        let why = open_with(dir.path(), false, &asked, false, &keychain).err();
        assert_eq!(why.as_deref(), Some(crate::browser_profile::IN_USE));
        assert_eq!(*asked.1.lock(), 0, "it asked for a finger all the same");
        drop(first);
        assert!(open(dir.path(), false, &keychain).is_ok());
    }

    /// The seal is opened in the window's own process and nowhere else in Tervin (FR-003).
    #[test]
    fn only_the_windows_own_process_opens_the_seal() {
        let named_in = |word: &str| {
            let mut named = Vec::new();
            let mut folders = vec![Path::new(env!("CARGO_MANIFEST_DIR")).join("src")];
            while let Some(folder) = folders.pop() {
                for entry in std::fs::read_dir(folder).unwrap() {
                    let path = entry.unwrap().path();
                    if path.is_dir() {
                        folders.push(path);
                        continue;
                    }
                    let source = std::fs::read_to_string(&path).unwrap_or_default();
                    let names_it = source
                        .lines()
                        .filter(|line| !line.trim_start().starts_with("//"))
                        .any(|line| line.contains(word));
                    if names_it && !path.ends_with("profile_seal.rs") {
                        named.push(path.file_name().unwrap().to_string_lossy().into_owned());
                    }
                }
            }
            named.sort();
            named
        };
        // Both run in the window's process: `preview::show` is the one way into the second.
        let window = ["preview_keeps.rs", "preview_window.rs"];
        assert_eq!(named_in("profile_seal::"), window);
        assert_eq!(named_in("preview_keeps::"), window[1..]);
        assert_eq!(named_in("preview_window::show"), ["preview.rs"]);
    }
}
