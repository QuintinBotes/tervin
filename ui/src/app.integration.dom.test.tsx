/**
 * @vitest-environment jsdom
 *
 * What a pane says while it cannot see command boundaries, and what it stops saying.
 *
 * The claim under test is that the answer is *live*. A pane's reason for recording no
 * Blocks used to be written once, inside the spawn's `.then`, and never touched again —
 * so a pane that typed `docker exec -it api sh` went on reporting whatever had been true
 * the moment it opened, and ⌘↑ and the tab-close question inherited that because both
 * read the same field. These tests drive the state through the event the Block builder
 * actually emits and assert every surface that consumes it: the status rail, the notice
 * rail, `paneObservability`, and the keystroke.
 *
 * Everything below the IPC boundary is real — a real `Terminal`, the real workspace, the
 * real keymap. Only the two calls that cross into Rust are stood in for, in the shapes
 * `crates/tervin-app/src/commands.rs` defines for them: `pty_spawn`'s answer and the
 * event channel. Neither is the thing under test. The state machine behind the event is
 * `block-engine`'s, and it has its own tests against a real PTY.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { paneObservability } from "./components/TerminalPane";
import { problems, useWorkspace, type Pane } from "./lib/store";
import { leaf } from "./lib/panes";

/** The id `pty_spawn` hands the first pane back, which is not the id the UI made for it. */
const BACKEND_PANE = "backend-pane-1";

/** Handlers the app subscribed, by event name. */
let listeners: Map<string, ((payload: unknown) => void)[]>;
/** How many panes have been answered, which is how a split is waited for. */
let spawnCount = 0;

