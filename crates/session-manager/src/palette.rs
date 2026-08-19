//! The sixteen ANSI colours, read out of the terminal the user already has.
//!
//! Tervin ships fifteen palettes and, until this module, read none of the user's — so
//! somebody arriving with a tuned terminal had to find the nearest match by eye, and
//! would not find it. `themes.ts` is the argument for why that is worse than it sounds:
//! oh-my-zsh, powerlevel10k, starship and spaceship all draw themselves out of the ANSI
//! palette, so **the palette is the user's prompt**. A kphoen prompt is `$fg[red]`,
//! `$fg[magenta]`, `$fg[blue]` and `$fg[green]`; move it onto sixteen colours that are
//! not theirs and their prompt is wrong however good the chrome looks.
//!
//! This is the carriage half. [`TerminalProfile::theme_id`](crate::TerminalProfile)
//! already says where the line is: theme *validation* is in the UI, where the registry
//! and the contrast report live, and theme *carriage* is here. Nothing in this module
//! changes what is on screen. It reads four files and reports what is in them; the
//! caller turns a palette into a theme, and the user chooses it or does not.
//!
//! ## The colour space is where this could quietly lie
//!
//! A palette iTerm2 holds in Display P3 is not the same colour as the sRGB hex a Tervin
//! theme stores, and rendering the numbers unchanged would put a colour on screen that
//! is *not* the one the user tuned while telling them it is. So the rule is narrow:
//! **convert only from sRGB.** A file that names another colour space is refused with
//! the space quoted from the file, and a file that names none says so in a note rather
//! than promising exactness it cannot have. Ghostty's and Alacritty's colours are hex
//! digits, which are sRGB by definition and carry no such question.
//!
//! ## What is read
//!
//! - **iTerm2** — `~/Library/Preferences/com.googlecode.iterm2.plist`, the default
//!   profile's `Ansi 0 Color` … `Ansi 15 Color`.
//! - **Ghostty** — `palette = 0=#1d1f21` lines in its config file.
//! - **Alacritty** — `colors.normal` and `colors.bright` in `alacritty.toml`.
//!
//! ## What is not, said here rather than left to be discovered
//!
//! **Terminal.app's preferences are named and not read.** Its plist stores each colour
//! as an archived `NSColor` object rather than as three numbers, and the file carries
//! every profile and window arrangement on the machine — while the default profile on
//! most machines sets no ANSI colours at all, so a survey row would nearly always
//! refuse with "fewer than sixteen". A machine that has the file gets a
//! [`PaletteOutcome::Refused`] pointing at the route that does work: a profile exported
//! from Terminal.app is one profile in the same archived-NSColor format, and
//! [`read_terminal_file`] reads the sixteen colours out of it. The colour-space rule
//! above holds there too, with one case of its own: Terminal.app's stock profiles store
//! their colours in *device RGB*, which names no absolute colour space at all, so those
//! are read as sRGB with a note — the same answer an iTerm2 profile that names no space
//! gets — where Apple's Generic RGB, a named space that is not sRGB, is refused exactly
//! as Display P3 is.
//!
//! **Only the sixteen.** A terminal also stores a background, a foreground and a cursor
//! colour, and none of the three is read here. A Tervin theme's chrome is fourteen
//! surface tokens with no equivalent anywhere in these files — there is no
//! `--tervin-raised` in an `alacritty.toml` — so a theme built half from the user's
//! terminal and half from guesses would be legible by luck. The palette is the half that
//! decides whether a prompt survives the move, and it is the half this reads; the theme
//! carrying it says on itself that the rest is Tervin's.
//!
//! **`XDG_CONFIG_HOME` is not consulted**, for the reason [`palettes_in`] takes a home
//! directory rather than reading the environment: an environment variable is
//! process-wide, and a survey that a test cannot point somewhere disposable is a survey
//! that has to be run against the machine it is testing. A user who has moved their
//! config directory gets no palette offered rather than a wrong one.
//!
//! **No file is followed out of itself.** Ghostty's `config-file`, Ghostty's `theme`,
//! and Alacritty's `import` all put the sixteen colours in another file; each is
//! reported by name when it is there, so an incomplete palette arrives with the reason
//! it is incomplete rather than as a shorter list.

use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::path::{Path, PathBuf};

/// The most of one configuration file this will read.
///
/// An iTerm2 preferences file is the outlier: it carries every profile, window
/// arrangement and saved search the application has accumulated, so it is measured in
/// megabytes where the other two are measured in kilobytes. Four is far beyond any of
/// them and exists so that a file which is not a configuration file — a log somebody
/// redirected, a truncated write — costs a refusal rather than the memory it happens to
/// be.
const MAX_CONFIG_BYTES: u64 = 4 << 20;

/// iTerm2's preferences, relative to the home directory.
const ITERM2_PREFS: &str = "Library/Preferences/com.googlecode.iterm2.plist";

/// Terminal.app's preferences. Checked for existence and never parsed; see the module
/// doc and [`TERMINAL_APP_REASON`].
const TERMINAL_APP_PREFS: &str = "Library/Preferences/com.apple.Terminal.plist";

/// The key iTerm2 stores its profiles under. Its own name for a profile is a bookmark,
/// and the file still says so.
const ITERM2_PROFILES: &str = "New Bookmarks";

/// The colour space Tervin can take a palette from, spelled as iTerm2 spells it.
const SRGB: &str = "sRGB";

