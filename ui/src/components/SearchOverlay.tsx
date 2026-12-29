/**
 * Find in terminal.
 *
 * Sits over the pane rather than in a separate view, because searching is
 * something you do *while* reading output — pushing the terminal aside to search
 * it defeats the purpose.
 *
 * Searching is incremental. Every keystroke re-runs the search from the top, so
 * results track what has been typed, and an in-progress regular expression such
 * as `[` is treated as "no match yet" rather than as an error: the user is
 * mid-thought, not mistaken.
 */

import { useEffect, useRef, useState } from "react";
import { describeError, useWorkspace } from "../lib/store";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  clearSearch,
  findInPane,
  findInStored,
  findPattern,
  stepPattern,
  type FindResult,
  type PatternResult,
  type SearchOptions,
} from "./TerminalPane";
import { t } from "../lib/strings";

/** Where the matches are, in words: the finished commands and the grid are separate places. */
export function findStatus(result: FindResult): string {
  // Said with a match and without one: "no match" over output nothing looked at is not true.
  const inPart =
    result.inPart === 0 ? "" : t("searchOverlay.searchedInPart", { result: result.inPart === 1 ? t("searchOverlay.n1LongCommand") : t("searchOverlay.longCommands", { inPart: result.inPart }) });
  if (!result.found) return t("searchOverlay.noMatch", { inPart });
  if (result.commands === 0) return t("searchOverlay.match", { inPart });
  const commands = result.commands === 1 ? t("searchOverlay.in1Command") : t("searchOverlay.inCommands", { commands: result.commands });
  return (result.onScreen ? t("searchOverlay.andOnScreen", { commands }) : commands) + inPart;
}

