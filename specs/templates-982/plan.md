# Tab templates, what ⌘T opens, and layouts with several windows (#982)

Protected surface touched: the IPC command surface. No SQLite step (a layout is JSON in a row the
`workspaces` table already has), no change to the rules engine, the ledger or the shell hooks.

## What was there already

- A layout saved from Connections already holds every tab of the window; only "Save this tab as a
  layout" holds one. What was missing is several windows.
- `git-service::add_worktree_from` cuts a worktree. Only Threads and Tasks used it.
- The `+` button and ⌘N have a setting (`newButtonAction`). ⌘T had none, on purpose.

## A template is a layout that asks

Three optional fields in the same JSON, so a layout without them is read as before:

- `questions`: `name`, `kind` (`text`, `folder`, `branch`, `host`), and a workflow argument's
  `description`, `default` and `choices`. `{{name}}` in a pane's command is the place of the answer.
- `opensIn`: `folder` (one asked for each time) or `worktree` (a new one, cut at Open). The panes under
  the saved project's root open at the same place under it.
- `window` on a tab: 0 or absent is the window it is opened from; each other number is a new window.

`openLayout` hands a layout with either of the first two to the template panel, so no caller of it can
open one with its questions unasked.

## Commands

1. The host fills them (`template_fill`), with `block_engine::saved`'s scanner, all or nothing.
2. An answer is one visible line. A branch or host may not start with `-` or hold a space. A folder is
   resolved and must exist. An answer that needs quoting is put in single quotes; one with a `'` or `\`
   is refused, because the shells do not agree on how to write those.
3. A place for an answer inside quotes, or in a command with a backslash or a backtick, is refused.
4. The review draws every command, folder and window. One press opens the panes and submits the
   commands through `lib/steprunner.ts`, a run for each pane, so each goes to Tervin Rules first. This is
   `steprunner`'s own argument (every line was listed before it runs) and no new exception.
5. A committed template goes through the committed layout's review, which reads the file and the
   directories again at Open, after the questions are answered. `program`, `args` and `env` stay dropped.
6. A pane on another machine keeps today's offer. A tab not in front starts its commands when first shown.

## IPC

- `template_questions(commands)`: the holes in each, so the window has no scanner of its own.
- `template_fill(commands, answers, opens_in, dirs)`: the filled commands and where it would open. Writes nothing.
- `template_worktree_cut(place, dirs)`: cuts what was shown. Refused if the repository is not the open
  project's, the folder exists, or the branch exists. Beside the repository, `<repo>-<branch>`. Nothing
  removes it.
- `window_new(opening)`: an optional JSON text for the new window, kept in memory under its label.
- `window_opening_take()`: hands it over once, to the window it was given for.
- `workspace_windows()`: the labels of the workspace windows on screen, so a save waits for each.

## Settings

`newTabOpens` (`terminal`), `newWindowFolder` (`project`), `newTabFolder` and `newPaneFolder`
(`focused`): the defaults are what happens today. New terminal (⌘N) and `+` always open a terminal.
