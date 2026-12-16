/**
 * @vitest-environment jsdom
 *
 * A briefing that took an agent an hour to earn must survive looking away from it.
 *
 * Spec 28.2, and it is the owner's own sequence. "Hand off" prepared a briefing, the
 * notice said it was ready, and the next thing anyone does after reading that notice is
 * look for the result — which means another surface. `App` mounts `AgentsSurface`
 * conditionally, so leaving unmounted `ThreadPanel`, and the briefing lived in that
 * component's `useState` with the store's own slot already cleared. It was gone, with
 * nothing said. The user did exactly that and reported the feature as producing nothing.
 *
 * So the round trip is driven through the whole app rather than by rendering
 * `ThreadPanel` alone: mounting the panel by itself and asserting its state would pass
 * against the broken build, because the thing that destroyed the briefing is the unmount
 * and only `App` performs it. `setSurface("review")` really does take the panel out of
 * the tree — the second assertion in each test is that the composer is not there at all
 * — and that is what makes the third assertion mean something.
 *
 * The last test is the fix's other half. Landing a briefing in a composer instead of
 * sending it is only worth doing because the text can be edited first, so a draft that
 * survives the round trip by being *rewritten from `pendingHandoff` on the way back*
 * would satisfy the first test and quietly discard the user's edits. It is asserted in
 * the direction that fails: the edit is what has to come back.
 *
 * `thread_handoff` is stubbed, and it is the only thing that is. The briefing is the
 * backend's to build and it is proven where it is built — `crates/agent-runtime`'s
 * handoff tests — while what is under test here is a string's survival across an
 * unmount, which needs a string rather than a runtime.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";

const THREAD_ID = "thr_migration";

/**
 * What the backend hands back, in the shape it hands it back in.
 *
 * Several lines and a blank one, because a one-word fixture would pass through a
 * composer that had truncated it, trimmed it, or replaced it with its own placeholder.
 */
const BRIEFING = [
  "Continue this work. A previous agent has already done the following.",
  "",
  "Task: apply the pending migration",
  "Files touched: migrations/003.sql, src/db/schema.rs",
  "Tests: 23 passed, 1 failed (schema::applies_in_order)",
  "Not covered: nothing was run against the staging database.",
].join("\n");

/** The counts the owner saw in their own notice. */
// In words, and with no "0 problems": spec 39.1 found that a line of counts reads as
// the output of a summariser, and a zero in it reads as a clean bill of health when it
// only means the Thread recorded no diagnostic. `handoff.rs::describe` writes this.
const SUMMARY = "carries 4 files, 12 commands";

/**
 * A Thread as the store holds one: launched by Tervin, idle, ready for another turn.
 *
 * `paneId` is a parameter because the two values are two different products. Null is a
 * session Tervin started and can drive. A pane id is one the user started in a terminal
 * and Tervin only watches, where the composer is replaced by a notice — and the header
 * offers **Hand off** either way, so the briefing has to land somewhere a person can
 * read it in both.
 */
function thread(paneId: string | null = null): ThreadView {
  return {
    id: THREAD_ID,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "idle",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    paneId,
    placement: null,
  };
}

