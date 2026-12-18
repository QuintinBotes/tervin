# Review round 1 (gpt-6.3-astra, read-only, of the built diff)

## Review verdict

**NO-GO.** I found two P1 issues affecting Claude’s read-only guarantee, four P2 issues, and three P3 issues. The initial IPC consent binding is sound, and I found no functional regression in the ordinary work launch path.

I reviewed the supplied patch, the working tree, and the surrounding launch, resume, persistence and adapter implementations. The working tree differs from the patch only in test formatting. Both vendored assets match Orbit commit `5bd5dff`.

### P1 — Claude loses the Grill restrictions on resume

**Introduced by this diff.**

[work.rs:7953–7964](crates/tervin-app/src/work.rs#L7953) populates `disallowed_tools`, but [work.rs:8870–8883](crates/tervin-app/src/work.rs#L8870) persists neither the purpose nor those restrictions in `LaunchRecord`.

[commands.rs:7974–8001](crates/tervin-app/src/commands.rs#L7974) builds a fresh `LaunchConfig` on resume, restoring the Role's restrictions alone.

**Concrete trigger**

1. Launch a Grill on Claude Code in a worktree, without a Role.
2. Let Claude establish a resumable session.
3. Restart Tervin without explicitly stopping the Thread.
4. Resume that Thread.

The resumed Claude process receives no Grill-specific `--disallowed-tools`. The person consented to a Thread whose edit, shell and subagent tools would be refused. That restriction has silently disappeared.

**Fix:** Persist the purpose and restore the restrictions through a shared policy function on resume. Alternatively, make Grill Threads non-resumable until that is implemented. Add an adapter-level resume regression test.

### P1 — The Claude shell restriction is incomplete

**Pre-existing tool classification gap, newly relied upon by this diff.**

[claude/mod.rs:78–93](crates/agent-runtime/src/claude/mod.rs#L78) classifies `Bash`, `BashOutput` and `KillShell` as shell tools. It omits `PowerShell`.

**Concrete trigger:** A macOS Claude Code profile with PowerShell 7 installed and `CLAUDE_CODE_USE_POWERSHELL_TOOL=1`, launched without a restrictive Role.

Claude Code documents PowerShell as a separate shell tool with independent permission rules. Explicitly enabling it allows it to remain available alongside a Bash denial. The Grill generates no PowerShell denial. [Claude Code tools reference](https://code.claude.com/docs/en/tools-reference)

Consequently, the statement that Claude refuses its shell tools is false in a supported configuration.

**Fix:** Include `PowerShell` in the classification and denial tests. For a stronger read-only guarantee, define a positive set of permitted inspection tools so newly introduced write-capable tools do not silently become available. Treat any change to the shared classification as a separate compatibility consideration for work launches.

### P2 — The preview promises an MCP gate that may not exist

**Introduced by this diff.**

[work.rs:6317–6321](crates/tervin-app/src/work.rs#L6317) unconditionally says:

> MCP tools are held by Rules as on any launch.

But [claude/mod.rs:786–821](crates/agent-runtime/src/claude/mod.rs#L786) permits ordinary, unrestricted Claude launches without an installed hook. Container launches deliberately install none.

**Concrete trigger:** A Claude Grill in an available container tier, with no Role and no token limit, using a Claude configuration with MCP tools.

The preview promises Rules enforcement even though the adapter has no installed hook and no confirmed permission bridge. Even where Rules are available, the Grill adds no blanket denial of write-capable MCP tools.

**Fix:** Give the preview an accurate, isolation-aware statement. If the intended guarantee extends to MCP writes, disable MCP tools for Grills or explicitly constrain them. Current Claude Code documents `mcp__*` as a supported denial pattern. [Claude Code CLI reference](https://code.claude.com/docs/en/cli-reference)

### P2 — A successful Grill consumes the Task’s work-launch claim

**Introduced by reusing the existing work-launch lifecycle.**

[work.rs:7822](crates/tervin-app/src/work.rs#L7822) claims the Task. [work.rs:8115](crates/tervin-app/src/work.rs#L8115) completes the ordinary launch, recording the branch, worktree, Role, isolation and `in_progress` status.

**Concrete trigger:** Grill a Ready-for-agent Task under an approved Spec. Let the agent answer successfully with no questions. Stop its Thread, then choose Start agent run.

The next preview is refused because `task.thread_id` remains populated. [thread_stop](crates/tervin-app/src/commands.rs#L9249) retains Task-owned worktrees and does not release the Board claim. The ordinary verdict lifecycle can release it through Send back, but that is an inappropriate prerequisite for implementing a Task that has only been questioned.

This also makes the refusal's instruction to stop the Thread misleading.

**Fix:** Define a Grill completion lifecycle that releases its claim safely after confirmed termination, preserves its history and any unexpected changes, and permits the subsequent work launch without manufacturing a review verdict.

### P2 — The sealed Spec hash can identify a different document from the one sent

**Introduced by this diff. The approved-hash behavior itself pre-exists.**

[work.rs:7334–7345](crates/tervin-app/src/work.rs#L7334) reads the current file. [work.rs:7532](crates/tervin-app/src/work.rs#L7532) retains the database's approved hash. The two are never compared.

**Concrete trigger:** Approve Spec A, edit the file externally to contain B, then preview and launch a Grill.

The person sees B and the runtime receives B. The sealed Run nevertheless records A's hash as its Spec subject.

The new test fixture already reproduces this discrepancy. [task_launch.rs:579](crates/tervin-app/tests/task_launch.rs#L579) hashes `"the document the user approved"`, while [task_launch.rs:5262–5286](crates/tervin-app/tests/task_launch.rs#L5262) writes different content.

This is an attribution problem, not a substitution of the displayed prompt.

**Fix:** Compare the preview snapshot's digest with the approval. Either refuse a mismatch or explicitly disclose it and seal a separate digest identifying the actual Grill input. Preserve the existing work-launch approval semantics.

### P2 — Grill introduces an undocumented file-disclosure path

**Introduced by this diff, using an existing transport behavior.**

[work.rs:6297–6312](crates/tervin-app/src/work.rs#L6297) automatically embeds the entire Spec and Task body. That conflicts with [SECURITY.md:123–135](SECURITY.md#L123), which explicitly promises that Tervin adds no file contents to prompts and enumerates its exceptions.

There is an additional exposure on Codex.

**Concrete trigger:** Choose a Codex profile configured with `permission_mode = "exec"` and Grill a Task whose Spec contains confidential project details.

[codex/runtime.rs:752](crates/agent-runtime/src/codex/runtime.rs#L752) places the whole prompt into the process argument list. The Spec and Task body consequently enter process arguments as well as the persistent Ledger intent.

The modal does display the prompt, so I would not characterize this as an invisible send. The disclosure contract and transport exposure still need addressing.

**Fix:** Explicitly identify the included file, body and retention in the consent UI and security documentation. Use a transport that avoids putting file contents in process arguments, or refuse that transport for Grills until supported.

### P3 — Same-Task purpose changes can leave the modal holding the wrong draft

**Introduced by this diff.**

[LaunchModal.tsx:127–170](ui/src/components/LaunchModal.tsx#L127) derives the draft from `purpose` on initialization and when `taskId` changes. Its reset condition ignores changes to `purpose` itself.

Rerendering an open work modal with the same Task ID and `purpose="grill"` changes the heading while retaining the work draft and potentially its valid preview.

I found no ordinary Board interaction that currently produces this transition without closing the modal first. This is a latent component-level consent defect.

**Fix:** Include purpose in the modal's opening identity and reset its preview, draft and pending requests when either field changes. Include `purpose_note` in the automatic refresh comparison as well.

### P3 — The modal misrepresents resolved Role skills

**Introduced by this diff.**

[LaunchModal.tsx:355–366](ui/src/components/LaunchModal.tsx#L355) describes a resolved skill as named in the prompt. The Grill prompt includes no Role skills or Role instructions.

A Grill with a Role containing a resolved skill therefore makes a demonstrably incorrect statement. The launch also retains skill-resolution checks for skills that it never names.

**Fix:** Make the skill presentation and checks purpose-aware, or explicitly include the intended Role content in the previewed Grill prompt.

### P3 — T010 and the persistent Thread disclosure remain incomplete

**Outstanding spec work.**

The Board row and preview are present. The Assumed section and Overturn action specified by T010 are absent. The purpose is also absent from the Thread record, so the persistent Thread row cannot distinguish a prompt-only Grill from ordinary work.

The preview satisfies the immediate T006 disclosure test, but it does not satisfy the full US1 requirement that the Thread itself carry that distinction. T010 and T011 should remain open accordingly.

## Consent and compatibility checks

| Check | Result |
|---|---|
| Submit a Grill preview as work | **Pass.** Full draft equality includes purpose. |
| Submit a work preview as Grill | **Pass.** Same protection. |
| Omit `purpose` | **Pass.** Serde defaults to `Work`. |
| Unknown purpose value | **Pass.** Enum deserialization refuses it. |
| Edit the Spec after preview | **Pass for prompt fidelity.** The retained snapshot is used. |
| Missing or unreadable Spec | **Pass.** Refusal precedes launch side effects. |
| Ordinary work prompt and tool configuration | **Unchanged by this diff.** |
| Ordinary work Ledger intent | **Unchanged.** No purpose key is added. |
| Grill Ledger intent | **Pass.** Purpose is included inside the sealed intent. |
| External Ledger disclosure | **Pass.** Existing Task intent withholding still applies. |
| Vendored procedure and schema | **Pass.** Verified against the specified Orbit commit. |

One **pre-existing P3** remains worth noting. Work launches with no allocated port preview a placeholder and substitute the allocated port at submission. Therefore strict byte-for-byte prompt equality already does not hold for every work launch. This diff preserves that behavior. Grills avoid the discrepancy because their prompt does not contain the port.

## Test coverage

Before approval, I would require regression tests covering purpose swaps in both directions through `Launches::take`, a Spec edit between preview and submission, unreadable and symlinked Spec files, successful and failed Grill intent attribution, Claude restrictions after resume, ungated Claude containers, and a Grill followed by a normal work launch.

The new Claude test inspects `LaunchConfig` using a fixture callback. It provides useful coverage of configuration assembly, but does not establish that the real adapter or a resumed session refuses the tools.

This was a static, read-only review. I did not edit files, build the repository, run test suites or launch agents.

**NO-GO**
## Resolutions

- P1 resume: fixed. A Grill keeps no `LaunchRecord`, so it is not resumed after a restart
  (`resumable`, test `a_grill_thread_keeps_no_record_to_resume_from`); the note says so.
- P1 PowerShell: fixed. `PowerShell` is a shell tool in `CLAUDE_TOOLS`, so a Role without shell
  also refuses it (stricter only); the Grill test checks it.
- P2 MCP promise: fixed by wording. The note says MCP tools are not refused; `--help` of Claude
  Code 2.1.352 names no wildcard for `--disallowed-tools`, so no `mcp__*` pattern is passed.
- P2 Grill consumes the work claim: standing, introduced. The spec makes the Grill a
  `task_launch` on the Task's worktree, which claims the Task as every launch does; releasing it
  needs a Grill lifecycle the spec does not define. Owner question.
- P2 Spec hash: fixed. A Grill of a file whose hash is not the approved one is refused
  (`a_grill_of_a_spec_file_changed_since_its_approval_is_refused`).
- P2 disclosure: fixed in `SECURITY.md` (the Grill named as a fourth exception, with the sealed
  intent and Codex `exec` argv). The modal already shows the whole prompt.
- P3 modal purpose: fixed (`a_purpose_changed_on_an_open_modal_drops_the_preview_and_reads_one_for_the_new_purpose`).
- P3 skills: fixed. A Grill's preview lists no skills, since its prompt names none.
- P3 T010/T011 open: as stated in tasks.md.
