/**
 * @vitest-environment jsdom
 *
 * Command cards in a pane that is a tmux pane (#991), as the host opens it. Only the Tauri boundary
 * is stood in for; a real tmux and its shells are in `crates/tervin-app/tests/tmux_cards.rs`.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { TerminalPane, currentLine, lineToComplete, paneObservability } from "../components/TerminalPane";
import { installBrowserGaps, resetWorkspace } from "../app.harness";
import * as api from "../lib/api";
import { t } from "../lib/strings";
import { useWorkspace } from "../lib/store";
import { tmuxPane } from "../lib/tmuxtabs";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_tmux";
const heard: Record<string, ((payload: unknown) => void)[]> = {};
let output: api.OnOutput = () => {};

beforeAll(installBrowserGaps);
beforeEach(() => {
  resetWorkspace();
  window.localStorage.setItem("tervin.renderer.force", "dom");
  for (const quiet of ["ptyResize", "ptyClose", "uiLog"] as const) {
    vi.spyOn(api, quiet).mockResolvedValue(undefined as never);
  }
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "on").mockImplementation((async (name: string, listener: (payload: unknown) => void) => {
    (heard[name] ??= []).push(listener);
    return () => {};
  }) as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** One pane of a followed session here, and what the host says of its shell as it opens. */
async function opened(known: api.PaneIntegrationEvent | null) {
  const open = vi.spyOn(api, "tmuxCcOpenPane").mockImplementation(async (_pane, onOutput) => {
    output = onOutput;
    return known;
  });
  mounted();
  await waitFor(() => expect(open).toHaveBeenCalled());
  await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.backendId).toBe(PANE));
}

function mounted() {
  const member: api.TmuxCcPane = {
    paneId: PANE, tmuxId: "%0", window: "@0", active: true, width: 80, height: 24, left: 0, top: 0, path: "/tmp",
  };
  const pane = tmuxPane(
    {
      connectionId: "cc_1",
      session: "work",
      windows: [{ id: "@0", name: "sh", active: true, layout: { type: "leaf", paneId: PANE } }],
      panes: [member],
    },
    "sh",
    member,
  );
  useWorkspace.setState({
    panes: { [PANE]: pane },
    tabs: [{ id: "t", title: "sh", root: { type: "leaf", paneId: PANE }, activePaneId: PANE }],
    activeTabId: "t",
  } as never);
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
}

const tell = (name: string, payload: unknown) =>
  act(async () => {
    for (const listener of heard[name] ?? []) listener(payload);
    await Promise.resolve();
  });
const print = (text: string, signed = true) =>
  act(async () => {
    const bytes = new TextEncoder().encode(text);
    if (signed) fromItsShell(output)(bytes);
    else output(bytes);
    await new Promise((done) => setTimeout(done, 30));
  });
const block = (exit_code: number | null) => ({
  id: "b", command: "ls", exit_code, host: "local", pane_id: PANE, thread_id: null, cwd: "/tmp", project: null,
  started_at: "2026-12-27T10:00:00Z", duration_ms: exit_code === null ? null : 1000,
  status: exit_code === null ? "running" : "succeeded",
  bookmarked: false, tags: [], note: null, output_total: 0, output_truncated: false, git_branch: null,
  error_count: 0, warning_count: 0, tests: null, ports: [], preview: "",
});
const reason = () => useWorkspace.getState().panes[PANE]?.noBlocksReason;

it("a_shell_that_signs_its_marks_in_a_tmux_pane_gets_a_card_and_no_line_is_run_there_for_you", async () => {
  await opened(null);
  expect(reason()).toContain("no shell in it has reported to Tervin yet");
  await tell("pane://integration", { paneId: PANE, state: "reporting", host: "local" });
  expect(reason()).toBeFalsy();

  await print("\x1b]133;A\x07% \x1b]133;B\x07ls\r\n\x1b]133;C\x07there\r\n");
  await tell("block://started", block(null));
  await print("\x1b]133;D;0\x07\x1b]133;A\x07% ");
  await tell("block://finished", block(0));
  await print("");
  expect(screen.getByRole("article").getAttribute("aria-label")).toContain("ls, exit 0");
  // Another client of that tmux can type here, so no sequence of steps is run in it.
  expect(paneObservability(PANE)).toEqual({ kind: "unobserved", reason: t("tmux.unobserved") });
  // Nor does the completions menu ask this Mac's shell about it, as Tab does not.
  await print("\x1b]133;B\x07git che");
  expect(currentLine(PANE)).toBe("git che");
  expect(lineToComplete(PANE)).toBeNull();
});

it("a_command_that_starts_before_the_window_knows_the_pane_is_open_still_gets_its_card", async () => {
  let answer = (_: null) => {};
  const open = vi.spyOn(api, "tmuxCcOpenPane").mockImplementation((_pane, onOutput) => {
    output = onOutput;
    return new Promise((done) => (answer = done));
  });
  mounted();
  await waitFor(() => expect(open).toHaveBeenCalled());
  await tell("pane://integration", { paneId: PANE, state: "reporting", host: "local" });
  await print("\x1b]133;A\x07% \x1b]133;B\x07ls\r\n\x1b]133;C\x07there\r\n");
  await tell("block://started", block(null));
  await act(async () => answer(null));
  await print("\x1b]133;D;0\x07\x1b]133;A\x07% ");
  await tell("block://finished", block(0));
  await print("");
  expect(screen.getByRole("article").getAttribute("aria-label")).toContain("ls, exit 0");
  expect(reason()).toBeFalsy();
});

it("a_mark_the_host_did_not_name_draws_no_card_in_a_tmux_pane", async () => {
  await opened(null);
  await tell("pane://integration", { paneId: PANE, state: "reporting", host: "local" });
  await print("\x1b]133;A\x07% \x1b]133;B\x07ls\r\n\x1b]133;C\x07there\r\n", false);
  expect(screen.queryByRole("article")).toBeNull();
});

it("a_shell_tmux_already_had_says_so_as_it_opens_and_offers_the_line_with_no_notice", async () => {
  await opened({
    paneId: PANE, state: "unreported", kind: "subshell", target: null, configuredTarget: null, shell: "zsh",
    command: "tmux", canSetUp: true,
  } as never);
  expect(await screen.findByTestId("far-shell-offer")).toBeTruthy();
  expect(reason()).toBeTruthy();
  expect(useWorkspace.getState().notices).not.toContain(reason());
});
