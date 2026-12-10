# Contract: steering a running turn

## Rust (agent-runtime)

```rust
// crates/agent-runtime/src/runtime.rs, trait AgentSession
/// Put a prompt into the turn that is running now, where the host takes it.
async fn steer(&self, content: String, attachments: Vec<Attachment>) -> Result<()> {
    Err(RuntimeError::Protocol(/* the adapter's `steer` reason */))
}
```

- Default: `RuntimeError::Protocol` carrying `self.capabilities().steer`'s reason (FR-001). The
  tree also has `RuntimeError::Unsupported { runtime, feature }` (`runtime.rs:38-39`); FR-001 names
  `Protocol`, and the plan follows FR-001.
- No adapter in the tree overrides it in this spec's first slice. Muse (003) and the Codex
  app-server (027) override it when they land.

## Host dispatch (tervin-app)

`thread_send(thread_id, content, attachments)` (`crates/tervin-app/src/commands.rs:4816`), wire
unchanged:

| `session.turn_active()` | `capabilities().steer` | Call |
|---|---|---|
| true | `Supported` or `Partial` | `session.steer(content, attachments)` |
| anything else | anything | `session.send_input(content, attachments)` (today) |

## Wire to hosts (blocked on 003 and 027; field names from the spec, not read from a schema here)

- Muse MSP: `turn/steer { commandId, sessionId, expectedTurnId, input }`; result
  `disposition: started | queued | steered`. Only `steered` raises the session's `steer` to
  `Supported`. `started` or `queued` is drawn in the host's words and leaves it `Partial`.
- Codex app-server: `turn/steer { threadId, input, expectedTurnId }`. Error
  `activeTurnNotSteerable` is returned to the composer as the host's sentence; the prompt is held.

## Composer (ui)

`useComposer.ts` returns one `placeholder` and one Enter action from:

| Condition | Placeholder key | Enter |
|---|---|---|
| `turnActive` and `steer.level` in `supported`, `partial` | `thread.composer.steer` = "Steer the running turn. Enter sends it into this turn." | `thread_send` |
| working, not `turnActive`, `continuesThread`, `steer.level === "unsupported"` | `thread.composer.queued` = "Queued by {runtime} for its next turn. Enter queues it." | `thread_send` (today) |
| `holdsPrompt` | today's Hold with the runtime's reason | held by Tervin (today) |
| otherwise | today's keys | today |

No string under `ui/src` reads "steer" on a Thread whose `steer` is `unsupported` or `unknown` (SC-001).
