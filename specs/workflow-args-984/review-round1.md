# Review, round 1 (#984)

One Codex review of the built diff at `bacbc1a1` (`gpt-6.3-astra`, high effort, read only), with the brief worded as a design and
correctness review. The verdict follows as it was given. What was done about each finding is first.

| Finding | What was done |
|---|---|
| P1.1 a secret named `SHELL` or `PATH` reaches what is said when a program does not start | Fixed: `PATH`, `SHELL` and `HOME` cannot be secrets. `a_name_no_shell_could_use_or_that_is_tervins_own_is_refused` |
| P1.2 a save or delete that fails part way loses a secret | Fixed: each typed value has a Keychain account of its own, new ones go in, the file is written, old ones go out; what would not go is said. `a_keychain_that_refuses_a_new_value_leaves_the_set_as_it_was`, `a_save_whose_file_cannot_be_written_loses_no_secret`, `a_secret_that_would_not_go_is_named_after_the_set_is_deleted` |
| P2.3 a command's children outlive it | Fixed in `run_bounded_whole_within`: the group is ended before the shell is reaped, on every way out. `a_command_without_end_is_stopped_with_what_it_started` |
| P2.4 a saved prompt's command does not need the project enabled | Meant: the prompt is the person's own. SECURITY.md now says so |
| P2.5 an edit of an older set removes another window's secret | Fixed: the edit names the set it began from. `an_edit_of_a_set_another_window_changed_takes_nothing_out` |
| P2.6 a default profile that starts an agent hands it the set | Kept, since the tab opens what New terminal opens; Settings and SECURITY.md now say so |
| P2.7 a separator at the end of a line is taken off, not refused | Fixed: only spaces, and the `\r` of a `\r\n`, are. `a_line_that_hides_something_is_left_out_and_counted` |
| P2.8 a workflow opened over another keeps its choices | Fixed. `a_workflow_opened_over_another_starts_with_its_own_value_and_its_own_choices` |
| P2.9 a file that already had a key called `choices` can now be refused | Kept: the key was ignored and now means something. The plan says so |
| P2.10 a hole called `constructor` breaks Save | Fixed. `a_hole_called_constructor_is_a_name_like_any_other` |
| P3 | Fixed: the shell caution covers fixed lists and a list read again, the count's wording, the footer on defaults, the draft kept as it is, a variable written twice, `ZDOTDIR`, `ENV` and `XDG_DATA_DIRS` refused, "login Keychain" made "Keychain", what the window is told. Standard error past 16 KiB is cut and does not stop the command, which stays as it is |

# Review of #984

**Recommendation — request changes before merging.** I found two P1 issues involving secret handling and persistence, plus several P2 correctness issues. The workflow execution gate is substantially sound on the normal UI path.

I reviewed `origin/v3-p4-models...HEAD` at `bacbc1a1`, including the surrounding implementations and tests. No files were written.

## P1 — Must fix

### 1. Secret values can reach host diagnostics and IPC errors

`crates/tervin-app/src/commands.rs:411–415,543–546`  
`crates/terminal-core/src/pty.rs:844–845,863–866`

The protection provided by `Typed` ends when the secret becomes an ordinary environment string. The downstream PTY implementation can include environment values in diagnostics.

**Reproduction:** Save a set containing a secret named `SHELL`, using a harmless, nonexistent executable name as its value. Open a tab with that set.

`portable-pty` 0.9.0, `src/cmdbuilder.rs:547–553`, explicitly logs that value when executable validation fails. Its executable lookup also includes the effective `PATH` in failure messages at line 464. A secret named `PATH` combined with an unresolved bare program name can therefore reach the IPC error and terminal display.

**Expected:** Reject secret names that downstream code renders in diagnostics, or ensure the entire launch path handles those values without disclosure. Test the actual PTY launch failure path using synthetic values.

This contradicts `SECURITY.md:1426–1427`, `docs/ARCHITECTURE.md:604–605` and the Settings promise.

### 2. Failed saves and deletes can irreversibly lose existing secrets

`crates/tervin-app/src/variable_sets.rs:187–215,219–233`

**Reproduction:** Start with a saved set containing secrets `A` and `B`. Delete the set, allowing deletion of `A` and refusing deletion of `B` in the Keychain.

The operation returns an error about `B`. The file still names both secrets, but `A` has already been deleted. Opening the set subsequently fails.

The same problem occurs when:

- An edit removes an existing secret and the subsequent file write fails.
- An existing secret is replaced successfully before another replacement fails.
- Cleanup of a newly added secret fails. Line 192 discards that failure entirely.

**Expected:** Stage changes so the previous set remains usable until the new file is committed, or report every completed, failed and unrecovered change accurately. Versioned Keychain accounts would permit staging replacements without reading back existing secrets.

