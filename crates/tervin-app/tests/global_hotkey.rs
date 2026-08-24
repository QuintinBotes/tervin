//! The global hotkey, across the boundary it has to cross.
//!
//! The chord is chosen in the browser and registered by the operating system, so one
//! string is written by `ui/src/lib/keymap.ts` and parsed by `global-hotkey`. Nothing in
//! either language can see the other, and a key name that TypeScript is happy to emit
//! and the parser has never heard of produces a hotkey that is stored, shown as set, and
//! silently absent — precisely the failure the honesty rule is about.
//!
//! So this reads the table out of `keymap.ts` itself and puts every accelerator it can
//! produce through the parser that will register it. Deliberately the real parser, not a
//! reimplementation of its grammar: the question is what the host accepts, and only the
//! host can answer it.
//!
//! What it does not cover, said plainly: registration. Taking a chord needs a window
//! server and a login session, so nothing here presses a key or observes a window.
//! `docs/MANUAL-TEST.md` §9f is that half.

use tervin_app::hotkey::{chosen, to_shortcut, HOTKEY_KEY};

fn keymap_source() -> (std::path::PathBuf, String) {
    // CARGO_MANIFEST_DIR is crates/tervin-app; the UI is two levels up.
    let path = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../ui/src/lib/keymap.ts")
        .canonicalize()
        .unwrap_or_else(|e| panic!("ui/src/lib/keymap.ts could not be resolved: {e}"));
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()));
    (path, text)
}

/// The body of a braced declaration, from `after` to the line that closes it.
fn block_after<'a>(source: &'a str, after: &str) -> &'a str {
    let start = source
        .find(after)
        .unwrap_or_else(|| panic!("keymap.ts no longer contains {after:?}"))
        + after.len();
    let rest = &source[start..];
    let end = rest
        .find("\n};")
        .unwrap_or_else(|| panic!("the block after {after:?} is not closed by a brace"));
    &rest[..end]
}

/// Every `code` name `keymap.ts` can put in an accelerator.
///
/// The named keys come from `CHORD_KEY_BY_CODE`'s own left-hand side, which is what
/// `ACCELERATOR_BY_KEY` inverts; letters, digits and function keys are derived there and
/// are derived here the same way, with `MAX_FUNCTION_KEY` read out of the file rather
/// than repeated, so raising the bound there fails here instead of at a user's keyboard.
fn accelerator_keys(source: &str) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();

    for line in block_after(
        source,
        "const CHORD_KEY_BY_CODE: Record<string, string> = {",
    )
    .lines()
    {
        let line = line.trim();
        if line.is_empty() || line.starts_with("//") || line.starts_with('*') {
            continue;
        }
        let Some((name, _)) = line.split_once(':') else {
            continue;
        };
        let name = name.trim();
        if name.chars().all(|c| c.is_ascii_alphanumeric()) && !name.is_empty() {
            keys.push(name.to_string());
        }
    }

    for letter in 'A'..='Z' {
        keys.push(format!("Key{letter}"));
    }
    for digit in 0..=9 {
        keys.push(format!("Digit{digit}"));
    }
    let max = source
        .split_once("const MAX_FUNCTION_KEY = ")
        .map(|(_, rest)| rest)
        .and_then(|rest| rest.split(';').next())
        .and_then(|n| n.trim().parse::<u32>().ok())
        .unwrap_or_else(|| panic!("keymap.ts no longer declares MAX_FUNCTION_KEY as a number"));
    for n in 1..=max {
        keys.push(format!("F{n}"));
    }

    keys
}

/// The modifier tokens `toAccelerator` writes, taken from the function that writes them.
fn modifier_tokens(source: &str) -> Vec<String> {
    let start = source
        .find("export function toAccelerator")
        .unwrap_or_else(|| panic!("keymap.ts no longer exports toAccelerator"));
    let body = &source[start..];
    let end = body
        .find("\n}\n")
        .unwrap_or_else(|| panic!("toAccelerator's body is not closed"));

    let mut tokens = Vec::new();
    for piece in body[..end].split("parts.push(\"").skip(1) {
        if let Some((token, _)) = piece.split_once('"') {
            tokens.push(token.to_string());
        }
    }
    tokens
}

#[test]
fn every_accelerator_the_recorder_can_produce_parses_on_the_host() {
    let (path, source) = keymap_source();
    let keys = accelerator_keys(&source);
    let modifiers = modifier_tokens(&source);

    // Guards first: a scan that found nothing would make the loop below vacuous and
    // report success while parsing one accelerator, or none.
    assert!(
        keys.len() > 50,
        "the key scan of {} is broken: it found {:?}",
        path.display(),
        keys
    );
    assert!(
        keys.iter().any(|k| k == "Escape") && keys.iter().any(|k| k == "ArrowUp"),
        "the key scan missed the named keys entirely: {keys:?}"
    );
    assert_eq!(
        modifiers,
        vec!["CommandOrControl", "Control", "Alt", "Shift"],
        "toAccelerator writes modifier tokens this test does not know about. Each one \
         has to be a token the host's parser reads, or every chord carrying it is stored \
         and never registered."
    );

    // Every subset of the modifiers, in the order `toAccelerator` emits them, against
    // every key. The empty subset is included: a chord with no modifier is refused by
    // `refusedAsGlobalHotkey` rather than by the parser, and a bound that only one side
    // holds is worth knowing about.
    for mask in 0..(1u32 << modifiers.len()) {
        let mut parts: Vec<&str> = Vec::new();
        for (i, token) in modifiers.iter().enumerate() {
            if mask & (1 << i) != 0 {
                parts.push(token);
            }
        }
        for key in &keys {
            let mut accelerator = parts.join("+");
            if !accelerator.is_empty() {
                accelerator.push('+');
            }
            accelerator.push_str(key);

            assert!(
                to_shortcut(&accelerator).is_ok(),
                "{accelerator} is an accelerator {} can produce and the host cannot \
                 parse. A chord like this is stored, shown as set, and never registered.",
                path.display()
            );
        }
    }
}

#[test]
fn a_fresh_workspace_registers_no_hotkey() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    // A real database, opened the way the app opens it, because the claim is about what
    // a profile that has never been configured actually holds.
    let store = block_engine::Store::open(&dir.path().join("workspace.db")).expect("open");

    let stored = store.kv_get(HOTKEY_KEY).expect("reading the setting");
    assert_eq!(stored, None, "a fresh workspace has a hotkey stored");
    assert_eq!(
        chosen(stored),
        None,
        "a fresh workspace would register something at startup"
    );

    // What clearing the hotkey writes, since the settings table has no delete. It has to
    // read back as "no hotkey" or turning it off would leave startup parsing an empty
    // string and reporting a failure about a setting the user just removed.
    store.kv_set(HOTKEY_KEY, "").expect("clearing the setting");
    assert_eq!(
        chosen(store.kv_get(HOTKEY_KEY).expect("reading the setting")),
        None
    );
}
