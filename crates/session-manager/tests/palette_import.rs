//! Importing the sixteen ANSI colours out of a real terminal's configuration.
//!
//! Against real files in the formats those applications actually write, not against
//! strings built to suit the parser. `tests/fixtures/iterm2.plist` is a **binary**
//! property list, which is what is on disk on every Mac — macOS rewrites the XML form
//! the moment anything touches it — so a reader tested only against XML would be a
//! reader tested against a file nobody has. The first test asserts the magic bytes for
//! that reason: if the fixture is ever regenerated as XML, the claim this suite makes
//! quietly shrinks, and it should fail instead.
//!
//! The fixtures were written by hand rather than copied off this machine. A
//! contributor's own iTerm2 preferences carry their profiles, their SSH host names and
//! their window arrangements, and a test fixture is a file that gets read by everybody.
//!
//! ```sh
//! # How the binary fixture was made, and how to check it is still one macOS reads:
//! plutil -lint crates/session-manager/tests/fixtures/iterm2.plist
//! ```
//!
//! The `.terminal` fixtures are the exception to "written by hand", deliberately: the
//! format under test is `NSKeyedArchiver`'s, and an archive written by hand would be a
//! fixture written to suit the parser. Two are Apple's own stock profiles, extracted
//! from a real macOS 15 `com.apple.Terminal.plist` (they carry colours, a font and a
//! name — nothing personal):
//!
//! ```sh
//! plutil -extract 'Window Settings.Clear Dark' xml1 -o terminal-app-clear-dark.terminal …
//! plutil -extract 'Window Settings.Basic' xml1 -o terminal-app-basic.terminal …
//! ```
//!
//! The other four were produced by the real archiver on the same machine — real
//! `NSColor` objects through the real `NSKeyedArchiver`, via the ObjC bridge
//! (`osascript -l JavaScript`, `$.NSKeyedArchiver.archivedDataWithRootObject…`) — one
//! per decision the decoder has to make: every colour explicitly sRGB, one colour in
//! Apple's Generic RGB, one dynamic catalog colour, one translucent colour. Each holds
//! the byte-for-byte output of Apple's encoder, which is what an exported profile
//! holds.
//!
//! The claim running through the whole file: **a palette is either exactly what the
//! user's terminal shows or it is refused with the reason.** There is no third outcome
//! where Tervin hands over sixteen approximate colours and calls them theirs.

use session_manager::palette::{PaletteImport, PaletteOutcome, PaletteSource};
use std::path::{Path, PathBuf};

/// The palette every fixture carries: Tomorrow Night, in ANSI order.
const EXPECTED: [&str; 16] = [
    "#1d1f21", "#cc6666", "#b5bd68", "#f0c674", "#81a2be", "#b294bb", "#8abeb7", "#c5c8c6",
    "#969896", "#d54e53", "#b9ca4a", "#e7c547", "#7aa6da", "#c397d8", "#70c0b1", "#eaeaea",
];

fn fixture(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests")
        .join("fixtures")
        .join(name)
}

/// The sixteen colours, or a failure naming the refusal instead of an index panic.
fn colors(import: &PaletteImport) -> [String; 16] {
    match &import.outcome {
        PaletteOutcome::Read { colors, .. } => colors.clone(),
        PaletteOutcome::Refused { reason } => panic!("expected a palette, got: {reason}"),
    }
}

fn notes(import: &PaletteImport) -> Vec<String> {
    match &import.outcome {
        PaletteOutcome::Read { notes, .. } => notes.clone(),
        PaletteOutcome::Refused { reason } => panic!("expected a palette, got: {reason}"),
    }
}

fn refusal(import: &PaletteImport) -> String {
    match &import.outcome {
        PaletteOutcome::Refused { reason } => reason.clone(),
        PaletteOutcome::Read { colors, .. } => {
            panic!("expected a refusal, got a palette starting {}", colors[0])
        }
    }
}

