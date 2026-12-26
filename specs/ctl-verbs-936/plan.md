# Plan: three changes to `tervin ctl` (#936, #923, #925)

The control socket and approvals are protected surfaces, so this is written before the review.

## #936: an immediate submit runs the decided line only

- Before: the immediate route wrote kill-line, the line and Return. Kill-line deletes backwards from the
  cursor in bash, fish and PSReadLine, so text right of the cursor ran after the line the rules read.
  The approved route already wrote end-of-line first. No reason was recorded for the difference.
- Now: one constant, `CLEAR_LINE` (end-of-line, kill-line), on both routes.
- Refusing at a prompt that is not empty was the first choice and is not possible: no shell reports its
  edit buffer, and the bytes written since the prompt do not say what is in it. So a half-typed line is lost,
  and the documents say so.
- Not closed: a shell in vi mode, or with either key rebound, on both routes, as before this change.
  Closing it needs a key bound by the shell hooks, which is another protected surface.

## #923: `wait-thread`

- A read. `ThreadWatch` keeps the last state of each Thread and the newest state that ends a wait, each
  numbered, told where the window is told. A wait notes the number, asks what no event says (the process,
  a held request or form), reads the record, then sleeps on a condition variable, at most 250 ms at a time.
- Outcomes: `idle`, `needs_you`, `ended`, `timed_out`. `not_reported` names those the runtime never gives,
  from its declared capabilities.
- Not ended: a pane whose supervisor was lost, and a `disconnected` stream. A Thread nobody here watches is
  refused unless its row says it is over.
- `wait-block`'s bounds and places are shared. No approval, audit row, title, message or command.
- It joins `CTL_READS` in the rules engine beside `wait-block`, so an agent's shell is not asked for it.

## #925: a caller's key

- `key`, optional, on the acting verbs whose answers hold no page content: not `browser-act`,
  `browser-read` or `contribute`. Taken off the line after the caller is admitted and before it is read.
- Scope: what Tervin itself found the caller to be, a sidecar's launch, a pane, or not traced to a
  pane, which only the wide access mode answers. Not the name the tool gives. Everything in one pane shares one
  scope, and so does everything untraced.
- Kept: a SHA-256 of the request, and its answer. In memory, one hour, 64 for each scope. At the limit a new
  key is refused, because letting an old one go would let its repeat act twice.
- A repeat gets the first answer with `"repeated": true` and an audit row; while the first runs it gets
  `"in_progress": true`; with another request it is refused. None reaches a handler, so none can approve.
- Lost when Tervin restarts or external control is switched off: a repeat after either can act twice.
