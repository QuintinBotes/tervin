/**
 * @vitest-environment jsdom
 *
 * #969: the menu on a finished command and the selection of several, through the real column,
 * cards and menu over a real `Terminal`. What is stood in for is the host, answered at
 * `window.__TAURI_INTERNALS__` (the save dialog is one of its commands), and the clipboard.
 * That a line put back reaches the pane with no Return is `app.blocknav.dom.test.tsx`'s.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import type { BlockSummary } from "../lib/api";
import { useWorkspace } from "../lib/store";
import { sudoLine } from "./cardactions";
import { session } from "./fixtures/osc133";
import { attachHistory, listenForMarks } from "./history";
import { HistoryColumn } from "./HistoryColumn";

const internals = window as unknown as Record<string, unknown>;
let host: { cmd: string; args: Record<string, unknown> }[] = [];
let answers: Record<string, (args: Record<string, unknown>) => unknown> = {};
let clipboard: string[] = [];

/** `command_inspect`'s answer for one plain command, with `over` laid on it. */
const inspection = (line: string, over: object = {}, command: object = {}) => ({
  commands: [{ raw: line, program: line.split(" ")[0], env: [], unparsed: false, risk: { reasons: [] }, ...command }],
  expansion: null,
  caveats: [],
  ...over,
});

beforeAll(() => {
  (globalThis as unknown as Record<string, unknown>).matchMedia ??= () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});

beforeEach(() => {
  host = [];
  clipboard = [];
  answers = {
    block_output: ({ blockId }) => `output of ${String(blockId)}\n`,
    block_set_bookmark: () => null,
    blocks_query: () => [],
    command_inspect: ({ line }) => inspection(line as string),
  };
  internals.__TAURI_INTERNALS__ = {
    transformCallback: () => 0,
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (cmd === "plugin:event|listen") return 0;
      host.push({ cmd, args });
      const answer = answers[cmd];
      if (!answer) throw new Error(`unstubbed command: ${cmd}`);
      return answer(args);
    },
  };
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async (text: string) => void clipboard.push(text) },
    configurable: true,
  });
  useWorkspace.setState({ notices: [] });
});

afterEach(() => {
  cleanup();
  delete internals.__TAURI_INTERNALS__;
});

let n = 0;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 20)));

async function cards(commands: string[], from = "local") {
  const paneId = `menu-${n++}`;
  const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
  const history = attachHistory(paneId, term);
  listenForMarks(term, history);
  const typed: string[] = [];
  const onEscape = vi.fn();
  render(<HistoryColumn paneId={paneId} columnRef={() => {}} onEscape={onEscape} canSave onInsert={(l) => (typed.push(l), true)} />);
  await act(() => new Promise<void>((r) => term.write(session(commands.map((cmd) => ({ cmd, out: ["x"] }))), r)));
  act(() =>
    commands.forEach((command, i) =>
      history.bind(i, {
        id: `b${i}`, pane_id: "p", thread_id: null, command, cwd: "/", host: from, project: null,
        // Both forms the host writes: with a fraction of a second and without.
        started_at: `2026-12-27T10:00:00${i === 0 ? "" : `.${i}00`}Z`, duration_ms: 1000, exit_code: 0, status: "succeeded", bookmarked: false,
        tags: [], note: null, output_total: 0, output_truncated: false, git_branch: null, error_count: 0,
        warning_count: 0, tests: null, ports: [], preview: "",
      } satisfies BlockSummary),
    ),
  );
  return { typed, onEscape, history };
}

const open = async (command: string) => {
  await act(async () => screen.getByRole("button", { name: `Actions for ${command}` }).click());
  await settle();
};
const choose = async (command: string, item: string) => {
  await open(command);
  await act(async () => screen.getByRole("menuitem", { name: item }).click());
  await settle();
};
const notices = () => useWorkspace.getState().notices.join("\n");

