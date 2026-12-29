/**
 * @vitest-environment jsdom
 *
 * A picture on its way to an agent (#979): into both composers, and into a pane. What crosses the
 * boundary is the claim, `thread_send` and the bytes written to a pane; the copy to a host is
 * `crates/tervin-app/tests/hand_over.rs`, over a real `sshd`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { handOver } from "../lib/attach";
import * as filedrop from "../lib/filedrop";
import { imageBytes } from "../lib/images";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { Composer } from "../surfaces/terminal/Composer";
import { TerminalPane, paneObservability } from "./TerminalPane";
import { ThreadPanel } from "./ThreadPanel";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const DATA = "iVBORwECAw==";
const PATH = "/tmp/tervin-0123456789abcdef0123456789abcdef.png";

function thread(image: api.CapabilityLevel): ThreadView {
  return {
    id: "thr_a",
    profileId: "p",
    runtimeId: "an-agent",
    title: "a",
    state: "awaiting_input",
    events: [],
    // Every other one is unknown, which the panel draws and this file is not about.
    capabilities: new Proxy({}, { get: (_, name) => (name === "image_input" ? image : { level: "unknown" }) }),
    permissions: { mode: "auto", tervin_can_intercept: true, explanation: "gated", denials: [] },
    paneId: null,
    info: {
      thread_id: "thr_a",
      profile_id: "p",
      runtime_id: "an-agent",
      running: true,
      accepts_input: true,
      turn_active: false,
      capabilities: null,
      metadata: { hook_runs: [], modes: [], tervin_hook_events: [], skills: [], slash_commands: [], cwd: "/p" },
      permissions: null,
      diagnostics: [],
    },
  } as unknown as ThreadView;
}

function hold(image: api.CapabilityLevel) {
  const held = thread(image);
  useWorkspace.setState({ threads: { thr_a: held }, activeThreadId: "thr_a" });
  vi.spyOn(api, "threadInfo").mockResolvedValue(held.info);
}

/** jsdom has no `ClipboardEvent` to build, so the payload is put on a real event of that type. */
function paste(target: Element, bytes: Uint8Array | null, text = "", type = "image/png") {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  const files = bytes ? [new File([bytes as BlobPart], "image.png", { type })] : [];
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text, files } });
  fireEvent(target, event);
  return event;
}

const box = () => {
  const boxes = document.querySelectorAll<HTMLTextAreaElement>("textarea");
  return boxes[boxes.length - 1]!;
};
const type = (text: string) => act(async () => void fireEvent.change(box(), { target: { value: text } }));
const submit = () => act(async () => void fireEvent.keyDown(box(), { key: "Enter", metaKey: true }));
const staged = () => useWorkspace.getState().stagedAttachments;
const said = () => useWorkspace.getState().notices.map((notice) => JSON.stringify(notice)).join("\n");

let send: ReturnType<typeof vi.spyOn>;
let drop: (paths: string[]) => void;

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  global.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // jsdom decodes no picture. One test below says this one does not decode.
  HTMLImageElement.prototype.decode = () => Promise.resolve();
  global.matchMedia ??= () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
});

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    composerDrafts: {},
    queuedPrompts: {},
    activeCwd: null,
    environment: null,
  });
});

afterEach(cleanup);

