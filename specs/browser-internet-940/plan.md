# Internet windows for the person (#940, spec 044 step B)

**Date**: 2026-12-26. **Follows**: `specs/044-agent-driven-browser/security-design.md` (D1, D2, D7, D10) and `spikes.md`.

## The stop condition, first

The design builds no internet windows if a way round the guard cannot be closed. S1 left one unmeasured: the address a certificate names. Measured now with a positive control, and it **is** a way round: any `https` site could make macOS send a plain `GET` to a host and path of its choosing, on port 80, from a system process, and refusing the certificate is what set it off. `spikes.md`, "S1, finished for internet windows", has every case. Two changes close it, and both are needed:

1. **A certificate Tervin does not accept is never answered.** Cancelling, rejecting and default handling all fetch; no answer does not, for as long as was watched (150 s), nor when the page gives up, removes the element or leaves.
2. **The guard keeps the server's close to itself until the view has gone past the certificate**, seen as the view's first TLS record of type 23. A server that closes straight after its certificate sets the fetch off without Tervin being asked anything in time.

Service workers and shared workers are turned off, so no load happens without a page whose delegate is asked.

## What is built

- `tervin preview internet --control-fd <n>`, a verb in no usage text. It opens a window only if the descriptor is a socket held by its parent and that parent runs this same `tervin` binary. The address comes over the socket and not in the arguments, which `ps` shows to everybody.
- `preview::Reach`: `Local(sites)` or `Internet`, chosen at opening and never changed (D1). Internet is `https` to a name: no address as numbers, no `localhost`, `.local`, `.internal` or `.arpa`, no user name.
- The guard resolves each name itself for each connection, refuses the name if any answer is not public or is on a network this Mac is on, dials the address it checked, and carries TLS only.
- The rule list lets through `https` and `wss` to names, and nothing else.
- `drive.rs`: `Previews::open_internet` starts the window and forgets it. It is not in the list that `browser-act`, `browser-read`, a grant and the Agents surface read, and its channel closes once it says it opened, so there is nothing to send a message on. It counts towards the four.
- `internet_open`, an IPC command for a workspace window, called by one palette row.

## What a window keeps

Nothing: a non-persistent store, no history, no saved window state, no audit row, no line on stderr. Tervin records neither the address nor that a window was opened, because a record is something an agent can read.

## Not built

Agent access of any kind, the mark on a Thread (D6), the sign-in tripwire (D4), a site question (D3): steps C to E. The file chooser, downloads, pop-ups, passkeys and the browser's own name-and-password box are refused. An address bar: a page is left by its links, Back, Forward and Reload.

## Protected surface

One new IPC command. The rules engine, the ledger, the schema and the hooks are not touched.
