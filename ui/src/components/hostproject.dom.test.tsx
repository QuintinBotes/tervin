/**
 * @vitest-environment jsdom
 *
 * Files, Git and text on a host, in the window (spec 057, slice 2).
 *
 * What the host is sent and what it answers is proven against a real `sshd` and `git` in
 * `crates/tervin-app/tests/remote_read.rs`. Here only the Tauri boundary is stubbed, and the claim is
 * about what is asked, when, and what a person reads.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useHostRead } from "../lib/hostread";
import { useWorkspace } from "../lib/store";
import { HostNote } from "./HostNote";
import { HostProject } from "./HostProject";
import { HostText } from "./HostText";

const SESSION = "tervin-0123456789ab";
const AT = "2026-12-28T10:00:00Z";
const SHEET: api.HostReadSheet = {
  session: SESSION,
  alias: "build-box",
  folder: "/srv/app",
  resolved: "you@10.0.0.4 port 22",
  hostKeys: ["SHA256:abc"],
  commandLine: "'sh' '-s'",
  options: "-o ForwardAgent=no",
  start: "export LC_ALL=C",
  reads: [{ what: "Lists one folder", script: "for name in *" }, { what: "Git status", script: "g status" }],
  crosses: ["Runs only these scripts on build-box."],
};

const answer = (found: api.HostFound, notes: string[] = []): api.HostReadAnswer => ({ found, notes, at: AT });
const entry = (name: string, more: Partial<api.HostEntry> = {}): api.HostEntry => ({
  name, is_dir: false, symlink: false, opens: true, ...more,
});

let answers: (ask: api.HostAsk) => api.HostReadAnswer | Promise<api.HostReadAnswer>;

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  answers = () => answer({ kind: "folder", entries: [entry("src", { is_dir: true }), entry("a.txt"), entry("pipe", { opens: false })] }, ["Cut off after 2000 entries. There are more."]);
  vi.spyOn(api, "remoteReadSheet").mockResolvedValue([SHEET, null]);
  vi.spyOn(api, "remoteReadAgree").mockResolvedValue("yes");
  vi.spyOn(api, "remoteRead").mockImplementation(async (_, _yes, ask) => answers(ask));
  vi.spyOn(api, "fsReadText");
  vi.spyOn(api, "fsListDir");
  useHostRead.setState({}, true);
  useWorkspace.setState({
    hostText: null,
    tabs: [{ id: "t", activePaneId: "p" }] as never,
    activeTabId: "t",
    panes: { p: { id: "p", remote: true, sshProfile: "build-box", tmuxCc: { connectionId: "c", kept: SESSION } } } as never,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Panel({ view = "files" as "files" | "changes" }) {
  const hostText = useWorkspace((s) => s.hostText);
  return (
    <>
      <HostProject view={view}>
        <HostNote of={view === "files" ? "files" : "git"} />
        <p>this Mac&apos;s own</p>
      </HostProject>
      {hostText && <HostText shown={hostText} />}
    </>
  );
}

async function agreed(view: "files" | "changes" = "files") {
  render(<Panel view={view} />);
  fireEvent.click(screen.getByText(view === "files" ? "Read files on build-box" : "Read Git on build-box"));
  fireEvent.click(await screen.findByText("Agree and read"));
  await waitFor(() => expect(api.remoteRead).toHaveBeenCalledTimes(1));
}

it("reads_nothing_until_every_script_was_shown_and_agreed_to", async () => {
  render(<Panel />);
  expect(screen.getByText("These are files on this Mac. This pane is on build-box.")).toBeTruthy();
  expect(api.remoteReadSheet).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Read files on build-box"));
  const sheet = await screen.findByTestId("host-read-sheet");
  await screen.findByText("Agree and read");
  for (const part of [SHEET.folder, SHEET.resolved, SHEET.start, SHEET.options, ...SHEET.hostKeys, ...SHEET.crosses, ...SHEET.reads.flatMap((r) => [r.what, r.script])]) {
    expect(sheet.textContent).toContain(part);
  }
  expect(api.remoteRead).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Agree and read"));
  expect(await screen.findByText("a.txt")).toBeTruthy();
  expect(vi.mocked(api.remoteReadAgree).mock.calls[0]![0]).toEqual(SHEET);
  expect(vi.mocked(api.remoteRead).mock.calls).toEqual([[SESSION, "yes", { kind: "folder", path: "" }]]);
  expect(screen.getByTestId("host-read-says").textContent).toContain("What build-box answered at");
  expect(screen.getByText("Cut off after 2000 entries. There are more.")).toBeTruthy();
});

it("a_file_there_is_drawn_from_what_was_sent_and_no_path_is_opened_on_this_mac", async () => {
  await agreed();
  answers = (ask) => (ask.kind === "file" ? answer({ kind: "file", text: "from there\n" }) : answer({ kind: "folder", entries: [entry("in.rs")] }));
  fireEvent.click(await screen.findByText("src"));
  fireEvent.click(await screen.findByText("in.rs"));
  expect((await screen.findByTestId("host-text")).textContent).toContain("from there");
  expect(vi.mocked(api.remoteRead).mock.calls.slice(1).map((c) => c[2])).toEqual([
    { kind: "folder", path: "src" },
    { kind: "file", path: "src/in.rs" },
  ]);
  expect(useWorkspace.getState().markdownFile).toBeNull();
  expect(api.fsReadText).not.toHaveBeenCalled();
  expect(api.fsListDir).not.toHaveBeenCalled();

  // A pipe or a name that is not text is there and is not asked for.
  fireEvent.click(screen.getByText("pipe"));
  expect(api.remoteRead).toHaveBeenCalledTimes(3);
});

it("a_changed_file_opens_as_its_diff_and_an_untracked_one_as_the_file_under_the_folder", async () => {
  const file = (path: string, more: Partial<api.FileStatus>): api.FileStatus => ({
    path, original_path: null, stage: "unstaged", index_change: null, worktree_change: "modified", ...more,
  });
  const status = {
    root: "/srv", branch: "trunk", head_sha: null, detached: false, upstream: null, ahead: 0, behind: 0, dirty: true, operation_in_progress: null,
    files: [
      file("app/new.rs", { original_path: "app/old.rs" }),
      file("app/fresh", { stage: "untracked", worktree_change: "untracked" }),
      file("other/fresh", { stage: "untracked", worktree_change: "untracked" }),
    ],
  } as api.RepoStatus;
  answers = (ask) => {
    if (ask.kind === "status") return answer({ kind: "status", status, prefix: "app/" });
    if (ask.kind === "file") return answer({ kind: "file", text: "x" });
    return answer({ kind: "diff", files: [] });
  };
  await agreed("changes");
  expect(await screen.findByText("trunk")).toBeTruthy();
  // It writes nothing there, so it offers nothing that would.
  expect(screen.queryByText("Stage all")).toBeNull();

  fireEvent.click(screen.getByText("app/old.rs → app/new.rs"));
  await screen.findByText(/reports no change in the text/);
  fireEvent.click(screen.getByText("app/fresh"));
  await waitFor(() => expect(api.remoteRead).toHaveBeenCalledTimes(3));
  fireEvent.click(screen.getByText("other/fresh"));
  expect((await screen.findByText(/is outside app\//)).textContent).toContain("Use the shell");
  expect(vi.mocked(api.remoteRead).mock.calls.slice(1).map((c) => c[2])).toEqual([
    { kind: "diff", path: "app/new.rs", from: "app/old.rs", staged: false },
    { kind: "file", path: "fresh" },
  ]);
});

it("a_search_is_one_press_and_typing_asks_nothing", async () => {
  await agreed();
  fireEvent.click(screen.getByText("Search"));
  fireEvent.change(screen.getByLabelText("Search build-box"), { target: { value: "needle" } });
  expect(api.remoteRead).toHaveBeenCalledTimes(1);
  answers = () => answer({ kind: "hits", hits: [{ path: "src/a.rs", opens: true, line: 7, text: "  needle" }] });
  fireEvent.click(screen.getByText("In text"));
  expect((await screen.findByText("needle")).closest("button")!.textContent).toContain("src/a.rs:7");
  answers = () => answer({ kind: "hits", hits: [] });
  fireEvent.click(screen.getByText("In names"));
  await screen.findByText(/Nothing found on build-box/);
  expect(vi.mocked(api.remoteRead).mock.calls.slice(1).map((c) => c[2])).toEqual([
    { kind: "text", words: "needle" },
    { kind: "names", words: "needle" },
  ]);
});

it("a_refused_read_says_why_and_a_second_press_while_one_is_out_is_answered", async () => {
  await agreed();
  await screen.findByText("a.txt");
  let settle!: (e: unknown) => void;
  answers = () => new Promise((_, no) => { settle = no; });
  fireEvent.click(screen.getByText("a.txt"));
  expect(screen.getByTestId("host-read-says").textContent).toBe("Asking build-box…");
  fireEvent.click(screen.getByText("a.txt"));
  expect(screen.getByRole("alert").textContent).toContain("still reading");
  expect(api.remoteRead).toHaveBeenCalledTimes(2);
  await act(async () => settle({ code: "host_cut", message: "The connection to build-box ended." }));
  expect(screen.getByRole("alert").textContent).toContain("The connection to build-box ended.");
});

it("a_file_that_arrives_after_the_person_went_to_another_pane_does_not_open_over_it", async () => {
  await agreed();
  await screen.findByText("a.txt");
  let settle!: (a: api.HostReadAnswer) => void;
  answers = () => new Promise((yes) => { settle = yes; });
  fireEvent.click(screen.getByText("a.txt"));
  act(() => useWorkspace.setState((s) => ({ tabs: [...s.tabs, { id: "u", activePaneId: "q" }] as never, activeTabId: "u" })));
  await act(async () => settle(answer({ kind: "file", text: "late" })));
  expect(useWorkspace.getState().hostText).toBeNull();
});

it("an_answer_or_a_yes_that_comes_after_show_this_mac_changes_nothing_on_screen", async () => {
  await agreed();
  await screen.findByText("a.txt");
  let settle!: (a: api.HostReadAnswer) => void;
  answers = () => new Promise((yes) => { settle = yes; });
  fireEvent.click(screen.getByText("a.txt"));
  fireEvent.click(screen.getByText("Show this Mac"));
  await act(async () => settle(answer({ kind: "file", text: "late" })));
  expect(useWorkspace.getState().hostText).toBeNull();

  let yes!: (name: string) => void;
  vi.mocked(api.remoteReadAgree).mockImplementation(() => new Promise((ok) => { yes = ok; }));
  fireEvent.click(screen.getByText("Read files on build-box"));
  fireEvent.click(await screen.findByText("Agree and read"));
  fireEvent.click(screen.getByText("Show this Mac"));
  await act(async () => yes("another"));
  expect(screen.queryByTestId("host-project-files")).toBeNull();
  expect(api.remoteRead).toHaveBeenCalledTimes(2);
});

it("a_row_read_under_another_yes_is_not_asked_for_and_goes_with_it", async () => {
  await agreed();
  answers = () => Promise.reject({ code: "sheet_changed", message: "Not what you agreed to." });
  vi.mocked(api.remoteReadSheet).mockResolvedValue([SHEET, "another window's"]);
  fireEvent.click(await screen.findByText("a.txt"));
  // Back to the sheet, which another window agreed to: its host, and nothing of the old answers.
  expect(await screen.findByText("Not what you agreed to.")).toBeTruthy();
  await screen.findByText("Read the folder");
  expect(screen.queryByText("a.txt")).toBeNull();
  answers = () => answer({ kind: "folder", entries: [] });
  fireEvent.click(screen.getByText("Read the folder"));
  await screen.findByText("This folder is empty.");
  expect(vi.mocked(api.remoteRead).mock.calls.at(-1)![1]).toBe("another window's");
});

it("a_part_of_an_answer_never_says_that_there_is_nothing", async () => {
  await agreed();
  fireEvent.click(screen.getByText("Search"));
  fireEvent.change(screen.getByLabelText("Search build-box"), { target: { value: "needle" } });
  answers = () => answer({ kind: "hits", hits: [] }, ["Cut off."]);
  fireEvent.click(screen.getByText("In names"));
  await screen.findByText("Cut off.");
  expect(screen.queryByText(/Nothing found/)).toBeNull();
  act(() => useWorkspace.setState({ hostText: { session: SESSION, host: "build-box", title: "x", answer: answer({ kind: "diff", files: [] }, ["Cut."]), line: null } }));
  expect(screen.getByText("Cut.")).toBeTruthy();
  expect(screen.queryByText(/reports no change/)).toBeNull();
  act(() => useWorkspace.setState({ panes: {}, tabs: [], activeTabId: null }));
  expect(useWorkspace.getState().hostText).toBeNull();
});

it("a_line_git_counted_is_the_row_that_is_marked", async () => {
  const text = "a\rb\r\nc\nd\n";
  render(<HostText shown={{ session: SESSION, host: "build-box", title: "x", answer: answer({ kind: "file", text }), line: 3 }} />);
  // The view draws a row at a carriage return alone, which Git does not count.
  expect(screen.getByTestId("file-view").querySelector("[aria-current]")?.textContent).toBe("4d");
});

it("what_was_read_goes_with_the_pane_and_this_mac_is_one_press_away", async () => {
  await agreed();
  await screen.findByText("a.txt");
  fireEvent.click(screen.getByText("Show this Mac"));
  expect(screen.queryByText("a.txt")).toBeNull();
  expect(screen.getByText("These are files on this Mac. This pane is on build-box.")).toBeTruthy();
  expect(useHostRead.getState()[SESSION]!.folders[""]).toBeTruthy();
  act(() => useWorkspace.setState({ panes: {}, tabs: [], activeTabId: null }));
  expect(useHostRead.getState()).toEqual({});
});
