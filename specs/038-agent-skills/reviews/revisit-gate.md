# Revisit review: spec 038, parts A, B, D and T014 (the gate)

- **Date**: 2026-12-17
- **Brief**: the revisit section of `review-gate.md`, sent as written below
- **Command**: `codex exec -m gpt-6.3-astra --sandbox read-only --ephemeral -c model_reasoning_effort=high -o <file> - < <brief>`
- **Tree**: `3d75f993` plus the revisit plan, with part B being drafted in the working tree
- **Verdict**: NO-GO on each part, with findings. Under the owner's rule of 2026-12-10 the real P1 and P2 findings are fixed, each with a test, and the parts are built; what was done with each is in `review-gate.md`, "Revisit findings".

## Brief

```text
You are reviewing a design plan for correctness, read-only, in the Tervin repository (this working tree, branch feat-skills, cut from origin/v3-p4-models). Do not modify any file.

Read specs/038-agent-skills/review-gate.md, especially the final section "Revisit, 2026-12-17", which plans four protected changes: Part B (a read-only IPC command `skills_list` and a Settings group), Part A (board schema step 10 adding `roles.skills`, `Role.skills`, a required `RoleDraft.skills`, merged in `Board::save_role_over`), Part D (a `Skills:` line in the task launch prompt, `LaunchPreview.skills`, `unresolved_skills` in the Run's intent, a stale-preview check at launch), and T014 (`SessionMetadata.skills` from Claude Code's init event). Earlier rounds are in specs/038-agent-skills/reviews/round1.md to round3.md; the plan answers round 3's open findings in the revisit.

Check the plan against the code it names: crates/agent-runtime/src/skills.rs (discovery, built), crates/tervin-work/src/store.rs (SCHEMA_VERSION, UPGRADES, save_role_over, role_from_row), crates/tervin-app/src/work.rs (RoleDraft, save_role, LaunchPreview, launch_prompt, preview_launch, attempt_launch, LaunchIsolation), crates/tervin-app/src/disclosure.rs (#254's withholding of task launch intents), crates/agent-runtime/src/claude/normalize.rs (init parsing), ui/src/surfaces/settings/ (roles.tsx, useSettings.ts, SettingsSurface.tsx).

Report correctness and design problems in the plan: data loss, a project's file named or offered as the user's, a prompt line an attacker-controlled name could shape, a stale preview launched, a migration that is wrong on a file shape that exists, a payload crossing to a reader the plan says it does not reach. Grade each P1 (must fix before building), P2 (should fix), P3 (minor). A P1 or P2 needs a concrete input that triggers it and the file:line it rests on. End with one line per part: "Part B: GO|NO-GO", "Part A: GO|NO-GO", "Part D: GO|NO-GO", "T014: GO|NO-GO".
```

## Verdict, verbatim

# Review verdict

The revisit resolves several earlier findings, including the schema numbering, the ordinary two-window editor conflict, and the original whole-directory symlink case. **Three P1 findings remain.** The most consequential is that a project skill can still be presented as personal and named in a launch prompt.

I reviewed `feat-skills` at `3d75f993`, including the working-tree plan. Part B implementation changes appeared during the review. I checked those where available and distinguish them from the written design below.

## Part B — Discovery, IPC and Settings

### B-1 — P1. A linked skill folder still makes a project's skill personal

Open `/work/repo` with home `/home/alice`. Put a valid skill at `/work/repo/.claude/skills/pdf/SKILL.md`. Make `/home/alice/.claude/skills` a regular directory containing a `pdf` symlink to that project folder.

Discovery checks whether the **skills directory** resolves inside the project. It does not repeat that check for the individual skill folder. The user pass follows the link and returns `pdf` with `Scope::User` and Claude Code in `read_by`. The project pass also returns it with `Scope::Project`.

The same problem occurs with a regular personal `pdf` folder whose `SKILL.md` links into the checkout. The picker can offer it, and Part D can name it without consent.

