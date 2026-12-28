/**
 * The Threads column: one card per agent, grouped by what it is doing.
 *
 * JSX and nothing else. Every word on a card, every absence and every action comes from
 * `useThreads()`, which is where the Deck's rules moved.
 *
 * **The testids are `threads-` and not `deck-`, and the rename is load-bearing.** The
 * Terminal surface is never unmounted, so this list and the Agents surface's table are
 * both in the document at once whenever Agents is in front. A shared testid would make
 * every query for one of them ambiguous, and a test that silently picked the hidden list
 * would be a test about nothing. It was written against `AgentDeck`, which 2c's retirement
 * task deleted, and the rename outlived it because the two lists still coexist. `ExplorerColumn` in `App.tsx` made the same decision for
 * the same reason.
 */

import { Check, Hourglass, LoaderCircle, Pause, Plus, X, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Empty } from "../../design/tervin/Empty";
import { RowMenu } from "../../design/tervin/RowMenu";
import { RoleTile } from "../../design/tervin/roles";
import type { CardState, StateWord } from "../../design/tervin/shapes";
import { Sparkline } from "../../design/tervin/Sparkline";
import { cn } from "@/lib/utils";
import { SPARK_H, SPARK_W, useThreads } from "./useThreads";

/**
 * A card's edge per state. A running card blooms under the live selector and nothing else
 * does; a waiting one takes a heavier ring in the ink, and says "waiting" in the word beside
 * its name, because the ring is never the statement.
 */
const CARD_EDGE: Record<Exclude<CardState, "disabled">, string> = {
  idle: "",
  running: "data-[live]:ring-[var(--live-border)] data-[live]:[box-shadow:var(--live-glow)]",
  waiting: "ring-2 ring-foreground/40",
  selected: "ring-2 ring-primary",
};

/** The glyph each status word is drawn with, so the word is never carried by ink alone. */
const STATE_ICON: Partial<Record<StateWord, LucideIcon>> = {
  running: LoaderCircle,
  waiting: Hourglass,
  done: Check,
  failed: X,
  paused: Pause,
};

/**
 * Focuses the rename field once the row menu that opened it has gone.
 *
 * The menu keeps the keyboard inside itself until it has finished closing and then hands it
 * back to its trigger, so a field that took focus on mount (`autoFocus`) lost it again in
 * the same breath and typing went nowhere. A module-level function so its identity is stable
 * and it runs when the field mounts, not on every keystroke.
 */
function focusOnceTheMenuIsGone(field: HTMLInputElement | null): void {
  if (!field) return;
  const attempt = () => {
    if (!field.isConnected) return;
    if (document.querySelector('[data-slot="dropdown-menu-content"]')) {
      requestAnimationFrame(attempt);
      return;
    }
    field.focus();
  };
  attempt();
}

/** The card's status word: a glyph and the label the hook wrote. Only a running one turns. */
function StatusWord({ state, label }: { state: StateWord; label: string }) {
  const Icon = STATE_ICON[state];
  return (
    <Badge
      variant="outline"
      className={cn(
        "max-w-full",
        state === "failed" && "text-destructive",
        state === "done" && "text-success",
      )}
    >
      {Icon && (
        <Icon
          aria-hidden
          data-live={state === "running" ? "" : undefined}
          className="data-[live]:animate-spin"
        />
      )}
      {label}
    </Badge>
  );
}

