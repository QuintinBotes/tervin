/**
 * @vitest-environment jsdom
 *
 * Copying to and from a host (#1012): what a person reads, and that nothing runs it for them.
 * That the line copies what it names is proven in `crates/session-manager/tests/real_copy.rs`.
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { copyLine } from "../lib/hostcopy";
import { useWorkspace } from "../lib/store";
import { HostCopySheet } from "./HostCopy";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

const MAKE = "/Users/me/Downloads/new one";
const ARGV = ["scp", "-s", "prod:/srv/two words", `${MAKE}/two words`];
const LINE = `/bin/mkdir '${MAKE}' && scp -s 'prod:/srv/two words' '${MAKE}/two words'`;
const panes = () => Object.values(useWorkspace.getState().panes);

beforeEach(() => {
  useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null, environment: { shell: "zsh", project_root: "/p" } as never });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows the whole command, and a press leaves it waiting in a new pane of this Mac's own shell", async () => {
  // The host's side names another folder to arrive in at each asking.
  const plan = vi
    .spyOn(api, "hostCopyPlan")
    .mockResolvedValueOnce({ make: MAKE, argv: ARGV, then: [], notes: ["scp does not ask."], names: [], left_out: [] })
    .mockResolvedValueOnce({ make: "/another", argv: ARGV, then: [], notes: [], names: [], left_out: [] });
  const write = vi.spyOn(api, "ptyWrite");
  const opened = vi.fn();
  render(<HostCopySheet alias="prod" onClose={() => {}} onOpened={opened} />);
  fireEvent.change(screen.getByLabelText(/File on prod/), { target: { value: "/srv/two words" } });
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

it("opens nothing when the new folder's name was taken after the command was shown", async () => {
  vi.spyOn(api, "hostCopyPlan")
    .mockResolvedValueOnce({ make: MAKE, argv: ARGV, then: [], notes: [], names: [], left_out: [] })
    .mockRejectedValueOnce({ code: "copy", message: "/x already exists" });
  render(<HostCopySheet alias="prod" onClose={() => {}} onOpened={() => {}} />);
  fireEvent.click(screen.getByText("Show the command"));
  fireEvent.click(await screen.findByText("Open a pane with it"));
  expect((await screen.findByRole("alert")).textContent).toContain("already exists");
  expect(panes()).toEqual([]);
  expect(screen.queryByTestId("host-copy-line")).toBeNull();
});

it("opens nothing on the way there when the command is no longer the one shown", async () => {
  vi.spyOn(api, "hostCopyPlan")
    .mockResolvedValueOnce({ make: null, argv: ["scp", "-s", "/x", "prod:"], then: [], notes: [], names: [], left_out: [] })
    .mockResolvedValue({ make: null, argv: ["scp", "-s", "-r", "/x", "prod:"], then: [], notes: [], names: [], left_out: [] });
  render(<HostCopySheet alias="prod" onClose={() => {}} onOpened={() => {}} />);
  fireEvent.click(screen.getByText("To prod"));
  fireEvent.click(screen.getByText("Show the command"));
  fireEvent.click(await screen.findByText("Open a pane with it"));
  await waitFor(() => expect(screen.getByTestId("host-copy-line").textContent).toContain("-r"));
  expect(panes()).toEqual([]);
});

it("a folder's names are asked for on a press, drawn whole, and the line opened is the one that was read", async () => {
  const argv = ["sftp", "-o", "BatchMode=no", "-b", "/tmp/list.sftp", "prod"];
  const folder = vi
    .spyOn(api, "hostCopyFolder")
    .mockRejectedValueOnce({ code: "copy", message: "Report.txt and report.txt" })
    .mockResolvedValue({ make: MAKE, argv, then: ["/bin/mv", "-n", MAKE, "/x/site"], notes: [], names: ["sub/", "sub/one"], left_out: ["link"] });
  render(<HostCopySheet alias="prod" onClose={() => {}} onOpened={() => {}} />);
  fireEvent.click(screen.getByText("Folder from prod"));
  fireEvent.change(screen.getByLabelText(/Folder on prod/), { target: { value: "site" } });
  expect(folder).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Show the command"));
  expect((await screen.findByRole("alert")).textContent).toContain("Report.txt and report.txt");
  expect(screen.queryByText("Open a pane with it")).toBeNull();

  fireEvent.click(screen.getByLabelText(/Leave out links/));
  fireEvent.click(screen.getByText("Show the command"));
  expect((await screen.findByRole("region", { name: "2 names to copy" })).textContent).toContain("sub/one");
  expect(screen.getByRole("region", { name: "One name left out" }).textContent).toContain("link");
  expect(folder.mock.calls.map(([, leaveOut]) => leaveOut)).toEqual([false, true]);
  fireEvent.click(screen.getByText("Open a pane with it"));
  await waitFor(() => expect(panes()).toHaveLength(1));
  // Not asked again: another reading could be another list than the one on screen.
  expect(folder).toHaveBeenCalledTimes(2);
  expect(panes()[0]?.pendingCommand).toBe(`/bin/mkdir '${MAKE}' && sftp -o 'BatchMode=no' -b /tmp/list.sftp prod && /bin/mv -n '${MAKE}' /x/site`);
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

it("a_download_starts_only_where_its_folder_was_newly_made_and_replaces_nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "it's new "));
  const folder = join(dir, "a b");
  // `cp` stands in for `scp`; the real one is driven in real_copy.rs.
  writeFileSync(join(dir, "theirs"), "theirs");
  const line = copyLine(["cp", join(dir, "theirs"), join(folder, "f")], "zsh", folder)!;
  const run = () => execFileSync("/bin/sh", ["-c", line], { stdio: "ignore" });
  run();
  expect(readFileSync(join(folder, "f"), "utf8")).toBe("theirs");
  writeFileSync(join(folder, "f"), "mine");
  expect(run).toThrow();
  expect(readFileSync(join(folder, "f"), "utf8")).toBe("mine");
  rmSync(dir, { recursive: true });
  for (const shell of ["nu", "nushell", "pwsh", null]) expect(copyLine(["scp", "a", "b"], shell, "/n")).toBeNull();
  expect(copyLine(["scp", "a", "b"], "fish", "/n")).toBe("'/bin/mkdir' '/n' && scp 'a' 'b'");
});
