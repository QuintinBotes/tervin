# Threads: fork Claude Code, shorten, a web page, a first AGENTS.md (#1017)

**Surface**: two new IPC commands, `thread_compact(thread_id)` and `web_page_fetch(address)`. No
schema column. One new event kind, `context.compacted`. One new capability, `compact`.

## 1. A Claude Code Thread is forked

1. `claude --resume <id> --fork-session`, in the worktree `thread_fork` (#915) already cuts. Profile,
   mode, rules, Task and Role checks are that command's and are not written again.
2. The capability is `Partial`. Its note says that Tervin has not seen a real one yet, and changes only
   when this Tervin watched one: `ForkWatch` in `claude/fork.rs`. The menu shows the note.
3. What is watched, on every fork: Claude Code's first answer names another session than the original,
   and at the end of the copy's first turn the original's transcript still begins with the bytes it had
   and has no line written from the copy's directory. The same id, or such a line, ends the agent at
   once and says so on the timeline.
4. Refused before an agent starts where Claude Code's folder is known and holds no transcript for it.
5. Claude Code has no turn boundary for `turn_active`, so a fork asks `mid_turn`, which for it is the
   Thread's state. Codex's answer is what it was.

## 2. A conversation is shortened by its agent

1. `AgentSession::compact`, refused by default. Claude Code: the message `/compact`. Codex app-server:
   `thread/compact/start`. ACP: `/compact` as a prompt, only while the agent announces that command.
   `codex exec`, a model on this machine and Muse: refused, with the reason.
2. Asked on the card first: it cannot be undone and uses tokens. Refused during a turn.
3. `context.compacted` is written only from the agent's own report, whoever asked for it, with the
   counts it reports and no others. ACP has no such report, so nothing is written there and the note says so.

## 3. A web page is attached

1. `web_page.rs`: https, a public name, port 443, no user name. Each hop is looked up through the
   preview's `public_addresses` and the client is held to those addresses. Five redirects, each checked
   again. No proxy, cookie, credential or retry; 15 s and 2 MiB for all of it.
2. Text only comes back: `html5ever`'s tokenizer (already locked) with scripts and styles left out and
   what CSS hides kept, so that the person sees it. Control and bidirectional characters are removed, `@` is written `＠` (Claude Code attaches the
   file a path after it names), and it is cut at 24 KiB with the cut said.
3. The host packs it as a quotation between two lines holding a random mark, so a page cannot end it.
   The window shows that text and attaches it as `Attachment::Text` on a second press.
4. No `ctl` verb and no address in any event or link reaches it.

## 4. A first AGENTS.md

A button in Settings' instructions panel and a palette row put a request in the composer. Both read
`project_instructions` at the press. No IPC, nothing sent.

## Not observed

No live agent was run for this. The gated tests to run are named in `docs/AGENTS.md`.