/// Why Terminal.app's preferences are listed and not imported.
///
/// A sentence rather than an absence, because "Tervin did not offer Terminal.app" and
/// "Tervin found nothing in Terminal.app" look identical on a screen and only one of
/// them is true. It names what the user can do instead, which the honesty rule requires
/// of anything that reports something as unsupported — and what to do instead is a real
/// route now: [`read_terminal_file`] decodes the archived NSColor objects, so the only
/// thing this refusal is about is the preferences file itself, which carries every
/// profile and window arrangement on the machine while its default profile usually sets
/// no ANSI colours at all.
const TERMINAL_APP_REASON: &str = "Terminal.app keeps its colours as archived NSColor \
     objects inside a preferences file that carries every profile on this machine, and \
     the default profile usually sets no ANSI colours at all, so Tervin did not read \
     it. Export the profile from Terminal.app (Shell \u{2192} Export Settings\u{2026}) \
     and import the .terminal file in the theme editor, which reads the sixteen \
     colours out of it.";

/// The eight colour names Alacritty uses in both of its palette tables, in ANSI order.
const ALACRITTY_NAMES: [&str; 8] = [
    "black", "red", "green", "yellow", "blue", "magenta", "cyan", "white",
];

/// Which terminal a palette was read from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaletteSource {
    Iterm2,
    Ghostty,
    Alacritty,
    /// Found and not read. See [`TERMINAL_APP_REASON`].
    TerminalApp,
}

impl PaletteSource {
    /// The application's own spelling of its name, for a row that names its source.
    pub fn display_name(self) -> &'static str {
        match self {
            Self::Iterm2 => "iTerm2",
            Self::Ghostty => "Ghostty",
            Self::Alacritty => "Alacritty",
            Self::TerminalApp => "Terminal.app",
        }
    }
}

/// One terminal's configuration, as read.
///
/// A source that is not on this machine produces nothing at all rather than an entry
/// with an empty palette in it — the same rule the onboarding survey is shaped around,
/// for the same reason: there is no shape here an interface could use to draw a row
/// saying a terminal has no colours.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PaletteImport {
    pub source: PaletteSource,
    /// The application's own name for itself, so a row and an imported theme are named
    /// in the user's vocabulary rather than in the tag above. Carried rather than left
    /// to be re-spelled on the other side of the boundary: "iTerm2" is a spelling with
    /// two capitals in the middle of it, and two copies of it would eventually disagree.
    pub display_name: String,
    /// The file this was read from, abbreviated for display.
    pub path: String,
    /// The profile inside that file, when the format has profiles in it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    pub outcome: PaletteOutcome,
}

/// What the file yielded: sixteen colours, or the reason there are not sixteen.
///
/// There is deliberately no third variant carrying a partial palette. Fifteen colours
/// out of sixteen is not a palette — the terminal draws the sixteenth out of whatever
/// theme is underneath, which is a colour from no terminal the user has ever used — and
/// `describeThemeProblem` in `themes.ts` refuses a theme missing one for exactly that
/// reason. A shape that could carry fifteen would be a shape that could carry that bug
/// across the boundary.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
#[allow(
    clippy::large_enum_variant,
    reason = "The large variant is the sixteen colours and the small one is a sentence, \
              so the difference is the feature. Boxing would put an allocation and a \
              dereference behind the field every reader touches, to save stack on a \
              value that exists at most once per terminal on the machine."
)]
pub enum PaletteOutcome {
    /// The sixteen, as `#rrggbb`, in ANSI order: eight normal, then eight bright.
    Read {
        colors: [String; 16],
        /// Anything the user needs to know about what was read, in the order it was
        /// found. A palette that arrives with a note is still exactly the numbers in
        /// the file; the note is about what those numbers do or do not promise.
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        notes: Vec<String>,
    },
    /// The file is there and Tervin will not offer what is in it. The reason is the
    /// whole of the value, because it is the only thing the user gets.
    Refused { reason: String },
}

/// Every palette Tervin can see under one home directory.
///
/// Takes the home rather than reading `dirs::home_dir` for the reason the onboarding
/// survey does: a test that had to point this at a throwaway directory would otherwise
/// have to set `$HOME`, which every other thread in the test binary would see.
pub fn palettes_in(home: &Path) -> Vec<PaletteImport> {
    let mut out = Vec::new();

    out.extend(read_iterm2(&home.join(ITERM2_PREFS)));
    out.extend(first_readable(&ghostty_paths(home), read_ghostty));
    out.extend(first_readable(&alacritty_paths(home), read_alacritty));
    out.extend(terminal_app(&home.join(TERMINAL_APP_PREFS)));

    out
}

/// Where Ghostty keeps its config, in the order it is looked for.
///
/// Two locations because Ghostty itself has two on macOS: the XDG-style one, which is
/// what a config kept in a dotfiles repository uses, and the application-support one it
/// writes for itself. The first that yields anything wins, so a user with both gets the
/// one they edit.
fn ghostty_paths(home: &Path) -> Vec<PathBuf> {
    vec![
        home.join(".config").join("ghostty").join("config"),
        home.join("Library")
            .join("Application Support")
            .join("com.mitchellh.ghostty")
            .join("config"),
    ]
}

/// Where Alacritty keeps its config, in the order it is looked for.
///
/// The `.toml` files only. Alacritty's YAML configuration was replaced by TOML in
/// 0.13 and this does not read the old form; a machine that still has one gets no
/// Alacritty row rather than a row built by guessing at a format Tervin has no parser
/// for.
fn alacritty_paths(home: &Path) -> Vec<PathBuf> {
    vec![
        home.join(".config")
            .join("alacritty")
            .join("alacritty.toml"),
        home.join(".alacritty.toml"),
    ]
}

fn first_readable(
    paths: &[PathBuf],
    read: fn(&Path) -> Option<PaletteImport>,
) -> Option<PaletteImport> {
    paths.iter().find_map(|p| read(p))
}

