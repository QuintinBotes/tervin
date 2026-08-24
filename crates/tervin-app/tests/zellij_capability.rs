//! What the zellij note claims, held against what the app can actually run.
//!
//! The two halves of that question live in different crates and neither can see the
//! other. `session-manager` writes the sentence the Connections panel shows verbatim;
//! whether anything can carry a `zellij action` to a running session is decided by the
//! invoke handler in `tervin-app/src/lib.rs`, because the webview may call a command
//! that is in that list and no other. So the note grew a clause saying the command
//! palette carried new-tab, new-pane, rename-tab and go-to-tab-name, and nothing
//! failed: `session-manager/src/zellij.rs` did have the verbs, its tests did drive them
//! against a real zellij, and the sentence read to a user as though they could reach
//! them. None of that is a route, and the route was never written.
//!
//! This is the two facts made one. Either the note names actions and a command exists
//! that could run them, or it names neither. Both directions are held, because a route
//! built and left unmentioned is the cheaper failure and still one: a capability the
//! user is not told about is a capability they do not have.
//!
//! What it cannot claim is that such a command is reachable from the palette, or that
//! what it runs is gated. A command in the handler list is the necessary condition and
//! not the whole of one; the gate is `rules-engine`'s, and it is asserted where an
//! approval can actually be denied.

use std::path::{Path, PathBuf};

use tervin_core::binaries::Located;
use tervin_core::CapabilityLevel;

/// The words a note uses when it is claiming Tervin can *act on* a session rather than
/// list or attach to one: `zellij action`'s own verbs, and the surface that would offer
/// them. Any one of them in the sentence is the claim being made.
const ACTION_CLAIMS: &[&str] = &[
    "new-tab",
    "new-pane",
    "rename-tab",
    "go-to-tab-name",
    "palette",
];

/// The invoke handler's own text: every command the webview may call, and nothing else.
///
/// Read out of the source rather than from a list retyped here, for the reason
/// `man_and_completions.rs` scans its dispatches instead of trusting a table beside
/// them — a second copy of the door is a second thing to forget to close.
fn invoke_handler(host: &str) -> &str {
    let open = host
        .find("generate_handler![")
        .expect("the app still builds an invoke handler");
    let rest = &host[open..];
    let close = rest
        .find("])")
        .expect("the invoke handler list still closes");
    &rest[..close]
}

#[test]
fn the_zellij_note_names_an_action_only_when_a_command_exists_that_could_run_one() {
    // A binary supplied rather than located: the sentence under test is the `Partial`
    // one, and deciding from this machine's answer would skip the only claim worth
    // making here on every machine without zellij — including CI.
    let note = match session_manager::zellij::capability_for(&Located::OnPath(PathBuf::from(
        "/usr/bin/zellij",
    ))) {
        CapabilityLevel::Partial { note } => note,
        other => panic!("a resolved zellij is Partial, not {other:?}"),
    };
    let claimed: Vec<&&str> = ACTION_CLAIMS
        .iter()
        .filter(|word| note.contains(**word))
        .collect();

    let host = std::fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src/lib.rs"))
        .expect("the host module this crate is built from");
    let routed = invoke_handler(&host)
        .lines()
        .any(|line| line.contains("zellij"));

    if !claimed.is_empty() && !routed {
        panic!(
            "the zellij note claims {claimed:?}, and no command in the invoke handler \
             could run one — nothing carries a verb from the interface to `zellij \
             action`. The note is the half a user reads, so it is the half that may not \
             be ahead: either write the route, or say only what listing and attach are."
        );
    }
    if claimed.is_empty() && routed {
        panic!(
            "a zellij command is in the invoke handler and the capability note still \
             stops at listing and attach. Grow the note to name what the route offers: \
             a capability nobody is told about is one they do not have."
        );
    }
}
