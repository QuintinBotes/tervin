//! `tervin terminfo` (#568): the entry compiles with the system's `tic`, lands in the
//! person's own `~/.terminfo`, and a program querying it reads Tervin's features.

use std::path::PathBuf;
use std::process::Command;

fn tervin() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_tervin"))
}

fn installed(name: &str) -> bool {
    Command::new(name)
        .arg("-V")
        .output()
        .is_ok_and(|o| o.status.success())
}

#[test]
fn install_puts_an_entry_in_the_home_that_programs_can_query() {
    if !installed("tic") || !installed("infocmp") {
        return;
    }
    let home = tempfile::tempdir().expect("scratch home");
    let ran = Command::new(tervin())
        .args(["terminfo", "install"])
        .env("HOME", home.path())
        .output()
        .expect("ran tervin");
    assert!(
        ran.status.success(),
        "{}",
        String::from_utf8_lossy(&ran.stderr)
    );

    let dir = home.path().join(".terminfo");
    let read = Command::new("infocmp")
        .args(["-x", "-A"])
        .arg(&dir)
        .arg("tervin")
        .output()
        .expect("ran infocmp");
    assert!(
        read.status.success(),
        "{}",
        String::from_utf8_lossy(&read.stderr)
    );
    let entry = String::from_utf8_lossy(&read.stdout);
    for capability in [
        "Tc",
        "Smulx=",
        "Setulc=",
        "Ss=",
        "BE=",
        "fe=",
        "Sync=",
        "colors#256",
    ] {
        assert!(entry.contains(capability), "no {capability} in:\n{entry}");
    }

    let colors = Command::new("tput")
        .arg("colors")
        .env("TERM", "tervin")
        .env("TERMINFO", &dir)
        .output()
        .expect("ran tput");
    assert_eq!(String::from_utf8_lossy(&colors.stdout).trim(), "256");
}

#[test]
fn show_prints_the_source_a_remote_tic_reads() {
    let ran = Command::new(tervin())
        .args(["terminfo", "show"])
        .output()
        .expect("ran tervin");
    assert!(ran.status.success());
    let text = String::from_utf8_lossy(&ran.stdout);
    assert!(text.contains("tervin|Tervin terminal,"), "{text}");
    assert!(text.contains("use=xterm-256color"), "{text}");
}

#[test]
fn an_unknown_verb_is_refused_with_usage() {
    let ran = Command::new(tervin())
        .args(["terminfo", "push"])
        .output()
        .expect("ran tervin");
    assert_eq!(ran.status.code(), Some(tervin_app::cli::EXIT_USAGE));
    assert!(String::from_utf8_lossy(&ran.stderr).contains("usage: tervin terminfo"));
}
