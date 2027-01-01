/**
 * A Thread's state, derived once for every surface that draws it.
 *
 * The rule is that approval state is one value: any surface showing a Thread derives
 * it and none writes it down. The failure it guards against is concrete — a dialog
 * that hardcodes an amber dot in its markup keeps showing amber after the request it
 * was asking about has resolved, and nothing about the markup says it is stale.
 *
 * This lived in `App.tsx` and returned a tone. That made three components import a
 * helper backwards out of the application shell, and left each of them spelling the
 * state and deciding what to say about enforceability on its own — one derivation and
 * four hand-written renderings of it, which is the same duplication one level down.
 *
 * The second half is `enforceable`, and it is why "one value everywhere" cannot mean
 * one *word* everywhere. Tervin distinguishes an action it could have stopped from one
 * it merely saw, so a state value that flattened the two would make every surface claim
 * a gate the product does not have. The derivation carries the flag and each surface
 * renders both halves: uniformity of source, not uniformity of wording.
 *
 * `borderForKind` is here for the same reason one level down: the Thread timeline and
 * the inspector's activity card both colour a row by the event's kind, and two copies
 * of that mapping would mean a permission event reading amber in one place and grey in
 * the other after the first of them was edited.
 *
 * `deckGroup` is the same rule applied to the coarse view of a state — which of five
 * buckets it falls in. The Deck's headings, the store's two counts and the tone table
 * all read it, so "1 agent waiting on you" in the top bar and "Waiting on you · 1" in
 * the Deck cannot disagree: they are not two counts that happen to match, they are one.
 */

import type * as api from "./api";
import { t } from "./strings";

/** The colour vocabulary a state maps into; `base.css` defines a class per member. */
export type Tone = "teal" | "green" | "amber" | "red" | "muted";

/** Everything a surface needs to draw a Thread's state, and nothing it should store. */
export interface ThreadStatus {
  tone: Tone;
  /** The state as a reader says it: `waiting_for_permission` reads "waiting for permission". */
  label: string;
  /**
   * Whether a decision about this Thread would actually stop anything.
   *
   * `ApprovalRequest.interceptable` is the request-shaped mirror of
   * `RiskAssessment.enforceable` — `rules-engine` sets one from the other in
   * `policy.rs` — so this side of the boundary carries one name for the one fact.
   */
  enforceable: boolean;
  /** Why enforceability is what it is, for the marker's tooltip. Null when enforceable. */
  note: string | null;
}

/**
 * What the derivation reads off a Thread.
 *
 * Structural rather than `ThreadView`, so this module stays out of the store's import
 * graph and a test can state a case in four fields instead of eleven.
 */
export interface ThreadLike {
  id: string;
  state: api.ThreadState;
  /**
   * What the runtime reported about its own gating, or null before it has answered.
   *
   * `info.permissions` is the same value — `refreshThreadInfo` writes both out of one
   * response — so reading this one is not a choice between two answers.
   */
  permissions: api.PermissionState | null;
  /** The runtime the Thread is filed under; `scf` is a followed SCF run (spec 042). */
  runtimeId?: string | null;
}

/**
 * Said when a runtime offers no explanation of its own.
 *
 * The marker is two words and the sentence is the rest of what it means, because
 * "observed" is only informative to a reader who already knows the distinction it
 * draws — and the reader who does not is exactly the one who needs it.
 */
const OBSERVED_WITHOUT_EXPLANATION =
  () => t("threadstate.tervinCanSeeWhatThis");

/**
 * The one derivation. Every surface calls this; no surface keeps what it returns.
 *
 * `pendingApprovals` is passed rather than read from the store for the reason the
 * rest of `lib/` takes its inputs: it makes the derivation testable without a store,
 * and it keeps this module from depending on the module that will depend on it.
 */
export function threadStatus(
  thread: ThreadLike,
  pendingApprovals: readonly api.ApprovalRequest[],
): ThreadStatus {
  const enforceable = enforceableFor(thread, pendingApprovals);
  return {
    tone: toneForState(thread.state),
    label: thread.state.replace(/_/g, " "),
    enforceable,
    note: enforceable
      ? null
      : thread.runtimeId === "scf"
        ? t("threadstate.scfsGatesDecideThisRun")
        : (thread.permissions?.explanation ?? OBSERVED_WITHOUT_EXPLANATION()),
  };
}

