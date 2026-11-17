/**
 * @vitest-environment jsdom
 *
 * The status bar under the terminal well.
 *
 * Every claim here is the same claim in a different field: what the bar says is derived
 * from the store on render, and a field with nothing behind it draws nothing. That second
 * half is the one worth testing, because it is the half that decays. A `$0.00` for a
 * runtime that reports no price, or a `0 waiting` beside a workspace with no agents, is
 * the kind of thing that reads as working software and is a claim Tervin cannot support.
 *
 * These are the claims `components/statusrail.dom.test.tsx` made about the rail, moved onto
 * the bar that replaced it, plus the ones the bar adds: it is drawn under the Terminal well
 * and nowhere else, it carries an isolation indicator the rail never had, and the route from
 * a pane to the Thread driving it is the thread-state field itself rather than a button
 * beside it. The rail's file is gone; this one holds all of it.
 *
 * The bar is mounted on its own rather than through the whole workspace. It is a function
 * of the store and nothing else, no IPC, no pane, no terminal, and mounting `App` to
 * reach it would put an xterm instance behind assertions about a line of text. The store
 * is the real one; only the height test needs anything else, and what it needs is the
 * shipped stylesheet read off disk.
 *
 * ## What the height assertion proves, and what it does not
 *
 * jsdom does no layout and does not substitute `var()` into a property, so nothing here
 * says the bar paints 28 device-independent pixels. It says the bar's height is a rung on
 * the shared scale and that the rung is 28px, which is the pair that actually goes wrong:
 * a component that stopped reading the rung, or a rung that moved.
 *
 * ## Where the cost fixtures come from
 *
 * `cost.updated` carries `CostSnapshot` from `crates/tervin-core/src/events.rs`, whose
 * every field is `skip_serializing_if = "Option::is_none"`, so a figure the runtime did
 * not report is *absent from the JSON*, not null and not zero. The two fixtures below are
 * the two adapters as they actually behave: Claude Code fills the token fields and
 * `total_cost_usd` (`claude/normalize.rs`, `ingest_result`), and Codex fills the token
 * fields with `total_cost_usd: None` because it reports usage and not money
 * (`codex/normalize.rs`, `TurnCompleted`). The field names are transcribed across a seam
 * no compiler checks, which is why they are written out here in full rather than built by
 * a helper that could quietly agree with a mistake.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
// A value import rather than a type one since the band gained the machine's own load:
// that is the one field here with a source outside the store, and it is spied on rather
// than reached.
import * as api from "../lib/api";
import {
  DEFAULT_APPEARANCE,
  useWorkspace,
  type Pane,
  type Tab,
  type ThreadView,
} from "../lib/store";
import { DEFAULT_DISCLOSURE } from "../lib/disclosure";
import { leaf } from "../lib/panes";
import { MACHINE_POLL_MS, StatusBar } from "./StatusBar";

const THREAD = "thr_bar";

/** The shipped stylesheet, found from either root the suite is run from. */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * A declared height, with the one indirection followed.
 *
 * `getComputedStyle(el).height` comes back as the literal `var(--h-28)` in jsdom; the
 * rung itself resolves, so the chain is walked by hand rather than asserted as a string,
 * which would pass while the rung said any number at all.
 */
function declaredHeight(el: Element): string {
  const declared = getComputedStyle(el).height;
  const token = /^var\((--[\w-]+)\)$/.exec(declared);
  if (!token) return declared;
  return getComputedStyle(document.documentElement).getPropertyValue(token[1]!).trim();
}

/** Every capability, with `cost_reporting` set to whatever the test is about. */
function capabilities(cost: api.CapabilityLevel): api.Capabilities {
  const unknown: api.CapabilityLevel = { level: "unknown" };
  return {
    tier: "structured",
    plan_mode: unknown,
    resume: unknown,
    tool_events: unknown,
    file_edits: unknown,
    native_permission_bridge: unknown,
    mcp: unknown,
    hooks: unknown,
    subagents: unknown,
    reasoning_text: unknown,
    image_input: unknown,
    cost_reporting: cost,
    model_selection: unknown,
    remote_execution: unknown,
    multi_turn: unknown,
    concurrent_turns: unknown,
    steer: unknown,
    channel_relay: unknown,
    interrupt: unknown,
  };
}

/** Session facts as `thread_info` returns them. */
function info(
  metadata: Partial<api.SessionMetadata> = {},
  cost: api.CapabilityLevel = { level: "unknown" },
): api.ThreadInfo {
  return {
    thread_id: THREAD,
    profile_id: "p1",
    runtime_id: "claude-code",
    running: true,
    // A live Claude session: the next prompt continues it, and it refuses nothing.
    accepts_input: true,
    turn_active: false,
    metadata: {
      resume_id: null,
      model: null,
      permission_mode: null,
      runtime_version: null,
      tools: [],
      mcp_servers: [],
      slash_commands: [],
      instruction_sources: [],
      hook_runs: [],
      modes: [],
      ...metadata,
    },
    permissions: { mode: "", tervin_can_intercept: true, explanation: "", denials: [] },
    capabilities: capabilities(cost),
    diagnostics: [],
  };
}

/** A Thread as the store holds one. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: THREAD,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** A `cost.updated`, carrying exactly the fields the runtime reported and no others. */
function costUpdated(snapshot: Record<string, number>): api.TervinEvent {
  return {
    id: `evt_${Math.random().toString(36).slice(2)}`,
    thread_id: THREAD,
    ts: new Date().toISOString(),
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
    project: "proj",
    cwd: "/Users/dev/proj",
    summary: "Usage updated",
    raw: null,
    links: [],
    payload: { type: "cost.updated", snapshot },
  };
}

/** A pane as the store holds one. */
function pane(over: Partial<Pane> = {}): Pane {
  return {
    id: "pane_1",
    title: "Shell",
    cwd: "/Users/dev/proj",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    ...over,
  };
}

/** The environment as the backend reports one, with only the fields the bar reads set. */
function environment(): api.ShellEnvironment {
  return {
    shell: "zsh",
    integration: [],
    aliases: {
      aliases: {},
      functions: [],
      global_aliases: {},
      shell: "zsh",
      notes: [],
      enumerated: true,
    },
    project_root: "/Users/dev/proj",
    home: "/Users/dev",
    notices: [],
    completion: null,
    supervisor: { kind: "window", socket: null, reason: "No daemon was asked for.", lost: null },
    version: "0.1.0",
  };
}

/** A tab holding that one pane, which is how the bar finds the active pane at all. */
function tab(): Tab {
  return {
    id: "tab_1",
    title: "Tab",
    titlePinned: false,
    root: leaf("pane_1"),
    activePaneId: "pane_1",
    zoomedPaneId: null,
  };
}

/** The bar, mounted over whatever the test put in the store. */
function bar(): HTMLElement {
  const { container } = render(<StatusBar />);
  const el = container.querySelector<HTMLElement>('[data-testid="statusbar"]');
  if (!el) throw new Error("the status bar is not on screen");
  return el;
}

/** What one slot says, or null where the slot drew nothing at all. */
function slot(el: HTMLElement, testid: string): string | null {
  return el.querySelector(`[data-testid="${testid}"]`)?.textContent ?? null;
}

beforeAll(() => {
  const sheet = document.createElement("style");
  sheet.textContent = baseCss();
  document.head.append(sheet);
});

beforeEach(() => {
  // Every test here mounts the band, and the band asks the host what the machine is
  // doing. Answered with a promise that never settles unless the test settles it, so a
  // test about the git slot is not also a test about an IPC call it did not make, and so
  // no assertion in this file depends on whether that call happened to have landed.
  // `restoreMocks` in `vite.config.ts` puts it back after each one.
  vi.spyOn(api, "systemLoad").mockReturnValue(new Promise<api.SystemLoad>(() => {}));
  // And the same for the two versions, for the same reason and with one addition: this
  // one is asked exactly once per mount rather than on a timer, so a test that let it
  // settle would be asserting over a band that had grown two fields the test never asked
  // about — including the two absence sentences, which are the longest strings this line
  // can hold.
  vi.spyOn(api, "toolchain").mockReturnValue(new Promise<api.Toolchain>(() => {}));

  useWorkspace.setState({
    // The bar is drawn under the Terminal well and nowhere else, so every claim below
    // starts from the surface that has one. The claim about the other eleven is its own
    // test, further down.
    surface: "terminal",
    // Quiet chrome off, which is not the shipped default: most of this file is claims
    // about the readouts that setting hides, and each of them is still true of the band
    // somebody gets by switching it off. What the default hides and keeps is the last
    // suite in this file.
    appearance: { ...DEFAULT_APPEARANCE, quietChrome: false },
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    agents: null,
    notices: [],
    gitStatus: null,
    blocks: [],
    // Reset, not left: `setState` merges, so an environment written by one test would
    // otherwise put a shell and a project root into the next test's bar from a backend
    // answer that test never received.
    environment: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    activeMode: "",
    broadcast: null,
    inspectorForceClosed: false,
    // Reset for the same reason as the rest: a reveal left behind by one test draws a
    // `Back to …` in the next test's band, which is a control that test never asked for.
    returnPlace: null,
    // A level left behind by one test would name itself in the next one's bar, from a
    // settings row that test never wrote.
    disclosure: DEFAULT_DISCLOSURE,
  });
});

