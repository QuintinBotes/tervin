# A log of every request Tervin itself makes (#1019)

## What there is

`nothing_leaves_this_machine.rs` lists every file that can reach off this Mac, and SECURITY.md draws that list. Nothing says
what was sent on a given day.

## Decisions

1. **One small module, `tervin-core/src/requests.rs`.** A list in memory for as long as Tervin runs. No table, no file, nothing
   sent. It is neither the audit trail nor the ledger. Nothing found in the code asks for it to survive a restart, so it does not.
2. **A row** is the time, a feature (a fixed word, one for each row of the test's table that sends), where to, who carried it, how it
   ended in fixed words, and body bytes each way where Tervin counted them. No path, query, user name, header, token, body or error text:
   the module is given an address, keeps scheme, host and port, and never stores the text it was given.
3. **Tervin's own HTTP goes through one function**, `agent_runtime::listed::send`, which reads the address and the body's length off
   the request that goes out. `listed::chunk` counts what is read. `tervin-connect` cannot see that crate and lists in its one `send`.
4. **A program Tervin asked** (git, ssh, gh, scf-cli, Orbit, the browser, an agent given an MCP server) is a row that says it was asked,
   with the host where Tervin knows it, and "not counted". Tervin did not see the request and the row does not say it did.
5. **Loopback is left out**, except where a proxy is set in Tervin's environment and the client is the one that uses it: that request
   may have left. A debug-only seam lists loopback for tests.
6. **200 rows for each feature**, the oldest of that feature going first, with a count of how many went. For each feature and not in all,
   so that a page's hundreds of connections cannot push out the one request a week that matters. About 6,000 rows of a few hundred
   bytes is the most.
7. **Never in the way.** Recording is one lock held for a push or a field write, no I/O, no error to handle, and no panic.
8. **Held complete** by the same test: each row of `OUTBOUND` names its feature or says why it logs nothing; the feature has to be
   the first argument of a call in that file; every feature is in the table; and no reqwest is sent or read past `listed` in
   `crates/*/src`.

## Protected surface

- **IPC**: one command, `requests_read`, no arguments, answers with the list. It is not given to `tervin ctl`, an MCP tool or a trigger.
- Rules, audit, ledger, schema and shell hooks: untouched.

## Drawn

A Requests group on Diagnostics: newest first, a filter by feature, Copy, and what the list cannot see. A command palette row opens it.

## Not covered, and said

Name lookups; what agents, shells and the asked programs send by themselves; a `tervin` command typed in a terminal, which is another
process; a link opened in the browser from the window. A redirect the model endpoint client follows on the same host is one row,
with its bytes sent not counted. An HTTP/2 request the server says it did not process is sent again by `reqwest`, which does not say so.
The test sees one construct of a kind in a file, not a second one beside it.