Check provenance at the individual folder and followed-entry boundaries. A skill whose provenance cannot be established should be ineligible for personal attachment.

**Evidence:** `crates/agent-runtime/src/skills.rs:387-408,630-640,708,753-764,805-811`, `crates/agent-runtime/tests/skill_discovery.rs:242-260,472-499`, `specs/038-agent-skills/review-gate.md:305-306,330-343`.

### B-2 — P2. Correcting ownership loses a real host reader

Open the home directory as the project with a regular `~/.copilot/skills/notes/SKILL.md`.

Discovery correctly assigns project ownership. It then calculates `read_by` using that reassigned scope. Copilot's `.copilot/skills` row exists only under `User`, so `read_by` becomes empty. Settings says no confirmed host reads this directory even though the directory is Copilot's documented personal location.

Keep the directory's documented readership separate from the ownership used for attachment eligibility.

**Evidence:** `crates/agent-runtime/src/skills.rs:136-143,396-408,753-759`, `crates/agent-runtime/tests/skill_discovery.rs:440-468`, `ui/src/surfaces/settings/skills.tsx:24-28`.

### B-3 — P2. A failed enumeration can produce a complete-looking list

Give a project skills directory a readable `pdf` folder and another entry for which directory iteration or the entry metadata lookup returns an I/O error.

`entries.flatten()` discards iteration errors. The failed `symlink_metadata` branch also silently continues. The directory can remain `Read`, with no problem and `project_whole = true`. Settings reports a complete-looking result despite the omitted entry.

Propagate enumeration failures into `Partial` or `Unreadable` and record identifiable entry failures as problems.

**Evidence:** `crates/agent-runtime/src/skills.rs:410-428,601-610,627-629`, `ui/src/surfaces/settings/skills.tsx:73-85`.

### B-4 — P3. Two remaining contract discrepancies

- The final growth-detection read can consume one byte beyond the remaining scope budget. The maximum overrun is now one byte per scope. The previous repeated-read accounting problem is fixed. `crates/agent-runtime/src/skills.rs:878-898`.
- The written plan compares an abbreviated `project_root` with the window's unabbreviated root. For `/home/alice/repo`, those are `~/repo` and `/home/alice/repo`. The emerging implementation already addresses this with `project_key`. Update the gate to describe that contract. `specs/038-agent-skills/review-gate.md:124,317-320`, `crates/tervin-app/src/commands.rs:5293-5306,8752,8770`, `ui/src/surfaces/settings/skills.tsx:47-69`.

The five directory states and ordinary project-switch invalidation are accounted for in the emerging implementation.

## Part A — Board schema and Role editor

### A-1 — P2. An accepted edit can still erase a newer skill list

Start with Role `r` holding `skills: []`. Window B adds `pdf` and saves. Submit an otherwise valid older colour-change draft with `id: "r"`, `skills: []`, and no `opened`.

`RoleDraft.opened` remains optional. `save_role` routes that draft through the unconditional upsert, bypassing `save_role_over`. The newer list is erased.

The planned Settings form supplies `opened`, so the original ordinary-editor reproduction is fixed. The IPC edit contract still accepts the destructive case, and there is an existing integration test exercising an edit without `opened`.

Require a matching `opened` snapshot for edits. Keep it absent for creation.

**Evidence:** `crates/tervin-app/src/work.rs:764-768,4411-4425,4454-4457`, `crates/tervin-work/src/store.rs:2808-2813,2824-2831`, `crates/tervin-app/tests/roles_and_what_a_delete_costs.rs:224-245`, `ui/src/surfaces/settings/useSettings.ts:519-531`.

### A-2 — P1 dependency. The personal-only picker inherits B-1

The `pdf` fixture in B-1 passes the proposed picker filter. Validating its syntax at save cannot recover its actual origin. Fix B-1 before enabling attachment.