/// Terminal.app's preferences: found, named, and not read. [`read_terminal_file`] is
/// the route that works, and the reason says so.
fn terminal_app(path: &Path) -> Option<PaletteImport> {
    path.is_file().then(|| PaletteImport {
        source: PaletteSource::TerminalApp,
        display_name: PaletteSource::TerminalApp.display_name().to_string(),
        path: tervin_core::paths::abbreviate(path),
        profile: None,
        outcome: PaletteOutcome::Refused {
            reason: TERMINAL_APP_REASON.to_string(),
        },
    })
}

/// The sixteen keys a Terminal.app profile stores its ANSI colours under, in ANSI
/// order: eight normal, then eight bright, matching every other reader in this module.
const TERMINAL_APP_ANSI_KEYS: [&str; 16] = [
    "ANSIBlackColor",
    "ANSIRedColor",
    "ANSIGreenColor",
    "ANSIYellowColor",
    "ANSIBlueColor",
    "ANSIMagentaColor",
    "ANSICyanColor",
    "ANSIWhiteColor",
    "ANSIBrightBlackColor",
    "ANSIBrightRedColor",
    "ANSIBrightGreenColor",
    "ANSIBrightYellowColor",
    "ANSIBrightBlueColor",
    "ANSIBrightMagentaColor",
    "ANSIBrightCyanColor",
    "ANSIBrightWhiteColor",
];

/// Read the palette out of a `.terminal` file — one profile, exported from Terminal.app
/// with Shell → Export Settings….
///
/// Unlike the three survey readers this always answers: the caller hands it a file the
/// user chose in a dialog, so "not there" is not a terminal they do not use, it is a
/// path that stopped existing between the dialog and the read — a thing to say, not to
/// skip.
///
/// Each colour is an `NSColor` archived with `NSKeyedArchiver`, and the colour-space
/// rule is the module's, applied to the three forms Terminal.app actually writes:
///
/// - **Explicit sRGB** (a custom colour space naming sRGB) imports exactly.
/// - **Device RGB** — what every stock profile on a current macOS uses — names no
///   absolute colour space at all: the components are whatever the display makes of
///   them. Read as sRGB with a note, the same answer an iTerm2 profile that names no
///   space gets, because on a colour-managed macOS unmanaged content is treated as
///   sRGB and that is what was on screen.
/// - **Apple's Generic RGB** (`NSCalibratedRGBColorSpace`) *is* a named space, with a
///   1.8 gamma sRGB does not have, so it is refused by name exactly as Display P3 is:
///   converting it takes colour management Tervin does not do.
///
/// A catalog colour — `textColor`, one of the dynamic colours that change with the
/// system appearance — is refused by its own name: it is two colours wearing one name,
/// and importing either would freeze an appearance the user did not choose.
pub fn read_terminal_file(path: &Path) -> PaletteImport {
    let refuse = |reason: String| refused(PaletteSource::TerminalApp, path, reason);

    let bytes = match read_capped(path) {
        FileRead::Absent => {
            return refuse(format!(
                "{} is not there to read. Nothing was imported.",
                tervin_core::paths::abbreviate(path)
            ))
        }
        FileRead::Problem(reason) => return refuse(reason),
        FileRead::Bytes(bytes) => bytes,
    };

    // Terminal.app exports XML, but `plist` reads the binary form too — a file that has
    // been through a tool that rewrote it is still the same profile.
    let root = match plist::Value::from_reader(Cursor::new(bytes)) {
        Ok(value) => value,
        Err(e) => {
            return refuse(format!(
                "{} could not be read as a property list: {e}. A .terminal file is one \
                 profile exported from Terminal.app with Shell \u{2192} Export \
                 Settings\u{2026}. Nothing was imported.",
                tervin_core::paths::abbreviate(path)
            ))
        }
    };
    let Some(profile) = root.as_dictionary() else {
        return refuse(
            "This file is a property list but not a profile: a .terminal file is one \
             dictionary of settings, and this is not a dictionary. Nothing was imported."
                .to_string(),
        );
    };

    let name = profile
        .get("name")
        .and_then(plist::Value::as_string)
        .map(str::to_string);

    let mut slots: [Option<String>; 16] = std::array::from_fn(|_| None);
    let mut device_rgb = false;
    for (slot, key) in slots.iter_mut().zip(TERMINAL_APP_ANSI_KEYS) {
        let Some(data) = profile.get(key).and_then(as_data) else {
            // The same shape as iTerm2's missing-colour refusal, with the reason this
            // one is common said out loud: Terminal.app leaves a colour the user never
            // touched out of the file entirely and draws it from its own defaults,
            // which this file does not carry.
            return refuse(format!(
                "This profile does not set `{key}`, so it has fewer than sixteen ANSI \
                 colours and none were imported. Terminal.app draws an unset colour \
                 from its own defaults, which are not in this file; a palette missing \
                 one colour leaves the terminal drawing that one from a theme that is \
                 not yours."
            ));
        };
        match archived_nscolor(data) {
            Ok(ArchivedColor::Srgb(channels)) => *slot = Some(hex(channels)),
            Ok(ArchivedColor::DeviceRgb(channels)) => {
                device_rgb = true;
                *slot = Some(hex(channels));
            }
            Err(reason) => return refuse(format!("Terminal.app's `{key}` {reason}")),
        }
    }

    let mut notes = Vec::new();
    if device_rgb {
        notes.push(
            "This profile stores its colours in the display's own colour space (device \
             RGB) rather than naming one, so they were read as sRGB — which is how an \
             unmanaged colour is shown on a modern Mac. If your display profile is not \
             sRGB they will be close rather than exact."
                .to_string(),
        );
    }

    let outcome = match all_sixteen(slots) {
        Ok(colors) => PaletteOutcome::Read { colors, notes },
        // Unreachable — the loop above returns at the first empty slot — and spelled as
        // a sentence rather than unwrapped because this crate forbids an unwrap in a
        // release build.
        Err(index) => PaletteOutcome::Refused {
            reason: format!("Tervin read no colour for ANSI {index}."),
        },
    };

    PaletteImport {
        source: PaletteSource::TerminalApp,
        display_name: PaletteSource::TerminalApp.display_name().to_string(),
        path: tervin_core::paths::abbreviate(path),
        profile: name,
        outcome,
    }
}

