/**
 * @vitest-environment jsdom
 *
 * The Board as a reader meets it: three columns, the cards in them, and the absences.
 *
 * `useboard.test.ts` beside this file holds what the surface *decides*. What is asserted
 * here is what is on screen, and two of the claims are only checkable here:
 *
 * - **The bar is drawn only where somebody wrote criteria.** Decision 8, and it is guarded
 *   at the card rather than inside `Bar`, because `Bar` at `written={0}` draws the words
 *   "no acceptance criteria written" and a column of thirty of those is a column of
 *   apologies. So the claim is about the element, not about the props.
 * - **No HTML5 drag attribute is written anywhere in this folder.** `tauri.conf.json` sets
 *   `dragDropEnabled`, so the webview takes every drag itself and `dragstart`, `dragover`
 *   and `drop` never fire in the shipped window. jsdom has no drag model at all and
 *   dispatches whatever a test tells it to, so a board built on those attributes passes
 *   every mounted test in this repository and is dead in the product. A source scan is the
 *   only shape of test that can say this, which is why it is written as one.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../../lib/api";
import { COLUMNS } from "../../lib/board";
import { useWorkspace } from "../../lib/store";
import { BoardSurface } from "./BoardSurface";

/** One card, with everything the board reads and nothing it does not. */
function card(id: string, status: api.TaskStatus, over: Partial<api.Task> = {}): api.TaskCard {
  return {
    task: {
      id,
      project_root: "/repo",
      spec_id: "spec_1",
      key: `TERV-${id}`,
      title: `Task ${id}`,
      body: "What the Task asks for",
      status,
      role_id: null,
      execution_mode: "single_agent",
      isolation: "worktree",
      branch: null,
      worktree: null,
      port: null,
      thread_id: null,
      created_at: "2026-09-01T09:00:00Z",
      updated_at: "2026-09-01T09:00:00Z",
      archived_at: null,
      ...over,
    },
    criteria: [],
  };
}

/** Mount with both reads answered, settled. */
async function open(cards: api.TaskCard[], specs: api.SpecSummary[] = []) {
  vi.spyOn(api, "taskList").mockResolvedValue(cards);
  vi.spyOn(api, "specList").mockResolvedValue(specs);
  const view = render(<BoardSurface />);
  await waitFor(() => expect(view.container.querySelector('[data-testid="board-surface"]')).not.toBeNull());
  return view;
}

/** `ui/src`, found from either working directory vitest may be started in. */
function uiSrc(): string {
  for (const candidate of ["ui/src", "src"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(resolve(path, "App.tsx"))) return path;
  }
  throw new Error(`ui/src was not found from ${process.cwd()}`);
}

beforeEach(() => {
  useWorkspace.setState({ threads: {} });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the three columns", () => {
  it("draws_the_columns_the_shared_table_names_in_its_order_and_none_of_its_own", async () => {
    // `Review and approval` is the Rust string, and the design writes it "Review &
    // approval". The Rust wins: `board.transitions.test.ts` binds the mirror to
    // `status.rs`, and a reworded header here would be a second copy that can drift.
    // With a card on it: an empty board draws its own way in rather than three empty
    // columns, which is what the design asks for and what the empty-state test holds.
    await open([card("a", "backlog")]);
    const headings = screen.getAllByTestId("board-column-title").map((el) => el.textContent);
    expect(headings).toEqual(COLUMNS.map((column) => column.title));
  });

  it("counts_the_cards_it_drew_in_each_column_rather_than_the_cards_it_was_given", async () => {
    await open([
      card("a", "backlog"),
      card("b", "ready"),
      card("c", "in_progress"),
      // Drawn in no column, and so counted in none: the count pill and the column have to
      // agree, because a header saying 2 over one card is the two-lists defect in miniature.
      card("d", "done"),
    ]);
    expect(screen.getAllByTestId("board-column-count").map((el) => el.textContent)).toEqual([
      "2",
      "1",
      "0",
    ]);
  });
});

