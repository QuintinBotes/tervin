/**
 * @vitest-environment jsdom
 *
 * Spec 049: the column of finished commands as drawn. Its cards come from a real `Terminal`
 * releasing real OSC 133 bytes (`fixtures/osc133.ts`); the records are shaped as `block://`
 * events carry them, an agent's with its `thread:<id>` pane id.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useLayoutEffect } from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import * as links from "../lib/links";
import { useWorkspace } from "../lib/store";
import { attachHistory, listenForMarks, noteAgentBlocks, type PaneHistory } from "./history";
import { HistoryColumn, followBottom } from "./HistoryColumn";
import { numbered, session } from "./fixtures/osc133";

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = () => ({
      matches: false,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const T = "thr_claude_1";
const at = (s: number) => new Date(Date.UTC(2026, 10, 15, 10, 0, s)).toISOString();

function block(id: string, command: string, extra: Partial<api.BlockSummary> = {}): api.BlockSummary {
  return {
    id,
    pane_id: "pane_1",
    thread_id: null,
    command,
    cwd: "/",
    host: "local",
    project: null,
    started_at: at(0),
    duration_ms: 1000,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...extra,
  };
}

let n = 0;

/** A pane id with a history over a real terminal, the store's pane bound to `thread`. */
async function column(commands: { cmd: string; out: string[] }[], thread: string | null = null) {
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  const paneId = `col-${n++}`;
  useWorkspace.setState((s) => ({
    panes: { ...s.panes, [paneId]: { id: paneId, title: "Shell", cwd: "/", threadId: thread, exited: false, exitCode: null, bell: false } },
    threads: thread
      ? { ...s.threads, [thread]: { ...(s.threads[thread] ?? {}), id: thread, runtimeId: "claude-code" } as never }
      : s.threads,
  }));
  const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
  const history: PaneHistory = attachHistory(paneId, term);
  listenForMarks(term, history);
  render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} />);
  await act(() => new Promise<void>((resolve) => term.write(session(commands), resolve)));
  return { history, term };
}

describe("spec 049: the column of finished commands", () => {
  it("the_history_is_a_feed_of_articles_named_by_command_status_and_duration", async () => {
    const { history } = await column([
      { cmd: "git status --short", out: [" M src/checkout/retry.ts"] },
      { cmd: "npm test", out: ["FAIL"] },
    ]);
    act(() => {
      history.bind(0, block("b0", "git status --short", { duration_ms: 100 }));
      history.bind(1, block("b1", "npm test", { status: "failed", exit_code: 1, duration_ms: 8400 }));
    });
    const feed = screen.getByRole("feed", { name: "Finished commands" });
    const articles = within(feed).getAllByRole("article");
    expect(articles.map((a) => a.getAttribute("aria-label"))).toEqual([
      "git status --short, exit 0, 0.1 s",
      "npm test, exit 1, 8.4 s",
    ]);
    expect(articles.map((a) => [a.getAttribute("aria-posinset"), a.getAttribute("aria-setsize")])).toEqual([
      ["1", "2"],
      ["2", "2"],
    ]);
  });

  it("a_card_whose_block_never_finished_says_it_was_read_from_the_screen", async () => {
    // No record ever reached the window: the header has no command to take, so the
    // screen's own prompt row is drawn and the card says where its body came from.
    await column([{ cmd: "seq 2", out: numbered(2) }]);
    const card = screen.getByRole("article");
    expect(card.textContent).toContain("% seq 2");
    expect(card.textContent).toContain("Drawn from the screen.");
  });

  it("a_truncated_block_ends_with_the_truncation_sentence", async () => {
    const { history } = await column([{ cmd: "cat big.log", out: ["tail"] }]);
    act(() => history.bind(0, block("b0", "cat big.log", { output_truncated: true })));
    const body = screen.getByRole("article").querySelector('[data-slot="command-card-body"]')!;
    expect(body.lastElementChild?.textContent).toBe("output truncated at the capture limit");
  });

  it("a_nested_card_says_the_agent_ran_it_and_that_its_output_is_an_excerpt", async () => {
    const { history } = await column([{ cmd: 'claude "fix the flaky checkout test"', out: ["done"] }], T);
    act(() => {
      history.bind(0, block("p0", 'claude "fix the flaky checkout test"', { duration_ms: 180_000 }));
      noteAgentBlocks([
        block("a1", "npm test -- checkout", {
          pane_id: `thread:${T}`,
          thread_id: T,
          started_at: at(60),
          preview: "Tests: 24 passed, 0 failed, 24 total",
        }),
      ]);
    });
    const outer = screen.getAllByRole("article")[0]!;
    const inner = within(outer).getAllByRole("article");
    expect(inner).toHaveLength(1);
    expect(inner[0]!.textContent).toContain("npm test -- checkout");
    expect(inner[0]!.textContent).toContain("claude-code ran this");
    expect(inner[0]!.textContent).toContain("As the agent reported it. It may be incomplete.");
  });

  it("no_rule_is_named_on_a_nested_card", async () => {
    const { history } = await column([{ cmd: "claude", out: [] }], T);
    act(() => {
      history.bind(0, block("p0", "claude", { duration_ms: 180_000 }));
      noteAgentBlocks([block("a2", "npm test", { pane_id: `thread:${T}`, thread_id: T, started_at: at(30) })]);
    });
    // Nothing ties an agent's command to the rule that let it run (spec T050, blocked).
    expect(document.body.textContent).not.toMatch(/rule/i);
  });

  it("a_bound_thread_with_no_enclosing_block_draws_one_group_card", async () => {
    // A Thread of its own: the agent Blocks a window has heard of are shared by every pane.
    const U = "thr_group";
    const { history } = await column([{ cmd: "ls", out: ["a"] }], U);
    act(() => {
      history.bind(0, block("p0", "ls", { started_at: at(0), duration_ms: 10 }));
      noteAgentBlocks([block("a3", "git log", { pane_id: `thread:${U}`, thread_id: U, started_at: at(500) })]);
    });
    const group = screen.getByRole("article", { name: "Commands claude-code ran in this pane, outside a command Tervin captured" });
    expect(within(group).getByRole("article").textContent).toContain("git log");
  });
});

