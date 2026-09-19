# Every screen in the v3 design, and the vocabulary they are built from

Taken 2026-09-19 from `docs/superpowers/specs/assets/claude-design/Tervin.dc.html`, read as
source rather than as a rendering, because the artboard's *empty* state hides most of what
it draws and reading only that produced two rulings this repository had to overturn the same
day.

This is an inventory of what the design contains. It makes no claim about what the product
does; `2026-09-19-design-parity.md` is where the two are compared.

## The structural fact that matters most

**The design has two bespoke surfaces and ten built from one vocabulary.**

`Board` and `Terminal` have markup of their own. Every other surface — Overview, Agents,
Specs, Review, Runs, Insights, Ledger, History, Debug, Settings — is rendered from a single
`panels[surface]` table of **sections**, each holding **rows**, through one component. Ten
surfaces, one composition.

That is the single most useful thing in this file. It means the work to reach parity on
eight unbuilt or half-built surfaces is mostly *one section component and one row component*
drawn correctly, not eight designs.

### A section

`title`, `titleColor`, and optionally: `border` and `bg` (used to tint a section amber when
it is something waiting on you, or violet for a gate), `hasCount`/`count`, a single action
`actLabel`/`actColor`/`actBorder`/`act`, `rows`, and `empty`/`emptyText`.

### A row

One component with every part optional, which is why ten surfaces can share it:

| part | drawn as |
|---|---|
| `main` | the line itself; `font: var(--mono)` where it is a path, a command or an id |
| `hasSub` / `sub` | a second line under it, quieter — the *reason*, almost always |
| `hasMeta` / `meta` / `metaColor` | right-aligned: a time, a duration, a diff count, an exit code |
| `hasTag` / `tag` / `tagColor` / `tagBorder` | a bordered word at the left: `read`, `ran`, `refused`, `observed`, `handoff`, `Block`, `Prompt`, `Commit`, a role name |
| `hasPill` / `pill` / … / `pillGlow` / `pillAnim` | a state pill at the right: `Connected`, `No key`, `Partial`, `Off`, `Found` |
| `hasBar` / `barPct` / `barColor` | an inline proportion bar — the only bar the design draws |
| `hasNote` / `note` | a boxed caveat, e.g. *"Gate was observed, not approved."* |
| `buttons` | one or more actions on the row, each with its own colour and border |

**The rail is ten and the surfaces are twelve.** `RAIL` holds overview, board, terminal,
agents, specs, review, runs, insights, ledger, settings. `DEEP` holds **history** and
**debug**, which are not on the rail and are reached another way. `⌘1`–`⌘9` walk the rail and
`⌘,` is Settings.

## Each surface, and its own sentence

The design gives every surface a title and a blurb, and the blurbs are the clearest statement
of intent in the whole file:

| surface | the design's own blurb |
|---|---|
| Overview | *The fleet at a glance. Every number here was observed.* |
| Terminal | *Threads, the well and the orchestration dock.* |
| Agents | *Everything waiting on you, then every run.* |
| Specs | *A spec reaches executing only when a Task under it launches.* |
| Runs | *The decision trail: what each run read, ran, refused and could only observe.* |
| Insights | *Observed metrics only. No forecasts.* |
| Review | *Changes, graph, conflicts, rebase, blame, stashes, pull requests, launchpad.* |
| Ledger | *Hash chained and append only. The check tells you nothing was altered after it was written. It is not a signature.* |
| History | *Blocks and prompts, searchable months later.* |
| Debug | *Diagnostics, the log feed, renderer and daemon state.* |
| Settings | *Appearance, model providers, isolation defaults, integrations, policy, team, notifications.* |

**Every one of those blurbs is an honesty claim**, and they are the same claims `CLAUDE.md`
makes. *Every number here was observed.* *Observed metrics only. No forecasts.* *It is not a
signature.* The design is not merely compatible with the honesty rule — it is written in it.

## What each surface holds

**Overview** — Waiting on you (amber section, counted), Running now, Recent verdicts,
Knowledge. Each empty state is written: *"Nothing is waiting on you."*, *"Nothing running.
Write a spec on the Specs surface, then add a Task to the Board."*

**Agents** — Needs your answer (amber, counted, rows carry Approve/Refuse buttons), then All
agents. The inbox-then-table shape the product already built in 2c.

**Specs** — Specs; an amber *Open question on glow-chrome* with a Resolve action; a violet
*Proposed tasks, plan gate* with **Approve task list**; Traceability.

**Runs** — Runs, then *Trace of run_T1*: a mono list tagged `read`, `read`, `ran`, `refused`,
`observed`, `handoff`, each with a time or an exit, and **Copy as Markdown**. The `refused`
row says *"Classified High. You refused after 41s. The command never ran."* and the
`observed` row says Tervin saw it through the managed pane and could not stop it.

**Insights** — Cost per day where reported; Approval wait by deadline kind (ACP waits
indefinitely at median 2m 41s; a Claude Code hook fails open at about 3.5s, median 2.9s);
Verdict outcomes; and *Tokens per day*, **empty on purpose**: *"No data yet. This series
starts once a runtime reports tokens for a full day."*

**Review** — a violet Verdict section with Approve and merge / send back, carrying the note
*"Gate was observed, not approved."*; Changes, 4 files, each tagged with the role that
touched it and a `+n -n`; an amber Overlap section; and *Other tabs* naming Graph, Conflicts,
Rebase, Blame, Stashes, Pull requests, Launchpad.

**Ledger** — a green Chain check with **Verify**, reading *"Verified over 1,284 rows, head
9f2c41a"* and the sentence that it is not a signature; then Entries tagged `Refused`,
`Observed`, `Approved`, `Unattended`, each with who and how long you took.

**History** — Blocks and prompts, tagged `Block`, `Prompt`, `Commit`, with exit codes and
relative times.

**Debug** — Diagnostics (Daemon `Connected`, Renderer *WebGL, 60fps, 0 dropped*, PTY host
*3 panes, 0 orphaned*, docker `Found` with *runsc runtime not reported, gVisor unavailable*)
and a Log feed of real-looking INFO/WARN/ERROR lines.

**Settings** — Appearance, Model providers (Anthropic `Connected` with *6 models listed,
09:41*; OpenAI `No key`; Google `Connected`; Local `Partial` — *LM Studio answered with 2
models, Ollama not answering on 11434*), Isolation defaults, **Team empty on purpose**
(*"No identity provider connected, nothing observed."*), Notifications, Policy (read only,
*"Consent is recorded against a digest of the bytes you were shown."*), Integrations.

## What this tells us about the two bespoke surfaces

Board and Terminal are bespoke because they are the two that are not lists. Everything else
the design draws is a section of rows — which is why the product's `ui/src/design/glow`
vocabulary is the right level to invest in, and why eight surfaces are cheaper to reach than
their number suggests.