The test at `variable_sets.rs:540–553` exercises only a new set with successful cleanup. It does not establish the broader claim.

## P2 — Correctness and design

### 3. A choices command can leave its children running

`crates/tervin-app/src/argument_choices.rs:197–211`  
`crates/tervin-core/src/binaries.rs:879–919`

**Reproduction:** Have a permitted listing command start a background `sleep 30` and exit immediately, leaving its child holding the output pipe.

The runner reaps the shell, waits for the pipe until the deadline, then returns `TimedOut` without calling `end_whole`. The child remains alive. A background child that closes its pipes can also survive a successful return.

**Expected:** Retain safe ownership of the process group through completion and clean it up on every applicable exit path. The current timeout test keeps the parent shell alive, missing this case.

### 4. Saved-prompt commands do not require project enablement

`crates/tervin-app/src/argument_choices.rs:76–86`

**Reproduction:** Open a project whose `.tervin/` is disabled. Choose a personal saved prompt containing `choices_command: git branch --list | cut -c3-`, then request and run its choices.

The prompt branch reads `prompts.toml` directly. Only the workflow branch calls `require_enabled`.

**Expected:** If the stated enablement requirement applies to every choices command, enforce it here too. If personal prompts are deliberately exempt, document that distinction explicitly. The current implementation meets the narrower workflow-specific claim.

### 5. Concurrent edits can silently remove a secret saved in another window

`crates/tervin-app/src/variable_sets.rs:150–175,205–215`  
`ui/src/surfaces/settings/variables.tsx:26–31,51–75`

**Reproduction:** Open the same set for editing in two windows. Add secret `B` in the first window and save. Change only the set's name in the second window and save its older draft.

The second save reads the latest file, interprets the absent `B` as an intentional removal, and deletes it from the Keychain.

The mutex serializes writes but does not detect stale edits.

**Expected:** Require the revision of the set that was edited and refuse a stale replacement before changing the Keychain.

Relatedly, `environment()` at line 238 does not take the writing mutex. A concurrent spawn can receive a mixture of old and new values during a multi-secret update.

### 6. The default terminal profile can start an agent with the set

`ui/src/lib/variablesets.ts:11–25`  
`ui/src/lib/store.ts:5109–5124`  
`SECURITY.md:1441`

**Reproduction:** Configure a default terminal profile whose program is an agent CLI. Open a terminal using a variable set.

`openWithVariables` copies the default profile's program and arguments. `pty_spawn` then supplies the resolved variables to that program.

**Expected:** Either restrict this route to a shell or disclose which program receives the set before opening it. The statement that an agent Tervin launches never receives the set is too broad. Ordinary Thread launches remain separate.

### 7. Control and separator characters are stripped before validation

`crates/tervin-app/src/argument_choices.rs:233–245`  
`crates/block-engine/src/workflow.rs:172–174,545–549,604`

**Reproduction:** Supply the printed line `\u2028production` or `production\t`, with the escapes representing actual characters.

The implementation trims first and offers `production`. It neither rejects nor counts the original line. The test at `argument_choices.rs:462–465` actually expects this repair.

**Expected:** Validate the original line before normalization. If ordinary surrounding spaces or CRLF are intended exceptions, define them explicitly.

The resulting offered string contains no separator, but the promise that such lines are left out and counted is false.

### 8. Workflow choice state can survive switching workflows

`ui/src/components/Workflows.tsx:173–195,303–311,599–601,620–631`  
`ui/src/components/ArgumentField.tsx:43–46,62–75`

**Reproduction:** Open workflow A, list its choices for `env`, then use the command palette to open workflow B while the fill form is still mounted. Give B an argument also named `env` with a different default and list.

React can reuse both the fill form and the argument field. The initial values are not recomputed, and the previous command's `listed` result takes precedence over B's fixed choices.

**Expected:** Key the fill form by workflow identity and reset offer, result and pending-request state when the source changes.

### 9. Previously accepted workflow files can now fail parsing

`crates/block-engine/src/workflow.rs:419,504–514,520–535`

**Reproduction:** Use an existing workflow containing an argument declaration with `choices: staging` or both `choices` and `choices_command`.

The previous `RawArgument` ignored these unknown fields. The new parser rejects their shape or combination.

**Expected:** Resolve the compatibility requirement explicitly. Files without the new keys retain their previous behavior, but the unconditional claim that every previously valid file remains valid does not hold.

### 10. A valid prompt argument name can break Save

`ui/src/components/SavedPrompts.tsx:224–229,237–242`

**Reproduction:** Create a prompt containing `Review {{constructor}}` and save it without specifying choices.

The lookup on the ordinary JavaScript object returns the inherited constructor function. Calling `.split()` throws a `TypeError` before the save request.

**Expected:** Use a `Map`, null-prototype dictionaries, or own-property checks for argument names.

