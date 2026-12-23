# Review, round 1

Codex, `gpt-6.3-astra`, high effort, read-only, of 70205387. Verdict: NO-GO.

| Finding | Origin | Answer |
|---|---|---|
| P1. The fallback folder is created with default permissions and made 0700 after | the helper is older: the daemon's and the control socket use it | Not changed here. On macOS the temporary folder is the account's own. On a Linux `/tmp` a folder or link somebody else planted is refused, and in the moment before the 0700 other accounts can read its name and nothing is in it. The one before this change was no gate at all. Listed in small-defects.md. |
| P2. On Linux, a data folder that gave a 104 to 107 byte path now goes to the temporary folder, and fails where `TMPDIR` is itself over 60 bytes | introduced | Not changed: the limit is the shared helper's, macOS's on purpose. The Thread says it has no gate, as before. |
| P2. Two processes that resume one Thread share the socket's name | older | Not changed. |
| P2. The test did not show that the gate answers | introduced | Fixed: it puts a call to the socket the settings name, and is refused. |
| P3. The test removed a folder that could hold another session's file | introduced | Fixed: only an empty one. |
| P3. Documents named the old folder, and the plan a wrong length | partly introduced | Fixed. |