afterEach(cleanup);

describe("the status bar", () => {
  it("measures_the_band_at_the_shared_rung_and_the_rung_is_28px", () => {
    // The design draws this band at 28 and the scale has a rung there, so the bar reads
    // the rung rather than repeating the number. `design/components.test.ts` refuses a
    // literal in the range; this says the declaration resolves to the design's figure.
    expect(declaredHeight(bar())).toBe("28px");
  });

  it("names the shell and the directory the focused pane is in, under the project it belongs to", () => {
    // A pane that has `cd`'d somewhere is the case this exists for, and since spec 36 it
    // is the ordinary one: the root follows the focused pane but resolves to the
    // enclosing repository, so a pane below the root moves this slot and nothing else.
    useWorkspace.setState({
      environment: environment(),
      panes: { pane_1: pane({ cwd: "/Users/dev/proj/crates/terminal-core" }) },
      tabs: [tab()],
      activeTabId: "tab_1",
    });
    // From the root's own name down, rather than `shortenPath`'s `…/crates/terminal-core`
    // which names no project at all, so the one line that disagrees with the repository
    // chip read as a different tree instead of as a directory inside the one on screen.
    expect(slot(bar(), "bar-shell")).toBe("zsh · proj/crates/terminal-core");
  });

  it("says a pane outside the project is outside it, rather than drawing it as if inside", () => {
    // The state the host's three refusals produce: a pane in `/`, in the home directory,
    // or, this one, inside a worktree Tervin cut for a Thread. The root deliberately does
    // not follow the pane there, so this is the one case where the bar and the repository
    // chip name unrelated trees, and saying nothing about it is what made four surfaces
    // read as a contradiction in the first place.
    const worktree = "/Users/dev/Library/Application Support/tervin/worktrees/thr_x";
    useWorkspace.setState({
      environment: environment(),
      panes: { pane_1: pane({ cwd: worktree }) },
      tabs: [tab()],
      activeTabId: "tab_1",
    });
    const el = bar().querySelector('[data-testid="bar-shell"]') as HTMLElement;
    // Shortened from the tail, because there is no root here for the name to hang from.
    expect(el.textContent).toBe("zsh · …/worktrees/thr_x");
    expect(el.title).toBe(`${worktree}\nOutside the project root /Users/dev/proj.`);
  });

  it("compares a remote pane's directory against no local project at all", () => {
    // `~/src` on another machine may also exist here and be a different project, so
    // resolving it against this machine's root would answer about a tree nobody is in.
    // `followFocusedPane` refuses to ask the question for a remote pane; this is the same
    // refusal in the surface that would otherwise print the answer.
    useWorkspace.setState({
      environment: environment(),
      panes: { pane_1: pane({ cwd: "/Users/dev/proj/crates", remote: true }) },
      tabs: [tab()],
      activeTabId: "tab_1",
    });
    const el = bar().querySelector('[data-testid="bar-shell"]') as HTMLElement;
    expect(el.textContent).toBe("zsh · …/proj/crates");
    expect(el.title).toBe("/Users/dev/proj/crates");
  });

  it("leaves the dirty count to the repository chip and says what that chip does not", () => {
    // Both read the same `gitStatus`, so the division is the only thing keeping one fact
    // from being drawn twice in one window. What is here is the part the repository chip
    // has no room for: the branch against its upstream, and an operation caught
    // mid-flight.
    useWorkspace.setState({
      gitStatus: {
        root: "/Users/dev/proj",
        branch: "v1",
        head_sha: "3f2ad19",
        detached: false,
        upstream: "origin/v1",
        ahead: 2,
        behind: 1,
        files: [
          {
            path: "ui/src/App.tsx",
            original_path: null,
            stage: "unstaged",
            index_change: null,
            worktree_change: "modified",
          },
        ],
        dirty: true,
        operation_in_progress: "rebase",
      },
    });
    const el = bar();

    expect(slot(el, "bar-git")).toBe("v1 ↑2 ↓1 · rebase");
    // The one changed file is not counted here. Two renderings of one number is what
    // this division is removing, not adding.
    expect(el.textContent).not.toContain("1 changed");
  });

  it("says nothing about a branch that is clean, level, and named in the top bar already", () => {
    // The half the division was missing. The dirty count was moved out of the rail and
    // the branch *name* was not, so on the ordinary branch, level with its upstream and
    // with no rebase half-finished, the line spent a permanent slot saying what the
    // repository chip was saying at the same moment. The slot appears when it has
    // something the chip cannot carry, and this is the case where it has nothing.
    useWorkspace.setState({
      environment: environment(),
      panes: { pane_1: pane() },
      tabs: [tab()],
      activeTabId: "tab_1",
      gitStatus: {
        root: "/Users/dev/proj",
        branch: "main",
        head_sha: "3f2ad19",
        detached: false,
        upstream: "origin/main",
        ahead: 0,
        behind: 0,
        files: [],
        dirty: false,
        operation_in_progress: null,
      },
    });
    const el = bar();

    expect(slot(el, "bar-git")).toBeNull();
    // Absent rather than emptied: a slot drawn with nothing in it is a gap in a line read
    // left to right, and the neighbours would sit either side of it for ever.
    expect(el.querySelector('[data-testid="bar-git"]')).toBeNull();
    expect(el.textContent).not.toContain("main");
  });

  it("names the branch once the focused pane has walked out of the project", () => {
    // The other arm, and the reason the slot is conditional rather than deleted. The top
    // bar deliberately says nothing about a branch it cannot attach to the directory in
    // front of you, `cd ~` and the chip goes quiet, so this becomes the only place the
    // project's branch is named, and it is still a true thing to say, because the status
    // is about the project rather than about the pane.
    useWorkspace.setState({
      environment: environment(),
      panes: { pane_1: pane({ cwd: "/Users/dev" }) },
      tabs: [tab()],
      activeTabId: "tab_1",
      gitStatus: {
        root: "/Users/dev/proj",
        branch: "main",
        head_sha: "3f2ad19",
        detached: false,
        upstream: "origin/main",
        ahead: 0,
        behind: 0,
        files: [],
        dirty: false,
        operation_in_progress: null,
      },
    });

    expect(slot(bar(), "bar-git")).toBe("main");
  });

  it("counts the agents running and the agents waiting, and drops the half that is zero", () => {
    useWorkspace.setState({
      threads: {
        a: thread({ id: "a", state: "editing" }),
        b: thread({ id: "b", state: "testing" }),
        c: thread({ id: "c", state: "waiting_for_permission" }),
      },
    });
    const el = bar();
    expect(slot(el, "bar-agents")).toBe("2 running · 1 waiting");

    // One store update, and the phrase loses a half rather than printing a zero. The two
    // running Threads are untouched by it, which is what makes this a claim about the
    // waiting half alone.
    act(() => useWorkspace.getState().setThreadState("c", "completed"));
    expect(slot(el, "bar-agents")).toBe("2 running");
  });

  it("says nothing about agents in a workspace that has none", () => {
    // Absent, not "0 running". A slot that is always there teaches the eye to stop
    // reading it, and a zero is a sentence about nothing.
    expect(slot(bar(), "bar-agents")).toBeNull();
  });

  it("shows no cost at all for a runtime that has reported none", () => {
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          info: info(
            { model: "claude-opus-4" },
            { level: "unsupported", reason: "ACP reports no usage" },
          ),
        }),
      },
      activeThreadId: THREAD,
    });
    const el = bar();

    expect(slot(el, "bar-cost")).toBeNull();
    // And nothing that looks like money anywhere else in the line, which is the failure a
    // missing element would still allow: a zero rendered into a neighbouring slot.
    expect(el.textContent).not.toContain("$");
    expect(el.textContent).not.toContain("tok");
    // The model beside it is drawn, which is what makes the absence above a statement
    // about cost rather than about a bar that has stopped reading the session at all.
    expect(slot(el, "bar-model")).toBe("claude-opus-4");
  });

  it("shows no cost for a runtime that promises one until it has actually reported it", () => {
    // The honesty rule in the direction that is easy to get wrong. `supported` is a
    // declaration; a snapshot is the thing itself, and the bar draws the second.
    useWorkspace.setState({
      threads: { [THREAD]: thread({ info: info({}, { level: "supported" }) }) },
      activeThreadId: THREAD,
    });
    expect(slot(bar(), "bar-cost")).toBeNull();
  });

  it("puts the numbers a session reported into the bar, and adds up only the fields it sent", () => {
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          events: [
            costUpdated({ input_tokens: 12_000, output_tokens: 3400 }),
            // The newest snapshot is the current one; a Thread accumulates one per turn.
            costUpdated({
              input_tokens: 14_000,
              output_tokens: 4200,
              cache_read_tokens: 2000,
              total_cost_usd: 0.0342,
            }),
          ],
          info: info({}, { level: "supported" }),
        }),
      },
      activeThreadId: THREAD,
    });
    const el = bar();

    expect(slot(el, "bar-cost")).toBe("20.2k tok · $0.03");
    // The composition is inspectable rather than asserted: `cache_write_tokens` was not
    // sent, so it is in neither the sum nor the breakdown.
    expect(el.querySelector("[data-testid='bar-cost']")?.getAttribute("title")).toBe(
      "Reported by this session:\n14,000 input\n4,200 output\n2,000 cache read",
    );
  });

  it("never turns a token count into a price", () => {
    // Codex's shape: usage without money. A bar that filled in `$0.00` here would be
    // reporting a free turn, which is a claim about billing nobody made.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({ events: [costUpdated({ input_tokens: 812, output_tokens: 96 })] }),
      },
      activeThreadId: THREAD,
    });
    const el = bar();

    expect(slot(el, "bar-cost")).toBe("908 tok");
    expect(el.textContent).not.toContain("$");
  });

  it("adds a codex turn up to the tokens it processed and not to one bucket twice", () => {
    // The bar adds the four token fields, which is only sound because `CostSnapshot`
    // makes them disjoint by contract. Codex is the adapter that has to do work to keep
    // that contract: OpenAI counts the cached prefix *inside* `input_tokens`, so this
    // fixture is `codex/normalize.rs`'s own, `{input_tokens: 1200, output_tokens: 340,
    // cached_input_tokens: 900}`, after the adapter has taken the cached 900 back out.
    // Read straight across it would render `2.4k tok` for a turn that processed 1,540, a
    // 58% overstatement presented as an observed measurement.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          events: [costUpdated({ input_tokens: 300, output_tokens: 340, cache_read_tokens: 900 })],
        }),
      },
      activeThreadId: THREAD,
    });
    const el = bar();

    expect(slot(el, "bar-cost")).toBe("1.5k tok");
    expect(el.querySelector("[data-testid='bar-cost']")?.getAttribute("title")).toBe(
      "Reported by this session:\n300 input\n340 output\n900 cache read",
    );
  });

  it("writes a cost too small to round to a cent as less than one, never as zero", () => {
    useWorkspace.setState({
      threads: { [THREAD]: thread({ events: [costUpdated({ total_cost_usd: 0.0021 })] }) },
      activeThreadId: THREAD,
    });
    expect(slot(bar(), "bar-cost")).toBe("<$0.01");
  });

  it("shows the mode the running session is in, not the one the next Thread will start in", () => {
    // The distinction the bar has no room to spell out, so it renders only the half it
    // can state without qualification. `activeMode` governs the *next* Thread; the picker
    // that sets it says so beside itself, and a status slot cannot.
    useWorkspace.setState({
      activeMode: "plan",
      threads: {
        [THREAD]: thread({
          info: info({
            permission_mode: "acceptEdits",
            modes: [
              { id: "plan", name: "Plan", description: "Proposes a plan and writes nothing." },
              {
                id: "acceptEdits",
                name: "Accept edits",
                description: "File edits go through without asking; commands still do.",
              },
            ],
          }),
        }),
      },
      activeThreadId: THREAD,
    });
    const el = bar();

    expect(slot(el, "bar-mode")).toBe("accept edits");
    expect(el.querySelector("[data-testid='bar-mode']")?.getAttribute("title")).toBe(
      "File edits go through without asking; commands still do.",
    );
    // "Where known" for the model too: this session reported none, so there is no slot
    // for it rather than an empty one or a guess at the account default.
    expect(slot(el, "bar-model")).toBeNull();
  });

  it("shows a mode the session did not list under the name the session gave it", () => {
    // A runtime is allowed to report a mode Tervin has no entry for. Renaming it to
    // something recognisable would be the interface inventing a state.
    useWorkspace.setState({
      threads: { [THREAD]: thread({ info: info({ permission_mode: "danger-full-access" }) }) },
      activeThreadId: THREAD,
    });
    expect(slot(bar(), "bar-mode")).toBe("danger-full-access");
  });

  it("names the host a remote pane runs on and says when that session ended", () => {
    useWorkspace.setState({
      panes: { pane_1: pane({ title: "prod-web-01", remote: true, exited: true, exitCode: 255 }) },
      tabs: [tab()],
      activeTabId: "tab_1",
    });
    expect(slot(bar(), "bar-host")).toBe("prod-web-01 · disconnected");
  });

  it("says nothing about a host for a pane on this machine", () => {
    // "local" in every window Tervin will ever draw is a word that carries nothing, and
    // the shell and directory beside it already say which machine this is.
    useWorkspace.setState({
      panes: { pane_1: pane() },
      tabs: [tab()],
      activeTabId: "tab_1",
    });
    const el = bar();

    expect(slot(el, "bar-host")).toBeNull();
    expect(el.textContent).not.toContain("local");
  });

  it("the_status_bar_names_the_disclosure_level_in_force", () => {
    // Spec 19.4's `{{levelLabel}} mode`. The store is driven through the real action
    // rather than through `setState`, because the claim is about the pair: the level
    // Settings writes is the level the bar reads, and a slot fed from a second copy of
    // that value could agree with the store and disagree with the control.
    const el = bar();
    // The default is drawn, not skipped. This is the one slot in the line that is present
    // in every state, and the reason is the user who chose Expert weeks ago and is now
    // looking for where the explanations went.
    expect(slot(el, "bar-disclosure")).toBe("Standard mode");

    act(() => useWorkspace.getState().setDisclosure("guided"));
    expect(slot(el, "bar-disclosure")).toBe("Guided mode");

    act(() => useWorkspace.getState().setDisclosure("expert"));
    expect(slot(el, "bar-disclosure")).toBe("Expert mode");

    // What Expert does and does not do, in the tooltip, because a level chosen to be
    // asked less is exactly where someone would assume the safety questions went too.
    const title = el.querySelector('[data-testid="bar-disclosure"]')?.getAttribute("title");
    expect(title).toContain("Safety confirmations stay");
    expect(title).toContain("Settings");
    // And what actually reads the level, said where the level is shown rather than only
    // in the panel. One surface does; a bar that named a level and left the reader to
    // discover that nearly nothing turns on it is the claim this project's honesty rule
    // exists to stop. Narrow this in the change that widens what reads the level.
    expect(title).toContain("One surface reads the level");
    expect(title).toContain("Expert removes no text");
  });
});

