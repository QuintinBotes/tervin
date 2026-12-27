# Review, round 1 (#940)

**Reviewed**: `c41039f3` against its parent, by Codex (`gpt-6.3-astra`, high effort, read only), 2026-12-26. **Verdict**: CHANGES NEEDED. No P1. It ran no test and opened no window, and says it has not established whether the network or agent restrictions can be bypassed. One round, by the owner's rule: the fixes below were not reviewed again.

Every fix is in the commit that adds this file.

| | Finding | What was done |
|---|---|---|
| P2 | `carry_tls` keeps a thread and two sockets for good when the page leaves and the server says nothing. The older `carry` does the same | **Fixed** for internet windows: the page leaving shuts the server's connection both ways. `a_page_that_leaves_ends_its_connection_to_a_server_that_says_nothing` holds it, and fails without it. `carry`, which reaches only a dev server on this Mac, is older and unchanged |
| P2 | Each unanswered certificate keeps its block until the process ends, and WebKit's documentation asks for an answer | **Stated** in SECURITY.md. Every answer tried sets off the fetch this closes (`spikes.md`), so there is nothing to change it to |
| P2 | A TLS record of type 23 is evidence of being past the certificate and not proof: TLS lets early data be one | **Worded down** in `carry_tls` and SECURITY.md. The view was watched to send no early data, five connections |
| P2 | An address just under the length limit passes in the app and is refused in the window's process, where nobody hears why | **Fixed**: the app measures the address it will send. In `an_internet_window_goes_to_https_names_and_nothing_on_this_machine` |
| P2 | A name that does not resolve leaves a blank window and says nothing. Older for local previews | **Fixed** for internet windows: the title says the page could not be reached. `a_page_the_network_did_not_bring_is_told_from_one_refused_or_left` holds which failures count; the title was watched once in a real window, typed and followed, and no test reads it |
| P2 | "A site's own password box" and "uploads" are refused: a password typed or a file pasted into the page is not | **Corrected** in SECURITY.md, CHANGELOG.md and `plan.md` |
| P2 | SECURITY.md says only `https` passes; `wss` does too | **Corrected** |
| P2 | The palette says no agent can see the window; a program allowed to record the screen can | **Corrected**: it says what Tervin lets an agent do |
| P3 | The changing-address test counts requests and not connections | **Fixed**: it counts connections |
| P3 | One read asserted to return six bytes; a comment promising what the test does not check; ARCHITECTURE.md's menus and "unread"; T031 saying both that step B is built and that it is not | **Fixed** |
| P3 | The certificate test returns early where port 80 is taken or macOS does not fetch the control; it watches for seconds, not 150 | Left: it prints which. The long watch is in `spikes.md` |
| P3 | "Keeps nothing" is tested by a cookie and `localStorage` alone | Left: files on disk were looked at by hand (`spikes.md`) |
| P3 | Byte-by-byte writes may be read together; the opener's test names files and not functions; the open-files limit is not put back to its first value | Left |
