# Review of `35713c0fa`

**NO-GO.** The ordinary launch path checks the right files, but there are cases where the flag reaches Muse without a valid answer for the workspace it opens. The second check also accepts some incomplete listings.

I reviewed `git show HEAD`, the plan, the relevant architecture sections, the surrounding launch and persistence code, and the tests. This was a static, read-only review. I changed no files and ran no tests, Muse, Claude or other agents.

## P1 — Trust without a valid answer

### 1. An untrusted resume can establish a false record for a later trusted resume

`crates/tervin-app/src/muse_trust.rs:225–233`  
`crates/tervin-app/src/commands.rs:9319–9323, 9933–9947`  
`crates/agent-runtime/src/muse/mod.rs:1699–1702, 1775–1777`

A concrete sequence:

1. Muse has a durable session in folder A that Tervin has never recorded.
2. The person agrees to the files in B.
3. A `thread_start` request resumes that session with B as its shared working directory. `ran_here` finds no record, so this first resume is untrusted.
4. Muse reports A as `workspaceRoot`. The post-open check immediately returns for an untrusted session. Registration persists B, taken from placement.
5. Resume that Thread again. Its only recorded directory is B, so `ran_here` succeeds and Tervin passes the flag on B's answer. Muse can open A trusted.

The later workspace comparison can end the session, but the flag has already been passed.

**Pre-existing foundation, newly consequential.** Registration already recorded placement independently of the reported workspace. This commit makes that record evidence for granting trust. Persist verified Muse workspace provenance, or disqualify an unverified resume from establishing it.

### 2. A historical worktree path is sufficient to inherit project consent

`crates/tervin-app/src/state.rs:2479–2506, 2526`  
`crates/tervin-app/src/muse_trust.rs:64–69, 86–96`

Agree to project A. Have Tervin cut a worktree W from A. After the worktree is gone, retain its Thread record and put an independent repository at W with the same listed files. Start a new shared Thread there.

`project_place` falls back to `cut_from`, which accepts the recorded path and original repository. The digest matches, so W inherits A's answer although it is no longer A's checkout.

The existing resume path actually verifies this relationship in `commands.rs:11140–11160`. The new trust lookup does not. A new shared launch avoids that resume check.

The historical lookup was **pre-existing**. Using it to confer authority is new.

### 3. An open sheet can grant a different folder than the one displayed

`crates/tervin-app/src/muse_trust.rs:65, 107, 172–195`  
`ui/src/components/MuseTrust.tsx:70`

Open an unanswered sheet for canonical folder A. While it is open, rename A and replace its old path with a symlink to B. Give B identical listed files and the same initial revision, zero.

The answer handler resolves the displayed path again, obtains B, compares the digest and writes B's key. B now starts trusted although the sheet named A.

The revision comparison cannot catch this because revisions belong to individual keys. Withdrawal has a related problem at lines 159–164, where the destination is resolved again.

Bind the answer to the original canonical consent key and reject a grant if that identity has changed.

### 4. A malformed `.git` can truncate the listing

`crates/agent-runtime/src/muse/project_files.rs:108–125`

Consider a real repository with `.mcp.json` at its root, and a nested folder containing `AGENTS.md` and an incomplete `.git` directory with an invalid `HEAD` file and an `objects` directory.

`repository` accepts the nested folder as the root. The listing omits the outer `.mcp.json`, has no problem and can be agreed to. The flag is then passed despite the plan explicitly excluding a `.git` Git would reject.

The code checks neither the contents of `HEAD` nor the requisite repository structure. A `commondir` file need only exist. A malformed gitfile also falls back to inspecting the containing directory.

The exact files Muse itself would subsequently discover are unverified. The incorrect acceptance and omitted ancestor files follow directly from the code.

### 5. Directory symlink targets disappear from the consent digest

`crates/agent-runtime/src/muse/project_files.rs:90–95, 207–245`

Let `.agents/skills` link to `../shared-one`, containing `a/SKILL.md`. Agree, then redirect the link to `../shared-two`, containing an identical `a/SKILL.md`.

`visit` reads the directory link, recurses and returns without recording it. The leaf has the same logical path, no link of its own and the same bytes. The two listings produce the same digest and the next launch passes the flag.

This contradicts the plan's explicit requirement that where a link points forms part of the agreement. Intermediate links such as `.muse` in `.muse/hooks.json` are also absent.

This is an omission from the digest input. The length-prefixed encoding of the fields that actually reach the digest is sound.

### 6. Other launch paths can still pass the literal flag — **pre-existing**

`crates/tervin-app/src/commands.rs:7405–7447, 9893–9894`  
`crates/agent-runtime/src/acp/mod.rs:395–422`  
`ui/src/lib/store.ts:5479, 9332–9338`  
`crates/tervin-app/src/commands.rs:429–435`

A user-added ACP profile with binary `muse` and arguments `serve`, `--trust-workspace` reaches the ACP process spawn unchanged. The protocol may subsequently fail. The process has already received the flag without consulting the sheet.

A personal saved terminal layout containing that program and arguments similarly goes through `pty_spawn`. Committed layouts are different. `ui/src/lib/layouts.ts:777–787` discards their program and arguments.

