# Review round 2: spec 038, parts A, B and C

- **Date**: 2026-11-19
- **Brief**: `docs/superpowers/plans/2026-11-19-038-review-brief-round2.txt`
- **Command**: `codex exec --ephemeral --sandbox read-only -c model_reasoning_effort=high -o <file> - < <brief>` (codex-cli 0.169.0)
- **Tree**: this branch's working tree: the discovery module as committed in `49135458`, round 1's answers in `review-gate.md`, and the uncommitted `skills` capability
- **Verdict**: Part A NO-GO, Part B NO-GO, Part C NO-GO

The verdict, verbatim: everything after the last `tokens used` line of the run's output.

---

153,153
Read-only review of the working tree and the proposed changes. No tests or live agent hosts were run.

Part A — Board schema and Role saves

The column migration is correct across the stamp-5 shapes. A fresh file gets `tools`, `skills` and `board_rules` from the CREATE batch. A pre-012 file skips the batch, reads all six tools and `skills = []`, and adds both columns on its first successful Role save. A tools-only file takes the same path for `skills` alone. A file this build already saved preserves its values on reopen. `board_rules` can still be absent on a file upgraded through Role saves. An older stamp-5 build updates named columns, preserving `skills` on edits and taking `[]` on inserts. The later numbered step adds whichever columns are missing, the batch creates `board_rules` if needed, and the stamp commits with the schema. A fresh open by an older build then returns `FutureSchema`, as do guarded Role operations on an already-open 012-era handle. See `crates/tervin-work/src/store.rs:308,702,943,1025,1045,2204,2273,2304,2351` and `specs/012-coordinator/plan.md:334,374,402`.

The proposed save checks are appropriate: validate syntax, reject duplicates and more than 32 names, preserve order, and keep stored names when files move. The row fallback should return `[]` only for `InvalidColumnName`. A present column with malformed JSON or the wrong SQL type should produce a read error. See `specs/038-agent-skills/review-gate.md:34,54` and `crates/tervin-work/src/store.rs:3774`.

Round 1 — A1 is resolved for data preservation. A2 is resolved in the gate and runtime validation.

A-1. P2 — The staged rollout breaks the existing Role editor. Implement T018 while T024 and its dependent T022 are held, then open an existing Role, change its colour and save. `roleFromForm` still sends a draft without `skills`, so every ordinary save fails deserialization. T018 needs the existing form’s read and write support in the same change, even if the picker lands later. `specs/038-agent-skills/tasks.md:64,68,114`, `specs/038-agent-skills/review-gate.md:54`, `ui/src/surfaces/settings/useSettings.ts:431,455`, `ui/src/surfaces/settings/roles.tsx:161`.

