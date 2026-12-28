/**
 * @vitest-environment jsdom
 *
 * Copying to and from a host (#1012): what a person reads, and that nothing runs it for them.
 * That the line copies what it names is proven in `crates/session-manager/tests/real_copy.rs`.
 */

import { execFileSync } from "node:child_process";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { copyLine } from "../lib/hostcopy";
import { useWorkspace } from "../lib/store";
import { HostCopySheet } from "./HostCopy";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const ARGV = ["scp", "-s", "-r", "prod:/srv/two words", "/Users/me/Downloads/two words"];
const LINE = "scp -s -r 'prod:/srv/two words' '/Users/me/Downloads/two words'";
const panes = () => Object.values(useWorkspace.getState().panes);

beforeEach(() => {
  useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null, environment: { shell: "zsh", project_root: "/p" } as never });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows the whole command, and a press leaves it waiting in a new pane of this Mac's own shell", async () => {
  const plan = vi.spyOn(api, "hostCopyPlan").mockResolvedValue({ argv: ARGV, notes: ["scp does not ask."] });
  const write = vi.spyOn(api, "ptyWrite");
  const opened = vi.fn();
  render(<HostCopySheet alias="prod" onClose={() => {}} onOpened={opened} />);
  fireEvent.change(screen.getByLabelText(/File or folder on prod/), { target: { value: "/srv/two words" } });
  fireEvent.click(screen.getByText("Show the command"));
  expect((await screen.findByTestId("host-copy-line")).textContent).toBe(LINE);
  expect(screen.getByText("scp does not ask.")).toBeDefined();
  expect(panes()).toEqual([]);

  fireEvent.click(screen.getByText("Open a pane with it"));
  await waitFor(() => expect(opened).toHaveBeenCalled());
  expect(plan).toHaveBeenCalledTimes(2);
  expect(panes()).toHaveLength(1);
  // No program, so a restart brings back a shell and never the copy.
  expect(panes()[0]).toMatchObject({ pendingCommand: LINE });
  expect(panes()[0]?.program).toBeUndefined();
  expect(write).not.toHaveBeenCalled();
});

it("opens nothing when a file with that name appeared after the command was shown", async () => {
  vi.spyOn(api, "hostCopyPlan")
    .mockResolvedValueOnce({ argv: ARGV, notes: [] })
    .mockRejectedValueOnce({ code: "copy", message: "/x already exists" });
  render(<HostCopySheet alias="prod" onClose={() => {}} onOpened={() => {}} />);
  fireEvent.click(screen.getByText("Show the command"));
  fireEvent.click(await screen.findByText("Open a pane with it"));
  expect((await screen.findByRole("alert")).textContent).toContain("already exists");
  expect(panes()).toEqual([]);
  expect(screen.queryByTestId("host-copy-line")).toBeNull();
});

it("a_line_reads_back_as_the_same_words_in_a_real_shell_or_is_not_written", () => {
  const words = ["it's", "a\\[1]", "$(id) `id`", "-rf", "a,b @x", "!!"];
  for (const word of words) {
    const argv = ["printf", "%s\\n", `prod:${word}`, `/tmp/${word}`];
    const out = execFileSync("/bin/sh", ["-c", copyLine(argv, "zsh")!], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
    expect(out).toBe(`prod:${word}\n/tmp/${word}\n`);
  }
  for (const shell of ["fish", "nushell", "pwsh", null]) {
    expect(copyLine(["scp", "it's", "x"], shell)).toBeNull();
    expect(copyLine(["scp", "a,b", "x"], shell)).toBe("scp 'a,b' 'x'");
  }
});