function backend(): void {
  vi.spyOn(api, "threadHandoff").mockResolvedValue({
    prompt: BRIEFING,
    summary: SUMMARY,
    bundle: {
      task: "apply the pending migration",
      origin: "claude-code",
      outcome: "idle",
      plan: [],
      files_touched: ["migrations/003.sql", "src/db/schema.rs"],
      commands: [],
      tests: [],
      problems: [],
      refusals: [],
      last_message: null,
      // The first hop. Both null is what a bundle from a Thread nobody handed anything
      // to looks like, and it is the case every test in this file is about — the
      // chained one has its own file.
      carried_from: null,
      carried_briefing: null,
      omissions: ["nothing was run against the staging database"],
      cut: [],
      tokens_estimate: 0,
      over_ceiling_by: null,
      received_from_tervin: null,
      left_out: [],
      ask_of_next: "Continue from where it got to.",
    },
    snapshot_id: "0".repeat(32),
    cut: [],
    tokens_estimate: 0,
    over_ceiling_by: null,
  });

  // The rest of the boundary is absent rather than stubbed, which is the harness's
  // arrangement. This one call is the exception because its rejection leaves a window
  // with no tab in it, and `mountApp` waits for a tab.
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-handoff",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  // Spied so "nothing was transmitted" is a claim about the two routes text can leave
  // by, rather than about a string in a notice. Neither is expected to be reached while
  // a handoff is only prepared.
  vi.spyOn(api, "threadSend").mockResolvedValue(undefined as never);
  vi.spyOn(api, "threadStart").mockResolvedValue(undefined as never);
}

