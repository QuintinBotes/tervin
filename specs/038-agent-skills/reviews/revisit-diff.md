# Diff review, 2026-12-17

One Codex review (gpt-6.3-astra, read-only, ephemeral, reasoning high) of `origin/v3-p4-models..b4018554`. What was done about each finding is in `../review-gate.md`, "Diff review findings".

## Brief

You are doing a correctness review of a built change, read-only, in the Tervin repository (this working tree, branch feat-skills). Do not modify any file. The change is `git diff origin/v3-p4-models..HEAD` (four commits for spec 038, agent skills, issue #139). Read the diff with git, and read the surrounding code it touches.

What was built: discovery fixes in crates/agent-runtime/src/skills.rs (a user skill linked into the project is labelled Project; read_by per skill; an unreadable entry makes the listing Partial); a read-only IPC command `skills_list` (crates/tervin-app/src/commands.rs) and a Settings group (ui/src/surfaces/settings/skills.tsx); a Thread panel list of skills (ui/src/components/ThreadPanel.tsx) using `SessionMetadata.skills` from Claude Code's init event (crates/agent-runtime/src/claude/normalize.rs); board schema step 10 adding `roles.skills` (crates/tervin-work/src/store.rs, crates/tervin-app/src/work.rs RoleDraft/save_role); and in crates/tervin-app/src/work.rs a launch that resolves each skill a Role names (resolve_skills), shows them in LaunchPreview.skills, adds a `Skills:` line to the prompt, records `unresolved_skills` in the Run's intent, and refuses a stale preview before the claim and again before start. The plan and its earlier findings are in specs/038-agent-skills/review-gate.md (section "Revisit, 2026-12-17" and the findings after it).

Report correctness problems introduced by this diff: data loss, a project's file named or offered as the user's, a skill reported loadable that the host cannot load, a stale preview launched, a migration wrong on a file shape that exists, a payload reaching a reader it should not, a UI state that misleads. Grade each P1 (must fix), P2 (should fix), P3 (minor). A P1 or P2 needs a concrete input that triggers it and the file:line it rests on. Leave out problems that predate this diff. End with one line: "Verdict: GO|NO-GO".

## Verdict, verbatim

# Correctness review — Spec 038

**Two P1 findings and six P2 findings remain.** I reviewed the requested Git diff and isolated the four skills commits from the unrelated handoff changes that have since landed on `origin/v3-p4-models`.

## P1 — Must fix

### 1. Gemini can still select an unconsented project skill

**Input:** Install `~/.gemini/skills/skills/SKILL.md` with `name: skills`. Commit `.gemini/skills/SKILL.md` with the same name and different instructions. Launch a Gemini Role naming `skills`.

Discovery records the project file as a problem whose filename is `SKILL.md`. The collision check compares that filename with `skills`, then probes `.gemini/skills/skills`, which does not exist. The personal skill resolves and the prompt names it.

Gemini loads the root-level file and gives workspace skills precedence. Both launch checks miss the collision.

**Evidence:** `crates/tervin-app/src/work.rs:5337-5352`, `crates/agent-runtime/src/skills.rs:668-676`, `crates/agent-runtime/tests/skill_discovery.rs:536-554`, `specs/038-agent-skills/research.md:43`.

The resolver needs to account for host-loadable project entries that discovery represents as problems.

### 2. Opening a repository subdirectory bypasses the personal-skill ownership check

**Input:** Open `/repo/app` as the project. Have a personal `~/.agents/skills/pdf/SKILL.md` symlink pointing to `/repo/docs/pdf/SKILL.md`, a tracked file in the same clone. Launch a Codex Role naming `pdf`.

`reaches_into` checks the canonical target against `/repo/app`. The target lies outside that directory, so discovery labels the skill `User` and the picker offers it. The launch's ancestor check only looks for conventional skill directories. It misses `/repo/docs/pdf`, and the checkout check still sees the personal link pointing outside its own checkout.

A file supplied by the clone is consequently offered as personal and named in the prompt.

**Evidence:** `crates/agent-runtime/src/skills.rs:367,445-450,807-810`, `crates/tervin-app/src/work.rs:5532-5550,5317,5345-5352`, `ui/src/surfaces/settings/roles.tsx:134-136`. Opening a nested project is explicitly supported by `crates/tervin-app/tests/task_launch.rs:1422-1459`.

Use the enclosing repository boundary for ownership checks where the selected project is nested.

## P2 — Should fix

### 3. A stable difference between the working tree and launch base makes retry impossible

**Input:** Install personal `~/.agents/skills/pdf`. Have a committed project `.agents/skills/pdf` on `main`, then delete it locally without committing. Preview and launch against `main`.

The preview resolves the personal skill. The checkout correctly refuses it. Reading the preview again produces exactly the same resolved result, so every retry fails. The reverse case also fails when an untracked project skill makes the preview unresolved and the checkout resolves it.

The existing test verifies the first refusal but never exercises the next preview.

**Evidence:** `crates/tervin-app/src/work.rs:5849-5857,6385-6401`, `crates/tervin-app/tests/task_launch.rs:3883-3910`, `ui/src/components/LaunchModal.tsx:242`.

Preview should account for the selected base, allowing the person to proceed with a genuinely unresolved name.

### 4. A profile can move Claude's configuration without invalidating skill resolution

**Input:** Start Tervin with `CLAUDE_CONFIG_DIR=/tmp/other-account`. Configure a Claude profile with `secrets_from_env = ["CLAUDE_CONFIG_DIR"]` and an empty `env`. Install `pdf` only under `~/.claude/skills`.

Resolution checks `profile.env` and declares `pdf` resolved. `resolved_env()` passes through the alternate configuration directory and deliberately exempts it from removal. Claude receives that environment and cannot find the personal skill Tervin named.

**Evidence:** `crates/tervin-app/src/work.rs:5306,5856,5876,6108,6330`, `crates/agent-runtime/src/profile.rs:270-295`, `crates/agent-runtime/src/claude/mod.rs:764-767`.

Check the effective retained launch environment, accounting for removals and pass-through values.

### 5. A project skill for an unrelated host suppresses a valid personal skill

**Input:** Install personal `~/.agents/skills/pdf` and commit `.claude/skills/pdf` in the project. Launch Codex.

The first `in_project` predicate matches every project skill with that name regardless of `read_by`. Codex therefore receives no `Skills:` line, and the preview incorrectly says Codex may load the project's Claude-only skill instead.

The repository's own Codex observation confirms it does not read `.claude/skills`.

**Evidence:** `crates/tervin-app/src/work.rs:5337-5357`, `crates/agent-runtime/src/skills.rs:88-103`, `specs/038-agent-skills/research.md:69-83`.

Apply the selected host's directory rules to project skills and problems as well as ancestor probes.

### 6. The Thread inspector reports skills from the wrong checkout

**Input:** Launch a Thread in an isolated worktree from a base without `review`. Add `.claude/skills/review` to the open project's working tree. Expand Skills on the isolated Thread.

`skills_list` always walks `state.project_root()`. The inspector supplies only a runtime ID and reported names, despite having the Thread's actual working directory available. It displays `review` as found on disk for this Thread. A skill present only in the launch checkout has the opposite problem.

The component also retains the first response without checking the Thread or project identity.

**Evidence:** `crates/tervin-app/src/commands.rs:5313-5319`, `ui/src/components/ThreadPanel.tsx:832,1117,2943-2968`.

Scope discovery to the Thread's actual placement and invalidate cached results when that placement changes.

### 7. Settings conceals the frontmatter it promises to show

**Input:** Add a valid project skill containing `allowed-tools: Bash(*)` and an otherwise ordinary name and description.

The IPC returns the frontmatter, but the Settings row never renders it. The user sees the description, readership and script count without the host-specific declaration the review gate explicitly intended them to inspect.

**Evidence:** `ui/src/surfaces/settings/skills.tsx:89-111`, `specs/038-agent-skills/review-gate.md:181-183`, `specs/038-agent-skills/research.md:60-64`, `docs/AGENTS.md:931-936`.

Provide an expandable view of the original frontmatter and actual folder path.

### 8. The final freshness check precedes a potentially lengthy checkpoint

**Input:** Preview a personal `pdf` skill. Launch against a large repository and replace `pdf/SKILL.md` while Tervin is taking the pre-prompt checkpoint.

The checkout comparison has already passed. The production `start` callback acquires a lock and captures the worktree checkpoint before invoking `runtime.launch`. Nothing rechecks the digest after that work.

This leaves an avoidable interval in which the reviewed implementation can change before the runtime is even invoked.

**Evidence:** `crates/tervin-app/src/work.rs:6385-6401,6967-6988`, `crates/tervin-app/src/checkpoints.rs:44-60`.

Perform the last freshness check after checkpoint capture, immediately before runtime launch.

## P3 — Minor

- **A failed Thread skills read cannot recover.** Closing and reopening after a transient IPC failure can receive a successful response, but `unread` remains populated and takes precedence over `view`. `ui/src/components/ThreadPanel.tsx:2945-2954`.
- **Partial listings can give the wrong explanation.** Directory iteration errors now produce `Partial`, but Settings always describes that state as exceeding Tervin's bound. `crates/agent-runtime/src/skills.rs:615-619`, `ui/src/lib/strings.ts:2168`.
- **Relabelled skills can display a nonexistent project directory.** A personal `.agents/skills/notes/SKILL.md` linked to `project/docs/notes/SKILL.md` is correctly classified as project-owned, but Settings describes it as being in the project's `.agents/skills`. The actual folder is available in the payload. `ui/src/surfaces/settings/skills.tsx:18-21,97-99`.

## Checks that passed

- Applied step 10's column addition to in-memory copies of all 11 historical SQLite fixtures. Existing Role values survived and acquired `[]`. The version-10 fixture retained its saved skill.
- The field-level Role merge and transactional launch claim include `skills`.
- The MCP and `ctl` Run readers both use `disclosure::run_row`, which withholds the entire task launch intent, including `unresolved_skills`.
- I found no independent prompt-line injection through a successfully resolved skill name.

I excluded the previously documented optional-`opened` overwrite issue and unrelated handoff differences. No files were modified. I did not run the Rust or DOM suites or launch live hosts.

Verdict: NO-GO