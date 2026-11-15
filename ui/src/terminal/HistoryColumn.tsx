/**
 * A pane's finished commands, as cards above its live grid (spec 049).
 *
 * **The column lives in the rows the grid is not using, and the grid never changes size.** A
 * pane is bottom-anchored (`anchorToBottom` in `TerminalPane.tsx`): until the buffer fills,
 * the rows in use sit at the bottom and the empty rows above them are offset away. That empty
 * height is this column's. `anchorToBottom` writes it, in pixels, from xterm's own render
 * callbacks and never through React, so nothing here re-renders per frame; the terminal keeps
 * every row and column the shell was told, so no card and no fold ever resizes the PTY.
 *
 * A running command that fills the pane takes the whole height and the column is out of view
 * until the next release clears the grid; the full-screen programs do the same by being on
 * the alternate screen, where the offset is zero.
 *
 * The list changes once per release and once per record (`subscribeHistory`), never per frame.
 */

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type Ref } from "react";
import * as api from "../lib/api";
import { writeClipboard } from "../lib/clipboard";
import { t, type StringKey } from "../lib/strings";
import { useWorkspace } from "../lib/store";
import { CommandCard } from "../design/tervin/CommandCard";
import {
  agentBlocks,
  evictedCards,
  historyCards,
  noteAgentBlocks,
  pendingBlocks,
  subscribeHistory,
  type HistoryCard,
} from "./history";
import { nestedIn, outsideAny } from "./nesting";

let watching = false;

/** Agent Blocks reach every pane through one pair of listeners, held for the window's life. */
function watchAgentBlocks(): void {
  if (watching) return;
  watching = true;
  const note = (block: api.BlockSummary) => noteAgentBlocks([block]);
  void api.on<api.BlockSummary>("block://started", note).catch(() => {});
  void api.on<api.BlockSummary>("block://finished", note).catch(() => {});
}

const SOURCE: Record<NonNullable<HistoryCard["source"]>, StringKey> = {
  replay: "card.source.replay",
  restore: "card.source.restore",
  before: "card.source.before",
  unpaired: "card.source.unpaired",
};

/** Whether a scroller is at its bottom, within a pixel of rounding. */
export const atBottom = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight <= 1;

/**
 * Keep a column that was at its bottom there. Called after anything changes its height: a
 * release adding a card, or `anchorToBottom` giving it more or fewer rows. A column the
 * reader scrolled up holds still, which `data-follow="off"` records from the scroll itself.
 */
export function followBottom(el: HTMLElement | null): void {
  if (el && el.dataset.follow !== "off") el.scrollTop = el.scrollHeight;
}

function copyOutput(block: api.BlockSummary): void {
  void api
    .blockOutput(block.id)
    .then(async (text) => {
      if (await writeClipboard(text)) useWorkspace.getState().pushNotice(t("card.copied", { command: block.command }));
    })
    .catch((e: unknown) =>
      useWorkspace.getState().pushNotice(t("card.copyFailed", { command: block.command, detail: String(e) })),
    );
}