/// One decoded `NSColor`, in the only two forms this module will turn into hex.
///
/// Everything else — a named non-sRGB space, a catalog colour, a translucent one — is
/// an `Err` carrying the sentence, because each of those is a colour Tervin would have
/// to alter to import, and an altered colour presented as the user's is the lie this
/// module exists to not tell.
enum ArchivedColor {
    /// Explicitly sRGB: exact.
    Srgb([f64; 3]),
    /// Device RGB: no absolute space named. The caller notes the reading.
    DeviceRgb([f64; 3]),
}

/// The `NSColorSpace` integers `NSColor` archives itself with. Not public API, but
/// stable since the format is what every `.terminal` file ever exported is written in;
/// the fixtures were produced by the real `NSKeyedArchiver` on macOS 15 and pin it.
mod nscolorspace {
    pub const CALIBRATED_RGB: u64 = 1;
    pub const DEVICE_RGB: u64 = 2;
    pub const CALIBRATED_WHITE: u64 = 3;
    pub const DEVICE_WHITE: u64 = 4;
    pub const DEVICE_CMYK: u64 = 5;
    pub const CATALOG: u64 = 6;
}

/// Decode one archived `NSColor` out of the bytes a Terminal.app profile stores.
///
/// An `NSKeyedArchiver` archive is a small plist: `$objects` is a flat array, `$top`
/// points at the root by index, and references between objects are `Uid`s into the
/// array. The colour object carries `NSColorSpace` (an integer naming the legacy
/// space), `NSRGB` (NUL-terminated ASCII components), and — when the colour was made
/// in a real colour space — `NSCustomColorSpace` pointing at an `NSColorSpace` object
/// plus `NSComponents` holding the components in *that* space. The `NSRGB` beside a
/// custom space is a converted fallback for old readers, and reading it would be
/// importing a conversion while claiming exactness, so the custom form reads
/// `NSComponents` only.
fn archived_nscolor(data: &[u8]) -> Result<ArchivedColor, String> {
    let archive = plist::Value::from_reader(Cursor::new(data))
        .map_err(|e| format!("is not an archived colour Tervin can read ({e})."))?;
    let archive = archive
        .as_dictionary()
        .ok_or("is not an archived colour Tervin can read.")?;
    let objects = archive
        .get("$objects")
        .and_then(plist::Value::as_array)
        .ok_or("is not an NSKeyedArchiver archive, so no colour was read from it.")?;

    let deref = |value: &plist::Value| -> Option<usize> {
        match value {
            plist::Value::Uid(uid) => Some(uid.get() as usize),
            _ => None,
        }
    };

    let root = archive
        .get("$top")
        .and_then(plist::Value::as_dictionary)
        .and_then(|top| top.get("root"))
        .and_then(deref)
        .and_then(|index| objects.get(index))
        .and_then(plist::Value::as_dictionary)
        .ok_or("holds no colour object where the archive says one is.")?;

    // A string an object refers to by Uid — the catalog names live this way.
    let string_object = |key: &str| -> Option<String> {
        root.get(key)
            .and_then(deref)
            .and_then(|index| objects.get(index))
            .and_then(plist::Value::as_string)
            .map(str::to_string)
    };

    let space = root
        .get("NSColorSpace")
        .and_then(plist::Value::as_unsigned_integer)
        .ok_or("names no colour space at all, so Tervin cannot say what its numbers mean.")?;

    if space == nscolorspace::CATALOG {
        let catalog = string_object("NSCatalogName").unwrap_or_else(|| "unknown".to_string());
        let name = string_object("NSColorName").unwrap_or_else(|| "unnamed".to_string());
        return Err(format!(
            "is the dynamic colour \"{name}\" from the {catalog} catalog, which is a \
             different colour in light and dark appearance. Tervin did not import it \
             rather than freeze one of the two and call it yours; pick a fixed colour \
             in Terminal.app, or enter one by hand in the theme editor."
        ));
    }

    // The custom-space form: the true components live in NSComponents, in the space the
    // NSCustomColorSpace object names.
    if let Some(custom) = root
        .get("NSCustomColorSpace")
        .and_then(deref)
        .and_then(|index| objects.get(index))
        .and_then(plist::Value::as_dictionary)
    {
        // AppKit has written the id under both names across releases; the value
        // vocabulary is the same. 7 is sRGB — pinned by a fixture the real archiver
        // wrote — and the other ids here were observed the same way.
        let id = ["NSID", "NSSpaceID"]
            .iter()
            .find_map(|key| custom.get(key).and_then(plist::Value::as_unsigned_integer));
        return match id {
            Some(7) => Ok(ArchivedColor::Srgb(rgb_components(root, "NSComponents")?)),
            other => {
                let named = match other {
                    Some(8) => "Adobe RGB (1998)".to_string(),
                    Some(12) => "Display P3".to_string(),
                    Some(14) => "extended sRGB".to_string(),
                    Some(id) => format!("a colour space Tervin does not know (id {id})"),
                    None => "a colour space the file does not name".to_string(),
                };
                Err(format!(
                    "is stored in {named}. Tervin's themes are sRGB, and converting \
                     between colour spaces takes colour management Tervin does not do — \
                     so it was not imported rather than imported as a different colour. \
                     It can be entered by hand in the theme editor."
                ))
            }
        };
    }

    match space {
        nscolorspace::DEVICE_RGB => Ok(ArchivedColor::DeviceRgb(rgb_components(root, "NSRGB")?)),
        nscolorspace::CALIBRATED_RGB => Err(
            "is stored in NSCalibratedRGBColorSpace — Apple's Generic RGB, whose 1.8 \
             gamma sRGB does not have. Tervin's themes are sRGB, and converting between \
             colour spaces takes colour management Tervin does not do — so it was not \
             imported rather than imported as a different colour. It can be entered by \
             hand in the theme editor."
                .to_string(),
        ),
        nscolorspace::CALIBRATED_WHITE | nscolorspace::DEVICE_WHITE => Err(
            "is a greyscale colour, and turning one grey number into three sRGB \
             channels is a conversion Tervin does not do. It can be entered by hand in \
             the theme editor."
                .to_string(),
        ),
        nscolorspace::DEVICE_CMYK => Err(
            "is a CMYK colour, and converting CMYK to sRGB takes colour management \
             Tervin does not do. It can be entered by hand in the theme editor."
                .to_string(),
        ),
        other => Err(format!(
            "names a colour space Tervin does not know (NSColorSpace {other}), so \
             Tervin cannot say what its numbers mean and did not import it."
        )),
    }
}

