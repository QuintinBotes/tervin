# Defects in the design file, for the owner to fix in Claude Design

The design file is `docs/superpowers/specs/assets/claude-design/Tervin.dc.html` at `adfdf4a`
(`D:` lines below). Each item here is a fault in the design file itself, not a place where the
product deviates from it: the specs build the design's intent and report the item here rather than
copying the fault or editing the design file (spec 016 FR-008). Collected 2026-11-04 from the specs
and their verification; the owning spec is named on each line.

## Computed and never bound

Controller ruling 2: the design's script computes these and the markup never binds them. The specs
build them as design intent.

- The graph legend, D:866-874 (010).
- The graph view note, D:875-879 (010).
- The timeline readout "live, 12m 48s so far", D:1241 (010). It and the wall-clock stamp claim one
  slot; 010 asks which wins.
- The Flagged only and Waiting only filters, D:1031-1036, D:1066-1071 and D:1135-1140 (010).
- A node's role word, caption and meter, D:1002-1006 and D:1223-1232 (010).
- Edge labels: `V.edgeLabels = []` at D:1233, while the path's `<title>` at D:342 carries the word (010).

## Copy that states something false

- The Open-question sub "the spec moves to approved", D:1322, and the toast at D:1321 (032, 001,
  controller ruling 14).
- "about three and a half seconds and then fails open", D:492, D:937 and D:1025. After spec 029
  the hook fails closed with a 60 second timeout; the slot reads the constant (029).
- The routine row's tag `webhook`, D:1447-1448, for what is a poll (030, owner decision).

## Missing states and controls

- No Roles editor anywhere; `ROLES` is a fixed five; the Roles view omits `custom` and always draws
  four nodes, D:1141-1143; the launch tile row has no "no role" state (005).
- The Terminal has no control that reopens a closed dock (016 D12, 010).
- The Threads head's `+` at D:170 is a prototype control titled "Toggle the empty state" (016 F4).
- The Settings blurb at D:1273 omits three panels (016 F4).
- No colour for the `approved` Spec status, D:1315-1319 (016 F4).
- "merging" pulses with no glow, D:1380-1385 (016 F4).
- No empty sentence on several sections (016 F1), on Recent verdicts D:1291 and Verdict outcomes
  D:1362 (011), and none for the checkpoint list; D:695 computes a title for `cp_live` that no
  markup shows (017).
- Two of the three deadline kinds are missing at D:1358, and D:1357 draws five fixed "Day N"
  labels (011).
- A Claude Thread in a container is drawn waiting on a hook at D:566; a hook cannot reach into a
  container (008).

## Gaps the design does not draw at all

Controller ruling 4: the owning spec composes these from the component sheet and names them; it does
not invent a visual vocabulary. They are listed so the owner can draw them.

- The New task sheet and the dispatch sources; the Launchpad list; the merge queue's conflict,
  failure and `stopped` states (001, 013).
- Effort at launch (007); the per-agent protocol row and the registry picker (033).
- The Rules editor and its try-a-command field (006); the Circuit breaker panel (022).
- The packet block, the Ask of next row and the strip's facts in the launch modal (028).
- The Open-question answer field, its source tag, the "Decided on" section, the card's amber count
  and the Save to spec.md control (032).
- The New routine sheet and the Routine outcomes section (030); Insights coverage and flake
  sections (019).
- Orbit's two menu rows, consent sheet, Verify with Orbit action, Assumed section, `orbit:` column
  and inbox row (018).
- Arena's per-lane Model blocks, lane rows and Review section (031).
- A Codex deadline entry and questions in the inspector sheet (027).
