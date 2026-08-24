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

Two sections are exceptions and each says so where it stands. [Universal
search](#universal-search) is measured by a test that prints, run under `--release` so its
numbers can be read beside these: a query that reaches SQLite, a fuzzy matcher and a `git`
subprocess in one pass has no bench harness that can see all three. [Against a terminal on
the same machine](#against-a-terminal-on-the-same-machine) is measured by driving two real
applications and reading the shell's own clock, because the thing being compared is a
window and no benchmark inside this repository can see another vendor's.

Numbers from a different machine will differ. The *ratios* and the limits are the
durable part — and the universal-search figures were taken on a slower machine than the
rest of this document, which is stated where they are, with the same benchmark re-run
there so the two can be compared.

> **In development.** Tervin v0.1.0 is released: the `curl` installer and Homebrew work,
> `npx tervin` is not published, and local data formats are not stable. This document
> describes the code as it stands, including the parts that are deliberately incomplete.
> See the [status notice](../README.md#status) in the README.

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

## Against a terminal on the same machine

`docs/COMPETITIVE-SPEC.md` §3.7 says "xterm.js in a WebView will not match Ghostty on
latency or memory. Do not pretend otherwise", and asks for a measured comparison *including
the cases where Tervin loses*. This is it. Tervin loses the memory row by a factor of two
and it is not softened below.

**Measured 2026-08-17** on an Apple M1 Max laptop, 32 GB, macOS 26.6.1 (build 25G76,
Darwin 25.6.0 arm64). Reproduce the competitors' half with

```sh
./scripts/renderer-comparison.sh          # every terminal it can drive on this machine
./scripts/renderer-comparison.sh --list   # which of them are installed
```

and Tervin's half with `tests/e2e/renderer-comparison.e2e.ts`, which types the runner that
script generates into a real pane:

```sh
pnpm build && cargo build -p tervin-app --features e2e --release
TERVIN_E2E_BINARY="$PWD/target/release/tervin" TERVIN_E2E_LAUNCHES=5 \
  pnpm exec wdio run tests/e2e/wdio.conf.ts --spec tests/e2e/renderer-comparison.e2e.ts
```

The corpus is 200,000 lines of plain build output, each exactly 79 columns, 16,000,000
bytes — one column short of the 80 these terminals open at, so no line wraps and the
memory column is not secretly measuring window geometry. Tervin ran a release build with
the `e2e` feature, which compiles a WebDriver server into the binary; nothing else could
drive a pane, and the cost of that server is inside Tervin's numbers rather than
subtracted from them.

**Each command appends every launch it measures, and a command in the tree takes the
medians.** A launch is five rounds and reports their median; the across-launch columns
pool what every collected launch recorded. `scripts/renderer-comparison.sh` still
rewrites `competitors.json` — that file is only ever the *latest* sweep — but appends
each finished sweep to `competitors.launches.jsonl`, and `--launches 5` runs the whole
sweep five times over; Tervin's scenario appends each launch to `tervin.json` with the
resident set of every process recorded by name, and `TERVIN_E2E_LAUNCHES=5` measures
five launches in one run, restarting the application between them. The medians across
everything both halves have collected are taken by

```sh
./scripts/renderer-comparison.sh --aggregate
```

which writes `aggregate.json` beside the launches it read. An earlier revision of this
page had to say that its across-launch columns were collected by running the pair of
commands five times and reading the files off, with no command in the tree able to
regenerate them; the appending and the aggregate are that fix, and
`tests/e2e/renderer-aggregate.test.ts` holds the arithmetic to its claims. The tables
in this section are still the 2026-08-17 figures collected the old way — left as
measured rather than remeasured, because a sweep opens a window per terminal on
somebody's desktop — and the first table the regenerable harness produced end to end
is the [addon before/after below](#two-addons-now-load-at-first-use-and-what-that-bought).

What a single launch produces, so a reader can tell a machine difference from a method
one: the launch preserved as `tervin.2026-08-17.single-launch.json` on the machine above
reports 0.218 s and 70.0 MiB/s for Tervin against 0.363 s and 42.0 MiB/s for
Terminal.app, with five rounds of 0.227, 0.270, 0.218, 0.168, 0.173. That is one launch
sitting inside the spreads below, and it is the shape of what one run of the two
commands should look like.

### What this method does not measure

**Every figure below ends when the *writer* finished, not when the terminal *painted*.**
The shell inside each terminal times its own `cat` with bash's `%R` and writes the elapsed
seconds to a file. Nothing reads the screen, which is what lets the whole thing run
unattended — and it is also the reason the throughput column is not a latency measurement
and must not be read as one.

**It flatters Tervin, and by more than it flatters the others.** Ghostty and Terminal.app
parse the escape stream on the thread that drains the pseudo-terminal, so a `cat` that
returns has been parsed. Tervin's pump reads into an unbounded `std::sync::mpsc` channel,
scans for OSC markers, and hands batches to the webview; xterm.js parses them afterwards,
in the renderer, with no backpressure reaching the pseudo-terminal. So Tervin's `cat` can
return with the terminal still catching up, and the others' cannot to the same degree. The
throughput row is therefore an upper bound on Tervin and something closer to the real cost
for the rest.

**Input-to-paint latency is absent, deliberately.** It is the row §3.7 cares most about
and there is no honest number for it here: measuring it needs a high-speed camera pointed
at the display, or a screen-capture instrument such as typometer, which needs Screen
Recording and Accessibility grants — a system-wide permission change this repository will
not make on somebody's machine to produce a benchmark. What is *not* being done is
substituting a number that measures something else and labelling it latency. `README.md`
refuses exactly that move for SSH round-trip time, in the same words, and this section
refuses it for the same reason: a measurement of something else wearing a latency label is
worse than an admitted absence, because the absence can be fixed by whoever has the
instrument and the label cannot be un-believed.

### Large output

| Terminal | Median for 16 MB | Throughput | Across five launches | Processes |
| --- | --- | --- | --- | --- |
| Tervin (release, WebGL renderer) | **0.212 s** | **72.0 MiB/s** | 60.1–79.5 MiB/s | 4 |
| Terminal.app (macOS 26.6.1) | 0.397 s | 38.4 MiB/s | 38.2–42.0 MiB/s | 1 |

**Tervin's spread across launches is 19 MiB/s wide, which is more than the whole distance
between its worst launch and Terminal.app's best.** That is the first thing to say about
this row and it is easy to lose behind a bolded median. Where the spread comes from is not
measured here — the webview's own scheduling, a `launchd`-managed GPU service shared with
everything else on the machine, and a WebDriver server compiled into the binary are all in
the picture — so the durable claim is the direction and roughly the ratio, not the leading
digits: Tervin took a large `cat` off a pseudo-terminal faster than the terminal Apple
ships on every one of the five launches, by a median factor of 1.9.

The caveat above is most of why. Read it as "Tervin does not fall behind a `cat`", which is
the claim §3.7 says to revisit the renderer over, and not as "Tervin draws twice as fast" —
half of Tervin's work has not happened when the number is taken and all of Terminal.app's
has.

The Block engine timed the same command independently, off the shell's `133;C` and `133;D`
marks: 10,186 ms against the runner's own 9 s of holds plus 1.165 s of rounds. The two
instruments agree to within the round trip that closes a Block, which is the point of
running both.

### Memory, and the row Tervin loses

| Terminal | Idle | After 5 × 16 MB | Across five launches, loaded | Processes it is spread across |
| --- | --- | --- | --- | --- |
| Tervin | **236 MiB** | **422 MiB** | 404–437 MiB | app + WebKit page, GPU and network services |
| Terminal.app | 118 MiB | 194 MiB | 187–200 MiB | one |

**Tervin costs twice the memory, empty and full.** 236 MiB against 118 before anything has
been printed, and 422 against 194 after eighty megabytes have gone through. Unlike the
throughput row this one barely moves between launches, so it is the sturdier of the two
numbers as well as the losing one. That is the structural disadvantage
`COMPETITIVE-SPEC.md` §3.7 admits, now with a number on it: a WKWebView is four processes,
and three of them exist to draw a terminal that a native emulator draws from one. Nothing
in the roadmap closes that gap — §3.7 declines a native renderer rewrite on purpose — so
the honest form of this row is that it is the price of the rest of Tervin, and it is being
paid knowingly rather than quietly.

Both figures sum every process the window is made of. Quoting Tervin's app process alone
would put idle at 111 MiB and read as a win; it is the flattering half of a four-process
footprint and is not what the machine gives up.

**The attribution is inferred, not observed, and the inference can overcount.** macOS
reparents each WebKit helper to `launchd`, and no `ps` column joins one back to the app
that caused it, so `appWebkitPids` in `tests/e2e/app.ts` records every process matching
`pgrep -f WebKit.framework` before the window opens and counts whatever is new as
Tervin's. The difference is taken live rather than once at launch, because the page
process arrives after the WebDriver server starts answering and a set captured at
readiness is reliably empty — and live is what makes the overcount possible: a WebContent
process that Mail, Messages or Safari starts mid-run is new since the baseline and lands
in Tervin's column. The code says so at the point where the trade is made. The error runs
one way, against Tervin rather than for it, which is why the trade was taken: the
alternative was a figure that quietly omitted three quarters of the window. Read the
memory row as a bound that a busy desktop can inflate, not as a join. The "processes"
column is the same inference counted — one app process and three WebKit helpers — and
naming them page, GPU and network services is what a WKWebView is made of rather than
something this measurement read off each process.

Two things this row does not control for, stated rather than corrected. The scrollback
limits are not matched — Tervin's `appearance.scrollback` is 10,000 rows, and Terminal.app
was left at its factory default, since this machine's Terminal preferences set no
scrollback override and the bundled Basic profile sets none either. And a GPU-backed
terminal keeps its glyph atlas in graphics memory, which does not appear in RSS at all;
that would matter for the Ghostty row, which is why it matters that there is no Ghostty
row.

### Two addons now load at first use, and what that bought

Every pane's mount used to construct xterm's search and image addons. Both belong to
features most panes never touch — search needs an overlay somebody opened, inline images
need a program that emits sixel or iTerm2's `File=` protocol — so both are now fetched
with a dynamic `import()` at first use: the search addon when a search opens, the image
addon when the pane's own byte stream first carries an image introducer.
`ui/src/components/terminal-lazy-addons.dom.test.tsx` holds the laziness to its word
against the real modules and a real `Terminal`: a pane that only prints ordinary output
loads neither, the first use loads the real thing and it works, and the DOM renderer's
image skip and the 48-image bound survive unchanged. `SerializeAddon` stays eager on
purpose — the session save reads it synchronously on `pagehide`, the one moment a module
could not be fetched in time — so its cost is measured below rather than removed.

**Measured 2026-08-19** on the machine above, release builds with the `e2e` feature,
five launches per side taken in the same sitting with `TERVIN_E2E_LAUNCHES=5` and
aggregated with `--aggregate` — the first figures in this section that a command in the
tree regenerates end to end. Medians of five launches, per process, in MiB:

| Process | Idle, before | Idle, after | Loaded, before | Loaded, after |
| --- | --- | --- | --- | --- |
| tervin (app) | 119.2 | 119.4 | 122.4 | 124.2 |
| com.apple.WebKit.WebContent | 102.2 | 99.5 | 258.8 | 273.0 |
| com.apple.WebKit.GPU | 35.6 | 35.5 | 36.2 | 36.0 |
| com.apple.WebKit.Networking | 16.3 | 16.2 | 19.0 | 18.7 |
| **Window total** | **273.2** | **270.6** | **437.7** | **451.9** |

**The addons were never the weight.** What lazy loading bought is a consistent
~2.5 MiB off the idle page process — 98.2–103.0 MiB across the five before launches
against 96.1–99.8 after — and 68 KB of minified JavaScript out of the initial bundle.
The loaded medians moved the other way, +14 MiB, inside spreads that overlap by more
than the move (251–276 MiB before, 243–291 after), so the honest reading of the loaded
column is unchanged within noise: after five rounds of the corpus, scrollback owns the
page process and no addon choice is visible past it. What the table re-confirms is
what the row above already says — the idle footprint is structural, four processes,
~120 MiB of app and ~100 MiB of page before anything is printed, and the two addons
together were about 2.5 per cent of that page process. This is a resident-set
measurement per process, not a heap profile: instrumenting the WebKit helpers' heaps
needs entitlements an unsigned build does not have, so where the page process spends
its ~100 MiB is attributed by what changed between builds, not read out of an
allocator.

Two cautions on reading this table against the rest of the section. Its columns are
comparable to *each other*, not to the 2026-08-17 table — a different evening, a
different working tree, and an attribution that a busy desktop inflates by documented
design. And the two builds bracket an hour in a shared working tree that other,
unrelated uncommitted work was landing in, so the app-process column can carry drift
that is not the addon change; the page-process column is where the addon change lives,
because that is the process the bundle runs in. The launch records are
`tervin.before-lazy-addons.json` and `tervin.after-lazy-addons.json` under
`artifacts/renderer-comparison/` on the measuring machine; the directory is not
committed.

### The terminals that could not be measured, and why

§3.7 names Ghostty, and the spec asks for kitty or Alacritty beside it. All three were
installed for this measurement and none of them could be driven on this machine. They are
named here rather than omitted, because a comparison table that silently drops the
competitors it lost to would be the exact defect this document exists to avoid.

| Terminal | Version | What happened |
| --- | --- | --- |
| Ghostty | 1.3.1 | Launches, then `embedded_window: error initializing surface err=error.OutOfMemory` in the unified log. No window, no shell, no surface to measure. |
| kitty | 0.48.2 | The process is spawned and stays at a few tens of kilobytes resident, `running-active-NotVisible` in `runningboardd`'s log, without ever executing the command it was given. |
| Alacritty | 0.17.0 | The same, and Homebrew already deprecates this cask for failing the macOS Gatekeeper check. `alacritty --version` does not return either. |

Worth knowing before anyone repeats this: all three were installed by Homebrew and none
has ever been opened by hand on this machine, so every attempt above was an unattended
`open`. Whether a human first launch changes the last two is not something this measured,
and it is the obvious first thing to try.

So the comparison that exists is against the terminal on every Mac, and the comparison
§3.7 actually asked for does not. `scripts/renderer-comparison.sh` drives all five —
Terminal.app, Ghostty, kitty, Alacritty and WezTerm — and reports the ones it cannot
drive by name with the reason, so somebody on a machine where those three open a window
gets the missing rows by running one command. Until somebody does, the Ghostty row is
absent rather than estimated.

### Benchmarks are still not in CI, and this one least of all

The reasoning in [Benchmarks are not in CI](#benchmarks-are-not-in-ci) applies here with
more force, not less. This is a dated measurement of five processes, two applications and
a window server on one laptop; a threshold on it would fire on a machine that was busy and
say nothing about a change to Tervin. The e2e scenario that produces Tervin's half asserts
only that the work happened — five real rounds, four real processes, a window that grew
while it took sixteen megabytes five times over — and leaves the numbers to be read by a
person running the two commands above.

## Startup, and the two things that were on the main thread before the window

Measured on 2026-08-24 against the owner's real profile and a release build, with a load
average of 12-43 throughout — so the absolutes swing and the ratios are what survive.

| | |
|---|---|
| exec → Rust `run()` reached and logging | **18 ms** (median of 28 launches) |
| exec → the JS bundle begins evaluating | **1038 ms** |
| exec → the first pane's renderer drew and its shell was exec'd | **3378 ms** |
| of which: bundle-eval → pane drawn | **2350 ms**, about two thirds of the whole |

**Roughly two thirds of a cold start happens after the JavaScript has already started
running**, and Rust is up in 18 ms. Whatever is slow about starting Tervin is React mount
plus xterm construction, and nothing above it was worth optimising until that was known.
That window is still unattributed: there are no log lines between `bundle evaluated` and
the pane opening, so naming its pieces means adding two or three temporary markers,
taking the same measurement, and deleting them.

**`prune_events` no longer runs four scans on every launch.** It is called from
`AppState::with_terminals`, which runs before `tauri::Builder::default()` — so it is on
the main thread with no window yet. Its cost was a function of how big `prompts_fts` is
rather than of how much is old enough to delete, because `DELETE FROM prompts_fts WHERE
event_id IN (…)` is a full `SCAN prompts_fts VIRTUAL TABLE`: `event_id` is UNINDEXED and
no `WHERE` on it can be anything else.

| events / FTS rows | before | removing |
|---|---|---|
| 2,235 / 99 — the owner's real profile | 11-19 ms | 0 rows |
| 8,940 / 792 | 48 ms | 0 rows |
| 35,760 / 51,336 | **1.03 s** | 0 rows |
| 143,040 / 291,336 | **3.96 s** | 0 rows |

Retention is in days and Tervin is opened more than once a day, so "nothing has aged out"
is the overwhelmingly common launch. It now asks — one index seek on `events_ts` that
stops at the first row — and returns before opening a transaction. The launch that does
have something to delete pays the same as before, and that is the launch where the work
is real. *The larger databases were grown by re-inserting the owner's own rows with fresh
ids, so the row distribution is synthetic; the query plans and the full FTS scan are not.*

**The login-shell PATH probe is still on that path, and is not fixed here.** It runs on
`com.apple.main-thread` inside `AppState::with_terminals`, before the Tauri builder
exists, by the route `ProfileConfig::load → bootstrap → import_candidates →
candidates_from_acp_agents → prime_login_search_path`. Under the owner's rc files it
measured a **median of 1831 ms across 29 runs** (min 1343, max 5029; two hit the 5 s
`LOGIN_PATH_TIMEOUT` and returned an error rather than a PATH). Under a throwaway HOME
with no rc files the same probe is 25-125 ms, so the cost is the user's shell rather than
Tervin's code. `off_the_async_worker` cannot help on a first launch: Tauri's runtime does
not exist at that point. Moving it means either deferring the work that needs it or
starting the probe before the state that wants it, and neither is a change to make
without a second measurement — so it is written down rather than guessed at.

**The WKWebView web content process terminates during startup on every launch observed**
— 6 of 6, at a median of 917 ms after exec, always before the bundle evaluates. If that
is a crash-and-reload rather than routine teardown, the ~1.0 s Rust-up-to-bundle-eval
segment is being paid twice, and it is the largest available win outside the React
window. Unresolved: what it needs is wry's own web-content-process-terminate handler,
registered so the event is Tervin's rather than a debug line in a dependency, recording
whether the page had already loaded when it fired.

**Sourcemaps are no longer in a shipped build.** `sourcemap: true` put 5.2 MB of `.map`
files into `ui-dist` — 77.8% of it — and a release WKWebView never fetches one. Observed
rather than assumed: a Swift harness serving the real `ui-dist` through a
`WKURLSchemeHandler`, the same mechanism wry uses on macOS, logged every URL WebKit asked
for across six runs, three with `isInspectable = false` and three with it true and the
inspector never opened. Every run asked for `index.html`, the entry `.js`, the `.css` and
two woff2 faces; none asked for a `.map`. `ui-dist` is 1.5 MB now, against 6.7 MB.
`TERVIN_SOURCEMAPS=1 pnpm build` brings them back for the case they exist for. **This is
a size change and not a speed one** — the bytes were never fetched, so they cost download
and disk and zero milliseconds.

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