/**
 * The two claims the bar adds, which the rail had no field for.
 *
 * The isolation indicator is the design's, and it is the first field on this line that is
 * about the *agent's* tree rather than the pane's. Phase 4 gives it three tiers; until
 * then the only tier the product can observe is the worktree `git-service` cuts, so the
 * honest reading is one word or nothing.
 */
describe("the isolation indicator", () => {
  /** A Thread Tervin cut a worktree for, working inside it. */
  const ISOLATED: api.ThreadPlacement = {
    kind: "isolated",
    tier: "worktree" as const,
    worktree: {
      path: "/Users/dev/Library/Application Support/tervin/worktrees/thr_bar",
      cwd: "/Users/dev/Library/Application Support/tervin/worktrees/thr_bar",
      repo: "/Users/dev/proj",
      branch: "tervin/thr_bar",
    },
  };

  it("says Worktree for a Thread Tervin cut one for and nothing has contradicted", () => {
    useWorkspace.setState({
      threads: { [THREAD]: thread({ placement: ISOLATED }) },
      activeThreadId: THREAD,
    });
    const el = bar();

    expect(slot(el, "bar-isolation")).toBe("Worktree");
    // The tier is one word and the sentence behind it is the placement note's, so the bar
    // never becomes a second vocabulary for where an agent's edits land.
    expect(el.querySelector('[data-testid="bar-isolation"]')?.getAttribute("title")).toContain(
      "its own worktree on tervin/thr_bar",
    );
    // And the checkout itself, in full. One word cannot carry it, and it is the fact that
    // tells one Thread's worktree from another's.
    expect(el.querySelector('[data-testid="bar-isolation"]')?.getAttribute("title")).toContain(
      "/Users/dev/Library/Application Support/tervin/worktrees/thr_bar",
    );
  });

  it("a_container_thread_reads_container_in_the_band_and_a_thread_with_no_placement_draws_nothing", () => {
    useWorkspace.setState({
      threads: { [THREAD]: thread({ placement: { ...ISOLATED, tier: "container" } }) },
      activeThreadId: THREAD,
    });
    expect(slot(bar(), "bar-isolation")).toBe("Container");
    cleanup();
    useWorkspace.setState({
      threads: { [THREAD]: thread({ placement: undefined }) },
      activeThreadId: THREAD,
    });
    expect(bar().querySelector('[data-testid="bar-isolation"]')).toBeNull();
  });

  it("is_a_readout_rather_than_a_control", () => {
    // The composer keeps the switch; what moved here is the statement of its consequence.
    // A field that looked pressable would be offering to change where an agent's edits
    // land from a line that cannot do it, which is a silent disabled control with extra
    // steps.
    useWorkspace.setState({
      threads: { [THREAD]: thread({ placement: ISOLATED }) },
      activeThreadId: THREAD,
    });
    const field = bar().querySelector('[data-testid="bar-isolation"]')!;

    expect(field.tagName).toBe("SPAN");
    expect(field.querySelector("button")).toBeNull();
    expect(field.getAttribute("role")).toBeNull();
    // And text rather than a box, which is the same decision twice. A bordered pill among
    // plain fields is the one thing on this line that looks pressable; it is also an
    // atomic inline box, and `.truncate` clips one of those with no ellipsis instead of
    // eliding it. The band is over its width at the sizes this field now has to hold, so
    // the field that loses its end silently is not an acceptable one.
    expect(field.childElementCount, "the tier is drawn as a box rather than as text").toBe(0);
    expect(field.className).toContain("truncate");
  });

  it("names the other tier as the place it is rather than as a word with the subject missing", () => {
    // The field drew one word and nothing else, which made "editing your own tree
    // directly" and "Tervin did not place this Thread" the same blank. They are not the
    // same: one is a tier and the other is an absence of evidence, and the design puts a
    // tier here.
    //
    // "Project directory" and not the Deck's "Shared". The Deck has a column header to
    // supply the subject and this band has none, so "Shared" here leaves the question in
    // the word — shared with whom. It is also what the switch behind it is called, so the
    // control and the statement of its consequence name one place.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          placement: {
            kind: "shared",
            path: "/Users/dev/proj",
            reason: "This directory is not a git repository, so there was no worktree to cut.",
          },
        }),
      },
      activeThreadId: THREAD,
    });
    const el = bar();

    expect(slot(el, "bar-isolation")).toBe("Project directory");
    // Tervin's own reason for sharing, not one this band wrote: sharing happens because it
    // was asked for, because the directory is not a repository, because the repository has
    // no commits, or because git refused, and those are four different sentences.
    expect(el.querySelector('[data-testid="bar-isolation"]')?.getAttribute("title")).toContain(
      "This directory is not a git repository",
    );
    expect(el.querySelector('[data-testid="bar-isolation"]')?.getAttribute("title")).toContain(
      "/Users/dev/proj",
    );
  });

  it("does_not_withhold_a_shared_tier_because_the_runtime_reported_a_different_directory", () => {
    // The asymmetry, asserted rather than left to the comment. The isolated arm is
    // withheld when the runtime contradicts it, because that claim is the one that can
    // over-promise. Sharing promises nothing, so there is nothing a contradiction could
    // take away, and withholding it would replace a true statement with a blank.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          placement: {
            kind: "shared",
            path: "/Users/dev/proj",
            reason: "You asked for the project directory.",
          },
          info: info({ cwd: "/somewhere/else/entirely" }),
        }),
      },
      activeThreadId: THREAD,
    });

    expect(slot(bar(), "bar-isolation")).toBe("Project directory");
  });

  it("says nothing where no checkout was watched being made, and nothing where the runtime left it", () => {
    // Two absences and one field. A Thread this window did not start has no placement at
    // all, and inventing one from the shape of a directory would be a claim about a
    // checkout nobody saw. A Thread whose runtime reports working somewhere else has a
    // placement and has contradicted it, which is the case `placementNote` exists for:
    // "Tervin cut a worktree" and "this agent's edits are isolated" are different
    // statements and only the first is Tervin's to make on its own.
    useWorkspace.setState({
      threads: { [THREAD]: thread() },
      activeThreadId: THREAD,
    });
    expect(bar().querySelector('[data-testid="bar-isolation"]')).toBeNull();

    act(() =>
      useWorkspace.setState({
        threads: {
          [THREAD]: thread({
            placement: ISOLATED,
            info: info({ cwd: "/Users/dev/proj" }),
          }),
        },
      }),
    );
    expect(bar().querySelector('[data-testid="bar-isolation"]')).toBeNull();
  });
});