### Migration assessment — GO independently

I checked the proposed `ALTER TABLE` on **in-memory copies of all 11 historical SQLite fixtures**, including both version-3 and both version-6 shapes. Every existing Role retained its previous values and acquired `skills = '[]'`.

The numbered step is sound for the represented file shapes. Fresh files use the updated creation batch, older files run the shaped step, and schema-9 builds refuse schema 10. I found no migration defect requiring another repair step.

The ordered list can use the existing field-level merge. An unchanged list preserves the newer stored value, and different concurrent edits conflict.

**Evidence:** `crates/tervin-work/src/store.rs:58,181-200,246-248,389-408,866-927,1097-1126,1204-1212,2824-2831,2880-2895`, `crates/tervin-work/tests/schema_fixtures.rs:12-26`.

**P3:** Explicitly include both clauses of `write_role` in the implementation checklist, and update the schema sentence in `CLAUDE.md` in the same commit. The repository has an executable consistency check for that sentence. `crates/tervin-work/src/store.rs:4811-4843`, `CLAUDE.md:543`, `ui/src/design/docs-consistency.test.ts:1026-1044`.

## Part D — Launch resolution, prompt and Run

### D-1 — P1. A Role changed after preview can launch its old skills

Preview a Role naming `["pdf"]`. In another window, change only its skills to `["review"]`. Leave both personal skills installed and submit the original preview.

The retained `PreparedLaunch.role` still names `pdf`. Rediscovery against that snapshot returns the same resolution. The board's transactional claim compares permission, name, instructions, glyph and colour. It has no comparison for skills.

The claim therefore succeeds and the launch can send the superseded `pdf` request.

Add ordered `stored.skills != shown.skills` to `claim_task_launch`'s existing transactional Role comparison. Test it with the existing stale-Role test pattern, asserting no claim, no Run and no agent start.

**Evidence:** `crates/tervin-app/src/work.rs:5232-5233,5484-5489,5930-5947,6062-6071`, `crates/tervin-work/src/store.rs:2109-2130`, `crates/tervin-app/tests/task_launch.rs:3375-3410`, `specs/038-agent-skills/review-gate.md:355-358`.

### D-2 — P1. A personal name can select a project's unconsented skill

Install personal `~/.gemini/skills/pdf/SKILL.md`. Give the launched checkout `.gemini/skills/pdf/SKILL.md` with different instructions. Launch a Gemini profile with a Role naming `pdf`.

The proposed existential user-scope check succeeds and emits `Skills: ["pdf"]`. The repository's own host research records Gemini's workspace precedence over personal skills. The name therefore requests the project implementation.

The same issue can arise when the currently open branch has no collision but the selected launch base contains the project skill. The launch creates a separate checkout from that base.

Treat a name as unresolved whenever the effective host can select an unconsented project implementation. Evaluate collisions against the reviewed launch checkout, including relevant repository ancestors. Where precedence or catalog completeness cannot establish a personal resolution, report that uncertainty.

**Evidence:** `specs/038-agent-skills/research.md:41-44`, `specs/038-agent-skills/review-gate.md:305-306,338-348`, `crates/agent-runtime/src/skills.rs:105-135,457-467`, `crates/tervin-app/src/work.rs:5342-5360,5383-5387,5959-5966`.

### D-3 — P2. The launch process can have a different home

Install `~/.agents/skills/pdf` on the Mac and launch a Codex container with no extra skill mounts.

The planned resolver sees the Mac's personal skill and declares it resolved. The container runs with a temporary `/home/agent` and has no access to that folder. A worktree profile overriding `HOME` can produce the same discrepancy.

Resolve against the retained profile's effective environment and isolation plan. If personal skill visibility cannot be established, leave the name unresolved.

