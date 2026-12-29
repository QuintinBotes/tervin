/**
 * @vitest-environment jsdom
 *
 * The language server bar and what is drawn in the editor (#989). The host is stood in for here;
 * `crates/tervin-app/tests/language_server.rs` drives a real server over a real pipe.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_BINDINGS } from "../lib/keymap";
import { useWorkspace } from "../lib/store";
import { DEFINITION_KEY } from "./LanguageServer";
import { MarkdownView } from "./MarkdownView";
import { editorMounted, typeInEditor } from "./editor.testing";
import { DRAFTS } from "./drafts";

const OFFER: api.LanguageOffer = {
  program: "/opt/bin/rust-analyzer",
  real: "/opt/cellar/ra",
  args: ["--stdio"],
  folder: "/repo",
  does: "It runs build scripts.",
};
const BLANK: api.LanguageRow = {
  server: "rust-analyzer",
  state: "off",
  why: null,
  offer: OFFER,
  on: false,
  version: null,
  report: null,
  busy: null,
  said: null,
  refused: null,
  hover: true,
  formatting: true,
  definition: true,
};
const problem = (line: number, from: number, to: number, message = "no such name"): api.LanguageProblem => ({
  from: { line, character: from },
  to: { line, character: to },
  severity: "error",
  message,
  source: "rustc",
});
const report = (...problems: api.LanguageProblem[]): api.LanguageReport => ({ problems, more: 0, unnumbered: false });

let row: api.LanguageRow;
let nudge: () => void = () => {};
/** Texts handed over, in order; null is "left the file". */
let handed: (string | null)[] = [];

/** The host has something new to say. */
async function says(next: Partial<api.LanguageRow>) {
  row = { ...row, ...next };
  await act(async () => nudge());
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  // jsdom measures nothing; the editor asks when it scrolls to a place.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
});

beforeEach(() => {
  row = { ...BLANK };
  handed = [];
  const texts: Record<string, string> = { "/repo/a.rs": "let a = nope;\nlet b = 1;\n", "/repo/b.rs": "fn b() {}\n" };
  vi.spyOn(api, "fsReadText").mockImplementation(async (path) => ({
    path,
    text: texts[path] ?? "",
    bytes: 1,
    not_writable: null,
  }));
  vi.spyOn(api, "fsWatchOpen").mockRejectedValue(new Error("not watched here"));
  vi.spyOn(api, "lspState").mockImplementation(async () => row);
  vi.spyOn(api, "lspSwitch").mockImplementation(async (_, shown) => {
    row = shown ? { ...row, state: "idle", on: true } : { ...BLANK };
    return row;
  });
  vi.spyOn(api, "lspSync").mockImplementation(async (_, text) => {
    handed.push(text);
    if (text !== null) row = { ...row, state: "running", on: true, version: (row.version ?? 0) + 1, report: null };
    return row;
  });
  vi.spyOn(api, "onLanguageServerChanged").mockImplementation(async (handler) => {
    nudge = handler;
    return () => {};
  });
});

afterEach(() => {
  cleanup();
  DRAFTS.clear();
  useWorkspace.setState({ markdownFile: null, markdownLine: null, openFiles: [] });
  vi.restoreAllMocks();
});

async function open(path = "/repo/a.rs") {
  useWorkspace.getState().setMarkdownFile(path);
  render(<MarkdownView />);
  await editorMounted(path);
  await screen.findByTestId("lsp-bar");
}

async function running() {
  row = { ...BLANK, state: "idle", on: true };
  await open();
  await waitFor(() => expect(handed).toHaveLength(1));
  await waitFor(() => expect(said()).toContain("running"));
}

const said = () => screen.getByTestId("lsp-state").textContent;
const marks = () => [...document.querySelectorAll(".cm-problem-error")].map((m) => m.textContent);