describe("spec 049: the column follows the newest card", () => {
  function scroller(height: number, scrollHeight: number) {
    const el = document.createElement("div");
    Object.defineProperty(el, "clientHeight", { value: height });
    Object.defineProperty(el, "scrollHeight", { value: scrollHeight });
    return el;
  }

  it("the_column_follows_output_while_at_the_bottom_and_holds_still_when_scrolled_up", () => {
    const following = scroller(100, 900);
    followBottom(following);
    expect(following.scrollTop).toBe(900);

    const reading = scroller(100, 900);
    reading.scrollTop = 200;
    reading.dataset.follow = "off";
    followBottom(reading);
    expect(reading.scrollTop).toBe(200);
  });
});

describe("spec 017: a command's checkpoint", () => {
  const taken = (id: string, sha: string | null) => ({
    block_id: id, command: "make", thread_id: "thr_wt", ran_by: null, root: "/wt/thr_wt", sha,
    refusal: sha === null ? "No checkpoint was taken after this command: no room." : null,
  });

  it("the_chip_names_a_checkpoint_only_once_one_exists_and_opens_review_on_that_copy", async () => {
    const { history } = await column([{ cmd: "make", out: ["made"] }, { cmd: "ls", out: ["a"] }]);
    act(() => {
      history.bind(0, block("cp_one", "make"));
      history.bind(1, block("cp_two", "ls"));
    });
    expect(screen.queryByTestId("card-checkpoint")).toBeNull();
    act(() => {
      useWorkspace.getState().noteCheckpoint(taken("cp_one", "4f2c1a0b".repeat(5)));
      useWorkspace.getState().noteCheckpoint(taken("cp_two", null));
    });
    const chip = screen.getByTestId("card-checkpoint");
    expect(chip.closest("article")!.getAttribute("aria-label")).toContain("make");
    expect(chip.textContent).toBe("cp_4f2c1a0");
    expect(chip.title).toBe(
      "Checkpoint cp_4f2c1a0, taken just after this command finished: this copy of the repo as it was then. Opens it in Review, where it can be restored.",
    );
    act(() => chip.click());
    expect(useWorkspace.getState()).toMatchObject({ surface: "review", reviewView: "checkpoints", reviewAt: { root: "/wt/thr_wt", path: null } });

    act(() => useWorkspace.getState().dropCheckpoints("thr_wt"));
    expect(screen.queryByTestId("card-checkpoint")).toBeNull();
  });
});

