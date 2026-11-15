/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BlockSummary, LedgerGate, SealedRun, Trace } from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { HistorySurface } from "./HistorySurface";

/** A source file, from either working directory vitest may be started in. */
function source(relative: string): string {
  for (const root of ["ui/src", "src"]) {
    const path = resolve(process.cwd(), root, relative);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`${relative} was not found from ${process.cwd()}`);
}

beforeAll(() => {
  // This surface's own rules are not otherwise loaded into jsdom: vitest does not apply
  // a `.css` import, and `getComputedStyle` below reads only what the parser sees.
  const sheet = document.createElement("style");
  sheet.textContent = source("surfaces/history/history.css");
  document.head.append(sheet);
});

let rows: BlockSummary[];
let ledger: SealedRun[];
let asked: { command: string; args: Record<string, unknown> }[];
function block(id: string, pane: string): BlockSummary {
  return {
    id, pane_id: pane, thread_id: null, command: id, cwd: "/repo", host: "local",
    project: "repo", started_at: new Date().toISOString(), duration_ms: 100,
    exit_code: 0, status: "succeeded", bookmarked: false, tags: [], note: null,
    output_total: 2, output_truncated: false, git_branch: "main", error_count: 0,
    warning_count: 0, tests: null, ports: [], preview: "ok",
  };
}
function sealed(seq: number, intent: string, gate: LedgerGate): SealedRun {
  return {
    id: `run_${seq}`, parent_id: null, actor: { kind: "human" }, intent, cwd: "/repo",
    repo_root: "/repo", worktree: null, branch: "main",
    started_at: "2026-01-01T00:00:00Z", ended_at: "2026-01-01T00:00:12Z", exit_code: 0,
    outcome: "ok", gate, thread_id: null, block_id: null, cost_json: null,
    task_id: null, spec_hash: null, seq, prev_hash: "0".repeat(64), hash: String(seq).repeat(64),
  };
}
function trace(run: SealedRun): Trace {
  return {
    run, block: null, thread_present: false, events: [], event_rows_read: 0,
    event_limit: 500, event_limit_reached: false,
  } as unknown as Trace;
}

beforeEach(() => {
  // The view is store state since spec 048, so a test that moved it would open the next one there.
  useWorkspace.setState({ historyView: "commands" });
  rows = [block("first", "one"), block("second", "two"), block("third", "one")];
  ledger = [
    sealed(1, "cargo test --workspace", "enforced_allow"),
    sealed(2, "rm -rf build", "enforced_deny"),
    sealed(3, "npm publish", "observed"),
    sealed(4, "ls", "ungated"),
  ];
  asked = [];
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  useWorkspace.setState({
    surface: "history", blocks: [], runningBlocks: {}, finishedBlocks: {}, notices: [],
    historyHost: null, historyBlockId: null, inspectorOpen: true, inspectorPin: null,
    inspectorForceClosed: false, pendingApprovals: [], appearance: DEFAULT_APPEARANCE,
  });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: Record<string, unknown> = {}) => {
      asked.push({ command, args });
      if (command === "blocks_query") return Promise.resolve(rows);
      if (command === "block_hosts_all") return Promise.resolve(["local", "build"]);
      if (command === "block_tags_all") return Promise.resolve([]);
      if (command === "block_output") return Promise.resolve("ok");
      if (command === "ledger_recent") return Promise.resolve(ledger);
      if (command === "ledger_verify") return Promise.resolve({ result: "intact", checked: ledger.length });
      if (command === "run_list") return Promise.resolve(ledger);
      if (command === "run_trace") {
        return Promise.resolve(trace(ledger.find((run) => run.id === args.runId || run.id === args.id)!));
      }
      return Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});
async function mount() {
  const view = render(<HistorySurface />);
  await waitFor(() => expect(screen.queryAllByTestId("history-session")).toHaveLength(3));
  return view;
}
const sessions = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[data-testid="history-session"]')].map((h) => h.parentElement!);