describe("turning one on", () => {
  it("shows the program, its arguments, the folder and what it can do before the yes, and sends no text before it", async () => {
    await open();
    expect(said()).toBe("Errors, hover and go to definition from rust-analyzer are off for this project.");
    typeInEditor("let c = 2;");
    fireEvent.click(screen.getByTestId("lsp-turn-on"));
    const asked = screen.getByTestId("lsp-consent").textContent!;
    for (const fact of [OFFER.program, OFFER.real!, "--stdio", "/repo", OFFER.does, "use the network", "unsaved edits included"]) {
      expect(asked).toContain(fact);
    }
    await new Promise((done) => setTimeout(done, 400));
    expect(handed).toEqual([]);
    expect(api.lspSwitch).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("lsp-yes"));
    await waitFor(() => expect(handed).toEqual(["let c = 2;"]));
    expect(api.lspSwitch).toHaveBeenCalledExactlyOnceWith("/repo/a.rs", {
      program: OFFER.program,
      args: OFFER.args,
      folder: OFFER.folder,
    });
    fireEvent.click(await screen.findByTestId("lsp-turn-off"));
    await waitFor(() => expect(said()).toContain("are off"));
    expect(api.lspSwitch).toHaveBeenLastCalledWith("/repo/a.rs", null);
  });

  it("says could not check, not installed and stopped as three different things", async () => {
    row = { ...BLANK, state: "unproven", offer: null, why: "Tervin could not check whether rust-analyzer is installed." };
    await open();
    expect(said()).toContain("could not check");
    row = { ...BLANK, state: "absent", offer: null, why: "rust-analyzer is not on your PATH." };
    fireEvent.click(screen.getByTestId("lsp-look"));
    await waitFor(() => expect(said()).toContain("not on your PATH"));
    expect(api.lspState).toHaveBeenLastCalledWith("/repo/a.rs", true);
    await says({ ...BLANK, state: "stopped", on: true, why: "it exited with status 3" });
    expect(said()).toContain("nothing checks this file: it exited with status 3");
    expect(handed).toEqual([]);
    fireEvent.click(screen.getByTestId("lsp-again"));
    await waitFor(() => expect(handed).toHaveLength(1));
  });
});

describe("what it says", () => {
  it("draws errors on the text they are about and takes them off at the first edit", async () => {
    await running();
    expect(said()).toContain("has not answered about this text yet");
    await says({ report: report(problem(0, 8, 12), problem(1, 99, 99, "past the end")) });
    // A place past its line's end is held inside it.
    expect(marks()).toEqual(["nope", ";"]);
    expect(said()).toContain("2 errors, 0 warnings");

    typeInEditor("let a = 1;");
    expect(marks()).toEqual([]);
    expect(said()).toContain("has not answered");
    // The report about the older text comes once more, late.
    await says({});
    expect(marks()).toEqual([]);
    await waitFor(() => expect(handed).toHaveLength(2));
    await says({ report: report() });
    expect(said()).toBe("rust-analyzer reported nothing about this text.");
  });

  it("does not call an empty list an answer while the server is still loading", async () => {
    await running();
    await says({ report: report(), busy: "Indexing" });
    expect(said()).toBe("rust-analyzer has reported nothing about this text so far. It is still working: Indexing.");
  });

  it("lists each error as a button that goes there", async () => {
    await running();
    await says({ report: report(problem(1, 4, 5)), refused: "change files" });
    expect(screen.getByTestId("lsp-refused").textContent).toBe("rust-analyzer asked Tervin to change files. Tervin refused.");
    fireEvent.click(screen.getByTestId("lsp-list"));
    const one = screen.getByRole("button", { name: /Error 2:5 no such name \(rustc\)/ });
    fireEvent.click(one);
    const view = await editorMounted();
    expect(view.state.selection.main.head).toBe("let a = nope;\n".length + 4);
  });

  it("draws hover text through the safe renderer: no element, no image, no link of its own", async () => {
    await running();
    vi.spyOn(api, "lspAsk").mockResolvedValue({
      parts: [
        { markdown: true, text: "**fn** <img src=x onerror=alert(1)> ![p](https://x.test/p.png) [run](command:rm) [doc](https://x.test)" },
        { markdown: false, text: "**plain**" },
      ],
      places: [],
    });
    fireEvent.click(screen.getByTestId("lsp-describe"));
    const box = await screen.findByTestId("lsp-described");
    expect(box.querySelector("img, a, script")).toBeNull();
    expect(box.querySelector("strong")?.textContent).toBe("fn");
    expect(box.textContent).toContain("command: is not a scheme Tervin opens");
    expect(box.querySelector("pre")?.textContent ?? "").toBeTruthy();
    expect(box.textContent).toContain("**plain**");
    expect(api.lspAsk).toHaveBeenCalledWith("/repo/a.rs", 1, "hover", { line: 0, character: 0 });
  });
});

/** A call that is answered when the test says so. */
function later<T>() {
  let answer!: (value: T) => void;
  const promise = new Promise<T>((done) => (answer = done));
  return { promise, answer: (value: T) => act(async () => answer(value)) };
}

