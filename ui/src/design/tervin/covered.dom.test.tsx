/**
 * @vitest-environment jsdom
 *
 * Covered keys and passwords in the page's own text (#981): the cards of finished commands, the
 * lists that name a command, and the copies out of them. The cards come from a real `Terminal`
 * releasing real OSC 133 bytes, and a person's pattern runs in a real thread. Every key is made up.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import * as api from "@/lib/api";
import * as clipboard from "@/lib/clipboard";
import { SHOWN_MS, masked } from "@/lib/cover";
import { DEFAULT_APPEARANCE, useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";
import { Announcements } from "@/shell/Announcements";
import { copyBlocks } from "@/terminal/cardactions";
import { CoverWorker } from "@/terminal/coverworker.harness";
import { session } from "@/terminal/fixtures/osc133";
import { attachHistory, listenForMarks } from "@/terminal/history";
import { HistoryColumn, selectedText } from "@/terminal/HistoryColumn";
import { CopyCovered } from "./CopyCovered";
import { CoveredText } from "./Covered";

const KEY = "gh" + "p_" + "aB3dE5gH7jK9mN2p".repeat(3);
const COMMAND = `curl -u me:${KEY} x`;

let wrote: string[] = [];

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  global.Worker = CoverWorker;
  global.matchMedia ??= () => ({
    matches: false,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});

const covering = (over: Partial<typeof DEFAULT_APPEARANCE> = {}) =>
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, hideSecrets: true, ...over } });

beforeEach(() => {
  wrote = [];
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(clipboard, "writeClipboard").mockImplementation(async (text) => (wrote.push(text), true));
  useWorkspace.setState({ notices: [], pendingCopy: null, finishedBlocks: {} });
  covering();
});

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(CoverWorker.threads.splice(0).map((thread) => thread.terminate()));
});

function block(id: string, command: string): api.BlockSummary {
  return {
    id, pane_id: "p", thread_id: null, command, cwd: "/", host: "local", project: null,
    started_at: "2026-11-15T10:00:00Z", duration_ms: 1000, exit_code: 0, status: "succeeded",
    bookmarked: false, tags: [], note: null, output_total: 0, output_truncated: false,
    git_branch: null, error_count: 0, warning_count: 0, tests: null, ports: [], preview: "",
  };
}

let n = 0;

async function column(cmd: string, out: string[]) {
  const paneId = `cover-${n++}`;
  useWorkspace.setState((s) => ({
    panes: { ...s.panes, [paneId]: { id: paneId, title: "Shell", cwd: "/", threadId: null, exited: false, exitCode: null, bell: false } },
  }));
  const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
  const history = attachHistory(paneId, term);
  listenForMarks(term, history);
  render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={() => {}} />);
  await act(() => new Promise<void>((resolve) => term.write(session([{ cmd, out }]), resolve)));
  act(() => history.bind(0, block("b0", cmd)));
  return screen.getByRole("feed");
}

/** Everything the page holds in the element: text, titles and names. */
const held = (el: Element) => el.outerHTML;

describe("a finished command's card", () => {
  it("holds_the_value_in_no_text_title_or_name_and_says_what_is_there", async () => {
    const feed = await column(COMMAND, [`token ${KEY} ok`]);
    expect(held(feed)).not.toContain(KEY);
    expect(feed.querySelector("article")!.getAttribute("aria-label")).toContain(t("cover.word"));
    expect(feed.querySelector("[data-line]")!.textContent).toBe(`token ${"•".repeat(KEY.length)} ok`);
    expect(feed.querySelectorAll('[data-cover=""]')).toHaveLength(2);
  });

  it("is_as_it_was_while_the_setting_is_off", async () => {
    covering({ hideSecrets: false });
    const feed = await column(COMMAND, [`token ${KEY} ok`]);
    expect(feed.querySelector("[data-cover]")).toBeNull();
    expect(feed.querySelector("[data-line]")!.textContent).toBe(`token ${KEY} ok`);
  });

  it("a_press_or_return_shows_one_for_ten_seconds", async () => {
    const feed = await column("env", [`a ${KEY}`, `b ${KEY}`]);
    vi.useFakeTimers();
    const [first, second] = [...feed.querySelectorAll<HTMLElement>('[data-cover=""]')];
    fireEvent.click(first!);
    expect(feed.querySelectorAll('[data-cover=""]')).toHaveLength(1);
    fireEvent.keyDown(second!, { key: "Enter" });
    expect(feed.querySelectorAll('[data-cover=""]')).toHaveLength(0);
    act(() => void vi.advanceTimersByTime(SHOWN_MS));
    expect(feed.querySelectorAll('[data-cover=""]')).toHaveLength(2);
  });

  it("a_value_over_the_edge_of_the_grid_is_covered_whole", async () => {
    const text = "x".repeat(59) + " " + KEY;
    const feed = await column("env", [text]);
    expect(feed.querySelector("[data-line]")!.textContent).toBe("x".repeat(59) + " " + "•".repeat(KEY.length));
  });

  it("a_selection_across_a_cover_gives_the_value_and_says_it_is_covered", async () => {
    const feed = await column("env", [`a ${KEY} z`]);
    const select = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      return selection;
    };
    const line = feed.querySelector("[data-line]")!;
    expect(selectedText(feed, select(line))).toEqual({ text: `a ${KEY} z`, covered: true });
    fireEvent.copy(feed);
    expect(useWorkspace.getState().pendingCopy).not.toBeNull();
    act(() => useWorkspace.getState().pendingCopy!(false));
    await act(async () => {});
    expect(wrote).toEqual([]);
  });
});

