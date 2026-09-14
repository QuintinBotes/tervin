/**
 * What is left of the v2 surface vocabulary: the two components Specs draws.
 *
 * This file held six. Phase 2c re-composed seven surfaces out of `ui/src/design/glow/`,
 * and each of the other four lost its last reader with the component that drew it:
 * `FilterChip` is the Glow `Chip` with `kind="filter"`, `DataTable`, `DataRow` and `Cell`
 * are the Glow `Table`, `Row` and `Cell`, which are a real `<table>` rather than a grid of
 * divs, and `NoticeStrip` never had a reader in the v3 shell at all. All four went with
 * their stylesheet rules in 2c's retirement task, and `docs/COMPONENTS.md` records where
 * each rule went.
 *
 * The two below have one reader between them, `SpecsSurface.tsx`, so phase 3's migration
 * moved this file into that surface's own folder rather than deleting it. Deleting it
 * would mean re-composing a header and a run row out of Glow, which is new markup under
 * every assertion the Specs tests make about the markup that is there, and a rewrite is
 * not what ruling R8 asks for. What has gone is the word *shared*: nothing outside this
 * directory reads either component, so neither is vocabulary any more. When Specs is
 * drawn from Glow, this file goes with it.
 *
 * The geometry is in `design/base.css`, next to the argument for each number, and
 * `docs/COMPONENTS.md` prints the table. What is here is the markup and the two rules that
 * are about *behaviour* rather than about pixels, which is the reason this is a component
 * layer at all rather than a stylesheet:
 *
 * - **A state is a word.** `RunRow` requires `state`; there is no arrangement of props
 *   that draws a run whose state is only a colour.
 * - **No progress bar, and no denominator invented to draw one.** `RunRow` takes
 *   `percent` as the string a program stated about itself and renders it as text.
 */

import type { ReactNode } from "react";

/**
 * The header every surface opens with: a kicker, a title, and one line.
 *
 * `kicker` is the surface's own name in the machine vocabulary — `ledger`, `agents` — and
 * is drawn with `.label`, the section-label role the rest of the product already uses,
 * rather than a class of its own.
 *
 * **`line` is one sentence and the type says so.** The redesign's rule is that a surface
 * needing two sentences of explanation is a surface that is not clear, and the way that
 * rule dies is a `ReactNode` here that a call site fills with two paragraphs. A string is
 * what makes the constraint visible at the call site.
 */
export function SurfaceHeader({
  kicker,
  title,
  line,
}: {
  kicker: string;
  title: string;
  line: string;
}) {
  return (
    <header className="surface-head">
      <span className="label">{kicker}</span>
      {/*
       * `h2` and not `h3`. The application's own name in the command bar is the only
       * thing above a surface, so the surface title is the second level of the document
       * — and a heading level chosen to get a font size is the defect `.title` was
       * written to remove. The size is `.surface-title`'s.
       */}
      <h2 className="surface-title">{title}</h2>
      <p className="surface-line">{line}</p>
    </header>
  );
}

/**
 * One run: a command somebody typed, or a turn an agent took.
 *
 * The two are one component because in this design they are one record, told apart by
 * `actor` rather than by which list they are in. Everything a run carries is a prop and
 * three of them are required, which is where the honesty rule lives in a type signature:
 *
 * - **`state`** is the word — `running`, `failed`, `stopped`, `needs you`. There is no
 *   way to draw a run whose state is only the colour of its seam.
 * - **`gate`** is what Tervin could have done about it: *can be stopped*, *cannot be
 *   stopped*, or *not known*. All three are words, and the third is an answer rather than
 *   a gap — a run drawn with nothing in this slot would be a run claiming to have been
 *   gated by a check nobody ran.
 * - **`actor`** is a plain noun. `You`, `Claude Code`, `Codex` — never an identifier.
 *
 * `percent` is the number a program stated about itself, as the program stated it. It is
 * drawn as text and there is no track behind it, which is this product's rule about
 * progress: a fraction of a whole is a claim about when the work ends, and nothing that
 * reports into this row knows one.
 *
 * `seal` is the run's own place in the record. Absent where there is none — a run still
 * open has not been sealed — and drawn with the sentence saying what a seal is, because
 * six hex characters on a row explain nothing on their own.
 *
 * `children` is the run's detail — the explain line, the output, the diagnostics, a note.
 * It is the surface's, because none of it has a shape this component could impose: a
 * Block's output is coloured per line and a Thread turn's is a plan. It is wrapped rather
 * than passed through, for the reason at the wrapper below.
 */
export function RunRow({
  command,
  actor,
  gate,
  state,
  stateTone,
  meta,
  percent,
  seal,
  running,
  children,
}: {
  command: string;
  actor: string;
  gate: ReactNode;
  state: string;
  stateTone?: "teal" | "green" | "amber" | "red" | "muted" | "ink2";
  meta?: string;
  percent?: string;
  seal?: string;
  running?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="run-row">
      {/*
       * The seam does not animate and the reason is at `.run-seam` in `base.css`: the
       * reference build loops a stripe forever beside a running run, and a looping
       * animation is on this product's instant-reject list. `running` colours it and the
       * word beside the command says the same thing in a form that can be read.
       */}
      <span
        className={running ? "run-seam run-seam-running" : "run-seam"}
        aria-hidden="true"
      />
      <div className="run-body">
        {/* Decoration for a screen reader: it stands in for a prompt the shell drew, and
            read aloud it is the name of a character rather than a fact about the run. */}
        <span className="run-glyph" aria-hidden="true">
          ❯
        </span>
        <div className="run-head">
          <span className="run-cmd" title={command}>
            {command}
          </span>
          <span className="run-state">
            {percent ? (
              <span className="run-meta" title="The program stated this about itself">
                {percent}
              </span>
            ) : null}
            <span className={stateTone ? `run-word tone-${stateTone}` : "run-word"}>
              {state}
            </span>
            {meta ? <span className="run-meta">{meta}</span> : null}
          </span>
        </div>
        <div className="run-sub">
          <span>{actor}</span>
          <span aria-hidden="true">·</span>
          <span>{gate}</span>
          {seal ? (
            <>
              <span aria-hidden="true">·</span>
              <span title="Each run seals the one before it">seal {seal}</span>
            </>
          ) : null}
        </div>
        {/*
         * Wrapped rather than passed straight through, and the reason is at `.run-detail`
         * in `base.css`: an unplaced child of this grid is auto-placed into column one,
         * under the glyph, in the track sized to fit that one character. Drawn only when
         * there is something to draw, because an empty wrapper still takes a grid row and
         * the gap above it.
         */}
        {children ? <div className="run-detail">{children}</div> : null}
      </div>
    </div>
  );
}

