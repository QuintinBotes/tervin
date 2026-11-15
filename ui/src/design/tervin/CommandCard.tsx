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
 * **Nothing on a card writes to a pane** (spec FR-012, `CLAUDE.md`'s picker rule): there is no
 * Rerun and no Insert. Copy output reads the Block's stored text, which is not a pane.
 */

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { BlockStatus } from "@/lib/api";
import { t } from "@/lib/strings";
import { formatDuration } from "@/lib/time";
import { cn } from "@/lib/utils";
import type { CardRow, CellRun } from "@/terminal/wellc";
import { StateGlyph } from "./StateGlyph";

/**
 * Lines a folded card shows: the design's four (`Main.png`, "Show 41 more lines"). The spec's
 * Q1 default was ten, and the owner's instruction for this build was the design's; it is the
 * last lines, because a runner's summary and its first failure are at the end.
 */
export const FOLD_ROWS = 4;

/** A control that reveals one or two lines costs more than the lines, so those just show. */
export const FOLD_MIN_HIDDEN = 3;

function runStyle(run: CellRun): CSSProperties | undefined {
  if (!run.fg && !run.bg && !run.bold && !run.dim && !run.italic && !run.underline && !run.strike) return undefined;
  const lines = [run.underline && "underline", run.strike && "line-through"].filter(Boolean).join(" ");
  return {
    color: run.fg ?? undefined,
    background: run.bg ?? undefined,
    // xterm draws faint text at half opacity, and so does this.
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

/** The runs, cut at each link's edges and grouped so one link is one element. */
function linked(row: CardRow, links: CardLink[]): { link: CardLink | null; parts: { run: CellRun; text: string }[] }[] {
  const groups: { link: CardLink | null; parts: { run: CellRun; text: string }[] }[] = [];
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

function Line({ row, current = false, linkify }: { row: CardRow; current?: boolean; linkify?: (text: string) => CardLink[] }) {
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
      {linked(row, linkify ? linkify(row.map((r) => r.text).join("")) : []).map((group, g) => {
        const parts = group.parts.map((part, i) => (
          <span key={i} style={runStyle(part.run)} className={part.run.bold ? "font-bold" : undefined}>
            {part.text}
          </span>
        ));
        if (!group.link) return parts;
        const link = group.link;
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
}

/** How a card's command ended, as `StateGlyph` draws it, or a sentence where nothing said. */
function Ending({ status, exitCode }: { status: BlockStatus | null; exitCode: number | null }) {
  if (status === "succeeded") return <StateGlyph state={{ exit: 0 }} />;
  if (status === "failed") return <StateGlyph state={exitCode === null ? "failed" : { exit: exitCode }} />;
  if (status === "interrupted") return <span>{t("card.interrupted")}</span>;
  if (status === "unknown") return <span>{t("card.unknown")}</span>;
  // A card is released at the next prompt, so a record still saying "running" is a finish
  // event that has not arrived: the command ended, and how is not known yet.
  return <span>{t("card.ended")}</span>;
}

const seconds = (ms: number) => formatDuration(ms).replace(/^([\d.]+)([a-z]+)$/, "$1 $2");

/** The accessible name: the command, how it ended in words, and how long it took. */
export function cardName(command: string, status: BlockStatus | null, exitCode: number | null, durationMs: number | null): string {
  const ended =
    status === "succeeded"
      ? t("glyph.exit", { code: 0 })
      : status === "failed"
        ? exitCode === null
          ? t("glyph.failed")
          : t("glyph.exit", { code: exitCode })
        : status === "interrupted"
          ? t("card.interrupted")
          : status === "unknown"
            ? t("card.unknown")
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
  status: BlockStatus | null;
  exitCode: number | null;
  durationMs: number | null;
  /** The agent that ran it, for a nested card: the header says so. */
  ranBy?: string | null;
  lines: CardRow[];
  /** Sentences under the body, each a fact about what the body is or is not. */
  notes?: string[];
  /** Cards nested inside this one: an agent's commands. */
  nested?: ReactNode;
  /** Copy the whole stored output. Absent where there is no record to read it from. */
  onCopy?: () => void;
  /** Position in the feed, for `aria-posinset`; a nested card has none. */
  posinset?: number;
  setsize?: number;
  /** Inside another card: the well's own colour, as the design draws it. */
  inner?: boolean;
  /** The find bar's current match, as an index into `lines`; a folded card opens to show it. */
  match?: number | null;
  /** The links in a line's text: the grid's matcher, passed in so this stays presentational. */
  linkify?: (text: string) => CardLink[];
}

export function CommandCard({
  command,
  title,
  status,
  exitCode,
  durationMs,
  ranBy = null,
  lines,
  notes = [],
  nested,
  onCopy,
  posinset,
  setsize,
  inner = false,
  match = null,
  linkify,
}: CommandCardProps) {
  const [opened, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  // Where the control sat in its scroller before a press, so the press can put it back.
  const before = useRef<number | null>(null);
  const hidden = lines.length - FOLD_ROWS >= FOLD_MIN_HIDDEN ? lines.length - FOLD_ROWS : 0;
  // A match in the folded part opens the card, as pressing the control would.
  const open = opened || (match !== null && match < hidden);
  const shown = open || hidden === 0 ? lines : lines.slice(hidden);

  useLayoutEffect(() => {
    if (before.current === null) return;
    const el = toggle.current;
    const box = scroller(el);
    if (el && box) box.scrollTop += el.getBoundingClientRect().top - before.current;
    before.current = null;
  }, [open]);

  const name = command === null ? (title ?? "") : cardName(command, status, exitCode, durationMs);
  return (
    <article
      data-slot="command-card"
      aria-label={name}
      aria-posinset={posinset}
      aria-setsize={setsize}
      tabIndex={posinset === undefined ? undefined : -1}
      className={cn(
        "group/card flex-none rounded-lg border border-terminal-border text-terminal-foreground",
        inner ? "mt-2 bg-terminal" : "bg-terminal-card",
        "focus-visible:outline-2 focus-visible:outline-ring",
      )}
    >
      <div
        data-slot="command-card-header"
        className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 border-b border-terminal-border px-3 py-1.5"
      >
        {command === null ? (
          <span className="min-w-0 flex-1 overflow-hidden font-sans text-ellipsis whitespace-nowrap text-xs text-terminal-muted">{title}</span>
        ) : (
          <>
            <span aria-hidden className="text-terminal-muted">
              $
            </span>
            <span data-command="" className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" title={command}>
              {command}
            </span>
          </>
        )}
        {ranBy !== null && <span className="text-xs text-terminal-muted">{t("card.agent.ran", { agent: ranBy })}</span>}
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
      {(shown.length > 0 || hidden > 0 || notes.length > 0 || nested) && (
        <div data-slot="command-card-body" className="select-text px-3 py-2">
          {hidden > 0 && !open && <span className="sr-only">{t("card.fold.showing", { shown: FOLD_ROWS, total: lines.length })}</span>}
          {shown.map((row, i) => {
            const at = (open || hidden === 0 ? 0 : hidden) + i;
            return <Line key={at} row={row} current={at === match} linkify={linkify} />;
          })}
          {hidden > 0 && (
            <button
              ref={toggle}
              type="button"
              aria-expanded={open}
              onClick={() => {
                before.current = toggle.current?.getBoundingClientRect().top ?? null;
                setOpen(!open);
              }}
              className="mt-0.5 font-sans text-xs text-terminal-muted underline"
            >
              {open ? t("card.fold.fewer") : t("card.fold.more", { n: hidden })}
            </button>
          )}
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