#[test]
fn a_real_iterm2_plist_yields_sixteen_colours() {
    let path = fixture("iterm2.plist");
    let head = std::fs::read(&path).expect("the fixture is readable");
    assert_eq!(
        &head[..8],
        b"bplist00",
        "the iTerm2 fixture has to stay in the binary form macOS keeps on disk"
    );

    let import = session_manager::palette::read_iterm2(&path).expect("iTerm2 was found");

    assert_eq!(import.source, PaletteSource::Iterm2);
    // The default profile is named by GUID and is second in the array. A reader that
    // took the first would import the colours of a profile the user never opens — here
    // that is "Legacy", whose sixteen colours are all black.
    assert_eq!(import.profile.as_deref(), Some("Solarised Work"));
    assert_eq!(colors(&import), EXPECTED);

    // The other profile is named rather than counted, and rather than hidden.
    let notes = notes(&import);
    assert_eq!(notes.len(), 1, "unexpected notes: {notes:?}");
    assert!(notes[0].contains("other profiles"), "{}", notes[0]);
    // Nothing about colour space: every colour in this file declares sRGB, so the
    // palette is exact and says nothing it cannot promise.
    assert!(!notes[0].contains("colour space"), "{}", notes[0]);
}

#[test]
fn an_iterm2_component_lands_on_the_byte_the_terminal_was_rendering() {
    // iTerm2 stores what NSColor gave it, which came through a 32-bit float: `#1d1f21`
    // is on disk as 0.11372549086809158 / 0.12156862765550613 / 0.12941177189350128.
    // The fixture carries those exact doubles, so this is the whole round trip from a
    // real file rather than from a number written to suit the conversion.
    //
    // Truncating instead of rounding survives *these* three — 32-bit float error runs
    // upwards for every byte over 255 — which is why the case that separates the two is
    // a unit test in `palette.rs` against a preset written to four decimal places.
    let import =
        session_manager::palette::read_iterm2(&fixture("iterm2.plist")).expect("iTerm2 was found");
    assert_eq!(colors(&import)[0], "#1d1f21");
}

#[test]
fn a_ghostty_config_yields_the_palette_it_declares() {
    let import = session_manager::palette::read_ghostty(&fixture("ghostty.config")).expect("found");

    assert_eq!(import.source, PaletteSource::Ghostty);
    assert_eq!(colors(&import), EXPECTED);
    // A file that declares its sixteen and imports nothing has nothing to explain.
    assert!(notes(&import).is_empty(), "{:?}", notes(&import));
}

#[test]
fn an_alacritty_toml_yields_the_palette_it_declares() {
    let import =
        session_manager::palette::read_alacritty(&fixture("alacritty.toml")).expect("found");

    assert_eq!(import.source, PaletteSource::Alacritty);
    // The fixture writes `colors.normal` as `0x…` and `colors.bright` as `#…`, which is
    // what real configs do; both halves have to arrive as the same palette.
    assert_eq!(colors(&import), EXPECTED);
    assert!(notes(&import).is_empty(), "{:?}", notes(&import));
}

#[test]
fn a_palette_in_a_colour_space_tervin_cannot_convert_is_reported_rather_than_guessed() {
    let import = session_manager::palette::read_iterm2(&fixture("iterm2-display-p3.plist"))
        .expect("iTerm2 was found");

    let reason = refusal(&import);
    // The space is quoted out of the file rather than described, because the user has to
    // recognise it in iTerm2's own interface.
    assert!(reason.contains("Display P3"), "{reason}");
    assert!(reason.contains("sRGB"), "{reason}");
    // And the refusal says what to do instead, which is what makes it an answer rather
    // than a dead end.
    assert!(reason.contains("theme editor"), "{reason}");

    // The point of the whole test: the numbers in that file are the numbers of a
    // different colour, and none of them came back as though they were not.
    assert!(!reason.contains('#'), "{reason}");
}

#[test]
fn a_colour_outside_srgb_is_refused_rather_than_clamped() {
    // A wide-gamut display produces extended sRGB: the file says sRGB and one component
    // is 1.0741. Clamping it to 1.0 would hand back a red the user has never seen while
    // calling it theirs.
    let import = session_manager::palette::read_iterm2(&fixture("iterm2-extended-srgb.plist"))
        .expect("iTerm2 was found");

    let reason = refusal(&import);
    assert!(reason.contains("Ansi 9 Color"), "{reason}");
    assert!(reason.contains("outside"), "{reason}");
}