export function SearchOverlay({ paneId }: { paneId: string | null }) {
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<SearchOptions>({
    regex: false,
    caseSensitive: false,
    wholeWord: false,
  });
  const [found, setFound] = useState<FindResult | null>(null);
  const [regexError, setRegexError] = useState(false);
  /** What is said in place of an answer: the pattern is running, was stopped or did not start. */
  const [instead, setInstead] = useState<string | null>(null);
  /** Which query is being asked: an answer to an earlier one is not drawn. */
  const asking = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  function show(answer: Promise<PatternResult>) {
    const mine = asking.current;
    answer.then(
      (result) => {
        if (mine !== asking.current || result === null) return;
        setFound(result === "stopped" ? null : result);
        setInstead(result === "stopped" ? t("searchOverlay.stopped") : null);
      },
      (e: unknown) => {
        if (mine !== asking.current) return;
        setFound(null);
        setInstead(t("card.filter.failed", { detail: describeError(e) }));
      },
    );
  }

  // Incremental: search as the query changes, without moving focus.
  useEffect(() => {
    asking.current++;
    setInstead(null);
    if (!paneId) return;
    if (!query) {
      clearSearch(paneId);
      setFound(null);
      setRegexError(false);
      return;
    }

    if (options.regex) {
      try {
        new RegExp(query);
        setRegexError(false);
      } catch {
        // Mid-typing, not a failure. Nothing is searched and nothing is shouted.
        setRegexError(true);
        setFound(null);
        return;
      }
      setFound(null);
      setInstead(t("card.filter.searching"));
      show(findPattern(paneId, query, options, true));
    } else {
      setRegexError(false);
      setFound(findInPane(paneId, query, true, options, true));
    }
    show(findInStored(paneId, query, options));
  }, [paneId, query, options]);

  // Leave no highlights behind when the overlay closes.
  useEffect(() => {
    return () => {
      if (paneId) clearSearch(paneId);
    };
  }, [paneId]);

  function step(forward: boolean) {
    if (!paneId || !query) return;
    if (options.regex) {
      if (regexError) return;
      stepPattern(paneId, query, forward);
      show(findPattern(paneId, query, options, false));
      return;
    }
    setFound(findInPane(paneId, query, forward, options, false));
  }

  function close() {
    if (paneId) clearSearch(paneId);
    s.setSearch(false);
  }

  // The label is a typographic mark — `Aa`, `ab|`, `.*` — which is the right thing to
  // draw in a 22px bar and the wrong thing to announce. `.*` in particular contains no
  // letter or digit at all, so a screen reader reads it as the names of two punctuation
  // characters. The title is already the words, so the name is the title.
  const toggle = (key: keyof SearchOptions, label: string, title: string) => (
    <Button
      key={key}
      variant="outline"
      size="xs"
      className="aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-foreground"
      aria-pressed={options[key] ?? false}
      aria-label={title}
      title={title}
      onClick={() => setOptions((o) => ({ ...o, [key]: !o[key] }))}
    >
      {label}
    </Button>
  );

  return (
    // A find bar pinned inside a pane, not a dialog: the terminal under it stays readable
    // and keeps the keyboard's other half, so it is drawn as a popover and nothing is
    // made inert. Below the 34px pane header, whose buttons and branch it used to cut in half.
    <div
      role="search"
      className="tv absolute top-[42px] right-3 z-[60] flex w-[min(520px,calc(100%-24px))] items-center gap-2 rounded-xl bg-popover px-3 py-2 text-popover-foreground ring-1 ring-foreground/10"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        } else if (e.key === "Enter") {
          e.preventDefault();
          step(!e.shiftKey);
        }
      }}
    >
      <Input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={options.regex ? t("searchOverlay.regularExpression") : t("searchOverlay.findInScrollback")}
        aria-label={t("searchOverlay.findInTerminal")}
        // Destructive only for a genuine miss, never while a regex is half-typed, and the
        // status word beside it says the same thing in words.
        className={
          found?.found === false && !regexError
            ? "h-7 min-w-0 flex-1 border-0 bg-transparent px-1 font-mono text-destructive focus-visible:ring-0 dark:bg-transparent"
            : "h-7 min-w-0 flex-1 border-0 bg-transparent px-1 font-mono text-foreground focus-visible:ring-0 dark:bg-transparent"
        }
      />

      {/* `match` only on a real answer. `found` starts null and the effect above returns
          without searching when there is no pane, so the last arm used to read `match`
          over a pane nothing had looked at — an absence reported as a result. Null is
          now its own arm and says nothing, and a missing pane says which of the two it
          is. And search here is incremental with focus never leaving the input, so the
          result of what was just typed is only ever painted: `role="status"` is what
          gets it announced. */}
      <span
        className="min-w-[62px] text-right text-xs text-muted-foreground tabular-nums"
        role="status"
        aria-live="polite"
      >
        {paneId === null
          ? t("searchOverlay.noPane")
          : regexError
            ? "…"
            : query === ""
              ? ""
              : (instead ?? (found === null ? "" : findStatus(found)))}
      </span>

      {toggle("caseSensitive", "Aa", t("searchOverlay.matchCase"))}
      {toggle("wholeWord", "ab|", t("searchOverlay.wholeWord"))}
      {toggle("regex", ".*", t("searchOverlay.regularExpression"))}

      <span aria-hidden className="h-[18px] w-px flex-none bg-border" />

      {/* Written out rather than read from the keymap, which is the exception to that
          rule and not an oversight: `search.next` and `search.prev` are bound in the
          table and dispatched by nothing — `ACTION_STATUS` says so — and stepping
          through matches exists only here, on Enter and ⇧Enter. A `keysFor` lookup
          would print ⌘G and ⇧⌘G, which do nothing at all. */}
      {/* Named as well as drawn. A button whose whole content is `↑` computes an
          accessible name of "↑" — content wins over `title` in the name algorithm — so
          these three announced as the arrows' and the cross's own dictionary entries
          and identified nothing. The chord stays in the tooltip and out of the name:
          a name is what a control is called, and ⇧⏎ is how it is reached. */}
      <Button variant="outline" size="xs" onClick={() => step(false)} aria-label={t("searchOverlay.previousMatch")} title={t("searchOverlay.previous")}>
        ↑
      </Button>
      <Button variant="outline" size="xs" onClick={() => step(true)} aria-label={t("searchOverlay.nextMatch")} title={t("searchOverlay.next")}>
        ↓
      </Button>
      <Button variant="outline" size="xs" onClick={close} aria-label={t("searchOverlay.closeFindInTerminal")} title={t("searchOverlay.closeEsc")}>
        ✕
      </Button>
    </div>
  );
}
