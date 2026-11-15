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
 * - **No HTML5 drag attribute is written in the board or its gesture module.**
 *   `dragDropEnabled` prevents HTML5 `dragover` reaching the shipped window's document.
 *   jsdom has no drag model at all and
 *   dispatches whatever a test tells it to, so a board built on those attributes passes
 *   every mounted test in this repository and is dead in the product. A source scan is the
 *   only shape of test that can say this, which is why it is written as one.
 *
 * Green pointer paths here are evidence about arithmetic and the callback contract only,
 * including the IPC requests the reader makes. They do not observe a product drag, real
 * pointer capture, or how these styles paint in WebKit.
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
  // Zustand copies action functions into its next snapshot, which can retain a spy
  // after its original snapshot was restored. Count only this test's notifications.
  vi.clearAllMocks();
  useWorkspace.setState({ threads: {}, boardView: "tasks" });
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

  it("offers_the_cards_actions_with_start_agent_run_available", async () => {
    const view = await open([card("a", "backlog")]);
    const trigger = view.container.querySelector<HTMLButtonElement>(
      '[data-testid="board-card-a"] .glow-kebab-trigger',
    )!;
    expect(trigger.getAttribute("aria-label")).toBe("Task actions");
    fireEvent.click(trigger);
    const sheet = view.container.querySelector('[role="menu"]')!;
    const refused = [...sheet.querySelectorAll("button")].filter((b) => b.disabled);
    expect(refused).toEqual([]);
    expect(sheet.textContent).toContain("Start agent run");
  });
});