#[test]
fn a_ghostty_config_whose_colours_live_in_a_theme_file_says_so_rather_than_offering_half() {
    let home = tempfile::tempdir().expect("a scratch home");
    let config = home.path().join("config");
    std::fs::write(
        &config,
        "theme = catppuccin-mocha\npalette = 0=#1e1e2e\npalette = 1=#f38ba8\n",
    )
    .expect("wrote the config");

    let import = session_manager::palette::read_ghostty(&config).expect("found");
    let reason = refusal(&import);

    // Which colour is missing, in the file's own vocabulary, so it can be looked for.
    assert!(reason.contains("palette = 2="), "{reason}");
    // And the reason it is missing, which is nearly always this and is in another file.
    assert!(reason.contains("catppuccin-mocha"), "{reason}");
}

#[test]
fn an_alacritty_toml_that_imports_its_colours_names_the_colour_that_is_missing() {
    let home = tempfile::tempdir().expect("a scratch home");
    let config = home.path().join("alacritty.toml");
    std::fs::write(
        &config,
        "[general]\nimport = [\"~/.config/alacritty/themes/nord.toml\"]\n\n\
         [colors.normal]\nblack = \"#2e3440\"\nred = \"#bf616a\"\n",
    )
    .expect("wrote the config");

    let reason = refusal(&session_manager::palette::read_alacritty(&config).expect("found"));

    assert!(reason.contains("colors.normal.green"), "{reason}");
    assert!(reason.contains("imports other files"), "{reason}");
}

#[test]
fn a_colour_written_in_a_form_tervin_does_not_know_is_reported_and_not_skipped() {
    let home = tempfile::tempdir().expect("a scratch home");
    let config = home.path().join("config");
    let mut text = String::from("palette = 0=CornflowerBlue\n");
    for (index, color) in EXPECTED.iter().enumerate() {
        text.push_str(&format!("palette = {index}={color}\n"));
    }
    std::fs::write(&config, text).expect("wrote the config");

    // The unreadable line is overwritten by a later one, so the palette is whole and is
    // offered — but the line Tervin could not read is still said out loud, because a
    // colour the user wrote and Tervin ignored is a thing they would want to know.
    let import = session_manager::palette::read_ghostty(&config).expect("found");
    assert_eq!(colors(&import), EXPECTED);
    let notes = notes(&import);
    assert!(
        notes.iter().any(|n| n.contains("CornflowerBlue")),
        "{notes:?}"
    );
}

#[test]
fn a_terminal_that_is_not_on_this_machine_is_absent_rather_than_empty() {
    let home = tempfile::tempdir().expect("a scratch home");

    // No shape here can draw "iTerm2: no colours". A source with nothing behind it is
    // not in the answer at all.
    assert_eq!(session_manager::palettes_in(home.path()), Vec::new());
}

#[test]
fn terminal_app_is_named_as_a_shortfall_rather_than_left_out() {
    let home = tempfile::tempdir().expect("a scratch home");
    let prefs = home.path().join("Library").join("Preferences");
    std::fs::create_dir_all(&prefs).expect("made the preferences directory");
    std::fs::write(prefs.join("com.apple.Terminal.plist"), b"bplist00\x00")
        .expect("wrote the preferences");

    let found = session_manager::palettes_in(home.path());
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].source, PaletteSource::TerminalApp);

    // A machine that has Terminal.app and gets no Terminal.app row cannot tell whether
    // it was checked. The reason says what the obstacle is and what to do instead.
    let reason = refusal(&found[0]);
    assert!(reason.contains("NSColor"), "{reason}");
    assert!(reason.contains("theme editor"), "{reason}");
}

