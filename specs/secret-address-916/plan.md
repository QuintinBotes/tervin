# A local address that adds a secret (#916, option B, first version)

The owner chose option B of `../secrets-by-placeholder-916/design.md` on 2026-12-26, first slice only: one secret,
one site, `Authorization: Bearer`, `GET` and `HEAD`. That document has the reasons. This one says where it is
built and what was left open there.

## Protected surfaces touched

- **IPC**: four commands, `secret_address_state`, `secret_address_set`, `secret_address_forget`,
  `secret_address_remove`. The value crosses once, inwards, from the paste. No answer carries it.
  `thread_start`, `thread_resume`, `thread_fork`, `thread_handoff_send` and the Board's launch gain refusals.
- **Audit**: two rows for each request sent, through the store's existing `append_audit`. No schema change, and
  nothing in the rules engine changes.

## Pieces

| Where | What |
| --- | --- |
| `agent-runtime/src/profile.rs` | `AgentProfile::secret_address`: the route's name, host and variable. Never a value |
| `tervin-app/src/secret_address.rs` | the value's own type, `Desk` (value, approval, one grant per launch), the listener, the one outgoing request, the commands |
| `commands.rs` | `start_thread_agent` and `resume_thread_agent` ask for a grant just before the adapter starts, and end it on any failure. `ThreadStartRequest::by_hand` is set by `thread_start` alone |
| `clarify.rs`, `judge.rs`, `work.rs`, `route_cli.rs` | refuse a profile with a route |
| Settings, Agents | the form, the state, Forget and Remove |

## Lifetimes

The value: from the paste until Forget, Remove, any change to that profile, or quit. A grant: made just before the
adapter starts, usable once the launch has finished, until Stop, a failed launch, a resume, Forget, or the session no longer being there or running. It is
checked just before each request goes out, again before the answer is passed back, and once a second, when the
listener closes. Ending one also drops its open connections.

## Left open by the design, and the stricter answer taken

1. A redirect to another site is refused without its address, where the design passes it back.
2. A fork and a handoff start a Thread by a press, and are refused: only the composer and Resume are "by hand".
   So is a Thread a trigger asked for.
3. Only `Accept`, `Accept-Language`, `If-None-Match`, `If-Modified-Since` and `User-Agent` are passed on, and only
   a short list comes back. `Set-Cookie` does not: it may be a new credential.
4. The request's audit row is written before it is sent. If it cannot be, nothing is sent.
5. A change to anything the profile runs as, not only to the route, forgets the value.
6. The variable for the address has the same checks as the secret's name. Names that select a model account or a
   model's address are refused, since the owner said "not now" to model keys.
7. One route in the whole of `agents.toml`: a second profile is refused until the first is removed.
8. The launch is refused if the value is in anything handed to the adapter, the first prompt included.
9. HTTP/1.1 only and no reused connection, so nothing below Tervin can send a request twice.

## Less than the design

- Codex's `exec` mode ends its process after each turn, and the right with it. A turn that starts within a second of
  the last one's end keeps it, which is the same Thread's.
- The sheet with the host and what is allowed is in Settings, where the value is pasted, and not in front of each
  launch. A launch with no value held is refused and says where to paste.