/**
 * The runtime and the package manager at the left of the strip.
 *
 * These two were absent from the band for a reason the file's own header recorded as
 * right at the time: nothing in the tree read `node --version`, and a version drawn from
 * nothing is the shape of claim the honesty rule refuses. `tervin-app/src/toolchain.rs` is
 * the source now, and what these hold is the shape of what it may say — three sentences,
 * with the two that are not a version kept apart.
 */
describe("the two versions the strip draws", () => {
  /** What the design's own strip reads. */
  function versions(over: Partial<api.Toolchain> = {}): api.Toolchain {
    return {
      node: { state: "version", text: "v22.11.0", note: "Reported by /opt/homebrew/bin/node itself." },
      pnpm: { state: "version", text: "10.32.1", note: "Reported by /opt/homebrew/bin/pnpm itself." },
      ...over,
    };
  }

  /** The band, with one answer from the host already delivered. */
  async function withVersions(chain: api.Toolchain): Promise<HTMLElement> {
    vi.spyOn(api, "toolchain").mockResolvedValue(chain);
    const el = bar();
    // Asked on mount and answered on a microtask; nothing is drawn before it lands, which
    // is its own claim below.
    await act(async () => {});
    return el;
  }

  it("prints_what_each_program_printed_rather_than_a_version_written_here", async () => {
    const el = await withVersions(versions());

    // The design's own strip, and the `v` on one and not the other is the programs' own:
    // `node --version` prints `v22.11.0` and `pnpm --version` prints `10.32.1`. A band
    // that normalised either would be inventing a version string rather than reporting
    // one, and the two would then disagree with what the user sees in their own shell.
    expect(slot(el, "bar-node")).toBe("node v22.11.0");
    expect(slot(el, "bar-pnpm")).toBe("pnpm 10.32.1");
    // Which install this came from, which is the only thing that tells two of them apart
    // on a machine with a version manager.
    expect(el.querySelector('[data-testid="bar-node"]')!.getAttribute("title")).toContain(
      "/opt/homebrew/bin/node",
    );
  });

  it("an_absence_it_observed_and_one_it_could_not_check_are_different_sentences", async () => {
    // The claim this whole field is most able to get wrong, and the most expensive one.
    // `not_installed` is an observation: the login shell answered and neither PATH has
    // it. `unknown` is "Tervin could not check", and drawing the first on the evidence of
    // the second is Tervin's own short PATH worded as the user's mistake — the defect
    // `tervin_core::binaries` exists to remove, one field along.
    const el = await withVersions(
      versions({
        node: { state: "not_installed", reason: "`node` is not installed: it is on neither Tervin's PATH nor your login shell's PATH." },
        pnpm: { state: "unknown", reason: "`pnpm` was not found on the PATH Tervin was started with, and your login shell's PATH could not be read ($SHELL is not set), so Tervin cannot tell whether it is installed." },
      }),
    );

    expect(slot(el, "bar-node")).toBe("node not installed");
    expect(slot(el, "bar-pnpm")).toBe("pnpm version unknown");
    // And the one that was not checked never says the word that means it was.
    expect(slot(el, "bar-pnpm")).not.toContain("not installed");
    expect(el.querySelector('[data-testid="bar-pnpm"]')!.getAttribute("title")).toContain(
      "cannot tell whether it is installed",
    );
  });

  it("a_version_holds_its_width_and_a_sentence_about_one_gives_way", async () => {
    // The rule the two load figures already carry, decided per state rather than per
    // field. `node v22…` is `CPU 5…`: 22.11.0 and 22.9.1 ellipse to the same string and
    // the reader has no way to tell which is installed. A sentence is prose, and prose
    // survives an ellipsis, so it shrinks like every other slot on the line.
    const el = await withVersions(
      versions({ pnpm: { state: "not_installed", reason: "`pnpm` is not installed." } }),
    );

    expect(`node flex=${el.querySelector<HTMLElement>('[data-testid="bar-node"]')!.style.flex}`).toBe(
      "node flex=0 0 auto",
    );
    expect(el.querySelector<HTMLElement>('[data-testid="bar-pnpm"]')!.style.flex).toBe("");
    // Both are still `.truncate` with a title, which is the band's rule over every field
    // and is what keeps the shrink an ellipsis rather than a second line.
    for (const id of ["bar-node", "bar-pnpm"]) {
      const field = el.querySelector(`[data-testid="${id}"]`)!;
      expect(field.className, `${id} left the band's truncation rule`).toContain("truncate");
      expect(field.getAttribute("title"), `${id} has nothing to read the whole value from`).toBeTruthy();
    }
  });

  it("says_the_version_is_unknown_for_a_payload_the_interface_cannot_read", async () => {
    // The union in `api.ts` is written by hand and the host's enum is written in Rust,
    // and nothing compiles the two against each other. A renamed variant or a fourth arm
    // arrives as a shape this component has never seen; without an arm for it the switch
    // returns `undefined` and the band throws inside render. "Do not drop what you cannot
    // classify" is the rule, and the honest sentence is that the version is unknown.
    const el = await withVersions(
      versions({
        // Deliberately not a member of the union: this is the host being newer than the
        // interface, which no fixture that type-checks could otherwise express.
        node: { state: "throttled", retry_after: 30 } as unknown as api.ToolVersion,
      }),
    );

    expect(slot(el, "bar-node")).toBe("node version unknown");
    expect(slot(el, "bar-node")).not.toContain("not installed");
    // And the payload is kept rather than swallowed, so whoever looks can see what
    // actually arrived.
    expect(el.querySelector('[data-testid="bar-node"]')!.getAttribute("title")).toContain(
      "throttled",
    );
  });

  it("draws_nothing_at_all_until_the_host_has_answered", () => {
    // The default spy never settles, which is the state between mount and the answer. A
    // slot holding a dash is a gap in a line read left to right; one holding a version
    // nothing has reported yet is worse than that.
    const el = bar();
    expect(el.querySelector('[data-testid="bar-node"]')).toBeNull();
    expect(el.querySelector('[data-testid="bar-pnpm"]')).toBeNull();
  });

  it("leads_the_line_in_the_order_the_design_draws_them", async () => {
    // The design's left cluster is the runtime, the package manager and where the edits
    // land, in that order, and it is the first thing on the strip. The pane's own facts
    // follow. Order is a claim this band can lose silently — a field moved while editing
    // the one beside it reads as working software — so it is held here rather than in a
    // comment.
    useWorkspace.setState({
      environment: environment(),
      panes: { pane_1: pane() },
      tabs: [tab()],
      activeTabId: "tab_1",
      threads: {
        [THREAD]: thread({
          placement: {
            kind: "isolated",
            tier: "worktree" as const,
            worktree: {
              path: "/w/thr_bar",
              cwd: "/w/thr_bar",
              repo: "/Users/dev/proj",
              branch: "tervin/thr_bar",
            },
          },
        }),
      },
      activeThreadId: THREAD,
    });
    const el = await withVersions(versions());

    const ids = [...el.querySelectorAll("[data-testid]")].map((n) => n.getAttribute("data-testid"));
    expect(ids.slice(0, 4)).toEqual(["bar-node", "bar-pnpm", "bar-isolation", "bar-shell"]);
  });

  it("asks_once_rather_than_on_a_timer_because_a_version_is_not_a_measurement", async () => {
    vi.useFakeTimers();
    try {
      const asked = vi.spyOn(api, "toolchain").mockResolvedValue(versions());
      render(<StatusBar />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(asked).toHaveBeenCalledTimes(1);

      // Long past the interval the two figures beside these are read on. A version
      // changes when somebody installs a different one, which they do from a shell this
      // window is not watching, so polling for it would be spending subprocesses to
      // re-learn something the host already knows.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(MACHINE_POLL_MS * 10);
      });
      expect(asked).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a_host_that_could_not_be_reached_says_so_rather_than_leaving_the_fields_blank", async () => {
    // The IPC boundary itself failing, which is a different thing from the host refusing
    // and is still an answer Tervin does not have. It lands in the arm that says so: two
    // blank slots would read as a band that had not been asked.
    vi.spyOn(api, "toolchain").mockRejectedValue(new Error("the command is not registered"));
    const el = bar();
    await act(async () => {});

    expect(slot(el, "bar-node")).toBe("node version unknown");
    expect(el.querySelector('[data-testid="bar-node"]')!.getAttribute("title")).toContain(
      "the command is not registered",
    );
    expect(el.textContent).not.toContain("not installed");
  });
});

