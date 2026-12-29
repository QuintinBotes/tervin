//! Which of the marks in a pane's output its own shell wrote (#161).
//!
//! A Block's command, start and exit status are read from the pane's output, and anything
//! that prints can write the same bytes. So the shell signs each mark with a secret only it
//! was given, and a mark without a signature is output.
//!
//! Every signed payload ends in `;sig=<n>.<a>.<b>`: a count, and HalfSipHash-2-4 with a
//! 64-bit tag over the count and the kind of mark. That hash needs only 32-bit adds, shifts
//! and exclusive ors, which every hook can do in its shell's own arithmetic without a
//! process per prompt. `specs/signed-marks-161/plan.md` says what this leaves possible.

use std::path::{Path, PathBuf};

/// Names the file the hook reads the secret from. The name and never the secret: a child
/// inherits the variable, and the kernel keeps a process's first environment readable.
pub const MARK_KEY_VAR: &str = "TERVIN_MARK_KEY";

const SIG: &[u8] = b";sig=";

/// How far apart a shell's listing of its variables may put the two halves of the secret.
/// They are named to sort together, so this is room for a listing's own columns and colour.
const PRINTED_TOGETHER: usize = 4096;

/// The smallest half: ten digits always, so a half is never a number a build log prints.
const SMALLEST_HALF: u32 = 1_000_000_000;

/// What a hook answers a key of Tervin's own with: the line is empty (#936), or the command was
/// taken or was not (#942).
const ANSWERS: [&[u8]; 3] = [
    b"7373;clear=done",
    b"7373;clear=ran.",
    b"7373;clear=refused.",
];

/// The secret file, removed when this is dropped.
struct KeyFile(PathBuf);

impl Drop for KeyFile {
    fn drop(&mut self) {
        // The hook has usually removed it already.
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Decides which marks count, for one pane.
///
/// The default has no secret, and then no mark counts.
#[derive(Default)]
pub(crate) struct Marks {
    key: Option<[u32; 2]>,
    /// Whether this pane was given a secret, which it may since have lost.
    signs: bool,
    file: Option<KeyFile>,
    /// The highest count accepted. A copy of a mark that was seen is at or below it.
    last: u64,
    /// The count of the prompt end that is still the newest mark, which a line editor redraws.
    prompt_end: Option<u64>,
    printed: Printed,
    /// A count was passed over: marks were written that never came through here.
    skipped: bool,
    /// Believe every mark, for a caller whose bytes are its own.
    believe_all: bool,
}

/// Watches output for the secret's two halves in decimal, close together.
#[derive(Default)]
struct Printed {
    run: u64,
    digits: usize,
    /// Bytes since each half was seen.
    seen: [Option<usize>; 2],
    both: bool,
}

/// What a payload that claims to be a mark turned out to be.
pub(crate) struct Read<'a> {
    /// The payload without its signature.
    pub body: &'a [u8],
    pub signed: bool,
}

impl Marks {
    /// Make a secret and leave it in a new private file in `dir`, whose path is returned.
    pub(crate) fn issue(dir: &Path) -> std::io::Result<(Self, PathBuf)> {
        let key = [random_half(), random_half()];
        tervin_core::paths::create_private_dir(dir)?;
        let path = dir.join(format!("mark-{}", uuid::Uuid::new_v4().simple()));
        // Held before it is written, so a failed write leaves nothing behind.
        let file = KeyFile(path.clone());
        tervin_core::paths::write_private(&path, format!("{} {}\n", key[0], key[1]))?;
        Ok((
            Self {
                key: Some(key),
                signs: true,
                file: Some(file),
                ..Self::default()
            },
            path,
        ))
    }

    pub(crate) fn believing_every_mark() -> Self {
        Self {
            believe_all: true,
            ..Self::default()
        }
    }

    /// Whether this pane's shell was given a secret at all.
    pub(crate) fn signs(&self) -> bool {
        self.signs
    }

