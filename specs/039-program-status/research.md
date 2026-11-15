# Research: the grammar of OSC 7501, read from its sources

Read on **2026-11-15**. Nothing below is reconstructed from memory or from `spec.md`; every
quotation was copied from the page named above it.

## T001: the sources and the grammar

**Kitty's own page.** `https://sw.kovidgoyal.net/kitty/misc-protocol/#program-status` ("Reporting
the status of a program"), fetched 2026-11-15, HTTP 200. Its source, fetched the same day:
`https://raw.githubusercontent.com/kovidgoyal/kitty/master/docs/misc-protocol.rst`. The changelog
at `https://sw.kovidgoyal.net/kitty/changelog/` lists the entry under **0.50.0 [2026-11-03]**:
"Support the Program Status Protocol (OSC 7501) that lets programs report whether they are
working, finished, failed or blocked waiting on the user."

Kitty's page does not state the grammar itself. It says, in full where it matters:

> kitty supports the `Program Status Protocol (OSC 7501)
> <https://www.superlogical.com/rex/docs/build/program-status>`__, revision 0.4,
> which lets a program tell the terminal what it is doing: idle, working,
> finished, blocked waiting on the user or failed, and why. For example::
>
>     printf '\e]7501;state=working:app=rsync:progress=40\e\\'
>
> kitty keeps the records reported by programs per window and applies the
> lifetime rules of the specification:
>
> * `working`, `blocked` and `idle` records are dropped when a
>   new shell prompt starts (needs shell integration) or when a program
>   run with `launch --hold` exits
> * `done` and `error` records are kept until the window is focused
>   or a key is pressed in it
> * a full reset removes every record
>
> The limit on the length of an `id` is 263 bytes rather than the 128 bytes
> in the specification, as 263 bytes is what the limits on the length and number
> of its segments allow.

**The specification kitty implements.** `https://www.superlogical.com/rex/docs/build/program-status`
("Program Status Protocol (OSC 7501)"), fetched 2026-11-15, HTTP 200. Its revision history ends
at `2026-10-10 | 0.4`, which is the revision kitty's page names. This is the document the parser
is built from. Quoted:

Conventions:

> | Name | Bytes |
> | ESC | 0x1B |
> | OSC | ESC ], that is 0x1B 0x5D |
> | ST | ESC \, that is 0x1B 0x5C, or BEL, that is 0x07 |

Syntax:

> ```
> OSC 7501 ; pairs ST        report
> OSC 7501 ; ? ST            feature detection
> pairs    := pair (":" pair)*
> pair     := key "=" value
> key      := [a-z]+
> value    := [A-Za-z0-9_.,+/=-]*
> ```
>
> The body is a list of key=value pairs separated by : and nothing else. The value character set
> excludes : and ;, so nothing needs escaping. Whitespace around keys and values is removed.
>
> A malformed pair (no =, empty key, or a byte outside the value set) is skipped and the rest of
> the report is still processed.
>
> Unknown keys MUST be ignored. This is how the protocol is extended.
>
> If a key repeats, the last value wins.
>
> Free-text values (msg, title) are standard base64 of UTF-8 text. Padding is optional. The
> decoded text MUST NOT contain control characters (U+0000–U+001F, U+007F, U+0080–U+009F),
> including newline or tab. These values are meant to be single line values.
>
> A report is discarded whole if it exceeds one of the limits, if its base64 does not decode, or
> if decoded text contains a control character. Nothing from a discarded report is applied.

Records and ids:

> A terminal holds a set of records, one per id. Each record holds exactly the keys of the last
> report that used that id.
>
> ```
> id      := segment ("/" segment)*
> segment := [A-Za-z0-9_.+-]{1,32}
> ```
>
> A report with no id addresses the root record. A program that only reports its own state uses
> the root record and can skip the rest of this section.
>
> Each report replaces its record completely. [...]
>
> A report whose id does not match this grammar is ignored. Falling back to the root record would
> let a malformed id overwrite it.
>
> Records belong to the terminal, not to a screen. Switching between the primary and alternate
> screen has no effect on them. A full reset (RIS) removes every record. A soft reset (DECSTR)
> does not.

States:

