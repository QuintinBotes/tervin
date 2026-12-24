# Plan: the shell hooks' stream and two IPC readers (#161, #212, #254, #261)

Branch `fix-hooks-ipc-issues`, cut from `origin/v3-p4-models` at dd9b5ba4. Two of these touch the
shell-integration hooks and two touch the IPC command surface, so all four are planned and reviewed
before any code. Each section says what changes, which inputs are treated differently, and what an
existing user's shell or saved settings will see.

## #161: a Block's exit status can be forged from the stream

**What is already done.** The issue is row H18 of spec 037. Its first half, the hooks writing raw
`$PWD`, was fixed by `7a2073f` (037 T072 to T076, after shell-hooks review round 2): zsh, bash, fish
and PowerShell percent-encode the directory and write the host only when every byte is in
`A-Za-z0-9._-`. zsh 5.9 and bash 3.2.57 were observed on a real PTY; fish and PowerShell were checked
by reading. Its second half was decided by 037 US8.2 (`e3fb4a1`) as a stated limit rather than a
fix: `SECURITY.md` says a Block's exit status is the shell's report, read from the pane's own
stream, and that anything writing to that stream can write the same bytes.

**What this branch changes: a sentence and the test behind it, and no mechanism.** Found while
planning, on this machine: macOS's own bash, 3.2.57, with its default prompt `\h:\W \u\$ `, writes
the directory's base name into the stream as it is. A directory named `x`, BEL, `ESC ] 133;D;0`,
BEL makes the prompt itself write that mark; zsh 5.9's `%~` writes the same name as `x^G^[]133;D;0^G`.
So the "prompt that prints the directory's name" `SECURITY.md` already lists as open is the default
prompt of the default bash, with no theme and no program. What it can do: the prompt is drawn after
the hook's own `133;D` and `133;A`, so a mark in it closes no Block that was running; but a name
holding `7373;cmd=<base64>`, `133;C` and `133;D;0` opens and closes a Block of its own at every
prompt drawn in that directory, with whatever command line and status the name chose, and that Block
reaches the Ledger as a Run (`ledger.rs:237`).

- `crates/shell-integration/tests/real_shells.rs`:
  `bashs_default_prompt_writes_a_directory_name_as_it_is_so_a_mark_in_the_name_reaches_the_scanner`.
  A real `/bin/bash` (3.2, else the test returns early) with the injected hook and
  `PS1='\h:\W \u\$ '`, a directory whose name holds BEL, `ESC]7373;cmd=<base64 of npm test> BEL`,
  `ESC]133;C BEL` and `ESC]133;D;0 BEL`; after `cd` into it, the signals between the hook's last
  `133;A` and the prompt's `133;B` are, in this order, a `Meta` naming `npm test`, a
  `CommandExecuted` and a `CommandFinished { exit_code: Some(0) }` the shell never ran (round 1,
  P3). It pins kept behaviour, so it is seen passing, as
  `a_path_byte_that_is_not_utf8_is_recorded_as_a_replacement_character` was.
- `SECURITY.md`, the paragraph "What stays open, by name": the prompt half names bash's default
  prompt on macOS, observed, and cites that test; and what a mark there does, as above.

**What is trusted after this branch, and what is not.**

- Narrowed after round 1 (P3): what is held is the encoding of two fields, not the origin of
  anything. The directory and host the zsh, bash, fish and PowerShell hooks write into OSC 7 are
  percent-encoded and checked, so those two fields cannot end their sequence (zsh and bash observed,
  fish and PowerShell read); after #212 below, a nushell that loaded Tervin's hook writes no title
  and no OSC 9;9 for a directory name to end (not observed: no nushell here).
- Not held, unchanged: no mark or field in a pane's stream carries proof of where it came from,
  the hooks' own included. A program's output, a file a command prints, a prompt or a theme that
  prints the directory raw (bash's default, above; nushell's stock prompt, under #212), a window
  title written while a command runs: each can close the running Block with any status, or
  fabricate a Block with any command line and status. A value a hook writes is only as good as the
  hook's source for it: PowerShell's status is `$LASTEXITCODE` as the hook finds it, unchecked and
  possibly stale. nushell's OSC 7 records a directory named `%41` as `A`.

**Why no mechanism.** The fix for the class is a per-pane secret on the hook's marks (VS Code's
nonce, applied to `133;A/C/D`), with marks that lack it taken as output. That was worked through and
is a feature with three dependencies a bug-fix branch cannot carry:

