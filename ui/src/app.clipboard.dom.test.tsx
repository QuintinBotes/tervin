/**
 * @vitest-environment jsdom
 *
 * OSC 52: an answer, a memory per host, and a refusal that is said out loud.
 *
 * A program in a pane can ask for the system clipboard. Tervin parsed those requests,
 * emitted them, and put a notice in the rail saying it "did not allow it automatically"
 * — with nothing anywhere in the product that could allow it. That is the dead-end
 * control DESIGN.md rejects: a sentence about a decision nobody could make.
 *
 * The claims below are about the decision, not about the rendering. Each one drives the
 * real `clipboard://requested` event into whatever actually subscribed to it, which is
 * `TerminalPane` rather than `App` — the payload names a pane by the id `pty_spawn`
 * returned, and the store keys panes by the id the UI made before the shell existed, so
 * a handler that filtered on the wrong one would raise nothing at all and pass a test
 * written against a fixture.
 *
 * `navigator.clipboard` is stubbed, and that is the one thing here that is not real:
 * jsdom implements no clipboard, and "the system clipboard now holds `hello`" is a claim
 * only the manual lane can settle. What is asserted is which text was handed to it, and
 * that a denied request hands it nothing.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace } from "./lib/store";
import { mergeLikeTheHost } from "./settingsrows.harness";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** The directory each spawned pane was opened in, in spawn order. */
let spawnedIn: string[];
/** Everything handed to the system clipboard, in order. */
let written: string[];
/**
 * Whether the stubbed clipboard refuses the write.
 *
 * Not an invented failure: a webview rejects `writeText` when its document is not
 * focused, which is the state a pane in a background tab is in for the whole time a
 * build is running — the exact case OSC 52 arrives from.
 */
let clipboardRefuses: boolean;
/** Settings written, by key, most recent last. */
let saved: [string, string][];

/** The backend pane id `pty_spawn` answers with for the app's first pane. */
const BACKEND_PANE = "backend-1";

function backend(): void {
  listeners = new Map();
  spawnedIn = [];
  written = [];
  saved = [];
  clipboardRefuses = false;

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawnedIn.push(request.cwd ?? "");
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });

  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  // What was written is what is read back, as the host's settings table answers.
  vi.spyOn(api, "settingsGet").mockImplementation(
    async (key) => saved.filter(([k]) => k === key).at(-1)?.[1] ?? null,
  );

  // jsdom has no clipboard at all, so this is the whole of it rather than a patch.
  Object.defineProperty(window.navigator, "clipboard", {
    value: {
      writeText: async (text: string) => {
        if (clipboardRefuses) {
          throw new DOMException("Document is not focused.", "NotAllowedError");
        }
        written.push(text);
      },
    },
    configurable: true,
  });
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await settle();
}

/**
 * Let the browser catch up.
 *
 * The pane starts its shell from a pair of frame callbacks, so this drains the timer
 * queue rather than waiting a duration. A ceiling, not an expectation.
 */
async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Wait until the app's first pane has spawned and recorded its backend id. */
async function paneReady(): Promise<void> {
  for (let i = 0; i < 60 && spawnedIn.length < 1; i++) await settle(1);
  if (spawnedIn.length < 1) throw new Error("no pane called pty_spawn");
  // One more round for the `.then` that records the backend's pane id.
  await settle();
}

/** An OSC 52 write, in the shape the backend emits it. */
function request(over: Partial<api.ClipboardWriteRequest> = {}): api.ClipboardWriteRequest {
  return {
    paneId: BACKEND_PANE,
    host: "local",
    selection: "c",
    text: "hello",
    bytes: 5,
    ...over,
  };
}

function rows(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>('[data-testid="clipboard-request"]')];
}

function only(container: HTMLElement): HTMLElement {
  const found = rows(container);
  if (found.length !== 1) {
    throw new Error(`expected one clipboard request on screen, found ${found.length}`);
  }
  return found[0]!;
}