describe("spec 049: a running agent's commands", () => {
  it("a_running_agents_commands_are_counted_in_the_pane_header_and_take_no_grid_rows", async () => {
    const { PaneHeader } = await import("../design/tervin/PaneHeader");
    const V = "thr_running";
    const { history } = await column([], V);
    const running = block("a9", "npm test -- checkout", {
      pane_id: `thread:${V}`,
      thread_id: V,
      started_at: at(60),
      duration_ms: null,
      exit_code: null,
      status: "running",
    });
    act(() => {
      // The `claude` that launched it has started and not finished: it is in the grid.
      history.bind(0, block("p0", "claude", { thread_id: V, duration_ms: null, status: "running" }));
      noteAgentBlocks([running]);
    });
    // Nothing is drawn for it in the column: no card, and no group card either.
    expect(screen.queryAllByRole("article")).toEqual([]);
    const { runningAgentCommands } = await import("./nesting");
    const count = runningAgentCommands([running], new Set([V]));
    render(
      <PaneHeader
        nameId="n"
        name="Shell"
        renamed={false}
        renameField={null}
        onRename={() => {}}
        where="~/code/shop-api"
        whereTitle=""
        branch={null}
        waiting={false}
        agent={{ name: "claude-code", state: "running", observed: false, isolation: null, title: "", onOpen: null, commands: count }}
        broadcast={false}
        keyPrefix={null}
        split={false}
        focused
        onSplit={null}
        onClose={null}
      />,
    );
    expect(screen.getByTestId("pane-head-agent-commands").textContent).toBe(" · 1 command running");
  });
});

describe("spec 049: selecting and copying in the column", () => {
  function selectAcross(from: Node, to: Node) {
    const range = document.createRange();
    range.setStart(from, 0);
    range.setEnd(to, to.childNodes.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    return selection;
  }

  it("a_selection_across_two_cards_copies_both_with_real_line_breaks", async () => {
    const { history } = await column([
      { cmd: "seq 2", out: ["1", "2"] },
      { cmd: "printf done", out: ["done"] },
    ]);
    act(() => {
      history.bind(0, block("b0", "seq 2"));
      history.bind(1, block("b1", "printf done"));
    });
    const feed = screen.getByRole("feed");
    const lines = feed.querySelectorAll("[data-line]");
    const selection = selectAcross(lines[0]!, lines[lines.length - 1]!);
    const { selectedText } = await import("./HistoryColumn");
    expect(selectedText(feed, selection)?.text).toBe("1\n2\n$ printf done\ndone");
  });

  it("a_wrapped_line_copies_without_a_break", async () => {
    // 200 columns at an 80-column grid: three rows in the terminal, one line in the card.
    const long = "x".repeat(200);
    await column([{ cmd: "printf long", out: [long] }]);
    const feed = screen.getByRole("feed");
    const line = [...feed.querySelectorAll("[data-line]")].find((l) => l.textContent === long)!;
    const { selectedText } = await import("./HistoryColumn");
    expect(selectedText(feed, selectAcross(line, line))?.text).toBe(long);
  });

  it("starting_a_selection_in_the_cards_clears_the_grids", async () => {
    const onSelectStart = vi.fn();
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    const paneId = `col-${n++}`;
    const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    listenForMarks(term, attachHistory(paneId, term));
    render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} onSelectStart={onSelectStart} />);
    await act(() => new Promise<void>((resolve) => term.write(session([{ cmd: "ls", out: ["a"] }]), resolve)));
    // A press in the cards asks the pane to drop the grid's selection.
    const card = screen.getByRole("article");
    card.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(onSelectStart).toHaveBeenCalledTimes(1);
    // The other direction is the pane's `onSelectionChange` (`TerminalPane.tsx`), which a
    // terminal that is never opened cannot select in; it is not exercised here.
  });
});

/**
 * The card's two controls, Copy output and the fold, through the product's own path: a real
 * `Terminal` releasing real bytes, the real column and card, and `copyOutput` calling the real
 * `api.blockOutput`. Nothing in `lib/api` is spied on. The two things stubbed are the ones
 * outside the window: the host, answered at `window.__TAURI_INTERNALS__` as
 * `components/blocks-capture.dom.test.tsx` answers it, and the system clipboard.
 */