/// Three channels out of an `NSColor`'s ASCII component field.
///
/// The field is `"0.8 0.4 0.2"` with an optional fourth alpha component and a
/// trailing NUL. Alpha other than 1 is refused rather than dropped: a Tervin theme has
/// no transparency, and a translucent colour flattened onto an unknown background is a
/// colour the user has never seen.
fn rgb_components(root: &plist::Dictionary, key: &str) -> Result<[f64; 3], String> {
    let data = root.get(key).and_then(as_data).ok_or_else(|| {
        format!("carries no `{key}` components, so it is not a colour Tervin can read.")
    })?;
    let text = std::str::from_utf8(data)
        .map_err(|_| format!("has `{key}` components that are not text."))?
        .trim_end_matches('\0');

    let mut values = Vec::with_capacity(4);
    for part in text.split_ascii_whitespace() {
        let value: f64 = part
            .parse()
            .map_err(|_| format!("has a component Tervin cannot read as a number: `{part}`."))?;
        values.push(value);
    }
    let channels: [f64; 3] = match values.as_slice() {
        [r, g, b] => [*r, *g, *b],
        // Alpha exactly 1 is an opaque colour that happens to say so.
        [r, g, b, a] if *a == 1.0 => [*r, *g, *b],
        [_, _, _, a] => {
            return Err(format!(
                "has an alpha of {a}. A Tervin theme has no transparency, so a \
                 translucent colour was not imported rather than flattened onto a \
                 background you have not chosen."
            ))
        }
        other => {
            return Err(format!(
                "has {} components where an RGB colour has three.",
                other.len()
            ))
        }
    };
    for value in channels {
        if !(0.0..=1.0).contains(&value) {
            // The same refusal iTerm2's extended-sRGB components get, for the same
            // reason: clamping hands back a colour the user has never seen.
            return Err(format!(
                "has a component of {value} — outside the 0 to 1 range, so the colour \
                 is outside sRGB. Tervin did not import it rather than clamp it to a \
                 colour you have not chosen."
            ));
        }
    }
    Ok(channels)
}

/// `plist::Value::as_data`, spelled here because the crate exposes the variant and not
/// the accessor in the version this workspace pins.
fn as_data(value: &plist::Value) -> Option<&[u8]> {
    match value {
        plist::Value::Data(data) => Some(data.as_slice()),
        _ => None,
    }
}

