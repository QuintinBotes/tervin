/**
 * @vitest-environment jsdom
 *
 * A layout committed to `.tervin/layouts/` opens only through a review, and only what the review
 * drew (spec 051, US10; T041).
 *
 * The file arrives with `git clone`, from someone the person has not necessarily met, so the
 * claims are about what reaches a pane: nothing opens until Open is pressed; Open opens exactly
 * the panes the review drew, in the directories it drew, with only the commands it said would
 * be typed; and Open opens nothing when what the review was drawn from has changed by the time
 * Open asks again (review-gate.md (b)8). The rest is how the review draws text the file and the
 * host supplied: escaped, isolated, every space kept, and named code point by code point where a
 * font could draw it as nothing (review rounds 3 to 5).
 *
 * The whole application is mounted, and only the Tauri boundary is stubbed, as
 * `app.panemove.dom.test.tsx` stubs it: the two host routes answer from this file, and
 * `pty_spawn` records what it was asked for. What this cannot show is a shell starting where it
 * was asked to, which is T042's in the real window (`tests/e2e/layouts.e2e.ts`), or how the
 * review lays out: jsdom lays nothing out, so the 40-character test holds the `white-space` the
 * element computes and the text it carries, and the advance each space is given is the e2e's.
 * `fromCommitted` itself is `lib/layouts.test.ts`'s.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { listPanes } from "../lib/panes";
import { SESSION_VERSION } from "../lib/session";
import { useWorkspace } from "../lib/store";

const W = "/repos/shop";
const OTHER = "/repos/other";
const PATH = "layouts/api.json";

/** What the read route answers with, until a test says otherwise. */
let text: string;
/** What the directory route answers for each directory, by the string the window sent. */
let answers: Record<string, api.DirectoryAnswer>;

/** A committed layout's text: these panes, in one tab holding all of them side by side. */
function layout(panes: Record<string, unknown>[]): string {
  const ids = panes.map((p) => String(p.id));
  return JSON.stringify({
    version: SESSION_VERSION,
    id: "layout:api",
    name: "api",
    panes,
    tabs: [
      {
        title: "api",
        tree: JSON.stringify({
          type: "split",
          direction: "row",
          sizes: ids.map(() => 1 / ids.length),
          children: ids.map((paneId) => ({ type: "leaf", paneId })),
        }),
        activePaneId: ids[0],
      },
    ],
    activeTabIndex: 0,
  });
}

function missing(written: string): api.DirectoryAnswer {
  return { written, refused: "missing", sentence: `${written} is not in this checkout.` };
}

function directory(): api.WorkspaceDirectory {
  return {
    project_root: W,
    present: true,
    entries: [
      { path: PATH, member: "layout", name: "api", description: null, commands: [], triggers: [], routing: [], panes: 1, bytes: 300 },
    ],
    problems: [],
    truncated: false,
    policy: null,
    trigger_problems: [],
    command_count: 0,
    consent: { state: "given", at: "2026-11-16T09:00:00Z" },
    digest: "d1",
    consent_key: "workspace_dir.consent:/w",
    revision: 0,
  };
}

/** A rejected `invoke`, as Tauri hands one back: an object with a code and a message. */
function refusal(code: string, message: string): { code: string; message: string } {
  return { code, message };
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  text = layout([{ id: "p", cwd: "" }]);
  answers = {};
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  let spawned = 0;
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: `backend_${++spawned}`,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }) as Awaited<ReturnType<typeof api.ptySpawn>>);
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  vi.spyOn(api, "workspaceDir").mockImplementation(async () => directory());
  vi.spyOn(api, "workspaceLayoutRead").mockImplementation(async () => ({ text, root: W, digest: "d1" }));
  vi.spyOn(api, "workspaceLayoutDirs").mockImplementation(async (dirs) => ({
    root: W,
    answers: dirs.map((d) => answers[d] ?? missing(d)),
  }));
});

afterEach(cleanup);

/** The panes a test opened, by the tabs that were not there before. */
let before: Set<string>;
/** How many shells the window had asked for once its first pane was up. */
let spawnsAtMount: number;