/** Stand in for the backend, in its own shapes. */
function backend(spawn: Partial<api.SpawnResponse> = {}): void {
  listeners = new Map();
  spawnCount = 0;

  vi.spyOn(api, "on").mockImplementation(
    (event: string, handler: (payload: never) => void) => {
      const list = listeners.get(event) ?? [];
      list.push(handler as (payload: unknown) => void);
      listeners.set(event, list);
      return Promise.resolve(() => {});
    },
  );

  vi.spyOn(api, "ptySpawn").mockImplementation(async () => {
    spawnCount += 1;
    return {
      // One id per pane, as the backend generates them. Sharing one across a split
      // would have every pane answer every event, which is the bug the id-crossing
      // comments in `TerminalPane` exist about.
      pane_id: `backend-pane-${spawnCount}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
      ...spawn,
    };
  });
}

/**
 * Let the browser catch up.
 *
 * The pane starts its shell from a `requestAnimationFrame` pair and records its backend
 * id in a `.then`, neither of which can be awaited directly. Both are timer work.
 */
async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Wait until this many panes have an answer from `pty_spawn`, or say none came. */
async function panesReady(count = 1): Promise<void> {
  // Sixty turns is a deadline, not an expectation: a pane spawns from a pair of frame
  // callbacks, and a loaded machine can be slow to run them.
  for (let i = 0; i < 60 && spawnCount < count; i++) await settle(1);
  if (spawnCount < count) {
    throw new Error(
      `only ${spawnCount} of ${count} panes called pty_spawn, so there is no terminal to test`,
    );
  }
  // One more round for the `.then` that records the backend's id: without it a pane
  // drops every event as belonging to a different pane.
  await settle();
}

/** The store's id for the one pane on screen. */
function activePaneId(): string {
  const s = useWorkspace.getState();
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const paneId = tab?.activePaneId;
  if (!paneId) throw new Error("no pane is active, so there is nothing to ask about");
  return paneId;
}

/** Deliver `pane://integration`, exactly as `handle_block_events` emits it. */
async function integration(
  payload: Record<string, unknown>,
  backendPaneId = BACKEND_PANE,
): Promise<void> {
  const handlers = listeners.get("pane://integration") ?? [];
  if (handlers.length === 0) {
    throw new Error("no pane subscribed to pane://integration");
  }
  // Delivered to every subscriber, as Tauri delivers an app-wide event; each pane
  // decides for itself whether the id names it.
  await act(async () => {
    for (const handler of handlers) handler({ paneId: backendPaneId, ...payload });
  });
  await settle();
}

/**
 * What the problem row says about Blocks: the pane's own sentence, or null.
 *
 * It was the status bar's amber "no Blocks" and its tooltip until spec 048's phase 3 removed
 * the bar; the fault is a problem now, drawn in the sidebar's problem row while it holds.
 */
function railReason(container: HTMLElement): string | null {
  if (!container.querySelector("[data-testid='problem-row']")) return null;
  return (
    problems(useWorkspace.getState()).find((p) => p.id.startsWith("blocks:"))?.sentence ?? null
  );
}

/** Where a keystroke in a pane actually lands: xterm's own hidden textarea. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to navigate");
  return input;
}

/**
 * Start the notice list from empty.
 *
 * Mounting always produces notices belonging to the environment rather than to the pane:
 * the renderer is pinned to `dom` because jsdom has no GPU, and the startup calls fail
 * because there is no backend. Both are correct behaviour and neither is under test.
 */
async function clearNotices(): Promise<void> {
  await act(async () => useWorkspace.setState({ notices: [] }));
}

/** A pane the workspace opens to run a command, as the Connections panel builds one. */
function commandPane(over: Partial<Pane> = {}): Pane {
  return {
    id: "pane-managed",
    title: "prod",
    cwd: "/fixture",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    program: "ssh",
    args: ["prod"],
    env: [],
    remote: true,
    ...over,
  };
}

/** Put one tab holding one pane in the store, so `ensureFirstPane` opens no other. */
function seedPane(pane: Pane): void {
  useWorkspace.setState({
    panes: { [pane.id]: pane },
    tabs: [
      {
        id: "tab-seeded",
        title: pane.title,
        titlePinned: false,
        root: leaf(pane.id),
        activePaneId: pane.id,
        zoomedPaneId: null,
      },
    ],
    activeTabId: "tab-seeded",
  });
}

/** `docker exec -it api sh`, confirmed: bytes came back and no mark came with them. */
const CONTAINER_UNREPORTED = {
  state: "unreported",
  kind: "container",
  target: "api",
  configuredTarget: null,
  shell: "sh",
  command: "docker exec -it api sh",
};

const CONTAINER_REASON =
  "Blocks are not forming in this pane: `docker exec -it api sh` is running and no prompt marks have arrived from inside it.";

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

// `App` listens on `window` with capture, so a surviving instance would answer the next
// test's keys as well as its own.
afterEach(cleanup);

describe("a pane whose prompt has gone somewhere the shell hook does not reach", () => {
  it("says_in_the_rail_which_command_took_the_prompt_and_what_stopped_arriving", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();

    // Nothing has happened yet, and a pane that has run nothing is not told its Blocks
    // are off — there is no evidence either way.
    expect(railReason(container)).toBeNull();

    await integration(CONTAINER_UNREPORTED);

    // The command, and the observation. Not "this image has no shell integration",
    // which would be a conclusion about a filesystem Tervin has never read.
    expect(railReason(container)).toBe(CONTAINER_REASON);
    expect(container.querySelector("[data-testid='problem-row']")?.textContent).toContain(
      "problem",
    );
    // And in full where it cannot be missed, rather than only under a pointer.
    expect(useWorkspace.getState().notices).toContain(CONTAINER_REASON);
  });

  it("answers_the_tab_close_question_with_the_state_the_pane_is_in_now", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    const paneId = activePaneId();

    // The shell Tervin launched has its hook, so before the nested shell this pane is
    // one whose commands leave a record.
    expect(paneObservability(paneId)).toEqual({ kind: "observed" });

    await integration(CONTAINER_UNREPORTED);

    // What the close question reads. `unobserved` is the absence of a way to see, which
    // is a different statement from having seen nothing — and the reason is the pane's
    // own sentence rather than a second one written for the dialog.
    expect(paneObservability(paneId)).toEqual({
      kind: "unobserved",
      reason: CONTAINER_REASON,
    });
    expect(railReason(container)).toBe(CONTAINER_REASON);
  });

  it("says_it_once_however_many_times_the_keystroke_asks", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    await integration(CONTAINER_UNREPORTED);
    await clearNotices();

    // ⌘↑ has nothing to move between and says why, in the sentence the pane already
    // used — so the answer is one entry rather than one per press.
    pressKey(paneInput(container), "ArrowUp", { meta: true });
    await settle();
    expect(useWorkspace.getState().notices).toEqual([CONTAINER_REASON]);

    pressKey(paneInput(container), "ArrowUp", { meta: true });
    pressKey(paneInput(container), "ArrowDown", { meta: true });
    await settle();
    expect(useWorkspace.getState().notices).toEqual([CONTAINER_REASON]);
  });

  it("says_when_marks_arrive_and_are_not_believed_in_place_of_saying_none_arrived", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    await clearNotices();
    await integration(CONTAINER_UNREPORTED);

    await integration({ state: "unsigned" });
    const unsigned =
      "The shell at this prompt marks its commands, but the marks do not carry this pane's " +
      "signature, so Tervin does not record them. Open a new pane on this machine for Blocks.";
    expect(railReason(container)).toBe(unsigned);
    expect(useWorkspace.getState().notices).toEqual([unsigned]);

    await integration({ state: "reporting", host: "local" });
    expect(railReason(container)).toBeNull();
    expect(useWorkspace.getState().notices).toEqual([]);

    await integration({ state: "secret_printed" });
    expect(railReason(container)).toContain("This shell printed the secret that signs its marks");
  });

  it("takes_the_notice_back_when_a_prompt_mark_arrives_again", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    const paneId = activePaneId();
    await clearNotices();
    await integration(CONTAINER_UNREPORTED);
    expect(useWorkspace.getState().notices).toEqual([CONTAINER_REASON]);

    // The nested shell exited and the pane's own shell drew a prompt: a mark arrived,
    // which is evidence and outranks every reason there was to expect none.
    await integration({ state: "reporting", host: "local" });

    // Withdrawn everywhere at once. A sentence saying Blocks are not forming, left up
    // while they are, is worse than never having said it.
    expect(railReason(container)).toBeNull();
    expect(useWorkspace.getState().notices).toEqual([]);
    expect(paneObservability(paneId)).toEqual({ kind: "observed" });
    expect(useWorkspace.getState().panes[paneId]?.noBlocksReason).toBeUndefined();
  });

  it("stays_silent_while_the_destination_is_only_a_guess_about_a_command_line", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    await clearNotices();

    // `entered` is a hypothesis: `ssh build-server` may well reach a host that already
    // loads the hook, and its first mark would correct this before anyone had to guess.
    // The command is already listed as running, so nothing is lost by waiting.
    await integration({
      state: "entered",
      kind: "ssh",
      target: "build-server",
      configuredTarget: "deploy@10.0.0.5",
      shell: null,
      command: "ssh build-server",
    });

    expect(railReason(container)).toBeNull();
    expect(useWorkspace.getState().notices).toEqual([]);
    expect(paneObservability(activePaneId())).toEqual({ kind: "observed" });
  });

  it("names_the_host_an_ssh_alias_resolves_to_and_says_which_file_said_so", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();

    await integration({
      state: "unreported",
      kind: "ssh",
      target: "build-server",
      configuredTarget: "deploy@10.0.0.5",
      shell: null,
      command: "ssh build-server",
    });

    // The expansion is worth showing — `ssh build-server` does not say which machine
    // that is — and it is attributed to the config rather than presented as something a
    // machine answered, because nothing on the far side has been contacted.
    expect(railReason(container)).toBe(
      "Blocks are not forming in this pane: `ssh build-server` is running and no prompt " +
        "marks have arrived from inside it. `~/.ssh/config` resolves build-server to " +
        "deploy@10.0.0.5.",
    );
  });

  it("keeps_the_sentence_on_screen_while_a_second_pane_is_still_in_that_state", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    // ⌘D, the split. Two panes in one tab, each with its own shell and its own id.
    pressKey(paneInput(container), "d", { meta: true });
    await panesReady(2);
    await clearNotices();

    // Both ran the same command, so both produce the same sentence and `pushNotice`
    // keeps one entry — which is what makes withdrawing it a question about all of them
    // rather than about whichever pane recovered first.
    await integration(CONTAINER_UNREPORTED, "backend-pane-1");
    await integration(CONTAINER_UNREPORTED, "backend-pane-2");
    expect(useWorkspace.getState().notices).toEqual([CONTAINER_REASON]);

    await integration({ state: "reporting", host: "local" }, "backend-pane-1");

    // One pane can see again. The other still cannot, and this line is the only place
    // on screen that says so in full.
    expect(useWorkspace.getState().notices).toEqual([CONTAINER_REASON]);

    await integration({ state: "reporting", host: "local" }, "backend-pane-2");
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("ignores_a_state_belonging_to_another_pane", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    await clearNotices();

    await act(async () => {
      for (const handler of listeners.get("pane://integration") ?? []) {
        handler({ paneId: "backend-pane-elsewhere", ...CONTAINER_UNREPORTED });
      }
    });
    await settle();

    expect(railReason(container)).toBeNull();
    expect(useWorkspace.getState().notices).toEqual([]);
  });
});

