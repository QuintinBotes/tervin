# Review round 3: spec 038, parts A and B

- **Date**: 2026-11-19
- **Brief**: `docs/superpowers/plans/2026-11-19-038-review-brief-round3.txt`
- **Command**: `codex exec --ephemeral --sandbox read-only -c model_reasoning_effort=high -o <file> - < <brief>` (codex-cli 0.169.0)
- **Tree**: `d7c46e90` (the plan as of `7f15bfac`, discovery as of `d42c869d`, the `skills` capability), with part B's Settings group drafted and uncommitted in the working tree
- **Verdict**: Part A NO-GO, Part B NO-GO. Part C was taken out after round 2 and not reviewed.
- **Outcome**: the cap. Parts A and B are taken out; plan.md records the findings and tasks.md defers their tasks.

The verdict, verbatim: everything after the last `tokens used` line of the run's output.

---

182,263
Read-only review of the plan and working tree. No files were changed. I did not run tests or live agent hosts.

Part A

A-1 remains open in the rollout, P2. The gate puts the required draft field and the form’s read and write support in the same commit, but the task list puts the field in T018 and the form work in T022, which still depends on deferred T024. Land T018 as listed, open an existing Role, change its colour, and save. The form omits skills and the host rejects the draft before writing it. The gate’s same-commit change would preserve the list on this save, including names whose folders have disappeared. See specs/038-agent-skills/review-gate.md:54 and :75, specs/038-agent-skills/tasks.md:64, :68 and :117, and ui/src/surfaces/settings/useSettings.ts:455.

A-2 is resolved. The plan, research, and diagnostic for café now identify the ASCII restriction as Tervin’s narrower rule. See specs/038-agent-skills/plan.md:38, specs/038-agent-skills/research.md:27, and crates/agent-runtime/src/skills.rs:705.

The column migration is correct for the supported stamp-5 shapes. A fresh file gets both columns. An existing file with neither column or with tools alone reads skills as an empty list, then adds any missing column on its first successful Role save. A file with both preserves its stored list. The presence of board_rules does not affect the Role path. Older stamp-5 upserts preserve skills on updates and take the empty default on inserts. The proposed later shaped step fills the missing columns and commits with the new stamp. A fresh older open then refuses the file, as do guarded Role operations on an already-open 012-era handle. A pre-012 handle has no per-operation guard, but its named-column upsert still preserves skills through this additive migration. See crates/tervin-work/src/store.rs:308, :578, :702, :943, :1045, :2204, :2273 and :3774, and specs/012-coordinator/plan.md:374.

P1 — An ordinary save from a stale editor erases a newer skill list. Open the same Role in two windows while its skills are []. In window B, add the personal skill pdf and save. In window A, change only the colour and save. A submits its original [] as a valid required field. The host reads the current Role, builds the replacement from the draft, and the upsert clears B’s saved list. The stamp guard protects the schema version and cannot detect a stale draft. See specs/038-agent-skills/review-gate.md:54 and :75, ui/src/surfaces/settings/roles.tsx:161 and :273, crates/tervin-app/src/work.rs:3294 and :3312, and crates/tervin-work/src/store.rs:2204.

Part B

B-1 is resolved. The original wide skill folder hits the 2,000-entry limit inside the skill walk, before the walk can queue all 100,000 directories. See crates/agent-runtime/src/skills.rs:754 and :767.

B-2 is partly resolved, P2. The original oversized reads now debit the budget on the growth-error path. The cap still fails on a read error. For nine files whose metadata each reports 8 MiB, let each reader return 127 successful 64 KiB chunks and then EIO. Discovery reads more than 71 MiB from those files alone, because the error exits before the debit. Even on the growth path, a zero-length file reached with zero budget can grow by one byte after the metadata check and be read through take(1). Saturating subtraction leaves the budget at zero. See crates/agent-runtime/src/skills.rs:850, :865 and :880.