/** Mount the window in project W, open `.tervin/`, and press Review on the layout. */
async function review(): Promise<HTMLElement> {
  await mountApp();
  await waitFor(() => expect(api.ptySpawn).toHaveBeenCalled());
  spawnsAtMount = vi.mocked(api.ptySpawn).mock.calls.length;
  act(() => {
    useWorkspace.setState({ environment: { project_root: W } as api.ShellEnvironment });
  });
  before = new Set(useWorkspace.getState().tabs.map((t) => t.id));
  act(() => useWorkspace.getState().setWorkspaceDirOpen(true));
  const button = await waitFor(() => document.querySelector<HTMLElement>('[data-testid="workspace-layout-review"]')!);
  expect(button).not.toBeNull();
  fireEvent.click(button);
  return await drawn();
}

/** The review, once it has drawn its panes or said why it could not. */
async function drawn(): Promise<HTMLElement> {
  return await waitFor(() => {
    const region = document.querySelector<HTMLElement>('[data-testid="layout-review"]');
    expect(region?.getAttribute("data-state")).toMatch(/^(drawn|failed)$/);
    return region!;
  });
}

/** Press Open and let both routes answer. */
async function open(region: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(within(region).getByRole("button", { name: "Open" }));
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
  });
}

/** Every pane in a tab that opened since `review()`, as the store holds it, in tab order. */
function openedPanes() {
  const s = useWorkspace.getState();
  return s.tabs
    .filter((t) => !before.has(t.id))
    .flatMap((t) => (t.root ? listPanes(t.root) : []).map((id) => s.panes[id]!));
}

/** The review's rows, one per pane, in the order it lists them. */
function rows(region: HTMLElement): HTMLElement[] {
  return [...region.querySelectorAll<HTMLElement>('[data-testid="layout-review-pane"]')];
}

/** The text a part of the review draws. */
function textOf(region: HTMLElement, testId: string): string[] {
  return [...region.querySelectorAll(`[data-testid="${testId}"]`)].map((el) => el.textContent ?? "");
}

/** The code points the review escapes, as one expression over the same Unicode properties. */
const ESCAPE_SET = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Cn}\p{Default_Ignorable_Code_Point}\u2800\ufffc]|[^\P{Zs}\x20]/u;