describe("a pane opened to run a command rather than a shell", () => {
  it("is_not_told_that_tervin_has_no_hook_for_the_shell_it_never_launched", async () => {
    // What `pty_spawn` answers for a pane running `ssh`: it injected nothing, because a
    // managed command is not Tervin's to reconfigure, and it says so in those words.
    const note =
      "Tervin did not install its shell hook in this pane: it was opened to run `ssh`, " +
      "not a shell on this machine. No Blocks form here: only a shell Tervin started can " +
      "sign what it reports.";
    backend({ shell: null, integration_installed: false, integration_note: note });
    seedPane(commandPane());
    const { container } = await mountApp();
    await panesReady();

    // The sentence this replaced. It was wrong twice over an SSH pane: there is a hook,
    // and the shell being described is on another machine.
    expect(useWorkspace.getState().notices).not.toContain(
      "Commands in this pane will not be captured as Blocks: Tervin has no shell hook for this shell.",
    );

    // Said in the rail, because this is the one case that sends no runtime signal at
    // all: nothing local brackets a command inside an `ssh` pane, so `pane://integration`
    // never fires and silence here would be permanent.
    expect(railReason(container)).toBe(note);
    expect(paneObservability("pane-managed")).toEqual({ kind: "unobserved", reason: note });

    // Not raised as a notice, though. Tervin declining to reconfigure something that is
    // not its shell is not a failure worth a line with a Dismiss button on it. The notices
    // that are up belong to the environment — a pinned renderer and an absent backend.
    expect(useWorkspace.getState().notices).not.toContain(note);
  });

  it("stops_holding_that_answer_once_a_block_has_actually_formed_in_the_pane", async () => {
    const note =
      "Tervin did not install its shell hook in this pane: it was opened to run `ssh`, " +
      "not a shell on this machine. No Blocks form here: only a shell Tervin started can " +
      "sign what it reports.";
    backend({ shell: null, integration_installed: false, integration_note: note });
    seedPane(commandPane());
    const { container } = await mountApp();
    await panesReady();
    expect(railReason(container)).toBe(note);

    // Not expected of a pane with no secret to sign with, and believed if the host says it.
    // `pane://integration` announces only *changes* and the builder starts in `reporting`, so no event ever
    // arrives for this pane — the Block itself is the evidence, and it is enough.
    await act(async () => {
      for (const handler of listeners.get("block://started") ?? []) {
        handler({ id: "block-1", pane_id: BACKEND_PANE, command: "uptime", host: "local" });
      }
    });
    await settle();

    expect(paneObservability("pane-managed")).toEqual({ kind: "observed" });
    expect(railReason(container)).toBeNull();
  });
});