These paths predate this commit. They matter to the unrestricted claim that Tervin passes the flag only after consent. Either cover the alternative structured launch paths or explicitly scope the guarantee to Tervin's Muse adapter. A general-purpose terminal remains capable of running user commands.

## P2 — Observable incorrect behaviour

### 7. The post-open check accepts a newly incomplete listing

`crates/agent-runtime/src/muse/mod.rs:1780–1786`  
`crates/agent-runtime/src/muse/project_files.rs:59–61, 238–245`

Agree to `AGENTS.md` alone. After the trusted spawn and before `session/start` returns, add an oversized `.mcp.json`, an unreadable new skill, or an external link at a covered path.

The new entry produces a problem and contributes no file to the digest. The digest therefore still matches. `still_what_was_agreed` returns success and the first prompt can be sent.

Adding `.hg` during startup has the same effect.

Require the second listing to be `agreeable()` as well as digest-equal. This is a failure of the promised second check, independently of the unavoidable interval between checking and Muse reading.

### 8. Withdrawing one checkout's answer silently withdraws a separate project answer

`crates/tervin-app/src/muse_trust.rs:86–96, 159–165`  
`ui/src/components/MuseTrust.tsx:94–100, 133–135`

Agree to project files X. Change files in checkout W to Y and agree separately to Y there. W's sheet now displays its own answer, with no `through` indication.

Press **Take my answer back** on W. The handler deletes both W's answer to Y and the project's independent answer to X. The next launch in the original project is unexpectedly untrusted.

The sheet does not describe that wider withdrawal. The two deletions also use separate transactions, so a failure between them leaves a partial withdrawal.

### 9. A project withdrawal does not invalidate an older checkout sheet

`crates/tervin-app/src/muse_trust.rs:104, 118, 195`  
`crates/block-engine/src/store.rs:665–688, 3986–3995`

Open a checkout sheet after the checkout's files have changed from the inherited project answer. Leave that stale sheet open. Withdraw the project's answer in another window, then agree on the earlier checkout sheet.

The older sheet succeeds because it carries only the checkout key's revision. The withdrawal moved only the project key's revision.

The database revision mechanism works for one key. The new implementation presents a decision derived from two keys while checking only one of them. If the plan's cross-window withdrawal guarantee includes inherited answers, this needs a comparison covering both sources.

### 10. Repository discovery reads an unbounded file

`crates/agent-runtime/src/muse/project_files.rs:115–117`

Put a very large regular `.git` file in the selected folder and open the sheet. `read_to_string` attempts to load the entire file before any of the listing's byte limits apply.

This can consume substantial memory or prevent the sheet and launch from completing. Even an unreadable or malformed gitfile is reduced to an empty string instead of being explicitly rejected.

Use a separately bounded gitfile reader and reject malformed input.

### 11. The sheet can misrepresent the files being agreed to

`crates/agent-runtime/src/muse/project_files.rs:171–178, 207–213`  
`ui/src/components/MuseTrust.tsx:110–123`

Two files named `.agents/a b` and `.agents/a  b` can appear identical because ordinary HTML whitespace collapses. Both names pass `shown`. Link targets bypass even its control-character checks.

The stored digest distinguishes these inputs, but the person's visible list does not reliably distinguish them. Render names and targets with preserved whitespace and the existing visible-character treatment used for other repository-supplied text.

There is also no repository-root field on the sheet. For a Thread in `/repo/crates/app`, a row called `AGENTS.md` can mean `/repo/AGENTS.md`, while the only folder displayed is `/repo/crates/app`.

### 12. The interface asserts more than Tervin observes

`ui/src/lib/strings.ts:6377–6388, 6392–6401, 6573`  
`crates/agent-runtime/src/muse/mod.rs:306–316`  
`crates/tervin-app/src/muse_trust.rs:213–219`  
`docs/AGENTS.md:334–352`  
`SECURITY.md:1465–1475`

Several concrete discrepancies:

- `workspace_trusted` records whether Tervin supplied the flag. **“Not loaded in this Thread”** asserts a runtime outcome that this metadata never verifies. The same issue exists in `trust_said`.
- A previously agreed file becoming unreadable produces **“the files you agreed to have changed”** even when its bytes are unchanged.
- A listing containing only unreadable files displays **“Tervin found no files here that Muse is known to load.”**
- The project instructions panel still says trust must be given in Muse itself. That sentence predates the commit and is now inconsistent with the sheet.
- `SECURITY.md` says the answer is asked again before every launch. The stored answer is reused automatically.
- `docs/AGENTS.md` says a changed file takes the answer back. Restoring the original bytes restores trust automatically, as the test at `muse_trust.rs:243–247` expressly requires.

The sheet should describe the flag supplied, the current status of the stored answer and the limits of the observation separately.

## P3 — Smaller correctness and test gaps

### 13. “Before sending it anything” is inaccurate

`crates/agent-runtime/src/muse/mod.rs:1140–1162, 1603–1664, 1790–1793`  
`docs/AGENTS.md:340`  
`docs/ARCHITECTURE.md:2002`