/// Read the palette out of iTerm2's preferences.
///
/// The **default** profile, which is the one iTerm2 opens with and so the one whose
/// colours the user is looking at. A file with more than one profile in it says so in a
/// note; a palette from another profile is not offered, because a picker holding one
/// entry per profile would be a list of a person's whole iTerm2 setup on a screen whose
/// job is to carry one palette across.
pub fn read_iterm2(path: &Path) -> Option<PaletteImport> {
    let bytes = match read_capped(path) {
        FileRead::Absent => return None,
        FileRead::Problem(reason) => return Some(refused(PaletteSource::Iterm2, path, reason)),
        FileRead::Bytes(bytes) => bytes,
    };

    // Read from memory rather than by path so the size cap above is the only read of
    // the file that happens. `plist` handles both the binary form macOS actually keeps
    // on disk and the XML form a user may have converted it to.
    let root = match plist::Value::from_reader(Cursor::new(bytes)) {
        Ok(value) => value,
        Err(e) => {
            return Some(refused(
                PaletteSource::Iterm2,
                path,
                format!(
                    "iTerm2's preferences could not be read: {e}. Nothing was taken from them."
                ),
            ))
        }
    };

    let Some(root) = root.as_dictionary() else {
        return Some(refused(
            PaletteSource::Iterm2,
            path,
            "iTerm2's preferences are not a property list dictionary, so no profile \
             could be found in them."
                .to_string(),
        ));
    };

    let profiles = root
        .get(ITERM2_PROFILES)
        .and_then(plist::Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default();

    // iTerm2 names its default profile by GUID rather than by position, and the array is
    // in whatever order the file was written in — so the first entry is not the default
    // and a reader that assumed it was would import the palette of a profile the user
    // may never open.
    let default_guid = root
        .get("Default Bookmark Guid")
        .and_then(plist::Value::as_string);
    let chosen = default_guid
        .and_then(|guid| {
            profiles
                .iter()
                .find(|p| string_at(p, "Guid").as_deref() == Some(guid))
        })
        .or_else(|| profiles.first());

    let Some(profile) = chosen.and_then(plist::Value::as_dictionary) else {
        return Some(refused(
            PaletteSource::Iterm2,
            path,
            "iTerm2's preferences hold no profile, so there is no palette in them to \
             read."
                .to_string(),
        ));
    };

    let name = profile
        .get("Name")
        .and_then(plist::Value::as_string)
        .map(str::to_string);

    let outcome = match iterm2_palette(profile) {
        Ok((colors, mut notes)) => {
            if profiles.len() > 1 {
                // Named rather than counted, and only when there is something to say:
                // a user with a "Work" profile would otherwise have no way to know why
                // the colours they were offered are the ones from "Default".
                notes.push(
                    "iTerm2 has other profiles in this file. This is the one it opens \
                     by default; a palette from another profile can be entered by hand \
                     in the theme editor."
                        .to_string(),
                );
            }
            PaletteOutcome::Read { colors, notes }
        }
        Err(reason) => PaletteOutcome::Refused { reason },
    };

    Some(PaletteImport {
        source: PaletteSource::Iterm2,
        display_name: PaletteSource::Iterm2.display_name().to_string(),
        path: tervin_core::paths::abbreviate(path),
        profile: name,
        outcome,
    })
}

/// The sixteen colours of one iTerm2 profile, or the reason there are not sixteen.
///
/// Each colour is a dictionary of three floating-point components in the range 0 to 1,
/// plus the name of the colour space they are in. The components become eight bits per
/// channel by rounding, which loses nothing anyone can see: the terminal renders eight
/// bits per channel, so a hex value is the colour that was on screen rather than an
/// approximation of it.
fn iterm2_palette(profile: &plist::Dictionary) -> Result<([String; 16], Vec<String>), String> {
    let mut slots: [Option<String>; 16] = std::array::from_fn(|_| None);
    let mut notes = Vec::new();
    let mut unnamed_space = false;

    for (index, slot) in slots.iter_mut().enumerate() {
        let key = format!("Ansi {index} Color");
        let Some(color) = profile.get(&key).and_then(plist::Value::as_dictionary) else {
            return Err(format!(
                "This iTerm2 profile does not set `{key}`, so it has fewer than sixteen \
                 ANSI colours and none were imported. A palette missing one colour \
                 leaves the terminal drawing that one from a theme that is not yours."
            ));
        };

        match color.get("Color Space").and_then(plist::Value::as_string) {
            Some(space) if space.eq_ignore_ascii_case(SRGB) => {}
            Some(space) => {
                return Err(format!(
                    "iTerm2 stores this palette in the {space:?} colour space. Tervin's \
                     themes are sRGB, and converting between colour spaces takes colour \
                     management Tervin does not do — so these colours were not imported \
                     rather than imported as different colours. A palette iTerm2 keeps \
                     in sRGB imports exactly; any other can be entered by hand in the \
                     theme editor."
                ));
            }
            // Older profiles carry no colour space at all. The numbers are read as sRGB
            // and the note says so, which is the difference between offering a palette
            // and claiming it is the same colour.
            None => unnamed_space = true,
        }

        let mut channels = [0f64; 3];
        for (channel, key) in
            channels
                .iter_mut()
                .zip(["Red Component", "Green Component", "Blue Component"])
        {
            let Some(value) = color.get(key).and_then(number) else {
                return Err(format!(
                    "iTerm2's `Ansi {index} Color` has no `{key}`, so it is not a colour \
                     Tervin can read and nothing was imported."
                ));
            };
            if !(0.0..=1.0).contains(&value) {
                // Extended sRGB, which a wide-gamut display produces: the numbers say
                // sRGB and describe a colour outside it. Clamping would hand back a
                // colour the user has never seen while calling it theirs.
                return Err(format!(
                    "iTerm2's `Ansi {index} Color` has a {key} of {value} — outside the \
                     0 to 1 range, so the colour is outside sRGB even though the file \
                     names sRGB. Tervin did not import it rather than clamp it to a \
                     colour you have not chosen."
                ));
            }
            *channel = value;
        }

        *slot = Some(hex(channels));
    }

    if unnamed_space {
        notes.push(
            "This iTerm2 profile does not say which colour space its colours are in, so \
             they were read as sRGB. If iTerm2 was showing them in another space they \
             will be close rather than exact."
                .to_string(),
        );
    }

    // The loop fills every slot or returns, so this cannot be short; it is spelled as a
    // sentence rather than as an unwrap because this crate forbids one in a release
    // build, and a sentence is what the user would need if it ever were.
    all_sixteen(slots)
        .map(|colors| (colors, notes))
        .map_err(|index| format!("Tervin read no colour for ANSI {index}."))
}

/// Read the palette out of a Ghostty config file.
///
/// The format is one `key = value` per line, comments are whole lines starting with
/// `#`, and there are no inline comments — which is not an omission here but the
/// format's own rule, and it has to be: a colour *is* a `#`.
pub fn read_ghostty(path: &Path) -> Option<PaletteImport> {
    let text = match read_capped_text(path) {
        FileRead::Absent => return None,
        FileRead::Problem(reason) => return Some(refused(PaletteSource::Ghostty, path, reason)),
        FileRead::Bytes(text) => text,
    };

    let mut slots: [Option<String>; 16] = std::array::from_fn(|_| None);
    let mut unreadable: Option<String> = None;
    let mut above_sixteen = false;
    let mut theme: Option<String> = None;
    let mut includes = false;

    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let value = value.trim();
        match key.trim() {
            "palette" => {
                let Some((index, color)) = value.split_once('=') else {
                    unreadable.get_or_insert_with(|| format!("palette = {value}"));
                    continue;
                };
                match (index.trim().parse::<usize>(), hex_color(color.trim())) {
                    (Ok(i), Some(c)) if i < slots.len() => slots[i] = Some(c),
                    // 16 to 255 are the rest of the 256-colour cube. Real, and not part
                    // of a theme: a Tervin theme carries the sixteen a prompt is drawn
                    // from, so these are left where they are and said out loud below.
                    (Ok(_), Some(_)) => above_sixteen = true,
                    _ => {
                        unreadable.get_or_insert_with(|| format!("palette = {value}"));
                    }
                }
            }
            "theme" => theme = Some(value.to_string()),
            "config-file" => includes = true,
            _ => {}
        }
    }

    let mut notes = Vec::new();
    if above_sixteen {
        notes.push(
            "This configuration also sets colours above the first sixteen. A Tervin \
             theme carries the sixteen a prompt is drawn from, and the rest were left \
             alone."
                .to_string(),
        );
    }
    if let Some(theme) = &theme {
        notes.push(format!(
            "This configuration also names the theme `{theme}`. Tervin read the sixteen \
             `palette` lines in this file and did not read Ghostty's theme file."
        ));
    }
    if includes {
        notes.push(
            "This configuration includes another file with `config-file`, which Tervin \
             did not read."
                .to_string(),
        );
    }

    Some(finish(
        PaletteSource::Ghostty,
        path,
        slots,
        notes,
        unreadable.map(|line| format!("Tervin could not read the line `{line}`.")),
        |index| format!("this file sets no `palette = {index}=…` line"),
    ))
}

