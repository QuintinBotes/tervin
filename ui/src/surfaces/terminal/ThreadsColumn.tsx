/**
 * The Threads column: one Glow `Card` per agent, grouped by what it is doing.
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

import { Button } from "../../design/glow/Button";
import { Card, type CardState } from "../../design/glow/Card";
import { Empty } from "../../design/glow/Empty";
import { Kebab } from "../../design/glow/Kebab";
import { Pill } from "../../design/glow/Pill";
import { Sparkline } from "../../design/glow/Sparkline";
import { RoleIcon } from "../../design/glow/icons";
import { useThreads } from "./useThreads";

/**
 * The card's sparkline box, in pixels.
 *
 * 60 by 18: the Glow stat chip's width with two pixels off its height, because this one
 * sits in a card's meta line rather than beside a number of its own. An `<svg>`'s width and
 * height are attributes on the element, so a component drawing a path has to be told the
 * box it draws into.
 */
const SPARK_W = 60;
const SPARK_H = 18;

export function ThreadsColumn() {
  const threads = useThreads();

  return (
    <div
      className="col grow"
      role="region"
      aria-label={threads.label}
      data-testid="threads-column"
      style={{ minWidth: 0, minHeight: 0, gap: "var(--sp-2)" }}
    >
      {(threads.filtering || threads.storedCount > 0) && (
        <div className="row" style={{ gap: "var(--dc-2)", padding: "var(--sp-2) var(--sp-3)" }}>
          {threads.filtering ? (
            <>
              <input
                className="glow-field grow"
                data-testid="threads-filter"
                value={threads.filter}
                onChange={(event) => threads.onFilterChange(event.target.value)}
                placeholder={threads.filterPlaceholder}
                aria-label={threads.filterLabel}
                spellCheck={false}
                autoComplete="off"
                style={{ minWidth: 0, height: "var(--h-28)" }}
              />
              {threads.filterCount && (
                <span className="meta tabular" data-testid="threads-filter-count">
                  {threads.filterCount}
                </span>
              )}
              {threads.filterCount && (
                <Button
                  variant="ghost"
                  size="band"
                  testId="threads-filter-clear"
                  title={threads.clearWhy}
                  onClick={threads.onClear}
                >
                  Clear
                </Button>
              )}
            </>
          ) : (
            <div className="grow" />
          )}
          {threads.storedCount > 0 &&
            (threads.clearing ? (
              <>
                <span className="meta tone-amber">{threads.clearHistoryConfirm}</span>
                <Button
                  variant="ghost"
                  size="band"
                  testId="threads-forget-all-confirm"
                  onClick={threads.onClearHistoryConfirm}
                >
                  {threads.clearHistoryDo}
                </Button>
                <Button variant="ghost" size="band" onClick={threads.onClearHistoryCancel}>
                  {threads.clearHistoryCancel}
                </Button>
              </>
            ) : (
              <Button
                variant="ghost"
                size="band"
                testId="threads-forget-all"
                title={threads.clearHistoryWhy}
                onClick={threads.onClearHistory}
              >
                {threads.clearHistory}
              </Button>
            ))}
        </div>
      )}

      {threads.emptyKind === "pending" && (
        <div data-testid="threads-empty">
          <Empty absent="Reading the Threads this project has run." route={threads.emptyRoute} />
        </div>
      )}
      {threads.emptyKind === "failed" && (
        <div data-testid="threads-empty">
          <Empty
            absent="The Threads this project has run could not be read, so this empty list is no count of them."
            route={threads.emptyRoute}
          />
        </div>
      )}
      {threads.emptyKind === "loaded" && (
        <div data-testid="threads-empty">
          <Empty absent="No agent Threads yet." route={threads.emptyRoute} />
        </div>
      )}
      {threads.noMatchQuery !== null && (
        <div data-testid="threads-nomatch">
          <Empty absent={`No Thread matches ${threads.noMatchQuery}.`} route={threads.noMatchRoute} />
        </div>
      )}

      <div className="col grow" style={{ overflow: "auto", minHeight: 0, gap: "var(--sp-2)" }}>
        {threads.groups.map((group) => (
          <section key={group.id} className="col" style={{ gap: "var(--sp-2)" }}>
            <div className="row" style={{ gap: "var(--dc-2)", padding: "0 var(--sp-3)" }}>
              {/* A heading rather than a styled span, because the rotor is how a
                  VoiceOver user finds where they are in a long list. Level two: this is a
                  region inside the surface and not the top of the window. */}
              <span
                className="label tabular"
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
                <span
                  className="chip tone-amber"
                  data-testid="threads-decisions"
                  title={group.decisions.why}
                >
                  {group.decisions.label}
                </span>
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
                  // Never `disabled`: a card is a Thread that exists, and the four other
                  // states are the whole of what one can be. The union's disabled arm
                  // requires a reason, which is what makes that unreachable here rather
                  // than merely unused.
                  {...({ state: card.card } as { state: Exclude<CardState, "disabled"> })}
                >
                  <div className="row" style={{ gap: "var(--dc-2)", alignItems: "flex-start" }}>
                    {/* The avatar, in the role's own colour. `custom` for every Thread
                        until phase 3 gives one a role: the hook says why. */}
                    <RoleIcon role={card.role} />
                    <div className="col grow" style={{ minWidth: 0, gap: "var(--sp-0)" }}>
                      {card.renaming === null ? (
                        <span className="truncate" data-testid="threads-title" title={card.title}>
                          {card.title}
                        </span>
                      ) : (
                        <input
                          className="glow-field"
                          data-testid="threads-rename-input"
                          autoFocus
                          value={card.renaming}
                          aria-label={card.renameLabel}
                          spellCheck={false}
                          style={{ height: "var(--h-28)" }}
                          onChange={(event) => card.onRenameChange(event.target.value)}
                          onClick={(event) => event.stopPropagation()}
                          onBlur={card.onRenameCommit}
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
                        className="meta dim truncate"
                        data-testid="threads-who"
                        title={card.whereTitle}
                      >
                        {card.who}
                        {card.where && " · "}
                        {card.where && <span className="mono">{card.where}</span>}
                      </span>
                    </div>
                    {/* The press that opens the menu must not also open the Thread: a
                        card is pressable and the kebab is inside it, so without this the
                        act of asking what the actions are would perform one of them. */}
                    <span
                      onClick={(event) => event.stopPropagation()}
                      onKeyDown={(event) => event.stopPropagation()}
                    >
                      <Kebab items={card.kebab} disabledReason={card.kebabReason} />
                    </span>
                  </div>

                  <div className="row" style={{ gap: "var(--dc-2)", flexWrap: "wrap", alignItems: "center" }}>
                    {/* The word is always drawn and the colour only reinforces it. The
                        observed suffix stays on the state, where the five surfaces that
                        draw it agree character for character, and `useThreads` is what
                        composes it: a marker built at a call site is one a call site can
                        leave off. */}
                    <span data-testid="threads-state" title={card.gate.why}>
                      <Pill state={card.pill.state} label={card.pill.label} />
                    </span>
                    {/* Whether an answer here would actually stop anything, as a word on
                        every card rather than only on the ones where the answer is no: a
                        marker that appears only in the bad case is one a reader has to
                        know the absence of. */}
                    <span
                      className={`meta ${card.gate.enforceable ? "tone-green" : "tone-teal"}`}
                      data-testid="threads-gate"
                      title={card.gate.why}
                    >
                      {card.gate.word}
                    </span>
                    {card.deadline && (
                      <span
                        className="meta tone-amber"
                        data-testid="threads-deadline"
                        title={card.deadline.why}
                      >
                        {card.deadline.word}
                      </span>
                    )}
                    {card.providerGated && (
                      <span className="chip meta" title={card.providerGated}>
                        provider-gated
                      </span>
                    )}
                  </div>

                  {card.action && (
                    <span
                      className="meta truncate"
                      data-testid={card.interrupted ? "threads-interrupted" : "threads-action"}
                      title={card.actionWhy ?? undefined}
                    >
                      {card.action}
                    </span>
                  )}

                  <div className="row" style={{ gap: "var(--dc-2)", alignItems: "center", flexWrap: "wrap" }}>
                    {/* Drawn only where the runtime reported tokens. The absence is the
                        claim: a flat line would say it reported zero. */}
                    {card.sparkline && (
                      <span data-testid="threads-sparkline">
                        <Sparkline
                          series={card.sparkline}
                          width={SPARK_W}
                          height={SPARK_H}
                          colour="var(--tervin-accent)"
                        />
                      </span>
                    )}
                    {card.elapsed && (
                      <span className="mono meta dim tabular" data-testid="threads-elapsed">
                        {card.elapsed}
                      </span>
                    )}
                    {card.rate && (
                      <span
                        className="mono meta dim tabular"
                        data-testid="threads-rate"
                        title={card.rateWhy}
                      >
                        {card.rate}
                      </span>
                    )}
                    <span
                      className="mono meta tabular"
                      data-testid="threads-cost"
                      title={card.costWhy}
                    >
                      {card.cost ?? "not reported"}
                    </span>
                  </div>

                  {card.killing && (
                    <div className="row" style={{ gap: "var(--dc-2)", alignItems: "center" }}>
                      <span className="meta tone-amber grow">{card.killing.ask}</span>
                      <Button
                        variant="ghost"
                        size="band"
                        testId="threads-kill-confirm"
                        onClick={card.onKillConfirm}
                      >
                        {card.killing.confirm}
                      </Button>
                      <Button variant="ghost" size="band" onClick={card.onKillCancel}>
                        {card.killing.cancel}
                      </Button>
                    </div>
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