function click(row: HTMLElement, testId: string): void {
  const button = row.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
  if (!button) throw new Error(`the request row has no ${testId}`);
  fireEvent.click(button);
}

function notices(container: HTMLElement): string {
  return [...container.querySelectorAll('[data-testid="notice"]')]
    .map((n) => n.textContent ?? "")
    .join("\n");
}

beforeAll(installBrowserGaps);

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a program asking to write the clipboard", () => {
  it("is raised as a question naming the host and the size", async () => {
    const { container } = await mountApp();
    await paneReady();

    await emit("clipboard://requested", request({ text: "hello", bytes: 5 }));

    const row = only(container);
    // The host is the difference between a local script and something running over SSH,
    // which is the whole reason this is a question rather than an action.
    expect(row.textContent).toContain("this machine");
    expect(row.textContent).toContain("5 bytes");
    // And the payload, because "allow or deny" with the contents hidden is a guess.
    expect(row.querySelector('[data-testid="clipboard-preview"]')?.textContent).toBe("hello");
    expect(written).toEqual([]);
  });

  it("puts the text on the clipboard when it is allowed, and not before", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request({ text: "hello" }));

    expect(written).toEqual([]);
    click(only(container), "clipboard-allow");

    expect(written).toEqual(["hello"]);
    expect(rows(container)).toHaveLength(0);
  });

  it("leaves the clipboard untouched when it is denied", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request({ text: "secret" }));

    click(only(container), "clipboard-deny");

    // The claim is not "the row went away" — it is that nothing was written. A Deny that
    // dismissed the row and wrote anyway would look identical on screen.
    expect(written).toEqual([]);
    expect(rows(container)).toHaveLength(0);
  });

  it("names a remote host as itself rather than as this machine", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request({ host: "build-server-07" }));

    expect(only(container).textContent).toContain("build-server-07");
    expect(only(container).textContent).not.toContain("this machine");
  });

  it("says what “this machine” is worth, and does not say it about a named host", async () => {
    // `local` means *no host was reported*, not *observed to be here*: an ssh session
    // with no shell integration on the far side emits OSC 52 through the tunnel and
    // reports nothing, arriving indistinguishable from a local script. The row has to
    // say that where the answer is given, because an always-allow made on the strength
    // of "this machine" would also cover whatever this machine is logged in to.
    const { container } = await mountApp();
    await paneReady();

    await emit("clipboard://requested", request());
    expect(only(container).textContent).toContain("No other host was reported for this pane");
    click(only(container), "clipboard-deny");

    // A named host is evidence — something reported it — so there is nothing to qualify.
    await emit("clipboard://requested", request({ host: "build-server-07" }));
    expect(only(container).textContent).not.toContain("No host was reported");
  });

  it("is ignored by a pane it did not arrive for", async () => {
    const { container } = await mountApp();
    await paneReady();

    await emit("clipboard://requested", request({ paneId: "some-other-pane" }));

    // The filter is the load-bearing part: the payload names the backend's pane id, and
    // a handler comparing it against the store's would match nothing and ask nothing.
    expect(rows(container)).toHaveLength(0);
  });

  it("says the target it cannot honour instead of quietly substituting one", async () => {
    const { container } = await mountApp();
    await paneReady();
    // `p` is the X primary selection. macOS has no such thing, so allowing this writes
    // somewhere the program did not ask for — which the row states.
    await emit("clipboard://requested", request({ selection: "p" }));

    expect(only(container).textContent).toContain("macOS has only one clipboard");
  });
});

