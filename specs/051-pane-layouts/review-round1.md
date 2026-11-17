# Spec 051 review, round 1 (T037)

Run by the owner on 2026-11-16 with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-051-review-brief.txt` (codex-cli 0.169.0; 136,911 tokens) against a559ac9 on spec-051-pane-layouts. A second run of the same brief was started at the same time; this is the first to finish. The final answer is recorded below unedited.

```

**NO-GO for the committed-layout implementation as currently designed.** The principal blockers are a second read outside the consented snapshot and commands containing control characters that execute without CR/LF.

No files changed. I reviewed `spec-051-pane-layouts`. Below, **HOLDS** for an unbuilt task means its design holds; it does not claim that implementation exists. Labels assess the intended safeguard, rather than the attack phrased as “Claim to check”.

**(a) `workspace_layout_read(path)`**

1. **HOLDS in the design.** [plan.md:100](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/plan.md:100) requires matching against discovery, never joining the supplied path. The existing model does this at [commands.rs:9265](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/commands.rs:9265). Preserve matching specifically against `Member::Layout` of the root captured for this request.

2. **DOES NOT HOLD — P1: the proposed second read is not bound to consent.** Discovery reads and hashes the text at [workspace_dir.rs:709](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:709), but [Found:246](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:246) retains no layout text.

   Concrete sequence: consent over `x.json` containing `"command":"echo reviewed"`; the route discovers those bytes and gets `given`; replace the file with an otherwise identical layout containing `"command":"echo changed"`; the proposed bounded read returns the replacement. Its bytes were never covered by that consent.

   **Required:** retain the selected layout’s text from the same read that contributes to the directory digest, check consent against that digest, and return that retained text. No reopening the path.

3. **DOES NOT HOLD — P2: the existing reader provides weaker guarantees.**

   - `.tervin/layouts/x.json -> y.json`, with a valid `y.json` beside it, is followed. Discovery explicitly admits file symlinks at [workspace_dir.rs:653](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:653); `admit` uses following `metadata` at [893](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:893).
   - Let metadata observe a small regular file, then append 300 KiB before [read_to_string:709](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:709). The read has no byte cap.
   - Replace a collected regular file with a FIFO before admission: admission checks its length, without checking that the opened object is regular.
   - Discovery already reads the layout; reopening it to return its text makes two reads.

   **Required:** open and validate the actual object through a read-only, anchored filesystem operation; enforce the no-symlink policy, regular-file type and an actual read limit. Metadata size alone is insufficient. Retain that buffer for item 2.

4. **HOLDS in the design.** [plan.md:100](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/plan.md:100) specifies text plus repository root, with pane interpretation in TypeScript. Existing Rust layout parsing only creates the identifying header at [workspace_dir.rs:803](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:803). The no-write/no-process guard is at [1903](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:1903).

5. **HOLDS in the design; keep the route gated.** Unlike a document viewer, its intended consumer creates panes and delivers stored commands. [ARCHITECTURE.md:1289](/Users/quintinbotes/Projects/tervin-layouts/docs/ARCHITECTURE.md:1289) distinguishes reading a document from a committed command reaching a prompt. `notebook_open` is not a reason to bypass the owner’s requested consent boundary here.

**(b) `fromCommitted(snapshot, root)`**

1. **HOLDS in the design for spawn configuration.** The explicit stripping list is at [plan.md:100](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/plan.md:100). Existing [paneFromSaved:4487](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/store.ts:4487) generates a fresh ID and does not inherit the default profile’s executable, arguments or environment. With the listed fields removed, its only file-derived spawn parameter is `cwd`.

   Implement this as an allowlist, with a compile-time exhaustive classification of `keyof SavedPane`. Do not make safety depend solely on a fixture listing today’s fields. This verdict does not cover the separate command-delivery failure in item 3.

