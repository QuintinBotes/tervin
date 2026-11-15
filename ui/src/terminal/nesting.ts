/**
 * Which of an agent's commands belong inside which of a pane's (spec 049, US7).
 *
 * An agent runs its shell tools in its own subprocesses, so they never touch the pane's PTY
 * and no OSC 133 mark exists for them. `AgentBlocks::observe` makes a Block for each from the
 * Thread's `command.*` events, with `thread_id` set and a pane id of `thread:<id>`. What ties
 * one to a pane Block is two facts and only two: the Thread is bound to that pane, and the
 * agent's command started inside the pane Block's interval. A Thread that is bound and running
 * in a pane is the pane's foreground program, so the pane Block that encloses its start is the
 * command that launched it.
 *
 * Never by command text. "npm test" in an agent's tool call and "npm test" in a pane are two
 * strings that agree, which is not evidence that one ran inside the other.
 *
 * A pane Block that has not finished has no end, and nests nothing (spec Q6's default): a
 * card inside the live grid would take rows from the agent's own interface.
 */

import type { BlockSummary } from "../lib/api";

const AGENT_PANE = "thread:";

export const isAgentBlock = (b: BlockSummary) => b.pane_id.startsWith(AGENT_PANE);

const startOf = (b: BlockSummary) => Date.parse(b.started_at);

/** `[start, end]` of a finished Block, or null while it runs or when either end is unreadable. */
function interval(b: BlockSummary): [number, number] | null {
  const start = startOf(b);
  if (Number.isNaN(start) || b.duration_ms === null) return null;
  return [start, start + b.duration_ms];
}

const byStart = (a: BlockSummary, b: BlockSummary) => startOf(a) - startOf(b);

/** The Threads a pane Block can hold commands of: the pane's bindings, and its own Thread. */
function threadsFor(paneBlock: BlockSummary, bound: ReadonlySet<string>): ReadonlySet<string> {
  if (paneBlock.thread_id === null || bound.has(paneBlock.thread_id)) return bound;
  return new Set([...bound, paneBlock.thread_id]);
}

/** The agent Blocks that nest in `paneBlock`, oldest first. */
export function nestedIn(
  paneBlock: BlockSummary,
  agentBlocks: readonly BlockSummary[],
  bound: ReadonlySet<string>,
): BlockSummary[] {
  const span = interval(paneBlock);
  if (!span) return [];
  const threads = threadsFor(paneBlock, bound);
  if (threads.size === 0) return [];
  return agentBlocks
    .filter((a) => {
      if (!isAgentBlock(a) || a.thread_id === null || !threads.has(a.thread_id)) return false;
      // Still running: counted in the pane header, never drawn as a card (spec US7, AS5).
      if (a.duration_ms === null) return false;
      const at = startOf(a);
      return at >= span[0] && at <= span[1];
    })
    .sort(byStart);
}

/**
 * Agent Blocks of a Thread bound to this pane that started inside none of its finished
 * Blocks: drawn as one group card, since the pane can show they ran here but not inside what.
 * A command still running nests nowhere yet and is not in the group either.
 */
export function outsideAny(
  paneBlocks: readonly BlockSummary[],
  agentBlocks: readonly BlockSummary[],
  bound: ReadonlySet<string>,
): BlockSummary[] {
  if (bound.size === 0) return [];
  // A pane Block still running is open at its far end: what starts inside it may nest there
  // once it finishes, so it is not drawn outside meanwhile.
  const spans = paneBlocks
    .map((b) => (b.duration_ms === null ? [startOf(b), Infinity] : interval(b)))
    .filter((s): s is [number, number] => s !== null && !Number.isNaN(s[0]));
  return agentBlocks
    .filter((a) => {
      if (!isAgentBlock(a) || a.thread_id === null || !bound.has(a.thread_id)) return false;
      if (a.duration_ms === null) return false;
      const at = startOf(a);
      return !spans.some(([s, e]) => at >= s && at <= e);
    })
    .sort(byStart);
}

/** Commands of a bound Thread still running: what the pane header counts while the agent runs. */
export function runningAgentCommands(agentBlocks: readonly BlockSummary[], bound: ReadonlySet<string>): number {
  return agentBlocks.filter(
    (a) => isAgentBlock(a) && a.thread_id !== null && bound.has(a.thread_id) && a.duration_ms === null,
  ).length;
}