describe("the card", () => {
  it("draws_the_criteria_bar_only_where_somebody_wrote_criteria", async () => {
    const measured = card("a", "backlog");
    measured.criteria = [
      { id: "c1", task_id: "a", text: "x", test_name: null, met_at: "2026-09-01T10:00:00Z" },
      { id: "c2", task_id: "a", text: "y", test_name: null, met_at: null },
    ];
    const view = await open([measured, card("b", "backlog")]);

    const withBar = view.container.querySelector('[data-testid="board-card-a"]')!;
    const without = view.container.querySelector('[data-testid="board-card-b"]')!;
    const bar = withBar.querySelector('[role="progressbar"]')!;
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("2");
    // Neither a track nor the sentence `Bar` draws at zero: decision 8 says no criteria,
    // no bar, and the guard is here so `Bar` never sees a zero denominator.
    expect(without.querySelector('[role="progressbar"]')).toBeNull();
    expect(without.textContent).not.toContain("no acceptance criteria written");
  });

  it("says_the_status_as_a_word_and_carries_the_key_beside_the_title", async () => {
    const view = await open([card("a", "ready")]);
    const only = view.container.querySelector('[data-testid="board-card-a"]')!;
    expect(only.textContent).toContain("TERV-a");
    // "Held", because nothing promotes a Task into `ready`: a card sitting there is one
    // somebody put there by hand, which is what `status.rs` says the word has to be.
    expect(only.querySelector(".glow-pill")!.textContent).toContain("held");
  });

  it("offers_the_cards_actions_behind_one_trigger_with_the_refused_row_explained_in_the_sheet", async () => {
    const view = await open([card("a", "backlog")]);
    const trigger = view.container.querySelector<HTMLButtonElement>(
      '[data-testid="board-card-a"] .glow-kebab-trigger',
    )!;
    expect(trigger.getAttribute("aria-label")).toBe("Task actions");
    fireEvent.click(trigger);
    const sheet = view.container.querySelector('[role="menu"]')!;
    const refused = [...sheet.querySelectorAll("button")].filter((b) => b.disabled);
    expect(refused.map((b) => b.textContent)).toEqual(["Start agent run"]);
    expect(sheet.querySelector(".glow-kebab-reason")!.textContent).toContain("launch modal");
  });
});

