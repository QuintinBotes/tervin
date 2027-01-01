# Plan: the host rows that waited for spec 004

Tasks: 018 T030 (#828, #113), 001 T030 (#99), 038 T036's rest, 030 T025 and T026.

## What was there

- `host_plugins.rs` reads each host's own plugin list and answers per host `Listed`, `NoPlugins`,
  `NotInstalled`, `Unproven`, `Failed` or `TimedOut`. Settings draws one line per host that listed a
  plugin, and nothing for a host that did not.
- Settings, Skills lists every skill folder with the hosts documented to read it: Claude Code from
  `.claude/skills` and Codex from `.agents/skills`. Muse's own `skills list` is beside the plugin
  rows. Codex's own list was read in a Thread only (038 T035).

## What changes

1. **Orbit's row is drawn whether or not a host lists it**, and says of each host without a line one of three things: it does
   not list it, it was not asked, or it gave no list Tervin could read. Interface only; the answers exist.
2. **`HostPlugins.codex_skills`** (the protected part: one more field in the answer of the existing
   `host_plugins` command, and one more process). For the open project, and so for Settings only,
   `codex --disable remote_plugin app-server` is started, asked `initialize` and `skills/list`, and
   ended with its process group. No `thread/start`, so no model is asked. It shares the plugin
   list's 10 s bound and 4 MiB output bound. Only skills whose scope is Codex's `repo` are named; one
   turned off and one Codex could not read are said beside them. No answer is a sentence and never
   "no skills".

Observed first on codex-cli 0.180.0 with a scratch HOME and no sign-in: it answers in 0.15 s, drops
a request still open when its input ends, does not read `.claude/skills`, and starts no thread. What
it sends when signed in was not observed, and SECURITY.md says so.

## Not built

- Gemini CLI's extension skills, and the sentence that nobody was at the window: the reasons are on
  the task lines.
- Claude's skills stay read from disk. `claude` has no verb that lists them.