/**
 * Three sources, in the honesty rule's order.
 *
 * A request Tervin is holding is something it observed about *this* action, and
 * `tervin_can_intercept` is what the session was configured to do — so a pending
 * request answers first and the session's report answers only when there is no
 * request to ask. A capability is upgraded by evidence, never by configuration.
 *
 * Absent means enforceable. An absent request is not an unenforceable one, and
 * marking every idle Thread "observed" would put the word on the whole interface,
 * where it would stop distinguishing anything from anything.
 */
function enforceableFor(
  thread: ThreadLike,
  pendingApprovals: readonly api.ApprovalRequest[],
): boolean {
  // A followed SCF run is gated by SCF, never held by Tervin, whatever else is absent.
  if (thread.runtimeId === "scf") return false;
  const mine = pendingApprovals.filter((request) => request.thread_id === thread.id);
  // The weakest of the things waiting is what the word has to describe: one request
  // Tervin cannot intercept means the state as a whole is not a gate.
  if (mine.length > 0) return mine.every((request) => request.interceptable && !request.unconfirmed);
  return thread.permissions?.tervin_can_intercept ?? true;
}

/**
 * The capability tier, as the rung and the name it is written with.
 *
 * One table, because two surfaces render it at two lengths: Settings has room for
 * `Tier 2 · Enhanced CLI` and the inspector's meta line has room for `Tier 2` beside a
 * thread id. Written twice, the two would eventually disagree about which runtime is on
 * which rung, and a tier is a claim about what an agent can be observed doing.
 *
 * `conversational` is deliberately not numbered: a model endpoint answers and cannot
 * act, so putting it on the ladder would read as a worse agent rather than a different
 * kind of thing.
 */
const TIERS: Record<api.Capabilities["tier"], { rung: string; name: string }> = {
  structured: { rung: "Tier 1", get name() { return t("threadstate.structured"); } },
  enhanced_cli: { rung: "Tier 2", get name() { return t("threadstate.enhancedCli"); } },
  generic_terminal: { rung: "Tier 3", get name() { return t("threadstate.genericTerminal"); } },
  conversational: { get rung() { return t("threadstate.answers"); }, get name() { return t("threadstate.cannotAct"); } },
};

/** The rung alone, for a line that has no room for the name. */
export function tierRung(tier: api.Capabilities["tier"]): string {
  // A runtime reporting a tier this build does not know about is read as the weakest
  // one rather than as nothing: `generic_terminal` claims the least, which is the
  // honest way to be wrong about an agent.
  return (TIERS[tier] ?? TIERS.generic_terminal).rung;
}

/** The rung and the name, for a line that has room for both. */
export function tierLabel(tier: api.Capabilities["tier"]): string {
  const entry = TIERS[tier] ?? TIERS.generic_terminal;
  return `${entry.rung} · ${entry.name}`;
}

/**
 * Event kind to the colour of the rule down the left of its row.
 *
 * Matched by prefix rather than by an exhaustive table because the vocabulary grows
 * with every adapter: an unrecognised kind takes the neutral line, which is what
 * `runtime.unclassified` looks like and is the honest answer for an event Tervin can
 * record but cannot categorise.
 *
 * The redesign's tokens (spec 048): a permission is the foreground ink rather than a
 * colour of its own, because the attention colour belongs to the waiting components and
 * the old amber became ink. The kind is also the row's `title`, so the rule is never the
 * only statement of it.
 */
export function borderForKind(kind: string): string {
  if (kind.startsWith("permission")) return "var(--foreground)";
  if (kind === "thread.failed" || kind.includes("denied")) return "var(--destructive)";
  if (kind === "thread.completed" || kind === "test.completed") return "var(--success)";
  if (kind.startsWith("command") || kind.startsWith("patch") || kind.startsWith("plan"))
    return "var(--primary)";
  return "var(--border)";
}

/**
 * The five things a Thread can be, from the reader's side of the screen.
 *
 * Seventeen states is the right vocabulary for a runtime and the wrong one for an
 * overview: nobody scans a column of `understanding`, `reading`, `editing` and reads
 * "three agents are working". The Deck groups on this, and so does every count drawn
 * about a group.
 */
export type DeckGroup = "waiting" | "working" | "failed" | "done" | "idle";