describe("History, redrawn (spec 048 T080)", () => {
  it("names_four_views_and_draws_the_commands_controls_and_each_sessions_rows_in_its_card", async () => {
    const { container } = await mount();
    // Prompts became a tab of its own here: it was the fourth view since T022 and reached
    // only from the palette.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Commands", "Runs", "Decisions", "Prompts"]);
    expect(screen.getByRole("tablist").getAttribute("aria-label")).toBe("What History shows");
    expect(screen.getByLabelText("Search history")).toBeTruthy();
    expect(screen.getByLabelText("Host").classList.contains("glow-select-field")).toBe(true);
    // Six filters, each a pressable on or off said in `aria-pressed`, four of them counted.
    const controls = screen.getByTestId("history-controls");
    const chips = within(controls).getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed"));
    expect(chips.map((chip) => chip.textContent)).toEqual(["All 3", "Failed 0", "Slow 0", "Noted 0", "Bookmarked", "This project"]);
    expect(chips[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(sessions(container).map((card) => [...card.querySelectorAll(".block-line code")].map((code) => code.textContent))).toEqual([["first"], ["second"], ["third"]]);
    fireEvent.click(screen.getByTestId("history-about"));
    const slowest = within(screen.getByTestId("history-slowest"));
    // A glyph and a word, never a colour alone.
    expect(slowest.getAllByText("Finished")).toHaveLength(3);
  });

  it("keeps one running group and one keyboard cursor across session cards", async () => {
    useWorkspace.setState({ runningBlocks: { live: { blockId: "live", paneId: "one", command: "still running", startedAt: Date.now() } } });
    const { container } = await mount();
    expect(screen.getAllByText("still running")).toHaveLength(1);
    const lines = [...container.querySelectorAll<HTMLElement>('.block-line[role="button"]')];
    expect(lines.filter((line) => line.tabIndex === 0)).toHaveLength(1);
    lines[0]!.focus();
    fireEvent.keyDown(lines[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(lines[1]);
    expect(useWorkspace.getState().historyBlockId).toBe("second");
    fireEvent.keyDown(lines[1]!, { key: "End" });
    expect(document.activeElement).toBe(lines[2]);
    expect(lines.filter((line) => line.tabIndex === 0)).toHaveLength(1);
  });

  it("keeps only one inline detail open while moving between session cards", async () => {
    useWorkspace.setState({ inspectorOpen: false });
    const { container } = await mount();
    const lines = [...container.querySelectorAll<HTMLElement>('.block-line[role="button"]')];
    fireEvent.click(lines[0]!);
    await waitFor(() => expect(container.querySelectorAll(".block-row-open")).toHaveLength(1));
    fireEvent.click(lines[1]!);
    await waitFor(() => expect(container.querySelectorAll(".block-row-open")).toHaveLength(1));
    expect(container.querySelector(".block-row-open")?.textContent).toContain("second");
  });

  it("opens_prompts_from_its_tab_and_from_the_palettes_route_alike", async () => {
    await mount();
    fireEvent.click(screen.getByRole("tab", { name: "Prompts" }));
    expect(useWorkspace.getState().historyView).toBe("prompts");
    const card = screen.getByTestId("history-prompts");
    expect(card.querySelector('[data-testid="prompts-about"]')).toBeTruthy();
    expect(card.textContent).toContain("A shell records what you typed");
    expect(screen.queryByTestId("history-controls")).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Commands" }));
    expect(screen.getByLabelText("Search history")).toBeTruthy();
    // The palette's "Prompt history" row is the other route, and it lands on the same view.
    act(() => useWorkspace.getState().showHistory("prompts"));
    expect(screen.getByTestId("history-prompts")).toBeTruthy();
  });

  it("leaves the running group visible when a page filter leaves no finished rows", async () => {
    useWorkspace.setState({ runningBlocks: { live: { blockId: "live", paneId: "one", command: "still running", startedAt: Date.now() } } });
    const { container } = await mount();
    fireEvent.click(screen.getByRole("button", { name: "Noted 0" }));
    expect(screen.getByText("still running")).toBeTruthy();
    expect(container.querySelector(".glow-empty-absent")).toBeNull();
    act(() => useWorkspace.setState({ runningBlocks: {} }));
    expect(screen.getByText("No Blocks match this filter.")).toBeTruthy();
  });

  it("hides the host Select's tile, which no host in this list has a colour for", async () => {
    // Every row `useHistory.ts` hands the Select the same blank `initial` and the same
    // `--tervin-line` `colour` (see `hostGroups`), so the tile would draw an identical
    // swatch behind every option. `history.css` conceals it by class name; querying that
    // exact name, rather than asserting an absence, is what makes a rename inside Glow
    // fail here instead of quietly bringing the swatch back.
    const { container } = await mount();
    const tile = container.querySelector<HTMLElement>(".history-controls .glow-select-tile");
    expect(tile, "the Select's tile changed name or moved, and history.css's rule may no longer match").toBeTruthy();
    expect(getComputedStyle(tile!).display).toBe("none");
  });
});

describe("what History says about decisions and runs (spec 048 T079)", () => {
  async function decisions() {
    act(() => useWorkspace.getState().showHistory("decisions"));
    const view = render(<HistorySurface />);
    await waitFor(() => expect(view.container.textContent).toContain("npm publish"));
    return view;
  }
  /** The Gate cell of the Decisions row whose command is `intent`. */
  function gateOf(intent: string): HTMLElement {
    const row = screen.getByText(intent).closest("tr")!;
    return [...row.querySelectorAll<HTMLElement>("td")].at(-1)!.firstElementChild as HTMLElement;
  }

  it("a_decision_says_its_gate_in_a_word", async () => {
    await decisions();
    const header = [...document.querySelectorAll("thead th")].map((th) => th.textContent);
    expect(header.at(-1)).toBe("Gate");
    // One word each, and five different ones: a gate that allowed, one that refused, one
    // Tervin only watched, and no question at all are four facts, not two shades of "yes".
    expect(["cargo test --workspace", "rm -rf build", "npm publish", "ls"].map((intent) => gateOf(intent).textContent))
      .toEqual(["Allowed", "Refused", "Observed", "Not asked"]);
    // The sentence behind the word says what it means.
    expect(gateOf("ls").getAttribute("title")).toMatch(/no rule asked/i);
  });

  it("an_observed_command_reads_observed", async () => {
    await decisions();
    const observed = gateOf("npm publish");
    expect(observed.textContent).toBe("Observed");
    // A glyph beside the word, so it is not told by colour, and never a word of approval.
    expect(observed.querySelector("svg")).not.toBeNull();
    expect(observed.textContent).not.toMatch(/allow|approv|yes/i);
    expect(observed.getAttribute("title")).toContain("recorded, not approved");
  });

  it("the_seal_check_is_one_action_away_and_says_what_it_checked", async () => {
    await decisions();
    // In the view's own header, beside the state it changes: one press, no menu.
    const check = screen.getByRole("button", { name: "Check the seal" });
    expect(screen.getByTestId("ledger-seal-state").textContent).toBe("seal not checked");
    await act(async () => { fireEvent.click(check); });
    await waitFor(() => expect(screen.getByTestId("ledger-seal-state").textContent).toBe("seal checked"));
    expect(asked.filter((call) => call.command === "ledger_verify")).toHaveLength(1);
    // What it walked, in the host's own count, and the caveat on what a seal is.
    expect(screen.getByTestId("ledger-intact").textContent).toContain("Walked all 4 runs");
    expect(screen.getByTestId("ledger-caveat").textContent).toContain("Tamper-evident, not signed");
    // Export is beside it and says why it cannot be pressed rather than going quiet.
    const exported = screen.getByRole("button", { name: "Export the ledger" }) as HTMLButtonElement;
    expect(exported.disabled).toBe(true);
    expect(document.getElementById(exported.getAttribute("aria-describedby")!)?.textContent).toMatch(/No route exports the ledger/);
  });

  it("a_run_opens_its_trace", async () => {
    act(() => useWorkspace.getState().showHistory("runs"));
    render(<HistorySurface />);
    await screen.findByText("npm publish");
    fireEvent.click(screen.getByText("npm publish"));
    const opened = await screen.findByTestId("run-trace");
    expect(asked.some((call) => call.command === "run_trace")).toBe(true);
    expect(within(opened).getByText("Run run_3")).toBeTruthy();
    expect(opened.textContent).toContain("Tervin observed this action and could not stop it.");
  });
});