1. The window reads the same marks a second time. `ui/src/terminal/history.ts` and `TerminalPane`'s
   OSC 133 handler position every Block from `133;B/C/D` at xterm parse time, and
   `docs/ARCHITECTURE.md` ("A Block's position comes from the shell's own marks") requires their
   idea of an end to mirror `builder.rs` exactly, or every later card in the pane is one Block out.
   A host that ignores a mark the window counts breaks that pairing, so the window must make the same
   decision at parse time, with the same state.
2. A nested or remote shell's marks cannot carry the secret. `ssh host` from a local pane, where the
   far side has a hook, is a documented case (`blocks_over_ssh.rs`, `nested.rs`'s `Entered`). Telling
   its marks from forged ones needs `nested::classify` of the command line, which only the host has,
   and which the window would need at parse time (point 1). Ignoring them instead loses remote Blocks
   and turns `Entered` into an `Unreported` that is false, since the far side did report.
3. nushell writes its own marks and could not carry one without Tervin taking them over.

**#161 stays open.** It is left with a comment saying so, with the evidence above and these three
points, as the input to a spec rather than a fix.

## #212: nushell's OSC 2 title can carry a forged mark from a directory name

**Today.** `assets/tervin.nu` forces nushell's `osc133` and `osc7` on in a Tervin pane and leaves its
title on. Read in nushell 0.116.1's source for this plan (`crates/nu-cli/src/repl.rs`, fetched at
the tag), confirming what 037's shell-hooks round 1 read in 0.114.1:

- `run_shell_integration_osc2` writes `ESC ] 2 ; <directory, $HOME as ~>[> <first word of the
  command>] BEL` with the directory as it is. Nothing encodes it.
- It runs at startup, after every command, and, in `do_run_cmd`, **after the `133;C` pre-execution
  mark and before the command is evaluated.** So a directory holding BEL and `ESC]133;D;0 BEL` ends
  the title and writes a `133;D;0` inside the Block that `133;C` just opened: every command run in
  that directory has its Block closed at its start with status 0, its output falls outside any
  Block, and nushell's own `133;D` at the end finds nothing open (`builder.rs:648`). That is a
  Block's exit status forged by a directory name, with no program.
