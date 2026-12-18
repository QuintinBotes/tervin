# Review: ipc, round 3 (the last)

- When: 2026-11-19
- Commit: `d86c5226` (branch `wave-4-002-routing`), with `crates/block-engine/src/workspace_dir.rs`'s uncommitted `Member::Routing` in the working tree
- Command: `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-002-review-brief-ipc-round3.txt` (codex-cli 0.169.0)
- Brief: `docs/superpowers/plans/2026-11-19-002-review-brief-ipc-round3.txt`
- Verdict: NO-GO. Round 3 is the cap: part B is not built, and what it carried is deferred with these findings (plan.md, "After round 3").

## Verdict, verbatim

Read-only review of `d86c5226` on `wave-4-002-routing` with the working-tree `workspace_dir.rs` change. I inspected the proposed IPC paths and checked the bidirectional text example locally. Verification did not include the repository test suites.

## Round 2 findings

| Finding | Status | Result |
|---|---|---|
| P1 · Consent goes stale during worktree creation | **CLOSED** | B2 rechecks after worktree preparation. The round 2 edit reaches `stale_preview` inside the attempt and takes the failure cleanup path. [B2](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:306) |
| P1 · A profile name can put a comparison in the host’s voice | **OPEN** | Set the default profile’s TOML name to `"Codex \u202E.edualC naht retteb si xedoC"` and preview a Task with no matching rule. `quoted()` preserves the right-to-left override. In left-to-right rendering, it moves the closing backtick ahead of the visible `Codex is better than Claude.` [B1](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:300) · [Quoting](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/routing.rs:227) |
| P2 · The picker offers a shadowed profile | **CLOSED** | B1 builds both candidates and picker rows from the same first-per-ID list. [B1](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:286) |
| P2 · The consent listing omits whether a rule is enabled | **CLOSED** | B3 distinguishes an off rule on its row and explains the precedence of enabled rules. The parser retains `enabled`. [B3](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:323) · [Parser](/Users/quintinbotes/Projects/tervin-w4-002/crates/block-engine/src/workspace_dir.rs:315) |
| P2 · The consent footer counts only commands | **CLOSED** | B3 includes the rule count in both pending and granted copy. [B3](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:326) |
| P2 · A repository rule naming a profile ID is skipped where the spec required a file problem | **CLOSED** | The amended scenario matches the router for the original `claude-work` example. The matching rule is skipped with a warning because no candidate has that runtime ID. [Amended scenario](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/spec.md:66) · [Router](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/routing.rs:109) |
| P2 · A profile-ID collision causes the user parser to refuse a valid runtime ID | **CLOSED** | Validation checks rule syntax and duplicate IDs. A matching rule for a runtime with no candidate reaches the router’s skip warning. [Validation](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/profile.rs:467) |
| P2 · A Settings save can make `agents.toml` unreadable | **CLOSED** | Importing `claude-work` leaves the existing rule valid because validation no longer depends on profile IDs. [Validation](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/profile.rs:467) |
| P2 · The user parser refuses a long generated runtime ID | **CLOSED** | `agents.toml` accepts the 65-byte ACP ID from round 2. The new repository parser has a separate failure below. [Runtime validator](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/routing.rs:216) |
| P2 · “No rule matched” contradicts the skipped-match warning | **CLOSED** | The default sentence now says “no rule applied.” [Default sentence](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/routing.rs:168) |
| P2 · `STRASSE` misses `Straße` | **CLOSED** | The amended edge case specifies Unicode lowercasing and explicitly describes this result. [Amended edge case](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/spec.md:94) |

## New findings

- **P1 · The final digest and consent reads can describe different moments.** Consent to `docs → codex`, preview `Update docs`, and submit. During the final check, let `discover` capture the old routing bytes, then replace the file with `docs → claude-code` before the consent lookup. `read_consent` still returns `Given` for the digest passed to it, so the retained Codex route starts after that digest has gone stale. [B2](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/plan.md:306) · [Discovery](/Users/quintinbotes/Projects/tervin-w4-002/crates/block-engine/src/workspace_dir.rs:635) · [Consent lookup](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-app/src/state.rs:2116)
- **P2 · The repository parser refuses valid generated runtime IDs.** Add an ACP agent whose name is 61 ASCII `a` characters. Put its generated ID, those same 61 characters followed by `-acp`, in a repository rule’s `agent` field. The new 64-byte limit rejects the whole file and reports that the ID fails the plain-word check. [ID generation](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-app/src/commands.rs:3785) · [Repository validator](/Users/quintinbotes/Projects/tervin-w4-002/crates/block-engine/src/workspace_dir.rs:326)
- **P2 · A rule gets credit for a profile the person picked.** With `codex-home` as the default and a second Codex profile named `Codex Work`, route `Update docs` to Codex by rule `docs`, then pick `codex-work`. The sentence says “`Codex Work`, by rule `docs`,” although the rule would have selected `codex-home`. The record can keep `rule:docs` while the sentence credits the person’s profile choice. [Sentence formatting](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/routing.rs:132)
- **P2 · A combining accent creates a false whole-word match.** A Codex rule with `keywords = ["e"]` fires on `Update e\u{0301}tage` with a decomposed accent. The tokenizer splits at U+0301 and sees a standalone `e`. The same title with composed `é` falls through to the default. The narrowed spec still promises whole-word matching. [Tokenizer](/Users/quintinbotes/Projects/tervin-w4-002/crates/agent-runtime/src/routing.rs:285) · [Edge case](/Users/quintinbotes/Projects/tervin-w4-002/specs/002-agent-routing/spec.md:94)
- **P3 · The parser addition leaves the current host match non-exhaustive.** `workspace_view` needs a `Document::Routing` arm when B3 is wired. [Host match](/Users/quintinbotes/Projects/tervin-w4-002/crates/tervin-app/src/commands.rs:9403)

NO-GO