describe.each([
  ["the terminal's composer", () => render(<Composer />)],
  ["the Thread panel", () => render(<ThreadPanel />)],
] as const)("in %s", (_name, mount) => {
  beforeEach(() => {
    vi.spyOn(filedrop, "registerFileDropTarget").mockImplementation((_element, onDrop) => {
      drop = onDrop;
      return () => {};
    });
  });

  it("a_pasted_picture_is_drawn_with_its_size_and_goes_with_the_prompt_and_not_before", async () => {
    hold({ level: "partial", note: "Nobody has seen it arrive." });
    mount();
    expect(paste(box(), PNG).defaultPrevented).toBe(true);
    const drawn = await screen.findByTestId("staged-image");
    expect(drawn.querySelector("img")!.getAttribute("src")).toBe(`data:image/png;base64,${DATA}`);
    expect(drawn.textContent).toContain("7 B");
    expect(screen.getByTestId("staged-notes").textContent).toContain("Nobody has seen it arrive.");
    expect(send).not.toHaveBeenCalled();
    await type("what is this");
    await submit();
    expect(send).toHaveBeenCalledWith("thr_a", "what is this", [{ kind: "image", media_type: "image/png", data: DATA }]);
  });

  it("a_picture_is_not_taken_for_an_agent_that_does_not_and_the_reason_is_said", async () => {
    for (const level of [{ level: "unsupported", reason: "Text only." }, { level: "unknown" }] as const) {
      hold(level);
      useWorkspace.setState({ notices: [] });
      mount();
      paste(box(), PNG);
      expect(said()).toContain(level.level === "unknown" ? "does not know" : "Text only.");
      expect(staged()).toEqual([]);
      cleanup();
    }
    // Staged for one agent and then sent to another.
    hold({ level: "unsupported", reason: "Text only." });
    useWorkspace.setState({ stagedAttachments: [{ kind: "image", media_type: "image/png", data: DATA }] });
    mount();
    expect(screen.getByTestId("staged-notes").textContent).toContain("Text only.");
    await type("look");
    await submit();
    expect(send).not.toHaveBeenCalled();
    expect(box().value).toBe("look");
  });

  it("text_beside_a_picture_is_an_ordinary_paste_and_another_kind_of_picture_is_refused", async () => {
    hold({ level: "supported" });
    mount();
    expect(paste(box(), PNG, "a1\tb1").defaultPrevented).toBe(false);
    paste(box(), new Uint8Array([0x47, 0x49, 0x46, 0x38]), "", "image/gif");
    await waitFor(() => expect(said()).toContain("a PNG or a JPEG"));
    expect(staged()).toEqual([]);
  });

  it("a_picture_that_cannot_be_drawn_or_was_meant_for_another_thread_is_not_attached", async () => {
    hold({ level: "supported" });
    mount();
    vi.spyOn(HTMLImageElement.prototype, "decode").mockRejectedValueOnce(new Error("EncodingError"));
    paste(box(), PNG);
    await waitFor(() => expect(said()).toContain("damaged"));
    paste(box(), PNG);
    act(() => useWorkspace.setState({ activeThreadId: null }));
    await waitFor(() => expect(said()).toContain("You went to another Thread"));
    expect(staged()).toEqual([]);
  });

  it("a_dropped_picture_is_attached_and_other_files_are_paths_as_before", async () => {
    hold({ level: "supported" });
    const read = vi.spyOn(api, "droppedImage").mockResolvedValue({ media_type: "image/png", data: DATA });
    mount();
    await act(async () => drop(["/a/shot.PNG", "/a/notes.md"]));
    expect(read.mock.calls).toEqual([["/a/shot.PNG"]]);
    expect(staged()).toEqual([{ kind: "image", media_type: "image/png", data: DATA }]);
    expect(box().value).toBe("/a/notes.md ");
  });

  it("a_dropped_picture_this_agent_does_not_take_is_its_path_and_is_not_read", async () => {
    hold({ level: "unsupported", reason: "Text only." });
    const read = vi.spyOn(api, "droppedImage");
    mount();
    await act(async () => drop(["/a/shot.png"]));
    expect(read).not.toHaveBeenCalled();
    expect(box().value).toBe("/a/shot.png ");
    expect(said()).toContain("The path was written instead.");
  });

  it("text_that_holds_a_key_says_so_and_shows_it_before_it_is_sent", async () => {
    hold({ level: "supported" });
    const key = `ghp_${"a1B2".repeat(9)}`;
    useWorkspace.setState({
      stagedAttachments: [
        { kind: "text", label: "command: env", name: "env", text: `$ env\nA=${key}\nB=${key}x` },
        { kind: "selection", text: "nothing" },
        { kind: "file", path: "/a/b.rs" },
      ],
    });
    mount();
    const notes = () => screen.getByTestId("staged-notes").textContent;
    expect(notes()).toContain("2 values in this text look like a key, a token or a password.");
    expect(notes()).toContain("Only the path of a file is sent");
    const texts = screen.getAllByTestId("staged-text").map((one) => one.querySelector("pre")!.textContent);
    expect(texts[0]).toContain(key);
    expect(texts[1]).toBe("Selected terminal output:\n```\nnothing\n```");
    // A pattern of the person's that is still being looked for hides none of what was found.
    act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, hideSecrets: true, hideSecretPatterns: ["never-there"] } }));
    expect(notes()).toContain("2 values");
    // Covering is about what is drawn. With it off, what goes is no different.
    act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, hideSecrets: false } }));
    expect(notes()).toContain("2 values");
  });
});