describe("an answer that comes late", () => {
  it("does not put the text of a closed panel back", async () => {
    const first = later<api.LanguageRow>();
    vi.spyOn(api, "lspState").mockImplementationOnce(() => first.promise);
    useWorkspace.getState().setMarkdownFile("/repo/a.rs");
    const { unmount } = render(<MarkdownView />);
    await editorMounted("/repo/a.rs");
    unmount();
    await waitFor(() => expect(handed).toEqual([null]));
    handed = [];
    await running();
    typeInEditor("new");
    await waitFor(() => expect(handed.at(-1)).toBe("new"));
    const before = [...handed];
    await first.answer({ ...BLANK, state: "idle", on: true });
    await new Promise((done) => setTimeout(done, 50));
    expect(handed).toEqual(before);
  });

  it("does not draw a running server after it was turned off", async () => {
    await running();
    const old = { ...row };
    const slow = later<api.LanguageRow>();
    vi.spyOn(api, "lspState").mockImplementationOnce(() => slow.promise);
    await act(async () => nudge());
    fireEvent.click(screen.getByTestId("lsp-turn-off"));
    await waitFor(() => expect(said()).toContain("are off"));
    await slow.answer(old);
    expect(said()).toContain("are off");
  });

  it("does not open a definition asked for in a file that was left", async () => {
    await running();
    const slow = later<{ parts: api.LanguagePart[]; places: api.LanguagePlace[] }>();
    vi.spyOn(api, "lspAsk").mockImplementation(() => slow.promise);
    fireEvent.click(screen.getByTestId("lsp-define"));
    await waitFor(() => expect(api.lspAsk).toHaveBeenCalled());
    act(() => useWorkspace.getState().setMarkdownFile("/repo/b.rs"));
    await editorMounted("/repo/b.rs");
    await slow.answer({ parts: [], places: [{ path: "/repo/c.rs", at: { line: 0, character: 0 }, closed: null }] });
    expect(useWorkspace.getState().markdownFile).toBe("/repo/b.rs");
    expect(screen.queryByTestId("lsp-note")).toBeNull();
  });

  it("does not draw the errors of another window's text, or of a server started again, on this one", async () => {
    await running();
    await says({ version: 7, report: report(problem(0, 4, 5)) });
    expect(marks()).toEqual([]);
    expect(said()).toContain("has not answered");
  });

  it("does not say an unnumbered empty report is about this text", async () => {
    await running();
    await says({ report: { problems: [], more: 0, unnumbered: true } });
    expect(said()).toBe(
      "rust-analyzer has reported nothing about this text so far. It does not say which edit its reports are about, so they can be about an earlier one.",
    );
  });
});

describe("the definition", () => {
  it("opens one inside the project, and names one outside it", async () => {
    await running();
    const ask = vi.spyOn(api, "lspAsk").mockResolvedValue({
      parts: [],
      places: [{ path: "/usr/a.h", at: { line: 6, character: 0 }, closed: "/usr/a.h is outside the open project." }],
    });
    fireEvent.click(screen.getByTestId("lsp-define"));
    expect((await screen.findByTestId("lsp-places")).textContent).toBe(
      "/usr/a.h:7. Not opened: /usr/a.h is outside the open project.",
    );
    expect(useWorkspace.getState().markdownFile).toBe("/repo/a.rs");

    ask.mockResolvedValue({ parts: [], places: [{ path: "/repo/b.rs", at: { line: 0, character: 3 }, closed: null }] });
    const view = await editorMounted();
    fireEvent.keyDown(view.contentDOM, { key: DEFINITION_KEY, keyCode: 123 });
    await editorMounted("/repo/b.rs");
    expect(useWorkspace.getState().markdownLine).toEqual({ path: "/repo/b.rs", line: 1 });
    // The file that was left is closed with the server, and before the next is handed over.
    await waitFor(() => expect(handed.slice(-2)).toEqual([null, "fn b() {}\n"]));
  });

  it("is on a key the app does not hold", () => {
    expect(DEFAULT_BINDINGS.filter((b) => b.keys.toLowerCase().includes(DEFINITION_KEY.toLowerCase()))).toEqual([]);
  });

  it("is not asked about text the server has not read", async () => {
    await running();
    const ask = vi.spyOn(api, "lspAsk");
    typeInEditor("let z = 1;");
    fireEvent.click(screen.getByTestId("lsp-define"));
    await waitFor(() => expect(screen.getByTestId("lsp-note").textContent).toContain("has not read this text yet"));
    expect(ask).not.toHaveBeenCalled();
  });
});