describe("a pane whose own prompt has stopped sending one of its marks", () => {
  /** What `pane://integration` carries when a prompt stops marking where it ends. */
  const PROMPT_END = { state: "partial", missing: "prompt_end", host: "local" };
  const PROMPT_END_REASON =
    "A command started in this pane with no prompt-end mark before it. Blocks are still " +
    "being recorded; the well cannot draw them and the line you type cannot be read.";

  /** And what it carries when nothing at all is arriving but the prompt-start mark. */
  const BLIND = { state: "partial", missing: "command_boundary", host: "local" };
  const BLIND_REASON =
    "A prompt was drawn here and output followed with neither a prompt-end nor a command " +
    "mark between them. Nothing in this pane is being recorded as a Block.";

  it("says_runs_are_recorded_and_undrawable_rather_than_saying_no_runs_are_forming", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    const paneId = activePaneId();
    await clearNotices();

    await integration(PROMPT_END);

    // The whole reason this is not `noBlocksReason`. Blocks are forming — the shell is
    // still reporting command starts — so anything reading that field would be told a
    // command running here leaves no trace, which is false. The Triggers surface and the
    // tab-close question both read it.
    expect(useWorkspace.getState().panes[paneId]?.noBlocksReason).toBeUndefined();
    expect(paneObservability(paneId)).toEqual({ kind: "observed" });
    expect(railReason(container)).toBeNull();

    // What it does say, and where. The note at the end of the tab strip is the surface
    // that was drawing `recording every line` throughout this.
    expect(useWorkspace.getState().panes[paneId]?.unplacedBlocksReason).toBe(
      PROMPT_END_REASON,
    );
    const note = container.querySelector("[data-testid='recording-note']");
    expect(note?.textContent).toBe("recording runs, not drawing them");
    expect(note?.getAttribute("title")).toBe(PROMPT_END_REASON);
    expect(note?.getAttribute("data-refusing")).toBe("true");
    expect(useWorkspace.getState().notices).toEqual([PROMPT_END_REASON]);
  });

  it("names_the_mark_it_did_not_see_and_never_the_program_that_took_it", async () => {
    backend();
    await mountApp();
    await panesReady();
    await integration(PROMPT_END);

    const said = useWorkspace.getState().notices.join(" ") + " " + BLIND_REASON;
    // Tervin observed a gap in a byte stream. It has not read anybody's prompt
    // configuration, and every one of these would be a conclusion about a machine.
    for (const guess of ["powerlevel10k", "starship", "oh-my-zsh", "p10k", "bash 3.2"]) {
      expect(said.toLowerCase()).not.toContain(guess.toLowerCase());
    }
  });

  it("says_nothing_is_recorded_when_that_is_what_it_saw_and_takes_the_other_back", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    const paneId = activePaneId();
    await clearNotices();

    await integration(PROMPT_END);
    await integration(BLIND);

    // The two are mutually exclusive, and each has to be able to withdraw the other: a
    // sentence about Blocks that cannot be drawn, left up once they have stopped
    // forming, is describing Blocks that no longer exist.
    expect(useWorkspace.getState().panes[paneId]?.unplacedBlocksReason).toBeUndefined();
    expect(useWorkspace.getState().panes[paneId]?.noBlocksReason).toBe(BLIND_REASON);
    expect(paneObservability(paneId)).toEqual({ kind: "unobserved", reason: BLIND_REASON });
    expect(container.querySelector("[data-testid='recording-note']")?.textContent).toBe(
      "not forming runs",
    );
    expect(useWorkspace.getState().notices).toEqual([BLIND_REASON]);
  });

  it("takes_both_back_the_moment_a_whole_prompt_is_marked_again", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady();
    const paneId = activePaneId();
    await clearNotices();

    await integration(PROMPT_END);
    // A prompt-end mark is the one thing that refutes the observation, and `reporting`
    // is only sent once every mark the builder was missing has come back.
    await integration({ state: "reporting", host: "local" });

    expect(useWorkspace.getState().panes[paneId]?.unplacedBlocksReason).toBeUndefined();
    expect(useWorkspace.getState().notices).toEqual([]);
    // The resting state draws nothing (spec 048: the design's band holds tabs only), so
    // the refusal being taken back is the note going away.
    expect(container.querySelector("[data-testid='recording-note']")).toBeNull();
  });
});