#[test]
fn every_terminal_under_one_home_is_read_and_each_names_its_own_file() {
    let home = tempfile::tempdir().expect("a scratch home");
    let put = |relative: &str, from: &str| {
        let target = home.path().join(relative);
        std::fs::create_dir_all(target.parent().expect("a parent")).expect("made the directory");
        std::fs::copy(fixture(from), &target).expect("copied the fixture");
    };
    put(
        "Library/Preferences/com.googlecode.iterm2.plist",
        "iterm2.plist",
    );
    put(".config/ghostty/config", "ghostty.config");
    put(".config/alacritty/alacritty.toml", "alacritty.toml");

    let found = session_manager::palettes_in(home.path());

    assert_eq!(
        found.iter().map(|f| f.source).collect::<Vec<_>>(),
        vec![
            PaletteSource::Iterm2,
            PaletteSource::Ghostty,
            PaletteSource::Alacritty
        ]
    );
    for import in &found {
        assert_eq!(colors(import), EXPECTED, "{:?}", import.source);
        // Every row can be checked against a file the user can open, which is the whole
        // of the evidence for a palette that claims to be theirs.
        assert!(import.path.ends_with(match import.source {
            PaletteSource::Iterm2 => "com.googlecode.iterm2.plist",
            PaletteSource::Ghostty => "ghostty/config",
            PaletteSource::Alacritty => "alacritty.toml",
            PaletteSource::TerminalApp => unreachable!("no Terminal.app in this home"),
        }));
    }
}

/// Apple's stock "Clear Dark" profile, as the decoder reads it: device-RGB components
/// times 255, rounded — the byte each channel renders as when macOS treats the
/// unmanaged colour as sRGB. Computed from the fixture's own `NSRGB` strings by hand
/// (`plutil -extract`, then round), so the test checks the decoder against the file
/// rather than against itself.
const CLEAR_DARK: [&str; 16] = [
    "#35424c", "#b45648", "#6caa71", "#c4ac62", "#6d96b4", "#bd7bcd", "#7ccbcd", "#dee5eb",
    "#465c6d", "#df6c5a", "#79be7e", "#e5c872", "#67b5ed", "#d389e5", "#84dde0", "#e5eff5",
];

#[test]
fn a_real_terminal_app_profile_yields_sixteen_colours_and_says_they_were_read_as_srgb() {
    let import =
        session_manager::palette::read_terminal_file(&fixture("terminal-app-clear-dark.terminal"));

    assert_eq!(import.source, PaletteSource::TerminalApp);
    // The profile's own name out of the file, which is what the theme built from it
    // will be called.
    assert_eq!(import.profile.as_deref(), Some("Clear Dark"));
    assert_eq!(colors(&import), CLEAR_DARK);

    // Every stock profile stores device RGB — components with no absolute colour space
    // behind them — so the palette arrives, and arrives saying what reading it got.
    // Silence here would be claiming an exactness the file cannot promise.
    let notes = notes(&import);
    assert_eq!(notes.len(), 1, "unexpected notes: {notes:?}");
    assert!(notes[0].contains("device RGB"), "{}", notes[0]);
    assert!(notes[0].contains("sRGB"), "{}", notes[0]);
}

#[test]
fn a_terminal_app_colour_stored_as_explicit_srgb_imports_exactly_and_needs_no_note() {
    let import =
        session_manager::palette::read_terminal_file(&fixture("terminal-app-srgb.terminal"));

    // The fixture's sixteen NSColors were constructed as sRGB from these very bytes
    // (`colorWithSRGBRed:green:blue:alpha:` over byte/255), so this is the whole round
    // trip through Apple's encoder and back.
    assert_eq!(import.profile.as_deref(), Some("Tomorrow Srgb"));
    assert_eq!(colors(&import), EXPECTED);
    assert!(notes(&import).is_empty(), "{:?}", notes(&import));
}

#[test]
fn a_terminal_app_colour_in_apples_generic_rgb_is_refused_quoting_the_space() {
    let import =
        session_manager::palette::read_terminal_file(&fixture("terminal-app-calibrated.terminal"));

    let reason = refusal(&import);
    // Which colour, in the file's own vocabulary, and which space, in Apple's: Generic
    // RGB has a 1.8 gamma, so reading its numbers as sRGB would shift every mid-tone —
    // this is the named-space refusal, not the unnamed-space note device RGB gets.
    assert!(reason.contains("ANSIRedColor"), "{reason}");
    assert!(reason.contains("Generic RGB"), "{reason}");
    assert!(reason.contains("theme editor"), "{reason}");
    // None of the fifteen good colours came back either: fifteen is not a palette.
    assert!(!reason.contains('#'), "{reason}");
}