    /// Whether a mark was ever accepted.
    pub(crate) fn heard(&self) -> bool {
        self.last > 0
    }

    /// Whether marks were passed over since this was last asked.
    pub(crate) fn take_skipped(&mut self) -> bool {
        std::mem::take(&mut self.skipped)
    }

    /// Read one OSC 133, 7373 or 7 payload.
    pub(crate) fn read<'a>(&mut self, payload: &'a [u8]) -> Read<'a> {
        if self.believe_all {
            return Read {
                body: payload,
                signed: true,
            };
        }
        let unsigned = Read {
            body: payload,
            signed: false,
        };
        let Some(at) = payload.windows(SIG.len()).rposition(|w| w == SIG) else {
            return unsigned;
        };
        let body = &payload[..at];
        // A control byte means two sequences ran together: a program can print an OSC with
        // no end, and the scanner keeps the shell's own mark, signature and all, as the rest
        // of it. The hooks write none.
        let (Some(key), Some(kind), false) = (
            self.key,
            kind_of(body),
            payload.iter().any(u8::is_ascii_control),
        ) else {
            return unsigned;
        };
        let Some(count) = std::str::from_utf8(&payload[at + SIG.len()..])
            .ok()
            .and_then(|sig| {
                let count = sig.split('.').next()?.parse::<u64>().ok()?;
                (signature(key, count, kind)? == sig).then_some(count)
            })
        else {
            return unsigned;
        };
        let redrawn = kind == b'B' && self.prompt_end == Some(count);
        if count <= self.last && !redrawn {
            return unsigned;
        }
        // One number alone can go unused with nothing missed: a prompt end that was signed, and
        // signed again before it was drawn. A command or a prompt that went by takes three or more.
        self.skipped |= count > self.last + 2;
        self.last = self.last.max(count);
        // bash redraws its prompt after an answer. Nothing else has run by then, so the prompt end is
        // still the shell's.
        if !ANSWERS.iter().any(|answer| body.starts_with(answer)) {
            self.prompt_end = (kind == b'B').then_some(count);
        }
        // Read by its shell, so nothing else needs it.
        self.file = None;
        Read { body, signed: true }
    }

    /// Look for the secret in what the pane printed.
    pub(crate) fn watch(&mut self, bytes: &[u8]) {
        let Some(key) = self.key else { return };
        let printed = &mut self.printed;
        for &b in bytes {
            for seen in printed.seen.iter_mut().flatten() {
                *seen += 1;
            }
            if b.is_ascii_digit() {
                printed.digits += 1;
                printed.run = printed
                    .run
                    .saturating_mul(10)
                    .saturating_add(u64::from(b - b'0'));
                continue;
            }
            if printed.digits == 10 {
                for (half, seen) in key.iter().zip(&mut printed.seen) {
                    if printed.run == u64::from(*half) {
                        *seen = Some(0);
                    }
                }
                printed.both |= printed
                    .seen
                    .iter()
                    .all(|seen| seen.is_some_and(|ago| ago < PRINTED_TOGETHER));
            }
            printed.digits = 0;
            printed.run = 0;
        }
    }

    /// Forget the secret if it was printed, and say whether that happened now.
    ///
    /// Called once the command that printed it has ended, so its own end still counts.
    /// Until then nothing can have used it: only Tervin reads what the pane prints.
    pub(crate) fn forget_if_printed(&mut self) -> bool {
        self.printed.both && self.key.take().is_some()
    }
}

/// The kind of mark a payload is, as it goes under the signature.
fn kind_of(body: &[u8]) -> Option<u8> {
    if body.starts_with(b"7373;") {
        Some(b'M')
    } else if body.starts_with(b"7;") {
        Some(b'7')
    } else {
        body.strip_prefix(b"133;")?.first().copied()
    }
}

