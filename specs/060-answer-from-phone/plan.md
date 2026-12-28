# Plan: list and refuse from a phone (#929, T001 to T006)

Protected surfaces touched: a new caller of `commands::resolve_request` (approvals), a new audit actor
(`paired phone “<name>”`), and new IPC commands. The rules engine, the ledger's seal, the SQLite schema and the shell
hooks are not touched. No new crate in `Cargo.lock`: `ring` is already built into the app through `rustls`.

## Pieces

| Where | What |
|---|---|
| `tervin-app/src/phone_passkey.rs` | The passkey check. Pure: bytes in, an error or the new credential out |
| `tervin-app/src/phone.rs` | What a phone may do (`Act`), the narrow row, pairing, the session, the limits, the stored record, the commands |
| `tervin-app/src/phone_door.rs` | The listener on 127.0.0.1: one request to a connection, `Host` and `Origin` checked |
| `tervin-app/src/phone/page.{html,js,css}` | The page. It loads nothing from elsewhere and its policy forbids it |
| `session-manager/src/tailscale.rs` | `own_name`: this Mac's name, from the `status --json` already read there |
| `ui/src/surfaces/settings/phone.tsx` | Settings, Approvals, Phone |

## Decisions

1. **No word for a grant.** `Act` has pair, sign in, list and refuse, each in two steps where a passkey is asked. The
   door is given two functions, `waiting` and `refuse`; `refuse` builds `ApprovalOutcome::Deny` itself and takes no
   outcome. Every field a request may carry is named, and an unknown one refuses the request.
2. **The row is made from a narrow type.** `Waiting` has the request's id, the Thread's id, the program's name, the kind,
   the risk and two times. The ids are swapped for small numbers before a row leaves. The command, its reason, the
   title, the folder and the branch are never read into it.
3. **Only what an agent is blocked on is listed.** A request with no Thread, one Tervin only observes, and one whose hold
   has ended are left out, so "Refused" is never said of a call that has gone on.
4. **A challenge is one use, one minute, and filed with what it is for** (sign in, or refuse request N). The purpose is
   read from Tervin's own record, never from the phone's answer, so an answer cannot be moved to another request.
5. **The passkey check reads fixed bytes.** The page passes on `authenticatorData` and `clientDataJSON`. The standard
   fixes the key's encoding for ES256, 77 bytes, so it is compared with that form and no CBOR reader is needed.
   `ciborium` is in the lock file for benchmarks only and would have been new in the app.
6. **The stored record is the truth.** Switch, port, this Mac's name and the paired phone are one `kv` row, read again at
   every act. A Forget in another window, or another Tervin on the same database, therefore works at once.
   `settings_set` refuses the key.
7. **The port is kept.** macOS picks it once and Tervin asks for the same one later, because the `tailscale serve` line
   names it. At launch a taken port is an error in Settings, never a silent other port.
8. **The denial comes before its rows.** The `requested` row is queued and not waited for, `resolve_request` denies, and
   only then are both rows checked. If either is missing the refusal stands and the Mac says so (FR-009).
9. **Closing on wrong answers** switches the record off with the reason, so it stays closed after a restart.

## What is counted as a wrong answer

A passkey answer to a challenge Tervin is holding that fails the check. One for a used, unknown or expired challenge is
refused and not counted: nothing in it can be right, and a person slower than a minute must not be shut out.

## Not in this slice

Stop (T007). Requests that no agent's Thread made (`tervin ctl submit`, a check, a sidecar) are not on the phone.

## Tried in a browser

On 2026-12-28 the page was driven in headless Chromium against this door, through a small TLS proxy standing in for
`tailscale serve` and with Chromium's virtual authenticator standing in for a face. It paired, signed in, listed two held
requests and refused one. That is a browser's own encoding of a passkey's answer, and still no phone, no Safari and no Tailscale.