it("the_browsers_own_copy_of_a_shown_value_is_asked_about_and_a_covered_one_is_dots", async () => {
  const view = render(
    <>
      <pre><CoveredText text={`token ${KEY} ok`} /></pre>
      <CopyCovered />
    </>,
  );
  const pre = view.container.querySelector("pre")!;
  const select = () => window.getSelection()!.selectAllChildren(pre);
  select();
  expect(window.getSelection()!.toString()).not.toContain(KEY);
  expect(fireEvent.copy(pre)).toBe(true);
  fireEvent.click(pre.querySelector("[data-cover]")!);
  select();
  expect(fireEvent.copy(pre)).toBe(false);
  expect(useWorkspace.getState().pendingCopy).not.toBeNull();
  act(() => useWorkspace.getState().pendingCopy!(true));
  await waitFor(() => expect(wrote).toEqual([`token ${KEY} ok`]));
});

it("a_label_shows_neither_a_value_nor_a_line_from_inside_a_private_key", () => {
  expect(masked(COMMAND)).toBe(`curl -u me:${t("cover.word")} x`);
  expect(masked("aB3dE5gH7jK9mN2p".repeat(4))).toBe(t("cover.word"));
  expect(masked("5bff7a90 Merge pull request")).toBe("5bff7a90 Merge pull request");
});

describe("copying a card", () => {
  it.each(["command", "output", "both"] as const)("copy_%s_asks_first_and_copies_on_a_yes", async (part) => {
    vi.spyOn(api, "blockOutput").mockResolvedValue(`token ${KEY}\n`);
    const done = copyBlocks([block("b0", COMMAND)], part);
    await waitFor(() => expect(useWorkspace.getState().pendingCopy).not.toBeNull());
    expect(wrote).toEqual([]);
    useWorkspace.getState().pendingCopy!(true);
    await done;
    expect(wrote).toHaveLength(1);
    expect(wrote[0]).toContain(KEY);
  });

  it("one_with_nothing_covered_is_copied_at_once", async () => {
    vi.spyOn(api, "blockOutput").mockResolvedValue("fine\n");
    await copyBlocks([block("b0", "ls")], "both");
    expect(wrote).toEqual(["$ ls\nfine\n"]);
  });
});

describe("a person's own pattern", () => {
  it("a_line_is_covered_until_the_pattern_has_read_it_and_a_copy_waits_for_the_answer", async () => {
    covering({ hideSecretPatterns: ["corp-\\d+"] });
    const view = render(<CoveredText text={"id corp-1 ok\nplain"} />);
    expect(view.container.textContent).not.toContain("plain");
    await waitFor(() => expect(view.container.textContent).toBe(`id ${"•".repeat(6)} ok\nplain`));

    vi.spyOn(api, "blockOutput").mockResolvedValue("see corp-22\n");
    const done = copyBlocks([block("b0", "ls")], "output");
    await waitFor(() => expect(useWorkspace.getState().pendingCopy).not.toBeNull());
    useWorkspace.getState().pendingCopy!(false);
    await done;
    expect(wrote).toEqual([]);
  });
});

it("a_command_that_ended_elsewhere_is_announced_without_its_covered_value", () => {
  useWorkspace.setState({ finishedBlocks: { p: { command: COMMAND, status: "succeeded" } as never } });
  render(<Announcements />);
  const said = screen.getByTestId("finished-announcement").textContent!;
  expect(said).toContain(`curl -u me:${t("cover.word")} x finished`);
  expect(said).not.toContain(KEY);
});