describe("spec 049: the card's controls, through the product's own path", () => {
  const STORED = Array.from({ length: 45 }, (_, i) => `line ${i + 1}`).join("\n");
  const internals = window as unknown as Record<string, unknown>;
  let host: { cmd: string; args: Record<string, unknown> }[] = [];

  afterEach(() => {
    delete internals.__TAURI_INTERNALS__;
  });

  /** A folded card for `seq 45`, its record bound, and the clipboard the copy reaches. */
  async function foldedCard() {
    host = [];
    internals.__TAURI_INTERNALS__ = {
      transformCallback: () => 0,
      invoke: (cmd: string, args: Record<string, unknown> = {}) => {
        host.push({ cmd, args });
        if (cmd === "block_output" && args.blockId === "b45") return Promise.resolve(STORED);
        if (cmd === "plugin:event|listen") return Promise.resolve(0);
        return Promise.reject(new Error(`unstubbed command: ${cmd}`));
      },
    };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const paneId = `col-${n++}`;
    const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    const history = attachHistory(paneId, term);
    listenForMarks(term, history);
    render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} />);
    await act(() => new Promise<void>((resolve) => term.write(session([{ cmd: "seq 45", out: numbered(45) }]), resolve)));
    act(() => history.bind(0, block("b45", "seq 45")));
    return writeText;
  }

  const press = (name: string | RegExp) =>
    act(async () => {
      screen.getByRole("button", { name }).click();
      await new Promise((r) => setTimeout(r, 0));
    });

  it("copy_output_on_a_folded_card_copies_the_whole_stored_output", async () => {
    const clipboard = await foldedCard();
    // Folded: ten lines drawn, and the copy is still the whole of what the store holds.
    expect(screen.getByRole("article").querySelectorAll("[data-line]")).toHaveLength(10);
    await press("Copy output");
    expect(host.filter((c) => c.cmd === "block_output")).toEqual([{ cmd: "block_output", args: { blockId: "b45" } }]);
    expect(clipboard.mock.calls).toEqual([[STORED]]);
  });

  it("a_card_s_own_controls_read_one_block_and_drive_no_pane", async () => {
    await foldedCard();
    const card = screen.getByRole("article");
    expect(within(card).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Copy output",
      "Actions for seq 45",
      "Show 35 more lines",
    ]);
    await press("Copy output");
    await press("Show 35 more lines");
    // Both pressed, and past the column's event subscriptions the host was asked to read one
    // Block and nothing else: no `pty_write`, and no other command a pane could be driven by.
    expect(host.map((c) => c.cmd).filter((c) => c !== "plugin:event|listen")).toEqual(["block_output"]);
  });
});

describe("spec 049: links in a card", () => {
  it("a_path_in_a_card_is_the_same_link_the_grid_would_make", async () => {
    const { findLinks } = await import("../lib/links");
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    const paneId = `col-${n++}`;
    const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    listenForMarks(term, attachHistory(paneId, term));
    const opened: string[] = [];
    render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} onLink={(m) => opened.push(m.text)} />);
    const out = "error at src/checkout/retry.ts:42:7 see https://example.com/x";
    await act(() => new Promise<void>((resolve) => term.write(session([{ cmd: "npm test", out: [out] }]), resolve)));
    const links = screen.getAllByRole("link");
    // The grid's matcher, run over the same text, finds exactly these.
    expect(links.map((l) => l.textContent)).toEqual(findLinks(out).map((m) => m.text));
    expect(links.map((l) => l.getAttribute("title"))).toEqual(findLinks(out).map((m) => m.hint));
  });

  it("what_a_shell_inside_the_pane_printed_is_no_link_to_a_file_here", async () => {
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    const paneId = `col-${n++}`;
    const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    const history = attachHistory(paneId, term);
    listenForMarks(term, history);
    render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} onLink={() => {}} />);
    const out = ["error at src/checkout/retry.ts:42:7"];
    const both = [{ cmd: "npm test", out }, { cmd: "npm test", out }];
    await act(() => new Promise<void>((resolve) => term.write(session(both), resolve)));
    expect(screen.getAllByRole("link")).toHaveLength(2);
    act(() => history.bind(1, { id: "far", command: "npm test", host: "ssh build", tags: [], ports: [] } as unknown as api.BlockSummary));
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("a_link_in_a_card_opens_through_the_grids_route_and_confirmation", async () => {
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    const paneId = `col-${n++}`;
    const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    listenForMarks(term, attachHistory(paneId, term));
    const onLink = vi.fn();
    render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} onLink={onLink} />);
    await act(() => new Promise<void>((resolve) => term.write(session([{ cmd: "cat", out: ["see https://example.com/x"] }]), resolve)));
    screen.getByRole("link").click();
    // `onLink` is the pane's `activateLink`, the grid provider's route and its confirmation.
    expect(onLink).toHaveBeenCalledWith(expect.objectContaining({ text: "https://example.com/x" }));
  });
});