export function HistoryColumn({
  paneId,
  columnRef,
  onEscape,
}: {
  paneId: string;
  columnRef: Ref<HTMLDivElement>;
  /** Escape in a card: the keyboard goes back to the grid. */
  onEscape: () => void;
}) {
  const cards = useSyncExternalStore(subscribeHistory, () => historyCards(paneId));
  const pending = useSyncExternalStore(subscribeHistory, () => pendingBlocks(paneId));
  const agents = useSyncExternalStore(subscribeHistory, agentBlocks);
  const evicted = useSyncExternalStore(subscribeHistory, () => evictedCards(paneId));
  const threadId = useWorkspace((s) => s.panes[paneId]?.threadId ?? null);
  const threads = useWorkspace((s) => s.threads);
  // Every Thread this pane has been bound to over its life: a later `claude` rebinds the pane,
  // and the earlier one's commands still belong inside the earlier card.
  const bound = useRef(new Set<string>()).current;
  if (threadId) bound.add(threadId);
  const own = useRef<HTMLDivElement | null>(null);

  useEffect(watchAgentBlocks, []);
  useEffect(() => {
    if (!threadId) return;
    // The Thread's commands from before this window was listening.
    void api
      .blocksQuery({ thread_id: threadId, limit: 500 })
      .then(noteAgentBlocks)
      .catch(() => {});
  }, [threadId]);

  // A new card, or a fold opened at the bottom, keeps a column that was following.
  useLayoutEffect(() => followBottom(own.current), [cards]);

  // The name the pane's header gives the same Thread.
  const name = (thread: string | null) => (thread && threads[thread]?.runtimeId) || t("card.agent.someone");
  const records = cards.flatMap((c) => (c.block ? [c.block] : []));
  const outside = outsideAny([...records, ...pending], agents, bound);

  return (
    <div
      ref={(el) => {
        own.current = el;
        if (typeof columnRef === "function") columnRef(el);
        else if (columnRef) columnRef.current = el;
      }}
      role="feed"
      aria-label={t("card.feed")}
      aria-busy={false}
      data-testid="history-column"
      className="history-column"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        onEscape();
      }}
      onScroll={(event) => {
        event.currentTarget.dataset.follow = atBottom(event.currentTarget) ? "" : "off";
      }}
    >
      {evicted > 0 && (
        <button type="button" className="history-evicted" onClick={() => useWorkspace.getState().setSurface("history")}>
          {t("card.evicted", { n: evicted })}
        </button>
      )}
      {cards.map((card, i) => {
        const block = card.block;
        const notes: string[] = [];
        if (card.trimmed) notes.push(t("card.trimmed"));
        if (card.ordinal !== null && !block) notes.push(t("card.unrecorded"));
        if (block?.output_truncated) notes.push(t("block.truncated.shell"));
        const inside = block ? nestedIn(block, agents, bound) : [];
        return (
          <CommandCard
            key={card.key}
            command={block?.command ?? null}
            title={card.source ? t(SOURCE[card.source]) : undefined}
            status={block?.status ?? null}
            exitCode={block?.exit_code ?? null}
            durationMs={block?.duration_ms ?? null}
            // With no record, the screen's own prompt rows are all that says what ran.
            lines={block || card.source ? card.lines : [...card.prompt, ...card.lines]}
            notes={notes}
            onCopy={block ? () => copyOutput(block) : undefined}
            posinset={i + 1}
            setsize={cards.length}
            nested={
              inside.length > 0
                ? inside.map((a) => <AgentCard key={a.id} block={a} agent={name(a.thread_id)} />)
                : undefined
            }
          />
        );
      })}
      {outside.length > 0 && (
        <CommandCard
          command={null}
          title={t("card.group", { agent: name(outside[0]!.thread_id) })}
          status={null}
          exitCode={null}
          durationMs={null}
          lines={[]}
          nested={outside.map((a) => (
            <AgentCard key={a.id} block={a} agent={name(a.thread_id)} />
          ))}
        />
      )}
    </div>
  );
}

/** An agent's own command: what it reported, which is an excerpt (`AgentBlocks` keeps 64 KiB). */
function AgentCard({ block, agent }: { block: api.BlockSummary; agent: string }) {
  // The summary carries the first line of output and no more; the whole excerpt is a
  // `block_output` read, which Copy output makes.
  const lines = block.preview ? [[{ text: block.preview, fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, strike: false }]] : [];
  return (
    <CommandCard
      inner
      command={block.command}
      status={block.status}
      exitCode={block.exit_code}
      durationMs={block.duration_ms}
      ranBy={agent}
      lines={lines}
      notes={[t("card.agent.excerpt")]}
      onCopy={() => copyOutput(block)}
    />
  );
}