#[test]
fn a_terminal_app_dynamic_colour_is_refused_by_its_own_name() {
    let import =
        session_manager::palette::read_terminal_file(&fixture("terminal-app-catalog.terminal"));

    // `textColor` is two colours wearing one name — it changes with the system
    // appearance — so importing either would freeze an appearance the user did not
    // choose. The refusal names the colour as Terminal.app's colour panel does, so it
    // can be found and replaced there.
    let reason = refusal(&import);
    assert!(reason.contains("textColor"), "{reason}");
    assert!(reason.contains("System"), "{reason}");
}

#[test]
fn a_translucent_terminal_app_colour_is_refused_naming_its_alpha() {
    let import =
        session_manager::palette::read_terminal_file(&fixture("terminal-app-alpha.terminal"));

    // A Tervin theme has no transparency, and flattening a translucent colour onto
    // either well would manufacture a colour the file does not contain.
    let reason = refusal(&import);
    assert!(reason.contains("ANSIGreenColor"), "{reason}");
    assert!(reason.contains("alpha"), "{reason}");
}

#[test]
fn a_terminal_app_profile_that_sets_no_ansi_colours_names_the_first_missing_key() {
    // Apple's "Basic" — the default profile on most machines — sets no ANSI colours at
    // all: Terminal.app draws them from its own defaults, which are not in the file.
    // This is the case that keeps the preferences survey row a refusal, and the reason
    // has to send the user somewhere useful rather than saying "fewer than sixteen".
    let import =
        session_manager::palette::read_terminal_file(&fixture("terminal-app-basic.terminal"));

    let reason = refusal(&import);
    assert!(reason.contains("ANSIBlackColor"), "{reason}");
    assert!(reason.contains("defaults"), "{reason}");
}

#[test]
fn a_terminal_file_that_is_not_one_says_so_rather_than_guessing() {
    let home = tempfile::tempdir().expect("a scratch home");

    // A path that stopped existing between the dialog and the read is an answer, not a
    // skip: unlike the survey readers, the user just chose this file by name.
    let gone = session_manager::palette::read_terminal_file(&home.path().join("gone.terminal"));
    assert!(refusal(&gone).contains("not there"), "{}", refusal(&gone));

    let not_a_plist = home.path().join("notes.terminal");
    std::fs::write(&not_a_plist, "not a property list").expect("wrote the file");
    let read = session_manager::palette::read_terminal_file(&not_a_plist);
    assert!(
        refusal(&read).contains("Export Settings"),
        "{}",
        refusal(&read)
    );
}

#[test]
fn a_file_that_is_not_a_configuration_file_is_refused_rather_than_read_as_one() {
    let home = tempfile::tempdir().expect("a scratch home");
    let config = home.path().join("alacritty.toml");
    std::fs::write(&config, "this is not toml {{{\n").expect("wrote the file");

    // Present and unreadable is a different answer from absent: the first is a file the
    // user would want to look at, and reporting it as "no Alacritty here" would send
    // them looking for the wrong thing.
    let reason = refusal(&session_manager::palette::read_alacritty(&config).expect("found"));
    assert!(reason.contains("not valid TOML"), "{reason}");
}

#[test]
fn a_palette_crosses_the_boundary_as_sixteen_colours_and_a_named_source() {
    let import = session_manager::palette::read_ghostty(&fixture("ghostty.config"))
        .expect("Ghostty was found");
    let json = serde_json::to_value(&import).expect("serialises");

    // The shape the UI reads. `source` is what a row names itself with, `path` is the
    // evidence, and `colors` is sixteen strings in ANSI order — the same order and the
    // same spelling `AnsiPalette` in `themes.ts` requires, which is what lets an index
    // carry a colour across without a field list repeated in two languages.
    assert_eq!(json["source"], "ghostty");
    // The application's own spelling, carried rather than re-derived: a theme named
    // from this cannot end up as "Iterm2" in a picker.
    assert_eq!(json["display_name"], "Ghostty");
    assert_eq!(json["outcome"]["state"], "read");
    assert_eq!(
        json["outcome"]["colors"]
            .as_array()
            .expect("an array")
            .len(),
        16
    );
    assert_eq!(json["outcome"]["colors"][0], "#1d1f21");
    // Absent, not null and not empty: the file has one terminal in it and no profiles.
    assert!(json.get("profile").is_none(), "{json}");
}
