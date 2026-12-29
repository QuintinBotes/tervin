# Codex review of the built diff (gpt-6.3-astra, 2026-12-28): NO-GO

One review, as the brief asks. What was done with each finding:

- P1 handoff packets without evidence: receipts are now read for the whole Thread (`handed_over_prompts`), and a packet below a
  Task's own lines is recognised. **Left:** a packet whose opening the person removed and whose send was never confirmed.
- P1 runtime echoes: Codex's and Muse's own words are never served, whatever the rows show. **Left:** another runtime's words in
  a fork, or after retention removed the attachment's row. Those runtimes keep attachments out of the prompt's row.
- P2 Prompt History's Reuse makes attached text typed text, and a title: before this change, not fixed, said in SECURITY.md.
- P2 a typed opening sentence was withheld: fixed, a packet needs a heading too.
- P2 an agent's plan steps and commands can quote an attachment: before this change, not fixed, said in SECURITY.md.
- Documentation: SECURITY.md, AGENTS.md and ARCHITECTURE.md now say these limits.

The verdict as it was given follows.

## Findings

**P1 — A handoff can disclose attached output before its receipt exists.**  
`crates/tervin-app/src/disclosure.rs:525–549,648–659` · **Pre-existing, incompletely fixed.**

`event_rows` recognises a packet by its opening sentence or a receipt in the supplied events. Neither is guaranteed.

- `commands.rs:11805–11837` sends the packet before recording the receipt. A possibly-sent failure leaves no receipt.
- `ctl.rs:2424` reads only 500 events. `store.rs:4698` selects them in **ascending** insertion order. A prompt at position 500 and its receipt at 501 remain separated permanently on this surface.
- Task handoffs start with `Task:` rather than the briefing opening (`work.rs:10154,10187–10190`).

**Input:** An edited handoff containing `Build failed\n\nhunter2`, with the opening removed, recorded as a Codex prompt with `attached: 0`. Its receipt is event 501.

**Output:** `{"text":"Build failed\n\nhunter2"}` with prompt disclosure enabled.

Record packet provenance on the prompt itself, independently of confirmation that delivery succeeded.

**P1 — Runtime echoes are protected only when the evidence survives in the returned timeline.**  
`crates/tervin-app/src/disclosure.rs:534–548,627–635,857–863` · **Pre-existing, incompletely fixed.**

Three paths remain.

- Codex emits a steer’s prompt only after acknowledgement (`codex/app_server.rs:2244–2260`). Notifications can arrive first. A rejected or interrupted request may never produce that prompt row.
- A fork or a continuation under a new Thread inherits the runtime conversation without copying its earlier attachment rows (`commands.rs:9302–9348`).
- Retention deletes individual old events while keeping newer events of the same Thread (`store.rs:1813,1870–1878`).

**Input:** A Codex conversation containing attached `hunter2` is forked. The child receives an ordinary prompt and reports a failure `rejected: hunter2`.

**Output:** `{"reason":"rejected: hunter2",...}` with prompt disclosure enabled. A Codex diagnostic carrying the same message is served even with that setting off.

The protection needs durable conversation-level evidence, including pending sends and inherited history.

**P2 — Prompt History’s Reuse loses the attachment boundary.**  
`ui/src/components/PromptHistory.tsx:250`, `ui/src/components/ThreadPanel.tsx:853–882`, `crates/block-engine/src/store.rs:1762,4362` · **Pre-existing.**

**Input:** Reuse a recorded Codex prompt containing the attached text `hunter2` and typed text `why?`, then submit it unchanged in a new Thread.

**Output:** The new prompt has `attached: 0`. `read-thread` serves `hunter2\n\nwhy?`. The new Thread's title also contains that text, which reaches `list-threads` and MCP fleet status independently of prompt disclosure (`disclosure.rs:335`, `mcp_server.rs:968`).

This is a product-generated reuse path where Tervin has the original boundary available.

**P2 — An ordinary, unattached prompt can now be withheld.**  
`crates/tervin-app/src/disclosure.rs:511–516`, `crates/agent-runtime/src/handoff.rs:2482–2503` · **Introduced.**

**Input:** A person types `You are picking up work in progress. Review the parser.` with no attachments. The recorded count is zero.

**Output:** `withheld: "command_output"` and a note, with no `text`. Subsequent runtime reasons are also suppressed.

The briefing heuristic takes precedence over the recorded count and applies to every runtime. This is a conservative choice, but it breaks the unconditional promise about unattached prompts.

**P2 — Agent-generated structured fields can repeat attachments independently of both text switches.**  
`crates/tervin-app/src/disclosure.rs:686–698,746–757,778–787`, `crates/tervin-app/src/ledger.rs:365` · **Pre-existing.**

**Input:** Codex incorporates attached output `hunter2` into a plan step `Investigate hunter2` or a recorded command `grep hunter2 log`.

**Output:** The step appears in `read-thread` and `read-plan`. The command appears in command rows and, when recorded as a Run, in MCP recent runs.

The plan acknowledges quotations in agent messages. That exception also needs to account for structured agent-generated text, which has no equivalent switch.

### Documentation

| Severity | Location | Finding | Origin |
|---|---|---|---|
| P2 | `SECURITY.md:157–163` | The unconditional attachment and runtime-echo guarantees exceed the implementation, as shown above. | Introduced |
| P2 | `docs/AGENTS.md:2439–2444` | The same guarantees omit missing receipts, incomplete history and inherited conversations. | Introduced |
| P3 | `docs/AGENTS.md:1718–1720` | Codex and Muse do not emit a separate `context.attached` for every attachment. | Pre-existing |
| P3 | `docs/ARCHITECTURE.md:4915–4919` | The description omits packet recognition overriding even a known count. | Introduced |
| P3 | `docs/AGENTS.md:2434–2437` | Unclassified message excerpts are stripped unconditionally, including when prompt disclosure is enabled. | Pre-existing |

## Checks that passed

- **Counting.** `runtime.rs:374–383` and `disclosure.rs:651` consistently use Unicode scalar values. Multiple attachments, separators, non-BMP characters and an empty typed suffix calculate correctly. I found no mutation of the recorded text after counting.
- **History.** The blank-line inference holds for the actual historical joins. The original Muse implementation, `6ac720c1`, `6deeb5a5` and `023203df` all preserve `\n\n` between attached and typed text.
- **Launch.** I found no behavioural regression in first turns, later turns, steering or `codex exec`. Codex still accepts attachment-only text turns. Muse still skips a blank launch prompt before inspecting attachments. Consequently, a blank Muse launch with an image does not refuse that image before spawning, as before.
- **Personal records.** Storage, search, Markdown export and handoff construction retain the combined text. The Thread timeline still renders its existing summary, with its existing display limits.
- **Contract.** No existing JSON field type or recorded variant is removed. `attached_chars` and `note` are additive. Contract 1 is defensible under the documented shape rules.
- **MCP.** I found no direct timeline or transcript-search route through MCP. The title and ledger qualifications above remain.

This was a static, read-only review of the diff, new files, surrounding implementation and Git history. `git diff --check HEAD` passed. I did not run the test suites or live runtimes.

**NO-GO**
