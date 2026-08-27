/**
 * The six components every Tervin surface is built out of.
 *
 * The redesign reorganises the whole application around one primitive — **the run** — and
 * gives the eight surfaces one shape: a header, a row of filter chips, then either a
 * table of records or a list of runs, with a notice strip above the footer saying what the
 * last consequential action wrote. Before this file each surface drew its own version of
 * all five, which is how the product ended up with six surface titles at four weights and
 * five row paddings on two scales.
 *
 * The geometry is in `design/base.css`, next to the argument for each number, and
 * `docs/COMPONENTS.md` prints the table. What is here is the markup and the small number
 * of rules that are about *behaviour* rather than about pixels — and those are the reason
 * this is a component layer at all rather than a stylesheet:
 *
 * - **A truncating cell always carries the whole of itself.** `Cell` writes `title` from
 *   the same string it renders, so the half an ellipsis threw away is somewhere. Written
 *   per column it was written on some of them.
 * - **A state is a word.** `RunRow` requires `state`; there is no arrangement of props
 *   that draws a run whose state is only a colour.
 * - **A control that does nothing is not drawn as a control.** `DataRow` is a `<button>`
 *   when it acts and a `<div>` when it does not, and `NoticeStrip` requires the handler
 *   that dismisses it.
 * - **No progress bar, and no denominator invented to draw one.** `RunRow` takes
 *   `percent` as the string a program stated about itself and renders it as text.
 *
 * ## What these components cannot say
 *
 * `DataTable` draws a CSS grid and claims no table semantics. `role="table"` over rows
 * that are buttons is a claim the markup does not support — a row would have to stop
 * being a button to be a row — so the column headers are associated with their cells
 * visually and by column order and by nothing a screen reader can follow. That is a real
 * limitation of this component rather than an oversight, and the honest fix is a `<table>`
 * with `<th>`, which cannot hold a sticky header over a grid whose template the surface
 * chooses. It is written down here so the next person does not add the roles and believe
 * the problem solved.
 */

import type { CSSProperties, ReactNode } from "react";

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
 * One filter chip.
 *
 * `selected` is written to `aria-pressed` as well as drawn, so the state is readable by
 * something that cannot see the fill — a toggle rather than the `aria-selected` the nav
 * and the dock use, for the reason at `.filter-chip` in `base.css`: those mark where you
 * are among places, and this changes what the list beside it shows.
 *
 * `why` is the optional sentence a chip carries when its label is a term rather than a
 * word — "Couldn't stop" is a filter over a fact that takes a sentence to state, and the
 * label cannot hold it.
 *
 * A chip that would match nothing is still drawn and still pressable: an empty result is
 * a fact about the list, and a filter that disappeared when it had no matches would make
 * the row of chips change shape as the data does.
 */
export function FilterChip({
  label,
  selected,
  onSelect,
  why,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  why?: string;
}) {
  return (
    <button
      type="button"
      className="filter-chip"
      aria-pressed={selected}
      title={why}
      onClick={onSelect}
    >
      {label}
    </button>
  );
}

/**
 * The table: a sticky header over grid rows.
 *
 * `columns` is a `grid-template-columns` value, written once and read by the header and
 * every row through `--data-columns`. Two copies of that template is the drift this
 * component exists to prevent: a column added to the header and not to the row shifts
 * every cell in the table by one and nothing anywhere fails.
 *
 * A header label may carry `why`, which becomes its `title`. The Ledger's `Stoppable`
 * column is the case: the word is the column's name and the sentence explaining what
 * Tervin means by it does not fit in a 10.5px header cell.
 */
export function DataTable({
  columns,
  labels,
  children,
}: {
  columns: string;
  labels: readonly { label: string; why?: string }[];
  /**
   * Optional, because a table with no rows is a real state and not a mistake. It draws
   * its header and stops; what is missing and what to do about it are facts about the
   * surface rather than about a table, so the empty state belongs beside this rather
   * than inside it.
   */
  children?: ReactNode;
}) {
  return (
    <div
      className="data-table"
      style={
        {
          // React's `CSSProperties` has a key per CSS property and no room for a custom
          // one, so the cast is what an inline custom property costs. It is on the whole
          // object because a per-key cast is not expressible; `TerminalPane` pays the
          // same one for `--tervin-font-mono`.
          "--data-columns": columns,
        } as CSSProperties
      }
    >
      <div className="data-head">
        {labels.map(({ label, why }) => (
          <span key={label} title={why}>
            {label}
          </span>
        ))}
      </div>
      {children}
    </div>
  );
}

/**
 * One row of a table.
 *
 * A `<button>` when `onSelect` is given and a `<div>` when it is not. A row drawn as a
 * control that answers no press is the defect the sweep before this redesign spent six
 * edits removing: the pointer changes, the row lifts under the hover rule, and nothing
 * happens. `title` on the button says what the press writes, because "clicking a row
 * fills the prompt" is not a thing a row can be looked at and known to do.
 */
export function DataRow({
  children,
  onSelect,
  does,
}: {
  children: ReactNode;
  onSelect?: () => void;
  does?: string;
}) {
  if (!onSelect) return <div className="data-row">{children}</div>;
  return (
    <button type="button" className="data-row" title={does} onClick={onSelect}>
      {children}
    </button>
  );
}

/**
 * One cell, with the whole of its content in reach when the column clips it.
 *
 * The `title` is the rendered string unless the call site names a different one — a
 * `Stoppable` cell reads `no` and its tooltip is the reason, which is not the same string.
 * It is written on every cell rather than only on the ones that clip, because CSS is what
 * decides whether a cell clips and no call site can know: the alternative is a tooltip on
 * the cells somebody guessed would be long. `docs/INDICATION.md` §5 records that a tooltip
 * may never open in the shipped webview, so this is the second copy of a string and never
 * the only one — a cell whose whole content matters is a cell that gets its own column.
 *
 * `numeric` adds the tabular figures a column of numbers needs so the digits line up down
 * it and a value updating in place does not move the ones beside it.
 */
export function Cell({
  text,
  why,
  numeric,
  className,
}: {
  text: string;
  why?: string;
  numeric?: boolean;
  className?: string;
}) {
  const classes = ["data-cell"];
  if (numeric) classes.push("tabular");
  if (className) classes.push(className);
  return (
    <span className={classes.join(" ")} title={why ?? text}>
      {text}
    </span>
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

/**
 * The notice strip: what the last consequential action wrote.
 *
 * One line, above the footer, until it is dismissed or replaced. It does not stack and it
 * does not time out — a sentence naming something that just happened to a repository is
 * not a sentence the product gets to decide you have finished reading.
 *
 * `onDismiss` is required because the ✕ is drawn unconditionally, and a dismiss control
 * that answers no press is the exact defect this codebase spent a sweep removing. The
 * label says what the press does rather than naming the glyph.
 */
export function NoticeStrip({ notice, onDismiss }: { notice: string; onDismiss: () => void }) {
  return (
    <div className="notice-strip" role="status">
      <span className="grow">{notice}</span>
      <button
        type="button"
        className="notice-dismiss"
        aria-label="Dismiss this notice"
        onClick={onDismiss}
      >
        ✕
      </button>
    </div>
  );
}
