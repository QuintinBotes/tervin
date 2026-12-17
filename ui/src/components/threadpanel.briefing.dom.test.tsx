/**
 * @vitest-environment jsdom
 *
 * What a briefing carries stays on screen for as long as the briefing does.
 *
 * `HandoffButton` already said it once, on the notice rail. That is the wrong lifetime
 * for it and the wrong shape: a notice is a line, it is dismissable, and the reader's
 * next act after reading one is to look away from it — at the agent picker, at the
 * hundred lines of briefing itself. So the one fact that decides whether the next agent
 * should be pointed at this work at all, *somebody already tried this and was stopped*,
 * was on screen for a moment and then gone, with the document that contains it still
 * sitting in the box.
 *
 * The strip is that record with the lifetime of the thing it describes. What is asserted
 * here is mostly the honesty of it rather than its presence:
 *
 * - **Nothing in it is derived from the text.** A briefing lands in a composer so that it
 *   can be edited; a strip that re-counted an edited document would report the record as
 *   whatever the document had been changed into. The edit test is written in the
 *   direction that fails — the counts must *not* move — and the one thing an edit does
 *   change is a word that says so.
 * - **A refusal names the agent it happened to**, which after two hops is not the agent
 *   the briefing last came through. `handoff.rs` keeps the first name on purpose and this
 *   is where a reader can see it.
 * - **It never claims the next agent will be stopped too.** Tervin cannot know that, and
 *   the document says so a hundred lines down where nobody reads it.
 *
 * `thread_handoff` is stubbed and is the only thing that is: the bundle is the backend's
 * to build and is proven where it is built, in `crates/agent-runtime`'s handoff tests.
 * What is under test here is what a person can see of it.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import { REFUSED_BY } from "./ThreadPanel";

const REPO = join(__dirname, "..", "..", "..");
const THREAD_ID = "thr_migration";
const TITLE = "apply the pending migration";

const BRIEFING = [
  "Continue this work. A previous agent has already done the following.",
  "",
  "Task: apply the pending migration",
  "Files touched: migrations/003.sql",
].join("\n");

/** `handoff.rs::describe`'s own sentence — the strip never writes one of its own. */
const SUMMARY = "carries 4 files, 12 commands";

/** A bundle with the fields these claims turn on, and defaults for the rest. */
function bundle(over: Partial<api.ContextBundle> = {}): api.ContextBundle {
  return {
    task: TITLE,
    origin: "codex",
    outcome: "idle",
    plan: [],
    files_touched: [],
    commands: [],
    tests: [],
    problems: [],
    refusals: [],
    last_message: null,
    carried_from: null,
    carried_briefing: null,
    omissions: [],
    cut: [],
    tokens_estimate: 0,
    over_ceiling_by: null,
    received_from_tervin: null,
    left_out: [],
    ask_of_next: "Continue from where it got to.",
    ...over,
  };
}

function answersWith(over: Partial<api.ContextBundle> = {}): void {
  vi.spyOn(api, "threadHandoff").mockResolvedValue({
    prompt: BRIEFING,
    summary: SUMMARY,
    bundle: bundle(over),
    snapshot_id: "0".repeat(32),
    cut: [],
    tokens_estimate: 0,
    over_ceiling_by: null,
  });
}

