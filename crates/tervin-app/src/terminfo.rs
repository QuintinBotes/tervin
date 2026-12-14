//! Tervin's own terminfo entry (#568).
//!
//! A pane still says `TERM=xterm-256color` unless a terminal profile asks for `tervin`,
//! because an `ssh` from that pane carries `TERM` to a machine that has never heard of
//! the entry, and every program there would then refuse the terminal. Installing it on
//! another machine is a pipe the person runs; see `tervin terminfo show`.
//!
//! Every capability past `use=xterm-256color` is one xterm.js 6 implements: 24-bit
//! colour, curly and coloured underlines, the cursor shape, bracketed paste, focus
//! reports and synchronized output.

use std::io::Write as _;
use std::path::PathBuf;
use std::process::{Command, Stdio};

/// The entry's source, as `tic` reads it.
pub const SOURCE: &str = include_str!("../assets/tervin.terminfo");

/// Compile [`SOURCE`] into `~/.terminfo` with the system's `tic`; the directory.
pub fn install() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").ok_or("HOME is not set, so there is no ~/.terminfo")?;
    let dir = PathBuf::from(home).join(".terminfo");
    install_into(&dir)?;
    Ok(dir)
}

/// Compile [`SOURCE`] into `dir`.
pub fn install_into(dir: &std::path::Path) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("could not create {}: {e}", dir.display()))?;
    let tic = tervin_core::binaries::which("tic").ok_or(
        "`tic` was not found on PATH; it ships with ncurses, and macOS has it in /usr/bin",
    )?;
    let mut child = Command::new(tic)
        .args(["-x", "-o"])
        .arg(dir)
        .arg("-")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("could not start tic: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(SOURCE.as_bytes())
            .map_err(|e| format!("could not hand tic the entry: {e}"))?;
    }
    let out = child
        .wait_with_output()
        .map_err(|e| format!("tic did not finish: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!(
            "tic refused the entry: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ))
    }
}
