# Performance

Measured numbers, the budgets they are measured against, and the limits that are still
real. Almost everything here comes from `cargo bench` on an Apple M-series laptop;
reproduce with:

```sh
cargo bench -p terminal-core --bench osc_scan
cargo bench -p terminal-core --bench pty_throughput
cargo bench -p block-engine  --bench trigger_scan
cargo bench -p file-index    --bench fuzzy_match
cargo bench -p rules-engine  --bench classify
```

[Universal search](#universal-search) is the exception and says so on its own section: a
query that reaches SQLite, a fuzzy matcher and a `git` subprocess in one pass has no
bench harness that can see all three, so it is measured by a test that prints, run under
`--release` so its numbers can be read beside these.

Numbers from a different machine will differ. The *ratios* and the limits are the
durable part — and the universal-search figures were taken on a slower machine than the
rest of this document, which is stated where they are, with the same benchmark re-run
there so the two can be compared.

> **In development.** Tervin has not been released and its local data formats are not
> stable. This document describes the code as it stands, including the parts that are
> deliberately incomplete. See the [status notice](../README.md#status) in the README.

## The four paths that matter

Only four places in Tervin are in a loop tight enough for a constant factor to be
felt. Everything else is dominated by a subprocess, a disk, or a network.

| Path | Runs on | Budget | Why that budget |
| --- | --- | --- | --- |
| OSC scanning | every byte of terminal output | faster than output arrives | Fall behind and the terminal lags in a way no profile localises. |
| Trigger matching | every byte of terminal output that is not a full-screen repaint, whether or not a trigger exists | the pump's per-chunk work, on the thread that drains the PTY | It is not in front of the frame — the chunk reaches the renderer first — so what it can cost is the reader falling behind the process it is reading. |
| Fuzzy matching | every keystroke in the picker that you pause after — 60 ms of debounce, so a burst of typing is one query | one frame (~16 ms) | Slower and the list visibly trails your typing. It is over budget at the index's cap; see [The limit that is still real](#the-limit-that-is-still-real). |
| Risk classification | every gated agent action | imperceptible | Under ACP the agent is *blocked* waiting for the answer. |

## OSC scanning

| Output shape | Throughput |
| --- | --- |
| Plain build output | **1.24 GiB/s** |
| Colour-heavy (`cargo`, `jest`, `pytest`) | **1.00 GiB/s** |
| Dense with prompt marks and cwd reports | **434 MiB/s** |

A PTY on this hardware delivers output at a small fraction of that, so the scanner is
not the constraint on how fast a terminal can draw.

**Chunk size barely matters**, which is the more interesting result:

| Read size | Throughput |
| --- | --- |
| 512 B | 998 MiB/s |
| 4 KiB | 1.02 GiB/s |
| 64 KiB | 1.01 GiB/s |

Only ~1% is lost going from 64 KiB reads to 512 B ones. That is worth knowing because
a PTY hands over small, irregular reads, and the state carried between them is exactly
where the marker-splitting bug lived. The carry-over is cheap as well as correct.

Marker-dense output is ~3× slower per byte than plain text because each sequence is
parsed rather than skipped. It is also the rarest shape: a few hundred bytes per
prompt.

## The daemon socket

**In use when you have started one.** A window that finds a daemon listening opens every
pane through it; a window that finds none opens them itself, and Tervin never starts a
daemon on your behalf — so which of these two rows you are paying for is a decision you
made at a prompt. The measurement was taken *before* the switch, because spec 09.2 asks
for it before, so the design was judged on a number rather than defended after the fact.

| Where the PTY lives | Throughput |
| --- | --- |
| In this process, sink on its pump | **145 MiB/s** |
| In the supervisor, every byte across a Unix socket | **126 MiB/s** |

**The daemon path runs at 0.85 of the in-process path — about 15% slower — and that
ratio stayed between 0.82 and 0.97 across eleven runs of the benchmark.** It is not the
two figures above divided: the ratio is taken inside each round, where both paths ran
back to back, and the median of those is reported. The absolute figures were taken on
an Apple M1 Max laptop that was *not* idle — load average around 8, from other work on
the same machine — so they are a floor rather than a best case. The ratio is the
durable half, as everywhere else in this document.

It is `cargo bench`, but it is not criterion, and `benches/pty_throughput.rs` says why:
criterion times a closure it can run thousands of times, and what is timed here is one
real `cat` draining one real pty, where forking the process costs a large fraction of
the transfer and cannot be lifted out of the closure. 32 MiB of plain build output,
nine rounds, each running both paths back to back so a machine that stalls for a second
stalls both of them, and timed from the first byte reaching the sink to the last so the
fork is not counted as transfer.

Two things it pins down past the headline. **The chunk count is identical on both
paths** — a median of 1025 flushes for the whole payload — so the socket is not
re-splitting what the pump coalesced: the 6 ms/32 KiB batching happens once, in the
daemon, and one flush becomes one frame. And **the payload arrives whole**, which one
round of each path is spent checking byte for byte rather than timing, because a client
that falls further behind than the supervisor's 8 MiB backlog cap is disconnected on
purpose and a throughput taken over a truncated stream would be a fiction.

That check is made on the content and not on the byte count, for a reason worth
recording. The line discipline inserts a number of carriage returns that varies run to
run — around 560 beyond the one per newline `ONLCR` accounts for, moving by a dozen or
two between otherwise identical runs, on both paths alike. The payload's own bytes
never vary: take the carriage returns back out and the file is there exactly, every
time. An equality check on the total would therefore be asserting something about macOS
rather than about Tervin, and it would almost never pass. Across sixteen transfers in a
single instrumented run the total took nine different values spanning 17 bytes, while
the newline count was 480,937 on every one of them, and so was the count of the letter
that starts every line. The first version of this benchmark did compare totals, and it
stopped on its first round.

**What a daemon holds is bounded rather than measured**, and the difference is worth
stating: these are caps read out of `daemon/server.rs`, not a footprint anybody has put a
number on. Each live pane keeps its most recent 256 KiB of output as whole chunks, which
is what a window reattaching is shown; each connected client has 8 MiB of queue before it
is disconnected with the loss named; and 256 pane exits are remembered so a later attach
is told the pane finished, which is the one structure that would otherwise grow with
uptime. A daemon holding eight panes for a week is therefore a few megabytes of buffer
plus whatever the shells themselves cost, and nothing in that grows with how long it has
been running. Nobody has measured the resident size of a long-lived daemon.

Finally, read this against [OSC scanning](#osc-scanning) above. 145 MiB/s is what a pty
on this machine actually delivers, against a scanner that walks plain output at
1.24 GiB/s. That is the measurement behind the claim in that section that the scanner
is not the constraint: the line discipline is, by roughly a factor of nine, and the
socket does not change which of the two is the bottleneck.

## Trigger matching

A trigger is a regular expression the user wrote, evaluated per line of output. It
runs on the same bytes the OSC scanner just walked, so it is the second thing on the
hottest path in the product and the only thing on that path whose cost a user
controls. `block_engine::trigger` is the engine; `benches/trigger_scan.rs` measures it
over the same three output shapes `osc_scan` uses.

**Where it sits decides what a slow trigger set can actually cost**, and it is worth
being exact because the obvious answer — "it delays the frame" — is not the right one.
Both the OSC scan and the trigger scan happen on one thread per pane, the pump thread
that coalesces reads on a 6 ms interval or 32 KiB. In `pty_spawn`'s sink the chunk is
handed to the renderer *first* — "nothing else may delay drawing" is the line above it —
and only then to `BlockBuilder::consume`, which is where the scanner is fed. So no chunk
is held back by its own matching.

What matching holds back is the *next* one. Behind the pump is a reader thread doing
blocking reads into an unbounded channel, and it never waits for anything downstream, so
a pump that falls behind does not slow the process producing the output: it accumulates
a queue in memory, and drawing, Blocks and matches all arrive as late as the pump is
behind. That is the budget the table above states — the pump's whole per-chunk work,
scanner and triggers together — and it is why the numbers below are read against
`osc_scan`'s rather than added to a frame time.

**These were measured on a different machine from the OSC figures above.** So that the
comparison means something, `osc_scan` was re-run in the same session on the same
hardware: **982 MiB/s** plain, **643 MiB/s** colour-heavy, **325 MiB/s** marker-dense,
stable to within ±2.5% run to run. Nothing in this work touched `terminal-core` —
`block-engine` depends on it and not the other way round — so those are the numbers to
read the ones below against, not the ones in the section above.

| Output shape | Lines that match | 0 triggers | 10 triggers | 50 triggers |
| --- | --- | --- | --- | --- |
| Plain build output (2,000 lines) | none | 655 MiB/s | **234 MiB/s** | **218 MiB/s** |
| Colour-heavy diagnostics (800 lines) | every one | 590 MiB/s | **151 MiB/s** | **140 MiB/s** |
| Prompt marks and cwd reports (1,000 lines) | none | 660 MiB/s | 370 MiB/s | 314 MiB/s |

Each corpus deliberately means one thing. Plain and marker-dense are ordinary progress
output that matches nothing, which is the common case: what triggers cost when none of
them fire. Colour-heavy output is nothing but diagnostics and matches on every single
line, which is the worst case: every line pays the second pass that finds the span and
allocates the reported hit. It is shorter than `osc_scan`'s copy of the same shape so
that its 800 matches stay inside the 1,000-per-second reporting cap — otherwise the
figure would be half the cost of a reported hit and half the cost of a rate check, and
would describe neither.

**Going from ten triggers to fifty costs 7%** on plain and colour-heavy output, and 15%
on marker-dense. That is the result the design was for: `RegexSet` answers "which of the
fifty matched" in one pass over the line, and only the patterns it names are run
individually. Forty more triggers add forty more branches to one automaton rather than
forty more passes over every line.

**Chunk size barely matters**, as with the OSC scanner — colour-heavy output, ten
triggers:

| Read size | Throughput |
| --- | --- |
| 512 B | 143 MiB/s |
| 4 KiB | 151 MiB/s |
| 64 KiB | 150 MiB/s |

### What the benchmark found

The first measurement showed the *assembler* — stripping escape sequences and cutting
the stream into lines — costing more than it should have for what it does. At zero
triggers, plain output ran at 395 MiB/s, two fifths of what the OSC scanner manages
over the same bytes while parsing sequences rather than only skipping them.

The cause was two copies of every displayed byte: once out of the stripper into a
scratch buffer, and once byte-at-a-time into the line buffer. The second one is
unnecessary for any line that arrives whole, which is nearly all of them — a read
usually contains many complete lines, already contiguous in the scratch buffer, and
they can be matched where they lie. Only a line that began in an earlier read, or one
long enough to be cut, needs a buffer at all. Finding the newline went to `memchr` at
the same time.

| Shape / triggers | Byte-at-a-time | Matched in place | |
| --- | --- | --- | --- |
| plain, 0 | 395 MiB/s | 655 MiB/s | **+65%** |
| plain, 10 | 187 MiB/s | 234 MiB/s | +26% |
| plain, 50 | 178 MiB/s | 218 MiB/s | +23% |
| coloured, 0 | 455 MiB/s | 590 MiB/s | +30% |
| coloured, 10 | 141 MiB/s | 151 MiB/s | +7% |
| coloured, 50 | 132 MiB/s | 140 MiB/s | +6% |
| marker-dense, 0 | 571 MiB/s | 660 MiB/s | +15% |
| marker-dense, 10 | 334 MiB/s | 370 MiB/s | +11% |
| marker-dense, 50 | 274 MiB/s | 314 MiB/s | +15% |

The gain is largest exactly where the matching is cheapest, which is the right shape:
the copy was a fixed cost per byte and the matching is not.

### The caps, and why they are those numbers

Spec 07 says a trigger set that measurably slows the scanner is capped or refused and
the cap is stated. These are the caps. Each one is in `block_engine::trigger` with the
same reasoning next to it.

| Cap | Value | Why that value |
| --- | --- | --- |
| `MAX_TRIGGERS` | 50 | Fifty is what the benchmark above measures. A cap that is not the benchmarked number turns a measured claim into an extrapolated one, so raising it means re-running the bench and rewriting this table. |
| `MAX_PATTERN_BYTES` | 512 | A pattern someone types is tens of characters. 512 leaves room for an alternation over a dozen error formats and refuses a pasted-in pattern that is really a program. |
| Compiled program, per pattern | 128 KiB | `regex` defaults to 10 MiB, which is right for a pattern in a crate's own source and far too generous for one typed at runtime: fifty of those is half a gigabyte reachable from a text field. 128 KiB accepts `a{200}` and refuses `a{1000000}`. |
| Lazy DFA cache, per pattern | 256 KiB | The bound on what a hostile *line of output* costs, as opposed to a hostile pattern. With the program limit this puts the engine's worst case at 50 × 384 KiB ≈ 19 MiB, and only if every trigger is maximal and every one is exercised. |
| `MAX_LINE_BYTES` | 8 KiB | Output is not obliged to contain newlines — a minified bundle or single-line JSON is one line of any length. 8 KiB is around forty times a wide terminal, so no line anyone reads is affected. Past it the head is scanned once, the hit says `truncated`, and the tail is discarded rather than re-scanned. |
| Matches reported per pane | 1,000/s | A trigger on a word every line contains, against a long build, would otherwise allocate a hit per line and hand the interface a list nobody can read. Well above what a build produces in bursts; far below the rate at which the list stops being information. |

An invalid pattern matches nothing rather than everything, and is reported by name —
the same rule `rules_engine::policy::Pattern::Regex` follows, for the same reason. A
trigger refused by any cap above is reported by name too. Every trigger a user writes
either runs or is named; none is quietly ignored.

### The limits that are still real

**A trigger set does slow this path, by design and measurably.** Ten triggers over
plain build output take the same bytes from 655 MiB/s to 234 MiB/s, and fifty take
them to 218 — about a third of what a user with no triggers pays. Whether that is
still comfortably ahead of arriving output is the same question the OSC section
answers by assertion: how fast a PTY actually delivers on this hardware has not been
measured, here or there. What *is* measured is the ratio between the two stages — with
ten triggers the engine costs about four times per byte what the OSC scanner costs on
plain and colour-heavy output, and slightly *less* than it on marker-dense, where the
scanner is the one doing the parsing.

**A pane with no triggers still pays the assembler**, ~655 MiB/s, because the scanner
keeps counting lines whether or not anything is watching. The alternative is line
numbers that skip whatever arrived while the set was empty, which would point a hit at
the wrong row of the Block. `CompiledTriggers::is_empty` is public so a caller that
would rather pay nothing can skip the feed entirely, knowing the numbering restarts.

**The pane path does not skip it.** `BlockBuilder::append_output` feeds the scanner on
every chunk of every pane, so this is paid by a user who has never written a trigger.
That is the cost of a line number that still means something when a trigger is switched
on part-way through a build. The one place it is not paid is the alternate screen: a
full-screen program's repaints are not matched, for the same reason they are not
captured.

**Panes are independent up to one lock, and that lock is not measured here.** Each pane
has its own pump thread and its own scanner, so two builds match in parallel — but the
sink takes `AppState::panes.write()` to reach the builder, and that is one `RwLock` over
the whole map, held for the length of `consume`. So the matching for every pane
serialises on it. Nothing here measures the contention, and it is written down rather
than left to be found: the shape to expect is that a fifty-trigger set against one noisy
pane shows up as latency on *other* panes' Blocks, which is not where anyone would look
for it. What bounds it is the per-chunk cost above — hundreds of MiB/s, against chunks of
at most 32 KiB.

**What the reported-hit cost is above 1,000 matches per second was not measured.** The
colour-heavy figure is for a burst that stays inside the fire cap. A build producing
matches steadily for a minute reports far more of them in total, each fully
constructed, and nothing here measures that rate.

**A capture writes to SQLite, and that cost is bounded rather than measured.** A trigger
naming `capture` leaves each match on the Block as an annotation — one row in
`block_annotations` and one indexed row in `annotations_fts`, in a transaction each —
written on the thread that has just persisted the Block, after the command ended and
before `block://finished` is emitted. Nothing here benchmarks that write, so the answer
is a cap rather than a number: `trigger_capture::MAX_CAPTURES_PER_BLOCK` is 100, and
matches past it are counted and reported in one further annotation instead of written.
Without it, `^warning` against a 200,000-line build log would be 200,000 transactions
and 200,000 indexed rows for one command. Matching is not where a capture costs
anything; finishing the Block is.

**A `notify` action costs two store writes a second per matching trigger, and a trigger
that did not ask for one costs a boolean.** The rail is React, and a match arrives at the
rate a pane produces output — so a sentence per match is a store write, a linear scan of
a list that only grows, and a DOM row, all on the thread that draws the terminal. That is
what it used to be, for *every* match whether the trigger named `notify` or not: `cc
-Wall` over three thousand warnings left a thousand rows (the reporting cap) that could
only be dismissed one at a time, and about half a million string comparisons inside a
second. `reportTriggerMatch` in `ui/src/lib/triggers.ts` keeps the tally in module state
and rewrites one row per trigger at most once per `TRIGGER_NOTICE_WINDOW_MS` — 500 ms —
with the first match of a burst said immediately. The cost of a matching build on the
renderer is therefore fixed rather than proportional to how much matched.

**A `run` action costs one IPC round trip per fire, and the bound on how often it fires
is a cooldown rather than a benchmark.** The commands a trigger asks to run are read out
of the compiled set as the match is reported — a linear scan of at most 50 entries, paid
only by a match — and travel on `trigger://fired`. Everything after that is in the
renderer: `ui/src/lib/triggers.ts` waits for the Block the match happened in to close —
a match lands in the middle of a command by construction, so until then the pane belongs
to that command and not to a prompt — then puts each command to `rules_evaluate` and, if
it is allowed, submits it as a one-step run. A trigger that names no `run` action costs a
length check there and nothing else, which is what the overwhelming majority of matches
are. What stops a matching trigger turning into a round trip per line is not a rate
limit but the two guards in that file: a trigger already running something, or waiting
for a prompt to run it at, does not start it again, and `TRIGGER_RUN_COOLDOWN_MS` — 5 s —
covers the output that lands after its Block closes. Those exist to stop a trigger firing
on the output of its own command; bounding the cost is a consequence of them rather than
their purpose.

The wait costs nothing per match. There is one `block://finished` subscription for the
session, made at startup, and a wait is an entry in a map keyed by Block id — which is
also what makes it correct: `api.on` is an `invoke`, so a subscription asked for while an
event is being handled is not live until a round trip later, and a command whose last
line is the one that matched closes its Block a thread spawn and one SQLite write after
`trigger://fired` is emitted.

**A `start_thread` action costs one subscription per waiting trigger and one full read
of a Block's output, and neither is measured here.** The prompt and its `attach_output`
opt-in are read out of the compiled set with the same linear scan `run` uses, and the
work stops there until the Block the match happened in closes: it waits on the same
session-long `block://finished` subscription the `run` action does, as one entry in a map
keyed by Block id. A trigger without the opt-in costs a length check and a filter and
never reaches any of this.

The read is the part worth knowing about: `block_output` returns everything the command
printed, spill file included, so a trigger on a 200 MB build log reads 200 MB off disk
once, on the blocking pool, after the command has ended. What is *attached* is capped at
`MAX_ATTACHED_OUTPUT_CHARS` — 64 Ki characters, roughly sixteen thousand tokens — and the
cut is stated in the prompt rather than trimmed silently. The cap is a bound on what
leaves the machine and on what an endpoint is asked to take in one request; it is not a
bound on the read, which is the whole output either way.

Two bounds stop this becoming a hundred agent processes. A trigger already waiting on a
Block does not start a second wait *for that Block*, so every line of one failing command
is one Thread; and `TRIGGER_THREAD_COOLDOWN_MS` — 60 s, longer than the `run` action's
because the cost being bounded is an agent rather than a command — is what a loop of
failing commands runs into, since the per-command guard does not see those as related.
`TRIGGER_BLOCK_WAIT_MS` — 10 minutes — stops a Block that never closes holding a wait for
the rest of the session. All three are said in the notice rail when they hold, once per
reason: a bound nobody is told about is indistinguishable from the feature not working.

**A trigger out of `.tervin/triggers.toml` costs one walk of that directory per second
while it is firing, and nothing at all otherwise.** A project trigger's `run` and
`start_thread` actions wait on the answer recorded for the project's `.tervin/`, and that
answer is a comparison against a fingerprint of every file in the directory — so a fresh
one costs a `discover` walk. It is read when a match is *handled* rather than when the
file was loaded, which is what turns a committed command off within the second of a
`git pull` rather than at the next launch.

Two things bound it. The question is asked only for a trigger marked as coming from the
project, so a user with no `.tervin/triggers.toml`, or one whose triggers all come from
Settings, never pays a walk; and `state::PROJECT_CONSENT_TTL` — 1 s — is how long an
answer is reused, so a committed trigger matching every line of a build costs one walk
between bursts rather than one per line. Matching itself is unchanged: both sets compile
into the same `RegexSet` and are one pass per line, with the user's own compiled first so
a fifty-trigger `.tervin/` cannot push them past `MAX_TRIGGERS`.

What the one-second window can cost is worth stating rather than leaving to be worked
out: inside it, a trigger that was already compiled and already consented to can still
dispatch the command it was consented to. It cannot dispatch a *new* one — a rewritten
file's triggers are not in force until the set is reloaded, which happens when the
project changes or its directory is answered about, and by then the answer is stale.

## Fuzzy matching

Ranking a whole corpus, worst case, with no result cap:

| Query | 2,000 files | 20,000 files |
| --- | --- | --- |
| `s` (1 char) | 277 µs | **2.87 ms** |
| `sm` | 247 µs | 2.52 ms |
| `uicomp` | 155 µs | 1.58 ms |
| `acpnorm` | 64 µs | **0.65 ms** |

### The prefilter, and what the benchmark found

The first measurement showed `acpnorm` at **11.4 ms** for 20,000 files: inside a frame,
but `FileIndex::MAX_ENTRIES` is 200,000, which extrapolates to ~114 ms and a visibly
laggy picker.

The cause was that every candidate paid the full O(query × candidate) dynamic program
plus five allocations, even when it could not possibly match. A greedy forward
subsequence scan now rejects those first, allocating nothing.

It is safe rather than merely fast: an alignment exists only if the query is a
subsequence, and a leftmost-first scan finds one whenever one exists. So the prefilter
can never reject a candidate the DP would have matched. Case comparison also stopped
allocating: `char::to_lowercase` returns an iterator because one character can
lowercase to several, and paying for that per DP cell dominated the inner loop while
nearly every path in a repository is ASCII.

The longer and more specific the query, the more it helps, which is the right shape,
because a longer query is what a user types when the list is not yet what they want.

### Reusing the scratch space

The prefilter left a second cost visible, **six allocations per candidate**: the
character vectors, the positional bonuses, and the three DP tables. For a short query
that fixed cost dominated the dynamic program it existed to serve, which is why a
one-character query barely improved.

`Matcher` now owns those buffers and `rank` keeps one for the whole pass, turning six
allocations per candidate into six for the entire ranking. `clear` then `resize` rather
than `resize` alone, so a shorter candidate cannot read stale cells left by a longer one.

Both changes together, at 20,000 files:

| Query | Original | Prefilter | Reused buffers | Total |
| --- | --- | --- | --- | --- |
| `acpnorm` | 11.4 ms | 0.66 ms | 0.65 ms | **17.5× faster** |
| `uicomp` | 10.6 ms | 2.05 ms | 1.58 ms | **6.7× faster** |
| `sm` | 6.39 ms | 4.06 ms | 2.52 ms | **2.5× faster** |
| `s` | 5.43 ms | 5.29 ms | 2.87 ms | **1.9× faster** |

The prefilter carried the specific queries; the buffers carried the short ones. Each
was invisible to the other, and neither would have been found without measuring.

### The limit that is still real

**A single-character query remains the slowest case**, at 2.87 ms per 20,000 files. The
prefilter cannot help it, one character matches nearly everything, so the DP runs for
almost every candidate, and the allocations are already gone.

**The ~29 ms this section extrapolated to the 200,000-entry cap was too small**, and the
measurement that replaced it is in [Universal search](#universal-search). The
extrapolation scaled the loop this benchmark times, and the picker does not stop where
the benchmark does: `file_index::rank` collects every candidate it scored and sorts all
of them before taking the top few, and the caller walks the index once more to answer
`is_dir`. Measured through the search's own file arm — `rank` plus that lookup, which is
the same two pieces of work `FileIndex::complete` does for the palette — a
one-character query over a 200,000-entry index is **69.64 ms**. That figure comes from a
machine roughly 1.5× slower than the one this table was measured on — `fuzzy_match`,
re-run there in the same sitting, gives **4.37 ms** for `s` at 20,000 files where this
table says 2.87, and **427 µs** at 2,000 where it says 277 — so the honest correction is
a *ratio* rather than a number: the real path is about 1.6× a linear extrapolation of
the loop, and what the loop is missing is the sort.

The shape of the sentence survives and the number does not. It is still not a hang, it
still affects only the least selective query possible, and it still resolves as soon as
a second character is typed. But a perceptible hitch at 29 ms and a perceptible hitch at
70 ms are two different sentences, and a repository at the cap gets the second one.

Stated here rather than left to be discovered. Going further in the *matcher* would mean
not scoring the whole corpus, capping candidates, or indexing by first character, which
trades exact ranking for speed. That is a real trade and is not being made silently.

What is **not** a trade, and is the first thing to do here: select the top `limit`
instead of sorting everything scored. `rank` is handed the limit it is being asked for
and then sorts all 200,000 candidates to return twenty of them; a bounded selection
returns the same rows in the same order. Between that sort and the second walk for
`is_dir` lies the whole gap between 43.7 ms of scoring and 69.64 ms of answering. It is
not done here — this was measured rather than optimised — and it is written down so the
next person does not have to find it again.

## Universal search

⇧⌘F asks four stores in one pass and ⌘K asks one of them, so the number a person waits
for is not any single figure in the sections above. `cargo bench -p file-index` cannot
produce it — that bench measures the fuzzy matcher and cannot see FTS5, a `git log`
subprocess, or a walk of a pane's scrollback. So it is measured where the four stores
meet, in `crates/tervin-app/tests/universal_search.rs`, which prints rather than
asserts:

```sh
cargo test -p tervin-app --release --test universal_search -- --nocapture reports_what_it_cost
```

`--release` is part of the command rather than an optimisation of it. Everything else in
this document comes from `cargo bench`, and a debug-profile number printed beside those
would be compared with them; the test names the profile it ran under for that reason.

**Measured 2026-08-15**, release profile, median of nine passes after a discarded
warm-up, query `s`, on an Apple M-series laptop with Apple Git 2.50.1. The corpus is a
season of one person's history in a large monorepo: 3,000 Blocks with real build and
test output, 600 agent events, a 20,000-entry project index, a 500-commit repository
with 30 branches. The database is on disk, not in memory, because an in-memory one
answers out of pages that were never written.

| Source | What it does | Time |
| --- | --- | --- |
| Blocks | FTS5 prefix `"s"*` over two indexes, 3,000 rows | 9.92 ms |
| Prompts | FTS5 prefix over 600 events | 0.86 ms |
| Files | fuzzy rank over 20,000 paths | 5.54 ms |
| Commits | `git rev-parse` then `git log -500` | **37.34 ms** |
| **All four in one pass** | | **55.83 ms** |
| Files alone | the same, at the 200,000-entry index cap | **69.64 ms** |

**Read the last decimal place as noise.** That table is one run rather than a best of
several. Across nine release runs taken while this was written, Blocks ranged 9.56–10.55,
Prompts 0.85–0.92, Files 5.52–5.69, Commits 37.34–41.12, the total 55.60–64.94, and the
200,000-entry row 69.00–71.60. The one outlier — Files at 8.16 ms — was measured while a
compile was finishing, which is the honest warning about all of it: a subprocess start is
at the mercy of everything else the machine is doing. The shape is what to trust, and the
shape is that one source is an order of magnitude above the others.

**This is not per keystroke, and saying so is not a defence.** Both surfaces debounce —
60 ms in the palette, 140 ms in universal search — so a burst of typing produces one
query when you pause rather than one per character, and `search_all` runs on the
blocking pool, so what these numbers buy is latency to the first result and not a frozen
window. What they cost is that the list trails the pause by its own width.

### Where the time actually goes, which decides what would fix it

Two thirds of it is the commit source, and almost none of *that* is history:

| | Time |
| --- | --- |
| `/usr/bin/true` — a process at all, on this machine | 1.59 ms |
| `git --version` — git started, no repository opened | 16.56 ms |
| `git rev-parse --show-toplevel` | 16.26 ms |
| `git log`, 1 commit | 17.77 ms |
| The commit source: `rev-parse` **and** `git log -500` | 37.34 ms |

Reading five hundred commits instead of one costs about **3 ms**. Starting `git` costs
sixteen, against 1.59 ms for a trivial binary on the same machine — so it is git's own
startup and not the operating system's, and lowering `COMMIT_SCAN` would buy almost
nothing. The commit arm runs **two** `git` processes per query: `repo_root` answers
"is there a repository here" before the query is looked at, and then the log. About 32
of its 37 ms is those two process starts.

So the three things that would actually move the number, and what each one costs:

- **Ask whether this is a repository once instead of once per query.** `repo_root` is a
  fact about the open directory, not about what was typed, and it is over two fifths of
  the commit source's cost. Nothing is traded except a cache that has to be dropped when
  the project changes.
- **Read the log when the surface opens rather than on every query**, which is exactly
  what the palette already does for its own commit rows and what universal search does
  not. The trade is real and was made deliberately the other way in the fan-out: a
  commit made a minute ago that the search cannot find is worse than the subprocess it
  costs to look. Moving it would need the surface to re-read on some signal, or to say
  it is showing the log as of when it opened.
- **Select rather than sort, in `fuzzy::rank`.** The Files row and the 200,000-entry row
  above differ by more than the corpus does; see the section above this one. This trades
  nothing.

The two FTS5 sources are left alone. 9.92 ms for a prefix term matching nearly every row
of a 3,000-Block index is the posting list being walked, and the ways to make it smaller
— not searching the output column, capping the term — each remove something the search
is for.

### The two sources that are not in that table

**Commits and branches in the palette are read once when it opens**, never on `[query]`,
so they are not on this path at all and are measured separately for that reason:

| What the palette runs when it opens | Time |
| --- | --- |
| `api.gitBranches()` — `rev-parse` then `for-each-ref` over 30 branches | 36.22 ms |
| `api.gitLog(200)` — `rev-parse` then `git log -200` | 36.07 ms |
| **One opening, both calls** | **72.29 ms** |

**Four `git` processes per opening, not two**, and that is the correction. Both
`git_branches` and `git_log` call `repo_root` before they read anything — the same
`rev-parse --show-toplevel` measured at 16 ms above, and the same pattern the commit arm
pays per query. This document previously published 20.32 ms and 19.42 ms here, which were
`branches()` and `log()` timed directly: the figures the *service* costs, not the ones the
*command* costs. They left a whole `rev-parse` out of each call and put an opening at
roughly 40 ms when it is roughly 72.

So the first bullet above buys more than it appears to. Caching `repo_root` for the open
directory removes one process per query *and* two per palette opening — half of this
table, and nothing is traded but a cache dropped when the project changes.

Re-measured 2026-08-15 on the machine, profile and corpus the section above used, median
of nine per figure, across three release runs: branches 35.78–37.64, commits 35.17–36.79,
an opening 70.95–74.43. The table is the middle of those three, not the best of them.

A subprocess measured as though it ran per character would be a number that misrepresents
the design; one measured without the process the command actually runs first is simply
wrong.

**The scrollback source is not measured here and has not been measured anywhere.** It is
a renderer walk: a pane's buffer lives inside its xterm instance and never crosses IPC,
so nothing in a Rust benchmark can reach it and jsdom is not the WebView that draws it.
What is known is the bound rather than the cost — `SCROLLBACK_SEARCH_LINES` is 2,000
rows per pane, over the panes that have a terminal mounted, with a per-pane hit cap — and
it runs in the renderer beside the host round trip rather than inside it, so it is not
part of the 55.83 ms above. Whether it is perceptible with a dozen panes open is a
question for a person: `docs/MANUAL-TEST.md` §3c asks it.

## Risk classification

| Command | Time |
| --- | --- |
| `rm -rf /` | **1.09 µs** |
| `cargo test --workspace` | 1.61 µs |
| `echo $(curl … \| sh)` | 2.50 µs |
| `cd build && make -j8 && sudo make install; echo done` | 4.33 µs |
| A long `docker run …` | 5.35 µs |

Microseconds against a gate an agent is waiting on. Classification is never the reason
an agent stalled.

Compound commands cost ~4× a simple one, and that is deliberate: `a && b; c | d` is
split into segments *before* anything is classified, so `echo hi && rm -rf /` is never
judged on `echo`. Correctness costs a split, and 4 µs is the whole price.

## Choices made for performance elsewhere

Not benchmarked, because the alternative is not slower so much as structurally wrong.

**Terminal bytes never become JSON.** Output crosses IPC as raw binary and arrives as
an `ArrayBuffer`. Encoding a build log as a JSON string array costs several times the
bytes plus a parse per frame.

**Scrollback is not in React state.** It lives inside each xterm instance, which owns
its own buffer and renderer. Putting bytes in a store would re-render on every frame of
output.

**Output is coalesced before it crosses the boundary.** The PTY pump batches on a 6 ms
interval or 32 KiB, whichever comes first, with a 120 ms ceiling while synchronized
output is held. A process printing a line at a time would otherwise generate an IPC
message per line.

**Block output spills to disk past 256 KiB**, capped at 64 MiB. Holding a full build
log in memory per Block does not survive a day's work.

**Blocking work stays off the async runtime.** Git and SQLite calls run on a blocking
pool. The exception is the terminal write path, a lock and a `write`, because routing
a keystroke through a task queue adds latency to typing.

**Discovery probes are short and parallel-safe.** Local model endpoints get 1.5 s; the
common case is that none of them are running, and startup must not pay for that.

## Release profile

`lto = "thin"`, `codegen-units = 1`, `panic = "abort"`, `strip = true`. Debug builds use
`opt-level = 1` with dependencies at 2, because a debug build with unoptimised
dependencies is too slow to drive a terminal and makes the PTY tests flaky.

## Benchmarks are not in CI

Deliberately. Shared runners vary enough between jobs that a threshold either fires
constantly or is set so loose it catches nothing, and a check nobody trusts is worse
than no check. Run them locally before and after a change to a hot path, and put the
numbers in the pull request.

The universal-search measurement is the one that *does* run in the suite, and the same
reasoning is why it asserts nothing about time. What it asserts is that every source
answered and filled its limit, which is what makes its printed timings describe four
stores doing work rather than three standing down; the timings themselves are read by a
person running the command above, not by an assertion on somebody else's laptop.
