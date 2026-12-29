//! The capability model behind capability-aware UI.
//!
//! Tervin does not fake feature parity between agents. A control is rendered
//! only when the hosting runtime genuinely supports it, and when a runtime
//! partially supports something the UI must be able to explain the limit. That
//! is why `CapabilityLevel` carries a note instead of being a bool.

use serde::{Deserialize, Serialize};

/// How much structure Tervin can get out of a runtime.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Tier {
    /// Documented API, SDK, or structured event output.
    Structured,
    /// Interactive CLI with limited machine-readable output; the terminal
    /// remains authoritative and Tervin extracts only what is reliable.
    EnhancedCli,
    /// An arbitrary managed command. Full terminal fidelity, no adapter.
    GenericTerminal,
    /// A model endpoint that answers but cannot act: no tools, no plans, nothing to
    /// approve.
    ///
    /// A separate tier rather than a structured runtime with most capabilities
    /// switched off, because the tier is shown as a badge and "Tier 1" next to
    /// something that cannot run a command or edit a file would be read as a
    /// promise. What it can do — answer about the workspace, and carry context
    /// between agents — it does completely.
    Conversational,
}

impl Tier {
    pub fn number(&self) -> u8 {
        match self {
            Self::Structured => 1,
            Self::EnhancedCli => 2,
            Self::GenericTerminal => 3,
            // Not a rung on the same ladder: it is a different kind of thing, and
            // numbering it 4 would imply it is worse than a generic terminal.
            Self::Conversational => 0,
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Structured => "Tier 1 · Structured",
            Self::EnhancedCli => "Tier 2 · Enhanced CLI",
            Self::GenericTerminal => "Tier 3 · Generic agent terminal",
            Self::Conversational => "Conversational · answers, cannot act",
        }
    }
}

/// Support level for one capability.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "level", rename_all = "snake_case")]
pub enum CapabilityLevel {
    Supported,
    /// Works, but with a caveat the UI must show verbatim.
    Partial {
        note: String,
    },
    /// Definitively absent. The control is hidden or disabled with this reason.
    Unsupported {
        reason: String,
    },
    /// Not yet probed, or unknowable for this runtime.
    Unknown,
}

impl CapabilityLevel {
    pub fn partial(note: impl Into<String>) -> Self {
        Self::Partial { note: note.into() }
    }

    pub fn unsupported(reason: impl Into<String>) -> Self {
        Self::Unsupported {
            reason: reason.into(),
        }
    }

    /// Whether the corresponding control should be interactive.
    pub fn is_usable(&self) -> bool {
        matches!(self, Self::Supported | Self::Partial { .. })
    }

    /// The caveat or reason, when there is one to show.
    pub fn note(&self) -> Option<&str> {
        match self {
            Self::Partial { note } => Some(note),
            Self::Unsupported { reason } => Some(reason),
            _ => None,
        }
    }
}