describe("spec 049: thousands of commands", () => {
  it("a_command_that_finishes_does_not_draw_the_other_cards_lines_again", async () => {
    vi.spyOn(api, "on").mockResolvedValue(() => {});
    const paneId = `col-${n++}`;
    const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    listenForMarks(term, attachHistory(paneId, term));
    const opened: string[] = [];
    // As the pane passes them: functions of its latest render.
    const column = (as: string) => <HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} onLink={(m) => opened.push(`${as} ${m.text}`)} />;
    const { rerender } = render(column("first"));
    const run = (cmd: string, out: string) => act(() => new Promise<void>((resolve) => term.write(session([{ cmd, out: [out] }]), resolve)));
    await run("echo one", "one https://example.com/1");
    const read = vi.spyOn(links, "findLinks");
    await run("echo two", "two https://example.com/2");
    rerender(column("second"));
    const lines = read.mock.calls.map(([text]) => text);
    expect(lines).toContain("two https://example.com/2");
    expect(lines).not.toContain("one https://example.com/1");
    // Kept as drawn, and still opened by the pane as it is now.
    screen.getAllByRole("link")[0]!.click();
    expect(opened).toEqual(["second https://example.com/1"]);
  });

  it("the_smallest_contrast_is_measured_against_the_theme_that_is_on", async () => {
    const before = useWorkspace.getState();
    await column([{ cmd: "make", out: ["\u001b[38;2;34;34;34mfaint\u001b[0m"] }]);
    const paneId = `col-${n - 1}`;
    cleanup();
    // As App does it: the colours reach the root after the column has rendered.
    function Window() {
      const theme = useWorkspace((s) => s.appearance.theme);
      useLayoutEffect(() => {
        document.documentElement.style.setProperty("--terminal-card", theme === "dark" ? "#090d16" : "#ffffff");
      }, [theme]);
      return <HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} />;
    }
    const look = (patch: Partial<typeof before.appearance>) =>
      act(async () => useWorkspace.setState((s) => ({ appearance: { ...s.appearance, ...patch } })));
    await look({ theme: "light", minimumContrast: 4.5 });
    render(<Window />);
    const colour = () => screen.getByText("faint").style.color;
    expect(colour(), "it reads on white").toBe("rgb(34, 34, 34)");
    await look({ theme: "dark" });
    expect(colour(), "and does not on the dark card").not.toBe("rgb(34, 34, 34)");
    document.documentElement.style.removeProperty("--terminal-card");
    useWorkspace.setState({ appearance: before.appearance });
  });

  it(
    "past_the_ceiling_the_oldest_cards_become_one_row_that_opens_history",
    async () => {
      const { MAX_PANE_CARDS } = await import("./history");
      const commands = Array.from({ length: MAX_PANE_CARDS + 3 }, (_, i) => ({ cmd: `echo ${i}`, out: [String(i)] }));
      await column(commands);
      const feed = screen.getByRole("feed");
      expect(within(feed).getAllByRole("article")).toHaveLength(MAX_PANE_CARDS);
      const row = screen.getByRole("button", { name: "3 older commands are in History" });
      act(() => row.click());
      expect(useWorkspace.getState().surface).toBe("history");
    },
    // Two thousand cards drawn by jsdom; a bound on a loaded machine, not an estimate.
    60_000,
  );
});
