/**
 * An arena's lanes as the Board and Review draw them (spec 031): every word decided here.
 *
 * Two sources and they answer different things. The host's row says what this machine did to
 * a lane; the lane's Thread, where this window holds it, says what its agent is doing. A lane
 * with a running row and no Thread here is one nobody in this window is watching, so it is
 * drawn without a state rather than as stopped.
 */

import type * as api from "../../lib/api";
import { laneCost } from "../../lib/arena";
import type { ThreadView } from "../../lib/store";
import { threadStatus } from "../../lib/threadstate";
import type { GlyphState } from "../../design/tervin/StateGlyph";
import { agentGlyph } from "../terminal/panefacts";
import { t } from "../../lib/strings";

export interface LaneView {
  letter: string;
  /** "Lane B". */
  title: string;
  /** Its profile, model and effort. */
  agent: string;
  /** Null where this window cannot say what it is doing. */
  glyph: GlyphState | null;
  cost: string | null;
  port: string | null;
  note: string | null;
  picked: boolean;
  /** The Thread, where this window holds it. */
  threadId: string | null;
}

/**
 * An agent's state: the pane header's glyph, with Observed where Tervin can see the Thread
 * working and could not stop it.
 */
export function boardGlyph(thread: ThreadView, pending: readonly api.ApprovalRequest[]): GlyphState | null {
  const glyph = agentGlyph(thread, [...pending]);
  return glyph === "running" && !threadStatus(thread, pending).enforceable ? "observed" : glyph;
}

export function laneViews(
  arena: api.Arena,
  threads: Record<string, ThreadView>,
  pending: readonly api.ApprovalRequest[],
): LaneView[] {
  return arena.lanes.map((lane) => {
    const held = threads[lane.thread_id];
    // A row read back from disk says what was stored when the window went, and an unknown state
    // says nothing: neither is a lane seen to stop.
    const thread = held && !held.interruptedByRestart && held.state !== "unknown" ? held : undefined;
    const ended = lane.outcome === "failed" || lane.outcome === "stopped" ? lane.outcome : null;
    return {
      letter: lane.letter,
      title: t("lanes.lane", { lane: lane.letter.toUpperCase() }),
      agent: [lane.profile_name, lane.model, lane.effort].filter(Boolean).join(" · "),
      glyph: ended ?? (thread ? boardGlyph(thread, pending) : null),
      cost: thread || lane.outcome === "running" ? laneCost(thread) : null,
      port: lane.port === null ? null : t("lanes.port", { port: lane.port }),
      note: lane.note ?? (lane.outcome === "claimed" ? t("lanes.tervinHasNoRecordThat") : null),
      picked: arena.picked === lane.letter,
      threadId: thread ? thread.id : null,
    };
  });
}

/**
 * The one line above a card's lanes, and whether it is the person's turn. `null` once a verdict
 * closed the arena: the column says the rest.
 *
 * `waiting` needs every lane that started to have been seen ending its turn here. A lane this
 * window never saw may be working in another, so a card with one asks for nothing.
 */
export function arenaLine(arena: api.Arena, lanes: LaneView[]): { text: string; waiting: boolean } | null {
  if (arena.closed_at !== null) return null;
  const picked = lanes.find((lane) => lane.picked);
  if (picked) return { text: t("lanes.pickedByYou", { title: picked.title }), waiting: false };
  const working = lanes.filter((lane) =>
    lane.glyph === "running" || lane.glyph === "observed" || lane.glyph === "waitingApproval").length;
  if (working > 0) return { text: t("lanes.ofLanesStillWorking", { working, n: lanes.length }), waiting: false };
  if (lanes.some((lane) => lane.glyph === null && lane.threadId === null)) return { text: t("lanes.lanesNotAllObservedIn", { n: lanes.length }), waiting: false };
  return { text: t("lanes.noLaneIsStillWorking"), waiting: true };
}