/**
 * Where the bar is, and where it is not.
 *
 * The rail was one line along the bottom of the window, visible from every surface. The
 * bar is not that: it sits under the Terminal well, under the centre column, and every
 * field on it is a fact about the pane you are looking at or about the session driving
 * it. Drawn on Board or on Settings it would be a line of facts about something that is
 * not on screen.
 */
describe("the bar's place", () => {
  it("draws nothing at all on a surface that is not the Terminal", () => {
    useWorkspace.setState({
      surface: "board",
      environment: environment(),
      panes: { pane_1: pane() },
      tabs: [tab()],
      activeTabId: "tab_1",
    });
    const { container } = render(<StatusBar />);
    // Absent rather than hidden. A hidden band is still in the accessibility tree and
    // still says `zsh · proj` to a screen reader standing on the Board.
    expect(container.querySelector('[data-testid="statusbar"]')).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("renders no element for a field with nothing behind it, rather than an empty one", () => {
    // The rule in one assertion, over the whole line at once rather than field by field.
    // An empty workspace has a disclosure level, because the user set one, and it has a
    // control. It has no pane, no session, no repository and no agents, and every one of
    // those fields is absent from the tree rather than present and blank: a slot drawn
    // with nothing in it is a gap in a line read left to right, and it also costs the
    // gap the flex row puts either side of it.
    const el = bar();
    const drawn = [...el.querySelectorAll("[data-testid]")]
      .map((node) => node.getAttribute("data-testid"))
      .sort();

    expect(drawn).toEqual(["bar-disclosure", "bar-inspector"]);
  });
});

/**
 * The bar's inspector toggle, and the two controls it shares the band with.
 *
 * Spec 15.5 asks for it and it was not built: on Terminal, Plan, Review and History there
 * was nothing to press, and the context inspector could only be reached by `⌘B`, a chord
 * a first-run user has not been told, or by finding a row in the palette.
 *
 * **The claim below used to be that this is the band's only control, and it was passing
 * vacuously.** The fixture had no Thread and no `returnPlace`, so the two conditional
 * controls were not drawn and the count of one was a count of the fixture. The band draws
 * three, each on its own condition, and what is worth holding is the shape rather than the
 * number: every control in it is at the band's own rung, and every field beside them is a
 * fact drawn as text. So the fixture now has all three on screen.
 */
describe("the bar's inspector toggle", () => {
  /**
   * Mount once and hold the button.
   *
   * `bar()` above renders a fresh tree per call, which is right for a test that asserts
   * one snapshot and wrong for these: a control has to be the same node before and after
   * it is pressed, or what is being asserted is a second component's first render.
   */
  function mountToggle(): HTMLButtonElement {
    const { container } = render(<StatusBar />);
    const button = container.querySelector('[data-testid="bar-inspector"]');
    if (!button) throw new Error("the status bar has no inspector toggle");
    return button as HTMLButtonElement;
  }

  it("every_control_in_the_band_is_a_band_button_and_every_field_beside_them_is_text", () => {
    // All three conditions satisfied at once, so the claim is about the band the product
    // draws at its fullest rather than about the one the fixture happened to leave.
    useWorkspace.setState({
      panes: { pane_1: pane({ threadId: THREAD }) },
      tabs: [tab()],
      activeTabId: "tab_1",
      threads: { [THREAD]: thread() },
      activeThreadId: THREAD,
      returnPlace: {
        label: "Back to the pane",
        surface: "terminal",
        tabId: "tab_1",
        paneId: "pane_1",
        threadId: null,
      },
      // Two ahead, because the branch slot is drawn only where it has news: a repository
      // level with the focused pane inside it and nothing to say draws no element, which
      // would leave this fixture without a field to make the second half of the claim on.
      gitStatus: {
        root: "/Users/dev/proj",
        branch: "v1",
        head_sha: null,
        detached: false,
        upstream: null,
        ahead: 2,
        behind: 0,
        files: [],
        dirty: false,
        operation_in_progress: null,
      },
    });
    // The whole band rather than the band minus a landmark, which is what the rail's
    // form of this claim had to say: the surface dock lived in that zone and was nine
    // buttons. The dock is not here.
    const el = bar();
    const controls = ["bar-inspector", "bar-return", "bar-thread-state"];
    const buttons = [...el.querySelectorAll("button")];
    expect(buttons.map((button) => button.getAttribute("data-testid")).sort()).toEqual(controls);
    // Each at the band's own rung, which is the whole of why the Glow button gained one:
    // this band is 28 with `overflow: hidden`, and a 32px control in it is clipped.
    for (const button of buttons) {
      expect(
        button.classList.contains("is-band") || button.classList.contains("bar-link"),
        `${button.getAttribute("data-testid")} is not at the band's rung`,
      ).toBe(true);
    }

    // And the other direction, which is the half that decays: every remaining slot is a
    // fact, and a fact you can press is a fact that looks like it does something. Read off
    // the slots the band actually drew rather than off a list restated here, so a field
    // that becomes a control fails this without anyone remembering to add it.
    const fields = [...el.querySelectorAll("[data-testid]")].filter(
      (node) => !controls.includes(node.getAttribute("data-testid") ?? ""),
    );
    expect(fields.map((node) => node.getAttribute("data-testid")).sort()).toEqual([
      "bar-agents",
      "bar-disclosure",
      "bar-git",
      "bar-shell",
    ]);
    expect(new Set(fields.map((node) => node.tagName))).toEqual(new Set(["SPAN"]));
    expect(fields.filter((node) => node.querySelector("button") !== null)).toEqual([]);
  });

  it("names what pressing it does rather than the state it is in", () => {
    // A control reading `inspector` beside an open inspector reads as a label for the
    // column rather than as a way to close it. `aria-pressed` carries the state for
    // anything that cannot see the column itself.
    useWorkspace.setState({ inspectorOpen: false });
    const toggle = mountToggle();
    expect(toggle.textContent).toBe("show inspector");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    act(() => useWorkspace.setState({ inspectorOpen: true }));
    expect(toggle.textContent).toBe("hide inspector");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("opens and closes the context inspector from the bar", () => {
    useWorkspace.setState({ inspectorOpen: false });
    const toggle = mountToggle();

    act(() => toggle.click());
    expect(useWorkspace.getState().inspectorOpen).toBe(true);

    act(() => toggle.click());
    expect(useWorkspace.getState().inspectorOpen).toBe(false);
  });

  it("says why it cannot act before it is pressed, in the one state where it cannot", () => {
    // 15.4's defect-not-to-copy, and the reason this is a tooltip rather than only a
    // notice: a control that changes a label and does nothing is bad enough, and one that
    // will not say why until it has been clicked is worse.
    //
    // One state and not two. `toggleInspector` refuses on the Agents surface as well, and
    // that refusal has no site on this bar, because the bar is not drawn on the Agents
    // surface at all. The test above this one is the other half of that claim.
    useWorkspace.setState({ inspectorForceClosed: true });
    const toggle = mountToggle();
    expect(toggle.getAttribute("title")).toContain("under 80 columns");

    // And when it can act, the tooltip names the control and the chord that runs it. The
    // chord itself is not written out here: `withChord` reads it from the keymap, which
    // renders it per platform, and a literal would be this file asserting the wrong half.
    act(() => useWorkspace.setState({ inspectorForceClosed: false }));
    expect(toggle.getAttribute("title")).toMatch(/^The context inspector · \S+$/);
  });

  it("refuses through the store rather than silently, so the reason reaches the notices", () => {
    useWorkspace.setState({ inspectorOpen: true, inspectorForceClosed: true, notices: [] });
    const toggle = mountToggle();
    act(() => toggle.click());

    // The preference is untouched, because pressing a control that cannot act must not
    // record an answer, and the sentence is where the user is looking.
    expect(useWorkspace.getState().inspectorOpen).toBe(true);
    expect(useWorkspace.getState().notices.join(" ")).toContain("under 80 columns");
  });
});

/**
 * The route out of the pane, which was a button in the rail and is the word in the band.
 *
 * `RailThreadLink` drew *Open the Thread* next to a slot saying what that Thread was doing,
 * which is one fact and one control with nothing joining them. These are its claims, moved:
 * the route exists where the pane is running a Thread, it does not where the pane is not,
 * and it is withdrawn when the Thread's row is taken away while the pane goes on running.
 *
 * The crossing itself: press it, land on the Agents surface with that Thread open, and
 * come back to the pane you left: is `components/threadpane.route.dom.test.tsx`, which
 * drives the whole workspace. What is here is what the band decides.
 */
describe("the band's route into the Thread the pane is running", () => {
  /** A pane, a tab and a Thread the pane points at. */
  function runningAnAgent(): void {
    useWorkspace.setState({
      panes: { pane_1: pane({ threadId: THREAD }) },
      tabs: [tab()],
      activeTabId: "tab_1",
      threads: { [THREAD]: thread() },
      activeThreadId: THREAD,
    });
  }

  it("draws_the_state_as_a_link_where_the_pane_has_a_thread_to_open", () => {
    runningAnAgent();
    const field = bar().querySelector('[data-testid="bar-thread-state"]')!;

    expect(field.tagName).toBe("BUTTON");
    expect(field.className).toContain("bar-link");
    // The word is still the state. A route that replaced the fact with "Open the Thread"
    // would be a control where a reader was looking for an answer.
    expect(field.textContent).toBe("executing");
    // And the tooltip says what pressing it does, naming the Thread rather than promising
    // control over the agent: an agent started in a pane is one Tervin watches.
    expect(field.getAttribute("title")).toContain("apply the pending migration");
  });

  it("draws_the_state_as_a_word_where_the_pane_is_running_nothing", () => {
    // The ordinary case, and the one that decides whether this is a route or furniture: a
    // shell is what most panes are, and a control offering to open a Thread that does not
    // exist is the silent-disabled-control defect.
    useWorkspace.setState({
      panes: { pane_1: pane() },
      tabs: [tab()],
      activeTabId: "tab_1",
      threads: { [THREAD]: thread() },
      activeThreadId: THREAD,
    });
    const field = bar().querySelector('[data-testid="bar-thread-state"]')!;

    expect(field.tagName).toBe("SPAN");
    expect(field.textContent).toBe("executing");
  });

  it("withdraws_the_route_when_the_window_forgets_the_thread_the_pane_points_at", () => {
    // The pane's pointer outliving the row it points at. `forgetThread` takes the row away
    // while the pane goes on running, and a control offering a timeline nothing can draw is
    // worse than no control.
    runningAnAgent();
    act(() => useWorkspace.setState({ threads: {} }));

    // No Thread at all now, so no state to say and nothing to press.
    expect(bar().querySelector('[data-testid="bar-thread-state"]')).toBeNull();
  });

  it("offers_the_way_back_only_while_a_reveal_left_somewhere_to_return_to", () => {
    runningAnAgent();
    expect(bar().querySelector('[data-testid="bar-return"]')).toBeNull();
    cleanup();

    act(() =>
      useWorkspace.setState({
        returnPlace: {
          label: "Back to the pane",
          surface: "terminal",
          tabId: "tab_1",
          paneId: "pane_1",
          threadId: null,
        },
      }),
    );
    const back = bar().querySelector('[data-testid="bar-return"]')!;
    expect(back.textContent).toBe("Back to the pane");
    // At the band's own rung, which is the whole of why the Glow button gained one: this
    // band is 28 with `overflow: hidden`, and a 32px control in it is clipped top and
    // bottom.
    expect(back.className).toContain("is-band");
  });

  it("keeps_every_control_in_the_band_at_or_under_the_bands_own_height", () => {
    // The band is `--h-28` and clips what does not fit, so a control taller than the rung
    // is one drawn half over the terminal. Asserted as the class rather than as a measured
    // box, because jsdom lays nothing out: what goes wrong is a control reaching for a
    // different rung, and the class is where that shows.
    runningAnAgent();
    act(() =>
      useWorkspace.setState({
        returnPlace: {
          label: "Back to the pane",
          surface: "terminal",
          tabId: "tab_1",
          paneId: "pane_1",
          threadId: null,
        },
      }),
    );
    const buttons = [...bar().querySelectorAll("button")];
    expect(buttons.length).toBeGreaterThan(1);
    for (const button of buttons) {
      const bandRung =
        button.classList.contains("is-band") || button.classList.contains("bar-link");
      expect(bandRung, `${button.getAttribute("data-testid")} is not at the band's rung`).toBe(
        true,
      );
    }
  });
});

/**
 * The machine's own load, which is the one field on this band with a source outside the
 * store.
 *
 * The figures are the design's: `34%` and `41%`, expanding to `34%, agents 8% of 34%`.
 * What the host actually answers is the argument these tests are about — a share is an
 * attribution and not a measurement, so the claims below are about the difference
 * between "8% of 34%", "at least 8% of 34%", no share at all, and no figure at all.
 *
 * `api.systemLoad` is spied on rather than reached. The reading itself is Rust and is
 * tested against this machine in `crates/tervin-app/src/system_load.rs`; what is under
 * test here is which sentence each answer becomes.
 */
describe("the machine's own load on the band", () => {
  /** A figure the host observed, with or without a share of it. */
  function observed(percent: number, share: api.LoadShare | null): api.LoadReading {
    return { state: "observed", percent, share };
  }

  /** The design's own strip: a third of the processors and two fifths of the memory. */
  function machineLoad(over: Partial<api.SystemLoad> = {}): api.SystemLoad {
    return {
      cpu: observed(34, { percent: 8, processes: 3, floor: null }),
      memory: observed(41, { percent: 12, processes: 3, floor: null }),
      ...over,
    };
  }

  /** The band, with one answer from the host already delivered. */
  async function withLoad(load: api.SystemLoad): Promise<HTMLElement> {
    vi.spyOn(api, "systemLoad").mockResolvedValue(load);
    const el = bar();
    // The read is issued on mount and answers on a microtask; nothing is drawn before it
    // lands, which is its own claim below.
    await act(async () => {});
    return el;
  }

  /**
   * Put the pointer on the pair, the way React hears it.
   *
   * On one of the figures rather than on what wraps them, because the wrapper carries no
   * test id: `design/columns.test.ts` holds every `bar-*` id in this file to truncating
   * with a title, and the wrapper is a hover region rather than a field. React
   * synthesises `onMouseEnter` up the chain from a `mouseover`, so this is the wrapper
   * hearing it. `mouseEnter` is not: React listens for the delegated pair.
   */
  function hover(el: HTMLElement): void {
    fireEvent.mouseOver(el.querySelector('[data-testid="bar-cpu"]')!);
  }

  /** And take it away again. */
  function unhover(el: HTMLElement): void {
    fireEvent.mouseOut(el.querySelector('[data-testid="bar-cpu"]')!);
  }

  it("draws_the_two_figures_and_expands_each_into_its_share_under_the_pointer", async () => {
    const el = await withLoad(machineLoad());

    // At rest the design draws the machine and nothing else: the share is the answer to
    // a question, and a line that answers questions nobody asked is a line nobody reads.
    expect(slot(el, "bar-cpu")).toBe("CPU 34%");
    expect(slot(el, "bar-ram")).toBe("RAM 41%");

    hover(el);
    // The design's sentence, with the subject it can actually support: the set counted is
    // every process this window started, which is its panes as much as the agents in
    // them, so the word is Tervin's rather than "agents".
    expect(slot(el, "bar-cpu")).toBe("CPU 34%, Tervin 8% of 34%");
    expect(slot(el, "bar-ram")).toBe("RAM 41%, Tervin 12% of 41%");
    // Against the machine total and not on a scale of its own, which is the whole of why
    // the host puts both on one denominator.
    expect(slot(el, "bar-cpu")).toContain("of 34%");
    // And the denominator survives the ellipsis. This field truncates at the narrowest
    // window the config permits, and "34%, Tervin 8%…" would drop the one part that makes
    // the share a claim rather than a number, so the whole sentence is in the title too.
    expect(el.querySelector('[data-testid="bar-cpu"]')!.getAttribute("title")).toContain(
      "8% of that 34%",
    );

    unhover(el);
    expect(slot(el, "bar-cpu")).toBe("CPU 34%");
  });

  it("a_share_that_could_not_enumerate_descendants_is_drawn_as_a_floor", async () => {
    // What the host says when panes are held by a daemon: it walked what it could reach
    // and knows it did not reach everything.
    const floor =
      "Panes are held by the pane supervisor, which is not a child of this window.";
    const el = await withLoad(
      machineLoad({
        cpu: observed(34, { percent: 8, processes: 3, floor }),
        memory: observed(41, { percent: 12, processes: 3, floor }),
      }),
    );

    hover(el);
    // "at least 8% of 34%" and "8% of 34%" are different claims, and only the first may
    // be drawn from a walk that missed something.
    expect(slot(el, "bar-cpu")).toBe("CPU 34%, Tervin at least 8% of 34%");
    expect(slot(el, "bar-ram")).toBe("RAM 41%, Tervin at least 12% of 41%");
    // And why, without a hover: the reason the walk fell short is on the field itself.
    expect(el.querySelector('[data-testid="bar-cpu"]')!.getAttribute("title")).toContain(floor);
  });

  it("no_agent_running_draws_no_share_rather_than_zero", async () => {
    const el = await withLoad(
      machineLoad({ cpu: observed(34, null), memory: observed(41, null) }),
    );

    hover(el);
    // The machine figure and nothing after it. `0%` here would be a measurement of
    // something that is not there, and the reader has no way to tell one from the other.
    expect(slot(el, "bar-cpu")).toBe("CPU 34%");
    expect(slot(el, "bar-ram")).toBe("RAM 41%");
    expect(el.textContent).not.toContain("0%");
    expect(el.querySelector('[data-testid="bar-cpu"]')!.getAttribute("title")).toContain(
      "Nothing Tervin started is running",
    );
  });

  it("a_refused_reading_says_so_instead_of_drawing_a_figure", async () => {
    const reason = "ps could not be run (No such file or directory), so this machine's load is unread.";
    const el = await withLoad({
      cpu: { state: "refused", reason },
      memory: { state: "refused", reason },
    });

    // No figure, no dash, no gap: the sentence takes the place of both fields, once,
    // because both halves refuse together whenever it is the process table that failed.
    expect(el.querySelector('[data-testid="bar-cpu"]')).toBeNull();
    expect(el.querySelector('[data-testid="bar-ram"]')).toBeNull();
    expect(slot(el, "bar-load-refused")).toBe(reason);
    expect(el.textContent).not.toContain("%");
  });

  it("says_which_half_refused_when_only_one_of_them_did", async () => {
    // `vm_stat` failing while `ps` answers. One sentence for both would be attributing a
    // memory failure to the CPU figure that was read perfectly well.
    const reason = "vm_stat exited with 1, so this machine's memory is unread.";
    const el = await withLoad(
      machineLoad({ memory: { state: "refused", reason } }),
    );

    expect(slot(el, "bar-cpu")).toBe("CPU 34%");
    expect(slot(el, "bar-ram")).toBe(reason);
    expect(el.querySelector('[data-testid="bar-load-refused"]')).toBeNull();
  });

  it("draws_nothing_at_all_until_the_machine_has_answered", () => {
    // The default spy never settles, which is the state between mount and the first
    // reading. A slot holding a dash is a gap in a line read left to right, and one
    // holding a figure nothing has produced yet is worse than that.
    const el = bar();
    expect(el.querySelector('[data-testid="bar-cpu"]')).toBeNull();
    expect(el.querySelector('[data-testid="bar-ram"]')).toBeNull();
    expect(el.querySelector('[data-testid="bar-load-refused"]')).toBeNull();
  });

  it("a_share_below_one_percent_is_not_rounded_away_to_a_zero", async () => {
    // An idle shell pane, which is the ordinary case rather than an edge one: it is a
    // process Tervin started and it is using a hundredth of a core. `0%` for it would be
    // the same zero the absent share above exists to avoid.
    const el = await withLoad(
      machineLoad({ cpu: observed(12, { percent: 0.04, processes: 1, floor: null }) }),
    );

    hover(el);
    expect(slot(el, "bar-cpu")).toBe("CPU 12%, Tervin 0.04% of 12%");
    // One process, named as one, because "1 processes" is the sort of thing a reader
    // stops on.
    expect(el.querySelector('[data-testid="bar-cpu"]')!.getAttribute("title")).toContain(
      "1 process Tervin started",
    );
  });

  it("the_pair_holds_its_width_too_so_a_figure_cannot_overflow_into_the_control_beside_it", async () => {
    // A `flex: none` child inside a parent that shrinks does not ellipse — it overflows
    // the parent, and what it overflows into here is the inspector button. This was
    // latent until the band ran out of room: photographed at 1440 with both side columns
    // open the band is 708px, the pair was squeezed to 82.8px for 112.6px of content, and
    // `RAM 64%` was drawn from 546.9 to 595.2 under a button starting at 581.4.
    //
    // jsdom lays nothing out, so what is asserted here is the declaration that stops it.
    const el = await withLoad(machineLoad());
    const pair = el.querySelector<HTMLElement>('[data-testid="bar-cpu"]')!.parentElement!;
    expect(`resting flex=${pair.style.flex}`).toBe("resting flex=0 0 auto");

    // Expanded the pair is prose and takes the shrink like every other slot, which is the
    // same sentence each figure inside it already carries.
    hover(el);
    expect(el.querySelector<HTMLElement>('[data-testid="bar-cpu"]')!.parentElement!.style.flex).toBe(
      "",
    );
  });

  it("a_resting_figure_holds_its_width_so_a_measurement_is_never_ellipsed", async () => {
    // The other half of the claim below, and it exists because the band failed it in a
    // photograph rather than in a test: at 1440 with the Threads column and the dock both
    // open, these two read `CPU 5…` and `RAM 7…`. An ellipsed measurement is not a
    // shortened measurement — five per cent and fifty per cent ellipse to the same string
    // — so the figure holds its seven characters and the prose slots beside it shrink
    // first. Expanded it is prose itself and takes the shrink like the rest.
    const el = await withLoad(
      machineLoad({ cpu: observed(34, { percent: 8, processes: 3, floor: null }) }),
    );
    for (const id of ["bar-cpu", "bar-ram"]) {
      const field = el.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
      // `0 0 auto` and not `none`: the DOM expands the shorthand, and asserting the
      // spelling rather than the meaning would fail on a stylesheet that said the same
      // thing a different way. Grow 0 is the half that matters — the figure never
      // shrinks below its content.
      expect(`${id} flex=${field.style.flex}`).toBe(`${id} flex=0 0 auto`);
      // Still `.truncate`, so the band's own rule over every field is untouched and the
      // expansion below still elides rather than overflowing its neighbours.
      expect(field.className, `${id} left the band's truncation rule`).toContain("truncate");
    }
    cleanup();
  });

  it("both_figures_truncate_and_keep_the_whole_claim_reachable", async () => {
    // `design/columns.test.ts` makes this claim about every field of the band, by reading
    // the source for a literal `data-testid="bar-…"`. These two are drawn by one component
    // from a prop, so that scan cannot see them and the same rule is asserted here over
    // the rendered band instead. It matters most for exactly these two: the expansion is
    // the longest thing this line says, and an ellipsis through it would drop the
    // denominator that makes the share a claim.
    const floor = "Panes are held by the pane supervisor.";
    for (const load of [
      machineLoad(),
      machineLoad({ cpu: observed(34, { percent: 8, processes: 3, floor }) }),
      machineLoad({ cpu: observed(34, null), memory: observed(41, null) }),
      machineLoad({ memory: { state: "refused", reason: "vm_stat would not answer." } }),
    ]) {
      const el = await withLoad(load);
      for (const id of ["bar-cpu", "bar-ram"]) {
        const field = el.querySelector(`[data-testid="${id}"]`)!;
        expect(field.className, `${id} does not truncate`).toContain("truncate");
        expect(field.getAttribute("title"), `${id} has nothing to read the value from`)
          .toBeTruthy();
      }
      cleanup();
    }
  });

  it("stops_reading_the_machine_while_the_window_is_not_visible", async () => {
    vi.useFakeTimers();
    try {
      const asked = vi.spyOn(api, "systemLoad").mockResolvedValue(machineLoad());
      render(<StatusBar />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(asked).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(MACHINE_POLL_MS);
      });
      expect(asked).toHaveBeenCalledTimes(2);

      // Behind another window. The figures are still on screen in the sense that the DOM
      // has them, and nobody is reading them, and the reading costs what it costs.
      visible(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(MACHINE_POLL_MS * 4);
      });
      expect(asked).toHaveBeenCalledTimes(2);

      // Forward again, and read at once rather than waiting out the interval: a window
      // brought to the front must not show a figure taken before it went away.
      visible(true);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(asked).toHaveBeenCalledTimes(3);
    } finally {
      visible(true);
      Reflect.deleteProperty(document, "hidden");
      vi.useRealTimers();
    }
  });

  /** Put the window in front of or behind another one, the way the browser reports it. */
  function visible(shown: boolean): void {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => !shown });
    document.dispatchEvent(new Event("visibilitychange"));
  }
});

