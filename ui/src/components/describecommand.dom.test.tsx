/**
 * @vitest-environment jsdom
 *
 * Describe a command in words and get one line to read (#566).
 *
 * The Tauri boundary is the mock; the claims are what is asked of it and what reaches the
 * pane: the typed words to the endpoint chosen, nothing at all with no endpoint, and the
 * line typed with no Return only when the person fills the prompt.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { publishAltScreen } from "../lib/altscreen";
import * as clipboard from "../lib/clipboard";
import { useWorkspace } from "../lib/store";
import * as pane from "./TerminalPane";
import { DescribeCommand } from "./DescribeCommand";

function discovery(id: string, name: string, tier: string, available = true) {
  return {
    runtime_id: id,
    display_name: name,
    available,
    capabilities: { tier },
  } as unknown as api.Discovery;
}

let atPrompt = true;
const writes = vi.fn((_pane: string, _text: string) => "written" as const);

beforeEach(() => {
  atPrompt = true;
  vi.spyOn(pane, "paneAtItsPrompt").mockImplementation(() => atPrompt);
  vi.spyOn(pane, "writeToPane").mockImplementation(writes);
  // Discovery is read again on open; here it answers with what the store already holds.
  useWorkspace.setState({ refreshAgents: async () => {} });
  useWorkspace.setState({
    describeCommandOpen: true,
    activeTabId: "t",
    tabs: [{ id: "t", title: "Shell", titlePinned: false, root: null, activePaneId: "p", zoomedPaneId: null }],
    agentsDiscovery: {
      discovered: [
        discovery("claude-code", "Claude Code", "structured"),
        discovery("local-1234", "LM Studio", "conversational"),
        discovery("local-11434", "Ollama", "conversational"),
        discovery("local-8080", "Nothing", "conversational", false),
      ],
      import_candidates: [],
    },
  });
});

afterEach(() => {
  cleanup();
  publishAltScreen("p", false);
  writes.mockClear();
  vi.restoreAllMocks();
});

function byTestId(id: string): HTMLElement | null {
  return document.body.querySelector(`[data-testid="${id}"]`);
}

function buttons(): HTMLButtonElement[] {
  return [...document.body.querySelectorAll("button")];
}

describe("Describing a command", () => {
  it("offers_only_model_endpoints_that_answered_and_sends_the_words_to_the_chosen_one", async () => {
    const propose = vi.spyOn(api, "proposeCommandLine").mockResolvedValue("du -sh *");
    render(<DescribeCommand />);

    const offered = buttons().filter((b) => b.hasAttribute("aria-pressed")).map((b) => b.textContent);
    // An agent that can act is not offered, and neither is an endpoint that did not answer.
    expect(offered).toEqual(["LM Studio", "Ollama"]);

    fireEvent.click(buttons().find((b) => b.textContent === "Ollama")!);
    expect(byTestId("describe-command-sends")?.textContent).toContain("to Ollama");
    const input = byTestId("describe-command-input")!;
    fireEvent.change(input, { target: { value: "size of each folder here" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });

    expect(propose).toHaveBeenCalledWith("local-11434", "size of each folder here");
    await waitFor(() => expect(byTestId("describe-command-line")?.textContent).toBe("du -sh *"));
    // Asking typed nothing: the line is there to be read.
    expect(writes).not.toHaveBeenCalled();

    fireEvent.click(byTestId("describe-command-fill")!);
    expect(writes).toHaveBeenCalledWith("p", "du -sh *");
    expect(useWorkspace.getState().describeCommandOpen).toBe(false);
  });

  it("says_so_and_sends_nothing_when_no_endpoint_answers", async () => {
    const propose = vi.spyOn(api, "proposeCommandLine");
    useWorkspace.setState({
      agentsDiscovery: { discovered: [discovery("claude-code", "Claude Code", "structured")], import_candidates: [] },
    });
    render(<DescribeCommand />);
    expect(byTestId("describe-command-none")?.textContent).toContain("No model endpoint is answering");
    const input = byTestId("describe-command-input")!;
    fireEvent.change(input, { target: { value: "list files" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(propose).not.toHaveBeenCalled();
  });

  it("never_sends_on_cmd_enter_while_composing_or_while_a_request_is_out", async () => {
    let answer: (line: string) => void = () => {};
    const propose = vi
      .spyOn(api, "proposeCommandLine")
      .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    render(<DescribeCommand />);
    const input = byTestId("describe-command-input")!;
    fireEvent.change(input, { target: { value: "list files" } });

    // ⌘Enter fills an answer; with none on screen it sends nothing.
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", repeat: true });
    expect(propose).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(propose).toHaveBeenCalledTimes(1);
    await act(async () => answer("ls"));
  });

  it("drops_an_answer_to_an_earlier_question_and_cannot_fill_it", async () => {
    let answer: (line: string) => void = () => {};
    vi.spyOn(api, "proposeCommandLine").mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );
    render(<DescribeCommand />);
    const input = byTestId("describe-command-input")!;
    fireEvent.change(input, { target: { value: "list files" } });
    fireEvent.keyDown(input, { key: "Enter" });
    // The question changes while the first answer is still out.
    fireEvent.change(input, { target: { value: "show the date" } });
    await act(async () => answer("ls"));

    expect(byTestId("describe-command-line")).toBeNull();
    expect(byTestId("describe-command-fill")).toHaveProperty("disabled", true);
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    expect(writes).not.toHaveBeenCalled();
  });

  it("says_discovery_failed_and_offers_to_look_again_rather_than_waiting", async () => {
    const refresh = vi.fn(async () => {});
    useWorkspace.setState({ agentsDiscovery: null, refreshAgents: refresh });
    render(<DescribeCommand />);
    await waitFor(() => expect(byTestId("describe-command-unread")).not.toBeNull());
    expect(refresh).toHaveBeenCalledTimes(1);
    fireEvent.click(buttons().find((b) => b.textContent === "Look again")!);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("shows_the_reason_when_the_endpoint_gives_no_line", async () => {
    vi.spyOn(api, "proposeCommandLine").mockRejectedValue({ code: "propose_command_line", message: "model not found" });
    render(<DescribeCommand />);
    const input = byTestId("describe-command-input")!;
    fireEvent.change(input, { target: { value: "list files" } });
    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    await waitFor(() => expect(byTestId("describe-command-failed")?.textContent).toContain("model not found"));
    expect(byTestId("describe-command-fill")).toHaveProperty("disabled", true);
  });

  it.each([
    ["a_full_screen_program", () => publishAltScreen("p", true), "full-screen program"],
    // `less -X` keeps the ordinary screen, and zsh's `read -sk` hides its question from the terminal.
    ["a_program_that_shows_neither", () => void (atPrompt = false), "sees no prompt"],
    ["a_password_question", () => useWorkspace.setState({ panes: { p: { id: "p", secureInput: true } } as never }), "does not echo"],
  ])("types_nothing_into_%s_and_leaves_the_line_to_copy", async (_name, begin, says) => {
    vi.spyOn(api, "proposeCommandLine").mockResolvedValue("du -sh *");
    const written = vi.spyOn(clipboard, "writeClipboard").mockResolvedValue(true);
    render(<DescribeCommand />);
    const input = byTestId("describe-command-input")!;
    fireEvent.change(input, { target: { value: "sizes" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(byTestId("describe-command-line")).not.toBeNull());
    expect(byTestId("describe-command-held")).toBeNull();

    act(begin);
    // Before the sheet has looked again, the press does.
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    expect(writes).not.toHaveBeenCalled();
    await waitFor(() => expect(byTestId("describe-command-held")?.textContent).toContain(says));
    expect(byTestId("describe-command-fill")).toHaveProperty("disabled", true);
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    expect(writes).not.toHaveBeenCalled();
    expect(useWorkspace.getState().describeCommandOpen).toBe(true);

    fireEvent.click(buttons().find((b) => b.textContent === "Copy")!);
    await waitFor(() => expect(written).toHaveBeenCalledWith("du -sh *"));
  });
});