beforeAll(() => {
  installBrowserGaps();
  // Two scroll methods jsdom does not implement. The Thread timeline pins itself to its
  // newest event and the composer scrolls a long briefing back to its first line; both
  // throw inside an effect here and take the surface down with them. No-ops rather than
  // fakes — nothing in this file asserts anything about scrolling.
  Element.prototype.scrollIntoView = function scrollIntoView(): void {};
  Element.prototype.scrollTo = function scrollTo(): void {};
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  // The shared harness's list does not know about composer drafts, and this file is the
  // only one that writes them: one test's briefing left in the store would be the next
  // test's starting value, which is exactly the thing being asserted about.
  useWorkspace.setState({ composerDrafts: {}, pendingHandoff: null });
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The composer, or null when the panel holding it is not mounted. */
function composer(): HTMLTextAreaElement | null {
  return document.querySelector<HTMLTextAreaElement>('[data-testid="thread-composer"]');
}

/** The composer, insisting it is on screen. */
function openComposer(): HTMLTextAreaElement {
  const found = composer();
  if (!found) throw new Error("the Thread composer is not mounted");
  return found;
}

/** The handoff window's box, where Hand off puts the packet (spec 028 stage 4). */
function packetBox(): HTMLTextAreaElement | null {
  return document.querySelector<HTMLTextAreaElement>('[data-testid="handoff-text"]');
}

/** One configured agent profile, so the window has somewhere to launch the packet. */
function withAProfile(): void {
  useWorkspace.setState({
    agents: {
      profiles: [
        {
          id: "p_claude",
          name: "Claude Code",
          runtime_id: "claude-code",
          binary: "claude",
          args: [],
          env: {},
          model: null,
          permission_mode: null,
          badge: null,
          sensitive: false,
        },
      ],
      default_profile: "p_claude",
      launch_options: { "claude-code": { models: [], efforts: [], modes: [] } },
      tiers: {},
      profiles_path: "~/.config/tervin/agents.toml",
      mcp_path: "~/.config/tervin/mcp.json",
    } as unknown as api.AgentsOverview,
  });
}

/** Mount the workspace on the Agents surface, with one Thread selected. */
async function openAgentsWithAThread(paneId: string | null = null): Promise<void> {
  await mountApp();
  await act(async () => {
    useWorkspace.setState({
      threads: { [THREAD_ID]: thread(paneId) },
      activeThreadId: THREAD_ID,
    });
    // Re-asserted after the mount: `App`'s startup effect can move the surface as it
    // restores a session, so setting it before would be a claim about the wrong screen.
    useWorkspace.getState().setSurface("agents");
  });
}

/** Press "Hand off" and let the backend answer. */
async function handOff(): Promise<void> {
  // Agents is fetched when it is opened, so its controls follow the empty fallback.
  const button = await waitFor(() => {
    const found = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Hand off",
    );
    if (!found) throw new Error("the Agents surface offers no Hand off button");
    return found;
  });
  await act(async () => {
    fireEvent.click(button);
  });
  await act(async () => {
    // A deadline for the resolved promise and the effect it causes, not an expected
    // duration: the whole chain is microtasks plus one animation frame.
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Leave the Agents surface for one that really unmounts it, then come back. */
async function lookAwayAndBack(): Promise<void> {
  await act(async () => useWorkspace.getState().setSurface("review"));
  // The premise of every test here. If the panel survived the trip the assertions
  // after it would hold against the build this slice exists to fix.
  //
  // `waitFor` since Review is fetched when it is opened: React keeps the boundary's
  // previous children in the document while the chunk is in flight, hidden, and deletes
  // them when the surface arrives. That intermediate frame is a real rendering rather
  // than a survival, and it is also the reason the Terminal is not inside the boundary.
  await waitFor(() => expect(composer()).toBeNull());
  await act(async () => useWorkspace.getState().setSurface("agents"));
}

describe("the composer's draft", () => {
  it("hand_off_opens_the_window_and_shares_nothing_until_the_press", async () => {
    // Spec 39.1's claim, kept: preparing a handoff sends nothing anywhere. The packet is in
    // the window, whole, and neither the composer nor any route out of this window was used.
    const send = vi.spyOn(api, "threadHandoffSend");
    await openAgentsWithAThread();
    await handOff();

    expect(packetBox()?.value).toBe(BRIEFING);
    expect(api.threadSend).not.toHaveBeenCalled();
    expect(api.threadStart).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    // The composer is left as it was: the packet no longer lands there.
    expect(useWorkspace.getState().pendingHandoff).toBeNull();
    expect(useWorkspace.getState().composerDrafts[""] ?? "").not.toBe(BRIEFING);
  });

  it("a_typed_prompt_survives_switching_surface_and_back", async () => {
    await openAgentsWithAThread();

    const typed = "check the failing schema test before touching the migration";
    await act(async () => {
      fireEvent.change(openComposer(), { target: { value: typed } });
    });
    expect(openComposer().value).toBe(typed);

    await lookAwayAndBack();

    expect(openComposer().value).toBe(typed);
  });

  it("an_edit_in_the_window_is_the_text_that_is_sent", async () => {
    // The reason a handoff could ever be edited: what the person changed is what goes, and
    // nothing puts the original back over it.
    const send = vi.spyOn(api, "threadHandoffSend").mockResolvedValue({
      thread_id: "thr_new",
      prompt_event_id: "evt_1",
      handed_over: true,
      edited: true,
      tokens_estimate: 1,
      receipt_problem: null,
    });
    await openAgentsWithAThread();
    await act(async () => withAProfile());
    await handOff();

    const edited = `${BRIEFING}\n\nStart with the failing test, not the migration.`;
    await act(async () => {
      fireEvent.change(packetBox()!, { target: { value: edited } });
    });
    const launch = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent === "Launch",
    );
    await act(async () => {
      fireEvent.click(launch!);
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]).toBe(edited);
  });

  it("the_window_never_offers_the_source_thread_as_where_the_packet_goes", async () => {
    // A packet is written for a *different* agent. With the source Thread the only running
    // one and no profile configured, there is nowhere to send it, and the window says so
    // rather than offering the agent that wrote it.
    await openAgentsWithAThread();
    await act(async () => {
      const source = useWorkspace.getState().threads[THREAD_ID]!;
      useWorkspace.setState({
        threads: {
          [THREAD_ID]: {
            ...source,
            info: { accepts_input: true, turn_active: false, running: true } as never,
          },
        },
      });
    });
    await handOff();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "No agent profile is configured and no running Thread can take a prompt.",
    );
  });

  it("a_briefing_from_a_thread_observed_in_a_pane_is_drawn_somewhere", async () => {
    // Hand off is offered for a session Tervin only watches — the header is gated on the
    // Thread existing, not on Tervin owning it — and that session has no composer at
    // all: `ObservedNotice` replaces it, because Tervin has no channel to a process it
    // did not spawn. Landing the briefing in that Thread's draft wrote it where nothing
    // renders it, under a notice pointing at a control that is not on screen.
    await openAgentsWithAThread("pane_7");
    expect(
      composer(),
      "the premise: a Thread observed in a pane draws a notice where the composer goes",
    ).toBeNull();

    await handOff();

    // The window is drawn whatever the source Thread is; it needs no composer of its own.
    expect(packetBox()?.value).toBe(BRIEFING);
  });
});

/**
 * The second hop, from the one surface that can see it.
 *
 * `handoff.rs` is where the chain is built and where it is tested against real event
 * streams; what these two assert is the half a person can act on. A record that carries
 * a previous runtime's refusals and never says so is a record nobody reads: the briefing
 * is long, the user has just been told they need not read it, and the one fact that
 * would make them look — somebody already tried this and was stopped — is a hundred
 * lines down.
 *
 * The absent case is asserted as hard as the present one. A notice reporting "no earlier
 * refusals" on an ordinary first handoff would be a claim about a chain that has no
 * reason to exist, which is the shape of empty state DESIGN.md rejects.
 */
describe("a briefing that has already moved once", () => {
  /** Answer the next handoff with a bundle that carries an earlier agent's refusals. */
  function carrying(refusals: api.Refusal[], carriedFrom: string | null): void {
    vi.spyOn(api, "threadHandoff").mockResolvedValue({
      prompt: BRIEFING,
      summary: SUMMARY,
      bundle: {
        task: "apply the pending migration",
        origin: "codex",
        outcome: "idle",
        plan: [],
        files_touched: [],
        commands: [],
        tests: [],
        problems: [],
        refusals,
        last_message: null,
        carried_from: carriedFrom,
        carried_briefing: null,
        omissions: [],
        cut: [],
        tokens_estimate: 0,
        over_ceiling_by: null,
        received_from_tervin: null,
        left_out: [],
        ask_of_next: "Continue from where it got to.",
      },
      snapshot_id: "0".repeat(32),
      cut: [],
      tokens_estimate: 0,
      over_ceiling_by: null,
    });
  }

  it("the_notice_says_a_refusal_came_from_before_this_thread_and_names_who_hit_it", async () => {
    carrying(
      [
        {
          action: "rm -rf target/debug",
          by: "tervin_rules",
          reason: "irreversible",
          // The fact the whole chain exists to carry: this happened to an agent the
          // user is no longer talking to.
          carried_from: "Claude Code",
        },
      ],
      "Claude Code",
    );
    await openAgentsWithAThread();
    await handOff();

    const said = document.querySelector('[data-testid="handoff-carried"]')?.textContent ?? "";
    expect(said).toContain("One refusal in it came from Claude Code, before this Thread");
    // And preparing a packet that carries a chain is still preparing: no route out.
    expect(api.threadSend).not.toHaveBeenCalled();
    expect(api.threadStart).not.toHaveBeenCalled();
  });

  it("a_first_handoff_reports_no_chain_rather_than_an_empty_one", async () => {
    // `backend()` already answers with a bundle whose refusals are empty and whose
    // `carried_from` is null — the ordinary Thread nobody handed anything to.
    await openAgentsWithAThread();
    await handOff();

    expect(packetBox()?.value).toBe(BRIEFING);
    expect(document.querySelector('[data-testid="handoff-carried"]')).toBeNull();
  });

  it("a_refusal_this_thread_hit_itself_is_not_reported_as_carried", async () => {
    // `carried_from: null` means it happened here. Counting it as carried would put a
    // previous agent behind a wall this one walked into a minute ago.
    carrying(
      [{ action: "WebFetch", by: "runtime", reason: null, carried_from: null }],
      null,
    );
    await openAgentsWithAThread();
    await handOff();

    expect(packetBox()?.value).toBe(BRIEFING);
    expect(document.querySelector('[data-testid="handoff-carried"]')?.textContent ?? "").not.toContain(
      "before this Thread",
    );
  });
});