/// What a runtime can actually do, one field per user-visible affordance.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Capabilities {
    pub tier: Tier,
    pub plan_mode: CapabilityLevel,
    pub resume: CapabilityLevel,
    /// Whether the runtime can copy a conversation into another directory and leave the
    /// original as it was.
    ///
    /// Not `resume`, which goes on with the original. A runtime whose documentation names a
    /// fork and that nobody has watched make one is `Unsupported` here, because `is_usable`
    /// is what offers the control; or `Partial` with a note that says so, where the adapter
    /// checks each copy itself and stops one that is not (#1017).
    pub fork: CapabilityLevel,
    /// Whether the agent can replace the earlier part of its conversation with a summary of its
    /// own when a person asks (#1017). Tervin never writes one for it.
    pub compact: CapabilityLevel,
    /// Whether an agent goes on when Tervin's window closes, and is taken back when it opens (#911).
    pub hold: CapabilityLevel,
    pub tool_events: CapabilityLevel,
    pub file_edits: CapabilityLevel,
    /// Whether Tervin can gate the runtime's actions *before* they execute.
    /// Anything less than `Supported` means approvals are provider-native and
    /// the UI must say so.
    pub native_permission_bridge: CapabilityLevel,
    pub mcp: CapabilityLevel,
    pub hooks: CapabilityLevel,
    pub subagents: CapabilityLevel,
    /// Whether the runtime hands over the *words* of its reasoning, as opposed to a
    /// measure of how much of it there was.
    ///
    /// A separate question from whether the runtime reasons at all, and the distinction
    /// is the whole reason this field exists. Claude Code reasons and says so — the
    /// stream carries a `thinking` block, a `signature`, and a `thinking_delta` per
    /// hundred tokens or so — and every one of those deltas has an empty `thinking`
    /// field. Observed on 2026-08-24 against 2.1.241 at `--effort max` with
    /// `--include-partial-messages`: 31 deltas, 0 characters. So a control offering to
    /// *show* reasoning could never do it for that runtime, and the honest place to say
    /// so is here rather than in an empty panel after the user has pressed it.
    pub reasoning_text: CapabilityLevel,
    pub image_input: CapabilityLevel,
    pub cost_reporting: CapabilityLevel,
    pub model_selection: CapabilityLevel,
    pub remote_execution: CapabilityLevel,
    /// Whether the runtime accepts further input on a live session, as opposed
    /// to being a one-shot invocation.
    pub multi_turn: CapabilityLevel,
    /// Whether *one session* will work on a second turn while the first is still
    /// running.
    ///
    /// Not the same question as running several Threads at once. Threads are
    /// separate processes or connections that share nothing, and
    /// `agent-runtime/tests/parallel_threads.rs` drives three of them on three
    /// runtimes simultaneously. This is the narrower limit, which differs per
    /// runtime and is otherwise only discovered by hitting it: what happens to a
    /// prompt sent into a session that is already busy.
    pub concurrent_turns: CapabilityLevel,
    /// Whether a prompt can be put into the turn that is running now and change it.
    ///
    /// Not `concurrent_turns`, which asks what happens to a second prompt: Claude Code
    /// takes one mid-turn and nothing has observed it redirect the turn, so a composer
    /// that read "accepted" as "steered" would offer a control that only queues. Raised
    /// per session only on the host's own word that a steer landed.
    pub steer: CapabilityLevel,
    /// Whether a held permission prompt can be relayed to a channel outside this window and
    /// answered there (Claude Code's `--channels`).
    ///
    /// A row of its own rather than a launch option because a capability row is where Tervin
    /// says what it cannot do: no build passes `--channels` yet, so every adapter declares it
    /// absent, and the reason says whether that is the binary's absence or Tervin's.
    pub channel_relay: CapabilityLevel,
    /// Whether Tervin can say which Agent Skills this runtime loads (spec 038).
    ///
    /// `Partial` for a host the table cites, because Settings lists what is in the directories
    /// it is documented to read, and `Unsupported` for every other
    /// (`agent_runtime::skills::capability`). `Supported` waits on a host's own report of a
    /// skill it used.
    pub skills: CapabilityLevel,
    pub interrupt: CapabilityLevel,
}

impl Capabilities {
    /// A conservative baseline: nothing is claimed until an adapter proves it.
    pub fn unknown(tier: Tier) -> Self {
        Self {
            tier,
            plan_mode: CapabilityLevel::Unknown,
            resume: CapabilityLevel::Unknown,
            fork: CapabilityLevel::Unknown,
            compact: CapabilityLevel::Unknown,
            hold: CapabilityLevel::Unknown,
            tool_events: CapabilityLevel::Unknown,
            file_edits: CapabilityLevel::Unknown,
            native_permission_bridge: CapabilityLevel::Unknown,
            mcp: CapabilityLevel::Unknown,
            hooks: CapabilityLevel::Unknown,
            subagents: CapabilityLevel::Unknown,
            reasoning_text: CapabilityLevel::Unknown,
            image_input: CapabilityLevel::Unknown,
            cost_reporting: CapabilityLevel::Unknown,
            model_selection: CapabilityLevel::Unknown,
            remote_execution: CapabilityLevel::Unknown,
            multi_turn: CapabilityLevel::Unknown,
            concurrent_turns: CapabilityLevel::Unknown,
            steer: CapabilityLevel::Unknown,
            channel_relay: CapabilityLevel::Unknown,
            skills: CapabilityLevel::Unknown,
            interrupt: CapabilityLevel::Unknown,
        }
    }