> The state key is required. A report with no state, or one the terminal does not recognize, is
> ignored.
>
> | state | Meaning | Lifetime |
> | idle | At rest, waiting for the user's next instruction. | Until replaced or cleared. |
> | working | Running. May carry progress. | Until replaced, cleared, process exit, or next shell prompt. |
> | done | Finished a piece of work. The result is ready to look at and the user has not seen it yet. | Until replaced or cleared. Survives process exit and shell prompt. |
> | blocked | Cannot continue until the user does something. kind says what, msg says why. May carry progress. | Same as working. |
> | error | Failed and stopped. | Same as done. |
> | clear | Not a state. Removes the addressed record and every record beneath it. With no id, removes every record on the terminal. |
>
> Lifetime. Records are tied to events the terminal already sees. There is no heartbeat, and
> terminals MUST NOT require re-sending to keep a record alive. When the process attached to the
> terminal exits, or a new shell prompt begins (OSC 133 A), the terminal MUST drop working and
> blocked records and MAY drop idle ones. done and error survive both events. The terminal
> decides when to stop showing them, for example when the user returns to the terminal and
> presses a key.

Keys:

> | state | idle \| working \| done \| blocked \| error \| clear | Required. An unrecognized value causes the whole report to be ignored, so a state added later never turns into idle on an older terminal. |
> | id | path, see Records and ids | Absent means the root record. |
> | kind | permission \| question \| auth | With blocked only, ignored otherwise. [...] Unrecognized values are treated as absent. |
> | progress | integer 0 to 100 | With working or blocked, ignored otherwise. Absent means indeterminate [...]. Anything else is treated as absent. |
> | app | [A-Za-z0-9_.+-]{1,32} | Stable identifier for the program [...]. A value outside the character set is treated as absent. |
> | title | base64 UTF-8 | Short human-readable label for the record. |
> | msg | base64 UTF-8 | One human-readable line [...]. Terminals MAY shorten it and MUST NOT read meaning into it. |

Feature detection:

> ```
> program  → OSC 7501 ; ? ST
> terminal → OSC 7501 ; ? : states=idle,working,done,blocked,error : kinds=permission,question,auth ST
> ```
>
> Detection is optional. Terminals MUST ignore unknown OSCs, so a program MAY send reports
> without querying first, for example when it cannot read replies.
>
> A supporting terminal MUST reply with ?. [...]
>
> A program that gets no reply within a time of its choosing treats the protocol as unsupported.

Limits:

> A report that breaks a limit is discarded whole. Check every pair before touching any stored
> record.
>
> | Whole sequence, OSC through ST | 4096 bytes. The largest legal report is under 3300. |
> | Key length | 16 bytes |
> | msg | 2732 bytes encoded, 2048 decoded. Check the encoded size before decoding. |
> | title | 256 bytes encoded, 192 decoded |
> | app | 32 bytes |
> | id | 128 bytes total, 32 per segment, 8 levels deep |
> | Records per terminal | 256. Terminals MUST support at least 64. [...] |
>
> Terminals MAY choose lower limits.

Security:

> The only bytes a terminal writes back are the feature detection reply, which contains nothing
> from any report. Ids, titles, and messages are never sent back, and there is no way to read
> records.

## T002: the second source

