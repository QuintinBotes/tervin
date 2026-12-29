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

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import * as api from "../lib/api";
import { findLinks, type LinkMatch } from "../lib/links";
import { t, type StringKey } from "../lib/strings";
import { terminalIsDark, useWorkspace } from "../lib/store";
import { Button } from "../components/ui/button";
import { CommandCard, type CommandCardProps } from "../design/tervin/CommandCard";
import { coveredValue } from "../design/tervin/Covered";
import { holdsCopy } from "../lib/cover";
import { OutputFilter } from "./OutputFilter";
import { loadOutput } from "./filterlines";
import { CardMenu, type CardMenuHandle } from "./CardMenu";
import { copyBlocks, copySelection } from "./cardactions";
import { isFarBlock, useFarShell } from "./farshell";
import {
  agentBlocks,
  bodyOf,
  clearedAfter,
  currentFind,
  evictedCards,
  historyCards,
  linesAbove,
  noteAgentBlocks,
  paneHistory,
  pendingBlocks,
  subscribeHistory,
  uncounted,
  type HistoryCard,
} from "./history";
import { cardInk } from "./cardcontrast";
import { CorrectionOffer } from "./CorrectionOffer";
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

/**
 * The text of a selection inside the column, as the output had it: one line per logical
 * line, a command header as `$ command`, and nothing else the cards draw (the fold control,
 * its screen-reader sentence, the notes). Null when the selection is not in the column.
 * A covered value (#981) is given whole wherever the selection touches its cover, and `covered`
 * says there is one, shown or not: the copy is asked about first.
 *
 * Built here rather than left to the browser, whose plain text of a selection across block
 * elements is its own and includes every text node in the range.
 */