/// Read the palette out of an `alacritty.toml`.
///
/// Alacritty writes its colours as hex strings in two tables, `colors.normal` and
/// `colors.bright`, and accepts both `#1d1f21` and `0x1d1f21` for one. Both spellings
/// are read, because both are in real config files and neither is more correct than the
/// other.
pub fn read_alacritty(path: &Path) -> Option<PaletteImport> {
    let text = match read_capped_text(path) {
        FileRead::Absent => return None,
        FileRead::Problem(reason) => return Some(refused(PaletteSource::Alacritty, path, reason)),
        FileRead::Bytes(text) => text,
    };

    let config = match toml::from_str::<toml::Value>(&text) {
        Ok(value) => value,
        Err(e) => {
            return Some(refused(
                PaletteSource::Alacritty,
                path,
                format!("This file is not valid TOML: {e}. Nothing was taken from it."),
            ))
        }
    };

    let mut slots: [Option<String>; 16] = std::array::from_fn(|_| None);
    let mut unreadable: Option<String> = None;

    for (half, table) in ["normal", "bright"].into_iter().enumerate() {
        for (index, name) in ALACRITTY_NAMES.into_iter().enumerate() {
            let Some(value) = config
                .get("colors")
                .and_then(|c| c.get(table))
                .and_then(|t| t.get(name))
            else {
                continue;
            };
            match value.as_str().and_then(hex_color) {
                Some(color) => slots[half * ALACRITTY_NAMES.len() + index] = Some(color),
                None => {
                    unreadable.get_or_insert_with(|| format!("colors.{table}.{name} = {value}"));
                }
            }
        }
    }

    let mut notes = Vec::new();
    // `general.import` is where 0.13 and later put it; the bare key is where it was
    // before. Either one means the palette may live in a file this did not open, which
    // is usually the whole explanation for a config with no colours in it.
    if config.get("import").is_some()
        || config
            .get("general")
            .and_then(|g| g.get("import"))
            .is_some()
    {
        notes
            .push("This configuration imports other files, which Tervin did not read.".to_string());
    }

    Some(finish(
        PaletteSource::Alacritty,
        path,
        slots,
        notes,
        unreadable.map(|entry| format!("Tervin could not read `{entry}` as a colour.")),
        |index| {
            let (table, name) = alacritty_key(index);
            format!("this file sets no `colors.{table}.{name}`")
        },
    ))
}

/// Which of Alacritty's two tables an ANSI index lives in.
fn alacritty_key(index: usize) -> (&'static str, &'static str) {
    let table = if index < ALACRITTY_NAMES.len() {
        "normal"
    } else {
        "bright"
    };
    (
        table,
        // The remainder is always in range, so the fallback cannot be reached; it is
        // spelled out rather than unwrapped because this crate forbids an unwrap in a
        // release build, where a panic ends the window rather than the feature.
        ALACRITTY_NAMES
            .get(index % ALACRITTY_NAMES.len())
            .copied()
            .unwrap_or("black"),
    )
}

/// Turn sixteen filled-or-not slots into an import, with one sentence when they are not
/// all filled.
///
/// The shared half of the two text readers. Both can produce a partial palette for the
/// same reasons — the colours are in an imported file, or a line was written in a form
/// the reader does not know — and both owe the user the same answer: which colour is
/// missing, and what else in the file might explain it.
fn finish(
    source: PaletteSource,
    path: &Path,
    slots: [Option<String>; 16],
    notes: Vec<String>,
    unreadable: Option<String>,
    missing: impl Fn(usize) -> String,
) -> PaletteImport {
    let outcome = match all_sixteen(slots) {
        Ok(colors) => {
            let mut notes = notes;
            // A line that could not be read is a note rather than a refusal once the
            // sixteen are complete: something later in the file filled the slot, and
            // refusing a whole palette over a line that changed nothing would be
            // refusing on a technicality. It is still said, because a colour the user
            // wrote and Tervin did not understand is a thing they would want to know.
            notes.extend(unreadable);
            PaletteOutcome::Read { colors, notes }
        }
        Err(index) => {
            // Everything that might explain the gap, in one sentence and then the notes
            // that were already collected: an incomplete palette is nearly always a
            // theme or an import, and a bare "colour 9 is missing" would send someone
            // looking in the wrong file.
            let mut reason = format!(
                "{} has fewer than sixteen ANSI colours in it — {}, so nothing was \
                 imported. A palette missing one colour leaves the terminal drawing that \
                 one from a theme that is not yours.",
                source.display_name(),
                missing(index)
            );
            for note in unreadable.into_iter().chain(notes) {
                reason.push(' ');
                reason.push_str(&note);
            }
            PaletteOutcome::Refused { reason }
        }
    };

    PaletteImport {
        source,
        display_name: source.display_name().to_string(),
        path: tervin_core::paths::abbreviate(path),
        // Neither format read through here has profiles in it: a Ghostty config and an
        // `alacritty.toml` each describe one terminal. iTerm2 is the one that does, and
        // it builds its own import.
        profile: None,
        outcome,
    }
}