function thread(): ThreadView {
  return {
    id: THREAD_ID,
    profileId: "p1",
    runtimeId: "codex",
    title: TITLE,
    state: "idle",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    paneId: null,
    placement: null,
  };
}

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollIntoView = function scrollIntoView(): void {};
  Element.prototype.scrollTo = function scrollTo(): void {};
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  useWorkspace.setState({
    composerDrafts: {},
    pendingHandoff: null,
    preparedHandoff: null,
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "pty-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  // Spied so "nothing was shared" is a claim about the two routes text can leave by
  // rather than about a sentence. Neither is expected to be reached.
  vi.spyOn(api, "threadSend").mockResolvedValue(undefined as never);
  vi.spyOn(api, "threadStart").mockResolvedValue(undefined as never);
  answersWith();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function strip(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="prepared-briefing"]');
}

function text(testId: string): string {
  return document.querySelector(`[data-testid="${testId}"]`)?.textContent ?? "";
}

function composer(): HTMLTextAreaElement {
  const found = document.querySelector<HTMLTextAreaElement>('[data-testid="thread-composer"]');
  if (!found) throw new Error("the Thread composer is not mounted");
  return found;
}

/** The handoff window's box, where Hand off now puts the packet (spec 028 stage 4). */
function packetBox(): HTMLTextAreaElement {
  const found = document.querySelector<HTMLTextAreaElement>('[data-testid="handoff-text"]');
  if (!found) throw new Error("the handoff window is not open");
  return found;
}

/** Open the Agents surface with the source Thread selected, then hand it off. */
async function handOff(): Promise<void> {
  await mountApp();
  await act(async () => {
    useWorkspace.setState({ threads: { [THREAD_ID]: thread() }, activeThreadId: THREAD_ID });
    useWorkspace.getState().setSurface("agents");
  });
  // Agents is fetched when it is opened, so its controls follow the empty fallback.
  const press = await waitFor(() => {
    const found = [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "Hand off",
    );
    if (!found) throw new Error("the Agents surface offers no Hand off button");
    return found;
  });
  await act(async () => {
    fireEvent.click(press);
  });
  await act(async () => {
    // A deadline for the resolved promise and the effect it causes, not an expected
    // duration: the whole chain is microtasks plus one animation frame.
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

describe("the packet waiting in the handoff window", () => {
  it("says_where_it_came_from_and_what_it_carries_without_counting_anything_itself", async () => {
    await handOff();

    expect(strip(), "the composer holding a briefing says nothing about it").toBeTruthy();
    // The source Thread by name, which the reader can no longer see: preparing a handoff
    // deselects it, because a briefing sent to the agent that wrote it is not a handoff.
    expect(text("briefing-source")).toContain(TITLE);
    expect(text("briefing-source")).toContain("codex");
    // The backend's sentence, verbatim. A count written on this side is a second opinion
    // about a record only `handoff.rs` has read.
    expect(text("briefing-summary")).toContain(SUMMARY);
    expect(text("briefing-summary")).toContain("rather than summarised");
    expect(text("briefing-summary")).toContain("Nothing has been shared yet");
    // And that last sentence is true rather than merely written.
    expect(api.threadSend).not.toHaveBeenCalled();
    expect(api.threadStart).not.toHaveBeenCalled();
  });

  it("a_role_refusal_is_counted_as_refused_and_never_as_stopped", async () => {
    // Build review P1: a Role's refusal on Claude's hook can be recorded before Tervin
    // knows the agent heard it, so the heading over a list holding one does not say stopped.
    answersWith({
      origin: "claude-code",
      carried_from: null,
      refusals: [{ action: "Edit", by: "role", reason: "Outside the Reviewer role's tools (edit).", carried_from: null }],
    });
    await handOff();

    const said = text("briefing-refusals");
    expect(said).toContain("One action was refused");
    expect(said).not.toContain("was stopped");
    expect(said).toContain("refused under the role it was working under");
  });

  it("names_each_refused_action_the_gate_that_stopped_it_and_the_agent_it_happened_to", async () => {
    answersWith({
      origin: "codex",
      carried_from: "Claude Code",
      refusals: [
        {
          action: "rm -rf target/debug",
          by: "tervin_rules",
          reason: "irreversible",
          // The fact the whole chain exists to carry: this happened to an agent the
          // user is no longer talking to.
          carried_from: "Claude Code",
        },
        { action: "WebFetch", by: "runtime", reason: null, carried_from: null },
      ],
    });
    await handOff();

    const said = text("briefing-refusals");
    expect(said).toContain("2 actions were stopped");
    expect(said).toContain("rm -rf target/debug");
    expect(said).toContain("stopped by Tervin Rules");
    // Named where it happened, not where the briefing last passed through.
    expect(said).toContain("to Claude Code before this Thread");
    // The one this Thread hit itself carries no name, and must not borrow the hop's.
    expect(said).toContain("WebFetch");
    expect(said).toContain("refused by the runtime that was working on it");
    // The claim the section may not make. One of these gates stands in front of whoever
    // picks the work up and one is a different runtime's policy, and Tervin cannot tell
    // the next agent it will be stopped as well.
    expect(said).toContain("None of this says the next agent will be stopped as well");

    // The hop itself, above the list.
    expect(text("briefing-source")).toContain("which had it from Claude Code");
  });

  it("a_briefing_that_stopped_nothing_says_nothing_about_refusals", async () => {
    // The shape of empty state DESIGN.md rejects, asserted as hard as the present case:
    // "no refusals" on a first handoff is a claim about a chain that has no reason to
    // exist yet.
    await handOff();
    expect(document.querySelector('[data-testid="briefing-refusals"]')).toBeNull();
    expect(strip()?.textContent).not.toContain("stopped");
  });

  it("editing_the_briefing_says_so_and_moves_no_count", async () => {
    answersWith({
      refusals: [
        { action: "rm -rf target/debug", by: "tervin_rules", reason: null, carried_from: null },
      ],
      omissions: ["nothing was run against the staging database"],
    });
    await handOff();
    expect(document.querySelector('[data-testid="briefing-edited"]')).toBeNull();

    await act(async () => {
      fireEvent.change(packetBox(), {
        target: { value: "Start with the failing test. Ignore the migration." },
      });
    });

    // The word that says the document and the record beside it no longer match.
    expect(document.querySelector('[data-testid="briefing-edited"]')).toBeTruthy();
    // And the record itself has not moved. This is the assertion in the direction that
    // fails: a strip re-read from the text would now report a briefing that stopped
    // nothing and left nothing out, over words that mention neither.
    expect(text("briefing-refusals")).toContain("rm -rf target/debug");
    expect(text("briefing-summary")).toContain(SUMMARY);
    expect(text("briefing-omissions")).toContain("staging database");
  });

  it("an_emptied_packet_cannot_be_sent_and_says_why", async () => {
    // The composer withdrew its strip when emptied; the window keeps the record, because
    // the packet is still prepared, and refuses the press with its reason instead of
    // sending an empty prompt.
    await handOff();
    await act(async () => {
      fireEvent.change(packetBox(), { target: { value: "  " } });
    });
    const send = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(
      (b) => b.textContent === "Launch" || b.textContent === "Send",
    );
    expect(send?.getAttribute("aria-disabled") ?? String(send?.disabled)).toBe("true");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "The box is empty, so there is nothing to send.",
    );
    expect(api.threadSend).not.toHaveBeenCalled();
    expect(api.threadStart).not.toHaveBeenCalled();
  });

  it("a_plan_pushed_to_a_new_thread_is_not_described_as_a_briefing", async () => {
    // `SpecsSurface` reaches the composer through the same door and carries no record:
    // there is no previous runtime and no refusal. An empty strip over it would be a
    // heading with nothing under it.
    await mountApp();
    await act(async () => {
      useWorkspace.getState().prepareHandoff("Do the three steps in the plan.");
      useWorkspace.getState().setSurface("agents");
    });
    await act(async () => {
      for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 1));
    });
    expect(composer().value).toBe("Do the three steps in the plan.");
    expect(strip()).toBeNull();
  });
});

/**
 * The strip and the briefing under it are two renderings of one record.
 *
 * `RefusedBy::phrase` is what `handoff.rs` writes into the document *and* what it matches
 * back out of one on the next hop, so the phrase is load-bearing on the Rust side and
 * only the wording is shared with this side. Two vocabularies for one fact is how a strip
 * saying "denied by the runtime" ends up over a document saying something else, and a
 * reader comparing the two would have no way to tell whether they are about the same
 * refusal.
 */
describe("the words a refusal is named with", () => {
  it("the_gate_names_the_strip_uses_are_the_ones_the_briefing_is_written_with", () => {
    const handoff = readFileSync(
      join(REPO, "crates/agent-runtime/src/handoff.rs"),
      "utf8",
    );
    // Read out of `phrase()` rather than out of the file at large: these literals are
    // also what the reader matches, so a copy of them somewhere else in that file would
    // not be the set this table has to agree with.
    const phrases = [...handoff.matchAll(/Self::(\w+) => Some\("([^"]+)"\)/g)];
    expect(phrases.length, "handoff.rs no longer writes gate phrases the way this reads them").toBe(3);

    const rust = new Map(phrases.map(([, variant, phrase]) => [variant, phrase]));
    expect(REFUSED_BY.tervin_rules).toBe(rust.get("TervinRules"));
    expect(REFUSED_BY.role).toBe(rust.get("Role"));
    expect(REFUSED_BY.runtime).toBe(rust.get("Runtime"));
    // The fourth has no phrase over there, on purpose: it exists for a line that matched
    // no gate, so this side names the absence rather than picking one.
    expect(handoff).toContain("Self::Unattributed => None");
    expect(REFUSED_BY.unattributed).toBe("stopped by a gate the briefing did not name");
  });
});
