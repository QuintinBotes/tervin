# The interface in other languages (#1039)

**Protected surfaces touched**: none. The setting `language` goes through the appearance record and
`settings.toml`, which exist. There is no new IPC command.

How a language is made, checked and read by a speaker is in `ui/src/lib/languages/README.md`. This
file holds what was decided and what is left.

## Decided

- A change is drawn at once. A reload would lose the terminals' screens and unsaved text. `App`
  renders again on `spokenLanguage`; three memoised places subscribe themselves. A call to `t()` at
  import time would keep the first language, and a test refuses one.
- What is a safety sentence is decided on the English words, not on a list of keys.
- An ordinary stale or missing line is named by `scripts/languages.mjs` and fails nothing. A stale
  safety sentence fails the suite; `drop` shows the English until somebody translates it.
- The first chunk holds no translation. It does hold the names of the keys: moving some 3,300
  sentences into the list made it 252 kB larger (about 70 kB compressed), in every language.

## Not built: what the Rust side says

Counted on 28 December in `crates/*/src`, without tests, the command line, `tervin ctl`, the MCP
door, `tervin attach` and the daemon: about **3,000 string literals that are whole sentences**
(2,100 in `tervin-app`, 320 in `agent-runtime`, 260 in `rules-engine`, 350 in the rest), and some
1,400 more that are names, labels and parts of sentences. The count is by shape and not by reading:
a literal of three words or more, whole when it ends with a full stop. A few hundred of them only
ever reach a log.

Proposal, in this order. Each step is useful alone.

1. **The menu bar and the macOS notifications.** About a hundred sentences (125 literals in `macos.rs`, some of them
   notes shown in Settings), and the only English a person sees outside the window. The window hands the host the lines in force when the
   language changes, under the same keys, so there is one Dutch file and not two. That is a new
   command, so a protected surface.
2. **The reasons Tervin Rules gives**, some 260. They are what a person reads before an answer, and
   most of them are fixed. Every one is a safety sentence.
3. **Errors and notices.** A macro beside `format!` that keeps the English text and sends its
   template and values with it. The interface looks the template up and shows the English when it has
   no line. The ledger, the logs and agents keep the English. It can be done file by file.

Do not match English sentences in the window with patterns: a changed word on the Rust side would
silently bring the English back, and a wrong match would say something else than the host did.
