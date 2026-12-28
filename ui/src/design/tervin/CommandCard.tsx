/**
 * A finished command, drawn as a card of its own (spec 049): a header band with the command
 * and how it ended, a padded body of its output, and a fold (`design/screens/Main.html`,
 * `article.tc`).
 *
 * The body is runs of styled text read off the grid by `terminal/wellc.ts`, one `div` per
 * logical line, so a line the terminal wrapped for width is one line here and CSS wraps it
 * again at the card's width. The colours are the program's own, written inline because they
 * are data rather than design; everything else is the theme's tokens.
 *
 * **Nothing on a card runs anything** (`CLAUDE.md`'s picker rule). Its menu can type the command
 * at the prompt with no Return (#969, which replaced spec 049's FR-012); there is no Rerun.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Bookmark, Check, MoreHorizontal } from "lucide-react";
import type { BlockStatus } from "@/lib/api";
import { t } from "@/lib/strings";
import { formatDuration } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { CardRow, CellRun } from "@/terminal/wellc";
import { useCovered, useMasked } from "@/lib/cover";
import { blanked, insideKey, type SecretSpan } from "@/lib/secrets";
import { fullRow } from "@/terminal/wellc";
import { Cover, CoveredText } from "./Covered";
import { StateGlyph } from "./StateGlyph";

/**
 * Lines a folded card shows: ten, the owner's answer to the spec's Q1 (the design draws four).
 * It is the last lines, because a runner's summary and its first failure are at the end.
 */
export const FOLD_ROWS = 10;

/** A control that reveals one or two lines costs more than the lines, so those just show. */
export const FOLD_MIN_HIDDEN = 3;

/** Lines read above the drawn ones for the start of a private key: one of 8,192 bits is a hundred. */
const LEAD = 200;

/** How near the top of what is loaded the reader is when more is: a few lines off screen. */
const NEAR = "200px 0px";

/** How far a card is left behind before it folds: two heights of the column, either way. */
const FAR = "200% 0px";

function runStyle(run: CellRun, fg = run.fg): CSSProperties | undefined {
  if (!fg && !run.bg && !run.bold && !run.dim && !run.italic && !run.underline && !run.strike) return undefined;
  const lines = [run.underline && "underline", run.strike && "line-through"].filter(Boolean).join(" ");
  return {
    color: fg ?? undefined,
    background: run.bg ?? undefined,
    // xterm draws faint text at half opacity, and so does this.
    fontWeight: run.bold ? "var(--terminal-bold, 700)" : undefined,
    opacity: run.dim ? 0.5 : undefined,
    fontStyle: run.italic ? "italic" : undefined,
    textDecoration: lines || undefined,
  };
}

/** A link inside a line, by character offsets into the line's text. */
export interface CardLink {
  start: number;
  end: number;
  /** What opening it does, as the grid's tooltip says it. */
  title: string;
  open: () => void;
}

/** A covered part of a line, cut out of it the way a link is (#981). */
interface CardCover extends SecretSpan {
  open?: undefined;
}

type Marked = CardLink | CardCover;

/** The runs, cut at each link's and cover's edges and grouped so one of them is one element. */
function linked(row: CardRow, links: Marked[]): { link: Marked | null; parts: { run: CellRun; text: string }[] }[] {
  const groups: { link: Marked | null; parts: { run: CellRun; text: string }[] }[] = [];
  let at = 0;
  for (const run of row) {
    let from = 0;
    while (from < run.text.length) {
      const here = at + from;
      const link = links.find((l) => l.start <= here && here < l.end) ?? null;
      const next = link ? link.end : Math.min(...links.map((l) => l.start).filter((s) => s > here), Infinity);
      const to = Math.min(run.text.length, next - at);
      const last = groups[groups.length - 1];
      const part = { run, text: run.text.slice(from, to) };
      if (last && last.link === link) last.parts.push(part);
      else groups.push({ link, parts: [part] });
      from = to;
    }
    at += run.text.length;
  }
  return groups;
}

const NO_COVERS: readonly SecretSpan[] = [];