describe("a clipboard write the system refuses", () => {
  it("says_the_write_was_refused_rather_than_that_it_happened", async () => {
    // The standing-answer path, which is the one that runs with nobody watching. It used
    // to hand the text to `writeText`, ignore the promise, and state on the next line
    // that the program "wrote to the clipboard" — an assertion about an event it had not
    // waited to see. A webview refuses the write while its window is unfocused, so the
    // sentence was most likely to be wrong in exactly the case it was written for: a
    // background build that finished and copied its result.
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request({ text: "first" }));
    const row = only(container);
    fireEvent.click(row.querySelector('[data-testid="clipboard-remember"]')!);
    click(row, "clipboard-allow");

    clipboardRefuses = true;
    await emit("clipboard://requested", request({ text: "second", bytes: 6 }));

    expect(written).toEqual(["first"]);
    expect(notices(container)).toContain("the system refused the write");
    expect(notices(container)).toContain("the clipboard is unchanged");
    expect(notices(container)).not.toContain("wrote to the clipboard.");
  });

  it("does_not_let_a_pressed_allow_button_imply_a_clipboard_that_did_not_change", async () => {
    // Answering by hand is silent when it works — the question was on screen a moment
    // ago. A refusal cannot be: nothing else on screen would contradict the belief that
    // the payload is on the pasteboard, and the place that gets discovered is the paste.
    clipboardRefuses = true;
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request({ text: "secret" }));

    click(only(container), "clipboard-allow");
    await settle();

    expect(written).toEqual([]);
    expect(notices(container)).toContain("the system refused it");
  });
});

describe("always allowing one host", () => {
  it("answers that host's next write without asking, and remembers it across a restart", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request({ text: "first" }));

    const row = only(container);
    fireEvent.click(row.querySelector('[data-testid="clipboard-remember"]')!);
    click(row, "clipboard-allow");

    expect(written).toEqual(["first"]);
    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual(["local"]);

    await emit("clipboard://requested", request({ text: "second" }));

    expect(rows(container)).toHaveLength(0);
    expect(written).toEqual(["first", "second"]);
    // Not silent. The clipboard changed with nobody touching it, and this line is also
    // the only route to the control in Settings that takes the answer back.
    expect(notices(container)).toContain("You always allow this host");

    // Written where a restart will find it. The store is module state that survives a
    // remount, so the restart is modelled by reading the setting back in rather than by
    // pretending the process ended.
    const persisted = saved.filter(([key]) => key === "clipboardAllowedHosts");
    expect(persisted.at(-1)?.[1]).toBe(JSON.stringify(["local"]));

    vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
      key === "clipboardAllowedHosts" ? JSON.stringify(["local"]) : null,
    );
    await act(async () => {
      useWorkspace.setState({ clipboardAllowedHosts: [] });
      await useWorkspace.getState().loadAppearance();
    });
    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual(["local"]);
  });

  // #330: another window forgot the host; this window's copy of the list is stale.
  it("asks_again_when_another_window_has_since_forgotten_the_host", async () => {
    const { container } = await mountApp();
    await paneReady();
    act(() => useWorkspace.setState({ clipboardAllowedHosts: ["local"] }));
    saved.push(["clipboardAllowedHosts", "[]"]);

    await emit("clipboard://requested", request({ text: "after revoke" }));

    await waitFor(() => expect(rows(container)).toHaveLength(1));
    expect(written).toEqual([]);
    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual([]);
  });

  it("still asks about a different host, which is what typing ssh makes this pane", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request());

    const row = only(container);
    fireEvent.click(row.querySelector('[data-testid="clipboard-remember"]')!);
    click(row, "clipboard-allow");

    // Same pane, different machine: OSC 7 moves a pane's host the moment its shell does,
    // and an answer given about this laptop must not follow the pane onto a build server.
    await emit("clipboard://requested", request({ host: "build-server-07", text: "theirs" }));

    expect(only(container).textContent).toContain("build-server-07");
    expect(written).toEqual(["hello"]);
  });

  // #932: empty is a pane Tervin cannot place, so one answer would cover every such pane.
  it("asks each time and offers no standing answer for a machine it cannot name", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request({ host: "" }));

    const row = only(container);
    expect(row.textContent).toContain("A program on a machine Tervin cannot name asked to write");
    expect(row.querySelector('[data-testid="clipboard-remember"]')).toBeNull();
    await act(async () => {
      const asked = useWorkspace.getState().clipboardRequests[0]!;
      useWorkspace.getState().answerClipboardRequest(asked.id, true, true);
    });
    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual([]);
  });

  it("grants nothing when the box is ticked and Deny is pressed", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request());

    const row = only(container);
    fireEvent.click(row.querySelector('[data-testid="clipboard-remember"]')!);
    click(row, "clipboard-deny");

    // Nobody grants a standing permission by refusing to use it. A remembered host
    // recorded here would allow every later write from this machine on the strength of
    // a checkbox the user answered No to.
    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual([]);
    expect(written).toEqual([]);
    await emit("clipboard://requested", request({ text: "again" }));
    expect(rows(container)).toHaveLength(1);
  });

  it("is undone by forgetting the host, which is the only reason the memory is offered", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request());

    const row = only(container);
    fireEvent.click(row.querySelector('[data-testid="clipboard-remember"]')!);
    click(row, "clipboard-allow");

    await act(async () => {
      useWorkspace.getState().forgetClipboardHost("local");
    });
    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual([]);
    expect(saved.filter(([key]) => key === "clipboardAllowedHosts").at(-1)?.[1]).toBe("[]");

    await emit("clipboard://requested", request({ text: "asks again" }));
    expect(only(container).textContent).toContain("asked to write");
  });

  it("remembers nothing when the box is left alone, however many times Allow is pressed", async () => {
    const { container } = await mountApp();
    await paneReady();

    await emit("clipboard://requested", request({ text: "one" }));
    click(only(container), "clipboard-allow");
    await emit("clipboard://requested", request({ text: "two" }));
    click(only(container), "clipboard-allow");

    expect(written).toEqual(["one", "two"]);
    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual([]);
    // A third request is still a question. An allow that quietly became permanent after
    // enough presses would be a grant nobody gave.
    await emit("clipboard://requested", request({ text: "three" }));
    expect(rows(container)).toHaveLength(1);
  });
});