I confirmed the underlying JavaScript behavior with an in-memory Node expression.

## P3 — Accuracy and smaller defects

| Location | Finding |
|---|---|
| `argument_choices.rs:197–198`, `binaries.rs:820–825,998–1024`, `SECURITY.md:1095–1096` | The 64 KiB limit applies to stdout. Stderr is drained separately, retaining 16 KiB, and excessive stderr does not trigger overflow. Describe the actual limits. |
| `ArgumentField.tsx:68–75`, `SECURITY.md:1098–1099` | The option and shell warning applies only to values present in the latest command result. Fixed choices receive no warning, and refreshing the list can remove a warning while leaving the selected value unchanged. |
| `ArgumentField.tsx:122`, `strings.ts:1844–1847` | “Lines were printed” counts retained, distinct choices. Two identical printed lines produce a report of one. Say “choices listed” or track printed lines separately. |
| `strings.ts:1853`, `saved_prompts.rs:163–164` | The prompt footer says an empty part stays as written. A blank argument with a default receives that default. |
| `SavedPrompts.tsx:53–56` | Appending a prompt trims the draft's trailing whitespace and discards a whitespace-only draft. Preserve the existing draft verbatim if append is the contract. |
| `variables.tsx:55–69` | Duplicate plain-variable names silently overwrite earlier lines. The valid name `__proto__` also fails to round-trip through the ordinary JavaScript object. |
| `commands.rs:473`, `shell-integration/src/injection.rs:330–332,515,548` | Shell integration can overwrite accepted variables such as `ZDOTDIR`, `ENV` and `XDG_DATA_DIRS`. The set is not always delivered as entered. |
| `variable_sets.rs:313–328,346–355` | The queries use the default Keychain and its search list. They do not explicitly select the login Keychain. Apple's [TN3137](https://developer.apple.com/documentation/technotes/tn3137-on-mac-keychains) distinguishes these. Qualify “login Keychain” throughout the documentation and interface or explicitly target it. |
| `docs/ARCHITECTURE.md:604–605`, `variable_sets.rs:275–278` | The window receives plain values and secret names when listing sets. Only the pane's reference and saved layout hold the ID alone. Secret values also travel in the daemon's spawn request when daemon supervision is active. |

## Claims that hold on inspection

| Claim | Assessment |
|---|---|
| Opening or listing a workflow does not execute its choices command | Holds. The sole shipping UI call to `argumentChoicesRun` is the Run button. |
| The command and folder are displayed in full before that press | Holds on the normal UI path. Both use `Literal`, preserving spaces and marking invisible characters. |
| The host re-reads the workflow and compares command and folder | Holds at the time of the check. It requires the current discovery digest and compares both strings exactly. |
| Only an allow runs, with an audit row first | Holds. `ask` and `deny` do not start the command, and audit failure propagates before execution. |
| Extension workflows cannot execute a choices command | Holds for effective workflow parameters. |
| Offered values contain no embedded controls, line separators or bidirectional formatting controls | Holds after normalization, subject to finding 7. |
| Existing defaults, free typing and unquoted substitution | Holds for workflows that continue to parse. The extracted `with_defaults` preserves the old precedence. |
| Secret storage and lookup | The normal storage path keeps names in TOML and values in the Keychain. `Typed` has neither `Debug` nor `Serialize`. The only production caller of `for_a_pane` is `pty_spawn`. |
| Security framework ownership and operation attributes | Correct on inspection. The Copy result is adopted once by `CFRetained`, checked as `CFData`, and released through ownership. Update uses a separate value dictionary, add follows only `errSecItemNotFound`, and delete carries no return attributes. |
| `LaunchConfig.env` empty-value removal semantics | Unchanged. Agent `apply_env` still removes empty values. Terminal environment pairs preserve empty values separately. |
| Committed layouts cannot select a variable set | Holds. `fromCommitted` explicitly drops `variableSet` and constructs a fresh permitted pane object. Personal sessions and layouts preserve the ID. |
| Saved prompts are never automatically sent | Holds. Rendering returns text, and the composer consumes `pendingHandoff` without calling the send or launch routes. |

## Verification limits

This was a read-only review. I checked the branch diff, existing dependencies, installed macOS SDK headers, relevant tests and Apple documentation. `git diff --check` was clean.

I did not run Cargo, Vitest, lint, typecheck, the desktop application or real Keychain operations because those can write files. The process-lifetime and persistence findings are based on code-path inspection.

The host checks the command and directory strings supplied by the UI. It has no independent record establishing that a particular offer was displayed or that a human pressed its button. Likewise, filesystem consent is checked at discovery time and is not held atomically through process creation.

**I would resolve both P1 findings before merging, followed by process cleanup, concurrent persistence and the scope of the consent and environment guarantees.**