Before checking, Tervin sends `initialize`, `initialized` and `session/start` or `session/resume`, including the requested workspace or session ID. It can also acknowledge incoming permission and question requests.

The meaningful guarantee is **before sending the first prompt or an approval decision**. That is what the ordering supports when a mismatch is detected.

### 14. The tests do not establish all the properties their names claim

| Test location | What can break while the test stays green |
|---|---|
| `crates/agent-runtime/tests/muse_session.rs:381–413` | Both failure tests inspect error text and missing subsequent requests. Neither proves process termination. The peer already records EOF at `fixtures/fake_muse.py:146`. |
| `crates/agent-runtime/tests/muse_session.rs:348–356` | The trust callback returns a digest even for a non-agreeable listing. No test introduces a problem while preserving the previous digest. |
| `crates/tervin-app/tests/muse_trust.rs:290–302` | The declined test never declines. It launches an unanswered workspace. |
| `crates/tervin-app/tests/muse_trust.rs:306–322` | The exclusivity test covers one Muse profile and the general settings writer. It cannot catch alternative adapters or saved launches. |
| `crates/tervin-app/tests/muse_trust.rs:326–339` | The withdrawal test exercises one key with no previous grant. It cannot catch inherited-answer revision errors. |
| `crates/tervin-app/tests/muse_trust.rs:343–420` | The worktree test manually constructs a matching Thread record and never exercises an untrusted resume reporting another workspace. Its final withdrawal assertion checks only the checkout. |
| `ui/src/components/threadpanel.musetrust.dom.test.tsx:85–120` | The withdrawal mock returns the same given answer. Only the call arguments are checked after withdrawal. |
| `ui/src/components/threadpanel.musetrust.dom.test.tsx:168–174` | The schema-drift test supplies a hard-coded **version** diagnostic and asserts that it renders. It would survive removal of actual schema-drift handling. |

## What holds

- The normal Muse adapter rejects the explicit trust flag and its `=` form. Start and resume share the trust decision. Container isolation suppresses it, and Muse uses the default unsupported fork implementation.
- The ordinary pre-spawn listing rejects detected read failures, oversized files and external targets. Regular file contents, names and direct file-link targets are included in the digest.
- The Muse and `.tervin/` keys are separate. The settings writers reserve the Muse prefix. Same-key revision checking is atomic, including withdrawal when no answer existed.
- The answer command requires a workspace window and calls the configured Touch ID check. I found no `tervin ctl` verb that grants Muse consent. Its policy-gated shell submission remains a separate, pre-existing way to execute commands.
- A **detected** post-open mismatch goes through `shutdown_and_wait` at `muse/mod.rs:686–692`. The reaper closes stdin, allows three seconds, kills the child if necessary and waits for it. Failure to confirm termination is propagated separately. This establishes shutdown of the direct host process, with no equivalent guarantee for programs it already started.

The first fixes I would require are verified resume provenance, verified worktree inheritance, binding the sheet to its original key, complete link accounting and a fail-closed post-open listing check.

**NO-GO.**

---

# What was done with each finding (2026-12-29)

This was the one round the change gets. The fixes below were not reviewed again.

1. Fixed. A resume that Muse opens in another folder is ended, trusted or not, so no Thread is recorded in a folder its session does not work in. `a_resumed_session_that_opens_another_folder_is_ended`. A Thread an earlier build recorded this way still counts until it is opened again; the same check then ends it, after the flag was passed.
2. Fixed. Git is asked whether the folder is still a checkout of the project. `another_repository_where_a_checkout_was_has_no_part_in_the_projects_answer`.
3. Fixed. An answer for a folder that now resolves elsewhere is refused. `an_answer_is_kept_for_the_folder_the_sheet_named_and_no_other`.
4. Fixed. `HEAD`, `objects`, `refs`, `commondir` and the `gitdir:` file are checked as git does.
5. Fixed. A file's row says where its bytes really are, which covers a link of any folder on the way, and it is in the digest.
6. Fixed for agent profiles, under every adapter. A terminal and a person's own saved layout are theirs, and docs/AGENTS.md says so.
7. Fixed. The second reading must be one that can be agreed to. Tested with a link out of the project.
8. Fixed. Only the answer the sheet shows is taken back, and the sheet says where it was given. `a_checkouts_own_answer_is_given_and_taken_back_without_the_projects`. Where both places hold an answer to the same files the two withdrawals are two writes; a failure between them is reported.
9. Fixed. The revision counts both answers. Same test.
10. Fixed. Git's own files are read to 8 KiB and only where they are regular files.
11. Fixed. White space is kept, link targets pass the same check as names, and the sheet names the folder the paths start from.
12. Fixed, except the sentence in the instruction list ("only after you trust the workspace in Muse"): it is a safety sentence translated into 27 languages, and changing it is the owner's call.
13. Fixed: "before a prompt is sent".
14. Process end, an incomplete second listing, another adapter, the inherited answer and the withdrawal on screen are tested now. The schema-drift test in the window still draws a given line; what makes the line is tested in `protocol.rs`.
