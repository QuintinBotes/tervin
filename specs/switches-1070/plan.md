# Plan: every extra switched per project (#1070)

One page switches plugins and skills, outside services, MCP servers and Tervin's own screens for one project
folder. The issue holds what was decided. This file holds how.

## What was tried first (2027-01-01, Claude Code 2.1.358, Codex 0.180.0, empty folder)

| Leave out of one launch | Claude Code | Codex |
|---|---|---|
| A plugin | `enabledPlugins: {"x@m": false}` in `--settings`. `init` no longer names it, its skills or its MCP server | `-c plugins.x@m.enabled=false`. With quotes round the name it is silently ignored |
| An MCP server | `deniedMcpServers: [{"serverName": "x"}]` in `--settings`. `init` no longer names it | `-c mcp_servers.x.enabled=false`. `codex mcp list` says disabled; `mcpServerStatus/list` still names it, so no session was seen without it |
| A skill | Not found | `-c skills.config=[{path,enabled=false}]`. It replaces the whole list, so the person's own entries must be read and sent too |

With two `--settings` Claude Code takes the last and drops the other. So the switches go in the per-Thread file that
already carries Tervin's hooks, never in a second flag. `~/.codex/config.toml` had the same hash before and after.

## What slice 2 measured (2027-01-01, Claude Code 2.1.358, Codex 0.180.0)

Each Claude Code run had a `PreToolUse` hook in the same file and was told to run one command.

| In the settings file | Seen |
|---|---|
| The hook alone | The hook ran. 35 servers |
| `enabledPlugins` false for one, `deniedMcpServers` for one | Both gone. The hook ran |
| `allowedMcpServers` with one | Only that one. Those of plugins and of claude.ai were gone too |
| `allowedMcpServers` empty | No server |
| `enabledPlugins` false for a plugin that is not there | No harm |
| **One value of the wrong type** | **The whole file was dropped without a word. The hook did not run and the command did** |

- "blocked by enterprise policy" on stderr is what Claude Code says of a server these lists leave out. It is no fault.
- `SessionStart` hooks run before `init`, and `init` comes before any tool call (the recorded stream).
- A server's name may hold letters, digits, `-` and `_` only, by the text in the program. So `plugin:x:y` and
  `claude.ai Gmail` cannot be written, and writing one would drop the file.
- `claude plugin list --json` took 0.16 s, Codex's list 0.52 s and its `skills/list` up to 0.2 s. No list is kept.
- Codex, with `codex mcp list` in a folder of its own: `enabled=false` for a server it does not know is an error and it
  does not start. With a made-up `command` beside it, it starts. A `url` on a server with a `command` is an error.
- Codex's `skills.config=[{name="x",enabled=false}]` turns a skill off by name, a repository's and its own too.

## Store

No schema change. One `kv` row per project, `project.extras.<folder>`, written only by its own command and named in
`OWNED_PREFIXES`:

    {"v": 1, "base": "all" | "plain", "except": ["screen:board", "plugin:claude:orbit@m", "service:slack", …]}

- `all`: on, but for the exceptions. `plain`: off, but for the exceptions. An extra that a later version adds is so
  off in a plain project with nothing migrated.
- **One resolver in the host** answers for reads, writes, the one-time reading, launches and sending. It returns the
  folder, whether its row was read, and the switches. In a repository the folder is the outermost repository's, as
  `open_project` has it; a linked worktree is its main checkout's only when that checkout's own list of worktrees
  names it, so a `.git` file alone proves nothing. Outside a repository it is the directory itself. The key is made
  from a path that is valid UTF-8 and never from `display()`.
- **Nothing is inherited.** A repository cloned into a folder used before is new, and plain.
- **No project in front** (home, `/`): every screen is drawn, as today. There is nothing to switch.
- **A row that cannot be read**: screens are drawn and the page says so. What slices 2 and 3 do then is theirs to say.

**One change at a time.** The command takes one extra, on or off, and the folder the person was shown. It is refused
when the project in front is another by then, merges with compare-and-swap, and tells every window.

**A project used before.** Nothing records one, so it is worked out once: `last_project_root`, the roots on the board,
the folders in existing per-project `kv` keys, and local `recent_dirs` and `blocks.cwd` that still exist. Each goes
through the resolver first, so `/repo/src` counts for `/repo` and gets no row of its own; home and what is above it are
left out. Each project gets an `all` row, and the marker `project.extras.since` (an owned key too) is written in the
same transaction. It runs in the window's start after both stores are open and before a pane, a root or a background
reader, so a folder opened today is never history. Until the marker stands every project reads as `all`, which is also
what `tervin agent start` sees if it runs first. A mistake leaves an extra on and never takes one away.

## What off means

| Group | Off |
|---|---|
| Screens | Not in the sidebar, More or the palette. Tervin leaves its chord unhandled. The message box is not drawn |
| Plugins, skills | Asked to be left out of each launch Tervin makes in the project. What was asked, what was seen and what cannot be told are three things on the row |
| MCP | ACP: not in the list Tervin sends. Claude Code and Codex: as in the table |
| SCF | No Board view and no request for this project. While a run is leased here the switch waits: it says the run must be sent or given back first |
| Slack | Nothing about this project is sent. The row says that this includes an agent waiting |
| GitHub | Tervin asks `gh` nothing for it. `gh` typed in a pane is the person's own |
| Trackers | No switch: Tervin only tests the connection. The row says so |