describe("what the board says it cannot do", () => {
  it("refuses_each_column_foot_in_words_beside_it_rather_than_drawing_a_control_that_does_nothing", async () => {
    const view = await open([card("a", "backlog")]);
    const feet = [...view.container.querySelectorAll<HTMLButtonElement>('[data-testid="board-column-add"]')];
    expect(feet.map((b) => b.textContent)).toEqual(["Add spec", "Add task", "Add task"]);
    for (const foot of feet) {
      expect(foot.disabled, `${foot.textContent} is offered and cannot work`).toBe(true);
      // The reason is text beside the control and joined to it, never a `title`: a tooltip
      // is invisible without a pointer and absent on a touch device.
      expect(foot.getAttribute("title")).toBeNull();
      const reason = view.container.querySelector(`#${CSS.escape(foot.getAttribute("aria-describedby")!)}`)!;
      expect(reason.className).toContain("glow-reason");
      expect(reason.textContent!.trim().length).toBeGreaterThan(0);
    }
  });

  it("names_every_part_of_the_design_it_does_not_draw_instead_of_leaving_it_out", async () => {
    const view = await open([card("a", "backlog")]);
    const said = view.container.querySelector('[data-testid="board-absences"]')!.textContent ?? "";
    for (const absent of [
      "Cost this week, where reported",
      "Average cycle time",
      "Moving a card",
      "The role avatar",
      "The overlap badge",
      "The orchestration graph and timeline",
    ]) {
      expect(said, `${absent} is missing from the board's own list of absences`).toContain(absent);
    }
  });

  it("writes_no_html5_drag_attribute_anywhere_in_this_folder", async () => {
    // The trap this exists for: the design mockup drags with `draggable` and `onDrop`,
    // `tauri.conf.json` sets `dragDropEnabled` so the webview swallows every drag before
    // the document sees it, and jsdom dispatches whatever a test asks it to. A board built
    // that way is green here and inert in the shipped window. The gesture is task 9's, in
    // `ui/src/lib/boarddrag.ts`, and it is built on pointer events.
    const dir = resolve(uiSrc(), "surfaces/board");
    const shipped = readdirSync(dir).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));
    expect(shipped.length, "the board folder has no shipped components").toBeGreaterThan(0);
    const offenders: string[] = [];
    for (const file of shipped) {
      const text = readFileSync(resolve(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, " ");
      for (const found of text.matchAll(/\b(draggable|onDrag[A-Za-z]*|onDrop)\s*=/g)) {
        offenders.push(`${file}: ${found[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe("the two nothings a board can be", () => {
  it("points_an_empty_board_at_the_surface_that_fills_it", async () => {
    const view = await open([]);
    const empty = view.container.querySelector('[data-testid="board-empty"] .empty')!;
    expect(empty.textContent).toContain("Nothing on the board yet");
    // One route, and it is a real one: approving a plan on the Specs surface is how cards
    // arrive on this board, which is the only way in that this tree actually has.
    expect(empty.querySelectorAll("kbd")).toHaveLength(1);
    expect(view.container.querySelector('[data-testid="board-column-backlog"]')).toBeNull();
  });

  it("says_it_could_not_read_the_board_instead_of_drawing_an_empty_one", async () => {
    vi.spyOn(api, "taskList").mockRejectedValue(new Error("board.db is locked"));
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid="board-unreadable"]')).not.toBeNull(),
    );

    const empty = view.container.querySelector('[data-testid="board-unreadable"] .empty')!;
    expect(empty.textContent).toContain("The board could not be read");
    expect(empty.textContent).toContain("board.db is locked");
    expect(view.container.querySelector('[data-testid="board-empty"]')).toBeNull();
    // The way out is a control that actually re-reads, because a failed read is the one
    // absence on this surface a reader can do something about.
    expect(empty.querySelector("button")!.textContent).toBe("Read the board again");
  });
});

/** Open one card's menu. Separate from `pick` so a row can be chosen inside an `act`. */
function openMenu(view: ReturnType<typeof render>, cardId: string): void {
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>(
      `[data-testid="board-card-${cardId}"] .glow-kebab-trigger`,
    )!,
  );
}

/** Choose a row in the open menu by the words on it. */
function pick(view: ReturnType<typeof render>, label: string): void {
  const row = [...view.container.querySelectorAll<HTMLButtonElement>('[role="menu"] button')]
    .find((button) => button.textContent === label);
  expect(row, `no menu row reads "${label}"`).toBeDefined();
  fireEvent.click(row!);
}

/** Open the card's menu and choose a row by its label. */
function choose(view: ReturnType<typeof render>, cardId: string, label: string): void {
  openMenu(view, cardId);
  pick(view, label);
}

/** The kebab trigger on one card, which is where the keyboard belongs after a removal. */
function trigger(view: ReturnType<typeof render>, cardId: string): HTMLElement {
  return view.container.querySelector<HTMLElement>(
    `[data-testid="board-card-${cardId}"] .glow-kebab-trigger`,
  )!;
}

describe("deleting a card asks first", () => {
  it("names_the_task_and_what_goes_with_it_and_writes_nothing_until_it_is_answered", async () => {
    // The design says "destructive, confirm" and this product's premise is classifying
    // risk and gating what somebody is about to do, so an unconfirmed one-click cascade is
    // off-message here in a way it would not be elsewhere. The host cascades to the
    // criteria, the transitions, the verdicts and the gate requests, and there is no undo.
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
    const measured = card("a", "backlog");
    measured.criteria = [
      { id: "c1", task_id: "a", text: "x", test_name: null, met_at: null },
      { id: "c2", task_id: "a", text: "y", test_name: null, met_at: null },
    ];
    const view = await open([measured]);

    choose(view, "a", "Delete");

    const dialog = view.container.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("TERV-a");
    expect(dialog.textContent).toContain("2 acceptance criteria");
    expect(dialog.textContent).toContain("Its Ledger rows are sealed and stay.");
    // Archive is named, because a reversible path one row above the irreversible one is
    // the most useful thing this dialog can say.
    expect(dialog.textContent).toContain("Archive keeps the card");
    expect(remove, "the row deleted before anybody answered").not.toHaveBeenCalled();
  });

  it("performs_no_write_at_all_when_the_confirmation_is_declined", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
    const view = await open([card("a", "backlog")]);

    choose(view, "a", "Delete");
    fireEvent.click(
      [...view.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
        (button) => button.textContent === "Keep it",
      )!,
    );

    expect(remove).not.toHaveBeenCalled();
    expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull();
  });

  it("puts_the_accent_on_keeping_the_card_rather_than_on_destroying_it", async () => {
    // `ApprovalSheet`'s rule, and its argument: that sheet used to draw the destructive
    // treatment on the control that *stops* an action rather than on the one that lets it
    // through, and the accent now sits on the refusal. Exactly one primary per view, so
    // the primary here is the answer that writes nothing.
    const view = await open([card("a", "backlog")]);
    choose(view, "a", "Delete");

    const footer = [
      ...view.container.querySelectorAll<HTMLButtonElement>(".glow-modal-footer button"),
    ];
    const primary = footer.filter((button) => button.className.includes("is-primary"));
    expect(primary.map((button) => button.textContent)).toEqual(["Keep it"]);
    expect(view.getByTestId("board-delete-confirm").className).toContain("is-ghost");
  });

  it("deletes_only_once_the_confirmation_is_answered_yes", async () => {
    const remove = vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
    const view = await open([card("a", "backlog")]);

    choose(view, "a", "Delete");
    await act(async () => {
      fireEvent.click(view.getByTestId("board-delete-confirm"));
    });

    expect(remove).toHaveBeenCalledWith("a");
  });
});

describe("where the keyboard goes when a card is removed", () => {
  it("lands_on_the_next_cards_actions_rather_than_on_the_document_body", async () => {
    // `Kebab` closes by focusing its own trigger, and a successful removal deletes the card
    // that trigger lives on, so focus was landing on `document.body` with two other cards
    // still on screen. `document.body` is the far end of the tab order from where the
    // reader was.
    vi.spyOn(api, "taskArchive").mockResolvedValue(card("a", "backlog"));
    const list = vi
      .spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "backlog"), card("c", "backlog")])
      .mockResolvedValue([card("b", "backlog"), card("c", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull());

    openMenu(view, "a");
    await act(async () => {
      pick(view, "Archive");
    });

    expect(list).toHaveBeenCalledTimes(2);
    expect(view.container.querySelector('[data-testid="board-card-a"]')).toBeNull();
    expect(document.activeElement).toBe(trigger(view, "b"));
  });

  it("lands_on_the_card_before_it_when_the_one_that_went_was_last", async () => {
    vi.spyOn(api, "taskArchive").mockResolvedValue(card("b", "backlog"));
    vi.spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "backlog")])
      .mockResolvedValue([card("a", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-card-b"]')).not.toBeNull());

    openMenu(view, "b");
    await act(async () => {
      pick(view, "Archive");
    });

    expect(document.activeElement).toBe(trigger(view, "a"));
  });

  it("lands_on_the_boards_own_heading_when_the_card_that_went_was_the_only_one", async () => {
    // The empty-board fallback. There is no neighbour and no menu to return to, and the
    // heading is focusable for exactly this: a holder rather than a stop, so Tab still
    // walks from it into the first real control.
    vi.spyOn(api, "taskArchive").mockResolvedValue(card("a", "backlog"));
    vi.spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog")])
      .mockResolvedValue([]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() => expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull());

    openMenu(view, "a");
    await act(async () => {
      pick(view, "Archive");
    });

    expect(view.container.querySelector('[data-testid="board-empty"]')).not.toBeNull();
    expect(document.activeElement).toBe(view.getByTestId("board-heading"));
  });
});