describe("the deny setting", () => {
  it("refuses without asking and says that it did, rather than dropping the request", async () => {
    const { container } = await mountApp();
    await paneReady();
    await act(async () => {
      useWorkspace.getState().setAppearance({ clipboardWrites: "deny" });
    });

    await emit("clipboard://requested", request({ text: "hello", bytes: 5 }));

    expect(rows(container)).toHaveLength(0);
    expect(written).toEqual([]);
    expect(notices(container)).toContain("Clipboard writes are set to Deny");
    expect(notices(container)).toContain("5 bytes");
  });
});

describe("a program asking to read the clipboard", () => {
  const reads = (container: HTMLElement) => [
    ...container.querySelectorAll<HTMLElement>('[data-testid="clipboard-read"]'),
  ];
  const asked = (over = {}) => ({ id: 4, paneId: BACKEND_PANE, host: "local", bytes: 1234, ...over });
  const refused = (over = {}) => ({ paneId: BACKEND_PANE, host: "local", reason: "timed-out", ...over });
  let answers: [number, boolean][];
  beforeEach(() => {
    answers = [];
    vi.spyOn(api, "clipboardReadAnswer").mockImplementation(async (id, allow) => void answers.push([id, allow]));
  });

  it("asks_with_the_pane_the_machine_and_the_size_and_sends_back_only_the_answer", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://read-asked", asked());

    const [row] = reads(container);
    expect(row!.textContent).toContain("A program in tab 1, pane 1, on this machine, asks to read the clipboard");
    expect(row!.textContent).toContain("1234 bytes");
    // What "this machine" is worth, where the answer is given.
    expect(row!.textContent).toContain("An ssh that a script");
    expect(answers).toEqual([]);

    click(row!, "clipboard-read-yes");
    expect(answers).toEqual([[4, true]]);
    expect(reads(container)).toHaveLength(0);

    await emit("clipboard://read-asked", asked({ id: 5 }));
    click(reads(container)[0]!, "clipboard-read-no");
    expect(answers.at(-1)).toEqual([5, false]);
  });

  it("says_so_when_a_yes_handed_nothing_over", async () => {
    vi.spyOn(api, "clipboardReadAnswer").mockRejectedValue({ message: "The clipboard changed after the question." });
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://read-asked", asked());
    click(reads(container)[0]!, "clipboard-read-yes");
    await settle();
    expect(notices(container)).toContain("The clipboard changed after the question");
  });

  it("takes_the_question_away_when_the_host_says_it_is_over_and_when_its_pane_closes", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://read-asked", asked());
    await emit("clipboard://read-ended", { id: 4 });
    await emit("clipboard://read-refused", refused());
    expect(reads(container)).toHaveLength(0);
    expect(notices(container)).toContain("nobody answered within 30 seconds");

    await emit("clipboard://read-asked", asked({ id: 5 }));
    act(() => useWorkspace.getState().removePane(Object.keys(useWorkspace.getState().panes)[0]!));
    expect(reads(container)).toHaveLength(0);
    expect(answers).toEqual([]);
  });

  it("a_no_to_an_offer_reaches_the_host_and_a_list_that_was_not_stored_is_not_shown", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://read-asked", asked({ host: "build-7", bytes: null }));
    click(reads(container)[0]!, "clipboard-read-no");
    await settle();
    // Which is what keeps the pane quiet for a minute.
    expect(answers).toEqual([[4, false]]);
    expect(useWorkspace.getState().clipboardReadHosts).toEqual([]);

    vi.spyOn(api, "settingsMerge").mockRejectedValue({ message: "The settings could not be written." });
    await emit("clipboard://read-asked", asked({ id: 5, host: "build-7", bytes: null }));
    click(reads(container)[0]!, "clipboard-read-yes");
    await settle();
    expect(useWorkspace.getState().clipboardReadHosts).toEqual([]);

    act(() => useWorkspace.setState({ clipboardReadHosts: ["build-7"] }));
    act(() => useWorkspace.getState().forgetClipboardReadHost("build-7"));
    await settle();
    expect(useWorkspace.getState().clipboardReadHosts).toEqual(["build-7"]);
    expect(notices(container)).toContain("The settings could not be written");
  });

  it("offers_to_let_a_refused_host_ask_and_keeps_that_apart_from_writing", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://read-asked", asked({ host: "build-7", bytes: null }));
    expect(reads(container)).toHaveLength(1);
    expect(reads(container)[0]!.textContent).toContain("build-7");

    click(reads(container)[0]!, "clipboard-read-yes");
    await settle();
    expect(answers).toEqual([[4, true]]);
    expect(useWorkspace.getState().clipboardReadHosts).toEqual(["build-7"]);
    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual([]);
    expect(saved.filter(([key]) => key === "clipboardReadHosts").at(-1)?.[1]).toBe('["build-7"]');

    act(() => useWorkspace.getState().forgetClipboardReadHost("build-7"));
    await settle();
    expect(saved.filter(([key]) => key === "clipboardReadHosts").at(-1)?.[1]).toBe("[]");
  });
});

describe("a pane that goes away", () => {
  it("takes its unanswered clipboard questions with it", async () => {
    const { container } = await mountApp();
    await paneReady();
    await emit("clipboard://requested", request());
    expect(rows(container)).toHaveLength(1);

    const paneId = Object.keys(useWorkspace.getState().panes)[0]!;
    await act(async () => {
      useWorkspace.getState().removePane(paneId);
    });

    // The row named a pane there is no longer any way to look at, so the question had
    // stopped being answerable; leaving it would offer Allow for a program that is gone.
    expect(rows(container)).toHaveLength(0);
    expect(written).toEqual([]);
  });
});