2. **DOES NOT HOLD for filesystem containment — P2.** It holds only for the explicitly stated lexical check.

   Concrete input: root `/work/repo`, repository symlink `outside -> /tmp/outside`, and `"cwd":"outside"`. The proposed transformation permits `/work/repo/outside`; the shell starts outside the repository. Showing only `outside` does not disclose that destination.

   The fact that unrestricted callers may choose arbitrary `cwd` does not grant a committed file the same authority. The spec promises a contained directory.

   **Required:** resolve and validate directories through the host against the captured repository root, including symlink components and directory existence. Reject or fall back to the root with a review-screen explanation for an outside destination. Filesystem validation does not require Rust to interpret pane trees.

3. **DOES NOT HOLD — P1: CR/LF rejection does not prevent execution.** [writeToPane:1594](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1594) rejects only `\r` and `\n`, then sends raw bytes.

   This complete layout supplies an executing command:

   ```json
   {"version":1,"id":"layout:x","name":"x","tabs":[{"title":"x","tree":"{\"type\":\"leaf\",\"paneId\":\"p\"}","activePaneId":"p"}],"panes":[{"id":"p","title":"Shell","cwd":".","command":"printf LAYOUT_%s EXECUTED\u000f"}],"activeTabIndex":0}
   ```

   I sent that command payload to a real interactive zsh PTY. It contained no CR/LF and printed `LAYOUT_EXECUTED`: Ctrl-O invoked `accept-line-and-down-history`.

   The repository already documents and rejects this exact class in [ctl.rs:879](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:879).

   **Required:** reject control characters before any stored command is written, including C0, DEL and C1; cover ESC and tab as well as Ctrl-O. Show the refusal during review, and enforce it at the delivery boundary. Add a real-shell regression asserting that nothing executes.

4. **HOLDS for existing renderers and the proposed text-rendering design.** Existing names are JSX text at [WorkspaceDirectory.tsx:210](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/WorkspaceDirectory.tsx:210); palette labels at [CommandPalette.tsx:1788](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/CommandPalette.tsx:1788); notices ultimately render `{text}` at [Toast.tsx:48](/Users/quintinbotes/Projects/tervin-layouts/ui/src/design/tervin/Toast.tsx:48). The new review screen remains unbuilt and must preserve those sinks.

**(c) Broadcast membership**

1. **DOES NOT HOLD on this branch; the proposed fix is sound.** For tab `{A, B, C}`, with `C.threadId = "thr_agent"`, [toggleBroadcast:6131](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/store.ts:6131) selects all three panes. Typing `y` in A reaches C through [broadcastTargets:1838](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1838).

   This is the expected pre-T036 failure, already acknowledged by the skipped tests. Filter initial membership as proposed; explicit addition must validate that the target still belongs to the broadcast’s tab.

2. **HOLDS for automatic membership.** Membership is captured at [store.ts:6140](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/store.ts:6140), and [survivingBroadcast:734](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/store.ts:734) only removes members.

   Keep a member when it later gains a Thread. That follows the chosen, visible membership model; the exclusion is explicitly a switch-on precaution. Update the “only ever shrinks” comment to name explicit addition as its exception. This does not guarantee protection from every agent permission prompt.

3. **HOLDS for preserving the existing safeguards; no existing behavioral assertion needs weakening.** Secure-input fan-out stops at [TerminalPane.tsx:1807](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1807). Paste delivery frames each member separately at [1916](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1916). The notice discloses ungated delivery at [store.ts:702](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/store.ts:702).

   Two corrections to the brief: confirmation happens **once**, after considering member capabilities; it is not one confirmation per member. Secure-input coverage is in [terminal-secureinput.dom.test.tsx:259](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/terminal-secureinput.dom.test.tsx:259), rather than the named broadcast test file.

**(d) `tervin ctl split` — design only**

1. **HOLDS under the existing socket lifecycle design.** Bridge starts/stops the listener at [ctl.rs:494](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:494); startup checks the persisted switch at [519](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:519); permissions are applied at [359](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:359). Split must use that lifecycle, without an independently enabled transport.

2. **HOLDS if it reuses the actual containment rule.** [ctl.rs:1023](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:1023) canonicalizes and checks directory type before calling containment.

   That rule permits **project or home**, not project alone: [commands.rs:10599](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/commands.rs:10599). For project `/Users/owner/repo`, `/Users/owner/other` is permitted. T043’s “outside the project is refused” test description must reflect this.