export function ThreadsColumn() {
  const threads = useThreads();

  return (
    <div
      className="tv flex min-h-0 min-w-0 flex-1 flex-col"
      role="region"
      aria-label={threads.label}
      data-testid="threads-column"
    >
      {/* The head the design opens the column with: the word, the total, and the way to
          start another. The route to a second Thread must stay on the column once there is
          a first, and not only inside the empty state. */}
      <header className="flex h-11 flex-none items-center gap-3 border-b pr-4 pl-3.5">
        <span className="text-xs font-medium text-foreground" data-testid="threads-heading">
          {threads.label}
        </span>
        <Badge variant="secondary" title={threads.totalWhy}>
          {String(threads.total)}
        </Badge>
        <span className="ml-auto">
          <Button
            variant="ghost"
            size="icon-sm"
            data-testid="threads-new"
            aria-label={threads.newThread}
            title={threads.newThreadWhy}
            onClick={threads.onNewThread}
          >
            <Plus aria-hidden />
          </Button>
        </span>
      </header>

      {(threads.filtering || threads.storedCount > 0) && (
        <div className="flex min-w-0 items-center gap-2 px-3 py-1.5">
          {threads.filtering ? (
            <>
              <Input
                className="h-7 min-w-0 flex-1"
                data-testid="threads-filter"
                value={threads.filter}
                onChange={(event) => threads.onFilterChange(event.target.value)}
                placeholder={threads.filterPlaceholder}
                aria-label={threads.filterLabel}
                spellCheck={false}
                autoComplete="off"
              />
              {threads.filterCount && (
                <span className="text-xs tabular-nums text-muted-foreground" data-testid="threads-filter-count">
                  {threads.filterCount}
                </span>
              )}
              {threads.filterCount && (
                <Button
                  variant="ghost"
                  size="xs"
                  data-testid="threads-filter-clear"
                  title={threads.clearWhy}
                  onClick={threads.onClear}
                >
                  Clear
                </Button>
              )}
            </>
          ) : (
            <div className="min-h-0 min-w-0 flex-1" />
          )}
          {threads.storedCount > 0 &&
            (threads.clearing ? (
              <>
                <span className="text-xs text-foreground">{threads.clearHistoryConfirm}</span>
                <Button
                  variant="ghost"
                  size="xs"
                  data-testid="threads-forget-all-confirm"
                  onClick={threads.onClearHistoryConfirm}
                >
                  {threads.clearHistoryDo}
                </Button>
                <Button variant="ghost" size="xs" onClick={threads.onClearHistoryCancel}>
                  {threads.clearHistoryCancel}
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="xs"
                data-testid="threads-forget-all"
                title={threads.clearHistoryWhy}
                onClick={threads.onClearHistory}
              >
                {threads.clearHistory}
              </Button>
            ))}
        </div>
      )}

      {/* An empty Threads column is centred with air around it. The three states stay
          three (a project that has run nothing, a read that has not come back, and a read
          that failed are different claims); what is borrowed from the design is the
          geometry. */}
      {threads.emptyKind === "pending" && (
        <div data-testid="threads-empty" className="flex justify-center py-6">
          <Empty absent="Reading the Threads this project has run." route={threads.emptyRoute} />
        </div>
      )}
      {threads.emptyKind === "failed" && (
        <div data-testid="threads-empty" className="flex justify-center py-6">
          <Empty
            absent="The Threads this project has run could not be read, so this empty list is no count of them."
            route={threads.emptyRoute}
          />
        </div>
      )}
      {threads.emptyKind === "loaded" && (
        <div data-testid="threads-empty" className="flex justify-center py-6">
          <Empty absent="No agent Threads yet." route={threads.emptyRoute} />
        </div>
      )}
      {threads.noMatchQuery !== null && (
        <div data-testid="threads-nomatch" className="flex justify-center py-6">
          <Empty absent={`No Thread matches ${threads.noMatchQuery}.`} route={threads.noMatchRoute} />
        </div>
      )}

      {/* The list scrolls, is inset on every side, and separates its cards. The container
          carries the inset and the rows carry none. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto p-4">
        {threads.groups.map((group) => (
          <section key={group.id} className="flex min-w-0 flex-col gap-3">
            <div className="flex min-w-0 items-center gap-2">
              {/* A heading rather than a styled span, because the rotor is how a
                  VoiceOver user finds where they are in a long list. Level two: this is a
                  region inside the surface and not the top of the window. */}
              <span
                className="text-xs font-medium tabular-nums text-muted-foreground"
                data-testid={`threads-group-${group.id}`}
                role="heading"
                aria-level={2}
              >
                {group.heading}
              </span>
              {/* Decisions, beside the Thread count and never replacing it. This heading
                  counts Threads, so one Thread holding three requests would otherwise have
                  the column understating the only number in this product with a clock on
                  it; replacing the count would trade one wrong number for another. */}
              {group.decisions && (
                <Badge variant="outline" data-testid="threads-decisions" title={group.decisions.why}>
                  {group.decisions.label}
                </Badge>
              )}
            </div>
            {group.cards.map((card) => (
              <div
                key={card.id}
                data-threads-card={card.id}
                data-testid="threads-card"
                // Middle button opens without focus, which is what the design's "in the
                // background" means for a column standing beside the well. On
                // `pointerdown` because a middle press produces no `click` in every
                // browser, and `auxclick` is not what a `<div>` is given by React here.
                onPointerDown={(event) => {
                  if (event.button !== 1) return;
                  event.preventDefault();
                  card.onOpenBackground();
                }}
                onClick={card.onOpen}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  card.onOpen();
                }}
              >
                <Card
                  size="sm"
                  // Focusable, so the keyboard can be handed back to the card after a
                  // rename. Never `disabled`: a card is a Thread that exists.
                  tabIndex={0}
                  aria-selected={card.card === "selected" ? true : undefined}
                  data-live={card.card === "running" ? "" : undefined}
                  className={cn(
                    "min-h-[88px] cursor-pointer gap-2 px-3 py-3 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    CARD_EDGE[card.card as Exclude<CardState, "disabled">],
                  )}
                >
                  {/* It wraps, so a long state takes a line of its own and not the Thread's name. */}
                  <div className="flex min-w-0 flex-wrap items-start gap-2">
                    {/* The avatar, in the Role's colour; the name below says which Role.
                        Ruling R5: drawn only where the Thread's record has a glyph, so nothing here says what an agent is
                        for unless somebody said it. */}
                    {card.role.icon !== null && <RoleTile role={card.role.icon} colour={card.role.colour} />}
                    <div className="flex min-w-0 flex-1 basis-16 flex-col">
                      {card.renaming === null ? (
                        <span
                          className="min-w-0 overflow-hidden text-sm font-semibold text-ellipsis whitespace-nowrap"
                          data-testid="threads-title"
                          title={card.title}
                        >
                          {card.title}
                        </span>
                      ) : (
                        <Input
                          className="h-7"
                          data-testid="threads-rename-input"
                          ref={focusOnceTheMenuIsGone}
                          value={card.renaming}
                          aria-label={card.renameLabel}
                          spellCheck={false}
                          onChange={(event) => card.onRenameChange(event.target.value)}
                          onClick={(event) => event.stopPropagation()}
                          onBlur={(event) => {
                            // The menu that opened this field hands focus to its own row and
                            // then back to its trigger as it closes, which blurs the field
                            // a moment after it appeared. That is not the reader leaving
                            // it, so it keeps focus instead of committing a name nobody typed.
                            const next = event.relatedTarget;
                            if (
                              next instanceof HTMLElement &&
                              next.closest('[data-slot="dropdown-menu-content"], [data-slot="row-menu-trigger"]')
                            ) {
                              event.currentTarget.focus();
                              return;
                            }
                            card.onRenameCommit();
                          }}
                          onKeyDown={(event) => {
                            // The column's own keys must not fire while a name is typed:
                            // this is a text field inside a list that answers keys.
                            event.stopPropagation();
                            if (event.key === "Enter") {
                              event.preventDefault();
                              card.onRenameSubmit();
                            }
                            if (event.key === "Escape") {
                              event.preventDefault();
                              card.onRenameAbandon();
                            }
                          }}
                        />
                      )}
                      <span
                        className="min-w-0 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground"
                        data-testid="threads-who"
                        title={card.whereTitle}
                      >
                        {/* The role's own name, and only where one is known. R5: an empty
                            role label is a claim, so a Thread nobody launched from a Task
                            with a role draws no role word at all rather than a grey
                            `Custom` that would be Tervin answering for somebody. */}
                        {card.role.name && (
                          <span data-testid="threads-role">{card.role.name}</span>
                        )}
                        {card.role.name && " · "}
                        {card.who}
                        {card.where && " · "}
                        {card.where && <span className="font-mono">{card.where}</span>}
                      </span>
                    </div>
                    <div className="ml-auto flex flex-none items-start gap-2">
                      {/* The state, at the head of the card beside the name: a column of six
                          Threads is read by scanning one edge. The word is always drawn. The
                          observed suffix stays on the state, where the five surfaces that
                          draw it agree character for character, and `useThreads` composes it:
                          a marker built at a call site is one a call site can leave off. */}
                      <span data-testid="threads-state" title={card.gate.why} className="flex-none">
                        <StatusWord state={card.pill.state} label={card.pill.label} />
                      </span>
                      {/* The press that opens the menu must not also open the Thread: a
                          card is pressable and the menu is inside it, so without this the
                          act of asking what the actions are would perform one of them. */}
                      <span
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => event.stopPropagation()}
                      >
                        <RowMenu items={card.kebab} disabledReason={card.kebabReason} footer={card.kebabNote} />
                      </span>
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {/* Whether an answer here would actually stop anything, as a word on
                        every card with something in flight rather than only on the ones
                        where the answer is no: a marker that appears only in the bad case
                        is one a reader has to know the absence of. A finished Thread has
                        nothing to stop, and draws no word. */}
                    {card.gate.word && (
                      <span
                        className={cn(
                          "text-xs",
                          card.gate.enforceable ? "text-success" : "text-muted-foreground",
                        )}
                        data-testid="threads-gate"
                        data-enforceable={card.gate.enforceable ? "true" : "false"}
                        title={card.gate.why}
                      >
                        {card.gate.word}
                      </span>
                    )}
                    {card.deadline && (
                      <span className="text-xs" data-testid="threads-deadline" title={card.deadline.why}>
                        {card.deadline.word}
                      </span>
                    )}
                    {card.providerGated && (
                      <Badge variant="outline" title={card.providerGated}>
                        provider-gated
                      </Badge>
                    )}
                  </div>

                  {card.action && (
                    <span
                      className="min-w-0 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground"
                      data-testid={card.interrupted ? "threads-interrupted" : "threads-action"}
                      title={card.actionWhy ?? undefined}
                    >
                      {card.action}
                    </span>
                  )}

                  {card.forkedFrom && (
                    <span className="min-w-0 truncate text-xs text-muted-foreground" data-testid="threads-forked-from">
                      {card.forkedFrom}
                    </span>
                  )}

                  {/* The shape, then the elapsed time pushed right, then one figure. */}
                  <div className="flex min-w-0 items-center gap-3">
                    {/* Drawn only where the runtime reported more than one reading, and in
                        the state's own colour rather than a fixed accent.

                        The `<svg>` is written here rather than composed from `Sparkline`
                        because its horizontal axis is elapsed time, which that component
                        cannot draw; see `tokenline.ts`, which is the design's own
                        arithmetic with one term changed and a test binding the two. */}
                    {card.line && (
                      <span data-testid="threads-sparkline" title={card.lineWhy}>
                        <svg
                          className="block flex-none opacity-60"
                          width={SPARK_W}
                          height={SPARK_H}
                          viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
                          // The shape carries nothing a reader could not get from the
                          // figure beside it, and announcing a path is twelve unnamed
                          // coordinates.
                          aria-hidden="true"
                          focusable="false"
                        >
                          <path
                            d={card.line.d}
                            fill="none"
                            stroke={card.stateColour}
                            strokeWidth={1.3}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                        </svg>
                      </span>
                    )}
                    {/* The design's own sentence for a runtime that reported nothing, said
                        by the component that owns it so the column and the top bar cannot
                        word it differently. Only where *nothing* arrived: a single reading
                        is tokens reported and too few to draw, and calling that "no tokens
                        reported" would be false. */}
                    {!card.tokensReported && (
                      <span data-testid="threads-no-tokens">
                        <Sparkline
                          series={null}
                          width={SPARK_W}
                          height={SPARK_H}
                          colour={card.stateColour}
                        />
                      </span>
                    )}
                    {card.elapsed && (
                      <span
                        className="ml-auto flex-none font-mono text-xs tabular-nums text-foreground"
                        data-testid="threads-elapsed"
                      >
                        {card.elapsed}
                      </span>
                    )}
                    {/* One figure: the rate where a runtime reported one, the price where
                        it reported that instead, and the absence in words where it reported
                        neither. The testid follows which of the two it is, so a test asking
                        whether a rate was drawn still gets a straight answer. */}
                    <span
                      className={cn(
                        "flex-none font-mono text-xs tabular-nums text-muted-foreground",
                        !card.elapsed && "ml-auto",
                      )}
                      data-testid={`threads-${card.figure.kind}`}
                      title={card.figure.why}
                    >
                      {card.figure.text}
                    </span>
                  </div>

                  {card.killing && (
                    <CardQuestion
                      {...card.killing}
                      testId="threads-kill-confirm"
                      onConfirm={card.onKillConfirm}
                      onCancel={card.onKillCancel}
                    />
                  )}
                  {card.forking && (
                    <CardQuestion
                      {...card.forking}
                      testId="threads-fork-confirm"
                      onConfirm={card.onForkConfirm}
                      onCancel={card.onForkCancel}
                    />
                  )}
                  {card.shortening && (
                    <CardQuestion
                      {...card.shortening}
                      testId="threads-shorten-confirm"
                      onConfirm={card.onShortenConfirm}
                      onCancel={card.onShortenCancel}
                    />
                  )}
                </Card>
              </div>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

/** A question a menu row opened on its card, answered there: ending a Thread, forking it, or shortening it. */
function CardQuestion(props: {
  ask: string;
  confirm: string;
  cancel: string;
  testId: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    // The card is pressable and this is inside it, so an answer must not also open the Thread.
    <div
      className="flex min-w-0 items-center gap-2"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <span className="min-h-0 min-w-0 flex-1 text-xs text-foreground">{props.ask}</span>
      <Button variant="ghost" size="xs" data-testid={props.testId} onClick={props.onConfirm}>
        {props.confirm}
      </Button>
      <Button variant="ghost" size="xs" onClick={props.onCancel}>
        {props.cancel}
      </Button>
    </div>
  );
}
