/**
 * @vitest-environment jsdom
 *
 * A `.command` file from Finder (#985): what the sheet shows, and that only a press on Run,
 * through the step runner and past the host's second read, puts a line at a prompt.
 *
 * The pane is stood in for: `paneAtPrompt` and `stepPaneAccess` are what the component reads
 * of it, and a real shell taking a submitted line is `pty_roundtrip.rs`'s. The runner is real.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";

const pane = vi.hoisted(() => ({
  atPrompt: true,
  observed: { kind: "observed" } as { kind: string; reason?: string },
  submit: vi.fn(async () => {}),
}));
vi.mock("./TerminalPane", () => ({
  paneAtPrompt: () => pane.atPrompt,
  stepPaneAccess: { observe: () => pane.observed, submit: pane.submit, backendId: () => "backend" },
}));
const { CommandFileSheet, dismissCommandFile, runCommandFile, showNextCommandFile } = await import("./CommandFileSheet");

const FILE: api.CommandFile = {
  id: 7,
  path: "/w/Start Server.command",
  target: null,
  text: "#!/bin/sh\necho one\n",
  refused: null,
  from_internet: null,
  rules: null,
  line: "'/w/Start Server.command'",
  cwd: "/w",
  seal: "seal",
};
const openTab = vi.fn(() => "pane");

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  pane.atPrompt = true;
  pane.observed = { kind: "observed" };
  pane.submit.mockClear();
  openTab.mockClear();
  useWorkspace.setState({
    commandFile: null,
    bootstrapped: true,
    pendingApprovals: [],
    lastApprovalAnswer: null,
    notices: [],
    stepRun: null,
    panes: { pane: { id: "pane", title: "Shell", cwd: "/w", threadId: null, exited: false, exitCode: null, bell: false } },
  });
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "commandFileNext").mockResolvedValue(null);
  vi.spyOn(api, "commandFileClose").mockResolvedValue(undefined);
  vi.spyOn(api, "commandFileAsk").mockResolvedValue([]);
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "commandFileCheck").mockResolvedValue(undefined);
  vi.spyOn(api, "rulesEvaluate").mockResolvedValue({
    decision: { decision: "allow" },
    origin: 3,
    expanded: FILE.line,
  } as unknown as api.EvaluationResult);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const notices = () => JSON.stringify(useWorkspace.getState().notices);

describe("a .command file from Finder", () => {
  it("is_shown_whole_with_where_it_is_and_starts_nothing", () => {
    const view = render(
      <CommandFileSheet file={{ ...FILE, target: "/other/real.command", from_internet: "Safari", rules: "It deletes." }} openTab={openTab} />,
    );
    expect(view.getByTestId("command-file-path").textContent).toContain("/w/Start Server.command");
    expect(view.getByTestId("command-file-target").textContent).toContain("/other/real.command");
    expect(view.getByTestId("command-file-text").textContent).toContain("echo one");
    expect(view.getByTestId("command-file-line").textContent).toContain(FILE.line);
    const said = view.getAllByTestId("command-file-warning").map((w) => w.textContent).join("\n");
    expect(said).toContain("Safari");
    expect(said).toContain("It deletes.");
    expect(openTab).not.toHaveBeenCalled();
    expect(pane.submit).not.toHaveBeenCalled();
  });

  it("offers_no_run_for_a_refused_file_or_a_name_that_hides_part_of_itself", () => {
    const refused = render(<CommandFileSheet file={{ ...FILE, text: null, refused: "It is too large." }} openTab={openTab} />);
    expect(refused.getByTestId("command-file-refused").textContent).toContain("too large");
    expect(refused.queryByTestId("command-file-run")).toBeNull();
    cleanup();

    const turned = render(<CommandFileSheet file={{ ...FILE, path: "/w/a\u202Etxt.command" }} openTab={openTab} />);
    expect(turned.getByTestId("command-file-refused").textContent).toContain("U+202E");
    expect(turned.queryByTestId("command-file-run")).toBeNull();
  });

  it("names_a_direction_character_in_the_text", () => {
    const view = render(<CommandFileSheet file={{ ...FILE, text: "echo \u202Eevil\n" }} openTab={openTab} />);
    expect(view.getByTestId("command-file-warning").textContent).toContain("U+202E");
    expect(view.getByTestId("command-file-text").textContent).not.toContain("\u202E");
  });

  it("run_submits_the_one_line_after_the_host_read_the_file_again", async () => {
    useWorkspace.setState({ commandFile: FILE });
    const view = render(<CommandFileSheet file={FILE} openTab={openTab} />);
    await act(async () => {
      fireEvent.click(view.getByTestId("command-file-run"));
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(openTab).toHaveBeenCalledWith("/w");
    expect(api.commandFileCheck).toHaveBeenCalledWith(7, "seal", "backend");
    expect(pane.submit).toHaveBeenCalledExactlyOnceWith("pane", `${FILE.line}\r`, 3, null);
    expect(vi.mocked(api.commandFileCheck).mock.invocationCallOrder[0]!).toBeLessThan(pane.submit.mock.invocationCallOrder[0]!);
    expect(api.commandFileClose).toHaveBeenCalledWith(7);
    expect(useWorkspace.getState().commandFile).toBeNull();
    // It holds no workflow back while it runs.
    expect(useWorkspace.getState().stepRun).toBeNull();
    expect(notices()).toBe("[]");
  });

  it("a_file_that_changed_is_not_submitted_and_the_reason_is_said", async () => {
    vi.mocked(api.commandFileCheck).mockRejectedValue({ code: "command_file_changed", message: "The file changed." });
    await runCommandFile(FILE, openTab);
    expect(pane.submit).not.toHaveBeenCalled();
    expect(notices()).toContain("The file changed.");
  });

  it("a_rule_that_refuses_the_line_stops_it", async () => {
    vi.mocked(api.rulesEvaluate).mockResolvedValue({
      decision: { decision: "deny", reason: "Denied by a rule." },
      origin: 3,
      expanded: FILE.line,
    } as unknown as api.EvaluationResult);
    await runCommandFile(FILE, openTab);
    expect(pane.submit).not.toHaveBeenCalled();
    expect(api.commandFileCheck).not.toHaveBeenCalled();
    expect(notices()).toContain("Denied by a rule.");
  });

  it("nothing_is_sent_to_a_shell_that_ended_or_is_on_another_machine", async () => {
    pane.atPrompt = false;
    const at = useWorkspace.getState().panes["pane"]!;
    useWorkspace.setState({ panes: { pane: { ...at, exited: true } } });
    await runCommandFile(FILE, openTab);
    expect(notices()).toContain("ended first");
    useWorkspace.setState({ panes: { pane: { ...at, remote: true } } });
    pane.atPrompt = true;
    await runCommandFile(FILE, openTab);
    expect(notices()).toContain("another machine");
    expect(pane.submit).not.toHaveBeenCalled();
  });

  it("the_next_file_waits_until_the_one_on_screen_is_put_away", async () => {
    vi.mocked(api.commandFileNext).mockResolvedValue({ ...FILE, id: 8, seal: "other" });
    useWorkspace.setState({ commandFile: FILE });
    await showNextCommandFile();
    // Not read again under the reader: what is on screen is what its seal was made for.
    expect(useWorkspace.getState().commandFile).toBe(FILE);
    dismissCommandFile();
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(api.commandFileClose).toHaveBeenCalledWith(7);
    expect(useWorkspace.getState().commandFile?.id).toBe(8);
  });

  const answered = (requestId: string, result: string) =>
    useWorkspace.setState({ lastApprovalAnswer: { requestId, result, command: null, origin: null } as never });

  it("what_the_rules_ask_about_in_the_file_waits_for_every_answer", async () => {
    vi.mocked(api.commandFileAsk).mockResolvedValue(["r1", "r2"]);
    const run = runCommandFile(FILE, openTab);
    await vi.waitFor(() => expect(api.rulesPending).toHaveBeenCalled());
    expect(api.commandFileAsk).toHaveBeenCalledWith(7, "seal", "backend");
    answered("r2", "approved");
    await new Promise((r) => setTimeout(r, 20));
    expect(api.rulesEvaluate).not.toHaveBeenCalled();
    answered("r1", "approved");
    await run;
    expect(pane.submit).toHaveBeenCalledOnce();
  });

  it.each(["denied", "re_evaluate"])("a_%s_request_about_the_file_stops_it_and_ends_the_others", async (result) => {
    vi.mocked(api.commandFileAsk).mockResolvedValue(["r1", "r2"]);
    vi.mocked(api.rulesPending).mockResolvedValue([{ id: "r2" }] as never);
    const resolve = vi.fn(async () => null);
    useWorkspace.setState({ resolveApproval: resolve as never });
    const run = runCommandFile(FILE, openTab);
    await vi.waitFor(() => expect(useWorkspace.getState().pendingApprovals).toHaveLength(1));
    answered("r1", result);
    await run;
    expect(resolve).toHaveBeenCalledExactlyOnceWith("r2", expect.objectContaining({ outcome: "deny" }));
    expect(pane.submit).not.toHaveBeenCalled();
    expect(notices()).toContain("not approved");
  });

  it("a_line_begun_in_the_new_tab_while_the_file_was_read_again_is_not_joined", async () => {
    vi.mocked(api.commandFileCheck).mockImplementation(async () => {
      pane.atPrompt = false;
    });
    await runCommandFile(FILE, openTab);
    expect(pane.submit).not.toHaveBeenCalled();
    expect(notices()).toContain("empty prompt");
  });

  it("nothing_is_shown_before_the_last_session_is_back", async () => {
    vi.mocked(api.commandFileNext).mockResolvedValue(FILE);
    useWorkspace.setState({ bootstrapped: false });
    await showNextCommandFile();
    expect(api.commandFileNext).not.toHaveBeenCalled();
    useWorkspace.setState({ bootstrapped: true });
    await showNextCommandFile();
    expect(useWorkspace.getState().commandFile?.id).toBe(7);
  });

  it("a_slow_read_does_not_bring_back_a_file_that_was_put_away", async () => {
    let late!: (file: api.CommandFile) => void;
    vi.mocked(api.commandFileNext)
      .mockReturnValueOnce(new Promise((r) => (late = r)))
      .mockResolvedValueOnce(FILE)
      .mockResolvedValue(null);
    const slow = showNextCommandFile();
    await showNextCommandFile();
    dismissCommandFile();
    late(FILE);
    await slow;
    expect(useWorkspace.getState().commandFile).toBeNull();
  });

  it("a_direction_character_in_what_the_host_says_is_named", () => {
    const view = render(<CommandFileSheet file={{ ...FILE, from_internet: "Saf\u202Eari" }} openTab={openTab} />);
    expect(view.getByTestId("command-file-warning").textContent).not.toContain("\u202E");
  });
});