Ghostty's parser, `https://raw.githubusercontent.com/ghostty-org/ghostty/main/src/terminal/osc/parsers/program_status.zig`,
fetched 2026-11-15 from `main` (the release it shipped in was not checked; "libghostty 1.4.0" is
the survey's claim). It cites the same specification URL. It agrees with the document on every
point this build reads. Three places where it settles something the document leaves loose, and
what this build does:

| Point | The document | Ghostty | This build |
|---|---|---|---|
| The 4096-byte limit when the terminator is BEL | "Whole sequence, OSC through ST" | caps the body at `4096 - len("ESC]7501;") - len("ESC\\")`, one byte stricter for BEL | the same cap, 4087 bytes of body; "Terminals MAY choose lower limits" |
| A value over its limit that a later pair replaces | "A report that breaks a limit is discarded whole. Check every pair" | discards | discards |
| An `id` pair with a byte outside the value set | the general rule skips a malformed pair; the id rule ignores the report | ignores the report | ignores the report (it holds no child records at all, below) |

Kitty differs from the document on one limit (an `id` may be 263 bytes). It does not reach this
build, which reads no `id`.

No disagreement was found between the two on the state spellings, the separators or the
terminators.

## T003: the state table the parser is built from

Five states, and they are the five the spec guessed in meaning, though two are spelled
differently on the wire: the spec's "finished" is `done` and its "failed" is `error`.

| Wire spelling | Rust variant | Field carried by this build | Meaning |
|---|---|---|---|
| `idle` | `ProgramStatus::Idle` | none | at rest, waiting for the next instruction |
| `working` | `ProgramStatus::Working` | none | running |
| `done` | `ProgramStatus::Done` | none | finished a piece of work |
| `blocked` | `ProgramStatus::Blocked` | none | **blocked on input**: "Cannot continue until the user does something" |
| `error` | `ProgramStatus::Error` | none | failed and stopped |

Five rows; SC-001 holds the variant count to five. `clear` is "Not a state" in the document's own
words and is not a variant: it is the withdrawal, `status: None` on the signal.

**What this build reads and what it does not.** Decided here, because the document is larger than
the spec assumed:

- **The root record only.** A report carrying an `id` addresses a child record. This build holds
  one status per pane, so a report with any `id` pair, well formed or not, yields no signal. That
  is exact for the root record: a child report never touches it, and a `clear` with no `id`
  removes every record, which for a terminal holding only the root is the root. What is lost: a
  program that reports only through child records (the document's multi-region deploy example,
  where `eu-west` is blocked while the root says working) shows the root's state and does not
  ring. Written as not built in `docs/superpowers/TODO.md`.
- **`kind`, `progress` and `app` are not carried.** Each is optional and "treated as absent" when
  wrong, so dropping them guesses nothing. `app` is still held to its 32-byte limit, because a
  report that breaks a limit is discarded whole. An out-of-range `progress` does not refuse the
  report: the document says it is treated as absent. So T016's
  `an_out_of_range_value_is_refused_whole_and_never_clamped` is dropped; there is no number here
  to clamp.

## T004: the query

The protocol defines one: `OSC 7501 ; ? ST`, and "A supporting terminal MUST reply with ?". The
reply discloses that the terminal reads the protocol and, optionally, which states and kinds; it
carries nothing from any report. **Tervin answers none**, as plan.md Q5 decided. An unanswered
query is not a fault that breaks a conforming program: "Detection is optional", "a program MAY
send reports without querying first", and "A program that gets no reply within a time of its
choosing treats the protocol as unsupported". So no brief and no review is triggered.

The cost is real and is written down: a program that queries first and sends nothing without a
reply will send Tervin no reports. Answering is a `TerminalQuery` written back to a program,
possibly on a remote host, and is a separate change with its own adversarial review.

The query yields no signal: `?` is not a pair, and a reply echoed back into a pane
(`?:states=…`) carries no `state` key.

## T005: text

A report may carry text: `msg` and `title`, base64 of UTF-8. **Not drawn.** The pane's label is
the state word and the provenance words only. Reason: a line of the program's own text beside
Tervin's chrome is the place where a program's claim is easiest to mistake for Tervin's, and the
spec's stories need none of it. T022 and T034 are dropped.

The text is still **validated**, because the document discards the whole report when it is bad:
an encoded `msg` over 2732 bytes or `title` over 256, a decoded `msg` over 2048 or `title` over
192, base64 that does not decode, bytes that are not UTF-8, or a control character
(U+0000–U+001F, U+007F, U+0080–U+009F). Drawing a state from a report the document says to
discard would be a state the program did not validly report (SC-002).

## T006: the two shape questions, and withdrawal

- **One report is one sequence.** Nothing in the document splits a report across sequences, and
  the whole sequence is capped at 4096 bytes. **No accumulator** (T020 is closed with no code).
- **A report is a standing state**, replaced by the next: "Each report replaces its record
  completely." US2 and FR-006 stand as written.
- **Withdrawal** is `state=clear`. With no `id` it "removes every record on the terminal".
- **Lifetime, which the spec did not know about.** The process in a Tervin pane is the shell, so
  "the status goes when the process ends" does not cover a program that is killed while its
  report stands. The document does: "a new shell prompt begins (OSC 133 A), the terminal MUST
  drop working and blocked records and MAY drop idle ones. done and error survive." This build
  follows kitty: `working`, `blocked` and `idle` go at the next shell prompt; `done` and `error`
  stay until replaced, withdrawn, or the pane's process ends. Kitty also drops `done` and
  `error` on focus or a key press; this build does not, which is the terminal's own call under
  "The terminal decides when to stop showing them". Without shell integration no prompt is seen
  and a killed program's `blocked` stands until the pane's process ends.
- **Only the last report in a chunk travels**, which is right for one record because each report
  replaces it. A prompt that starts after that report travels too, in order.
