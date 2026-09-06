/**
 * A table, drawn as one: `<table>`, `<tr>`, `<td>`, and no `<div role="row">` anywhere.
 *
 * The design's own sentence for this section is *48px rows, hairline separators, no zebra,
 * no cards*, and the elements are the part it does not mention because it does not have to.
 * A grid of `<div>`s with ARIA roles on it is the shape this arrives as when a component
 * starts from the layout instead of from the content: it needs `role="table"`,
 * `role="row"`, `role="cell"` and a column count written by hand, and every one of those is
 * a chance to be wrong in a way only a screen reader finds. Real table elements carry all
 * of it for free, including the thing hand-rolled ones almost always miss, which is the
 * association between a cell and the header above it.
 *
 * **No zebra, and it is a decision rather than an omission.** Alternating fills make a row
 * traceable across a wide table, and they cost a second background colour that every state
 * tint then has to sit on top of: a waiting row at 4% amber over a striped row is two
 * different colours depending on whether its index is even. The hairline does the tracing
 * with no colour at all, which leaves the tint free to mean one thing.
 *
 * **The waiting tint is 4%, far under the pill's 7.8%.** A pill is 20px of a card; a row is
 * the full width of a panel, and the same alpha across that area reads as a highlight
 * somebody applied rather than as a state. The word is still in the row, in the pill at its
 * right, which is what actually carries the fact.
 */

import type { ReactNode } from "react";

export interface TableProps {
  /**
   * The column headings, in order.
   *
   * Required and not optional: a table with no header row is a list of tuples, and a cell
   * whose column nobody named is one a screen reader reads out as a bare value.
   */
  columns: string[];
  children: ReactNode;
  /** What the table is, for a reader who cannot see the heading above it. */
  label: string;
  /**
   * `table-layout: fixed`, for a table whose columns must not resize as rows arrive.
   *
   * The default is the browser's automatic layout, which sizes a column to its widest cell
   * and is right for a table read once. It is wrong for one whose rows arrive over time: a
   * file list that reflows every column the moment a longer path is added is a list the eye
   * loses its place in, and a reader scanning down one column watches it move under them.
   *
   * A prop rather than a rule a surface writes. `base.css` carried
   * `.review-file-scroll .glow-table { table-layout: fixed }`, which is a surface
   * stylesheet reaching into a library class: the decision is about the *table*, the
   * library owns the table, and a rule written from outside is one no reader of this file
   * would find. Phase 2c's retirement task moved it here.
   */
  layout?: "fixed";
  /**
   * The element id, for a table a disclosure control names in its `aria-controls`.
   *
   * `Button`'s `expanded` and `controls` arrive together, so a disclosure over a table has
   * to be able to name it. Optional, because most tables are not behind a disclosure and an
   * id nobody references is a value with no reader.
   */
  id?: string;
}

export function Table({ columns, children, label, layout, id }: TableProps) {
  return (
    <table
      id={id}
      className={`glow-table${layout === "fixed" ? " is-fixed" : ""}`}
      aria-label={label}
    >
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} className="glow-table-head" scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

export interface RowProps {
  /**
   * `waiting` tints the row amber. There is deliberately no `running` tint.
   *
   * A running row is the ordinary case in a fleet of agents and tinting it would tint most
   * of the table; what a reader is scanning for is the row that has stopped and wants them.
   */
  state?: "idle" | "waiting";
  /** Selection is a fact separate from the row's activity state. */
  selected?: boolean;
  /** The full path when the cells have to truncate it. */
  title?: string;
  onClick?: () => void;
  children: ReactNode;
}

export function Row({ state = "idle", selected, title, onClick, children }: RowProps) {
  return (
    <tr
      className={`glow-row${state === "idle" ? "" : ` is-${state}`}`}
      aria-selected={selected}
      title={title}
      // Only where the caller gave it something to do. A `tabindex` on every row of a
      // hundred-row table is ninety-nine stops between the reader and the next control.
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (event) => {
              // Return and Space, which is what a browser gives a real button and what a
              // `<tr>` with a click handler gives nobody.
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              onClick();
            }
          : undefined
      }
    >
      {children}
    </tr>
  );
}

export interface CellProps {
  /**
   * `numeric` sets the chrome's mono with tabular figures and aligns right.
   *
   * A column of costs that does not line up is a column nobody can compare down, and
   * proportional digits in a duration make `2m 14s` and `2m 41s` different widths.
   */
  numeric?: boolean;
  children: ReactNode;
}

export function Cell({ numeric, children }: CellProps) {
  return <td className={`glow-cell${numeric ? " is-numeric" : ""}`}>{children}</td>;
}
