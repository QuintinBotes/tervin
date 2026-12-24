/**
 * @vitest-environment jsdom
 *
 * Where a History row's detail is drawn, and what it costs to move through the list.
 *
 * The complaint this answers is small to describe and is the whole feature: an opened
 * row's body was drawn under the row, so opening the thing you were looking at pushed
 * everything else you were looking at down the page. The detail is in zone 4 now. So the
 * claim under test is not "a panel appears"; it is **the list did not move**, which is
 * why every case here counts the rows and looks for an open body rather than only
 * checking that the card is there.
 *
 * Three things beyond that are asserted because each of them is a way this could be
 * built and be wrong:
 *
 *  - **Zone 4 is not always available**, and in each of the three states where it is not
 *    the body has to come back *and be explained*. A detail that quietly picked the other
 *    rendering is the same silence, one level up.
 *  - **Zone 4 has another tenant.** A permission request the user moved into the panel
 *    outranks a selected row, because `approvalSheetOpen` keeps the modal off the screen
 *    exactly while the panel is holding that request; a Block card over the thread card
 *    would leave a pending gate with no rendering anywhere in the product.
 *  - **Selection is cheaper than expansion and people move through rows fast.** A
 *    keyboard walk must not be one `block_output` per row. The bound is a settle window,
 *    and it is asserted by walking and counting rather than by reading the constant.
 *
 * `HistorySurface` and `ContextInspector` are siblings under `App`'s `<main>`, with no
 * ancestor between them but the store, so they are rendered together here; that pairing
 * *is* the wiring under test, and a case rendering only one of them would assert half of
 * a feature that lives in the join.
 *
 * **Block ids are distinct across cases on purpose.** The panel's output cache is
 * module-level, for `BlocksPanel`'s explanation cache's reason, and it outlives
 * `cleanup()`; reusing an id would let a later case pass on an answer an earlier one
 * fetched.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { ContextInspector } from "../../components/ContextInspector";
import { HistorySurface } from "./HistorySurface";
import { DEFAULT_APPEARANCE, inspectorVisible, useWorkspace } from "../../lib/store";
import type { ApprovalRequest, BlockSummary } from "../../lib/api";

type Call = { cmd: string; args: Record<string, unknown> };

let calls: Call[] = [];
let rows: BlockSummary[] = [];
/** What `block_output` answers with, by Block id. A missing id is a read that fails. */
let stored: Record<string, string> = {};

function block(over: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id: "blk_1",
    pane_id: "pane_1",
    thread_id: null,
    command: "cargo test",
    cwd: "/Users/dev/tervin",
    host: "local",
    project: "tervin",
    started_at: "2026-01-01T09:00:00.000Z",
    duration_ms: 120,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 64,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "the preview",
    ...over,
  };
}

/** Every row's clickable line, top to bottom. */
function lines(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[data-slot=\"block-line\"]")];
}

/** The commands drawn in the list, top to bottom. */
function commands(): string[] {
  return [...document.querySelectorAll('[data-slot="block-line"] code')].map((c) => c.textContent ?? "");
}

/** The command on the row marked as the current one, or null when none is. */
function markedRow(): string | null {
  const marked = document.querySelectorAll('[data-slot="block-line"][aria-current="true"]');
  expect(marked.length, "more than one row is marked as the current one").toBeLessThan(2);
  return marked[0]?.querySelector("code")?.textContent ?? null;
}

/** Whether any row has drawn its body underneath itself. */
function openInline(): boolean {
  return document.querySelector("[data-slot=\"block-row\"][data-open]") !== null;
}

/** The command the inspector says it is showing, or null when it is showing a Thread. */
function panelSubject(): string | null {
  return document.querySelector('[data-testid="inspector-block-command"]')?.textContent ?? null;
}

/** The sentence the controls row draws when the detail is not in the panel. */
function whereSaid(): string | null {
  return document.querySelector('[data-testid="history-detail-where"]')?.textContent ?? null;
}