A-2. P3 — The companion plan still misattributes the name restriction. A folder `café` with `name: café` produces the intended diagnostic about Tervin’s narrower rule. The main plan and research still describe that restriction as the format’s own. `specs/038-agent-skills/plan.md:37`, `specs/038-agent-skills/research.md:27`, `crates/agent-runtime/src/skills.rs:455,662`. [Agent Skills name rules](https://agentskills.io/specification#name-field)

Part B — Listing, bounds and host claims

The planned payload accounts for the serialized fields, including the host table, digests, scopes, directory details and `project_whole`. Skill text reaching the window is limited to frontmatter and diagnostics derived from it. The listing path has no file write, skill execution, MCP, `ctl` or network route. Capability stays at `Partial` or `Unsupported`, and a directory match does not report a load event. See `specs/038-agent-skills/review-gate.md:102,119,158`, `crates/tervin-app/src/commands.rs:300,3680`, `crates/tervin-app/src/lib.rs:1209` and `crates/agent-runtime/src/skills.rs:247,419,438`.

Round 1 — B3, B5 and B6 are resolved. B1’s original top-level enumeration and steady-state byte-read fixtures are fixed, but the bounds still fail below. B2’s original linked-child and hidden-link fixtures are fixed, but the user-scope bypass remains. B4’s two original false positives are fixed, and the replacement rule introduces a false negative.

B-1. P2 — Directory fan-out inside one skill escapes the entry budget. Clone a project containing a valid `.agents/skills/pdf/SKILL.md` and `.agents/skills/pdf/d000000/.keep` through `d099999/.keep`. The walk enumerates and queues all 100,000 directories before it descends into any of them and reaches the 512-file check. The outer entry limit sees only `pdf`. `crates/agent-runtime/src/skills.rs:555,711,741`, `specs/038-agent-skills/review-gate.md:131`.

B-2. P2 — Rejected reads can exceed the listing byte budget. Put nine skills `s0` through `s8` under `.agents/skills`, each with a valid `SKILL.md` and a one-byte `data.bin`. For each `data.bin`, grow it to 8 MiB plus one byte after the length check and before the read. Each read can consume 8 MiB plus one byte and return an error before debiting the budget. Across nine files, discovery reads more than 72 MiB under a 64 MiB cap. `crates/agent-runtime/src/skills.rs:794,809,824`.

B-3. P2 — A committed link at the skills directory still reaches the user pass. Open `/home/alice` as the project with `/home/alice` also the home directory. Let the checkout’s `.claude/skills` be a symlink to `/work/shared/skills`, which holds a valid `pdf/SKILL.md`. The project pass refuses the link. The user pass canonicalizes to `/work/shared/skills`, decides it is outside the project, follows the link and returns `pdf` as a user skill. The planned picker can offer it with project consent `Unasked`. Conversely, a regular `/home/alice/.copilot/skills/pdf/SKILL.md` in that checkout is suppressed by the user pass and never visited by the project pass, which has no `.copilot/skills` row. `crates/agent-runtime/src/skills.rs:136,152,355,367,509`, `specs/038-agent-skills/review-gate.md:137,206`.

B-4. P2 — The Claude Code filter excludes names outside the reserved namespace. A valid `.claude/skills/anthropic-skills-x/SKILL.md` with `name: anthropic-skills-x` loses Claude Code from `read_by`. The filter matches every `anthropic-skills` prefix. The documented reservation covers the exact name and the colon-delimited namespace. The new test pins the broader filter. `crates/agent-runtime/src/skills.rs:234,689`, `crates/agent-runtime/tests/skill_discovery.rs:311`, `specs/038-agent-skills/review-gate.md:149`. [Claude Code’s reserved skill names](https://code.claude.com/docs/en/skills#names-reserved-for-synced-skills)

B-5. P2 — The command can return relative paths where the contract promises absolute ones. With Tervin’s working directory `/work`, call `set_project_root("./repo")` and then `skills_list()` with a valid `/work/repo/.agents/skills/pdf/SKILL.md` on disk. The root is stored as supplied and the proposed command passes it through. The response carries `./repo/.agents/skills/pdf` as the folder, with relative project search paths too. `crates/tervin-app/src/commands.rs:8266,8337`, `crates/agent-runtime/src/skills.rs:366,569,697`, `specs/038-agent-skills/review-gate.md:102,119`.

Part C — Consent identity, coverage and freshness

On a complete scan of ordinary paths, the grant-time comparison binds the digest to the files read. Editing a byte before that scan causes the old digest to be refused. Editing it afterward leaves the stored digest tied to the earlier bytes, so a fresh scan reports `Stale`. The separate KV prefixes keep the `.tervin/` and skills grants independent. The four existing wrappers preserve current callers’ behavior when they keep the existing canonicalization and fallback, error handling, record format and deletion semantics. See `specs/038-agent-skills/review-gate.md:168,173,178,191` and `crates/tervin-app/src/state.rs:2061,2105,2116,2136,2154`.

Round 1 — C1, C4 and C6 are resolved. C2’s capped and oversized fixtures now refuse consent, but a scan can still report complete while omitting skills. C3’s ordinary switch between distinct UTF-8 projects is fixed, but the proposed key can still merge two projects. C5 remains open.

C-1. P1 — The sheet can grant consent without showing the bytes it covers. Put `echo one\n` in `.agents/skills/pdf/scripts/run.sh`, and put `Use the helper.\n` after the closing fence of a valid `pdf/SKILL.md`. Open the sheet and grant. The sheet carries frontmatter and a file inventory, so the script is represented by its path and nine-byte size and the instruction body is absent. The grant nevertheless covers both. If the script had contained `echo two\n` before listing, the same inventory would be shown and the command would accept that digest too. `specs/038-agent-skills/review-gate.md:119,182,211`, `specs/038-agent-skills/tasks.md:76`, `crates/agent-runtime/src/skills.rs:636,650,705`.

C-2. P1 — A project-wide grant can survive edits to an omitted skill. Put valid `SKILL.md` files in `.agents/skills/pdf` and `.agents/skills/hidden`. Give `hidden` mode `000` for the non-root app user and leave it readable to its owner through a privileged editor. The probe for `hidden/SKILL.md` returns `PermissionDenied`, which is treated as absence. Grant from that listing, then change one byte in `hidden/SKILL.md` while the folder remains inaccessible to the app. The scan still returns `Read`, `project_whole = true` and the same digest, so consent remains `Given`. `crates/agent-runtime/src/skills.rs:376,555,581,599`, `specs/038-agent-skills/review-gate.md:197`.

C-3. P1 — The same completeness failure occurs in a readable clone. Put a valid `.claude/skills/pdf/SKILL.md` beside `.gemini/skills/SKILL.md` with `name: skills` and `description: Reviews changes.` Gemini CLI documents and implements discovery at that exact path. Tervin skips the root-level file because it scans only child folders. Grant, then change one byte in that file. The grant remains `Given` and the window still omits the Gemini skill. `crates/agent-runtime/src/skills.rs:121,568,599`, `specs/038-agent-skills/research.md:32`, `specs/038-agent-skills/review-gate.md:197`. [Gemini CLI discovery paths](https://geminicli.com/docs/cli/tutorials/skills-getting-started/#verify-discovery) · [Gemini CLI loader](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/skills/skillLoader.ts)

C-4. P1 — Lossy canonical keys can transfer a grant between projects. On a byte-preserving filesystem, create `/work/p\xff` with a literal `0xff` byte and `/work/p�` with literal U+FFFD. Give both identical relative skill trees, and open them through the UTF-8 aliases `/work/a` and `/work/b`. Grant through A, then list B. The generalized key helper renders both canonical roots as `/work/p�`, and the relative digests match. B reads `Given` without its own consent. The proposed string project check also cannot distinguish them if it uses the same rendering. `crates/tervin-app/src/state.rs:2105,2116`, `crates/agent-runtime/src/skills.rs:376,394`, `specs/038-agent-skills/review-gate.md:168,178`.

C-5. P2 — User files can make unchanged project consent stale. Grant a project containing `.claude/skills/pdf/SKILL.md` and an 8 MiB `data.bin`. Then add seven valid user skills under `~/.claude/skills`, each with its own 8 MiB `data.bin`. Their files and manifests consume enough of the shared budget that the unchanged project asset no longer fits. The project skill becomes a problem and its grant reads `Stale`, despite the plan’s claim that the digest depends only on the project. `crates/agent-runtime/src/skills.rs:71,355,374,479,800`, `specs/038-agent-skills/review-gate.md:191`.

C-6. P2 — The picker still offers a project skill after consent becomes stale or is withdrawn. Open it with `Given` for `pdf`, change `scripts/run.sh` from `echo one\n` to `echo onf\n`, then select `pdf` and save. The picker uses the opening response and the save accepts the name on syntax alone. The same sequence works after withdrawal in another window. Deferring prompt composition leaves the picker as the action the consent rule must govern in this build. `specs/038-agent-skills/review-gate.md:75,81,206`, `specs/038-agent-skills/spec.md:69,77`.

C-7. P2 — An in-flight grant can undo a completed withdrawal. Start a grant for a freshly listed digest in window A and pause it after discovery but before the KV write. Withdraw in window B and let that call finish. Resume A. Its unconditional write restores `Given`, even though the later action was withdrawal. The proposed flow has no ordering check between the slow scan and the shared record write. `specs/038-agent-skills/review-gate.md:178,186`, `crates/tervin-app/src/state.rs:2136,2149,2154`, `crates/tervin-app/src/commands.rs:9563`.

Part A: NO-GO
Part B: NO-GO
Part C: NO-GO
