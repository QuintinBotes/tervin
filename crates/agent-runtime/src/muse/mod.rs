//! Muse Code, over the Muse Session Protocol (spec 003).
//!
//! What is here is the part of the adapter that needs no session: finding the binary,
//! reading its version, what it declares, and the protocol answers parsed in
//! [`protocol`]. There is no `AgentRuntime` yet and nothing registers Muse: the launch
//! (spec 003 T011) waits on the gating permission profile, which only a session on the
//! person's own configuration can show, and registration with the Rules arbiter (T012)
//! waits on its review.
//!
//! `~/.local/bin/muse` is a launcher script that checks for an update on every
//! invocation, with `curl` in the background, unless `MUSE_NO_AUTO_UPDATE=1`
//! (`specs/003-muse-runtime/research.md` R1). [`NO_AUTO_UPDATE`] is set on every spawn
//! here, so nothing Tervin starts reaches the network on the launcher's account.

pub mod normalize;
pub mod protocol;

use crate::path::Located;
use crate::runtime::Discovery;
use std::process::Stdio;
use std::time::Duration;
use tervin_core::{Capabilities, CapabilityLevel, Tier};
use tokio::process::Command;

pub const RUNTIME_ID: &str = "muse";
pub const DISPLAY_NAME: &str = "Muse Code";
const BINARY: &str = "muse";

/// The variable the launcher reads before it checks for an update (research R1).
pub const NO_AUTO_UPDATE: (&str, &str) = ("MUSE_NO_AUTO_UPDATE", "1");

/// How long `muse --version` gets. The ACP adapter's bound for the same probe: the
/// answer is a printed constant, and five seconds is a binary that is not answering.
const VERSION_TIMEOUT: Duration = Duration::from_secs(5);

/// What `muse --version` says: `Muse Code 1.4.20 (1.4.20-R8619.1)`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MuseVersion {
    /// `1.4.20`.
    pub version: String,
    /// `1.4.20-R8619.1`, the release the launcher runs.
    pub build: String,
}

/// Read Muse Code's version line, or `None` when the text is not one.
pub fn parse_version(stdout: &str) -> Option<MuseVersion> {
    let rest = stdout.lines().next()?.trim().strip_prefix("Muse Code ")?;
    let (version, build) = rest.split_once(" (")?;
    let build = build.strip_suffix(')')?;
    (!version.is_empty() && !build.is_empty()).then(|| MuseVersion {
        version: version.to_string(),
        build: build.to_string(),
    })
}