/** Kept while its row is the same: a pane holds up to 2,000 cards and draws them all at each command's end. */
export const Line = memo(function Line({ row, current = false, linkify, ink, covers = NO_COVERS }: { row: CardRow; current?: boolean; linkify?: (text: string) => CardLink[]; ink?: (run: CellRun) => string | null; covers?: readonly SecretSpan[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // The find bar's match is brought into view. jsdom has no layout and no `scrollIntoView`.
    if (current && typeof ref.current?.scrollIntoView === "function") ref.current.scrollIntoView({ block: "nearest" });
  }, [current]);
  return (
    <div
      ref={ref}
      data-line=""
      data-match={current ? "current" : undefined}
      className={cn("min-h-[1lh] whitespace-pre-wrap [overflow-wrap:anywhere]", current && "rounded-sm bg-primary/25")}
    >
      {linked(row, [
        ...covers,
        // Read with the covers blank: a link's title is the text it stands for.
        ...(linkify ? linkify(blanked(textOf(row), covers)) : []),
      ]).map((group, g) => {
        const parts = group.parts.map((part, i) => (
          <span key={i} style={runStyle(part.run, ink?.(part.run))}>
            {part.text}
          </span>
        ));
        if (!group.link) return parts;
        const link = group.link;
        if (!link.open) {
          const value = group.parts.map((part) => part.text).join("");
          return (
            <Cover key={`c${link.start}:${value}`} value={value}>
              {parts}
            </Cover>
          );
        }
        // The grid underlines a link under the pointer; a card does the same, and the text
        // keeps the program's own colour.
        return (
          <span
            key={`l${g}`}
            role="link"
            tabIndex={0}
            title={link.title}
            className="cursor-pointer underline-offset-2 hover:underline focus-visible:underline"
            onClick={link.open}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              link.open();
            }}
          >
            {parts}
          </span>
        );
      })}
    </div>
  );
});

const textOf = (row: CardRow) => row.map((run) => run.text).join("");

/** The line the reading of `lines[from]` has to begin at. */
function leadOf(lines: readonly CardRow[], from: number): number {
  let at = from;
  while (at > 0 && from - at < LEAD && (fullRow(lines[at - 1]!) || insideKey(textOf(lines[at] ?? [])))) at--;
  return at;
}

/** The covered parts of a card's lines (#981). Read a line again only when one is new. */
export function useCardCovers(rows: readonly CardRow[]): SecretSpan[][] {
  const [lines, joined] = useMemo(
    () => [rows.map(textOf), (i: number) => fullRow(rows[i - 1]!)] as const,
    [rows],
  );
  return useCovered(lines, joined);
}
/** A Block's own, or that of a command whose card is out while the shell inside it reports (#994). */
export type CardStatus = BlockStatus | "still_running";

/** How a card's command ended, as `StateGlyph` draws it, or a sentence where nothing said. */
function Ending({ status, exitCode }: { status: CardStatus | null; exitCode: number | null }) {
  if (status === "succeeded") return <StateGlyph state={exitCode === null ? "finished" : { exit: exitCode }} />;
  if (status === "failed") return <StateGlyph state={exitCode === null ? "failed" : { exit: exitCode }} />;
  if (status === "interrupted") return <span>{t("card.interrupted")}</span>;
  if (status === "unknown") return <span>{t("card.unknown")}</span>;
  if (status === "still_running") return <span>{t("card.stillRunning")}</span>;
  // A card is released at the next prompt, so a record still saying "running" is a finish
  // event that has not arrived: the command ended, and how is not known yet.
  return <span>{t("card.ended")}</span>;
}

const seconds = (ms: number) => formatDuration(ms).replace(/^([\d.]+)([a-z]+)$/, "$1 $2");

/** A checkpoint as the design writes one: `cp_` and seven characters of its id. */
export const checkpointName = (sha: string) => `cp_${sha.slice(0, 7)}`;

/** The accessible name: the command, how it ended in words, and how long it took. */
export function cardName(command: string, status: CardStatus | null, exitCode: number | null, durationMs: number | null): string {
  const ended =
    status === "succeeded"
      ? exitCode === null
        ? t("glyph.finished")
        : t("glyph.exit", { code: exitCode })
      : status === "failed"
        ? exitCode === null
          ? t("glyph.failed")
          : t("glyph.exit", { code: exitCode })
        : status === "interrupted"
          ? t("card.interrupted")
          : status === "unknown"
            ? t("card.unknown")
            : status === "still_running"
              ? t("card.stillRunning")
              : t("card.ended");
  return [command, ended, durationMs === null ? null : seconds(durationMs)].filter(Boolean).join(", ");
}