**A hidden screen never hides a question.** The waiting slot, banners and verdict notices call `setSurface` and keep
doing so; the navigation draws a hidden screen while the person stands on it. `SURFACES` stays whole and marks Board,
Agents and Review as optional. **Terminal and Settings cannot be switched off**, and one predicate answers for the
sidebar, More, the palette with its nested views, and the chords. Three gaps the review found are closed in slice 1:

- Orbit's questions are read by the Agents screen and verdicts by Review, only while mounted. The shell reads both for
  the project in front when their screen is off, and the waiting slot counts them.
- The waiting route clears a filter on Agents that would leave the request out, and a sheet is only put aside for a
  request that is really drawn.
- The message box also carries agent letters and prompts held for a turn. Those stay mounted; only the box goes.

**Never on the page:** Tervin Rules, publish-guard, circuit-breaker. The host refuses a write that names one, matched
on the name before `@` whatever the marketplace, and a launch never leaves one out, whatever the row says.

**What the page says it cannot do:** an agent typed into a pane loads what its own settings say; so do agents on
another host, Orbit and a partner. ACP agents have no plugin switch. After a launch, Claude Code's `init` is compared
with what was switched off; anything still loaded is said on the row and in the Thread.

## Slices, one pull request each

1. Store, resolver, the one-time reading, two commands (`project_extras_get`, `project_extras_set`), the page, screens.
   It changes no launch and sends nothing.
2. Plugins, skills, MCP. Built. What the review asked for, and where it is held:
   - **The dropped file** (1): only names both hosts take are written (`a_name_a_host_would_refuse_is_said_and_never_written`),
     and a session that did not run Tervin's `SessionStart` hook is ended, with switches or without
     (`a_claude_whose_hook_is_never_heard_from_is_stopped_and_the_thread_says_why`).
   - **Codex** (12): `a_codex_that_will_not_start_with_what_is_switched_off_is_not_run_ungated`. The profile's own
     `CODEX_HOME` and its `skills.config` are read and kept (`what_off_means_for_codex_byte_for_byte`).
   - **Every constructor** (13): `every_launch_is_asked_about_its_projects_switches`. A container gets nothing left out,
     and its Thread says so.
   - **Two plugins of one name, and no `init`** (14): `a_row_says_what_is_asked_what_was_seen_and_what_cannot_be_told`.
   - Less than was planned: in a plain project the servers of a plugin that is on stay out of Claude Code.
3. Services. Built. Each Slack post carries the project it is about, taken where it arises and not from the root in front. An
   unknown project is not posted, and the switch is read again just before sending. Where each claim is held:
   - **Slack**: `slack_is_told_nothing_of_a_project_it_is_off_for`, also switched off while the webhook's variable is read, and
     `a_post_is_about_the_project_it_arose_in_and_is_not_sent_where_none_can_be_told`. Home is no project and is posted as before.
   - **GitHub**: `gh_is_not_asked_for_a_project_github_is_off_for` and `every_gh_this_crate_finds_is_found_for_a_project`.
   - **SCF**: `scf_is_sent_no_answer_and_no_start_for_a_project_it_is_off_for`, `forge_cli_is_not_run_for_a_project_scf_is_off_for`,
     `a_follow_stops_when_scf_is_switched_off_for_its_project_and_none_starts`, `a_runner_asks_scf_nothing_for_a_project_it_is_off_for`
     and `scf_cannot_be_switched_off_while_a_run_is_leased_for_this_project`.
   - **A row that cannot be read** asks no service:
     `a_row_that_cannot_be_read_lets_no_service_be_asked_and_the_next_change_keeps_it_so`. Nor does any project before the
     one-time reading is done: `no_service_is_on_before_the_projects_used_before_are_worked_out`.
   - Less than was planned: a follow of a run that another Tervin on the same data shows ends at its next connection, not at once.

A group is drawn on the page only in the slice that makes it work. Until then the page does not name it.

## Tests that carry the claims

- `a_folder_never_opened_is_plain_and_one_used_before_keeps_everything`
- `a_repository_cloned_into_a_used_folder_is_plain`, `a_visit_to_a_subfolder_makes_no_row_of_its_own`
- `a_linked_worktree_has_its_projects_switches`, `a_git_file_that_names_a_checkout_which_does_not_list_it_gets_nothing`
- `two_windows_changing_two_switches_keep_both`, `a_change_for_a_project_no_longer_in_front_is_refused`
- `the_one_time_reading_runs_once_and_a_crash_in_it_leaves_everything_on`
- `a_repository_cannot_switch_anything_on` (a `.tervin/` holding the row's bytes)
- `no_write_can_name_rules_publish_guard_or_circuit_breaker`, `a_row_that_names_one_anyway_leaves_it_on`
- `a_switched_off_plugin_is_in_the_file_that_still_carries_every_hook`
- `a_hidden_screen_is_still_reached_by_what_waits`, `a_hidden_screens_chord_reaches_the_terminal`
- `slack_is_told_nothing_of_a_project_it_is_off_for`
- `an_orbit_question_and_a_verdict_are_counted_with_their_screens_off`, `a_letter_arrives_with_the_message_box_off`

## Review

Codex, 2027-01-01, read-only: NO-GO on the first text, with five P1, ten P2 and two P3. All 17 are answered above: 2,
3, 4, 6, 7, 8, 10, 11, 16 and 17 in slice 1, and 1, 5, 9, 12, 13, 14 and 15 in the slice they belong to.
