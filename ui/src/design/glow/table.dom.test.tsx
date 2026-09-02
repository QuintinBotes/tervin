/**
 * @vitest-environment jsdom
 *
 * The Table, in the two rows `Components.dc.html` draws: *Row, running* and *Row, waiting
 * on you*.
 *
 * The design sheet's caption is the specification: *48px rows, hairline separators, no
 * zebra, no cards*. Three of those are the stylesheet's and are read back from it here. The
 * fourth, no zebra, is asserted the only way a static test can: there is no rule keyed on
 * row parity anywhere in the sheet.
 *
 * **The elements are the part the design does not mention because it does not have to.** A
 * grid of `<div>`s with ARIA roles needs `role="table"`, `role="row"`, `role="cell"` and a
 * column count written by hand, and every one of those is a chance to be wrong in a way only
 * a screen reader finds. So the assertions are on the tags.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Cell, Row, Table } from "./Table";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The same two candidate roots `design/chrome.test.ts` tries, and for the same reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root. Written out here rather than imported from a
 * design test, because importing a vitest file registers its suites inside this one.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/** One rule's declarations, by exact selector. */
function rule(selector: string): string {
  const found = new RegExp(
    `(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  if (!found) throw new Error(`glow.css has no rule for \`${selector}\``);
  return found[1]!.replace(/\s+/g, " ").trim();
}

const COLUMNS = ["Agent", "State", "Elapsed"];

describe("the Glow table", () => {
  it("is_a_table_rather_than_a_grid_of_divs_with_roles_written_on_it", () => {
    const { container } = render(
      <Table columns={COLUMNS} label="Threads">
        <Row>
          <Cell>Claude Code</Cell>
        </Row>
      </Table>,
    );
    const table = container.querySelector("table.glow-table")!;
    expect(table.getAttribute("aria-label")).toBe("Threads");
    expect(table.querySelector("thead")).toBeTruthy();
    expect(table.querySelector("tbody tr.glow-row")).toBeTruthy();
    expect(table.querySelector("td.glow-cell")).toBeTruthy();
    // No hand-written roles at all: the elements carry them, which is the point.
    expect(table.querySelector("[role]")).toBeNull();
  });

  it("names_every_column_and_scopes_the_heading_to_it", () => {
    // `scope="col"` is what associates a cell with the word above it. Without it a screen
    // reader reads a row as three bare values and the reader has to remember the order.
    const { container } = render(
      <Table columns={COLUMNS} label="Threads">
        <Row>
          <Cell>x</Cell>
        </Row>
      </Table>,
    );
    const heads = [...container.querySelectorAll("th.glow-table-head")];
    expect(heads.map((th) => th.textContent)).toEqual(COLUMNS);
    expect(heads.every((th) => th.getAttribute("scope") === "col")).toBe(true);
  });

  it("wears_no_state_class_on_an_ordinary_row", () => {
    const { container } = render(
      <Table columns={COLUMNS} label="Threads">
        <Row>
          <Cell>x</Cell>
        </Row>
      </Table>,
    );
    expect(container.querySelector("tr.glow-row")!.className).toBe("glow-row");
  });

  it("tints_a_row_that_is_waiting_on_you_and_nothing_else", () => {
    // There is deliberately no running tint. A running row is the ordinary case in a fleet
    // of agents and tinting it would tint most of the table; what a reader scans for is the
    // one that has stopped and wants them.
    const { container } = render(
      <Table columns={COLUMNS} label="Threads">
        <Row state="waiting">
          <Cell>Gemini CLI</Cell>
        </Row>
      </Table>,
    );
    expect(container.querySelector("tr.glow-row.is-waiting")).toBeTruthy();
    // 4%, far under the pill's 7.8%: a pill is 20px of a card and this is the full width of
    // a panel, where the same alpha reads as a highlight somebody applied.
    expect(rule(".glow-row.is-waiting")).toContain("var(--tervin-amber) 4%");
  });

  it("sets_a_numeric_cell_in_tabular_mono_so_a_column_can_be_read_down", () => {
    const { container } = render(
      <Table columns={COLUMNS} label="Threads">
        <Row>
          <Cell>Claude Code</Cell>
          <Cell numeric>2m 14s</Cell>
        </Row>
      </Table>,
    );
    const cells = [...container.querySelectorAll("td")];
    expect(cells[0]!.className).toBe("glow-cell");
    expect(cells[1]!.className).toContain("is-numeric");
    const numeric = rule(".glow-cell.is-numeric");
    expect(numeric).toContain("font-variant-numeric: tabular-nums");
    // The chrome's mono and not the terminal's: a duration in a table is Tervin's own
    // chrome and must not change shape when somebody changes their terminal font.
    expect(numeric).toContain("font-family: var(--font-meta)");
  });

  it("makes_a_row_operable_only_where_the_caller_gave_it_something_to_do", () => {
    // A `tabindex` on every row of a hundred-row table is ninety-nine stops between the
    // reader and the next control.
    const bare = render(
      <Table columns={COLUMNS} label="Threads">
        <Row>
          <Cell>x</Cell>
        </Row>
      </Table>,
    );
    expect(bare.container.querySelector("tr.glow-row")!.getAttribute("tabindex")).toBeNull();
    cleanup();

    const onClick = vi.fn();
    const { container } = render(
      <Table columns={COLUMNS} label="Threads">
        <Row onClick={onClick}>
          <Cell>x</Cell>
        </Row>
      </Table>,
    );
    const row = container.querySelector("tr.glow-row")!;
    expect(row.getAttribute("tabindex")).toBe("0");
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("answers_return_and_space_the_way_a_real_button_would", () => {
    // A `<tr>` with a click handler answers a pointer and nothing else, so a keyboard user
    // can reach the row and cannot act on it. Both keys, because a browser gives a button
    // both and a reader who learned one will use it here.
    const onClick = vi.fn();
    const { container } = render(
      <Table columns={COLUMNS} label="Threads">
        <Row onClick={onClick}>
          <Cell>x</Cell>
        </Row>
      </Table>,
    );
    const row = container.querySelector("tr.glow-row")!;
    fireEvent.keyDown(row, { key: "Enter" });
    fireEvent.keyDown(row, { key: " " });
    expect(onClick).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(row, { key: "a" });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("draws_rows_at_the_row_height_with_a_hairline_and_no_zebra", () => {
    // Three of the design's own four words, read off the stylesheet. 48 is `--glow-row-h`,
    // which is named once and read by the table, the rail and the timeline; the separator is
    // the hairline token; and the fourth word is the absence below.
    const row = rule(".glow-row");
    expect(row).toContain("height: var(--glow-row-h)");
    expect(row).toContain("border-bottom: 1px solid var(--tervin-hairline)");

    // No zebra: no rule anywhere in the sheet is keyed on a row's parity. A striped table
    // costs a second background that every state tint then has to sit on top of, so a
    // waiting row would be two different colours depending on its index.
    expect(glowCss()).not.toMatch(/nth-child\s*\(\s*(even|odd|2n)/);
  });
});