/** How many times the full output has been asked for, and for which Blocks. */
function outputReads(): string[] {
  return calls.filter((c) => c.cmd === "block_output").map((c) => String(c.args.blockId));
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  calls = [];
  rows = [];
  stored = {};
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      switch (cmd) {
        case "block_hosts_all":
          return Promise.resolve(["local"]);
        case "block_tags_all":
          return Promise.resolve([]);
        case "blocks_query":
          return Promise.resolve(rows);
        case "annotation_list":
          return Promise.resolve([]);
        case "block_output": {
          const id = String(args.blockId);
          return id in stored
            ? Promise.resolve(stored[id])
            : Promise.reject(new Error("the spill file is gone"));
        }
        default:
          return Promise.reject(new Error(`unstubbed command: ${cmd}`));
      }
    },
  };
  useWorkspace.setState({
    blocks: [],
    runningBlocks: {},
    finishedBlocks: {},
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    deferredApprovalId: null,
    inspectorPin: null,
    gitStatus: null,
    // The arrangement every case starts from: History on screen, zone 4 open beside it,
    // and nothing selected. Three of the cases below change exactly one of these.
    surface: "history",
    inspectorOpen: true,
    inspectorForceClosed: false,
    historyBlockId: null,
  });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

/**
 * The two components as `App` mounts them: the surface, and zone 4 beside it.
 *
 * `inspectorVisible` gates the column in `App` and is asked here for the same reason :
 * rendering the panel unconditionally would let a case pass in an arrangement the real
 * window would never draw.
 */
function Workspace() {
  const visible = useWorkspace(inspectorVisible);
  return (
    <>
      <HistorySurface />
      {visible && <ContextInspector />}
    </>
  );
}

async function mount() {
  const view = render(<Workspace />);
  await waitFor(() => expect(commands().length).toBe(rows.length));
  return view;
}

/** Three rows, distinguishable by command, with output stored for each. */
function three(prefix: string): BlockSummary[] {
  const made = [
    block({ id: `${prefix}_a`, command: "cargo test --workspace" }),
    block({ id: `${prefix}_b`, command: "pnpm exec vitest run" }),
    block({ id: `${prefix}_c`, command: "git status --porcelain" }),
  ];
  for (const b of made) stored[b.id] = `the whole output of ${b.command}`;
  return made;
}

describe("a selected row's detail is beside the list, not under it", () => {
  it("shows the row in the panel and leaves every row where it was", async () => {
    rows = three("still");
    await mount();
    const before = commands();

    fireEvent.click(lines()[1]!);

    await waitFor(() => expect(panelSubject()).toBe("pnpm exec vitest run"));
    // The claim the whole change exists for. Same rows, same order, same count, and
    // nothing opened underneath, so the row that was under the pointer still is.
    expect(commands()).toEqual(before);
    expect(openInline()).toBe(false);
  });

  it("marks the row it is showing, and marks only that one", async () => {
    rows = three("mark");
    await mount();

    expect(markedRow()).toBeNull();
    fireEvent.click(lines()[2]!);

    await waitFor(() => expect(markedRow()).toBe("git status --porcelain"));
    // The mark and the panel are two readings of one selection. A panel showing a row
    // the list does not mark is a panel you cannot find your way back from.
    expect(panelSubject()).toBe("git status --porcelain");
  });

  it("gives the panel back to the Thread when the row is pressed again", async () => {
    rows = three("toggle");
    await mount();

    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(panelSubject()).toBe("cargo test --workspace"));

    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(panelSubject()).toBeNull());
    expect(markedRow()).toBeNull();
    expect(document.querySelector('[data-testid="inspector-thread"]')).not.toBeNull();
  });
});