    /// The Tier 3 baseline. A managed command in a pane gives full terminal
    /// fidelity and nothing else; every structured affordance is honestly absent.
    pub fn generic_terminal() -> Self {
        let no_adapter =
            || CapabilityLevel::unsupported("No adapter for this command; output is unstructured.");
        Self {
            tier: Tier::GenericTerminal,
            plan_mode: no_adapter(),
            resume: no_adapter(),
            fork: CapabilityLevel::unsupported(
                "No adapter for this command, so Tervin cannot copy its conversation. Open \
                 another pane and start it again there.",
            ),
            compact: CapabilityLevel::unsupported(
                "No adapter for this command. If it has a command that shortens its conversation, \
                 type that in the pane.",
            ),
            hold: CapabilityLevel::unsupported(
                "No adapter for this command. `tervin daemon start` keeps the programs in panes \
                 running when the window closes.",
            ),
            tool_events: no_adapter(),
            file_edits: CapabilityLevel::partial(
                "File changes are observed through Git, not reported by the agent.",
            ),
            native_permission_bridge: CapabilityLevel::unsupported(
                "Tervin cannot intercept actions of an unmanaged command. Approvals, if any, are the agent's own.",
            ),
            mcp: CapabilityLevel::Unknown,
            hooks: no_adapter(),
            subagents: no_adapter(),
            reasoning_text: no_adapter(),
            image_input: no_adapter(),
            cost_reporting: no_adapter(),
            model_selection: no_adapter(),
            remote_execution: CapabilityLevel::partial("Inherits the pane's session, local or remote."),
            multi_turn: CapabilityLevel::partial("Type directly into the pane."),
            concurrent_turns: CapabilityLevel::unsupported(
                "There are no turns to run in parallel: keystrokes go to the process as \
                 typed, and what it does with a second request is its own business. Open \
                 another pane to run something alongside it.",
            ),
            steer: CapabilityLevel::unsupported(
                "No adapter for this command: what you type goes to the process as typed. To \
                 redirect it, interrupt it in the pane and type the new instruction.",
            ),
            channel_relay: CapabilityLevel::unsupported(
                "No adapter for this command, so nothing it asks reaches Tervin to be relayed. \
                 Answer it in the pane.",
            ),
            skills: CapabilityLevel::unsupported(
                "No adapter for this command, so Tervin has not confirmed where it loads skills \
                 from and claims none. Its own documentation names the directories it reads.",
            ),
            interrupt: CapabilityLevel::partial("Signals the process; the agent may not exit cleanly."),
        }
    }

