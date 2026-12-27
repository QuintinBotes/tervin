/**
 * The bar that finds or filters inside one finished command, and the lines it leaves (#970).
 *
 * Drawn on the card in place of its body while there is a query, and the card's own body is back
 * the moment there is none. Copy output still copies the whole stored output.
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { t } from "../lib/strings";
import { describeError } from "../lib/store";
import { cn } from "../lib/utils";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Line, useCardCovers, type CardLink } from "../design/tervin/CommandCard";
import { useMasked } from "../lib/cover";
import { patternOf } from "./historyfind";
import type { CardRow, CellRun } from "./wellc";
import {
  DRAWN_LINES,
  inverted,
  matching,
  patternRunner,
  textOf,
  windowAround,
  withContext,
  type LoadedOutput,
} from "./filterlines";

/** More context than this is the whole output for most commands, and the box holds two digits. */
const MAX_CONTEXT = 99;

const NO_ROWS: CardRow[] = [];

const FIELD = "h-7 border-terminal-border bg-transparent font-mono text-xs text-terminal-foreground dark:bg-transparent";

export function OutputFilter({
  command,
  only: startsOnly,
  load,
  linkify,
  ink,
  onClose,
  aside,
  children,
}: {
  command: string;
  /** Opened to filter; otherwise to find, with every line kept. */
  only: boolean;
  load: () => Promise<LoadedOutput>;
  linkify?: (text: string) => CardLink[];
  /** The smallest contrast's colour for a run, as the card draws it (#977). */
  ink?: (run: CellRun) => string | null;
  onClose: () => void;
  /** The pane's own find stands on a line of this card, which hiding lines could hide. */
  aside: boolean;
  /** The card's own body, drawn while nothing is asked. */
  children: ReactNode;
}) {
  const masked = useMasked();
  const [output, setOutput] = useState<LoadedOutput | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [regex, setRegex] = useState(false);
  const [caseSensitive, setCase] = useState(false);
  const [invert, setInvert] = useState(false);
  const [only, setOnly] = useState(startsOnly);
  const [context, setContext] = useState(0);
  /** The lines the pattern matched, before `invert`; a word where there is no answer. */
  const [found, setFound] = useState<number[] | "stopped" | "invalid" | null>(null);
  const [at, setAt] = useState(0);
  const [room, setRoom] = useState(DRAWN_LINES);

  useEffect(() => {
    let current = true;
    load().then(
      (read) => current && setOutput(read),
      (e: unknown) => current && setFailed(describeError(e)),
    );
    return () => {
      current = false;
    };
    // Read once, when the bar opens: a finished command's output does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const texts = useMemo(() => output?.rows.map(textOf) ?? [], [output]);
  const runner = useMemo(() => patternRunner(texts), [texts]);
  useEffect(() => () => runner.dispose(), [runner]);

  useEffect(() => {
    setAt(0);
    setRoom(DRAWN_LINES);
    setFound(null);
    // What a search said, and not what reading the output did.
    if (output) setFailed(null);
    if (!output || query === "") return;
    const pattern = patternOf(query, { regex, caseSensitive });
    if (!pattern) return setFound("invalid");
    // A literal cannot run away, so only a pattern somebody wrote needs the thread.
    if (!regex) return setFound(matching(texts, pattern));
    let current = true;
    runner.run(pattern).then(
      (answer) => current && answer !== "superseded" && setFound(answer),
      (e: unknown) => current && setFailed(describeError(e)),
    );
    return () => {
      current = false;
    };
  }, [output, texts, runner, query, regex, caseSensitive]);

  const total = texts.length;
  const matches = useMemo(
    () => (Array.isArray(found) && !aside ? (invert ? inverted(found, total) : found) : null),
    [found, invert, total, aside],
  );
  const kept = useMemo(
    () => (matches && only ? withContext(matches, context, total) : null),
    [matches, only, context, total],
  );
  const current = matches && !only ? (matches[at] ?? null) : null;

  let drawn: number[] = [];
  if (kept) drawn = kept.slice(0, room);
  else if (matches) {
    const { from, to } = windowAround(current ?? total, total);
    drawn = Array.from({ length: to - from }, (_, i) => from + i);
  }
  // Over every line and not the drawn ones: the inside of a key says nothing without its first.
  const covers = useCardCovers(output?.rows ?? NO_ROWS);
  const marks = new Set(only && context === 0 ? [] : matches);

  const step = (by: number) => {
    if (matches && matches.length > 0) setAt((was) => (was + by + matches.length) % matches.length);
  };

  let status = "";
  if (failed !== null) status = t("card.filter.failed", { detail: failed });
  else if (!output) status = t("card.filter.reading");
  else if (query === "") status = "";
  else if (found === "invalid") status = t("card.filter.invalid");
  else if (found === "stopped") status = t("card.filter.stopped");
  else if (aside && found) status = t("card.filter.aside");
  else if (!matches) status = t("card.filter.searching");
  else {
    status = t("card.filter.count", { n: matches.length, total, hidden: kept ? total - kept.length : 0 });
    if (current !== null) status = `${t("card.filter.at", { at: at + 1 })} ${status}`;
  }

  const toggle = (pressed: boolean, set: (to: boolean) => void, label: string, name: string) => (
    <Button
      variant="outline"
      size="xs"
      className="border-terminal-border bg-transparent aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-foreground dark:bg-transparent"
      aria-pressed={pressed}
      aria-label={name}
      title={name}
      onClick={() => set(!pressed)}
    >
      {label}
    </Button>
  );

  return (
    <>
      <div
        role="search"
        aria-label={t("card.filter.name", { command: masked(command) })}
        className="mb-2 flex flex-wrap items-center gap-2 font-sans text-xs"
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          // This bar's Escape, and not the column's, which would leave the cards.
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
      >
        <Input
          data-card-filter=""
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            step(event.shiftKey ? -1 : 1);
          }}
          aria-label={t("card.filter.query")}
          placeholder={t(regex ? "card.filter.regex" : "card.filter.query")}
          className={cn(FIELD, "min-w-32 flex-1")}
        />
        {toggle(caseSensitive, setCase, "Aa", t("card.filter.case"))}
        {toggle(regex, setRegex, ".*", t("card.filter.regex"))}
        {toggle(invert, (to) => (setInvert(to), setAt(0)), t("card.filter.invert"), t("card.filter.invert.name"))}
        {toggle(only, setOnly, t("card.filter.only"), t("card.filter.only"))}
        {only ? (
          <label className="flex items-center gap-1.5 text-terminal-muted">
            {t("card.filter.context")}
            <Input
              type="number"
              min={0}
              max={MAX_CONTEXT}
              value={context}
              onChange={(event) => setContext(Math.max(0, Math.min(MAX_CONTEXT, Math.trunc(Number(event.target.value)) || 0)))}
              className={cn(FIELD, "w-14")}
            />
          </label>
        ) : (
          <>
            <Button variant="outline" size="xs" onClick={() => step(-1)} aria-label={t("card.filter.prev")} title={t("card.filter.prev")}>
              ↑
            </Button>
            <Button variant="outline" size="xs" onClick={() => step(1)} aria-label={t("card.filter.next")} title={t("card.filter.next")}>
              ↓
            </Button>
          </>
        )}
        <Button variant="outline" size="xs" onClick={onClose}>
          {t("card.filter.clear")}
        </Button>
        <span role="status" className="w-full text-terminal-muted tabular-nums">
          {status}
          {output && output.above > 0 && ` ${t("card.filter.unread", { n: output.above })}`}
        </span>
      </div>
      {!matches
        ? children
        : drawn.map((i, d) => (
            <div key={i}>
              {d > 0 && drawn[d - 1] !== i - 1 && context > 0 && (
                <div aria-hidden className="text-terminal-muted">
                  --
                </div>
              )}
              {/* A bar at the edge says which lines matched, where others are drawn beside them. */}
              <div data-hit={marks.has(i) || undefined} className={marks.size > 0 ? "border-l-2 border-transparent pl-1.5 data-[hit]:border-terminal-foreground" : undefined}>
                <Line row={output!.rows[i]!} current={i === current} linkify={linkify} ink={ink} covers={covers[i]?.length ? covers[i] : undefined} />
              </div>
            </div>
          ))}
      {kept && kept.length > drawn.length && (
        <button type="button" onClick={() => setRoom((r) => r + DRAWN_LINES)} className="mt-0.5 font-sans text-xs text-terminal-muted underline">
          {t("card.filter.more", { n: kept.length - drawn.length })}
        </button>
      )}
      {!kept && matches && drawn.length < total && (
        <p className="mt-1 font-sans text-xs text-terminal-muted">
          {t("card.filter.window", { from: drawn[0]! + 1, to: drawn[drawn.length - 1]! + 1, total })}
        </p>
      )}
    </>
  );
}