describe("the selection moves without a pointer", () => {
  it("walks the list with the arrows and the panel follows", async () => {
    rows = three("walk");
    await mount();

    // From the row a Tab would land on. Nothing is selected, so that is the first row :
    // the list is never a region the keyboard cannot enter.
    expect(lines()[0]!.tabIndex).toBe(0);
    expect(lines()[1]!.tabIndex).toBe(-1);

    fireEvent.keyDown(lines()[0]!, { key: "ArrowDown" });
    await waitFor(() => expect(panelSubject()).toBe("pnpm exec vitest run"));
    expect(markedRow()).toBe("pnpm exec vitest run");
    // The roving 0 went with the selection, so a Tab away and back returns to the row
    // being read rather than to the top of the list.
    expect(lines()[1]!.tabIndex).toBe(0);
    expect(lines()[0]!.tabIndex).toBe(-1);

    fireEvent.keyDown(lines()[1]!, { key: "ArrowUp" });
    await waitFor(() => expect(panelSubject()).toBe("cargo test --workspace"));

    fireEvent.keyDown(lines()[0]!, { key: "End" });
    await waitFor(() => expect(panelSubject()).toBe("git status --porcelain"));
  });

  it("clamps at the ends rather than wrapping to the other one", async () => {
    // Newest-first and unbounded below, so a wrap at the bottom is the one keystroke
    // that would lose your place entirely.
    rows = three("clamp");
    await mount();

    fireEvent.keyDown(lines()[0]!, { key: "ArrowUp" });
    await waitFor(() => expect(panelSubject()).toBe("cargo test --workspace"));

    fireEvent.keyDown(lines()[0]!, { key: "End" });
    await waitFor(() => expect(panelSubject()).toBe("git status --porcelain"));
    fireEvent.keyDown(lines()[2]!, { key: "ArrowDown" });
    await waitFor(() => expect(panelSubject()).toBe("git status --porcelain"));
  });

  it("selects on Return without opening a body under the row", async () => {
    rows = three("enter");
    await mount();

    fireEvent.keyDown(lines()[1]!, { key: "Enter" });
    await waitFor(() => expect(panelSubject()).toBe("pnpm exec vitest run"));
    expect(openInline()).toBe(false);
  });
});

describe("a keyboard walk does not fetch an output per row", () => {
  it("reads the output of the row it stopped on, and of no row it passed through", async () => {
    rows = three("cost");
    await mount();

    // Three presses with no pause, which is what holding an arrow key down produces.
    fireEvent.keyDown(lines()[0]!, { key: "ArrowDown" });
    fireEvent.keyDown(lines()[1]!, { key: "ArrowDown" });
    fireEvent.keyDown(lines()[2]!, { key: "ArrowUp" });
    await waitFor(() => expect(panelSubject()).toBe("pnpm exec vitest run"));

    // Nothing has been asked for yet: the settle window has not elapsed, and the panel
    // is drawing the preview the row already carried.
    expect(outputReads()).toEqual([]);

    await waitFor(() => expect(outputReads()).toEqual(["cost_b"]));
    // Still one, after the window has passed twice over. The two rows walked through
    // were never read.
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(outputReads()).toEqual(["cost_b"]);
  });

  it("says the text is the preview until the read lands, and then that it is the whole", async () => {
    rows = [block({ id: "prov_a", command: "make", preview: "head of it" })];
    stored.prov_a = "head of it, and the rest";
    await mount();

    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(panelSubject()).toBe("make"));

    const text = () =>
      document.querySelector('[data-testid="inspector-block-text"]')?.textContent ?? "";
    const said = () =>
      document.querySelector('[data-testid="inspector-block-provenance"]')?.textContent ?? "";

    expect(text()).toBe("head of it");
    expect(said()).toContain("preview");

    await waitFor(() => expect(text()).toBe("head of it, and the rest"));
    expect(said()).toContain("whole output");
  });

  it("keeps the preview and says the read failed, rather than showing it as the whole", async () => {
    // No entry in `stored`, so the spill file is gone. The preview standing in silently
    // would be the panel claiming to show an output nobody read.
    rows = [block({ id: "gone_a", command: "cargo build", preview: "as far as it got" })];
    await mount();

    fireEvent.click(lines()[0]!);
    await waitFor(() =>
      expect(
        document.querySelector('[data-testid="inspector-block-provenance"]')?.textContent ?? "",
      ).toContain("could not be read"),
    );
    expect(
      document.querySelector('[data-testid="inspector-block-text"]')?.textContent,
    ).toBe("as far as it got");
  });
});