/**
 * State to group. The one table.
 *
 * It was four tables. `AgentDeck`'s `rank`, `activeThreadCount` and
 * `threadsNeedingUser` in the store, and `toneForState` below each wrote the same
 * partition out by hand, which is four chances for a state added to the vocabulary to
 * be counted as working in the top bar, coloured as idle in the Deck, and left out of
 * the Deck's headings entirely — each of which looks right on the screen it is on.
 *
 * A `Record` rather than a chain of `includes`, so that adding a member to
 * `api.ThreadState` is a type error here rather than a state that silently falls
 * through to a default.
 *
 * There is a fifth copy, in Rust: `ThreadState::needs_user`, `is_working` and
 * `is_terminal` in `crates/tervin-core/src/thread.rs`. That one cannot be deleted from
 * here — it is what the runtime side decides with — so `threadstate.grouping.test.ts`
 * reads that file and fails when the two partitions stop agreeing.
 */
const GROUP_FOR_STATE: Record<api.ThreadState, DeckGroup> = {
  awaiting_input: "waiting",
  waiting_for_permission: "waiting",
  review_required: "waiting",

  starting: "working",
  understanding: "working",
  planning: "working",
  reading: "working",
  editing: "working",
  executing: "working",
  testing: "working",
  // Named "waiting" and grouped with work on purpose: the wait belongs to the runtime,
  // not to the user. Under "Waiting on you" it would ask for a decision nobody can make.
  waiting_for_external_tool: "working",

  // Three ways of stopping without finishing. They are one group because the question
  // a reader has about all three is the same one, and it is not the question they have
  // about a Thread that completed.
  failed: "failed",
  interrupted: "failed",
  disconnected: "failed",

  completed: "done",

  idle: "idle",
  // With `idle` rather than in a group of its own, and the heading says both words.
  // `Unknown` is a first-class state — for a Tier 3 agent Tervin genuinely cannot tell
  // — so the group may hold it but the heading may not call it idle.
  unknown: "idle",
};

/** Which group a state belongs to. Every count and every heading reads this. */
export function deckGroup(state: api.ThreadState): DeckGroup {
  // A state from a runtime newer than this build is filed with `unknown`, not with the
  // working group `toneForState` used to default to. "This agent is working" is a claim
  // about an agent; "Tervin cannot say" is what is true about a value it cannot read.
  return GROUP_FOR_STATE[state] ?? "idle";
}

/**
 * Whether a Thread in this state is still in flight: an agent is working, or a person is
 * being waited on.
 *
 * The one predicate for "something is happening now", because two readers ask it and they
 * must not answer differently. `surfaces/terminal/useThreads.ts` runs its ages clock on it,
 * so a column of finished cards has no timer; `surfaces/graph/useFleet.ts` reads it for
 * the dock, where the answer decides whether a pulse is drawn. Written here rather than in
 * either hook because a copy in the second one is how a dot comes to loop beside a column
 * that has stopped ticking.
 *
 * The two failure groups and `done` are not in flight, and neither is `idle`, which holds
 * `unknown` as well: a state this build cannot read is not evidence that anything is
 * running.
 */
export function inFlight(state: api.ThreadState): boolean {
  const group = deckGroup(state);
  return group === "working" || group === "waiting";
}

/**
 * Whether a turn is in flight for a Thread in this state: what an interrupt can stop. A
 * permission wait is part of the turn that asked; waiting for a prompt is between turns,
 * where an interrupt finds nothing (#314).
 */
export function turnInFlight(state: api.ThreadState): boolean {
  return deckGroup(state) === "working" || state === "waiting_for_permission";
}

/**
 * Group to colour.
 *
 * Amber is "this is waiting on you" rather than "this is wrong", which is why
 * `review_required` shares it with `waiting_for_permission` and `failed` does not.
 * `unknown` and `idle` are muted because neither is an event: a Thread nobody has
 * heard from should not draw the eye of someone reading output.
 *
 * Through the group rather than off the state directly, because the tone table and the
 * grouping table were the same partition written twice — and the copy that drifts is
 * the one where a dot says teal beside a heading that says the Thread has stopped.
 */
const TONE_FOR_GROUP: Record<DeckGroup, Tone> = {
  waiting: "amber",
  working: "teal",
  failed: "red",
  done: "green",
  idle: "muted",
};

function toneForState(state: api.ThreadState): Tone {
  return TONE_FOR_GROUP[deckGroup(state)];
}