/** The nearest box that scrolls, which is what a fold has to hold still. */
function scroller(el: HTMLElement | null): HTMLElement | null {
  for (let at = el?.parentElement ?? null; at; at = at.parentElement) {
    const y = getComputedStyle(at).overflowY;
    if (y === "auto" || y === "scroll") return at;
  }
  return null;
}

export interface CommandCardProps {
  /** The command as its record has it; null draws the title in `title` instead. */
  command: string | null;
  /** What the header says when there is no command: an unattributed card's source. */
  title?: string;
  status: CardStatus | null;
  exitCode: number | null;
  durationMs: number | null;
  /** The agent that ran it, for a nested card: the header says so. */
  ranBy?: string | null;
  lines: CardRow[];
  /** Lines of the output above `lines` that are stored and not loaded. */
  above?: number;
  /** The output's size, while its lines have not been counted: the fold names it instead. */
  size?: string | null;
  /** Load the lines above, or, while there is a `size`, the output itself. */
  onEarlier?: () => void;
  /** The card folded: what was loaded for reading can go. */
  onFold?: () => void;
  /** Sentences under the body, each a fact about what the body is or is not. */
  notes?: string[];
  /** Cards nested inside this one: an agent's commands. */
  nested?: ReactNode;
  /** Copy the whole stored output. Absent where there is no record to read it from. */
  onCopy?: () => void;
  /** Open the card's menu, anchored to the button given. Absent where there is no record to act on. */
  onMenu?: (anchor: HTMLElement) => void;
  bookmarked?: boolean;
  /** One of several commands picked to be copied together, and how it is picked. */
  selected?: boolean;
  onSelect?: () => void;
  /** Wraps the lines and their fold while the output is searched or filtered (#970). `found`: `match` is in here. */
  filter?: (body: ReactNode, found: boolean) => ReactNode;
  /** The checkpoint taken after the command (spec 017), and Review opened on it. Absent where there is none. */
  checkpoint?: { sha: string; onOpen: () => void };
  /** Position in the feed, for `aria-posinset`; a nested card has none. */
  posinset?: number;
  setsize?: number;
  /** Inside another card: the well's own colour, as the design draws it. */
  inner?: boolean;
  /** The find bar's current match, counted from the output's first line; a folded card opens to show it. */
  match?: number | null;
  /** The links in a line's text: the grid's matcher, passed in so this stays presentational. */
  linkify?: (text: string) => CardLink[];
  /** The colour a run is drawn in, where a smallest contrast is set (`terminal/cardcontrast`). */
  ink?: (run: CellRun) => string | null;
}