describe("when zone 4 cannot take the detail", () => {
  it("opens the body in the list and says the window is too narrow", async () => {
    rows = three("narrow");
    useWorkspace.setState({ inspectorForceClosed: true });
    await mount();

    expect(whereSaid()).toContain("too narrow");
    fireEvent.click(lines()[1]!);

    // The rendering History has always had, rather than a refusal: the inline body works,
    // and a narrow window is not a reason to take a reading of a Block away.
    await waitFor(() => expect(openInline()).toBe(true));
    expect(panelSubject()).toBeNull();
  });

  it("opens the body in the list and says the inspector is closed", async () => {
    rows = three("closed");
    useWorkspace.setState({ inspectorOpen: false });
    await mount();

    expect(whereSaid()).toContain("closed");
    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(openInline()).toBe(true));
  });

  it("says nothing about where the detail goes while the detail is in the panel", async () => {
    // The good case draws no sentence: the column is on screen beside the list, which is
    // a better answer than a line of prose claiming it is.
    rows = three("quiet");
    await mount();
    expect(whereSaid()).toBeNull();
  });
});

describe("the panel's other tenant", () => {
  /** A pending request the user has moved into the inspector. */
  function moveARequestIntoThePanel(): ApprovalRequest {
    const request = {
      id: "req_1",
      thread_id: "thr_1",
      action: "rm -rf build",
      reason: "Deletes a directory",
      interceptable: true,
      risk: { level: "high", categories: [], reason: "Deletes files", side_effects: [] },
    } as unknown as ApprovalRequest;
    useWorkspace.setState({
      threads: {
        thr_1: {
          id: "thr_1",
          runtimeId: "claude",
          profileId: "p1",
          title: "Clean the build directory",
          state: "waiting_for_permission",
          events: [],
          capabilities: null,
        } as never,
      },
      activeThreadId: "thr_1",
      pendingApprovals: [request],
      deferredApprovalId: request.id,
    });
    return request;
  }

  it("gives the column to a question over a row, and says so in the list", async () => {
    rows = three("gate");
    moveARequestIntoThePanel();
    await mount();

    // The rule, and it is not a taste about layout: `approvalSheetOpen` keeps the modal
    // off the screen exactly while this panel holds the request, so a Block card over
    // the thread card would leave the gate with no rendering anywhere.
    expect(document.querySelector('[data-testid="inspector-permission"]')).not.toBeNull();
    expect(whereSaid()).toContain("permission request");

    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(openInline()).toBe(true));
    expect(panelSubject()).toBeNull();
    expect(document.querySelector('[data-testid="inspector-permission"]')).not.toBeNull();
  });

  it("hands the column back to the Thread on leaving History, and the row back on return", async () => {
    rows = three("leave");
    const view = await mount();

    fireEvent.click(lines()[1]!);
    await waitFor(() => expect(panelSubject()).toBe("pnpm exec vitest run"));

    // The panel is beside whatever is on screen, so a Block card left standing next to
    // the terminal would describe a row nobody can see.
    useWorkspace.setState({ surface: "terminal" });
    view.rerender(<Workspace />);
    await waitFor(() => expect(panelSubject()).toBeNull());
    // Kept, not cleared: which row you were reading is about this visit to the surface.
    expect(useWorkspace.getState().historyBlockId).toBe("leave_b");

    useWorkspace.setState({ surface: "history" });
    view.rerender(<Workspace />);
    await waitFor(() => expect(panelSubject()).toBe("pnpm exec vitest run"));
  });

  it("shows no Block when the selected row is not in the query any more", async () => {
    rows = three("dropped");
    await mount();

    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(panelSubject()).toBe("cargo test --workspace"));

    // A filter that no longer returns the row. The card resolves to nothing rather than
    // going on describing a Block that is not in the list beside it.
    useWorkspace.setState({ blocks: rows.slice(1) });
    await waitFor(() => expect(panelSubject()).toBeNull());
    expect(document.querySelector('[data-testid="inspector-thread"]')).not.toBeNull();
  });

  it("closes the panel from the Block card, the way the thread card closes it", async () => {
    rows = three("close");
    await mount();

    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(panelSubject()).toBe("cargo test --workspace"));

    fireEvent.click(document.querySelector('[data-testid="inspector-close"]')!);
    await waitFor(() => expect(useWorkspace.getState().inspectorOpen).toBe(false));
  });
});