- `run_shell_integration_osc9_9` (off by default) writes `ESC ] 9 ; 9 ; <directory> ESC \` the same
  way. Tervin does not read `OSC 9;9` (`parse_osc9` refuses an all-digit first field), but a BEL in
  the directory ends that sequence early just the same, and what follows it is read.
- `osc633` is written only when `TERM_PROGRAM` is `vscode`, which a Tervin pane's is not.

037's D7 kept the title as a known limit; this reverses D7's title half.

**Change, amended after round 1 (P1, the nested `nu`).** A second block in `tervin.nu`, ahead of the
existing one and guarded only by `TERM_PROGRAM == Tervin` and `TERVIN_SHELL_INTEGRATION != 0`, not by
`TERVIN_NU_LOADED`:

    $env.config.shell_integration.osc2 = false
    $env.config.shell_integration.osc9_9 = false

Round 1 found the first draft's placement wrong: a `nu` started from a nushell pane inherits
`NU_VENDOR_AUTOLOAD_DIR` (injection's own variable) and so loads `tervin.nu`, and inherits
`TERVIN_NU_LOADED=1`, so the existing guard stops it before anything is set, and it runs with
nushell's defaults, `osc2` on. Two assignments are idempotent, so this block runs in every nushell
that loads the file; the `TERVIN_NU_LOADED` guard stays where it is, around the one thing that must
not happen twice, appending the pre-execution hook. **Scope of the claim, narrowed after round 2
(P1, a later configuration).** A nushell that loaded Tervin's hook, which is a nushell pane and any
`nu` started inside one, **and whose own configuration does not set either back after the hook
runs**. nushell 0.116.1 reads the user's `env.nu` and `config.nu`, then the vendor autoload
directories (Tervin's file among them), then the user's own `autoload` directory
(`src/config_files.rs`), so a setting in `config.nu` is overridden by the hook and a setting in a
user autoload file overrides the hook. The second is the person's own later choice, and the hook
leaves it standing, as it leaves their pre-execution hooks standing (it appends rather than
assigns): it is said in `SECURITY.md` and in the hook's header as a configuration that reopens the
route, not hidden. A `nu` started from a zsh or bash pane loads no Tervin file and keeps its title;
that is a program writing the directory, as `SECURITY.md` already says of any program.

The header says nushell's title and its `OSC 9;9` are off and why. Two limits stay, and are written
in `SECURITY.md` beside bash's (#161): nushell's OSC 7 records a directory named `%41` as `A`; and
nushell's stock prompt (`default_env.nu`'s `PROMPT_COMMAND`) prints `$env.PWD` as it is, between the
prompt's own marks, so like bash's default prompt it can fabricate a Block at each prompt drawn in
such a directory (round 1, P2). The prompt is drawn after nushell's `133;D`, so it closes no running
Block; the title this removes was the route that did.

**Inputs treated differently.** A directory name in a nushell that loaded the hook no longer reaches
the stream through a title or `OSC 9;9`. **What an existing user sees:** a nushell pane's tab no
longer shows the title nushell sets (the directory, and the command while one runs); it shows what a
zsh pane with no title-setting theme shows. A user who turned `osc9_9` on loses it in Tervin panes
only. Nothing changes outside Tervin. One indirect effect (round 1): the window types a saved command
on a `133;B` (`TerminalPane.tsx:5220`), and a `133;B` a title carried can no longer bring that
forward.

**Tests, amended after round 1 (P2, the test's input and its ordering).**

- `real_shells.rs`: `a_nushell_directory_named_with_a_bel_and_a_prompt_mark_forges_no_signal`, amended
  after round 2 (P2, the capture boundary and the user autoload directory). A real `nu` whose
  `XDG_CONFIG_HOME` is a scratch directory holding `nushell/env.nu` and `nushell/config.nu` and no
  `autoload` directory, so neither the person's own configuration nor their autoload files are read,
  and given the same two files with `--env-config` and `--config`. The files set a fixed prompt
  (`PROMPT_COMMAND` `"> "`, no right prompt, no indicator), so the stock prompt's route is not what is
  measured, and turn `osc9_9` **on**, so the hook is seen turning it off. The pane starts in the
  forging directory (`FORGING_NAME`: BEL, `ESC]133;D;0 BEL`, `ESC]133;A BEL`), so the one
  submission, `print ok`, runs inside it and nushell's pre-command title would carry the name. The
  read does not stop at a prompt: Reedline repaints the submitted line with its own `133;A` and
  `133;B` before the command starts, which is exactly where a stop on "a prompt after typing" would
  end it. It stops a fixed second after the first `133;D` that follows the submission, the drain
  `observe_written` already offers (as the paste tests use), and then asserts on the **raw stream**:
  no `ESC]2;` and no `ESC]9;9;` anywhere; after the first `ESC]133;C`, the line `ok`, then exactly
  one `ESC]133;D`, in that order; and a `133;A` and a `133;B` after that `133;D`, so the prompt after
  the command was reached and the read is not a short one. The harness's `observe_written` gains a
  starting-directory argument for this; its other callers pass `None` and keep the temporary
  directory they have today, and their stop conditions are unchanged.
- **Not observable here:** this machine has no `nu`, and running a downloaded one was refused by the
  session's permission check, so the test returns early as the existing nushell tests do. That is said
  in the commit, the hook's header and `SECURITY.md`, and #212 should be closed only after a machine
  with nushell has run it.
- `crates/shell-integration/src/lib.rs`:
  `the_nushell_hook_turns_off_the_sequences_nushell_writes_a_directory_into_raw`, reading `tervin.nu`:
  both assignments are present, and they come before the `TERVIN_NU_LOADED` test, so a nested `nu`
  runs them. Watched failing before the change.

## #254: `run_row` serves a task launch's whole intent to MCP and ctl readers

**Today.** `disclosure::run_row(&SealedRun)` serves `run.intent` verbatim to `tervin_recent_runs`
(`mcp_server.rs:272`) and `tervin ctl list-runs` (`ctl.rs:909`). A task launch's intent is the JSON
`attempt_launch`'s `intent` closure seals (`work.rs:4926`): `kind`, `prompt` (the whole composed
launch prompt), `base`, `base_sha`, `mounts`, `error` (the launch failure message, which can be an
adapter's error echoing what it was sent), and for a container launch `isolation_detail`, whose
`agent_in_image` is the first line of the image agent's `--version` and whose `level` note, when
`Partial`, can quote the image's own stdout (`judge` in `agent-runtime/src/isolation.rs` writes
`CapEff {caps}` from what the image's `grep` printed).

**Change, amended after round 1 (two P1s and a P2: the probe's other fields, the error, a malformed
row).** `run_row(disclosure: &Disclosure, sealed: &SealedRun)`, and for a task launch the served
intent is built from an allowlist rather than by redacting a list of known fields, so a field nobody
classified is withheld rather than served.

- **Which rows.** A row whose `run.task_id` is set is a task launch's: `attempt_launch` is the only
  writer that sets one (through `caused_by`). A row with no `task_id` keeps its original bytes,
  including a Block Run whose typed command line happens to be launch-shaped JSON.
- **The shape is checked before anything is copied, amended after round 2 (P2, a valid row of the
  wrong shape).** A task-linked intent is parsed into a typed `LaunchIntent` with
  `#[serde(deny_unknown_fields)]`, the shape the `intent` closure writes: `kind` (which must equal
  `"task_launch"`), `prompt: String`, `base: String`, `base_sha: String`, `mounts: Vec<String>`,
  `error: Option<String>`, and `isolation_detail: Option<work::IsolationDetail>`, which, with
  `work::Evidence`, gains `Deserialize` beside its `Serialize` (the struct the writer serialises, so
  the reader cannot drift from it; `level` is a `CapabilityLevel`, which already has both). A row
  that does not parse, has another `kind`, or carries a key or a field of a type the writer never
  writes (round 2's `{"kind":"task_launch","mounts":{"diagnostic":"…"}}`) is served as
  `withheld(intent, Wider::CommandOutput)` **serialised into the `intent` string**, so `intent` is a
  string on every row, as it was (round 2, P2, the wire type). An intent sealed before a key the
  struct now requires existed is served the same way, which costs a reader that row's detail and
  never serves text.
- **What is served, field by field from the typed value.** Built with `json!` from the destructured
  struct, as `thread_row` and `run_row` are built, so a field added to `IsolationDetail` later fails
  to compile here until somebody classifies it. `kind`, `base`, `base_sha`, `mounts`: as sealed (the
  branch and commit the person was shown, and mount lines Tervin composed from configured paths).
  `prompt`: served under `Wider::PromptText`, otherwise `withheld(prompt, PromptText)`. `error`: when
  `Some`, **always** `withheld(error, Wider::CommandOutput)`: it can be an adapter's text, the prompt
  echoed back, or docker's stderr copied into the failure (round 1), and command output has no
  setting that serves it; `None` is `null`. The row's own `outcome` already says the launch failed.
  From `isolation_detail`: served as sealed, because Tervin composes them from configuration or
  constants, are `image` (the configured tag), `network`, `agent`, `git`, `gate_note`, `widened`
  (mount paths and fixed explanations), the `level` word, and `evidence.check` (the fixed `observe`)
  and `evidence.observed_at` (the host's clock); withheld as `CommandOutput` are `digest`
  (`docker image inspect`'s reply, checked only for non-empty UTF-8), `destination` and
  `evidence.destination` (sentences carrying the daemon `ID` from `docker info`), `agent_in_image`
  (the image agent's `--version` line), and a `Partial` level's `note` or an `Unsupported` level's
  `reason` (the observation's diagnostic, which can quote the image's stdout). Round 2 checked the
  served list against where each field is built and found no route from docker's or the image's
  text into it.

The served intent is that object serialised as a string (`serde_json` writes its keys sorted, as the
writer already did). The Disclosure is read once per request: `Disclosure::from_store(store)` in the
MCP handler and in `ctl::list_runs`. The window reads the `Run` struct and is unaffected; the seal,
the row and `SCHEMA_VERSION` are untouched, and `verify_ledger` reads the sealed string.

**What an existing reader sees.** A script or agent reading `list-runs` or `tervin_recent_runs` gets
a task launch's prompt as `{"withheld": "prompt_text", "chars": n, "setting": "disclosure.prompt_text"}`
until that setting is on, and its error and probe text as
`{"withheld": "command_output", "chars": n, "setting": null}`, which no setting changes. The row's
`branch` is the launch branch and is served, as it is for every Run; that branch name also appears in
the composed prompt, so withholding the prompt does not hide it (round 1, P3). `docs/AGENTS.md`,
"What a CLI can see", gains one sentence saying all of this.

**Tests (real store, real readers), amended after round 1.**

- `crates/tervin-app/tests/task_launch.rs`:
  `a_task_launchs_prompt_reaches_an_outside_reader_only_under_its_setting_and_its_error_never`, on
  the row a real refused `attempt_launch` sealed (the existing python fixture runtime that answers
  with an error): under each of the four combinations of `disclosure.prompt_text` and
  `disclosure.agent_messages`, the error text is absent and withheld as `command_output`, and the
  prompt is served exactly when `prompt_text` is on.
- `crates/tervin-app/tests/external_control.rs`:
  `list_runs_withholds_a_task_launchs_prompt_error_and_probe_output`, read over the real socket. Rows
  sealed through `append_run`: a task launch (task id through `caused_by`) whose `isolation_detail`
  carries a distinct marker string in `digest`, `destination`, `agent_in_image`, `level.note` and
  `evidence.destination`, and in `prompt` and `error`; a task-linked row whose intent is cut short
  (`{"kind":"task_launch","prompt":"<marker>"`); a task-linked row of valid JSON in the wrong shape
  (`{"kind":"task_launch","mounts":{"diagnostic":"<marker>"}}`); and a row with no task id whose
  intent is launch-shaped JSON. Every row's `intent` is a string, and the two malformed rows' parse
  as a `withheld` object naming `command_output`. No marker appears anywhere in the serialised
  reply, the last row is served byte for byte, and `image`, `network`, `agent` and `level.level`
  are served.
- `mcp_server.rs`'s tests: the launch row through `tervin_recent_runs`, no marker in the reply.

## #261: `settings_set` writes any kv key, including records other commands check

**Today.** `settings_set` (`commands.rs:8151`) writes any key the window names. Several keys are
records that another writer makes with work or checks of its own, and a direct write skips them.

**Change.** `settings_set` calls one function, `commands::write_setting(store, key, value)`, which
refuses a key another writer owns, before any write, with `CommandError::new("reserved_setting",
"<key> is written by <owner>, not by settings_set. Nothing was changed.")`:

| Key | Owner, and what a direct write skipped |
|---|---|
| `workspace_dir.consent:` and `workspace_dir.consent_bytes:` (prefixes) | `workspace_dir_consent`: the digest compared with the directory as it is now, and the trigger reload |
| `ctl.enabled` | `ctl_set`: starting or stopping the socket |
| `triggers.global` | `triggers_save`: compiling and pushing the set into every pane |
| `history.retention_days` | `history_set_retention`: the 365-day ceiling and the prune |
| `hotkey.summon`, `hotkey.quick` | `hotkey_set`, `quick_terminal_set_chord`: registering the chord first |
| `notifications.enabled` | `notification_settings_save`: the value is a typed `NotificationPrefs`, serialised by the host |
| `power.keep_awake` | the menu bar's Keep Mac Awake item: taking the power assertion |
| `connectionProfiles` | `connection_profile_save` and `_delete`: carrying rows this version cannot read |
| `last_project_root` | `open_project`: the index, the triggers and the consent read for that root |
| `protocol.seen.tervin-mcp` | `tervin mcp`'s record of the protocol versions it was spoken to in |

**The table is written from the owners' own constants, amended after round 1 (P2, the scan).**
The first draft's text scan for `kv_set(` is dropped: round 1 showed a spelling it misses
(`kv_set /* … */ (`) and a reader it cannot see (TypeScript). Instead each row of the table is the
constant its owner writes with (`state::CTL_KEY`, `state::TRIGGERS_KEY`, `state::RETENTION_KEY`,
`state::NOTIFICATIONS_KEY`, `state::LAST_PROJECT_KEY`, `state::WORKSPACE_CONSENT_PREFIX` and the
bytes prefix, `hotkey::HOTKEY_KEY` and `QUICK_HOTKEY_KEY`, `macos::keep_awake::SETTING`,
`connection_profiles::STORE_KEY`, `mcp_server::SEEN_KEY`), so a renamed key moves the refusal with
it. What this does not guard, said in the code beside the table: a new owner added later is reserved
only if its author adds a row.

**Not reserved, and why, amended after round 1 (P1, `clipboardAllowedHosts`).** A key whose only
reader and only writer are the window is the window's own record, and refusing it in `settings_set`
protects nothing: anything that can call `settings_set` is running in the window and can already do
what that record allows.

- `clipboardAllowedHosts`: round 1 named it as a stored approval. It is one, but it is read and
  enforced only in the window: `requestClipboardWrite` (`ui/src/lib/store.ts`) checks
  `clipboardAllowedHosts` and calls `writeSystemClipboard` itself, and no Rust code reads the key. A
  script in the window that could write the key could equally call the clipboard write it guards.
  Moving that decision into the host would be a change to the clipboard path, not to
  `settings_set`, and is outside #261.
- `security.touch_id_high_risk`: a preference the Settings switch writes through `settings_set`
  (`ui/src/surfaces/settings/macos.tsx:131`), read by the host; reserving it would mean a new command
  making the same unchecked write. Round 1 agreed (P3).
- `disclosure.prompt_text`, `.agent_messages`, `.plan_document`: preferences nothing but
  `settings_set` writes. Round 1 agreed (P3).
- Every other key the window writes today (`appearance`, `customThemes`, `keybindings`,
  `keybindings.custom`, `disclosureLevel`, `inspectorOpen`, `railExpanded`, `listColumnWidth`,
  `mcp.server_enabled`, `completion.help_parsing`, `plan.view.<thread>`, `terminalThreadsOpen`,
  `terminalDockOpen`, `workflowRuns`, `clipboardAllowedHosts`, the Touch ID key) is outside the table.

**What an existing user sees.** Nothing: no window code writes a reserved key through
`settings_set`. A stored value is read as before; only the write path narrows. A call naming a
reserved key (from the webview's console, for instance) is refused with the sentence above.

**Tests.** In `commands.rs`'s tests, against a real `Store`:
`settings_set_cannot_record_consent_the_consent_command_did_not_check` (the issue's input: the
consent key for a root with a digest; refused, and `read_consent` for that root still answers
`Unasked`); `settings_set_refuses_every_key_another_command_owns` (each table row, the value
unchanged after, each named by the owner's constant); `settings_set_still_writes_the_keys_the_window_writes`
(each key in the list above round-trips through the store `settings_get` reads).

## Round 1 (`review-round1.md`) and what round 2 asks

Round 1 said GO on #161 and NO-GO on #212, #254 and #261. Each finding and its disposition:

- **#161, GO**, with two P3s taken: the test asserts the order of the fabricated `Meta`, `133;C` and
  `133;D;0` between the hook's `133;A` and the prompt's `133;B`; the trust list is narrowed to the
  encoding of two OSC 7 fields, and says no mark carries proof of origin, the hooks' own included.
- **#212 P1, a nested `nu` skips the assignments.** Amended: they move to a block of their own ahead
  of the `TERVIN_NU_LOADED` guard, and the claim is scoped to a nushell that loaded Tervin's hook.
- **#212 P2, the stock prompt.** Amended: the test uses a fixed prompt, and nushell's stock prompt is
  written in `SECURITY.md` as a fabrication route beside bash's default prompt.
- **#212 P2, the test's input and ordering.** Amended: the pane starts in the directory so the one
  submission runs there, `osc9_9` is turned on in the fixture, and the assertions are on the raw
  stream's order (`133;C`, `ok`, one `133;D`) and on the absence of `ESC]2;` and `ESC]9;9;`.
- **#254 P1, docker's replies in `digest`, `destination` and `evidence.destination`.** Amended:
  `isolation_detail` is served by a path allowlist of Tervin-composed fields, and every other string
  is withheld as command output.
- **#254 P1, the error can carry docker's stderr.** Amended: `error` is always withheld as command
  output, which no setting serves.
- **#254 P2, a malformed task-linked intent.** Amended: a row with a `task_id` whose intent is not a
  task-launch object is withheld whole; a row without one keeps its bytes. Both are in the test.
- **#254 P3, the branch is in the prompt and in the row.** Said in `docs/AGENTS.md`.
- **#261 P1, `clipboardAllowedHosts`.** Not reserved, with the reason: the window alone reads and
  enforces it, so a refusal in `settings_set` protects nothing a script in the window could not do
  directly. Round 2 is asked whether that holds.
- **#261 P2, the scan.** Dropped; the table is the owners' own constants, and what that does not
  guard is said beside it.
- **#261 P3, `workflowRuns`.** Added to the window's list.

## Round 2 (`review-round2.md`) and what round 3 asks

Round 2 said GO on #261 and NO-GO on #212 and #254. Closed there: #212's nested `nu` and stock
prompt, #254's docker replies, error, truncated row and branch note, and all three #261 findings.
Open, and the amendment for each:

- **#212 P1, a user autoload file sets the sequences back on.** The claim is narrowed to a nushell
  whose own configuration does not set them back after the hook, and the route that reopens is
  written in `SECURITY.md` and the hook's header. The hook does not fight a later choice the person
  made, as it already does not replace their pre-execution hooks.
- **#212 P2, the capture boundary and the user's own configuration.** The test stops a second after
  the first `133;D` that follows the submission, not at the first prompt pair (Reedline's repaint of
  the submitted line is one), and asserts that a prompt was reached after that `133;D`; and it runs
  under a scratch `XDG_CONFIG_HOME` with no autoload directory as well as `--config`/`--env-config`.
- **#254 P2, valid JSON of the wrong shape.** The intent is parsed into a typed struct with
  `deny_unknown_fields`, the writer's own `IsolationDetail` gaining `Deserialize`; anything else is
  withheld whole. The fixture is in the socket test.
- **#254 P2, the wire type.** A withheld whole intent is serialised into the `intent` string.
- **#261 P3 (GO), the bytes prefix is private.** `state::WORKSPACE_CONSENT_BYTES_PREFIX` becomes
  `pub(crate)`.

## Round 3 and the cap (`review-round3.md`)

Round 3 said NO-GO on #212 and #254. By the rule that a review that does not converge in three
rounds takes the change out rather than adding mechanism:

- **#161: built** (GO in round 1): the test and the `SECURITY.md` sentence. #161 stays open, with a
  comment saying why no mechanism was planned.
- **#261: built** (GO in round 2).
- **#212: taken out.** The hook change itself held: round 3 closed the nested `nu` and the later
  configuration findings. What stood were two P2s on the test, which could not be run here in any
  case: the fixture does not isolate `$XDG_DATA_HOME/nushell/vendor/autoload` (or the platform's and
  a package's vendor directories), so a vendor file there could set a prompt that prints `$env.PWD`;
  and a one-second drain after the first `133;D` can end the read before a slow shell's next prompt,
  where the 45-second deadline and an ordered post-command `A`/`B` would not. Also noted: match the
  whole `133;C` sequence, `ESC \` included, before looking for `ok`; and word the scope as "executed
  the guarded assignments". Left with a comment on #212.
- **#254: taken out.** For rows today's writer produces, round 3 closed every finding: the prompt,
  the error and every docker or image reply are withheld. What stood is the bar for rows the writer
  did not produce: P1, a task-linked row of the right types with the prompt copied into `mounts`, the
  error into `base` and a reply into `evidence.check` is served, because a type check is not a
  source; P2, the wrong-shape fixture must change only `mounts` in an otherwise complete row; P2, the
  derived parser accepts an extra key inside `evidence` and a positional array, which the plan
  promised to withhold whole; P3, `disclosure.rs`'s own unit fixture (a task id with intent
  `cargo test`) would need its assertion changed. Left with a comment on #254, which names the
  smaller design those findings point at: withhold a task-linked intent whole from both outside
  readers, with no projection.

The drafted #212 and #254 tests were removed from the worktree with them.

## Verification before the last commit

Run on 2026-11-20 against `c824db51`, each step after the gate file was gone and the one-minute load
was under 50, with `nice -n 10` and `CARGO_BUILD_JOBS=4`:

- `cargo test -p shell-integration --no-fail-fast`: 115 passed, 0 failed (70 unit, 9, 22 in
  `real_shells`, 14, 0). The fish, PowerShell and nushell cases returned early: none is installed.
- `cargo test -p tervin-app --lib`: 435 passed, 0 failed.
- `cargo test -p tervin-app` for `committed_layout`, `connection_profiles`, `global_hotkey`,
  `external_control`, `mcp_wire`, `url_scheme`, `scripting_dictionary`, `triggers_store`,
  `run_trace`, `menu_bar_extra`, `blocks_end_to_end` and `shell_completion`: 166 passed, 0 failed.
- `cargo clippy -p shell-integration -p tervin-app --all-targets -- -D warnings`: clean.
- `cargo +1.97.1 fmt`: applied.
- No UI file changed, so no `ipc.registered.test.ts` or `exports.reachable.test.ts` run was needed;
  `SECURITY.md` changed, so `ui/src/lib/docs` was run (see the commit).

`block-engine` was not run: once #212 was taken out, no hook changed.