export function CommandCard({
  command,
  title,
  status,
  exitCode,
  durationMs,
  ranBy = null,
  lines,
  above = 0,
  size = null,
  onEarlier,
  onFold,
  notes = [],
  nested,
  onCopy,
  onMenu,
  bookmarked = false,
  selected = false,
  onSelect,
  filter,
  checkpoint,
  posinset,
  setsize,
  inner = false,
  match = null,
  linkify,
  ink,
}: CommandCardProps) {
  const [opened, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  // Where the control sat in its scroller before a press, so the press can put it back.
  const before = useRef<number | null>(null);
  const total = above + lines.length;
  const hidden = total - FOLD_ROWS >= FOLD_MIN_HIDDEN ? total - FOLD_ROWS : 0;
  const folds = hidden > 0 || size !== null;
  // A match in the folded part opens the card, as pressing the control would.
  const open = opened || (match !== null && match < hidden);
  const first = open || hidden === 0 ? above : hidden;
  const from = first - above;
  const shown = lines.slice(from);
  // From further up than is drawn, where a value or a key goes on from a line folded away.
  const lead = useMemo(() => leadOf(lines, from), [lines, from]);
  const covers = useCardCovers(useMemo(() => lines.slice(lead), [lines, lead])).slice(from - lead);
  const masked = useMasked();
  const named = command === null ? null : masked(command);

  useLayoutEffect(() => {
    if (before.current === null) return;
    const el = toggle.current;
    const box = scroller(el);
    if (el && box) box.scrollTop += el.getBoundingClientRect().top - before.current;
    before.current = null;
  }, [open]);

  /** Fold or open, with the control staying where it is on screen. */
  const turn = (to: boolean) => {
    before.current = toggle.current?.getBoundingClientRect().top ?? null;
    setOpen(to);
    if (!to) onFold?.();
  };

  // The latest of each, for the observers below, which outlive the render that made them.
  const load = useRef(onEarlier);
  const fold = useRef(turn);
  useEffect(() => {
    load.current = onEarlier;
    fold.current = turn;
  });

  // Output not read yet is read first and opened when it is here, which is when `size` goes:
  // opened at once, the lines would be exchanged for others under the reader.
  const asked = useRef(false);
  useEffect(() => {
    if (size !== null || !asked.current) return;
    asked.current = false;
    fold.current(true);
  }, [size]);

  // Lines loaded above the ones being read push them down by their own height, so the
  // scroller goes with them. Their height is read off the lines themselves: the reader may
  // have scrolled since they were asked for.
  const body = useRef<HTMLDivElement>(null);
  const was = useRef(above);
  useLayoutEffect(() => {
    const added = was.current - above;
    was.current = above;
    const rows = body.current?.querySelectorAll<HTMLElement>(":scope > [data-line]");
    const box = scroller(body.current);
    if (!open || added <= 0 || !box || !rows?.[added]) return;
    box.scrollTop += rows[added].getBoundingClientRect().top - rows[0]!.getBoundingClientRect().top;
  }, [above, open]);

  // The lines above load as the reader comes near them. Without `IntersectionObserver` (jsdom)
  // the control is what loads them, and it is there either way for a keyboard.
  const earlier = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = earlier.current;
    if (!open || !el || typeof IntersectionObserver !== "function") return;
    const near = new IntersectionObserver(
      ([entry]) => entry?.isIntersecting && load.current?.(),
      { root: scroller(el), rootMargin: NEAR },
    );
    near.observe(el);
    // Watched again after each page: one that left the control in view reports no crossing.
    return () => near.disconnect();
  }, [open, above]);

  // A card left far behind folds, and lets go of what it had loaded.
  const article = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = article.current;
    const box = scroller(el);
    if (!opened || !el || !box || typeof IntersectionObserver !== "function") return;
    const far = new IntersectionObserver(
      ([entry]) => {
        // A column a running command has taken the rows of is hidden, not scrolled.
        if (!entry || entry.isIntersecting || box.clientHeight === 0) return;
        if (window.getSelection()?.containsNode(el, true) && !window.getSelection()?.isCollapsed) return;
        fold.current(false);
      },
      { root: box, rootMargin: FAR },
    );
    far.observe(el);
    return () => far.disconnect();
  }, [opened]);

  const menu = useRef<HTMLButtonElement>(null);
  const output = (
    <>
        {folds && !open && (
          <span className="sr-only">
            {size === null
              ? t("card.fold.showing", { shown: FOLD_ROWS, total })
              : t("card.fold.showingLast", { shown: shown.length })}
          </span>
        )}
        {open && above > 0 && onEarlier && (
          <button ref={earlier} type="button" onClick={onEarlier} className="mb-0.5 font-sans text-xs text-terminal-muted underline">
            {t("card.earlier", { n: above })}
          </button>
        )}
        {shown.map((row, i) => (
          <Line key={first + i} row={row} current={first + i === match} linkify={linkify} ink={ink} covers={covers[i]?.length ? covers[i] : undefined} />
        ))}
        {folds && (
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            onClick={() => {
              if (open || size === null) return turn(!open);
              asked.current = true;
              onEarlier?.();
            }}
            className="mt-0.5 font-sans text-xs text-terminal-muted underline"
          >
            {open ? t("card.fold.fewer") : size !== null ? t("card.fold.full", { size }) : t("card.fold.more", { n: hidden })}
          </button>
        )}
    </>
  );
  const name = [
    named === null ? (title ?? "") : cardName(named, status, exitCode, durationMs),
    bookmarked && t("card.bookmarked"),
    selected && t("card.selected"),
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <article
      ref={article}
      data-slot="command-card"
      aria-label={name}
      aria-posinset={posinset}
      aria-setsize={setsize}
      data-bookmarked={bookmarked || undefined}
      data-selected={selected || undefined}
      // A nested card is focused only by the bookmark keys.
      tabIndex={posinset === undefined && !bookmarked ? undefined : -1}
      onKeyDown={(event) => {
        // The card's own keys, while the card itself has the keyboard and not a control in it.
        if (event.target !== event.currentTarget) return;
        if (event.key === " " && onSelect) onSelect();
        else if ((event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) && menu.current) onMenu?.(menu.current);
        else return;
        event.preventDefault();
      }}
      className={cn(
        "group/card flex-none rounded-lg border border-terminal-border text-terminal-foreground",
        "data-[selected]:border-primary",
        inner ? "mt-2 bg-terminal" : "bg-terminal-card",
        "focus-visible:outline-2 focus-visible:outline-ring",
      )}
    >
      <div
        data-slot="command-card-header"
        onClick={(event) => {
          if ((event.metaKey || event.ctrlKey) && onSelect) onSelect();
        }}
        onContextMenu={(event) => {
          if (!onMenu || !menu.current) return;
          event.preventDefault();
          event.stopPropagation();
          onMenu(menu.current);
        }}
        className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 border-b border-terminal-border px-3 py-1.5 group-data-compact/column:py-0.5 last:border-b-transparent"
      >
        {command === null ? (
          <span className="min-w-0 flex-1 overflow-hidden font-sans text-ellipsis whitespace-nowrap text-xs text-terminal-muted">{title}</span>
        ) : (
          <>
            <span aria-hidden className="text-terminal-muted">
              $
            </span>
            <span data-command="" className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" title={named ?? undefined}>
              <CoveredText text={command} />
            </span>
          </>
        )}
        {selected && (
          <span className="inline-flex items-center gap-1 font-sans text-xs">
            <Check aria-hidden className="size-3" />
            {t("card.selected")}
          </span>
        )}
        {bookmarked && (
          <span className="inline-flex items-center gap-1 font-sans text-xs text-terminal-muted">
            <Bookmark aria-hidden className="size-3" />
            {t("card.bookmarked")}
          </span>
        )}
        {ranBy !== null && <span className="text-xs text-terminal-muted">{t("card.agent.ran", { agent: ranBy })}</span>}
        {checkpoint && (
          <button
            type="button"
            data-testid="card-checkpoint"
            onClick={checkpoint.onOpen}
            title={t("card.checkpoint.title", { sha: checkpointName(checkpoint.sha) })}
            className="rounded border border-terminal-border px-1.5 text-xs text-terminal-muted hover:underline focus-visible:underline"
          >
            {checkpointName(checkpoint.sha)}
          </button>
        )}
        {onCopy && (
          <button
            type="button"
            onClick={onCopy}
            // Drawn while the card is pointed at or the keyboard is inside it: the design's header
            // carries no action, and a resting row of them over every card is furniture.
            className="font-sans text-xs text-terminal-muted underline-offset-2 opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 hover:underline focus-visible:underline"
          >
            {t("card.copy")}
          </button>
        )}
        {onMenu && (
          <button
            ref={menu}
            type="button"
            aria-haspopup="menu"
            aria-label={t("card.menu", { command: named ?? "" })}
            title={t("card.menu", { command: named ?? "" })}
            onClick={(event) => onMenu(event.currentTarget)}
            className="rounded text-terminal-muted opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 hover:text-terminal-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <MoreHorizontal aria-hidden className="size-4" />
          </button>
        )}
        {command !== null && (
          <span className="inline-flex items-center gap-1 text-xs text-terminal-muted">
            <Ending status={status} exitCode={exitCode} />
            {durationMs !== null && (
              <span className="tabular-nums">
                <span aria-hidden>· </span>
                {seconds(durationMs)}
              </span>
            )}
          </span>
        )}
      </div>
      {(shown.length > 0 || folds || notes.length > 0 || nested || filter) && (
        <div ref={body} data-slot="command-card-body" className="select-text px-3 py-2 group-data-compact/column:py-1">
          {filter ? filter(output, match !== null) : output}
          {notes.map((note) => (
            <p key={note} className="mt-1 font-sans text-xs text-terminal-muted">
              {note}
            </p>
          ))}
          {nested}
        </div>
      )}
    </article>
  );
}