B-3 is partly resolved, P1. The original committed .claude/skills link is refused when home is the project, and .copilot/skills is now scanned. But clone a dotfiles repository into /home/alice, open it as the project, and give it a regular .copilot/skills/pdf/SKILL.md with name pdf and description “Reads PDFs.” Discovery applies the project’s link rules while still returning scope user. The planned Roles picker can therefore offer the checkout’s skill. This also blocks Part A’s picker. See crates/agent-runtime/src/skills.rs:381, :397 and :731, crates/agent-runtime/tests/skill_discovery.rs:426, and specs/038-agent-skills/review-gate.md:81.

B-4 is resolved in discovery. anthropic-skills-x retains Claude Code in read_by. The filter withholds the exact reserved names, and the test covers the original input. See crates/agent-runtime/src/skills.rs:240 and :732 and crates/agent-runtime/tests/skill_discovery.rs:312.

B-5 is resolved for the original relative project root, but the absolute-path contract remains open, P2. Start the Unix app in /work with HOME=home and a valid /work/home/.agents/skills/pdf/SKILL.md. The pinned dirs-sys accepts that relative HOME. The plan makes only the project root absolute, so the returned user folder is home/.agents/skills/pdf and the user search paths are relative too. See specs/038-agent-skills/review-gate.md:113 and :174, crates/agent-runtime/src/skills.rs:371 and :740, and dirs-sys 0.5.0 src/lib.rs:33.

P1 — A home link into a clone reclassifies a project skill as personal. Open /work/repo with home /home/alice. Let /home/alice/.claude/skills point to /work/repo/.claude/skills, which contains a committed, valid pdf/SKILL.md. The user pass compares the unresolved home-side path with the canonical project root, follows the link, and returns a second copy of pdf with scope user. The planned picker can offer that copy. For a stable checkout, the direct project pass refuses symlinks at the configured directory components, the skill folder, and entries inside it. The user pass defeats that guarantee through the alias. See crates/agent-runtime/src/skills.rs:363, :381, :533 and :783 and specs/038-agent-skills/review-gate.md:81 and :148.

P2 — The whole-list byte limit disagrees with the implementation. Put five valid skills in ~/.agents/skills and five in the checkout’s .agents/skills, each with an 8 MiB asset. Both sets fit their independent budgets and discovery reads more than 80 MiB in one call. The separate budgets fix the original interference between scopes, while the gate still promises 64 MiB across the entire listing. See specs/038-agent-skills/review-gate.md:142 and :176 and crates/agent-runtime/src/skills.rs:365 and :393.

P2 — The window drops the inside_project search state. Open /home/alice as both home and project with a regular .claude/skills/pdf/SKILL.md. Discovery returns inside_project for the user search row. That variant is absent from the TypeScript union and the renderer’s switch falls through, so the row is blank. See crates/agent-runtime/src/skills.rs:389, ui/src/lib/api.ts:2525 and ui/src/surfaces/settings/useSettings.ts:762.

P2 — Settings keeps showing the previous project’s skills after a project switch. Open the Skills group on /work/a with only .agents/skills/pdf/SKILL.md, then switch to /work/b with only .agents/skills/review/SKILL.md while the group stays open. The mount-only request leaves pdf labelled “This project’s.” The component ignores the response’s project_root. See ui/src/surfaces/settings/skills.tsx:18 and :58, ui/src/App.tsx:1263 and :4046, and ui/src/surfaces/settings/useSettings.ts:734.

The proposed response matches the fields listed across the gate’s response declaration and payload notes, including the host table, digests, and project_whole. The production path reads and hashes files and returns the declared metadata, frontmatter, and diagnostics to the local window. I found no write, copy, link creation, process, MCP, ctl, or outbound send route in that path. Host claims remain directory matches and capability stays Partial or Unsupported. See specs/038-agent-skills/review-gate.md:120, :137 and :185, crates/tervin-app/src/commands.rs:300 and :3680, and crates/agent-runtime/src/skills.rs:442 and :828.

Part A: NO-GO
Part B: NO-GO