describe("in a pane", () => {
  const PANE = "pane_picture";
  const sheet: api.PictureSheet = {
    alias: "prod",
    resolved: "you@10.0.0.1 port 22",
    hostKeys: ["SHA256:abc (ED25519)"],
    path: PATH,
    bytes: 7,
    sha256: "00",
    commandLine: "'sh' '-c' 'cat'",
    crosses: ["The picture, to a new file."],
  };

  async function pane() {
    window.localStorage.setItem("tervin.renderer.force", "dom");
    vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
    vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
    vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
    vi.spyOn(api, "ptySpawn").mockResolvedValue({
      pane_id: "backend_picture",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>);
    useWorkspace.setState({
      panes: {
        [PANE]: { id: PANE, title: "Shell", cwd: "/", threadId: null, exited: false, exitCode: null, bell: false },
      },
    });
    const { container } = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
    return container.querySelector("textarea")!;
  }
  const typed = () => vi.mocked(api.ptyWrite).mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes)).join("");

  it("a_picture_pasted_on_this_mac_types_its_path_with_no_return", async () => {
    const offer = vi.spyOn(api, "paneImageOffer").mockResolvedValue({ kind: "here", path: "/a b/p.png", unseen: false });
    const field = await pane();
    expect(paste(field, PNG).defaultPrevented).toBe(true);
    await waitFor(() => expect(typed()).toBe("'/a b/p.png' "));
    expect(offer).toHaveBeenCalledWith("backend_picture", DATA);
    expect(said()).not.toContain("picture");
  });

  it("a_pane_that_may_be_on_another_machine_is_said_to_be_one", async () => {
    vi.spyOn(api, "paneImageOffer").mockResolvedValue({ kind: "here", path: "/p.png", unseen: true });
    paste(await pane(), PNG);
    await waitFor(() => expect(said()).toContain("runs on another machine"));
  });

  it("a_picture_for_a_host_is_shown_with_where_it_goes_and_copied_only_on_the_press", async () => {
    vi.spyOn(api, "paneImageOffer").mockResolvedValue({ kind: "host", sheet });
    const copy = vi.spyOn(api, "paneImageCopy").mockResolvedValue(true);
    const field = await pane();
    paste(field, PNG);
    const shown = await screen.findByTestId("picture-sheet");
    for (const part of ["prod", sheet.resolved, sheet.hostKeys[0]!, PATH, "7 B", sheet.commandLine, sheet.crosses[0]!])
      expect(shown.textContent).toContain(part);
    // A Return meant for the shell presses nothing. Waited for: the sheet takes the focus in an
    // effect, which a loaded machine can run after the sheet is found.
    await waitFor(() => expect(document.activeElement).toBe(shown));
    expect(copy).not.toHaveBeenCalled();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy to prod" })));
    expect(copy).toHaveBeenCalledWith("backend_picture", sheet, DATA);
    expect(typed()).toBe(`${PATH} `);
    expect(screen.queryByTestId("picture-sheet")).toBeNull();
  });

  it("a_pane_that_left_the_host_while_it_was_copied_is_typed_nothing", async () => {
    vi.spyOn(api, "paneImageOffer").mockResolvedValue({ kind: "host", sheet });
    vi.spyOn(api, "paneImageCopy").mockResolvedValue(false);
    paste(await pane(), PNG);
    await screen.findByTestId("picture-sheet");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy to prod" })));
    expect(typed()).toBe("");
    expect(said()).toContain(PATH);
    expect(said()).toContain("no longer on that host");
  });

  it("a_copy_that_failed_or_was_closed_types_nothing", async () => {
    vi.spyOn(api, "paneImageOffer").mockResolvedValue({ kind: "host", sheet });
    const copy = vi.spyOn(api, "paneImageCopy").mockRejectedValue({ code: "x", message: "No route to prod." });
    const field = await pane();
    paste(field, PNG);
    const shown = await screen.findByTestId("picture-sheet");
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy to prod" })));
    expect(shown.textContent).toContain("No route to prod.");
    fireEvent.keyDown(shown, { key: "Escape" });
    expect(screen.queryByTestId("picture-sheet")).toBeNull();
    expect(copy).toHaveBeenCalledTimes(1);
    expect(typed()).toBe("");
  });
});

it("what_is_handed_over_is_never_staged_behind_a_thread_with_no_prompt_box", () => {
  const observed = { ...thread({ level: "supported" }), paneId: "p" } as ThreadView;
  useWorkspace.setState({ threads: { thr_a: observed }, activeThreadId: "thr_a" });
  handOver({ kind: "file", path: "/a" });
  expect(useWorkspace.getState().activeThreadId).toBeNull();
  expect(staged()).toEqual([{ kind: "file", path: "/a" }]);
});

it("the_size_of_base64_is_the_size_of_what_it_stands_for", () => {
  expect([0, 1, 2, 3, 7].map((n) => imageBytes(btoa("x".repeat(n))))).toEqual([0, 1, 2, 3, 7]);
});
