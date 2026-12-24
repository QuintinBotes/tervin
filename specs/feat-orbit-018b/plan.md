# Plan: the Grill's launch (spec 018 T006, T007, part of T010)

`LaunchDraft` gains `purpose: "work" | "grill"` (serde default `work`), compared with the rest
of the draft at submit, so a Grill's preview never launches as work or the reverse. A Grill is
the same `task_launch` path with three differences, all decided at preview and kept in
`PreparedLaunch` so the prompt sent is the prompt shown:

- The prompt: the Task's title, body and criteria, the Spec's file as approved (refused when the
  file's hash is not the approved one, or there is no Spec), Orbit's procedure and schema
  vendored from `5bd5dff` under `crates/tervin-app/assets/orbit/`, ending "answer with one JSON
  object matching this schema".
- On Claude Code, `disallowed_tools` carries the edit, shell and subagent tool names. On other
  hosts the preview says "observed, and read-only by prompt only" (T011 owns their gate).
- The sealed intent carries `"purpose":"grill"`; a work launch's row is unchanged. A Grill keeps
  no resume record, since a resume rebuilds the config without its refusals.

UI: "Grill this Task" in the card menu, off without a Spec with its reason, opening the
launch modal with `purpose: "grill"`; the modal draws `purpose_note`.
