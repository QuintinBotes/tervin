/**
 * @vitest-environment jsdom
 *
 * The search and image addons are not loaded until first use.
 *
 * Both used to be constructed inside every pane's mount, and they belong to features
 * most panes never touch: search needs an overlay somebody opened, inline images need
 * a program that emits sixel or iTerm2's protocol. The claims here are the two halves
 * of the laziness and the two behaviours it must not cost:
 *
 * - a pane that only ever prints ordinary output never loads either addon;
 * - the first use loads the real module and it works — a real match found, a real
 *   `ImageAddon` attached — with no byte lost or reordered around the fetch;
 * - the DOM renderer's image skip survives: jsdom pins `dom` (it has no GPU and no 2D
 *   canvas), so the mounted half of this file is exactly the pane shape that contract
 *   is about;
 * - the sequences a pane sees every day that *look* image-adjacent — vim's DECRQSS
 *   startup query, tmux passthrough, iTerm2's SetUserVar — do not pay for the addon.
 *
 * The gate itself is driven directly with a real `Terminal` for the non-DOM arm,
 * because a mounted pane in jsdom can only ever exercise `off`. Nothing about the
 * addons is mocked; the dynamic import fetches the real modules.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import {
  installBrowserGaps,
  mountApp,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import {
  ImageAddonGate,
  paneLazyAddons,
  paneObservability,
  searchInPane,
  serialisePane,
  writeToPane,
} from "./TerminalPane";

const encoder = new TextEncoder();

/** Whatever each spawned pane was handed to deliver its shell's output through. */
const feeds = new Map<string, (bytes: Uint8Array) => void>();

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  feeds.clear();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    const paneId = `backend_${feeds.size + 1}`;
    feeds.set(paneId, onOutput);
    return {
      pane_id: paneId,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

/** The active pane of the active tab — the one pane these scenarios act on. */
function focusedPane(): string {
  const s = useWorkspace.getState();
  const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId;
  if (!paneId) throw new Error("no focused pane, so there is nothing to act on");
  return paneId;
}

/** The shell this pane's keystrokes go to, read the way `writeToPane` sends to it. */
function shellBehind(paneId: string): string | null {
  vi.mocked(api.ptyWrite).mockClear();
  writeToPane(paneId, "");
  return vi.mocked(api.ptyWrite).mock.calls.at(-1)?.[0] ?? null;
}

/** Write bytes into a pane the way its shell writes them: through the PTY callback. */
async function feedPane(paneId: string, text: string) {
  const shell = shellBehind(paneId);
  const feed = shell ? feeds.get(shell) : undefined;
  if (!feed) throw new Error(`pane ${paneId} has no shell to deliver output from`);
  act(() => feed(encoder.encode(text)));
  // xterm's write queue is asynchronous, so handing the bytes over is not the same as
  // the buffer holding them. The trailing newline is stripped from the check because
  // `SerializeAddon` renders a line break at the end of the buffer as cursor movement
  // rather than as the literal `\r\n` that produced it.
  await waitFor(() => expect(serialisePane(paneId)).toContain(text.replace(/[\r\n]+$/, "")));
}

async function mountedPane(): Promise<string> {
  await mountApp();
  const pane = focusedPane();
  await waitFor(() => expect(paneObservability(pane)).toEqual({ kind: "observed" }));
  return pane;
}

/** A sixel image, complete: DCS introducer, raster attributes, data, terminator. */
const SIXEL = '\x1bP0;0;8q"1;1;4;4#0;2;100;0;0#0~~~~$\x1b\\';

describe("through a mounted pane, which jsdom pins to the DOM renderer", () => {
  it("a pane that only prints ordinary output loads neither addon", async () => {
    const pane = await mountedPane();
    // The coloured line goes in raw — `SerializeAddon` re-encodes SGR in its own
    // spelling, so its arrival is proven by the plain marker fed after it instead of
    // by matching escapes against a serializer's rendering of them.
    const shell = shellBehind(pane);
    act(() => feeds.get(shell!)!(encoder.encode("\x1b[31mcoloured too\x1b[0m\r\n")));
    await feedPane(pane, "plain build output\r\n");

    // `off` rather than `idle` is itself the mounted claim: on the DOM renderer the
    // image machinery is skipped outright, not merely waiting.
    expect(paneLazyAddons(pane)).toEqual({ search: false, images: "off" });
  });

  it("the DOM renderer's image skip survives a real sixel arriving", async () => {
    const pane = await mountedPane();
    await feedPane(pane, "before-sixel\r\n");
    // The sequence that would load the addon anywhere else. `feedPane` cannot wait on
    // the sixel bytes themselves — they are consumed, not printed — so it is bracketed
    // by text whose arrival proves the write went through.
    const shell = shellBehind(pane);
    act(() => feeds.get(shell!)!(encoder.encode(SIXEL)));
    await feedPane(pane, "after-sixel\r\n");

    expect(paneLazyAddons(pane)?.images).toBe("off");
  });

  it("opening search loads the addon, and the first query finds real text", async () => {
    const pane = await mountedPane();
    await feedPane(pane, "a needle-alpha in the scrollback\r\n");

    // Nothing loaded yet: output alone is not use.
    expect(paneLazyAddons(pane)?.search).toBe(false);

    // The overlay's open flag is the trigger the product uses — the module-level
    // subscription, not a component. The first query may land before the module has
    // arrived and reads as "no match yet"; the retry below is the overlay's own
    // behaviour, which re-runs the search on every keystroke.
    act(() => useWorkspace.getState().setSearch(true));
    await waitFor(() => expect(searchInPane(pane, "needle-alpha")).toBe(true));
    expect(paneLazyAddons(pane)?.search).toBe(true);
  });
});

describe("the image gate, driven directly with a real terminal", () => {
  /** The non-DOM pane shape: a real Terminal and a gate that is allowed to load. */
  function gatedTerminal(): { term: Terminal; gate: ImageAddonGate } {
    const term = new Terminal({ allowProposedApi: true, cols: 80, rows: 24 });
    const host = document.createElement("div");
    document.body.appendChild(host);
    term.open(host);
    return { term, gate: new ImageAddonGate(term, true) };
  }

  /** Every non-empty buffer line, so ordering claims read the terminal itself. */
  function bufferLines(term: Terminal): string[] {
    const lines: string[] = [];
    for (let i = 0; i < term.buffer.active.length; i++) {
      lines.push(term.buffer.active.getLine(i)?.translateToString(true) ?? "");
    }
    return lines.filter(Boolean);
  }

  it("says when output held for the addon has been written, which is after it arrived", async () => {
    // #436: a save in between reads a screen without it, and must not count it as saved.
    const { term, gate } = gatedTerminal();
    let released: string[] | null = null;
    gate.onReleased = () => term.write("", () => (released = bufferLines(term)));
    gate.write(encoder.encode(`\x1bP0;0;8q"1;1;4;4#0;2;100;0;0#0~~~~$\x1b\\BUILD DONE\r\n`));
    expect(gate.state).toBe("loading");
    expect(released).toBeNull();

    await vi.waitFor(() => expect(released?.join(" ")).toContain("BUILD DONE"));
    term.dispose();
  });

  it("a write of Tervin's own meant to follow the output waits for the output held here", async () => {
    // #187, finding 12: the replay's boundary ran before a replay with an image in it was
    // parsed, so the replay's own marks were counted as live ones.
    const { term, gate } = gatedTerminal();
    let seen: string[] | null = null;
    gate.write(encoder.encode(`${SIXEL}\r\nREPLAYED\r\n`));
    gate.writeAfter("", () => (seen = bufferLines(term)));
    gate.writeAfter("BANNER\r\n");
    gate.write(encoder.encode("LIVE\r\n"));
    expect(gate.state).toBe("loading");

    await vi.waitFor(() => expect(bufferLines(term).join(" ")).toContain("LIVE"));
    expect(seen).toContain("REPLAYED");
    expect(seen).not.toContain("BANNER");
    expect(bufferLines(term).filter((line) => /^[A-Z]+$/.test(line))).toEqual(["REPLAYED", "BANNER", "LIVE"]);
    term.dispose();
  });

  it("ordinary output, colours included, never triggers the load", async () => {
    const { term, gate } = gatedTerminal();
    gate.write(encoder.encode("plain\r\n\x1b[1;32mgreen\x1b[0m\r\n\x1b]0;a title\x07"));
    gate.write(encoder.encode("more output\r\n"));
    await new Promise<void>((resolve) => term.write("", () => resolve()));

    expect(gate.state).toBe("idle");
    term.dispose();
  });

  it("vim's DECRQSS query, tmux passthrough and SetUserVar do not pay for the addon", async () => {
    const { term, gate } = gatedTerminal();
    // The DCS strings a pane actually sees day to day: vim asks for SGR at startup,
    // tmux wraps escapes in passthrough, iTerm2's OSC 1337 carries more than images.
    gate.write(encoder.encode("\x1bP$qm\x1b\\"));
    gate.write(encoder.encode("\x1bPtmux;\x1b\x1b]0;inner\x07\x1b\\"));
    gate.write(encoder.encode("\x1b]1337;SetUserVar=foo=YmFy\x07"));
    await new Promise<void>((resolve) => term.write("", () => resolve()));

    expect(gate.state).toBe("idle");
    term.dispose();
  });

  it("the first sixel loads the real addon, with the introducer split across two reads", async () => {
    const { term, gate } = gatedTerminal();
    gate.write(encoder.encode("before-image\r\n"));
    expect(gate.state).toBe("idle");

    // Split inside the introducer's parameters — the boundary the withheld tail
    // exists for. After the head the gate has no verdict yet and must not have one:
    // `ESC P 0;` could still finish as a DECRQSS-shaped non-image. What it also must
    // not have done is written those bytes — the parser would have started the
    // sequence with no image handler — which the ordering assertion below would
    // catch as a half-swallowed sixel.
    const [head, tail] = ["\x1bP0;", `0;8q"1;1;4;4#0;2;100;0;0#0~~~~$\x1b\\`];
    gate.write(encoder.encode(`${head}`));
    expect(gate.state).toBe("idle");
    gate.write(encoder.encode(tail));
    expect(gate.state).toBe("loading");
    gate.write(encoder.encode("after-image\r\n"));

    // The real module, really attached — not "the import was kicked".
    await waitFor(() => expect(gate.state).toBe("attached"));

    // Nothing was lost or reordered around the fetch: the text before the image and
    // the text after it sit in the buffer in the order the program wrote them.
    await new Promise<void>((resolve) => term.write("", () => resolve()));
    const lines = bufferLines(term);
    const before = lines.findIndex((line) => line.includes("before-image"));
    const after = lines.findIndex((line) => line.includes("after-image"));
    expect(before).toBeGreaterThanOrEqual(0);
    expect(after).toBeGreaterThan(before);
    term.dispose();
  });

  it("an iTerm2 File= payload triggers the load too", async () => {
    const { term, gate } = gatedTerminal();
    gate.write(encoder.encode("\x1b]1337;File=name=dGVzdA==;size=4;inline=1:aGVsbG8=\x07"));
    await waitFor(() => expect(gate.state).toBe("attached"));
    term.dispose();
  });

  it("a disposed pane drops what the gate was holding instead of writing into it", async () => {
    const { term, gate } = gatedTerminal();
    gate.write(encoder.encode(SIXEL));
    expect(gate.state).toBe("loading");
    gate.dispose();
    term.dispose();
    // The fetch resolves after the pane is gone; the claim is only that nothing
    // throws and nothing is written — a disposed terminal accepts no bytes.
    await waitFor(() => expect(gate.state).not.toBe("loading"));
  });
});