/// The sixteen, or the index of the first one that is not there.
fn all_sixteen(slots: [Option<String>; 16]) -> Result<[String; 16], usize> {
    match slots.iter().position(Option::is_none) {
        Some(index) => Err(index),
        // Nothing is defaulted: the check above is what makes this total.
        None => Ok(slots.map(Option::unwrap_or_default)),
    }
}

fn refused(source: PaletteSource, path: &Path, reason: String) -> PaletteImport {
    PaletteImport {
        source,
        display_name: source.display_name().to_string(),
        path: tervin_core::paths::abbreviate(path),
        profile: None,
        outcome: PaletteOutcome::Refused { reason },
    }
}

/// `#rrggbb`, from any of the spellings these config files use for one colour.
///
/// Six hex digits with an optional `#` or `0x`, and nothing else. Three-digit shorthand
/// and colour names are deliberately absent: neither appears in the two formats read
/// here, and accepting a name would mean shipping a colour table of Tervin's own and
/// calling the result the user's colour.
fn hex_color(text: &str) -> Option<String> {
    let digits = text
        .trim()
        .strip_prefix('#')
        .or_else(|| text.trim().strip_prefix("0x"))
        .or_else(|| text.trim().strip_prefix("0X"))
        .unwrap_or(text.trim());
    if digits.len() != 6 || !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(format!("#{}", digits.to_ascii_lowercase()))
}

/// Three components in the range 0 to 1 as `#rrggbb`.
fn hex(channels: [f64; 3]) -> String {
    let byte = |v: f64| (v * 255.0).round() as u8;
    format!(
        "#{:02x}{:02x}{:02x}",
        byte(channels[0]),
        byte(channels[1]),
        byte(channels[2])
    )
}

/// A plist number, however the file spells it.
///
/// iTerm2 writes `<real>`, but a component of exactly 0 or 1 has been seen written as an
/// integer, and a reader that only accepted reals would refuse a whole palette over a
/// pure black.
fn number(value: &plist::Value) -> Option<f64> {
    value
        .as_real()
        .or_else(|| value.as_signed_integer().map(|i| i as f64))
}

fn string_at(value: &plist::Value, key: &str) -> Option<String> {
    value
        .as_dictionary()?
        .get(key)?
        .as_string()
        .map(str::to_string)
}

/// What reading a file produced.
///
/// Three answers rather than two, because "not there" and "there and unreadable" are
/// different things to tell someone: the first is a terminal they do not use, and the
/// second is a file they would want to look at.
enum FileRead<T> {
    Absent,
    Bytes(T),
    Problem(String),
}

fn read_capped(path: &Path) -> FileRead<Vec<u8>> {
    let Ok(meta) = std::fs::metadata(path) else {
        return FileRead::Absent;
    };
    if !meta.is_file() {
        return FileRead::Absent;
    }
    if meta.len() > MAX_CONFIG_BYTES {
        return FileRead::Problem(format!(
            "{} is larger than Tervin will read as a configuration file, so nothing was \
             taken from it.",
            tervin_core::paths::abbreviate(path)
        ));
    }
    match std::fs::read(path) {
        Ok(bytes) => FileRead::Bytes(bytes),
        Err(e) => FileRead::Problem(format!(
            "{} could not be read: {e}. Nothing was taken from it.",
            tervin_core::paths::abbreviate(path)
        )),
    }
}

fn read_capped_text(path: &Path) -> FileRead<String> {
    match read_capped(path) {
        FileRead::Absent => FileRead::Absent,
        FileRead::Problem(reason) => FileRead::Problem(reason),
        FileRead::Bytes(bytes) => match String::from_utf8(bytes) {
            Ok(text) => FileRead::Bytes(text),
            Err(_) => FileRead::Problem(format!(
                "{} is not text Tervin can read, so nothing was taken from it.",
                tervin_core::paths::abbreviate(path)
            )),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_colour_is_read_from_every_spelling_a_config_file_uses() {
        assert_eq!(hex_color("#1D1F21").as_deref(), Some("#1d1f21"));
        assert_eq!(hex_color("0x1d1f21").as_deref(), Some("#1d1f21"));
        assert_eq!(hex_color(" 1d1f21 ").as_deref(), Some("#1d1f21"));
        // Refused rather than padded, guessed or named: each of these would put a
        // colour on screen that is not in the file.
        assert_eq!(hex_color("#abc"), None);
        assert_eq!(hex_color("red"), None);
        assert_eq!(hex_color("#1d1f2g"), None);
        assert_eq!(hex_color(""), None);
    }

    #[test]
    fn a_component_becomes_the_eight_bit_channel_a_terminal_renders() {
        // What iTerm2 has on disk for `#1d1f21`: the components came through a 32-bit
        // float, so they are the byte over 255 plus noise.
        assert_eq!(
            hex([
                0.11372549086809158,
                0.12156862765550613,
                0.12941177189350128
            ]),
            "#1d1f21"
        );
        // The same colour from a writer that rounded its own output to four places,
        // which several published colour presets do. This is the case that decides
        // between rounding and truncation: truncating gives `#1c1f20`, one shade off on
        // two channels of every colour in the palette.
        assert_eq!(hex([0.1137, 0.1216, 0.1294]), "#1d1f21");
        assert_eq!(hex([0.0, 0.0, 0.0]), "#000000");
        assert_eq!(hex([1.0, 1.0, 1.0]), "#ffffff");
    }
}