describe("the menu on a finished command", () => {
  it("copies_the_command_the_output_or_both", async () => {
    await cards(["npm test"]);
    await choose("npm test", "Copy command");
    await choose("npm test", "Copy output");
    await choose("npm test", "Copy command and output");
    expect(clipboard).toEqual(["npm test", "output of b0\n", "$ npm test\noutput of b0\n"]);
  });

  it("a_command_and_its_output_are_staged_for_a_prompt_and_nothing_is_sent", async () => {
    await cards(["npm test"]);
    useWorkspace.setState({ stagedAttachments: [], surface: "terminal" });
    await choose("npm test", "Attach to an agent prompt");
    const [staged, ...more] = useWorkspace.getState().stagedAttachments;
    expect(more).toEqual([]);
    expect(staged).toMatchObject({ kind: "text", label: "command: npm test" });
    expect(staged!.text).toContain("$ npm test\noutput of b0");
    expect(useWorkspace.getState().surface).toBe("agents");
    expect(host.map(({ cmd }) => cmd)).not.toContain("thread_send");
    answers.block_output = () => Promise.reject(new Error("no such file"));
    await choose("npm test", "Attach to an agent prompt");
    expect(useWorkspace.getState().stagedAttachments).toHaveLength(1);
    expect(notices()).toContain("no such file");
  });

  it("a_refused_clipboard_and_an_unreadable_output_are_said_and_never_called_copied", async () => {
    await cards(["npm test"]);
    answers.block_output = () => Promise.reject(new Error("no such file"));
    await choose("npm test", "Copy command and output");
    expect(clipboard).toEqual([]);
    expect(notices()).toContain("so nothing was copied: no such file");
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) }, configurable: true });
    await choose("npm test", "Copy command");
    expect(notices()).toContain("The clipboard refused the text");
    expect(notices()).not.toContain("Copied");
  });

  it("a_bookmark_is_stored_said_on_the_card_and_can_be_removed", async () => {
    await cards(["npm test"]);
    await choose("npm test", "Bookmark");
    expect(host).toContainEqual({ cmd: "block_set_bookmark", args: { blockId: "b0", bookmarked: true } });
    expect(screen.getByRole("article").getAttribute("aria-label")).toBe("npm test, exit 0, 1.0 s, Bookmarked");
    await choose("npm test", "Remove bookmark");
    expect(screen.getByRole("article").textContent).not.toContain("Bookmarked");
  });

  it("puts_the_command_back_bare_or_with_sudo_and_says_no_return_is_sent", async () => {
    const { typed } = await cards(["npm test"]);
    await open("npm test");
    expect(screen.getByRole("menu").textContent).toContain("No Return is sent with it");
    await act(async () => screen.getByRole("menuitem", { name: "Put back at the prompt" }).click());
    await settle();
    await choose("npm test", "Put back with sudo");
    expect(typed).toEqual(["npm test", "sudo npm test"]);
  });

  it("does_not_read_what_a_shell_inside_the_pane_ran_as_a_command_of_this_machine", async () => {
    await cards(["npm test"], "ssh build");
    await open("npm test");
    expect(screen.getByRole("menuitem", { name: "Put back at the prompt" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "Put back with sudo" })).toBeNull();
    expect(host.map((call) => call.cmd)).not.toContain("command_inspect");
  });

  it("saves_the_block_by_its_id_to_the_file_chosen_and_nothing_when_the_dialog_is_dismissed", async () => {
    await cards(["npm run build -- --watch"]);
    answers["plugin:dialog|save"] = () => null;
    await choose("npm run build -- --watch", "Save to a file…");
    expect(host.map((c) => c.cmd)).not.toContain("block_export");
    const dialog = host.find((c) => c.cmd === "plugin:dialog|save")!;
    expect(JSON.stringify(dialog.args)).toContain("npm-run-build-watch.txt");
    answers["plugin:dialog|save"] = () => "/tmp/out.txt";
    answers.block_export = () => ({ path: "/tmp/out.txt", bytes: 12, runs_written: 1, runs_unresolved: 0 });
    await choose("npm run build -- --watch", "Save to a file…");
    expect(host).toContainEqual({ cmd: "block_export", args: { blockId: "b0", destination: "/tmp/out.txt" } });
    expect(notices()).toContain("Wrote 12 bytes to /tmp/out.txt.");
  });

  it("opens_from_the_focused_card_and_escape_closes_it_without_leaving_the_column", async () => {
    const { onEscape } = await cards(["npm test"]);
    const card = screen.getByRole("article");
    card.focus();
    fireEvent.keyDown(card, { key: "F10", shiftKey: true });
    await settle();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    await settle();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    // The keyboard is back on the card's own button.
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Actions for npm test");
  });
});