    /// Named capabilities as `(label, level)` pairs for the capability panel,
    /// ordered as the panel presents them.
    pub fn entries(&self) -> Vec<(&'static str, &CapabilityLevel)> {
        vec![
            ("Plan mode", &self.plan_mode),
            ("Resume", &self.resume),
            ("Fork", &self.fork),
            ("Shorten a conversation", &self.compact),
            ("Keeps running when Tervin closes", &self.hold),
            ("Tool events", &self.tool_events),
            ("File edits", &self.file_edits),
            ("Permission bridge", &self.native_permission_bridge),
            ("MCP", &self.mcp),
            ("Hooks", &self.hooks),
            ("Subagents", &self.subagents),
            // "text" is load-bearing in the label: every runtime here reasons, and the
            // question this row answers is whether it hands over the words.
            ("Reasoning text", &self.reasoning_text),
            ("Image input", &self.image_input),
            ("Cost reporting", &self.cost_reporting),
            ("Model selection", &self.model_selection),
            ("Remote execution", &self.remote_execution),
            ("Multi-turn session", &self.multi_turn),
            ("Concurrent turns", &self.concurrent_turns),
            ("Steer a running turn", &self.steer),
            ("Channel relay", &self.channel_relay),
            ("Skills", &self.skills),
            ("Interrupt", &self.interrupt),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_baseline_capability_set_claims_nothing_at_all() {
        // `unknown()` is what an adapter starts from. If it declared a limit here,
        // every runtime would inherit a claim nobody made about it.
        let caps = Capabilities::unknown(Tier::Structured);
        assert_eq!(caps.concurrent_turns, CapabilityLevel::Unknown);
        assert!(caps.concurrent_turns.note().is_none());
    }

    #[test]
    fn an_unmanaged_command_says_why_it_has_no_turns_and_what_to_do_instead() {
        let caps = Capabilities::generic_terminal();
        let CapabilityLevel::Unsupported { reason } = &caps.concurrent_turns else {
            panic!("expected a stated absence, got {:?}", caps.concurrent_turns);
        };
        assert!(
            reason.contains("pane"),
            "the reason should say what to do instead: {reason}"
        );
    }

    #[test]
    fn a_baseline_capability_set_claims_nothing_about_steering() {
        let caps = Capabilities::unknown(Tier::Structured);
        assert_eq!(caps.steer, CapabilityLevel::Unknown);
    }

    #[test]
    fn an_unmanaged_command_says_how_to_redirect_a_running_turn() {
        let caps = Capabilities::generic_terminal();
        let CapabilityLevel::Unsupported { reason } = &caps.steer else {
            panic!("expected a stated absence, got {:?}", caps.steer);
        };
        assert!(
            reason.contains("interrupt"),
            "the reason should say what to do instead: {reason}"
        );
    }

    #[test]
    fn a_baseline_capability_set_claims_nothing_about_a_relay() {
        let caps = Capabilities::unknown(Tier::Structured);
        assert_eq!(caps.channel_relay, CapabilityLevel::Unknown);
    }

    #[test]
    fn the_capability_panel_lists_concurrent_turns() {
        // A limit the panel does not list is a limit the user meets by hitting it.
        let caps = Capabilities::unknown(Tier::Structured);
        assert!(caps.entries().iter().any(|(l, _)| *l == "Concurrent turns"));
    }

    /// The field names a serialised `Capabilities` carries.
    ///
    /// Read back off `serde_json` rather than written out here: a hand-written list
    /// would be a second declaration of the struct, and a second declaration falling
    /// behind the first is the exact failure this check exists to catch.
    fn serialised_fields(caps: &Capabilities) -> Vec<String> {
        let value = serde_json::to_value(caps).expect("Capabilities derives Serialize");
        let object = value
            .as_object()
            .unwrap_or_else(|| panic!("Capabilities no longer serialises as an object: {value}"));
        object.keys().cloned().collect()
    }

    #[test]
    fn the_capability_panel_lists_every_field_the_type_declares() {
        // `entries()` is the only enumeration of this struct there is: the capability
        // panel draws from it, and every check that a stated absence carries a reason
        // walks it. A field added to `Capabilities` and not to `entries()` is therefore
        // a capability nothing shows and nothing asserts — it fails no build, because
        // each adapter's struct literal is updated by the compiler's own error and
        // `entries()` is not.
        //
        // Both lists live in this file, which is the one place they can be compared
        // before either has shipped.
        let caps = Capabilities::unknown(Tier::Structured);
        let fields = serialised_fields(&caps);
        let entries = caps.entries();

        // Counted rather than matched by name: the labels are the prose the panel
        // prints — "Permission bridge" for `native_permission_bridge`, "Multi-turn
        // session" for `multi_turn` — so a mapping between the two spellings would be
        // a third hand-written list with the same failure mode as the second.
        assert_eq!(
            fields.len(),
            entries.len() + 1,
            "Capabilities serialises {} fields and entries() names {}. `tier` is the \
             one field that is not a capability, so those numbers differ by exactly \
             one. Serialised: {fields:?}; named: {:?}",
            fields.len(),
            entries.len(),
            entries.iter().map(|(label, _)| *label).collect::<Vec<_>>(),
        );

        // The `+ 1` above is an assumption about which field is the odd one out, and an
        // assumption that stopped holding would make the count agree for the wrong
        // reason.
        assert!(
            fields.iter().any(|field| field == "tier"),
            "Capabilities no longer serialises a `tier` field, so the count above is \
             off by one against nothing: {fields:?}"
        );
    }
}
