/**
 * @vitest-environment jsdom
 *
 * Spec 049: the column of finished commands as drawn. Its cards come from a real `Terminal`
 * releasing real OSC 133 bytes (`fixtures/osc133.ts`); the records are shaped as `block://`
 * events carry them, an agent's with its `thread:<id>` pane id.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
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
