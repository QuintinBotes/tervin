# Plan: the window that keeps sign-ins (#1038)

Touches two protected surfaces: the IPC commands (three new) and the audit (three new rows). No schema change, no
new rule, no new dependency.

## Who does what

| | The window's own process | Tervin |
|---|---|---|
| Lock, Touch ID, key, seal, cookies | Does it | Never. `profile_seal.rs` is named by `preview_keeps.rs` and `preview_window.rs` alone, which run there and which a test reads from the source |
| Forget everything | Its button asks Tervin | Ends the window, then deletes the key, then the file |
| Knows | Everything | Whether there is a profile, when its file was last written, and the sites' names while the window is open, in memory |

One process pair and one channel, as an internet window has today. The differences:

1. **The word for it goes over the channel, not in the arguments.** The first line is the address; `keep ` or `make `
   before it asks for the profile. `ps` shows the same words as for any internet window.
2. **The channel stays open**, for three lines from the window: `sites`, `forget`, and its closing. Tervin sends it
   nothing, and the window refuses what a page pane is not told either. When Tervin goes, the window seals and
   closes, so no window outlives the Tervin that can end it.
3. **The wait for "ready" is five minutes** and not thirty seconds, because Touch ID and the Keychain wait for a person.

## Opening, in order

Take the lock; ask Touch ID; read the key; open the file; put the walls up; put cookies and local storage into the
store that keeps nothing; load the address. Any failure is no window, with the reason.

- **Touch ID is passed over only where this Mac has none** (`LAError` not available, not enrolled, not paired). Locked
  out after wrong fingers, or any answer not known here, is a refusal.
- **Make** needs that neither the file nor the key is there. The key is added, never updated, so one another program
  put there first is an error and not used.
- **File without key, key without file, or a file that does not authenticate** is refused with a sentence and nothing is
  written. Forget everything is the way out.

## The file

`<data>/browser-profile/profile.sealed`, folder 0700, file 0600, written by `paths::write_private_within`.

    "TVNPROF1" | 16 random bytes | AES-256-CBC of the plist | HMAC-SHA256 of all before it

Two keys, for the cipher and the tag, each HMAC-SHA256 of a word under the 32 random bytes in the Keychain. The tag is
checked, in constant time, before anything is decrypted. Both come from macOS's own CommonCrypto: no AEAD is
among the dependencies, CommonCrypto's GCM is not public, and a new dependency needs the owner. The plaintext is a
binary property list, `cookies` (each cookie's own properties) and `local` (WebKit's bytes), so no cookie passes
through a type of Tervin's.

## Keeping

At a finished load, at most once a minute with the last one not lost, and as the loop ends (close, ⌘Q, Dock, Tervin
gone). Cookies without an end date are left out. A fetch that fails writes nothing. If WebKit's network process was
replaced since the start, its memory went with it, so nothing is written any more and the title says so: an empty
store must not be sealed over a full one.

## Tervin's side

- `browser_profile_status`, `browser_profile_open(address, make)`, `browser_profile_forget`. Each asks that a workspace
  window calls it. No `ctl` verb, MCP tool, trigger or list names them.
- `Previews` counts the window with the internet ones and keeps it in a slot no read, act, list or grant looks in.
- Audit rows: `browser profile opened`, `emptied`, `deleted`, by `user` or `tervin`, with no address or site. A row
  SQLite refuses does not undo the person's act; they are told (#587).
- Thirty days after the file was last written, with no window holding the lock, Tervin deletes key and file (`emptied`).
  Looked at as Tervin starts and each hour.

## Known limits

- A copy of the file put back later opens: it is authentic, only older.
- The file's date is the measure of "last used", and a program running as the person can change it, as it can delete
  the file.
- An agent running as the person can see that the file and the audit row are there, by reading the disk. Tervin tells it
  nothing.