describe("what the panel says about the Block it is showing", () => {
  it("names the machine it will not guess at, rather than writing this one on it", async () => {
    // `hostLabel`'s rule, carried into the card: an empty host is `unknown` and never
    // `local`, because a Block written before OSC 7 said anything may have run on the
    // far side of an ssh that never loaded the hook.
    rows = [block({ id: "host_a", command: "uname -a", host: "" })];
    stored.host_a = "Darwin";
    await mount();

    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(panelSubject()).toBe("uname -a"));

    const host = document.querySelector('[data-testid="inspector-block-host"]')!;
    expect(host.textContent).toBe("unknown");
    expect(host.getAttribute("title")).toContain("does not assume this one");
  });

  it("says an agent's Block was truncated for the runtime's reason, not the capture limit's", async () => {
    rows = [
      block({
        id: "trunc_a",
        command: "npm run build",
        thread_id: "thr_9",
        output_truncated: true,
      }),
    ];
    stored.trunc_a = "a bounded sample";
    await mount();

    fireEvent.click(lines()[0]!);
    await waitFor(() => expect(panelSubject()).toBe("npm run build"));

    const said = () =>
      document.querySelector('[data-testid="inspector-block-provenance"]')?.textContent ?? "";
    await waitFor(() => expect(said()).toContain("bounded sample"));
    // The wrong half of that pair sends a reader to a capture setting that is not
    // involved in a runtime's own excerpt.
    expect(said()).not.toContain("capture limit");
  });
});

describe("every other caller keeps the body under the row", () => {
  it("opens inline when nobody handed the panel a way to receive a selection", async () => {
    // The panel is rendered bare by seven other test files and, in the product, by
    // History whenever zone 4 cannot take a detail. `onSelect`'s absence is the mode
    // switch, so a caller that has nowhere to put a detail cannot accidentally ask for
    // one; this is the assertion that the default did not move.
    const { BlocksPanel } = await import("../../components/BlocksPanel");
    rows = three("bare");
    useWorkspace.setState({ blocks: rows });
    const view = render(<BlocksPanel />);

    fireEvent.click(view.container.querySelectorAll<HTMLElement>("[data-slot=\"block-line\"]")[0]!);
    await waitFor(() =>
      expect(view.container.querySelector("[data-slot=\"block-row\"][data-open]")).not.toBeNull(),
    );
    expect(view.container.querySelector('[aria-current="true"]')).toBeNull();
    // Every row in the tab order, which is right for a list of disclosures.
    for (const line of view.container.querySelectorAll<HTMLElement>("[data-slot=\"block-line\"]")) {
      expect(line.tabIndex).toBe(0);
    }
  });
});

describe("the sentence and the drawing come from one answer", () => {
  it("never says where the detail goes and then puts it somewhere else", async () => {
    // Two readings of `historyDetailPlace`, one in the surface and one in the panel. A
    // second copy of the rule is how a product ends up telling you the inspector has
    // your row while the row is open in the list.
    rows = three("agree");
    let checked = 0;
    for (const forced of [false, true]) {
      cleanup();
      useWorkspace.setState({ inspectorForceClosed: forced, historyBlockId: null });
      await mount();
      fireEvent.click(lines()[0]!);
      await waitFor(() => expect(openInline() || panelSubject() !== null).toBe(true));
      expect(openInline()).toBe(whereSaid() !== null);
      expect(panelSubject() !== null).toBe(whereSaid() === null);
      checked += 1;
    }
    // A loop that quietly ran zero times would assert nothing at all, which is the way
    // a table-driven case fails silently.
    expect(checked).toBe(2);
  });
});