describe("what the board says it cannot do", () => {
  it("opens_the_verdict_bar_and_explains_the_two_unbuilt_creation_controls", async () => {
    const view = await open([card("a", "backlog")]);
    const feet = [...view.container.querySelectorAll<HTMLButtonElement>('[data-testid="board-column-add"]')];
    expect(feet.map((b) => b.textContent)).toEqual(["Add spec", "Add task", "Open verdict bar"]);
    expect(feet[2]!.disabled).toBe(false);
    fireEvent.click(feet[2]!);
    expect(useWorkspace.getState().surface).toBe("review");
    for (const foot of feet.slice(0, 2)) {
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
      "The role avatar",
      "The overlap badge",
      "The orchestration graph and timeline",
    ]) {
      expect(said, `${absent} is missing from the board's own list of absences`).toContain(absent);
    }
    expect(said).not.toContain("Moving a card");
  });

  it("writes_no_html5_drag_attribute_in_the_board_or_its_gesture_module", async () => {
    // The trap this exists for: the design mockup drags with `draggable` and `onDrop`,
    // `tauri.conf.json` sets `dragDropEnabled` so the webview swallows every drag before
    // the document sees it, and jsdom dispatches whatever a test asks it to. A board built
    // that way is green here and inert in the shipped window. The gesture is task 9's, in
    // `ui/src/lib/boarddrag.ts`, and it is built on pointer events.
    const dir = resolve(uiSrc(), "surfaces/board");
    const shipped = readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
      .map((f) => resolve(dir, f));
    expect(shipped.length, "the board folder has no shipped components").toBeGreaterThan(0);
    shipped.push(resolve(uiSrc(), "lib/boarddrag.ts"));
    const offenders: string[] = [];
    for (const file of shipped) {
      const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
      // Callback properties named onDrop are valid. Native attributes, listeners and
      // dataTransfer are not; inspect the call spelling as well as JSX assignments.
      for (const found of text.matchAll(/\b(draggable)\b|\b(onDrag[A-Za-z]*|onDrop)\s*=|\b(dataTransfer)\b|\b(?:addEventListener|setAttribute)\s*\(\s*["'](drag\w*|drop)["']/gi)) {
        offenders.push(`${file}: ${found.slice(1).find(Boolean)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

/** Fixed boxes expose arithmetic; jsdom supplies no layout measurement of its own. */
function dragBoxes() {
  for (const [index, column] of screen.getAllByTestId(/^board-column-(backlog|in_progress|review)$/).entries()) {
    column.getBoundingClientRect = () => new DOMRect(index * 100, 0, 100, 200);
  }
}

function boardPointer(type: string, x: number, target: Element | Window = window, pointerId = 1, options: PointerEventInit = {}) {
  fireEvent(target, new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId, button: 0, isPrimary: true, clientX: x, clientY: 50, ...options,
  }));
}

describe("the board reads the pointer gesture", () => {
  for (const [press, button, isPrimary] of [["middle_button", 1, true], ["right_button", 2, true], ["secondary_pointer", 0, false]] as const) {
    it(`${press}_cannot_pick_up_a_board_card`, async () => {
      const move = vi.spyOn(api, "taskMove");
      await open([card("a", "in_progress")]);
      dragBoxes();
      const wrapper = screen.getByTestId("board-card-a");
      boardPointer("pointerdown", 150, wrapper.querySelector(".glow-card")!, 1, { button, isPrimary });
      boardPointer("pointermove", 50);
      expect(wrapper.hasAttribute("data-dragging"), `${press} must not start pickup`).toBe(false);
      boardPointer("pointerup", 50);
      expect(move).not.toHaveBeenCalled();
    });
  }

  it("the_drag_styles_use_the_design_numbers_only_under_the_live_targets", () => {
    const css = readFileSync(resolve(uiSrc(), "surfaces/board/board.css"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ");
    const rules = new Map([...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector!.trim(), body!]));
    for (const selector of [".board-card", '.board-card[data-dragging="true"]', ".board-column", '.board-column[data-drop-hot="true"]', ".board-drop-refusal"]) {
      expect(rules.has(selector), `Board drag stylesheet must declare ${selector}`).toBe(true);
    }
    expect(rules.get(".board-card")).toContain("cursor: grab");
    expect(rules.get(".board-card")).toContain("touch-action: none");
    expect(rules.get('.board-card[data-dragging="true"]')).toContain("opacity: 0.45;");
    expect(rules.get('.board-card[data-dragging="true"]')).not.toMatch(/\b(transform|position)\s*:/);
    const hot = rules.get('.board-column[data-drop-hot="true"]');
    expect(hot).toContain("background-color: color-mix(in srgb, var(--tervin-accent) 6%, transparent)");
    expect(hot).toContain("box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--tervin-accent) 50%, transparent)");
    expect(rules.get(".board-column")).not.toMatch(/(?:^|;)\s*(?:background-color|box-shadow)\s*:/);
    expect(rules.get(".board-column")).toContain("background-color 160ms var(--ease), box-shadow 160ms var(--ease)");
    expect(rules.get(".board-drop-refusal")).toContain("font-size: var(--text-meta)");
    expect(rules.get(".board-drop-refusal")).toContain("color: var(--tervin-muted)");
  });

  it("card_text_remains_selectable_at_rest_and_selection_is_suppressed_only_during_pickup", () => {
    const css = readFileSync(resolve(uiSrc(), "surfaces/board/board.css"), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, " ");
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const suppressors = rules.filter(([, , body]) => /user-select\s*:\s*none/.test(body!));
    expect(suppressors.map(([, selector]) => selector!.trim()), "only the picked-up card may suppress copying")
      .toEqual(['.board-card[data-dragging="true"]']);
    expect(suppressors[0]![2], "WebKit needs the same live selection guard").toContain("-webkit-user-select: none");
  });

  it("pickup_uses_reserved_refusal_space_so_the_new_header_text_cannot_move_cards", async () => {
    await open([card("a", "backlog"), card("b", "in_progress"), card("c", "in_review")]);
    dragBoxes();
    const reservations = screen.getByTestId("board-columns").querySelectorAll(".board-drop-refusal-space > [aria-hidden]");
    expect(reservations, "each possible refusal needs space before any pickup").toHaveLength(3);
    const before = [...reservations].map((node) => ({ node, text: node.textContent }));
    boardPointer("pointerdown", 50, screen.getByTestId("board-card-a").querySelector(".glow-card")!);
    boardPointer("pointermove", 60);
    for (const { node, text } of before) {
      expect(node.isConnected, "the reservation must survive pickup").toBe(true);
      expect(node.textContent, "a shorter refusal must not shrink the reserved height").toBe(text);
      if (node.closest("[data-column-id]")?.getAttribute("data-column-id") === "review") {
        expect(node.parentElement!.querySelector("[data-drop-refusal]"), "the refusal must use the existing reservation").not.toBeNull();
      }
    }
    // jsdom has no layout. This holds the DOM/CSS contract, not a measured card position:
    // the placeholder sizes the slot; the changing sentence cannot participate in flow.
    const css = readFileSync(resolve(uiSrc(), "surfaces/board/board.css"), "utf8");
    const rule = css.match(/\.board-drop-refusal-space > \[data-drop-refusal\]\s*\{([^}]*)\}/)?.[1];
    expect(rule, "the changing refusal must have a rule that removes it from layout").toBeDefined();
    expect(rule).toContain("position: absolute");
    expect(rule).toContain("inset: 0");
    boardPointer("pointerup", 350);
  });

  it("a_drag_from_the_focusable_child_moves_into_an_empty_backlog_using_its_drop_status", async () => {
    const moved = card("a", "ready_for_agent");
    const move = vi.spyOn(api, "taskMove").mockImplementation(async () => {
      vi.mocked(api.taskList).mockResolvedValue([moved]);
      return moved;
    });
    await open([card("a", "in_progress")]);
    dragBoxes();
    const backlog = screen.getByTestId("board-column-backlog");
    expect(backlog.querySelector("[data-task-id]"), "the target must have no card").toBeNull();
    const source = screen.getByTestId("board-card-a").querySelector<HTMLElement>(".glow-card")!;
    source.focus();
    expect(source.hasAttribute("data-task-id"), "the focused node must not own the task id").toBe(false);
    boardPointer("pointerdown", 150, source);
    boardPointer("pointermove", 50);
    boardPointer("pointerup", 50);
    await waitFor(() => expect(move).toHaveBeenCalledExactlyOnceWith("a", "ready_for_agent"));
    await waitFor(() => expect(backlog.querySelector('[data-task-id="a"]')).not.toBeNull());
  });

  for (const [index, column] of COLUMNS.entries()) {
    for (const status of column.statuses) {
      it(`${status}_returning_to_its_column_is_a_silent_noop_without_a_write_or_refusal`, async () => {
        const move = vi.spyOn(api, "taskMove");
        const notice = vi.spyOn(useWorkspace.getState(), "pushNotice");
        await open([card("a", status)]);
        dragBoxes();
        const wrapper = screen.getByTestId("board-card-a");
        const source = screen.getByTestId(`board-column-${column.id}`);
        boardPointer("pointerdown", index * 100 + 50, wrapper.querySelector(".glow-card")!);
        boardPointer("pointermove", index * 100 + 60);
        expect(source.dataset.dropHot, "the source column must accept its own card").toBe("true");
        expect(source.querySelector("[data-drop-refusal]")).toBeNull();
        boardPointer("pointerup", index * 100 + 60);
        expect(move, "a same-column drop must not rewrite even a different dropStatus").not.toHaveBeenCalled();
        expect(notice, "a no-op owes no refusal").not.toHaveBeenCalled();
        expect(wrapper.dataset.taskStatus).toBe(status);
      });
    }
  }

  it("pickup_closes_open_menus_dims_in_place_and_keeps_the_card_interactive", async () => {
    await open([card("a", "in_progress"), card("b", "backlog")]);
    dragBoxes();
    const wrapper = screen.getByTestId("board-card-a");
    const source = wrapper.querySelector<HTMLElement>(".glow-card")!;
    const trigger = screen.getByTestId("board-card-b").querySelector<HTMLElement>(".glow-kebab-trigger")!;
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByRole("menu").contains(document.activeElement), "the open menu must own focus before pickup").toBe(true);
    boardPointer("pointerdown", 150, source);
    boardPointer("pointermove", 153);
    expect(wrapper.hasAttribute("data-dragging")).toBe(false);
    expect(screen.queryByRole("menu")).not.toBeNull();
    boardPointer("pointermove", 50);
    expect(wrapper.dataset.dragging).toBe("true");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement, "closing the focused menu must return focus to its surviving trigger").toBe(trigger);
    expect(source.tabIndex).toBe(0);
    expect(source.getAttribute("aria-disabled")).toBeNull();
    expect(wrapper.querySelector(".glow-kebab-trigger")).not.toBeNull();
    expect(wrapper.closest("[data-column-id]")!.getAttribute("data-column-id")).toBe("in_progress");
    expect(screen.getByTestId("board-column-backlog").dataset.dropHot).toBe("true");
    boardPointer("pointermove", 350);
    expect(document.querySelector("[data-drop-hot]")).toBeNull();
    boardPointer("pointerup", 350);
    expect(wrapper.hasAttribute("data-dragging")).toBe(false);
  });

  for (const focusOn of ["card", "closed trigger"] as const) {
    it(`pickup_preserves_focus_on_a_${focusOn.replace(" ", "_")}_outside_the_open_menu`, async () => {
      await open([card("a", "in_progress"), card("b", "backlog"), card("c", "backlog")]);
      dragBoxes();
      fireEvent.click(screen.getByTestId("board-card-b").querySelector("button")!);
      const source = screen.getByTestId("board-card-a").querySelector<HTMLElement>(".glow-card")!;
      const focused = focusOn === "card" ? source
        : screen.getByTestId("board-card-c").querySelector<HTMLElement>(".glow-kebab-trigger")!;
      boardPointer("pointerdown", 150, source);
      focused.focus();
      expect(document.activeElement).toBe(focused);
      boardPointer("pointermove", 50);
      expect(screen.queryByRole("menu")).toBeNull();
      expect(document.activeElement, "closing another menu must preserve the focus already outside it").toBe(focused);
      expect(focused.isConnected, "pickup must not remount a closed trigger").toBe(true);
      boardPointer("pointerup", 350);
    });
  }

  it("an_illegal_column_says_why_and_names_only_columns_with_a_legal_drop_and_a_current_capability", async () => {
    const move = vi.spyOn(api, "taskMove");
    const notice = vi.spyOn(useWorkspace.getState(), "pushNotice");
    await open([card("a", "backlog")]);
    dragBoxes();
    boardPointer("pointerdown", 50, screen.getByTestId("board-card-a").querySelector(".glow-card")!);
    boardPointer("pointermove", 250);
    const review = screen.getByTestId("board-column-review");
    expect(review.querySelector("[data-drop-refusal]")?.textContent).toBe("work nobody has started has nothing to review");
    expect(review.hasAttribute("data-drop-hot")).toBe(false);
    boardPointer("pointerup", 250);
    expect(move).not.toHaveBeenCalled();
    expect(notice).toHaveBeenCalledWith(
      "Cannot drop into Review and approval: work nobody has started has nothing to review. " +
      "You can drop this card into: Backlog, In progress.",
    );
  });

  it("dropping_in_progress_into_review_calls_the_host_to_create_the_pr_gate", async () => {
    const move = vi.spyOn(api, "taskMove").mockResolvedValue(card("a", "in_review"));
    await open([card("a", "in_progress")]);
    dragBoxes();
    const column = screen.getByTestId("board-column-review");
    boardPointer("pointerdown", 150, screen.getByTestId("board-card-a").querySelector(".glow-card")!);
    boardPointer("pointermove", 160);
    boardPointer("pointermove", 250);
    expect(column.hasAttribute("data-drop-hot")).toBe(true);
    boardPointer("pointerup", 250);
    await waitFor(() => expect(move).toHaveBeenCalledWith("a", "in_review"));
  });

  it("a_kebab_pointerdown_never_picks_up_its_card", async () => {
    const move = vi.spyOn(api, "taskMove");
    await open([card("a", "in_progress")]);
    dragBoxes();
    const wrapper = screen.getByTestId("board-card-a");
    const glyph = wrapper.querySelector(".glow-kebab-trigger")!.firstElementChild;
    expect(glyph, "the kebab test must press a child of the button").not.toBeNull();
    boardPointer("pointerdown", 150, glyph!);
    boardPointer("pointermove", 50);
    expect(wrapper.hasAttribute("data-dragging")).toBe(false);
    boardPointer("pointerup", 50);
    expect(move).not.toHaveBeenCalled();
  });

  it("unmount_cancels_the_drag_before_a_late_release_can_write", async () => {
    const move = vi.spyOn(api, "taskMove");
    const view = await open([card("a", "in_progress")]);
    dragBoxes();
    boardPointer("pointerdown", 150, screen.getByTestId("board-card-a").querySelector(".glow-card")!);
    boardPointer("pointermove", 50);
    view.unmount();
    boardPointer("pointerup", 50);
    expect(move).not.toHaveBeenCalled();
  });

  it("a_status_refresh_cancels_the_held_card_before_release", async () => {
    const move = vi.spyOn(api, "taskMove");
    await open([card("a", "in_progress"), card("b", "backlog")]);
    dragBoxes();
    const wrapper = screen.getByTestId("board-card-a");
    // A second card's menu can request a refresh while this press is still a click.
    const copy = vi.spyOn(api, "taskCreate").mockResolvedValue(card("copy", "backlog"));
    fireEvent.click(screen.getByTestId("board-card-b").querySelector("button")!);
    vi.mocked(api.taskList).mockResolvedValue([card("a", "blocked"), card("b", "backlog")]);
    boardPointer("pointerdown", 150, wrapper.querySelector(".glow-card")!);
    fireEvent.click(screen.getByRole("menuitem", { name: "Duplicate" }));
    await waitFor(() => expect(copy).toHaveBeenCalled());
    await waitFor(() => expect(wrapper.dataset.taskStatus).toBe("blocked"));
    boardPointer("pointermove", 50);
    boardPointer("pointerup", 50);
    expect(move).not.toHaveBeenCalled();
  });
});

describe("the two nothings a board can be", () => {
  it("points_an_empty_board_at_the_surface_that_fills_it", async () => {
    const view = await open([]);
    const empty = view.container.querySelector('[data-testid="board-empty"] .empty')!;
    expect(empty.textContent).toContain("Nothing on the board yet");
    // One route, and it is a real one: approving a plan under Specs is how cards arrive
    // on this board, which is the only way in that this tree actually has. A control and
    // not a chord since spec 048 made Specs a view of this surface, with no action of its
    // own for a chord to be bound to.
    const routes = empty.querySelectorAll("button");
    expect(routes).toHaveLength(1);
    fireEvent.click(routes[0]!);
    expect(useWorkspace.getState().boardView).toBe("specs");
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

/**
 * A promise somebody else resolves, so an ordering can be forced rather than raced.
 *
 * Every test below is about what happens *between* two awaits, and a test that relied on
 * timing would pass for the wrong reason on a slow machine and fail for no reason on a
 * fast one. Holding the write open makes the window a place the test stands in.
 */
function held<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe("focus when a removal and a dialog overlap", () => {
  it("does_not_move_the_keyboard_behind_an_open_confirmation", async () => {
    // Forced, not raced: A's archive is held open, C's confirmation is opened while it is
    // in flight, and only then is the archive allowed to finish. Without the deferral the
    // effect focuses B, which is *behind* the modal, where Tab containment does not stop
    // the other keys reaching it.
    const gate = held<api.TaskCard>();
    vi.spyOn(api, "taskArchive").mockReturnValue(gate.promise);
    vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
    vi.spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "backlog"), card("c", "backlog")])
      .mockResolvedValue([card("b", "backlog"), card("c", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull(),
    );

    openMenu(view, "a");
    pick(view, "Archive");
    // The archive is in flight. Now open C's confirmation.
    choose(view, "c", "Delete");
    expect(view.container.querySelector('[role="dialog"]')).not.toBeNull();

    await act(async () => {
      gate.resolve(card("a", "backlog"));
      await gate.promise;
    });

    // A is gone, the dialog is still up, and the keyboard has not been sent to a control
    // behind it.
    expect(view.container.querySelector('[data-testid="board-card-a"]')).toBeNull();
    expect(view.container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.activeElement).not.toBe(trigger(view, "b"));

    // Cancelling gives the request its turn, re-resolved against the board as it is now.
    await act(async () => {
      fireEvent.click(
        [...view.container.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
          (button) => button.textContent === "Keep it",
        )!,
      );
    });
    expect(document.activeElement).toBe(trigger(view, "b"));

    // **And it still has it once the dialog has finished leaving.** `Modal` returns the
    // keyboard to `returnFocusTo` when its exit animation ends, which is well after this
    // surface moved focus, so a return target left standing takes the keyboard back off the
    // card this surface had just chosen. Waiting for the dialog to leave the tree is waiting
    // for exactly that timer rather than for a duration guessed here.
    await waitFor(() =>
      expect(view.container.querySelector('[role="dialog"]')).toBeNull(),
    );
    expect(document.activeElement).toBe(trigger(view, "b"));
  });

  it("moves_the_keyboard_nowhere_when_the_project_left_while_the_removal_was_in_flight", async () => {
    // The last instance of the class, and the one that only shows after the write. The
    // archive succeeded against the project that was open when it started; by the time the
    // refresh lands the board has been cleared by a switch, so the neighbour chosen before
    // the write names nothing and the fallbacks reach the heading of a board nobody is
    // looking at. Forced by announcing the switch while the write is held open.
    // **The removal's own read has to be allowed to finish**, which is the whole shape of
    // this one: `removeThen` awaits it before it moves the keyboard, so a fixture that
    // simply hangs the board never reaches the line under test and passes whether the guard
    // is there or not. The switch is announced while that read is in flight and the read is
    // then released, which is the only ordering in which the guard has anything to decide.
    const archived = held<api.TaskCard>();
    const afterArchive = held<api.TaskCard[]>();
    let reads = 0;
    vi.spyOn(api, "taskArchive").mockReturnValue(archived.promise);
    vi.spyOn(api, "taskList").mockImplementation(() => {
      reads += 1;
      if (reads === 1) return Promise.resolve([card("a", "backlog"), card("b", "backlog")]);
      if (reads === 2) return afterArchive.promise;
      return Promise.resolve([]);
    });
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull(),
    );

    openMenu(view, "a");
    pick(view, "Archive");
    // The write lands, and `removeThen` is now waiting on its refresh.
    await act(async () => {
      archived.resolve(card("a", "backlog"));
      await archived.promise;
    });
    expect(reads, "the removal never got as far as reading the board again").toBe(2);

    // The project leaves while that refresh is out.
    await act(async () => {
      useWorkspace.getState().beginProjectSwitch();
    });
    expect(
      view.container.querySelector('[data-testid="board-card-b"]'),
      "the fixture stopped clearing the board, so there is nothing for focus to miss",
    ).toBeNull();

    // And now the refresh answers, which is where the keyboard would have been moved.
    await act(async () => {
      afterArchive.resolve([card("b", "backlog")]);
      await afterArchive.promise;
    });

    expect(document.activeElement).toBe(document.body);
    expect(document.activeElement).not.toBe(view.getByTestId("board-heading"));
  });

  it("chooses_another_survivor_when_the_card_it_wanted_has_gone_too", async () => {
    // The neighbour is chosen before the write and the board is read after it, so the
    // request can name a card that the refresh no longer holds: a second window archived it
    // in between, or a second removal here was already in flight. A request that named B and
    // was consumed when B was missing left the keyboard on `document.body` with C still on
    // screen, which is the same shape as the project snapshot: a value computed before an
    // await and trusted after it.
    //
    // Forced by the refresh rather than by racing two archives, and the difference matters:
    // two archives resolve in an order the last writer wins, so the surviving request named
    // a card that was still there and the fallback was never reached. The first version of
    // this test passed for exactly that wrong reason.
    const gate = held<api.TaskCard>();
    vi.spyOn(api, "taskArchive").mockReturnValue(gate.promise);
    vi.spyOn(api, "taskList")
      .mockResolvedValueOnce([card("a", "backlog"), card("b", "backlog"), card("c", "backlog")])
      // A was archived here and B went while the write was in flight.
      .mockResolvedValue([card("c", "backlog")]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const view = render(<BoardSurface />);
    await waitFor(() =>
      expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull(),
    );

    openMenu(view, "a");
    pick(view, "Archive");
    await act(async () => {
      gate.resolve(card("a", "backlog"));
      await gate.promise;
    });

    expect(
      view.container.querySelector('[data-testid="board-card-b"]'),
      "the fixture no longer removes the card the request names, so nothing falls back",
    ).toBeNull();
    // C, the survivor in the same column, rather than `document.body`.
    expect(document.activeElement).toBe(trigger(view, "c"));
  });

  it("returns_the_keyboard_to_the_trigger_that_opened_a_cancelled_confirmation", async () => {
    // `Modal` focuses its own card in a passive effect, and React runs a child's effects
    // before its parent's, so reading `document.activeElement` in a parent effect recorded
    // the dialog. Cancelling then returned focus to a node being removed and it landed on
    // `document.body` with the Task still there.
    vi.spyOn(api, "taskDelete").mockResolvedValue(undefined);
    const view = await open([card("a", "backlog"), card("b", "backlog")]);

    choose(view, "a", "Delete");
    const dialog = view.container.querySelector('[role="dialog"]')!;
    expect(dialog.contains(document.activeElement), "the dialog never took the keyboard")
      .toBe(true);

    await act(async () => {
      fireEvent.click(
        [...dialog.querySelectorAll<HTMLButtonElement>("button")].find(
          (button) => button.textContent === "Keep it",
        )!,
      );
    });
    // `Modal` returns focus when the exit finishes rather than when `open` flips, so the
    // wait is the animation it declares rather than a guess.
    await waitFor(() => expect(document.activeElement).toBe(trigger(view, "a")));
    expect(view.container.querySelector('[data-testid="board-card-a"]')).not.toBeNull();
  });
});


describe("launch consent from the Board", () => {
  for (const triggerKind of ["menu", "chord", "ctrl-chord", "drag"] as const) {
    it(`${triggerKind}_opens_launch_and_cancel_keeps_the_status_and_returns_focus`, async () => {
      const move = vi.spyOn(api, "taskMove");
      const launch = vi.spyOn(api, "taskLaunch");
      vi.spyOn(api, "launchPreview").mockReturnValue(new Promise(() => {}));
      const view = await open([card("a", "backlog")]);
      const source = screen.getByTestId("board-card-a").querySelector<HTMLElement>(".glow-card")!;
      const kebab = trigger(view, "a");
      if (triggerKind === "menu") choose(view, "a", "Start agent run");
      else if (triggerKind === "chord" || triggerKind === "ctrl-chord") { source.focus(); fireEvent.keyDown(source, {key: "Enter", metaKey: triggerKind === "chord", ctrlKey: triggerKind === "ctrl-chord"}); }
      else { dragBoxes(); boardPointer("pointerdown", 50, source); boardPointer("pointermove", 150); boardPointer("pointerup", 150); }
      expect(screen.getByRole("dialog", {name:"Start agent run"})).toBeTruthy();
      expect(screen.getByTestId("board-surface").textContent).toContain("fetch");
      expect(move).not.toHaveBeenCalled(); expect(launch).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", {name:"Cancel"}));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.getByTestId("board-card-a").dataset.taskStatus).toBe("backlog");
      await waitFor(() => expect(document.activeElement).toBe(triggerKind === "menu" ? kebab : source));
    });
  }
});

it("a_successful_launch_reads_the_moved_card_and_focuses_its_new_position", async () => {
  const moved = card("a", "in_progress", { thread_id: "thread-new" });
  vi.spyOn(api, "launchPreview").mockResolvedValue({
    preview_id: "preview-a", task_id: "a", task_title: "Task a", task_key: "TERV-a",
    profiles: [], roles: [], profile_id: "profile-a", model: "model-a", role_id: null,
    isolation: "worktree", branch: "task/a", base_branch: "main", base_sha: "abc123",
    base_choices: ["main"], fetch_note: "No remote configured.", worktree: "/repo/.worktrees/a",
    mounts: [], cost_basis: "Phase 4 supplies pricing.", isolation_options: [],
    prompt: "Implement Task a.", launch_unmet: null, approval_note: "Merge approval required.",
  });
  vi.spyOn(api, "taskLaunch").mockImplementation(async () => {
    vi.mocked(api.taskList).mockResolvedValue([moved]);
    return moved.task;
  });
  const view = await open([card("a", "backlog")]);
  choose(view, "a", "Start agent run");
  await waitFor(() => expect((screen.getByRole("button", {name:"Launch agent"}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", {name:"Launch agent"}));
  await waitFor(() => expect(screen.getByTestId("board-card-a").dataset.taskStatus).toBe("in_progress"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(trigger(view, "a")));
  expect(screen.getByTestId("board-card-a").querySelector(".glow-pill")?.className).not.toContain("is-live");
});

it("a_review_card_needs_send_back_rather_than_a_second_launch", async () => {
  const launch = vi.spyOn(api, "taskLaunch");
  const preview = vi.spyOn(api, "launchPreview");
  const move = vi.spyOn(api, "taskMove");
  await open([card("a", "in_review")]); dragBoxes();
  boardPointer("pointerdown", 250, screen.getByTestId("board-card-a").querySelector(".glow-card")!);
  boardPointer("pointermove", 150);
  expect(screen.getByTestId("board-column-in_progress").querySelector("[data-drop-refusal]")?.textContent).toContain("verdict bar");
  boardPointer("pointerup", 150);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(preview).not.toHaveBeenCalled(); expect(launch).not.toHaveBeenCalled(); expect(move).not.toHaveBeenCalled();
});

it("a_partial_launch_error_refreshes_the_card_keeps_the_runtime_words_and_returns_to_the_new_card", async () => {
  const moved = card("a", "in_progress", {thread_id:"thread-partial"});
  vi.spyOn(api,"launchPreview").mockResolvedValue({
    preview_id:"partial",task_id:"a",task_key:"TERV-a",task_title:"Task a",
    profiles:[],roles:[],profile_id:"agent",model:"model",role_id:null,isolation:"worktree",
    branch:"task/a",base_branch:"main",base_sha:"abc123",base_choices:["main"],fetch_note:"No remote configured.",
    worktree:"/repo/.worktrees/a",mounts:[],cost_basis:"Pricing is phase 4.",isolation_options:[],
    prompt:"Implement Task a.",launch_unmet:null,approval_note:"Merge approval required.",
  });
  vi.spyOn(api,"taskLaunch").mockImplementation(async()=>{
    vi.mocked(api.taskList).mockResolvedValue([moved]);
    throw new Error("Agent started; recording the attempt failed.");
  });
  const view=await open([card("a","backlog")]); choose(view,"a","Start agent run");
  await waitFor(()=>expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button",{name:"Launch agent"}));
  await waitFor(()=>expect(screen.getByTestId("board-card-a").dataset.taskStatus).toBe("in_progress"));
  expect(screen.getByRole("alert").textContent).toBe("Agent started; recording the attempt failed.");
  expect(screen.getByRole("dialog",{name:"Start agent run"})).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Cancel"}));
  await waitFor(()=>expect(document.activeElement).toBe(trigger(view,"a")));
});

it("a_review_task_cannot_be_archived_while_its_verdict_is_pending", async () => {
  const archive = vi.spyOn(api, "taskArchive");
  const view = await open([card("a", "in_review")]);
  const trigger = view.container.querySelector<HTMLButtonElement>('[data-testid="board-card-a"] .glow-kebab-trigger')!;
  fireEvent.click(trigger);
  const menu = view.getByRole("menu");
  const row = [...menu.querySelectorAll("button")].find((button) => button.textContent === "Archive")!;
  expect(row.disabled).toBe(true);
  expect(menu.textContent).toContain("verdict bar");
  fireEvent.click(row);
  expect(archive).not.toHaveBeenCalled();
});