/// `<program> --version`, with the launcher's update check off.
async fn version_text(program: &str) -> Result<String, String> {
    let run = Command::new(program)
        .arg("--version")
        .env(NO_AUTO_UPDATE.0, NO_AUTO_UPDATE.1)
        .stdin(Stdio::null())
        .output();
    let out = tokio::time::timeout(VERSION_TIMEOUT, run)
        .await
        .map_err(|_| {
            format!(
                "`muse --version` did not answer within {}s.",
                VERSION_TIMEOUT.as_secs()
            )
        })?
        .map_err(|e| format!("`muse --version` could not start: {e}."))?;
    if !out.status.success() {
        return Err(format!("`muse --version` failed ({}).", out.status));
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// What is installed, found by the one PATH resolution every adapter uses.
pub async fn discover() -> Discovery {
    discovery_for(crate::path::locate(BINARY)).await
}

async fn discovery_for(located: Located) -> Discovery {
    // `Located` owns the wording for absent, unestablished and found-elsewhere, so this
    // adapter cannot say "not installed" where the login shell never answered.
    let mut notes: Vec<String> = located.note(BINARY).into_iter().collect();
    let path = located.path().map(|p| p.display().to_string());
    let mut version = None;
    if let Some(program) = &path {
        match version_text(program).await {
            Ok(text) => match parse_version(&text) {
                Some(found) => {
                    notes.push(format!("`muse --version` answered: {text}"));
                    version = Some(found.version);
                }
                // Another program can answer to the name; a binary is Muse Code only
                // when it says so. A wrapper that passes `--version` through still
                // passes this, which only the path above can show (research R1).
                None => notes.push(format!(
                    "The `muse` at {program} answered `--version` with \"{text}\", which \
                     is not Muse Code's answer, so Tervin does not treat it as Muse Code."
                )),
            },
            Err(why) => notes.push(why),
        }
    }
    Discovery {
        runtime_id: RUNTIME_ID.to_string(),
        display_name: DISPLAY_NAME.to_string(),
        available: version.is_some(),
        version,
        path,
        notes,
        capabilities: capabilities(),
    }
}

/// What the adapter can do, each gap with its reason (spec FR-004).
///
/// Nothing is `Supported`: no Muse session has been observed through Tervin, and a
/// level rises only on an observation. Each note names the one that would raise it.
pub fn capabilities() -> Capabilities {
    let unobserved = |what: &str| {
        CapabilityLevel::partial(format!(
            "{what} Not yet observed in a Muse Thread in Tervin."
        ))
    };
    Capabilities {
        tier: Tier::Structured,
        plan_mode: CapabilityLevel::unsupported(
            "MSP has no plan mode; a plan is the Task's on the Board.",
        ),
        resume: unobserved(
            "Muse keeps sessions on disk and `session/resume` re-issues requests left pending.",
        ),
        tool_events: unobserved("Muse reports each tool call as a transcript item."),
        file_edits: unobserved("Muse reports each file change as an item's patch summary."),
        native_permission_bridge: CapabilityLevel::partial(
            "Muse asks Tervin through approval/request; unproven until the first request is \
             answered in this session. Muse's own saved rules and its approval judge can also \
             settle a request, and those are Muse's decisions, not Tervin's.",
        ),
        mcp: unobserved("MCP servers are passed when the session starts."),
        hooks: unobserved(
            "Muse reports its own hooks as hookRun items; Tervin-authored hooks are spec 029.",
        ),
        subagents: unobserved("Muse reports a subagent as an item with its own session."),
        reasoning_text: unobserved("Muse streams reasoning as items."),
        image_input: unobserved("A prompt can carry an image."),
        cost_reporting: unobserved(
            "Muse reports tokens for each model call. Every model in this install's catalogue \
             has no price, so Tervin would show tokens and never derive money.",
        ),
        model_selection: unobserved(
            "The list is Muse's own `model/list`; the model a Thread runs is the one Muse \
             reports, not the one asked for.",
        ),
        remote_execution: CapabilityLevel::unsupported(
            "One `muse serve` per Thread on this machine; the `--listen` daemon is not used.",
        ),
        multi_turn: unobserved("One `muse serve` stays open for the whole Thread."),
        concurrent_turns: unobserved(
            "Muse queues a prompt sent while a turn runs (`ifBusy: queue`).",
        ),
        interrupt: unobserved("MSP has `turn/interrupt`."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    /// What `MUSE_NO_AUTO_UPDATE=1 muse --version` printed on 2026-11-16 (research R1).
    const RECORDED_VERSION: &str = include_str!("../../tests/fixtures/muse_1.4.20/version.stdout");

    /// A program at a real path that prints `body`'s output: a stand-in for a binary
    /// that is not Muse, which a name collision on PATH can produce.
    fn script(dir: &tempfile::TempDir, body: &str) -> std::path::PathBuf {
        let path = dir.path().join("muse");
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }

    #[test]
    fn the_version_is_read_from_the_real_line_and_its_build_kept() {
        assert_eq!(
            parse_version(RECORDED_VERSION),
            Some(MuseVersion {
                version: "1.4.20".into(),
                build: "1.4.20-R8619.1".into(),
            })
        );
    }

    #[test]
    fn a_line_that_is_not_muse_codes_names_no_version() {
        for text in [
            "",
            "Muse Code",
            "Muse Code 1.4.20",
            "muse 2.0.1",
            "MuseScore4 4.4.0",
            "Error: muse not found in PATH",
        ] {
            assert_eq!(parse_version(text), None, "{text:?}");
        }
    }

    #[tokio::test]
    async fn the_version_probe_turns_the_launchers_update_check_off() {
        let dir = tempfile::tempdir().unwrap();
        let program = script(
            &dir,
            r#"[ "$MUSE_NO_AUTO_UPDATE" = 1 ] || exit 7; echo 'Muse Code 9.9.9 (9.9.9-R1.1)'"#,
        );
        assert_eq!(
            version_text(program.to_str().unwrap()).await,
            Ok("Muse Code 9.9.9 (9.9.9-R1.1)".to_string())
        );
    }

    #[tokio::test]
    async fn a_binary_whose_version_does_not_begin_muse_code_is_not_taken_for_muse() {
        let dir = tempfile::tempdir().unwrap();
        let program = script(&dir, "echo 'muse 2.0.1 (a music tool)'");
        let found = discovery_for(Located::OnPath(program.clone())).await;
        assert!(!found.available, "{found:?}");
        assert_eq!(found.version, None);
        assert_eq!(found.path.as_deref(), program.to_str());
        assert!(
            found
                .notes
                .iter()
                .any(|n| n.contains("muse 2.0.1 (a music tool)") && n.contains("not Muse Code")),
            "the note quotes what it said: {:?}",
            found.notes
        );
    }

    #[tokio::test]
    async fn the_discovery_note_carries_the_version_text_verbatim() {
        let located = crate::path::locate(BINARY);
        let Some(path) = located.path() else {
            eprintln!("skipped: {}", located.note(BINARY).unwrap_or_default());
            return;
        };
        let text = version_text(path.to_str().unwrap()).await.unwrap();
        let found = discover().await;
        assert!(found.available, "{found:?}");
        assert_eq!(found.version, parse_version(&text).map(|v| v.version));
        assert!(found.notes.iter().any(|n| n.contains(&text)), "{found:?}");
    }

    #[tokio::test]
    async fn not_installed_is_said_only_by_the_shared_resolution() {
        let found = discovery_for(Located::NotInstalled).await;
        assert!(!found.available);
        assert_eq!(found.notes, [Located::NotInstalled.note(BINARY).unwrap()]);

        let unproven = Located::Unproven {
            reason: "the login shell timed out".into(),
        };
        let found = discovery_for(unproven.clone()).await;
        assert!(!found.available);
        assert_eq!(found.notes, [unproven.note(BINARY).unwrap()]);
        assert!(
            !found.notes[0].contains("is not installed"),
            "an unestablished absence is never called one"
        );
    }

    #[test]
    fn nothing_muse_declares_is_supported_before_it_is_observed_and_every_gap_says_why() {
        let declared = capabilities();
        assert_eq!(declared.tier, Tier::Structured);
        for (name, level) in declared.entries() {
            match level {
                CapabilityLevel::Supported => {
                    panic!("{name} is Supported, and no Muse session has been observed")
                }
                CapabilityLevel::Unknown => panic!("{name} is Unknown; say what is known"),
                other => assert!(
                    other.note().is_some_and(|n| !n.trim().is_empty()),
                    "{name} has no reason"
                ),
            }
            // A note describes what Muse's protocol says, so each one that is not the
            // bridge's own says it has not been seen working here (review round 1, P3).
            if let CapabilityLevel::Partial { note } = level {
                if name != "Permission bridge" {
                    assert!(
                        note.ends_with("Not yet observed in a Muse Thread in Tervin."),
                        "{name}: {note}"
                    );
                }
            }
        }
        assert!(matches!(
            declared.plan_mode,
            CapabilityLevel::Unsupported { .. }
        ));
        assert!(matches!(
            declared.remote_execution,
            CapabilityLevel::Unsupported { .. }
        ));
    }
}