3. **DOES NOT HOLD as written.** Split itself can type and submit nothing, as designed. But the existing claim that `send-text` “never runs” is false.

   Concrete request, targeting an existing pane:

   ```json
   {"verb":"send-text","pane_id":"<existing-pane>","text":"echo hello","submit":true}
   ```

   When Rules allows it, [ctl.rs:925](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:925) constructs the payload and [928](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:928) appends CR. Correct the brief to distinguish fill from explicitly requested, gated submission. Split must expose neither text nor submission options.

4. **HOLDS in the design.** Reusing [open_tab’s audit call:1075](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:1075) invokes the shared pair writer at [812](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:812). Preserve “asked the window” semantics; it does not prove that a split appeared. These writes are best effort, like the existing route.

**(e) The submission invariant**

**DOES NOT HOLD semantically**, for the Ctrl-O layout above. The design need not append a literal CR/LF to cause execution. “No new CR appender” is too narrow a test for “nothing submits”.

Additional findings the gate missed, ranked:

- **P2 — A pane can belong to multiple restored tabs.** [session.ts:457](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/session.ts:457) rejects repeated references only within the current tab. Take the layout above, remove its command, and duplicate its tab entry. An in-memory run produced one restored pane and two tabs both holding `fresh-p`. This violates pane ownership and exposes terminal mounting/handle behavior to malformed committed input. Reject repeated ownership across the entire snapshot, or create genuinely independent panes with independent IDs.

- **P2 — The byte bound does not bound tree recursion.** [panes.ts:664](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/panes.ts:664) recursively rebuilds without a depth limit. Wrap `{"type":"leaf","paneId":"p"}` in `{"type":"split","children":[…]}` 6,800 times and place that text in `tabs[0].tree`. The complete layout was **244,901 bytes**, below `MAX_MEMBER_BYTES`; running the current parser/restorer in memory threw `RangeError: Maximum call stack size exceeded`. Bound tree depth, node count and pane count before recursive construction or pane creation.

- **P2 — A nonexistent committed directory silently becomes home.** [plan.md:90](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/plan.md:90) already records the real-PTY observation, but the committed-layout gate does not account for it. Use `"cwd":"deleted"` where `/work/repo/deleted` does not exist. Lexical sanitization accepts it; spawning can succeed in `$HOME`, while the reviewed directory says otherwise. Validate existence and define an explicit, disclosed fallback or refusal; do not carry a stored command into an undisclosed fallback directory.

Task decisions:

| Task | Verdict | Required action |
|---|---|---|
| **T036** | **GO** | Implement the proposed initial exclusions and explicit additions. Preserve existing delivery safeguards; validate additions against current tab membership and document the explicit-growth exception. |
| **T038** | **GO** | Write the failing tests. Add controlled rewrite/growth/replacement cases and an internal file-symlink case; a rewrite completed before discovery does not test the second-read race. |
| **T039** | **NO-GO** | Replace the discover/check/reopen design with one captured, bounded layout buffer that also supplies its digest contribution. Validate the opened object and enforce the stated symlink/type/size guarantees. |
| **T040** | **GO** | Write the failing tests, extended with Ctrl-O/control characters, symlink directories, nonexistent directories, cross-tab duplicate ownership and bounded tree complexity. |
| **T041** | **NO-GO** | Add control-character refusal at review and delivery, host-backed directory validation with disclosed fallback/refusal, and structural validation before opening. Review and launch the same sanitized snapshot rooted in the host-returned repository. Retain the explicit spawn-field allowlist. |
| **T042** | **GO as validation after the fixes** | Keep the executable/environment test; also verify no control-character command executes and actual shell directories match the review. Its current fixture alone cannot establish SC-005. |
| **T043** | **NO-GO: owner-blocked** | Owner must explicitly choose Q7=yes. Before implementation, correct the containment test to project-or-home, correct the `send-text` claim, and specify reuse of containment/audit helpers with a split event carrying direction and validated directory only. |

Verification here comprised source inspection, in-memory execution of the current TypeScript parser/restorer, and the real zsh PTY control-character reproduction. I did not run the full suites or the unbuilt application routes.
```
