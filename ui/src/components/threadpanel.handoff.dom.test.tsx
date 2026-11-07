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

/** Every sentence in the notice rail. */
function notices(): string[] {
  return [...document.querySelectorAll('[data-testid="notice"]')].map(
    (row) => row.textContent ?? "",
  );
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
  it("a_prepared_handoff_survives_switching_surface_and_back", async () => {
    await openAgentsWithAThread();
    await handOff();

    // Landed, whole, in the box the notice is about to name.
    expect(openComposer().value).toBe(BRIEFING);

    const said = notices().find((line) => line.includes("briefing for the next agent"));
    expect(said).toBeDefined();
    // Where it went, not only that it exists — the briefing is below the fold of the
    // panel and going to look for it is what used to destroy it.
    expect(said).toContain("composer");
    // What it is, before what is in it. Nothing was distilled; the record was copied,
    // and the line saying so is what stops the counts reading as a summary.
    expect(said).toContain("copied from this Thread's record, not summarised");
    expect(said).toContain(SUMMARY);
    // The honest half, kept: preparing a handoff sends nothing anywhere.
    expect(said).toContain("Nothing has been shared yet");

    // Spec 39.1's other half, asserted as behaviour rather than as a sentence. The
    // notice says nothing has been shared; this is what makes that true — no route out
    // of this window was taken, and the only call was the one that built the briefing.
    // A test that checked only the wording would go on passing if the text were sent.
    expect(api.threadSend).not.toHaveBeenCalled();
    expect(api.threadStart).not.toHaveBeenCalled();

    await lookAwayAndBack();

    expect(openComposer().value).toBe(BRIEFING);
    // The slot was emptied when the briefing reached the draft, so what came back is
    // the draft rather than the handoff being delivered a second time.
    expect(useWorkspace.getState().pendingHandoff).toBeNull();
    // And coming back does not take the caret: a restored draft is not a new briefing,
    // and the user is somewhere else by the time they return.
    expect(document.activeElement).not.toBe(composer());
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

  it("an_edit_to_a_briefing_is_not_overwritten_by_the_original_on_the_way_back", async () => {
    await openAgentsWithAThread();
    await handOff();

    const edited = `${BRIEFING}\n\nStart with the failing test, not the migration.`;
    await act(async () => {
      fireEvent.change(openComposer(), { target: { value: edited } });
    });

    await lookAwayAndBack();

    // The reason a handoff lands in a composer at all. A fix that kept `pendingHandoff`
    // until the prompt was sent would pass the first test in this file and fail here,
    // by putting the original briefing back over the user's own words.
    expect(openComposer().value).toBe(edited);
  });

  it("a_briefing_lands_in_the_composer_that_can_reach_another_agent", async () => {
    // The first fix moved the draft into the store and keyed it per Thread, which put it
    // back on the one route a handoff has to take. A briefing is written for a *different*
    // agent, and while the source Thread is selected the composer continues that Thread:
    // `accepts_input` sends it to `api.threadSend(thread.id, …)` and the profile picker
    // beside it changes nothing. Deselecting is the only way out, and under a per-Thread
    // key that is what destroyed the briefing — `New Thread` read the empty slot and the
    // text was stranded under an id nothing would show again.
    await openAgentsWithAThread();
    await handOff();

    const drafts = useWorkspace.getState().composerDrafts;
    expect(
      useWorkspace.getState().activeThreadId,
      "a briefing left with its source Thread can only be sent back to the agent that " +
        "wrote it",
    ).toBeNull();
    expect(drafts[""]).toBe(BRIEFING);
    expect(
      drafts[THREAD_ID],
      "a copy under the source Thread's key is a second draft nothing clears",
    ).toBeUndefined();

    // The keystroke the notice's own advice leads to, which used to empty the box.
    await act(async () => useWorkspace.getState().startNewThread());
    expect(openComposer().value).toBe(BRIEFING);

    await lookAwayAndBack();
    expect(openComposer().value).toBe(BRIEFING);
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

    expect(openComposer().value).toBe(BRIEFING);
    const said = notices().find((line) => line.includes("briefing for the next agent"));
    expect(said).toContain("composer");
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

    const said = notices().find((line) => line.includes("briefing for the next agent"));
    expect(said).toBeDefined();
    expect(said).toContain("One refusal in it came from Claude Code, before this Thread");
    // The sentence that says nothing has left the machine stays after whatever is
    // inserted before it. Ordering rather than a suffix match, because the rail's row
    // carries its own dismiss control and `textContent` picks that up too.
    expect(said?.indexOf("Nothing has been shared yet")).toBeGreaterThan(
      said?.indexOf("before this Thread") ?? -1,
    );
    // And preparing a briefing that carries a chain is still preparing: no route out.
    expect(api.threadSend).not.toHaveBeenCalled();
    expect(api.threadStart).not.toHaveBeenCalled();
  });

  it("a_first_handoff_reports_no_chain_rather_than_an_empty_one", async () => {
    // `backend()` already answers with a bundle whose refusals are empty and whose
    // `carried_from` is null — the ordinary Thread nobody handed anything to.
    await openAgentsWithAThread();
    await handOff();

    const said = notices().find((line) => line.includes("briefing for the next agent"));
    expect(said).toBeDefined();
    expect(said).not.toContain("before this Thread");
    expect(said).not.toContain("refusal");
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

    const said = notices().find((line) => line.includes("briefing for the next agent"));
    expect(said).not.toContain("before this Thread");
  });
});
