# Rules for every critic, verifier and writer in this review

1. **Verify premises against the tree, not against the specs or the parity audit.** The
   parity audit (`docs/research/2026-09-19-design-parity.md`) is from 2026-09-19 and the tree
   has moved. Known moves the specs may have missed:
   - `role_list`, `role_save`, `role_delete` landed 2026-09-19 (`bc99974`) with a Settings
     section (`ui/src/surfaces/settings/roles.tsx`) and `api.ts` wrappers; what is open is
     `docs/superpowers/TODO.md:161` (four form defects) and plumbing roles into launch, the
     graph, Agents rows, Runs rows and the trace export.
   - The gutter timestamps are on the **left**, the owner's choice (TODO.md:153, rulings R16
     overturned). Not a pending decision.
   - The Block card's collapse was removed (R17, commit `d915c48`).
   - Rewind's *display* half is specified: `.superpowers/sdd/2026-09-19-design-fidelity/
     spec-rewind.md` and `plan-rewind.md` (rebuild scrollback from recorded Block bytes; four
     rules). The checkpoint contradiction was re-read (TODO.md:259): a checkpoint is a
     **record** (a Runs row), a rewind is a **view**, both true; the open question is *what
     writes a checkpoint*. The merge queue has **no conflict state** in the design: a design gap.
   - Launch effort has a plan and an adversarial review (`plan-launch-effort.md`,
     `review-launch-effort.md`) but did not land (`grep effort crates/tervin-work/src` is empty).
   - R8 must be re-read against the new dock: three views (Trace, Threads, Roles), a `Flagged
     only` filter, a collapsing alert row, a legend, a timeline reading "live, 12m 48s so far".
   - `fleet_graph`, `fleet_events_since`, `insights_series` still do not exist (grep is empty).
   - `rules_add`/`rules_remove` are still unwired (`ipc.registered.test.ts:151-152`).
   Grep before asserting. A spec sentence that is false about the tree is a finding.
2. **The design wins on pixels, the honesty rule wins on data.** Spec text that keeps a
   deliberate deviation ("the product's form is better", "ratify or overturn") is a finding: the
   owner ruled the design is followed to the T. Spec text that drops a designed element because
   it is "unmeasurable" is a finding: propose the measurement. Spec text that draws a claim the
   tree cannot observe is a finding: propose the honest form *in the designed slot*.
3. **"Best of" means an experience, not a wrapper.** For each tool spec ask what the tool's
   single most valuable idea is (the research files say) and whether the spec makes it a native
   Tervin experience a user would reach for, or a panel that shells out. Name the gap concretely.
4. **Every finding is actionable**: file or section, what is wrong, what to write instead, and
   the evidence (a path:line, a CLI output, a design line). "Could be clearer" is not a finding.
5. **Nothing is removed from scope to make a spec easier.** If a spec is too large, the finding
   is "split", with the split named.
6. Constitution: `.specify/memory/constitution.md`. Goal: `goal.md` beside this file. Research:
   `research/*.md` beside this file (five tool reports) plus whatever the research phase adds.
