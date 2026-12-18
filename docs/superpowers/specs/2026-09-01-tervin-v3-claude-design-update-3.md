# Tervin v3, Glow: design update 3

Paste everything below the rule into Claude Design, in the same project as the second
edition. It is a delta: everything in the second edition stands unless a line here
changes it. The reason for the update is that thirty-six decisions and nineteen defaults
were taken after the second edition, and the solution was simplified around a design
system built once and twelve surfaces composed from it.

---

## 1. Deliver the component sheet first

Before any surface, one artboard per component, every state of the state matrix side by
side, on the Glow ground, at 1x and 2x: **Panel, Card, Pill, Chip, Button (primary and
ghost), Segmented, Toggle, Select (closed, open, grouped, with a greyed row and its
reason), Field, Modal, Toast, Sparkline, Bar (the criteria bar at 0, 3 of 5, and full),
Table row, Tabs, Rail item, Top bar, Graph node (Threads view and Roles view), Graph
edge (active and resolved), Timeline track with playhead, Chart (line and bar, with an
empty series), DiffView row (add, delete, context, with an attribution badge), Kebab,
Empty state.** Every surface after this is composed from these and nothing else. A
surface that needs a component not on this sheet is a request to add it to the sheet,
not a one-off.

## 2. What changed on each surface

**Board.**
- A card whose spec is not yet approved wears the "clarifying" pill; a card held back by
  hand after approval wears a muted "Held" pill; a card that may start wears none.
- The card shows its key, `AUTH-101` style, in mono beside the title, and its port,
  "Port 4001", in the metadata row once launched.
- The overlap badge reads "3 files also changed by Coder on AUTH-102".
- The stats strip's five chips stand.

**Specs.**
- The lifecycle pills are five: **draft** (muted outline), **clarifying** (amber),
  **approved** (cyan outline), **executing** (violet, glowing, pulsing), **done**
  (green). No "validated", no "closed".
- The file path row shows the slug, and a spec with lines the parser could not read
  shows them under a "Kept as written" fold rather than dropping them.
- Approving a spec moves every Task under it to the startable state, and the Approve
  button's confirmation says so: "Approve and make 4 tasks startable".

**Launch modal.**
- Under the Isolation control, the branch line reads "task/auth-service from main at
  4f2c1a0", with the name editable and the base shown as a fact.
- The mounts line under Container and gVisor lists exactly three items: the worktree,
  the runtime's config directory by its real path, and "git identity as environment".
- Container with docker present and no image set reads "No image set in Settings" on
  the segment.
- The estimated cost's hover names the date of the price table: "at Anthropic prices as
  of 2026-08, from median tokens of 5 runs in this role". A local model reads "local,
  no metered cost".

**Review, Changes tab.**
- The verdict bar's three actions are **Approve and merge**, **Send back**, **Reject**.
  Send back and Reject open a note field that must be filled; Approve and merge shows
  the merge strategy the project uses ("squash into main") beside the button.
- After a merge the card leaves the board and the lane leaves the commit graph; after a
  reject the worktree stays and the graph lane stays, marked "cancelled".

**Review, Pull requests and Launchpad.**
- The PR tab header names which credential it uses: "via GITHUB_TOKEN" or "via the
  Tervin GitHub App", whichever is configured and observed working.
- Launchpad rows come from GitHub and from any linked tracker, each row carrying its
  source's icon and key, and the same Dispatch action.

**Settings.**
- **Model providers, Integrations, Team, Notifications:** every secret field takes the
  *name* of an environment variable, not a value. The field shows the resolved value
  masked and, when the variable is unset, "not set in your environment" beside it. Draw
  one field in each state. No lock icons; nothing is stored.
- **Isolation defaults:** a row saying whether the project has a `.tervin/Dockerfile`,
  and a "Build image" button whose label makes clear it fills a terminal line and does
  not run it; a line naming the image once a build has been observed to succeed; the
  docker and runsc findings as two words each.
- **Integrations:** GitHub has two rows, Token and App. Each tracker row says what it
  syncs in one sentence: "Pulls issues into Launchpad on demand; pushes status and
  verdicts for linked tasks."
- **Team:** the SCIM endpoint shows its loopback address and, beside it, "reachable from
  this machine only; a hosted identity provider cannot call it without a tunnel of your
  own". The whole section keeps "No identity provider connected, nothing observed".
- **Notifications:** the Email column head reads "SMTP" and shows its host, or "not
  configured".
- **Board rules** is a new section: automation rules as sentences with a toggle each, a
  loop-guard line "at most 10 actions per rule per minute", and an "Add rule" ghost
  button.

**Top bar.**
- The identity circle shows the git identity's initial; beneath the name, the project.
  The account menu holds Sign in only when Team is configured, and is otherwise absent.
- The status notices in Settings' About row read "3.0.0 in progress, builds as 2.2.0".

**Terminal.**
- Draw the running block in two forms and label them, because the renderer decision is
  measured, not chosen: **form A**, where the header row sits over the command's own
  prompt line and a collapsed block leaves its rows' height in place behind a curtain;
  **form B**, where the header is an inserted row above the output and a collapsed block
  takes no height. Both keep the accent bar, the pill and the cyan paths.
- The status bar's isolation indicator shows one of Worktree, Container, gVisor.

## 3. What to keep exactly

Everything else in the second edition: tokens, type, radii, heights, the instant rejects,
the twelve surfaces, the graph and timeline, the launch modal's other fields, the
motion table, accessibility, and the reference screenshots as the visual authority with
this document winning where they disagree.

## 4. Deliverables added to the second edition's list

16. The component sheet of section 1.
17. Specs with the five pills and a "Kept as written" fold.
18. The launch modal's branch line, mounts line and price hover.
19. The verdict bar with a note field open.
20. Settings: one secret field in each of its three states; Isolation defaults with the
    Dockerfile row; Integrations with both GitHub rows; Team with the SCIM sentence;
    Board rules.
21. The Terminal running block in forms A and B.