**Evidence:** `specs/038-agent-skills/review-gate.md:360-362`, `crates/tervin-app/src/work.rs:4868-4884,5676,6086,6136`, `crates/agent-runtime/src/isolation.rs:470,475-491,3030-3035`, `crates/agent-runtime/src/profile.rs:256-262`.

### D-4 — P2. The stale check cannot establish the stated deletion guarantee

Preview a valid personal `pdf`. Submit, then delete it after the pre-claim discovery finishes while Git creates the worktree.

The retained resolution still says `resolved: true`. Checkout, notes, port allocation and prompt reconstruction follow the check. The runtime can receive `pdf` after it has disappeared.

Also, replacing one personal `pdf` with another leaves the proposed `{name, resolved, reason}` unchanged. That comparison detects availability changes only.

Recheck effective resolution as late as practical before submission. Define the freshness guarantee precisely. If replacement of the selected implementation matters, retain its identity and digest privately in `PreparedLaunch`.

**Evidence:** `specs/038-agent-skills/review-gate.md:338-341,355-358`, `crates/tervin-app/src/work.rs:5882-5888,5930-5937,5959,6053-6072,6138`, `crates/agent-runtime/src/skills.rs:275-276`.

### Prompt and disclosure assessment

I found **no independent prompt-line injection through a resolved skill name**. Exact matching against a successfully parsed discovery row constrains the name to Tervin's ASCII rule. JSON serialization further preserves the line structure. Keep that exact-match requirement even for Roles read from manually altered SQLite rows.

I also found **no route carrying `unresolved_skills` through the MCP or `ctl` Run readers**. `caused_by` attaches the Task ID before the claim, both success and failure use the same intent builder, and both external readers use `disclosure::run_row`. They receive the withholding marker and character count. The separately governed prompt-event disclosure remains a distinct channel.

**Evidence:** `crates/agent-runtime/src/skills.rs:507-522,727-739`, `crates/tervin-app/src/work.rs:5891-5897,5925-5929,6142,6206`, `crates/tervin-app/src/disclosure.rs:370-380,543-548`, `crates/tervin-app/src/mcp_server.rs:543-547`, `crates/tervin-app/src/ctl.rs:1278-1285`.

## T014 — Claude Code's init report

### T014-1 — P2. The plugin parser reads a different JSON shape

The recorded init event contains `skills: ["deep-research","design",…]`. Its plugins are objects containing `name`.

Following the plugin extraction literally discards every skill string because `v.get("name")` returns nothing. Use the existing `string_array(value.get("skills"))` helper, then copy the result through `session_metadata`. Preserve namespaced host-reported names even when they fall outside Tervin's attachment rule.

**Evidence:** `crates/agent-runtime/tests/fixtures/claude-stream/tool-deferred.jsonl:1`, `crates/agent-runtime/src/claude/normalize.rs:413-422,2031-2040`, `crates/agent-runtime/src/claude/mod.rs:1213-1223`, `crates/agent-runtime/tests/skill_discovery.rs:796-801`, `specs/038-agent-skills/review-gate.md:379-381`.

### T014-2 — P2. A reported name does not identify a discovered folder

Give Claude Code personal and project skills both named `review`, with different contents. Its init event contains `skills: ["review"]`.

The proposed inspector's name match marks both folder rows as reported. The event establishes that the host reported the name, without identifying which folder supplied it. The same ambiguity applies to a bundled skill sharing a discovered name.

Present the report at name level or explicitly mark its source as unconfirmed when multiple candidates exist. Keep the distinction between discovery and use.

**Evidence:** `crates/agent-runtime/tests/skill_discovery.rs:95-108,796-801`, `specs/038-agent-skills/research.md:97-100`, `specs/038-agent-skills/review-gate.md:379-383`.

---

No files were modified by this review. The SQLite check used immutable source fixtures and in-memory databases. I did not run the Rust or DOM suites or launch live hosts.

Part B: NO-GO  
Part A: NO-GO  
Part D: NO-GO  
T014: NO-GO