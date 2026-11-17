# Spec 051 review, round 1, second run (T037)

A second, independent run of the same brief, started by the owner at the same time as review-round1.md, against a559ac9 (codex-cli 0.169.0; 148,083 tokens). It agrees on the main blockers and adds findings of its own, notably that consent can expire while the review screen is open and that T036 needs its entry points and its zero- and one-member cases specified. The final answer is recorded below unedited.

```

**NO-GO for the committed-layout design as written.** The main blockers are consent checked over different bytes from those returned, a reader weaker than the brief describes, and control characters that can execute a “typed” command.

Reviewed branch `spec-051-pane-layouts`, HEAD `a559ac9`. No files changed. For unbuilt work, **HOLDS (design)** means the proposed contract is sound against the existing code; it does not claim an implementation exists.

The following valid layout, called **L** below, demonstrates the command problem:

```json
{"version":1,"id":"layout:x","name":"x","panes":[{"id":"p","name":"Logs","cwd":".","command":"printf '%s%s' TERVIN_ EXECUTED\u000f"}],"tabs":[{"tree":"{\"type\":\"leaf\",\"paneId\":\"p\"}","activePaneId":"p"}],"activeTabIndex":0}
```

**(a) `workspace_layout_read(path)`**

1. **HOLDS (design): match the handle against the current root’s `Member::Layout` entries.** This follows the existing `workflow_in` pattern, which filters by member and compares the relative handle; it never joins the caller’s string. See [commands.rs:10211](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/commands.rs:10211) and [plan.md:100](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/plan.md:100). Thus `../../../etc/passwd`, an absolute pathname, and `notebooks/x.md` have no matching layout.

2. **DOES NOT HOLD: the proposed read is not bound to the consented bytes.** Discovery reads the file, hashes those bytes, then discards its text: [workspace_dir.rs:709](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:709), [workspace_dir.rs:836](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:836). Only the header survives.

   Concrete sequence: consent to layout A; the route discovers A and obtains `Given`; replace `x.json` with B before the route’s subsequent text read. B is returned under A’s consent. `read_consent` correctly compares digests at [state.rs:2079](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/state.rs:2079); the missing connection is between that digest and the returned text.

   **Required:** return text retained from the same read that contributes its hash to discovery’s digest.

3. **DOES NOT HOLD: the existing reader does not provide the stated guarantees.**

   - **Symlink:** make `.tervin/layouts/x.json` a symlink to another valid layout inside `.tervin/`. `canonicalize` plus containment accepts it, and `read_to_string` follows it. See [workspace_dir.rs:976](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:976).
   - **Size:** grow an admitted small file beyond 256 KiB between `metadata` and `read_to_string`. The latter reads to EOF without a byte limit. See [workspace_dir.rs:893](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:893).
   - **Regular-file identity:** replace the collected regular file with a FIFO before opening it. Collection’s earlier type check does not protect the later open.
   - **One read:** discovery already reads the selected file. Reading it afterward to obtain text makes two reads.

   **Required:** one retained read through an opened, verified regular-file handle; enforce the bound during reading; prevent symlink traversal and ancestor replacement from redirecting the open.

4. **HOLDS (design): text and captured repository root, with no pane parsing in Rust.** [plan.md:100](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/plan.md:100) specifies this separation. The shipped discovery module has no write/process route; its guard is at [workspace_dir.rs:1903](/Users/quintinbotes/Projects/tervin-layouts/crates/block-engine/src/workspace_dir.rs:1903). Retaining raw text alongside the existing header does not require Rust to interpret panes.

5. **HOLDS (design): keep this route consent-gated.** Its result is intended to produce a command at a prompt, unlike document viewing through `notebook_open`. That is the architectural distinction at [ARCHITECTURE.md:1289](/Users/quintinbotes/Projects/tervin-layouts/docs/ARCHITECTURE.md:1289). The proposed route needs no network operation.

**(b) `fromCommitted(snapshot, root)`**

1. **DOES NOT HOLD in full.** The proposed execution-field allowlist is sound: removing `program`, `args`, `env`, `profileId`, `remote`, and `backendId` leaves a login shell through the existing opening path. See [store.ts:4500](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/store.ts:4500) and [TerminalPane.tsx:4043](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:4043).

   Two other parts fail:

   - L’s `"name":"Logs"` survives `parseSnapshot`, but `paneFromSaved` never copies `saved.name` into the new pane: [store.ts:4492](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/store.ts:4492).
   - Parsing before classification loses evidence needed to report every dropped field. For example, replace L’s pane with `{"id":"p","cwd":".","program":7,"env":"evil","remote":false}`. `parseSnapshot` removes those keys before `fromCommitted` can report their presence: [session.ts:340](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/session.ts:340).

   **Required:** classify forbidden-field presence from the raw object, construct allowed fields explicitly, and preserve `name` through pane creation. Make exhaustiveness compile-time checked against `keyof SavedPane`; enumerating one fixture’s keys cannot detect a newly added optional field.

2. **DOES NOT HOLD as a containment guarantee.** With root `/repos/shop`, commit `outside -> /tmp/elsewhere` and use `"cwd":"outside"`. Lexical resolution produces `/repos/shop/outside`; the shell starts outside the repository.

   This exception is explicitly acknowledged at [spec.md:235](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/spec.md:235), but conflicts with the contained-directory requirement at [spec.md:266](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/spec.md:266).

   **Required:** filesystem-aware validation of the destination against the repository root, with root fallback and a visible explanation for an escape. A host helper validating directory paths need not parse panes. The review should show the effective destination, including any fallback.

3. **DOES NOT HOLD.** L contains neither CR nor LF, so it passes [TerminalPane.tsx:1595](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1595), then reaches the PTY unchanged at [TerminalPane.tsx:1613](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1613). `\u000f` is an accept-line binding in the tested zsh.

   I observed the payload execute in a real `zsh -f` PTY without Return. The repository already documents and rejects this exact class in the control socket: [ctl.rs:879](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:879).

   **Required:** reject control characters wholesale, including ESC, tab, DEL, and C1, before opening and at the picker write boundary. Report refusal; do not silently strip them. Keep the CR/LF refusal.

4. **HOLDS (design): ordinary text rendering escapes markup.** Existing relevant sinks use React text children: [WorkspaceDirectory.tsx:209](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/WorkspaceDirectory.tsx:209), [CommandPalette.tsx:1788](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/CommandPalette.tsx:1788), and [Toast.tsx:48](/Users/quintinbotes/Projects/tervin-layouts/ui/src/design/tervin/Toast.tsx:48). A name such as `<img src=x onerror=alert(1)>` stays text through those sinks. The proposed review screen must retain that rendering method.

**(c) Broadcast membership**

1. **DOES NOT HOLD across all existing entry points as the plan describes them.** The plan computes exclusions in `runAction`, but the palette directly calls `s.toggleBroadcast()` at [CommandPalette.tsx:831](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/CommandPalette.tsx:831).

   Concrete membership: tab `[a,b,c]`, with `c.threadId` set or `c` on the alternate screen. Implementing exclusions only in `runAction` leaves the palette route able to create `[a,b,c]`; typing in `a` reaches `c`. The new skipped tests exercise `runAction`, not the palette.

   **Required:** route both controls through the same exclusion-aware action. Enforce Thread exclusion centrally; supply alternate-screen exclusions consistently. Verify actual writes through both entry points.

2. **HOLDS for the default policy, with a documentation correction.** Tree changes filter the existing set at [store.ts:734](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/store.ts:734); delivery reads membership without reclassifying Threads at [TerminalPane.tsx:1833](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1833). A member becoming an agent therefore remains a member.

   Keeping that snapshot policy is a defensible Q5 default. However, “only shrinks” must become “never grows automatically”: explicit `addToBroadcast` necessarily grows it. Addition must reject duplicates and panes outside the broadcast’s tab.

3. **HOLDS for the existing behavior; no weakening of those assertions is needed.** Secure-input holding remains at [TerminalPane.tsx:1807](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1807). Paste confirmation examines receiving members at [TerminalPane.tsx:1888](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1888), and each member frames its paste at [TerminalPane.tsx:1913](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/TerminalPane.tsx:1913).

   The brief’s test attribution needs correcting: secure-input coverage is in [terminal-secureinput.dom.test.tsx:259](/Users/quintinbotes/Projects/tervin-layouts/ui/src/components/terminal-secureinput.dom.test.tsx:259). The existing disclosure promises **one confirmation covering the group**, rather than separate confirmation dialogs for every member.

**(d) `tervin ctl split` — design only**

1. **HOLDS (design): reuse the existing Bridge-controlled listener.** Startup checks the enabled setting at [ctl.rs:519](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:519); disabling stops it at [ctl.rs:503](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:503); socket permissions are `0600` at [ctl.rs:1096](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:1096).

2. **HOLDS (design), using the actual `open-tab` policy.** It canonicalizes the directory, requires a directory, and permits containment in **the project or the owner’s home**: [ctl.rs:1023](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:1023). T043’s proposed “outside the project is refused” test must instead use a directory outside both permitted roots.

3. **DOES NOT HOLD as written.** The split itself can carry only direction/directory and write no prompt bytes. But the assertion that `send-text` “never runs” is already false: `{"verb":"send-text","pane_id":"<live-id>","text":"true","submit":true}` submits when Rules allow it. The return is appended at [ctl.rs:928](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:928).

   **Required:** correct the brief to distinguish fill from explicit, gated submission. Keep split entirely off both paths.

4. **HOLDS (design): reuse the same audit pair and dispatch wording.** `open-tab` calls `audit` after handing the request to the window at [ctl.rs:1074](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:1074). The pair is `requested` and `decided` at [ctl.rs:819](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/ctl.rs:819). This is the existing best-effort audit behavior; storage errors are discarded.

**(e) Nothing submits**

**DOES NOT HOLD semantically:** L submits through the reused stored-command path without any new code appending CR/LF. Searching only for new `"\r"` writes would miss it. The literal “no new appender” restriction is useful but insufficient.

**Additional findings the gate missed, ranked**

- **P1 — Consent can expire while the review is open.** [plan.md:100](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/plan.md:100) checks consent when fetching text; [tasks.md:131](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/tasks.md:131) specifies no check when Open is pressed. Example: open the review under `Given`, withdraw consent or pull changed directory contents, then press Open. The cached snapshot still opens. Revalidate consent on Open, against the captured root, and compare the returned text/root with the reviewed snapshot. Changes must refresh the review before opening.

- **P2 — The byte bound does not bound tree recursion.** [panes.ts:663](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/panes.ts:663) recursively rebuilds without a depth limit. Example: a tree string consisting of `{"type":"split","children":[` repeated 3,000 times, one leaf, then `]}` repeated 3,000 times. A complete layout containing it measured **108,101 bytes** and produced `RangeError: Maximum call stack size exceeded` in the actual parser. Validate depth/node count before recursive reconstruction and report rejection.

- **P2 — One pane can belong to two restored tabs.** [session.ts:457](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/session.ts:457) checks duplicates only within the current tab. Example: duplicate L’s tab entry. `planRestore` returns two tabs containing the same new pane ID and one pane record; visiting both tabs can mount two terminal components for that ID. Enforce one owning tab per pane, rejecting or explicitly pruning cross-tab repeats.

- **P2 — Malformed fractions survive parsing.** [panes.ts:667](/Users/quintinbotes/Projects/tervin-layouts/ui/src/lib/panes.ts:667) accepts any number, and normalization preserves `sizes:[-1,2]`. A two-leaf layout with those sizes reaches rendering with a negative share. Validate finite, positive fractions and normalize them under the pane-tree constraints.

- **P2 — T042’s environment assertion can pass despite an environment leak.** [tasks.md:132](/Users/quintinbotes/Projects/tervin-layouts/specs/051-pane-layouts/tasks.md:132) tests only `ZDOTDIR`. Shell injection appends its own environment after the request at [commands.rs:403](/Users/quintinbotes/Projects/tervin-layouts/crates/tervin-app/src/commands.rs:403), and zsh integration restores its own `ZDOTDIR`. An implementation that accidentally forwards the committed environment can therefore pass. Add a unique inert environment marker that integration never overwrites, and assert it is absent.

**Task decisions**

| Task | Verdict | Required change for NO-GO |
|---|---|---|
| **T036** | **NO-GO** | Specify one exclusion-aware path for chord and palette. Define zero/one eligible-member behavior so exclusions cannot produce an unusable mode. Scope and deduplicate explicit additions, update “only shrinks,” and test both entry points and explicit admission. |
| **T038** | **GO — failing tests** | Include deterministic rewrite/growth/link-replacement cases alongside the planned steady-state cases. |
| **T039** | **NO-GO** | Retain the selected text from discovery’s digest-producing read. Use a verified regular-file handle, bounded reading, and traversal protection; never reopen the pathname after checking consent. |
| **T040** | **GO — failing tests** | Add control-character payloads, raw forbidden-field reporting, name preservation, and malformed-tree cases. |
| **T041** | **NO-GO** | Reject controls; validate effective directory containment and tree structure; preserve names; report forbidden-field presence before forgiving parsing; revalidate consent/root/reviewed text on Open. Open only the validated snapshot shown in that review. |
| **T042** | **NO-GO as specified** | Add an inert environment sentinel and the control-character execution regression. Assert no execution before Return, alongside the existing program/argument marker check. |
| **T043** | **GO for design only** | Reuse the existing Bridge, containment, audit, and event pattern; correct (d)3 and the outside-project test wording. **Implementation remains blocked until the owner explicitly says yes.** |

Verification was read-only inspection, in-memory execution of the actual TypeScript parsers, and a real zsh PTY probe. The PTY probe demonstrated execution, then its cleanup wait timed out. I did not run build/test suites that write artifacts or a real-window layout scenario.

```