fn random_half() -> u32 {
    loop {
        // The first four bytes of a version 4 UUID are all from the system's random source.
        let bytes = uuid::Uuid::new_v4().into_bytes();
        let half = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        if half >= SMALLEST_HALF {
            return half;
        }
    }
}

/// `<count>.<a>.<b>`, or `None` once the count has outgrown the word it is hashed in.
///
// shortcut: 24 bits of count, which is a pane of two million commands. Past it no mark
// counts and the pane does not say why; hash a second word when somebody gets there.
fn signature(key: [u32; 2], count: u64, kind: u8) -> Option<String> {
    let word = u32::try_from(count.checked_mul(256)?.checked_add(u64::from(kind))?).ok()?;
    let [a, b] = half_sip_hash(key, &[word], 4 << 24);
    Some(format!("{count}.{a}.{b}"))
}

/// HalfSipHash-2-4 with a 64-bit tag, over whole words and the closing length word.
fn half_sip_hash([k0, k1]: [u32; 2], words: &[u32], length: u32) -> [u32; 2] {
    let mut v = [k0, k1 ^ 0xee, k0 ^ 0x6c79_6765, k1 ^ 0x7465_6462];
    let round = |v: &mut [u32; 4]| {
        v[0] = v[0].wrapping_add(v[1]);
        v[1] = v[1].rotate_left(5) ^ v[0];
        v[0] = v[0].rotate_left(16);
        v[2] = v[2].wrapping_add(v[3]);
        v[3] = v[3].rotate_left(8) ^ v[2];
        v[0] = v[0].wrapping_add(v[3]);
        v[3] = v[3].rotate_left(7) ^ v[0];
        v[2] = v[2].wrapping_add(v[1]);
        v[1] = v[1].rotate_left(13) ^ v[2];
        v[2] = v[2].rotate_left(16);
    };
    for word in words.iter().copied().chain([length]) {
        v[3] ^= word;
        round(&mut v);
        round(&mut v);
        v[0] ^= word;
    }
    v[2] ^= 0xee;
    (0..4).for_each(|_| round(&mut v));
    let first = v[1] ^ v[3];
    v[1] ^= 0xdd;
    (0..4).for_each(|_| round(&mut v));
    [first, v[1] ^ v[3]]
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u32; 2] = [3_000_000_000, 1_234_567_890];

    fn marks() -> Marks {
        Marks {
            key: Some(KEY),
            signs: true,
            ..Marks::default()
        }
    }

    fn signed(body: &str, count: u64) -> Vec<u8> {
        let kind = kind_of(body.as_bytes()).unwrap();
        format!("{body};sig={}", signature(KEY, count, kind).unwrap()).into_bytes()
    }

    #[test]
    fn the_hash_is_halfsiphash_2_4_as_its_authors_published_it() {
        // The first of `vectors_hsip64` in the reference implementation: the key 00..07 and
        // an empty message.
        let [a, b] = half_sip_hash([0x0302_0100, 0x0706_0504], &[], 0);
        assert_eq!(
            [a.to_le_bytes(), b.to_le_bytes()].concat(),
            [0x21, 0x8d, 0x1f, 0x59, 0xb9, 0xb8, 0x3c, 0xc8]
        );
    }

    #[test]
    fn a_signed_mark_counts_once_and_a_copy_of_it_does_not() {
        let mut marks = marks();
        let mark = signed("133;D;0", 7);
        let first = marks.read(&mark);
        assert!(first.signed);
        assert_eq!(first.body, b"133;D;0");
        assert!(!marks.read(&mark).signed, "a copied mark counted again");
        assert!(!marks.read(&signed("133;D;0", 6)).signed);
        assert!(
            marks.read(&signed("133;A", 9)).signed,
            "a gap is a lost mark"
        );
    }

    #[test]
    fn marks_that_never_came_through_are_known_to_be_missed_and_are_said_once() {
        let mut marks = marks();
        assert!(!marks.heard());
        for count in [1, 3] {
            assert!(marks.read(&signed("133;A", count)).signed);
        }
        assert!(marks.heard());
        assert!(!marks.take_skipped(), "nothing was missed");
        assert!(marks.read(&signed("133;A", 7)).signed);
        // One that was read before is refused, and says nothing of what was missed.
        assert!(!marks.read(&signed("133;A", 4)).signed);
        assert!(marks.take_skipped());
        assert!(!marks.take_skipped());
    }

    #[test]
    fn only_the_newest_prompt_end_may_be_drawn_again() {
        let mut marks = marks();
        let end = signed("133;B", 4);
        assert!(marks.read(&end).signed);
        assert!(marks.read(&end).signed, "a redrawn prompt lost its end");
        // #936: bash draws its prompt again after it answers that the line is empty.
        assert!(marks.read(&signed("7373;clear=done", 5)).signed);
        assert!(
            marks.read(&end).signed,
            "the prompt after an answer lost it"
        );
        assert!(!marks.read(&signed("7373;clear=done", 5)).signed);
        // #942: and after it answers that it took the command.
        assert!(marks.read(&signed("7373;clear=ran.0a", 6)).signed);
        assert!(marks.read(&end).signed);
        assert!(marks.read(&signed("133;C", 7)).signed);
        assert!(!marks.read(&end).signed);
    }

    #[test]
    fn a_signature_does_not_move_to_another_kind_of_mark() {
        let end = String::from_utf8(signed("133;B", 4)).unwrap();
        for forged in [
            end.replace("133;B", "133;D;0"),
            end.replace("133;B", "7373;cmd=bHM="),
            end.replace("133;B", "7;file://localhost/etc"),
        ] {
            assert!(!marks().read(forged.as_bytes()).signed, "{forged}");
        }
    }

    #[test]
    fn an_unfinished_sequence_cannot_borrow_the_shells_signature() {
        // A program prints `ESC ] 133;D;0;` with no end. The scanner reads the shell's own
        // failing completion as the rest of that payload.
        let mut own = b"133;D;0;\x1b]".to_vec();
        own.extend(signed("133;D;1", 3));
        assert!(!marks().read(&own).signed);
    }

    #[test]
    fn a_pane_with_no_secret_believes_no_mark() {
        assert!(!Marks::default().read(&signed("133;D;0", 1)).signed);
        assert!(!Marks::default().read(b"133;D;0").signed);
    }

    #[test]
    fn a_secret_that_was_printed_is_forgotten_and_two_numbers_apart_are_not_one() {
        let mut apart = marks();
        apart.watch(format!("{} ", KEY[0]).as_bytes());
        apart.watch(&vec![b'x'; PRINTED_TOGETHER]);
        apart.watch(format!("{} ", KEY[1]).as_bytes());
        assert!(!apart.forget_if_printed());

        // As bash's `set` lists them, and split between two reads inside a number.
        let mut printed = marks();
        printed.watch(b"__tervin_k0=30000");
        printed.watch(b"00000\n__tervin_k1=1234567890\n");
        assert!(printed.forget_if_printed());
        assert!(!printed.read(&signed("133;A", 1)).signed);
        assert!(!printed.forget_if_printed(), "said twice");
        assert!(printed.signs());
    }

    #[cfg(unix)]
    #[test]
    fn the_secret_file_is_private_and_gone_at_the_first_signed_mark_or_the_end() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (mut marks, path) = Marks::issue(&dir.path().join("run")).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o600);
        let key = marks.key.unwrap();
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            format!("{} {}\n", key[0], key[1])
        );
        assert!(!marks.read(b"133;A;sig=1.2.3").signed);
        assert!(path.exists());
        let sig = signature(key, 1, b'A').unwrap();
        assert!(marks.read(format!("133;A;sig={sig}").as_bytes()).signed);
        assert!(!path.exists());

        let (unread, path) = Marks::issue(dir.path()).unwrap();
        drop(unread);
        assert!(!path.exists());
    }
}