describe("quiet chrome, under the terminal well", () => {
  /** A band with every readout and one fault behind it, so both lists have something to show. */
  function busyBand(): void {
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          events: [costUpdated({ input_tokens: 14_000, total_cost_usd: 0.03 })],
          info: info({ model: "claude-opus-4" }, { level: "supported" }),
        }),
      },
      activeThreadId: THREAD,
      panes: { pane_1: pane({ noBlocksReason: "This shell has no Tervin hook." }) },
      tabs: [tab()],
      activeTabId: "tab_1",
    });
  }

  it("draws_every_readout_when_the_setting_is_off", () => {
    // The control half: without it the test below would pass on a band that had simply
    // stopped drawing these, quiet or not.
    busyBand();
    const el = bar();
    for (const id of ["bar-model", "bar-cost", "bar-disclosure"]) {
      expect(slot(el, id), id).not.toBeNull();
    }
    expect(api.systemLoad).toHaveBeenCalled();
    expect(api.toolchain).toHaveBeenCalled();
  });

  it("hides_the_readouts_by_default_and_asks_the_host_for_neither_of_the_two_it_polls", () => {
    busyBand();
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE });
    expect(DEFAULT_APPEARANCE.quietChrome).toBe(true);
    const el = bar();

    for (const id of ["bar-model", "bar-cost", "bar-disclosure", "bar-node", "bar-cpu"]) {
      expect(slot(el, id), id).toBeNull();
    }
    // Not mounted rather than mounted and invisible: a hidden gauge that went on reading
    // the machine every few seconds would be the cost of the field without the field.
    expect(api.systemLoad).not.toHaveBeenCalled();
    expect(api.toolchain).not.toHaveBeenCalled();
  });

  it("keeps_the_fault_the_agents_phrase_the_thread_state_and_the_controls_while_quiet", () => {
    busyBand();
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE });
    const el = bar();

    // What a quiet band may never lose: an amber field is a state worth noticing, and the
    // agents phrase and the Thread's state are where "waiting on you" is said down here.
    expect(slot(el, "bar-no-blocks")).toBe("no Blocks");
    expect(slot(el, "bar-agents")).not.toBeNull();
    expect(slot(el, "bar-thread-state")).not.toBeNull();
    expect(slot(el, "bar-shell")).not.toBeNull();
    expect(el.querySelector("button"), "the inspector toggle left with the readouts").not.toBeNull();
    expect(el.getAttribute("role")).toBe("contentinfo");
  });
});