export function selectedText(column: HTMLElement, selection: Selection | null): { text: string; covered: boolean } | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!column.contains(range.commonAncestorContainer)) return null;
  const out: string[] = [];
  let covered = false;
  for (const el of column.querySelectorAll<HTMLElement>("[data-line], [data-command]")) {
    if (!range.intersectsNode(el)) continue;
    const part = document.createRange();
    part.selectNodeContents(el);
    if (el.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
    if (el.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
    let text = part.toString();
    if (el.querySelector("[data-cover]")) {
      text = "";
      const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (nodes.nextNode()) {
        const node = nodes.currentNode as Text;
        if (!part.intersectsNode(node)) continue;
        const piece = node.data.slice(
          node === part.startContainer ? part.startOffset : 0,
          node === part.endContainer ? part.endOffset : undefined,
        );
        const cover = piece === "" ? null : node.parentElement!.closest("[data-cover]");
        covered ||= cover !== null;
        text += cover?.getAttribute("data-cover") === "" ? coveredValue(cover) : piece;
      }
    }
    out.push((el.dataset.command === undefined ? "" : "$ ") + text);
  }
  return { text: out.join("\n"), covered };
}

export function HistoryColumn({
  paneId,
  columnRef,
  ground,
  onEscape,
  onSelectStart,
  onLink,
  onFill,
  onInsert,
  canSave = false,
}: {
  paneId: string;
  /** The pane's own colours, where its palette brings a background: measured again when they change. */
  ground?: object;
  columnRef: Ref<HTMLDivElement>;
  /** Escape in a card: the keyboard goes back to the grid. */
  onEscape: () => void;
  /** A selection is starting in the column, so the grid's goes: only one is ever copied. */
  onSelectStart?: () => void;
  /** Open a link the way the grid's link provider opens it (`activateLink`). */
  onLink?: (match: LinkMatch) => void;
  /** Put a corrected line at the pane's prompt, with no Return. */
  onFill?: (line: string) => void;
  /** Type a line at the pane's prompt with no Return, and answer whether it was typed. */
  onInsert?: (line: string) => boolean;
  /** This window may open a save dialog. */
  canSave?: boolean;
}) {
  const cards = useSyncExternalStore(subscribeHistory, () => historyCards(paneId));
  const pending = useSyncExternalStore(subscribeHistory, () => pendingBlocks(paneId));
  const far = useFarShell(cards.find((card) => card.block)?.block?.pane_id);
  const agents = useSyncExternalStore(subscribeHistory, agentBlocks);
  const evicted = useSyncExternalStore(subscribeHistory, () => evictedCards(paneId));
  const found = useSyncExternalStore(subscribeHistory, () => currentFind(paneId));
  const cleared = useSyncExternalStore(subscribeHistory, () => clearedAfter(paneId));
  const threadId = useWorkspace((s) => s.panes[paneId]?.threadId ?? null);
  const threads = useWorkspace((s) => s.threads);
  const checkpoints = useWorkspace((s) => s.blockCheckpoints);
  const checkpointOf = (id: string) => {
    const taken = checkpoints[id];
    if (!taken?.sha) return undefined;
    const { root } = taken;
    return { sha: taken.sha, onOpen: () => useWorkspace.getState().showReview("checkpoints", { root, path: null }) };
  };
  // Every Thread this pane has been bound to over its life: a later `claude` rebinds the pane,
  // and the earlier one's commands still belong inside the earlier card.
  const bound = useRef(new Set<string>()).current;
  if (threadId) bound.add(threadId);
  const own = useRef<HTMLDivElement | null>(null);
  const menu = useRef<CardMenuHandle>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const pick = (id: string) =>
    setPicked((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const [filtering, setFiltering] = useState<{ id: string; only: boolean } | null>(null);
  /** What the menu, the selection and the filter put on every card that has a record. */
  const actions = (block: api.BlockSummary) => ({
    onCopy: () => void copyBlocks([block], "output"),
    onMenu: (anchor: HTMLElement) => menu.current?.open(block, anchor),
    bookmarked: block.bookmarked,
    selected: picked.has(block.id),
    onSelect: () => pick(block.id),
    filter:
      filtering?.id === block.id
        ? (body: ReactNode, found: boolean) => (
            <OutputFilter
              // Asked for again from the menu, in the other mode, it starts again.
              key={String(filtering.only)}
              command={block.command}
              only={filtering.only}
              load={() => loadOutput(paneId, block)}
              linkify={linkify}
              ink={ink}
              aside={found}
              onClose={() => {
                own.current?.querySelector("[data-card-filter]")?.closest("article")?.querySelector<HTMLElement>("[aria-haspopup=menu]")?.focus();
                setFiltering(null);
              }}
            >
              {body}
            </OutputFilter>
          )
        : undefined,
  });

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
  // The grid's own matcher, so a path or URL is the same link in a card as on screen.
  // One function for the column's life, so a finished command does not draw every other card's
  // lines again; it opens a link through the pane's latest `onLink`.
  const openLink = useRef(onLink);
  useEffect(() => {
    openLink.current = onLink;
  });
  const links = onLink !== undefined;
  const linkify = useMemo(
    () =>
      links
        ? (text: string) =>
            findLinks(text).map((m) => ({ start: m.start, end: m.end, title: m.hint, open: () => openLink.current?.(m) }))
        : undefined,
    [links],
  );
  const compact = useWorkspace((s) => s.appearance.compactCommands);
  const contrast = useWorkspace((s) => s.appearance.minimumContrast);
  const dark = useWorkspace((s) => terminalIsDark(s.appearance, s.systemAppearance));
  // An effect and not a memo: the colours are measured off the pane and the root, and App puts
  // a new theme there in a layout effect, after this has rendered.
  const [ink, setInk] = useState<ReturnType<typeof cardInk>>();
  useEffect(() => setInk(() => cardInk(contrast, own.current)), [contrast, dark, ground]);
  const records = cards.flatMap((c) => (c.block ? [c.block] : []));
  const last = cards[cards.length - 1]?.block;
  const outside = outsideAny([...records, ...pending], agents, bound);
  // Looked up now, so a command ⌘K or the ceiling took from the pane leaves the selection too.
  const chosen = [...records, ...agents]
    .filter((b) => picked.has(b.id))
    .sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));

  return (
    <>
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
      className="history-column group/column"
      data-compact={compact || undefined}
      onMouseDown={() => onSelectStart?.()}
      onCopy={(event) => {
        const selected = selectedText(event.currentTarget, window.getSelection());
        if (selected === null) return;
        event.preventDefault();
        if (holdsCopy(selected.text, selected.covered)) void copySelection(selected.text, selected.covered);
        else event.clipboardData.setData("text/plain", selected.text);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        // The selection goes first, as in a list; the next Escape leaves the column.
        if (chosen.length > 0) setPicked(new Set());
        else onEscape();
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
        if (card.stored?.kind === "failed") {
          const { above, detail } = card.stored;
          notes.push(above > 0 ? t("card.stored.aboveFailed", { n: above, detail }) : t("card.stored.failed", { detail }));
        }
        // What the host wrote as the command ended: what a full-screen program drew and no
        // Block kept, or output it could not save.
        if (block?.note) notes.push(block.note);
        if (block?.output_truncated) notes.push(t("block.truncated.shell"));
        const inside = block ? nestedIn(block, agents, bound) : [];
        // The `ssh` whose shell was set up: its card is out and it has not ended.
        const led = far?.state === "set_up" && block?.status === "running" && block.command === far.command && !isFarBlock(block);
        const drawn = (
          <CommandCard
            key={card.key}
            command={block?.command ?? null}
            title={card.source ? t(SOURCE[card.source]) : undefined}
            status={led ? "still_running" : (block?.status ?? null)}
            exitCode={block?.exit_code ?? null}
            durationMs={block?.duration_ms ?? null}
            lines={bodyOf(card)}
            above={linesAbove(card)}
            // Always megabytes: a card is uncounted from 8 MiB up (`LINE_COUNT_BYTES`).
            size={uncounted(card) ? `${(block!.output_total / (1024 * 1024)).toFixed(1)} MB` : null}
            onEarlier={card.stored?.kind === "pages" || uncounted(card) ? () => void paneHistory(paneId)?.readPage(card.key) : undefined}
            onFold={() => paneHistory(paneId)?.releasePages(card.key)}
            match={found?.key === card.key ? found.line : null}
            // A path a set-up shell printed is not one on this machine.
            linkify={block && isFarBlock(block) ? undefined : linkify}
            ink={ink}
            notes={notes}
            {...(block ? actions(block) : {})}
            checkpoint={block ? checkpointOf(block.id) : undefined}
            posinset={i + 1}
            setsize={cards.length}
            nested={
              inside.length > 0
                ? inside.map((a) => <AgentCard key={a.id} block={a} agent={name(a.thread_id)} checkpoint={checkpointOf(a.id)} actions={actions(a)} />)
                : undefined
            }
          />
        );
        // After the newest card a `clear` left: a column's height of nothing, so the cards
        // above it are scrolled out of view and are still there to scroll back to.
        return card.key === cleared ? [drawn, <div key="cleared" data-testid="history-cleared" className="history-cleared" />] : drawn;
      })}
      {onFill && last && pending.length === 0 && (
        <CorrectionOffer block={last} onFill={onFill} onDrawn={() => followBottom(own.current)} />
      )}
      {outside.length > 0 && (
        <CommandCard
          command={null}
          title={t("card.group", { agent: name(outside[0]!.thread_id) })}
          status={null}
          exitCode={null}
          durationMs={null}
          lines={[]}
          nested={outside.map((a) => (
            <AgentCard key={a.id} block={a} agent={name(a.thread_id)} checkpoint={checkpointOf(a.id)} actions={actions(a)} />
          ))}
        />
      )}
      {chosen.length > 0 && (
        <div
          role="group"
          aria-label={t("card.selection", { n: chosen.length })}
          data-testid="card-selection"
          className="sticky bottom-0 flex flex-none flex-wrap items-center gap-2 rounded-lg border border-terminal-border bg-terminal-card px-3 py-1.5 font-sans text-xs text-terminal-foreground"
        >
          <span role="status" className="mr-auto tabular-nums">
            {t("card.selection", { n: chosen.length })}
          </span>
          <Button variant="outline" size="xs" onClick={() => void copyBlocks(chosen, "command")}>
            {t("card.selection.commands")}
          </Button>
          <Button variant="outline" size="xs" onClick={() => void copyBlocks(chosen, "output")}>
            {t("card.selection.outputs")}
          </Button>
          <Button variant="outline" size="xs" onClick={() => void copyBlocks(chosen, "both")}>
            {t("card.selection.both")}
          </Button>
          <Button variant="ghost" size="xs" onClick={() => setPicked(new Set())}>
            {t("card.selection.clear")}
          </Button>
        </div>
      )}
    </div>
    <CardMenu
      ref={menu}
      paneId={paneId}
      insert={(line) => onInsert?.(line) ?? false}
      focusGrid={onEscape}
      openFilter={(id, only) => setFiltering({ id, only })}
      focusFilter={() => own.current?.querySelector<HTMLElement>("[data-card-filter]")?.focus()}
      canSave={canSave}
      isSelected={(id) => picked.has(id)}
      onSelect={pick}
    />
    </>
  );
}

/** An agent's own command: what it reported, which is an excerpt (`AgentBlocks` keeps 64 KiB). */
function AgentCard({ block, agent, checkpoint, actions }: {
  block: api.BlockSummary;
  agent: string;
  checkpoint?: { sha: string; onOpen: () => void };
  actions: Partial<CommandCardProps>;
}) {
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
      checkpoint={checkpoint}
      {...actions}
    />
  );
}