describe("several commands at once", () => {
  it("commands_picked_by_key_or_menu_are_copied_together_oldest_first", async () => {
    const { onEscape } = await cards(["one", "two", "three"]);
    const [first, , third] = screen.getAllByRole("article");
    // Picked newest first; what is copied follows when they ran.
    fireEvent.keyDown(third!, { key: " " });
    await choose("one", "Select");
    expect(first!.getAttribute("aria-label")).toContain("Selected");
    expect(screen.getByRole("status").textContent).toBe("2 commands selected");
    for (const name of ["Copy commands", "Copy outputs", "Copy both"]) {
      await act(async () => screen.getByRole("button", { name }).click());
      await settle();
    }
    expect(clipboard).toEqual([
      "one\nthree",
      "output of b0\noutput of b2",
      "$ one\noutput of b0\n$ three\noutput of b2",
    ]);
    // The first Escape drops the selection, the next leaves the cards.
    fireEvent.keyDown(first!, { key: "Escape" });
    expect(screen.queryByTestId("card-selection")).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    fireEvent.keyDown(first!, { key: "Escape" });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it("a_command_cleared_from_the_pane_leaves_the_selection", async () => {
    const { history } = await cards(["one"]);
    fireEvent.keyDown(screen.getByRole("article"), { key: " " });
    act(() => history.removeCards());
    expect(screen.queryByTestId("card-selection")).toBeNull();
  });
});

describe("sudo is offered only where it runs the same command as root", () => {
  it.each(["systemctl restart nginx", "rm -rf /opt/x", "./install.sh --all", "chown me 'a file'", "kill -9 412"])("offers it for %s", async (line) => {
    expect(await sudoLine(line, "/")).toBe(`sudo ${line}`);
  });

  it.each([
    "make && make install",
    "make; make install",
    "cat a | tee /etc/hosts",
    "echo x > /etc/hosts",
    "sleep 9 &",
    "X=1 make",
    "$EDITOR /etc/hosts",
    "cat $(which node)",
    "cat `which node`",
    "(cd x)",
    "one\ntwo",
    "cd /root",
    "export A=1",
    "if true",
    "! true",
    "sudo ls",
    "printf -v result hello",
    "kill %1",
    "",
  ])("does not offer it for %j", async (line) => {
    expect(await sudoLine(line, "/")).toBeNull();
    // Decided before the host is asked, so the host's reading cannot change it.
    expect(host).toEqual([]);
  });

  it("does_not_offer_it_for_an_alias_a_function_or_a_line_the_host_could_not_read", async () => {
    const says = async (over: object, command: object = {}) => {
      answers.command_inspect = ({ line }) => inspection(line as string, over, command);
      return sudoLine("deploy now", "/");
    };
    expect(await says({ expansion: { expanded: "kubectl apply" } })).toBeNull();
    expect(await says({ caveats: ["Tervin could not read your shell aliases"] })).toBeNull();
    expect(await says({}, { unparsed: true })).toBeNull();
    expect(await says({}, { risk: { reasons: ["`deploy` is a shell function. Tervin cannot read its body, so what it runs is unknown."] } })).toBeNull();
    answers.command_inspect = () => Promise.reject(new Error("gone"));
    expect(await sudoLine("deploy now", "/")).toBeNull();
    expect(await says({})).toBe("sudo deploy now");
  });
});
