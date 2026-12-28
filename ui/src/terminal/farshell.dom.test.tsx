/**
 * @vitest-environment jsdom
 *
 * Setting up a shell inside a pane's own (#994), through a real pane: the host's events and marks
 * arrive as they do from it, and the claims are what is offered, what is sent, and what a card
 * from that shell may not do. Only the Tauri boundary is stood in for; a real shell's side is held
 * in `crates/tervin-app/tests/far_shell.rs`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, currentLine, paneObservability } from "../components/TerminalPane";
import { fromItsShell } from "../signedmarks.harness";
import { CompletionMenu } from "../components/CompletionMenu";
import { setUpShell } from "./farshell";

const PANE = "pane_far";
const LINE = " [ -n \"$BASH_VERSION$ZSH_VERSION\" ] && eval 'far=ab12'";
const REFUSED = "Something is typed at the prompt. Nothing was sent.";

let opened = 0;
let backend = "";
let feed: ((bytes: Uint8Array) => void) | null = null;
// Kept across tests, because `farshell.ts` listens once for the life of the window.
const heard: Record<string, ((payload: unknown) => void)[]> = {};
const send = vi.fn<(line: string) => Promise<void>>();
const offer = vi.fn<() => Promise<api.FarShellOffer>>();
const write = vi.fn();

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  global.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.matchMedia ??= (media: string) => ({
    matches: false,
    media,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});

beforeEach(async () => {
  backend = `backend_far_${++opened}`;
  window.localStorage.setItem("tervin.renderer.force", "dom");
  for (const quiet of ["ptyResize", "ptyClose", "uiLog"] as const) {
    vi.spyOn(api, quiet).mockResolvedValue(undefined as never);
  }
  write.mockReset();
  vi.spyOn(api, "ptyWrite").mockImplementation(async (...args) => write(...args));
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  offer.mockReset().mockResolvedValue({ line: LINE, command: "ssh build", shell: null, waitSeconds: 10 });
  send.mockReset().mockResolvedValue(undefined);
  vi.spyOn(api, "farShellOffer").mockImplementation(() => offer());
  vi.spyOn(api, "farShellSetUp").mockImplementation((_pane, line) => send(line));
  vi.spyOn(api, "on").mockImplementation((async (name: string, listener: (payload: unknown) => void) => {
    (heard[name] ??= []).push(listener);
    return () => {};
  }) as never);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return { pane_id: backend, shell: "zsh", integration_installed: true, integration_note: null } as never;
  });
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: { [PANE]: { id: PANE, title: "zsh", cwd: "/", remote: false, exited: false } },
    tabs: [{ id: "t", title: "zsh", root: { type: "leaf", paneId: PANE }, activePaneId: PANE }],
    activeTabId: "t",
  } as never);
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.backendId).toBe(backend));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tell = (name: string, payload: unknown) =>
  act(async () => {
    for (const listener of heard[name] ?? []) listener(payload);
    await Promise.resolve();
  });
const print = (text: string) =>
  act(async () => {
    feed!(new TextEncoder().encode(text));
    await new Promise((done) => setTimeout(done, 30));
  });
const inside = (state: string, canSetUp = true) =>
  tell("pane://integration", {
    paneId: backend,
    state,
    kind: "ssh",
    target: "build",
    configuredTarget: null,
    shell: null,
    command: "ssh build",
    canSetUp,
  });

describe("a shell inside a pane's own", () => {
  it("is_offered_only_where_the_host_says_it_can_be_set_up", async () => {
    expect(screen.queryByTestId("far-shell-offer")).toBeNull();
    await inside("unreported", false);
    expect(screen.queryByTestId("far-shell-offer")).toBeNull();
    await inside("unreported");
    expect(screen.getByTestId("far-shell-offer")).toBeTruthy();
    // A shell with marks of its own is the same shell.
    await tell("pane://integration", { paneId: backend, state: "unsigned" });
    expect(screen.getByTestId("far-shell-offer")).toBeTruthy();
    await tell("pane://integration", { paneId: backend, state: "reporting", host: "local" });
    expect(screen.queryByTestId("far-shell-offer")).toBeNull();
  });

  it("is_sent_nothing_until_the_whole_line_was_shown_and_pressed", async () => {
    await inside("unreported");
    write.mockClear();
    fireEvent.click(screen.getByTestId("far-shell-offer"));
    const line = await screen.findByTestId("far-shell-line");
    expect(line.textContent).toBe(LINE);
    expect(screen.getByText(/bash is told to drop the line.*zsh keeps it/)).toBeTruthy();
    expect(send).not.toHaveBeenCalled();

    const press = screen.getByRole("button", { name: "Send this line" });
    expect(document.activeElement, "a Return would send it unread").not.toBe(press);
    fireEvent.click(press);
    expect(send.mock.calls).toEqual([[LINE]]);
    expect(write, "the window sends no line and no Return of its own").not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId("far-shell")).toBeNull());
  });

  it("says_why_nothing_was_sent_and_one_press_spends_the_line", async () => {
    await inside("unreported");
    send.mockRejectedValue({ code: "far_shell_busy", message: REFUSED });
    fireEvent.click(screen.getByTestId("far-shell-offer"));
    fireEvent.click(await screen.findByRole("button", { name: "Send this line" }));
    expect(await screen.findByText(REFUSED)).toBeTruthy();
    expect(screen.queryByTestId("far-shell-line")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByTestId("far-shell-line");
    expect(offer).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByTestId("far-shell"), { key: "Escape" });
    expect(screen.queryByTestId("far-shell")).toBeNull();
  });

  it("the_ssh_that_led_there_keeps_its_own_card_and_ends_when_it_does", async () => {
    const block = (id: string, command: string, exit_code: number | null, host = "local") => ({
      id, command, exit_code, host, pane_id: backend, thread_id: null, cwd: "/", project: null,
      started_at: "2026-12-27T10:00:00Z", duration_ms: exit_code === null ? null : 1000,
      status: exit_code === null ? "running" : exit_code ? "failed" : "succeeded",
      bookmarked: false, tags: [], note: null, output_total: 0, output_truncated: false, git_branch: null,
      error_count: 0, warning_count: 0, tests: null, ports: [], preview: "",
    });
    const cards = () => screen.getAllByRole("article").map((card) => card.getAttribute("aria-label"));
    await print("\x1b]133;A\x07% \x1b]133;B\x07ssh build\r\n\x1b]133;C\x07Welcome\r\n");
    await tell("block://started", block("own", "ssh build", null));
    await inside("set_up");
    await print("\x1b]133;A;far=ab12\x07$ \x1b]133;B;far=ab12\x07ls\r\n\x1b]133;C;far=ab12\x07there\r\n");
    await tell("block://started", block("far", "ls", null, "ssh build"));
    await print("\x1b]133;D;0;far=ab12\x07\x1b]133;A;far=ab12\x07$ ");
    await tell("block://finished", block("far", "ls", 0, "ssh build"));
    await print("");
    expect(cards()).toEqual([expect.stringContaining("ssh build, Still running"), expect.stringContaining("ls, exit 0")]);

    await print("bye\r\n\x1b]133;D;7\x07\x1b]133;A\x07% \x1b]133;B\x07");
    await tell("block://finished", block("own", "ssh build", 7));
    await print("");
    expect(cards()).toEqual([expect.stringContaining("ssh build, exit 7"), expect.stringContaining("ls, exit 0")]);
  });

  it("a_line_that_went_unanswered_after_its_panel_was_closed_is_still_said", async () => {
    await inside("unreported");
    let fail = (_: unknown) => {};
    send.mockImplementation(() => new Promise((_, no) => (fail = no)));
    fireEvent.click(screen.getByTestId("far-shell-offer"));
    fireEvent.click(await screen.findByRole("button", { name: "Send this line" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => fail({ code: "far_shell_silent", message: "It did not work." }));
    expect(useWorkspace.getState().notices).toContain("It did not work.");
  });

  it("has_no_line_read_at_its_prompt_and_the_pane_does_not_say_it_sees_what_runs", async () => {
    await inside("set_up");
    await print("\x1b]133;A;far=ab12\x07build$ \x1b]133;B;far=ab12\x07rm");
    expect(currentLine(PANE)).toBeNull();
    const seen = paneObservability(PANE);
    expect(seen.kind).toBe("unobserved");
    expect(seen.kind === "unobserved" && seen.reason).toContain("Tervin cannot check it");
    expect(screen.queryByText(/shell integration on/)).toBeNull();
    // The pane's own shell is back.
    await tell("pane://integration", { paneId: backend, state: "reporting", host: "local" });
    await print("\r\n\x1b]133;A\x07% \x1b]133;B\x07ls");
    expect(currentLine(PANE)).toBe("ls");
    expect(paneObservability(PANE).kind).toBe("observed");
  });

  describe("asked for completions (#1033)", () => {
    const fill = vi.fn<(rest: string) => Promise<void>>();
    async function menu(answer: () => Promise<api.FarShellOffers>) {
      const ask = vi.spyOn(api, "farShellComplete").mockReset().mockImplementation(answer);
      fill.mockReset().mockResolvedValue(undefined);
      vi.spyOn(api, "farShellFill").mockImplementation((_pane, rest) => fill(rest));
      await inside("set_up");
      write.mockClear();
      const subject = { paneId: PANE, line: null, cwd: "/", far: setUpShell(backend) };
      expect(subject.far).toEqual({ backendId: backend, command: "ssh build" });
      useWorkspace.setState({ completionMenu: subject, notices: [] } as never);
      render(<CompletionMenu subject={subject} />);
      await waitFor(() => expect(ask).toHaveBeenCalledTimes(1));
      await act(async () => new Promise((done) => setTimeout(done, 0)));
    }
    const rows = () => screen.queryAllByTestId("completion-candidate").map((row) => row.textContent);

    it("draws_what_that_shell_offered_as_its_word_and_the_host_types_the_choice", async () => {
      const local = vi.spyOn(api, "shellComplete");
      const rules = vi.spyOn(api, "commandInspect");
      await menu(async () =>
        ({ line: "cat ~/no", names: ["~/notes.md", "~/no\u202eok", "~/no;reboot", "~/no te"], cut: true }),
      );
      expect(screen.getByTestId("completion-line").textContent).toBe("cat ~/no");
      expect(rows()).toEqual(["~/notes.md", "~/noU+202Eok"]);
      const from = screen.getByTestId("completion-source").textContent;
      expect(from).toContain("The shell inside `ssh build` offered these");
      expect(from).toContain("some are missing");
      expect(from).toContain("2 names need quoting");
      expect(local).not.toHaveBeenCalled();
      expect(rules, "Rules cannot name that place").not.toHaveBeenCalled();

      fireEvent.keyDown(screen.getByTestId("completion-filter"), { key: "Enter" });
      expect(fill).toHaveBeenCalledWith("tes.md");
      await waitFor(() => expect(useWorkspace.getState().completionMenu).toBeNull());
      expect(write, "the window types nothing itself").not.toHaveBeenCalled();
    });

    it("says_why_nothing_was_offered_and_why_a_choice_was_not_typed", async () => {
      await menu(() => Promise.reject({ code: "far_shell_no_key", message: "It cannot be asked." }));
      expect(screen.getByTestId("completion-empty").textContent).toBe("It cannot be asked.");
      cleanup();
      await menu(() => Promise.resolve({ line: "zz", names: [], cut: false }));
      expect(screen.getByTestId("completion-empty").textContent).toContain("offered nothing for this line");
      cleanup();
      await menu(() => Promise.resolve({ line: "l", names: ["ls"], cut: false }));
      expect(document.body.innerHTML, "beside a name").not.toContain("offered nothing");
      fill.mockRejectedValue({ code: "far_shell_changed", message: "The line changed." });
      fireEvent.keyDown(screen.getByTestId("completion-filter"), { key: "Enter" });
      await waitFor(() =>
        expect(useWorkspace.getState().notices).toContain("The line changed."),
      );
      expect(useWorkspace.getState().completionMenu).not.toBeNull();
    });
  });
});