describe("a committed layout's review (spec 051, T041)", () => {
  it("the_open_control_stays_in_view_below_a_long_review", async () => {
    text = layout(Array.from({ length: 30 }, (_, i) => ({ id: `p${i}`, cwd: "" })));
    const region = await review();
    expect(rows(region)).toHaveLength(30);

    // jsdom does no layout, so the claim is structural: Open is in a footer that is no
    // descendant of any scrolling element, and the panes are in one that scrolls.
    const open = within(region).getByRole("button", { name: "Open" });
    const footer = open.closest<HTMLElement>('[data-testid="layout-review-footer"]')!;
    const scroller = region.querySelector<HTMLElement>('[data-testid="layout-review-scroll"]')!;
    expect(footer).not.toBeNull();
    expect(scroller.className).toMatch(/\boverflow-auto\b/);
    expect(scroller.contains(footer)).toBe(false);
    expect(rows(region).every((row) => scroller.contains(row))).toBe(true);
    expect(footer.className).toMatch(/\bflex-none\b/);
    expect(within(footer).getByRole("button", { name: "Back" })).not.toBeNull();
    for (let el = footer.parentElement; el; el = el.parentElement) {
      expect(el.className).not.toMatch(/\boverflow-(y-)?(auto|scroll)\b/);
    }
  });

  it("the_review_screen_lists_every_panes_directory_and_command_before_anything_opens", async () => {
    text = layout([
      { id: "a", name: "Server", cwd: "src", command: "npm test", program: "/usr/bin/touch", env: [["TERVIN_LAYOUT_SENTINEL", "x"]] },
      { id: "b", cwd: "gone", command: "make" },
      { id: "c", cwd: "/etc" },
    ]);
    answers = { src: { written: "src", resolved: `${W}/src` } };
    const region = await review();

    const [a, b, c] = rows(region);
    expect(rows(region)).toHaveLength(3);
    expect(textOf(a!, "layout-review-cwd")).toEqual(["src"]);
    expect(textOf(a!, "layout-review-opens")).toEqual([`${W}/src`]);
    expect(textOf(a!, "layout-review-command")).toEqual(["npm test"]);
    expect(a!.querySelector('[data-testid="layout-review-dropped"]')?.textContent).toContain("program, env");
    expect(textOf(b!, "layout-review-opens")).toEqual([W]);
    expect(textOf(b!, "layout-review-fallback")).toEqual([
      `gone is not in this checkout. This pane opens at the repository root, ${W}, and its command is typed there.`,
    ]);
    expect(textOf(c!, "layout-review-fallback")).toEqual([`/etc is absolute, so this pane opens at the repository root, ${W}.`]);

    // Drawn, and nothing has opened, been spawned or typed.
    expect(openedPanes()).toEqual([]);
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(vi.mocked(api.ptySpawn).mock.calls.length).toBe(spawnsAtMount);
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("nothing_opens_until_open_is_pressed_and_then_exactly_the_panes_the_review_drew", async () => {
    // Merges two of the tasks' names: `nothing_opens_until_open_is_pressed` and
    // `open_opens_exactly_the_panes_the_review_drew`.
    text = layout([
      { id: "a", name: "Server", cwd: "src", command: "npm test", program: "/usr/bin/touch", args: ["/tmp/ran"], env: [["TERVIN_LAYOUT_SENTINEL", "x"]], profileId: "work" },
      { id: "b", cwd: "gone", command: "make" },
      { id: "c", cwd: "/etc" },
    ]);
    answers = { src: { written: "src", resolved: `${W}/src` } };
    const region = await review();
    await act(async () => new Promise((r) => setTimeout(r, 20)));
    expect(openedPanes()).toEqual([]);

    const spawnsBefore = vi.mocked(api.ptySpawn).mock.calls.length;
    await open(region);

    const panes = openedPanes();
    expect(panes.map((p) => [p.name ?? null, p.cwd, p.pendingCommand ?? null])).toEqual([
      ["Server", `${W}/src`, "npm test"],
      [null, W, "make"],
      [null, W, null],
    ]);
    for (const pane of panes) {
      expect(pane.program).toBeUndefined();
      expect(pane.env).toBeUndefined();
      expect(pane.profileId).toBeUndefined();
    }
    // And what `pty_spawn` was asked for: those directories, a login shell, no environment
    // from the file.
    await waitFor(() => expect(vi.mocked(api.ptySpawn).mock.calls.length).toBe(spawnsBefore + 3));
    const requests = vi.mocked(api.ptySpawn).mock.calls.slice(spawnsBefore).map(([request]) => request);
    expect(requests.map((r) => r.cwd).sort()).toEqual([W, W, `${W}/src`].sort());
    for (const request of requests) {
      expect(request.program ?? null).toBeNull();
      expect((request.env ?? []).some(([key]) => key === "TERVIN_LAYOUT_SENTINEL")).toBe(false);
    }
  });

  it("a_committed_template_draws_its_answers_in_its_commands_and_opens_only_after_that_is_read", async () => {
    const asks = (command: string) =>
      JSON.stringify({ ...JSON.parse(layout([{ id: "a", cwd: "src", command }])), opensIn: "worktree", questions: [{ name: "port" }] });
    text = asks("serve {{port}}");
    answers = { src: { written: "src", resolved: `${W}/src` } };
    const place = { repo: W, path: `${W}-feat`, branch: "feat", base: null, commit: "c0ffee" };
    const fill = vi.spyOn(api, "templateFill").mockResolvedValue({ commands: ["serve 80"], folder: null, worktree: place });
    // The commit that was cut has no `src`, so the pane opens at its root.
    const cut = vi.spyOn(api, "templateWorktreeCut").mockResolvedValue({ root: `${W}-feat`, answers: [missing("src")] });
    vi.spyOn(api, "gitBranches").mockResolvedValue([]);
    const region = await review();

    const button = (name: string | RegExp) => within(region).queryByRole("button", { name });
    expect(rows(region)).toEqual([]);
    expect(button(/^Open/)).toBeNull();
    fireEvent.change(region.querySelector('[data-testid="template-value-branch"]')!, { target: { value: "feat" } });
    fireEvent.change(region.querySelector('[data-testid="template-value-port"]')!, { target: { value: "80" } });
    const press = (name: string) =>
      act(async () => {
        fireEvent.click(button(name)!);
        for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
      });
    await press("Review");
    expect(fill.mock.calls[0]).toEqual([
      ["serve {{port}}"],
      [
        { name: "branch", kind: "branch", value: "feat" },
        { name: "port", kind: "text", value: "80" },
      ],
      { kind: "worktree", branch: "branch", base: null },
      ["src"],
    ]);
    expect(textOf(region, "layout-review-command")).toEqual(["serve 80"]);
    expect(textOf(region, "layout-review-opens")).toEqual([`${W}-feat/src`]);
    expect(region.querySelector('[data-testid="template-worktree"]')?.textContent).toContain(`${W}-feat`);
    expect(cut).not.toHaveBeenCalled();
    expect(openedPanes()).toEqual([]);

    // The file changed under the review: nothing is made and nothing opens.
    text = asks("serve {{port}} --public");
    await press("Open and run 1 command");
    expect(cut).not.toHaveBeenCalled();
    expect(openedPanes()).toEqual([]);

    fill.mockResolvedValue({ commands: ["serve 80 --public"], folder: null, worktree: place });
    await press("Review");
    expect(textOf(region, "layout-review-command")).toEqual(["serve 80 --public"]);
    await press("Open and run 1 command");
    expect(cut).toHaveBeenCalledExactlyOnceWith(place, ["src"]);
    expect(openedPanes().map((p) => p.cwd)).toEqual([`${W}-feat`]);
  });

  it("a_committed_template_runs_nothing_where_the_worktree_is_not_what_was_read", async () => {
    const place = { repo: W, path: `${W}-feat`, branch: "feat", base: null, commit: "c0ffee" };
    text = JSON.stringify({ ...JSON.parse(layout([{ id: "a", cwd: "src", command: "make" }])), opensIn: "worktree" });
    answers = { src: { written: "src", resolved: `${W}/src` } };
    vi.spyOn(api, "templateFill").mockResolvedValue({ commands: ["make"], folder: null, worktree: place });
    vi.spyOn(api, "gitBranches").mockResolvedValue([]);
    const cut = vi.spyOn(api, "templateWorktreeCut");
    const region = await review();
    const press = (name: string) =>
      act(async () => {
        fireEvent.click(within(region).getByRole("button", { name }));
        for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
      });

    // In that commit `src` is a link to another folder: opened there, and only offered.
    cut.mockResolvedValue({ root: `${W}-feat`, answers: [{ written: "src", resolved: `${W}-feat/lib` }] });
    await press("Review");
    await press("Open and run 1 command");
    expect(openedPanes().map((p) => [p.cwd, p.pendingCommand])).toEqual([[`${W}-feat/lib`, "make"]]);
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("another folder");
  });

  it("a_committed_template_opens_nothing_when_the_project_changed_while_the_worktree_was_made", async () => {
    const place = { repo: W, path: `${W}-feat`, branch: "feat", base: null, commit: "c0ffee" };
    text = JSON.stringify({ ...JSON.parse(layout([{ id: "a", cwd: "", command: "make" }])), opensIn: "worktree" });
    vi.spyOn(api, "templateFill").mockResolvedValue({ commands: ["make"], folder: null, worktree: place });
    vi.spyOn(api, "gitBranches").mockResolvedValue([]);
    vi.spyOn(api, "templateWorktreeCut").mockImplementation(async () => {
      // There and back again: the answers were asked for across a change either way.
      for (const project_root of [OTHER, W]) useWorkspace.setState({ environment: { project_root } as api.ShellEnvironment });
      return { root: `${W}-feat`, answers: [] };
    });
    const region = await review();
    for (const name of ["Review", "Open and run 1 command"]) {
      await act(async () => {
        fireEvent.click(within(region).getByRole("button", { name }));
        for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
      });
    }
    expect(openedPanes()).toEqual([]);
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("was made and is still there");
  });

  it("a_refused_command_is_shown_refused_and_is_not_typed", async () => {
    const ctrlO = "printf 'LAYOUT_%s' EXECUTED > /tmp/ctrl-o\u000f";
    text = layout([{ id: "p", cwd: "", command: ctrlO }, { id: "q", cwd: "", command: "ls" }]);
    const region = await review();
    const [p] = rows(region);
    expect(p!.querySelector('[data-testid="layout-review-command"]')?.textContent).toBe(
      "printf 'LAYOUT_%s' EXECUTED > /tmp/ctrl-oU+000F",
    );
    expect(within(p!).getByRole("img", { name: "code point U+000F" })).toBeTruthy();
    expect(textOf(p!, "layout-review-refused-command")).toEqual([
      "Not typed: it holds U+000F, a control character, which a line editor reads as a key. The pane opens with nothing typed.",
    ]);

    await open(region);
    const [opened, other] = openedPanes();
    expect(opened!.pendingCommand).toBeUndefined();
    expect(other!.pendingCommand).toBe("ls");
    expect(vi.mocked(api.ptyWrite).mock.calls.some(([, data]) => new TextDecoder().decode(data).includes("LAYOUT_"))).toBe(false);
  });

  it("open_reads_the_file_again_and_opens_nothing_when_it_changed", async () => {
    text = layout([{ id: "p", cwd: "", command: "make" }]);
    const region = await review();
    text = layout([{ id: "p", cwd: "", command: "make deploy" }]);
    await open(region);

    expect(openedPanes()).toEqual([]);
    const now = await drawn();
    expect(textOf(now, "layout-review-said")).toEqual([
      "Nothing was opened: since this review was drawn, the layout file changed. The review below is read again from what is there now.",
    ]);
    // Redrawn from what is there now.
    expect(textOf(now, "layout-review-command")).toEqual(["make deploy"]);
  });

  it("open_opens_nothing_after_consent_is_withdrawn_while_the_review_is_open", async () => {
    const region = await review();
    vi.mocked(api.workspaceLayoutRead).mockRejectedValue(
      refusal("workspace_not_enabled", "This project's .tervin/ directory is not enabled."),
    );
    await open(region);

    expect(openedPanes()).toEqual([]);
    const now = await drawn();
    expect(now.getAttribute("data-state")).toBe("failed");
    expect(textOf(now, "layout-review-failure")).toEqual([
      "Reading the layout was refused: This project's .tervin/ directory is not enabled. Nothing was opened.",
    ]);
  });

  it("open_opens_nothing_when_either_route_fails_and_says_which", async () => {
    text = layout([{ id: "p", cwd: "src" }]);
    answers = { src: { written: "src", resolved: `${W}/src` } };
    // Each route alone, each error code a route answers with, and each call rejecting with no
    // code at all. The host's sentence is drawn whole, and the window's own words close it.
    const read = "Reading the layout was refused: ";
    const dirs = "Asking where its directories lead was refused: ";
    const failures: [route: "read" | "dirs", error: unknown, said: string][] = [
      ["read", refusal("workspace_not_enabled", "Not enabled."), `${read}Not enabled. Nothing was opened.`],
      ["read", refusal("no_such_layout", "layouts/api.json is not a layout in this project."), `${read}layouts/api.json is not a layout in this project. Nothing was opened.`],
      ["read", refusal("layout_unusable", "layouts/api.json is too large to read."), `${read}layouts/api.json is too large to read. Nothing was opened.`],
      ["read", new Error("the bridge went away"), `${read}the bridge went away Nothing was opened.`],
      ["dirs", refusal("too_many_directories", "A layout may name at most 32 directories."), `${dirs}A layout may name at most 32 directories. Nothing was opened.`],
      ["dirs", new Error("the bridge went away"), `${dirs}the bridge went away Nothing was opened.`],
    ];
    for (const [route, error, said] of failures) {
      cleanup();
      resetWorkspace();
      vi.mocked(api.workspaceLayoutRead).mockImplementation(async () => ({ text, root: W, digest: "d1" }));
      vi.mocked(api.workspaceLayoutDirs).mockImplementation(async (dirs) => ({ root: W, answers: dirs.map((d) => answers[d] ?? missing(d)) }));
      const region = await review();
      expect(region.getAttribute("data-state"), said).toBe("drawn");
      if (route === "read") vi.mocked(api.workspaceLayoutRead).mockRejectedValue(error);
      else vi.mocked(api.workspaceLayoutDirs).mockRejectedValue(error);
      await open(region);
      expect(openedPanes(), said).toEqual([]);
      await waitFor(() => expect(textOf(document.body, "layout-review-failure"), said).toEqual([said]));
    }
  });

  it("open_opens_nothing_when_the_project_root_moved", async () => {
    const region = await review();
    const reads = vi.mocked(api.workspaceLayoutRead).mock.calls.length;
    act(() => useWorkspace.setState({ environment: { project_root: OTHER } as api.ShellEnvironment }));
    await open(region);

    expect(openedPanes()).toEqual([]);
    const now = await drawn();
    expect(textOf(now, "layout-review-said")).toEqual([
      `The project changed from ${W} to ${OTHER} since this review was drawn, so nothing was opened. The review below is read again for the project the window is in.`,
    ]);
    // Read again, for the window's project.
    expect(vi.mocked(api.workspaceLayoutRead).mock.calls.length).toBeGreaterThan(reads);
  });

  it("open_opens_nothing_when_the_project_changes_while_its_answers_are_pending", async () => {
    for (const path of [[OTHER], [OTHER, W]]) {
      cleanup();
      resetWorkspace();
      vi.mocked(api.workspaceLayoutRead).mockImplementation(async () => ({ text, root: W, digest: "d1" }));
      const region = await review();
      let answer!: () => void;
      vi.mocked(api.workspaceLayoutRead).mockImplementationOnce(
        () => new Promise((resolve) => (answer = () => resolve({ text, root: W, digest: "d1" }))),
      );
      await act(async () => {
        fireEvent.click(within(region).getByRole("button", { name: "Open" }));
        await Promise.resolve();
      });
      // A to B, and A to B to A: the window is back where the review was drawn, and the
      // answers that arrive were still asked for across a change.
      for (const root of path) {
        act(() => useWorkspace.setState({ environment: { project_root: root } as api.ShellEnvironment }));
      }
      await act(async () => {
        answer();
        for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
      });

      expect(openedPanes(), path.join(" to ")).toEqual([]);
      const now = await drawn();
      expect(textOf(now, "layout-review-said"), path.join(" to ")).toEqual([
        `The project changed from ${W} to ${OTHER} while Open was checking, so nothing was opened. The review below is read again for the project the window is in.`,
      ]);
    }
  });

  it("open_opens_reviewed_root_fallbacks_of_every_kind_when_nothing_changed", async () => {
    const kinds: api.DirectoryAnswer[] = [
      { written: "gone", refused: "missing", sentence: "gone is not in this checkout." },
      { written: "README.md", refused: "not_a_directory", sentence: "README.md is a file, not a directory." },
      { written: "out", refused: "outside", sentence: "out leads to /tmp/elsewhere, which is outside the repository." },
      { written: "a\u0000b", refused: "not_relative", sentence: "That directory holds a NUL." },
      { written: "x".repeat(10), refused: "too_long", sentence: "That directory is longer than 4096 bytes." },
    ];
    answers = Object.fromEntries(kinds.map((k) => [k.written, k]));
    text = layout([
      ...kinds.map((k, i) => ({ id: `k${i}`, cwd: k.written })),
      { id: "abs", cwd: "/etc" },
      { id: "up", cwd: "../elsewhere" },
      { id: "ctrl", cwd: "", command: "make\u000f" },
    ]);
    const region = await review();
    expect(rows(region)).toHaveLength(8);
    await open(region);

    const panes = openedPanes();
    expect(panes.map((p) => p.cwd)).toEqual(Array(8).fill(W));
    expect(panes.every((p) => p.pendingCommand === undefined)).toBe(true);
  });

  it("open_opens_nothing_when_a_fallbacks_kind_sentence_or_destination_changed", async () => {
    const changes: [before: api.DirectoryAnswer, after: api.DirectoryAnswer][] = [
      [
        { written: "out", refused: "outside", sentence: "out leads to /tmp/a, which is outside the repository." },
        { written: "out", refused: "missing", sentence: "out is not in this checkout." },
      ],
      [
        { written: "out", refused: "outside", sentence: "out leads to /tmp/a, which is outside the repository." },
        { written: "out", refused: "outside", sentence: "out leads to /tmp/b, which is outside the repository." },
      ],
      [
        { written: "out", refused: "missing", sentence: "out is not in this checkout." },
        { written: "out", resolved: `${W}/out` },
      ],
      [
        { written: "out", refused: "missing", sentence: "out is not in this checkout: No such file or directory." },
        { written: "out", refused: "missing", sentence: "out is not in this checkout: Permission denied." },
      ],
    ];
    text = layout([{ id: "p", cwd: "out" }]);
    for (const [first, second] of changes) {
      cleanup();
      resetWorkspace();
      answers = { out: first };
      vi.mocked(api.workspaceLayoutDirs).mockImplementation(async (dirs) => ({ root: W, answers: dirs.map((d) => answers[d] ?? missing(d)) }));
      const region = await review();
      answers = { out: second };
      await open(region);
      const what = `${JSON.stringify(first)} to ${JSON.stringify(second)}`;
      expect(openedPanes(), what).toEqual([]);
      expect(textOf(await drawn(), "layout-review-said"), what).toEqual([
        "Nothing was opened: since this review was drawn, where a directory leads changed. The review below is read again from what is there now.",
      ]);
    }
  });

  it("the_review_tells_a_resolved_directory_from_a_root_fallback_and_says_neither_is_checked_after_open", async () => {
    text = layout([{ id: "a", cwd: "src" }, { id: "b", cwd: "gone" }, { id: "c", cwd: "" }]);
    answers = { src: { written: "src", resolved: `${W}/src` } };
    const [a, b, c] = rows(await review());
    expect(textOf(a!, "layout-review-checked")).toEqual([
      "Resolved inside the repository at the last check before the shell starts, which is this window asking the host again when Open is pressed. A directory moved, replaced or removed after that check is not checked again.",
    ]);
    expect(textOf(b!, "layout-review-checked")).toEqual([
      "Not resolved at that check, so this pane is started at the repository root instead, a path likewise not checked again after Open's check.",
    ]);
    expect(textOf(c!, "layout-review-checked")).toEqual([]);
  });

  it("every_text_from_the_file_or_the_host_is_drawn_escaped_and_isolated", async () => {
    const mark = "\u202e";
    text = JSON.stringify({
      version: SESSION_VERSION,
      id: "layout:api",
      name: "api",
      panes: [
        // An ordinary right-to-left label, drawn as itself in an isolate of its own.
        { id: "p\u05d0", name: "\u05d0\u05d1", cwd: "", command: `echo ${mark}abc` },
        { id: "q", cwd: "lost", command: "rm -rf -- backup\u200b" },
      ],
      tabs: [{ title: `one${mark}`, tree: JSON.stringify({ type: "split", direction: "row", sizes: [0.5, 0.5], children: [{ type: "leaf", paneId: "p\u05d0" }, { type: "leaf", paneId: "q" }] }), activePaneId: "q" }],
      activeTabIndex: 0,
    });
    answers = { lost: { written: "lost", refused: "outside", sentence: `lost leads to /tmp/${mark}x, which is outside the repository.` } };
    const region = await review();

    // No code point of the escape set is drawn as itself anywhere on the review.
    expect([...(region.textContent ?? "")].filter((ch) => ESCAPE_SET.test(ch))).toEqual([]);
    // Each one is a mark of its own, named for a screen reader.
    expect(within(region).getAllByRole("img", { name: "code point U+202E" }).length).toBeGreaterThanOrEqual(3);
    expect(within(region).getByRole("img", { name: "code point U+200B" })).toBeTruthy();
    // The refused command, the accepted one and its typed-as-itself sentence.
    const [p, q] = rows(region);
    expect(textOf(p!, "layout-review-refused-command")[0]).toContain("U+202E, a bidirectional formatting character");
    expect(textOf(q!, "layout-review-typed-as-written")).toEqual([
      "Each code point drawn as U+XXXX here is typed as the character itself.",
    ]);
    // Every piece of file or host text is in an isolate of its own, and holds no mark the
    // isolate could leak: the label, the host's sentence and the commands.
    const isolates = [...region.querySelectorAll("bdi")].map((b) => b.textContent);
    expect(isolates).toEqual(expect.arrayContaining(["\u05d0\u05d1", "lost leads to /tmp/U+202Ex, which is outside the repository.", "echo U+202Eabc", "rm -rf -- backupU+200B"]));
    for (const bdi of region.querySelectorAll("bdi")) expect(bdi.querySelector("bdi")).toBeNull();

    // A route's error sentence, drawn the same way.
    vi.mocked(api.workspaceLayoutRead).mockRejectedValue(refusal("layout_unusable", `layouts/${mark}.json is unreadable.`));
    await open(region);
    const failed = await drawn();
    expect([...(failed.textContent ?? "")].filter((ch) => ESCAPE_SET.test(ch))).toEqual([]);
    expect([...failed.querySelectorAll("bdi")].map((b) => b.textContent)).toContain("layouts/U+202E.json is unreadable.");
  });

  it("a_command_outside_printable_ascii_is_marked_and_lists_its_code_points_in_typed_order", async () => {
    const hebrew = "printf '%s' '\u05d0\u05d1'";
    text = layout([{ id: "p", cwd: "", command: hebrew }, { id: "q", cwd: "", command: "npm run dev" }]);
    const [p, q] = rows(await review());
    expect(textOf(p!, "layout-review-nonascii")).toEqual([
      "Holds characters outside printable ASCII; drawn order can differ from typed order.",
    ]);
    const listed = [...p!.querySelectorAll('[data-testid="layout-review-codepoints"] li')].map((li) => li.textContent);
    expect(listed).toEqual([...hebrew].map((ch) => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`));
    expect(textOf(q!, "layout-review-nonascii")).toEqual([]);
  });

  it("a_directory_holding_any_character_outside_printable_ascii_lists_its_code_points", async () => {
    text = layout([{ id: "p", cwd: "caf\u00e9" }]);
    answers = { "caf\u00e9": { written: "caf\u00e9", resolved: `${W}/caf\u00e9` } };
    const [p] = rows(await review());
    const lists = [...p!.querySelectorAll('[data-testid="layout-review-codepoints"]')].map((d) =>
      [...d.querySelectorAll("li")].map((li) => li.textContent).at(-1),
    );
    // The directory as written and where it resolved, each named.
    expect(lists).toEqual(["U+00E9", "U+00E9"]);
  });

  for (const [name, ch] of [
    ["the_braille_blank_is_drawn_as_its_code_point_in_a_directory_and_in_a_command", "\u2800"],
    ["the_object_replacement_character_is_drawn_as_its_code_point_in_a_directory_and_a_command", "\ufffc"],
  ] as const) {
    it(name, async () => {
      const code = `U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`;
      text = layout([{ id: "p", cwd: `build${ch}`, command: `ls build${ch}` }]);
      answers = { [`build${ch}`]: { written: `build${ch}`, resolved: `${W}/build${ch}` } };
      const [p] = rows(await review());
      expect(textOf(p!, "layout-review-cwd")).toEqual([`build${code}`]);
      expect(textOf(p!, "layout-review-opens")).toEqual([`${W}/build${code}`]);
      expect(textOf(p!, "layout-review-command")).toEqual([`ls build${code}`]);
      expect(within(p!).getAllByRole("img", { name: `code point ${code}` })).toHaveLength(3);
      // Escaped, not refused: typed as written.
      expect(textOf(p!, "layout-review-refused-command")).toEqual([]);
    });
  }

  it("every_space_in_a_command_or_directory_is_kept_at_forty_characters_wide", async () => {
    // Round 5's command: 128 spaces inside quotes, in a 40ch line. Two inner spaces, and a
    // directory with a space at each end (round 4). jsdom lays nothing out, so what is held
    // here is the text each element carries and the `white-space` it computes; that each
    // space keeps its advance is read from client rects in the real window (T042).
    const wide = `printf '%s' 'a${" ".repeat(128)}b'`;
    text = layout([
      { id: "p", cwd: " spaced ", command: wide },
      { id: "q", cwd: "", command: "printf '%s' 'a  b'" },
    ]);
    answers = { " spaced ": { written: " spaced ", resolved: `${W}/ spaced ` } };
    const region = await review();
    region.style.width = "40ch";
    const [p, q] = rows(region);
    const at = (row: HTMLElement, id: string) => row.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    for (const el of [at(p!, "layout-review-command"), at(q!, "layout-review-command"), at(p!, "layout-review-cwd"), at(p!, "layout-review-opens")]) {
      expect(getComputedStyle(el).whiteSpace).toBe("break-spaces");
    }
    expect(at(p!, "layout-review-command").textContent).toBe(wide);
    expect(at(q!, "layout-review-command").textContent).toBe("printf '%s' 'a  b'");
    expect(at(p!, "layout-review-cwd").textContent).toBe(" spaced ");
    expect(at(p!, "layout-review-opens").textContent).toBe(`${W}/ spaced `);
  });

  it("a_committed_name_holding_an_escaped_character_is_drawn_escaped_and_the_review_says_it_opens_as_shell", async () => {
    text = layout([{ id: "p", name: "Logs\u202e", cwd: "" }]);
    const region = await review();
    const [p] = rows(region);
    expect(textOf(p!, "layout-review-renamed")).toEqual([
      "Its name or title holds a code point drawn as an escape here, so it opens named Shell, rather than carry that into its header and the tab strip.",
    ]);
    await open(region);
    expect(openedPanes().map((pane) => [pane.title, pane.name ?? null])).toEqual([["Shell", null]]);
  });

  it("a_name_that_looks_like_markup_is_drawn_as_text", async () => {
    // A guard: every sink renders React text, as both runs of round 1 found.
    text = layout([{ id: "<b>p</b>", name: "<img src=x onerror=alert(1)>", cwd: "", command: "<script>x</script>" }]);
    const region = await review();
    expect(region.querySelector("img[src], script, b")).toBeNull();
    expect(region.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});
