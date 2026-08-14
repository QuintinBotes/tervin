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
 */

import type * as api from "./api";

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
}

/**
 * Said when a runtime offers no explanation of its own.
 *
 * The marker is two words and the sentence is the rest of what it means, because
 * "observed" is only informative to a reader who already knows the distinction it
 * draws — and the reader who does not is exactly the one who needs it.
 */
const OBSERVED_WITHOUT_EXPLANATION =
  "Tervin can see what this Thread does but cannot stop it, so this is a record rather than a gate.";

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
      : (thread.permissions?.explanation ?? OBSERVED_WITHOUT_EXPLANATION),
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
  const mine = pendingApprovals.filter((request) => request.thread_id === thread.id);
  // The weakest of the things waiting is what the word has to describe: one request
  // Tervin cannot intercept means the state as a whole is not a gate.
  if (mine.length > 0) return mine.every((request) => request.interceptable);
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
  structured: { rung: "Tier 1", name: "Structured" },
  enhanced_cli: { rung: "Tier 2", name: "Enhanced CLI" },
  generic_terminal: { rung: "Tier 3", name: "Generic terminal" },
  conversational: { rung: "Answers", name: "cannot act" },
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
 */
export function borderForKind(kind: string): string {
  if (kind.startsWith("permission")) return "var(--tervin-amber)";
  if (kind === "thread.failed" || kind.includes("denied")) return "var(--tervin-red)";
  if (kind === "thread.completed" || kind === "test.completed") return "var(--tervin-green)";
  if (kind.startsWith("command") || kind.startsWith("patch") || kind.startsWith("plan"))
    return "var(--tervin-accent)";
  return "var(--tervin-line)";
}

/**
 * State to colour.
 *
 * Amber is "this is waiting on you" rather than "this is wrong", which is why
 * `review_required` shares it with `waiting_for_permission` and `failed` does not.
 * `unknown` and `idle` are muted because neither is an event: a Thread nobody has
 * heard from should not draw the eye of someone reading output.
 */
function toneForState(state: api.ThreadState): Tone {
  if (["awaiting_input", "waiting_for_permission", "review_required"].includes(state))
    return "amber";
  if (state === "completed") return "green";
  if (["failed", "interrupted", "disconnected"].includes(state)) return "red";
  if (state === "unknown" || state === "idle") return "muted";
  return "teal";
}
