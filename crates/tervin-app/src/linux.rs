//! The one thing a Linux build has to decide before it opens a window.
//!
//! macOS gives Tauri a `WKWebView` and there is nothing to configure. Linux gives it
//! WebKitGTK, and WebKitGTK has one failure mode severe enough that a package which did
//! not handle it would ship a product that does not start: with NVIDIA's proprietary
//! driver loaded, the DMA-BUF renderer produces **a blank window** rather than a slow
//! one. Nothing on screen, no error, and no way for the person in front of it to guess
//! that the fix is an environment variable.
//!
//! `WEBKIT_DISABLE_DMABUF_RENDERER=1` turns that renderer off and WebKitGTK falls back to
//! a path that paints. It costs some compositing performance on every machine, which is
//! why it is set on the machines that need it rather than on all of them.
//!
//! ## Why this is Rust and not a wrapper script
//!
//! Every packaging format could carry a launcher that exports the variable — the
//! AppImage's `AppRun`, the `.desktop` file's `Exec` line, a shim in `/usr/bin`. Four
//! copies of one decision, three of which are only exercised by whoever installs that
//! format, and none of which covers `cargo run` or `pnpm app`. Here it is one decision
//! that every launch goes through, and `packaging/linux/` carries no copy of it.
//!
//! ## What is honest about the detection
//!
//! [`Nvidia`] has three arms and the third is the reason it is not a `bool`. The markers
//! are files the proprietary driver creates and nothing else does, so finding one is an
//! observation; not finding one is only an observation when the pseudo-filesystems they
//! live in are actually mounted, which a container may not have. "Could not tell" is
//! reported as itself and is not rounded to "no NVIDIA here" — the same distinction
//! `tervin_core::binaries::Located` draws between `Unproven` and `NotInstalled`.

use tervin_core::Platform;

/// The environment variable WebKitGTK reads to turn its DMA-BUF renderer off.
///
/// Read at WebKitGTK's own initialisation, which happens the first time Tauri builds a
/// window — so anything setting it has to run before that and, because it is process
/// environment, before any thread that might be reading the environment at the same time.
/// [`prepare_rendering`] is called at the top of `run`, which is both.
pub const DMABUF_VARIABLE: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";

/// Files that exist when NVIDIA's proprietary kernel module is loaded, and not otherwise.
///
/// Two rather than one because the kernel exposes the module through two interfaces and a
/// system can have either mounted without the other: `/proc/driver/nvidia/version` is the
/// driver's own node and `/sys/module/nvidia/version` is the generic module directory. The
/// `nouveau` driver creates neither, which is correct — it is the proprietary stack that
/// breaks the DMA-BUF path, and turning the renderer off for the open driver would be a
/// cost paid for nothing.
const NVIDIA_MARKERS: [&str; 2] = ["/proc/driver/nvidia/version", "/sys/module/nvidia/version"];

/// The mounts the markers live under.
///
/// Checked so that an absent marker can be told apart from an absent filesystem. A
/// container started without `/proc` answers "no marker" to every question ever put to
/// it, which is the shape of answer that turns a probe into a guess.
const KERNEL_FILESYSTEMS: [&str; 2] = ["/proc", "/sys"];

/// What this machine says about NVIDIA's proprietary driver.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Nvidia {
    /// A marker only that driver creates is present. Carries the one that was found, so
    /// the log line says what was actually read rather than that something was.
    Loaded(&'static str),
    /// No marker, on a machine where the places they live could be looked at.
    Absent,
    /// Neither `/proc` nor `/sys` is a directory, so the question was not answered.
    Unreadable,
}

/// Ask the filesystem, through a predicate.
///
/// The predicate is the argument for the same reason `platform::support_on` takes a
/// platform: an arm that can only be reached from the machine it describes is an arm that
/// only ever gets read, and this one is about a machine nobody here has. Every branch is
/// exercised on the Mac this is developed on.
pub fn nvidia_from(present: impl Fn(&str) -> bool) -> Nvidia {
    for marker in NVIDIA_MARKERS {
        if present(marker) {
            return Nvidia::Loaded(marker);
        }
    }
    if KERNEL_FILESYSTEMS.iter().any(|dir| present(dir)) {
        Nvidia::Absent
    } else {
        Nvidia::Unreadable
    }
}

/// Ask the real filesystem.
pub fn nvidia() -> Nvidia {
    nvidia_from(|path| std::path::Path::new(path).exists())
}

/// What to do about [`DMABUF_VARIABLE`], and the sentence saying why.
///
/// The sentence travels with the decision rather than being logged beside it, because the
/// interesting failure here is silent: a person with a blank window needs to find, in the
/// log, whether Tervin looked, what it found, and what it did. A `bool` would have made
/// every one of those a separate thing to remember to write down.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Rendering {
    /// Set it to `1`.
    Disable(String),
    /// Change nothing.
    Leave(String),
}

