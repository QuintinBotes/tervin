# Spec 005 design review: ipc, round 3 (the last)

Run on 2026-11-19 with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-19-005-review-brief-ipc-round3.txt` (codex-cli 0.169.0; 104,176 tokens) against `2b1f2b8d` on `wave-4-005-roles`. The brief is that file; the design reviewed is plan.md, "Protected changes, exactly", as amended by its "Round 1" and "Round 2" subsections. The final answer is recorded below unedited.

```
**A GO · B NO-GO · C NO-GO · D GO**

B and C share one blocker. The amended external Run projection still passes through container probe output that can contain Role instructions. Defer B and C until that output is withheld from MCP and ctl readers.

| Round 2 finding | Verdict |
|---|---|
| **B1 — Automatic refresh replaces a reviewed prompt** | **CLOSED · P3.** The amended design holds a changed same-draft prompt before its ticket can be submitted. [Plan](/Users/quintinbotes/Projects/tervin-w4-005/specs/005-roles/plan.md:304) |
| **B3 — Launch error echoes the prompt** | **CLOSED · P3.** The eligible row’s `error` is served only when both disclosure settings are on. The withheld object carries a character count and the setting, with zero error text. [Plan](/Users/quintinbotes/Projects/tervin-w4-005/specs/005-roles/plan.md:312) · [disclosure.rs](/Users/quintinbotes/Projects/tervin-w4-005/crates/tervin-app/src/disclosure.rs:419) |
| **N2 — Finish accepts a Role now scoped to another project** | **CLOSED · P3.** The finish transaction resolves the ID against the Task’s project or the legacy empty root. A Role rebound elsewhere resolves to `NULL`, while the launch snapshots retain its historical attribution. [Plan](/Users/quintinbotes/Projects/tervin-w4-005/specs/005-roles/plan.md:318) · [store.rs](/Users/quintinbotes/Projects/tervin-w4-005/crates/tervin-work/src/store.rs:2273) |
| **N4 — Markdown interprets the Role name** | **CLOSED · P3.** The export uses fixed prose and puts the name inside the fenced JSON. The window renders the name as React text. [Plan](/Users/quintinbotes/Projects/tervin-w4-005/specs/005-roles/plan.md:322) · [work.rs](/Users/quintinbotes/Projects/tervin-w4-005/crates/tervin-app/src/work.rs:960) |

- **R1 — HOLDS · P3 under the amended rule.** The hold survives successive same-draft responses, including `A → B → B`, and a failed launch followed by **Read preview again**. That requires remembering the last drawn prompt and the hold independently of `previewKey`, which failure and retry clear. Reselecting the already-selected `main` can call `change` with identical draft values, so only an actual field change clears the hold. A Launch click that runs before a refresh commits submits the ticket captured by its handler. A click after the changed preview commits encounters the hold. The existing generation check can discard an in-flight launch’s completion when the Docker refresh advances the generation, leaving the modal busy. The submitted ticket remains the one captured at click. [LaunchModal.tsx](/Users/quintinbotes/Projects/tervin-w4-005/ui/src/components/LaunchModal.tsx:146) · [Picker.tsx](/Users/quintinbotes/Projects/tervin-w4-005/ui/src/design/tervin/Picker.tsx:95)
- **R2 — DOES NOT HOLD · P2.** Use Role instructions `Write tests first` and a configured non-Claude image whose agent’s successful `--version` prints that line from its bundled prompt template. Run **Check Image**, then launch from a preview that retains the matching probe. The first stdout line becomes `isolation_detail.agent_in_image`. The intent closure seals it, and both MCP and ctl receive it even with `prompt` and `error` withheld. The 200-byte cap preserves the entire example. Keep probe output in the local record and omit it from both external projections. [isolation.rs](/Users/quintinbotes/Projects/tervin-w4-005/crates/agent-runtime/src/isolation.rs:668) · [work.rs](/Users/quintinbotes/Projects/tervin-w4-005/crates/tervin-app/src/work.rs:3734) · [plan.md](/Users/quintinbotes/Projects/tervin-w4-005/specs/005-roles/plan.md:312)

Static design review against `2b1f2b8d`. No files changed and no tests run.
```
