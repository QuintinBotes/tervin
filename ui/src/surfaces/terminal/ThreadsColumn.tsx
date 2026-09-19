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
import { Chip } from "../../design/glow/Chip";
import { Empty } from "../../design/glow/Empty";
import { Kebab } from "../../design/glow/Kebab";
import { Pill } from "../../design/glow/Pill";
import { Sparkline } from "../../design/glow/Sparkline";
import { IconPlus, RoleTile } from "../../design/glow/icons";
import { SPARK_H, SPARK_W, useThreads } from "./useThreads";
import "./terminal.css";

export function ThreadsColumn() {
  const threads = useThreads();

  return (
    <div
      className="col grow"
      role="region"
      aria-label={threads.label}
      data-testid="threads-column"
      style={{ minWidth: 0, minHeight: 0 }}
    >
      {/* The head the design opens the column with (`Tervin.dc.html:167-171`): the word,
          the total, and the way to start another. The column had none of the three — the
          name existed only as this region's `aria-label`, the count existed only per
          group, and `thread.new` was drawn **only** inside the empty state, so the route
          to a second Thread vanished from the column the moment there was a first. */}
      <header className="row threads-head">
        <span className="label" data-testid="threads-heading">
          {threads.label}
        </span>
        <Chip kind="count" label={String(threads.total)} title={threads.totalWhy} />
        <span style={{ marginLeft: "auto" }}>
          <Button
            variant="ghost"
            size="band"
            testId="threads-new"
            label={threads.newThread}
            title={threads.newThreadWhy}
            onClick={threads.onNewThread}
          >
            <IconPlus />
          </Button>
        </span>
      </header>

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

      {/* The design centres an empty Threads column and gives it 48px of air
          (`Tervin.dc.html:189`); ours stacked its sentence at the top left of a 280px
          column, which at any real window height is a line of text marooned above an
          expanse of nothing. Photographed at 1440x900 it was the emptiest thing on the
          surface.

          The class is here and not on `Empty` itself: that component is drawn by every
          surface in the product, and a Threads-column reading of how an absence should sit
          is not a reason to move all of them. The same argument the `Pill` register made.

          The *three* states stay three — a project that has run nothing, a read that has
          not come back, and a read that failed are different claims and the design's single
          prototype state collapses them. What is borrowed here is the geometry. */}
      {threads.emptyKind === "pending" && (
        <div data-testid="threads-empty" className="threads-empty">
          <Empty absent="Reading the Threads this project has run." route={threads.emptyRoute} />
        </div>
      )}
      {threads.emptyKind === "failed" && (
        <div data-testid="threads-empty" className="threads-empty">
          <Empty
            absent="The Threads this project has run could not be read, so this empty list is no count of them."
            route={threads.emptyRoute}
          />
        </div>
      )}
      {threads.emptyKind === "loaded" && (
        <div data-testid="threads-empty" className="threads-empty">
          <Empty absent="No agent Threads yet." route={threads.emptyRoute} />
        </div>
      )}
      {threads.noMatchQuery !== null && (
        <div data-testid="threads-nomatch" className="threads-empty">
          <Empty absent={`No Thread matches ${threads.noMatchQuery}.`} route={threads.noMatchRoute} />
        </div>
      )}

      {/* The inset and the 8px separation are `terminal.css`'s `.threads-list`, which is
          the design's line 172. The group headings used to carry an inset of their own and
          the cards none, so the two disagreed with each other as well as with the design;
          the container carries it now and the rows carry nothing. */}
      <div className="col grow threads-list" style={{ overflow: "auto", minHeight: 0 }}>
        {threads.groups.map((group) => (
          <section key={group.id} className="col">
            <div className="row" style={{ gap: "var(--dc-2)" }}>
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
                className="threads-card"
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
                    {/* The avatar, in the role's own colour where a role is known and in
                        the neutral fifth where none is. Ruling R5 is about the *word*: the
                        name below is drawn only where a Thread carries a role, so nothing
                        here says what an agent is for unless somebody said it.

                        The tile rather than the bare glyph, which is `Tervin.dc.html:176`:
                        24 square at a 7px corner, filled with the role's colour, the glyph
                        punched out of it. One Glow component and not a call-site style,
                        because the design draws the same tile on the Block header and on
                        the mention row. */}
                    <RoleTile role={card.role.icon} />
                    <div className="col grow" style={{ minWidth: 0, gap: "var(--sp-0)" }}>
                      {card.renaming === null ? (
                        <span
                          className="truncate threads-title"
                          data-testid="threads-title"
                          title={card.title}
                        >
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
                        {card.where && <span className="mono">{card.where}</span>}
                      </span>
                    </div>
                    {/* The state, at the head of the card beside the name, which is where
                        `Tervin.dc.html` line 178 puts it: a column of six Threads is read
                        by scanning one edge, and the state was on the second row under a
                        name, so the edge said nothing. The word is always drawn and the
                        colour only reinforces it. The observed suffix stays on the state,
                        where the five surfaces that draw it agree character for character,
                        and `useThreads` is what composes it: a marker built at a call site
                        is one a call site can leave off. */}
                    <span
                      data-testid="threads-state"
                      title={card.gate.why}
                      style={{ marginLeft: "auto", flex: "none" }}
                    >
                      {/* The machine register, `Tervin.dc.html:178`: the chrome's mono at
                          10.5 uppercase and tracked, with no fill under it. Not a change to
                          the component — its default is the component sheet's and the
                          Board's card, which the design sets in the interface face at 11.5
                          with the tint. The design has two pills and this column draws the
                          second one. */}
                      <Pill
                        state={card.pill.state}
                        label={card.pill.label}
                        register="machine"
                      />
                    </span>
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

                  {/* The design's line 181: the shape, then the elapsed time pushed right,
                      then one figure. Three elements where this row drew four. */}
                  <div className="row" style={{ gap: "var(--sp-3)", alignItems: "center" }}>
                    {/* Drawn only where the runtime reported more than one reading, and in
                        the state's own colour rather than in the accent, which is the same
                        defect `terminal-change-list` finding 1 names one level down: a
                        running Thread's own line was violet.

                        The `<svg>` is written here rather than composed from Glow's
                        `Sparkline` because its horizontal axis is elapsed time, which that
                        component cannot draw — see `tokenline.ts`, which is the design's
                        own arithmetic with one term changed and a test binding the two. */}
                    {card.line && (
                      <span data-testid="threads-sparkline" title={card.lineWhy}>
                        <svg
                          className="threads-spark"
                          width={SPARK_W}
                          height={SPARK_H}
                          viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
                          // The shape carries nothing a reader could not get from the
                          // figure beside it, and announcing a path is twelve unnamed
                          // coordinates. `Sparkline` makes the same call for the same
                          // reason; the sentence above it is what a reader is given.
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
                    {/* The design's own sentence for a runtime that reported nothing
                        (`Tervin.dc.html:183`), said by the component that owns it so the
                        column and the top bar cannot word it differently. Only where
                        *nothing* arrived: a single reading is tokens reported and too few
                        to draw, and calling that "no tokens reported" would be false. */}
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
                        className="mono meta tabular threads-elapsed"
                        data-testid="threads-elapsed"
                        style={{ marginLeft: "auto", flex: "none" }}
                      >
                        {card.elapsed}
                      </span>
                    )}
                    {/* One figure, the design's `th.rate` at `:584`: the rate where a
                        runtime reported one, the price where it reported that instead, and
                        the absence in words where it reported neither. The testid follows
                        which of the two it is, so a test asking whether a rate was drawn
                        still gets a straight answer. */}
                    <span
                      className="mono meta tabular"
                      data-testid={`threads-${card.figure.kind}`}
                      title={card.figure.why}
                      style={{ flex: "none", ...(card.elapsed ? {} : { marginLeft: "auto" }) }}
                    >
                      {card.figure.text}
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