/// Decide, from what was found and what the environment already says.
///
/// `already` is the variable's current value, `None` when it is unset. A value that is
/// already there is never overwritten and that is the first rule rather than the last: a
/// person who has set this — to `1` because their machine needs it for a reason Tervin
/// cannot see, or to `0` because they want the fast path and know what they are doing —
/// has answered the question, and a program that answered it again would be taking the
/// setting away from them without saying so.
pub fn rendering(nvidia: &Nvidia, already: Option<&str>) -> Rendering {
    if let Some(value) = already {
        return Rendering::Leave(format!(
            "{DMABUF_VARIABLE} is already set to \"{value}\", so Tervin left it alone."
        ));
    }
    match nvidia {
        Nvidia::Loaded(marker) => Rendering::Disable(format!(
            "{marker} exists, so NVIDIA's proprietary driver is loaded and WebKitGTK's \
             DMA-BUF renderer would draw a blank window. {DMABUF_VARIABLE}=1."
        )),
        Nvidia::Absent => Rendering::Leave(
            "No NVIDIA kernel driver is loaded, so WebKitGTK keeps its DMA-BUF renderer."
                .to_string(),
        ),
        // Not disabled, and this is a choice rather than an oversight. Turning a renderer
        // off on a machine whose hardware could not be read would be acting on a guess,
        // which is the one thing this codebase does not do — and the cost of guessing
        // wrong in that direction is a permanently slower window on every machine with an
        // unusual mount table. The cost of guessing wrong in the other direction is a
        // blank window, which is worse but is also recoverable by the person in front of
        // it, because this sentence names the variable that fixes it.
        Nvidia::Unreadable => Rendering::Leave(format!(
            "Neither /proc nor /sys is mounted, so Tervin could not tell whether an NVIDIA \
             driver is loaded and changed nothing. If the window is blank, set \
             {DMABUF_VARIABLE}=1."
        )),
    }
}

/// Decide and act, before anything can have created a webview.
///
/// Linux only, checked at runtime rather than with a `#[cfg]` so there is one code path
/// and the decision above is reachable from a test on any machine. Everywhere else this
/// returns immediately: the variable is WebKitGTK's, a `WKWebView` has never heard of it,
/// and setting it would be leaving a misleading footprint in the environment every child
/// process inherits.
pub fn prepare_rendering() {
    if !matches!(Platform::host(), Platform::Linux) {
        return;
    }

    let found = nvidia();
    match rendering(&found, std::env::var(DMABUF_VARIABLE).ok().as_deref()) {
        Rendering::Disable(why) => {
            tracing::info!("{why}");
            // Sound here and nowhere later: `run` has not started a thread yet and Tauri
            // has not been built, so nothing else in this process can be reading the
            // environment while it is written.
            std::env::set_var(DMABUF_VARIABLE, "1");
        }
        Rendering::Leave(why) => tracing::debug!("{why}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A predicate over a fixed set of paths that exist.
    fn only(paths: &'static [&'static str]) -> impl Fn(&str) -> bool {
        move |path| paths.contains(&path)
    }

    #[test]
    fn a_machine_with_the_proprietary_driver_loaded_is_told_apart_from_one_without() {
        assert_eq!(
            nvidia_from(only(&["/proc", "/sys", "/proc/driver/nvidia/version"])),
            Nvidia::Loaded("/proc/driver/nvidia/version")
        );
        // The second marker on its own: a machine with `/sys` and no `/proc/driver` entry
        // still has the module loaded, and a probe that only read the first would miss it.
        assert_eq!(
            nvidia_from(only(&["/sys", "/sys/module/nvidia/version"])),
            Nvidia::Loaded("/sys/module/nvidia/version")
        );
        assert_eq!(nvidia_from(only(&["/proc", "/sys"])), Nvidia::Absent);
    }

    #[test]
    fn a_machine_whose_kernel_filesystems_are_not_mounted_says_it_could_not_tell() {
        // The arm that stops "no marker" being read as "no NVIDIA". A container with
        // neither mount answers no to every path, and rounding that to Absent would be
        // Tervin reporting a hardware fact it never established.
        assert_eq!(nvidia_from(only(&[])), Nvidia::Unreadable);
        assert!(matches!(
            rendering(&Nvidia::Unreadable, None),
            Rendering::Leave(_)
        ));
    }

    #[test]
    fn a_value_the_user_set_is_never_overwritten_in_either_direction() {
        // Both directions, because only one of them is the obvious case. Someone who set
        // it to 0 deliberately wants the DMA-BUF renderer, and a program that helpfully
        // put it back to 1 on an NVIDIA machine would be overruling them silently.
        for value in ["1", "0", ""] {
            let decision = rendering(&Nvidia::Loaded("/proc/driver/nvidia/version"), Some(value));
            let Rendering::Leave(why) = decision else {
                panic!("Tervin overwrote a {DMABUF_VARIABLE} the user had set to \"{value}\"");
            };
            assert!(why.contains(DMABUF_VARIABLE), "{why}");
        }
    }

    #[test]
    fn the_reason_names_the_file_that_was_actually_read() {
        // A log line saying "an NVIDIA driver was detected" cannot be checked by the
        // person reading it. One naming the path can be, with `ls`.
        let Rendering::Disable(why) =
            rendering(&Nvidia::Loaded("/sys/module/nvidia/version"), None)
        else {
            panic!("an NVIDIA machine kept the renderer that draws it a blank window");
        };
        assert!(why.contains("/sys/module/nvidia/version"), "{why}");
        assert!(why.contains(DMABUF_VARIABLE), "{why}");
    }

    #[test]
    fn nothing_happens_on_the_platform_this_is_not_about() {
        // `prepare_rendering` is called unconditionally by `run`, so the no-op arm is the
        // one that runs on every launch of the only platform anybody has run. It must
        // leave the environment exactly as it found it — a WebKitGTK variable exported
        // into every pane's shell on a Mac would be a footprint with no purpose.
        let before = std::env::var(DMABUF_VARIABLE).ok();
        prepare_rendering();
        let after = std::env::var(DMABUF_VARIABLE).ok();
        if !matches!(Platform::host(), Platform::Linux) {
            assert_eq!(before, after);
        }
    }
}
