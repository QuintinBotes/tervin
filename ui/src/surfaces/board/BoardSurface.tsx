/**
 * Board: the stats strip, three columns of cards, and what this tree does not draw.
 *
 * The view and its pointer reader. Every count, every word on a card and every absence comes from
 * `useBoard()`, which is the rule the surfaces phase 2c re-composed are built to. The two
 * exceptions are the empty states' own sentences, which stay literal in the markup because
 * `components/empty.dom.test.tsx` builds the product's census by reading them out of the
 * sources: a sentence behind a hook property is one that census cannot see.
 *
 * ```
 *   header    board · Board · one line
 *   strip     three stat chips, flex-wrapped
 *   columns   Backlog · In progress · Review and approval, each with its refused foot
 *   absences  what the design draws here that this tree does not
 * ```
 *
 * The pointer gesture lives in `lib/boarddrag.ts`, whose module comment explains why
 * HTML5 dragover never reaches this window. Its readers use separate card and column
 * attributes, because resolving both levels with one query selects the ancestor first.
 *
 * **Column widths flex between the design's two figures rather than branching on a
 * breakpoint.** The design asks for 340px at Standard and 300px at Compact, and nothing in
 * `ui/src` reads a breakpoint, and `docs/DESIGN.md` says so where the table is. A basis of 340
 * with a floor of 300 lands on both numbers at both widths without a second layout to keep
 * in step with the first.
 */

import { LaunchModal } from "../../components/LaunchModal";
import { lazy, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { useWorkspace, type BoardView as BoardShows } from "../../lib/store";
import { t } from "../../lib/strings";
import { Bar } from "../../design/glow/Bar";
import { Button } from "../../design/glow/Button";
import { Card } from "../../design/glow/Card";
import { Chip } from "../../design/glow/Chip";
import { Empty } from "../../design/glow/Empty";
import { Kebab } from "../../design/glow/Kebab";
import { Modal } from "../../design/glow/Modal";
import { Panel } from "../../design/glow/Panel";
import { Pill } from "../../design/glow/Pill";
import { StatChip } from "../../design/glow/StatChip";
import { IconAgents, IconSpecs, IconWarning } from "../../design/glow/icons";
import { beginBoardDrag, type BoardDragTarget } from "../../lib/boarddrag";
import { COLUMNS } from "../../lib/board";
import { useBoard, type BoardCardView, type BoardColumnView, type BoardStat, type BoardView } from "./useBoard";

/**
 * The design's column width, as a basis and a floor rather than a breakpoint.
 *
 * 340 is Standard and 300 is Compact, and both are the design's own numbers. Written here
 * rather than in a stylesheet because they are this surface's only two dimensions and the
 * argument for them is the paragraph above; `--sp-*` carries everything else.
 */
const COLUMN_BASIS = "340px";
const COLUMN_FLOOR = "300px";

/**
 * The glyph in a stat chip's disc, chosen here because the mockup leaves its own a slot.
 *
 * `Tervin.dc.html` line 119 draws `<path d="{{ s.icon }}">` and the file carries no table
 * behind that name, so the three glyphs are this surface's choice out of the set
 * `design/glow/icons.tsx` already holds: what is being counted, said once in a picture
 * beside the same fact in words. 18px is the size the design draws them at.
 */
function StatGlyph({ glyph }: { glyph: BoardStat["glyph"] }) {
  if (glyph === "agents") return <IconAgents size={18} />;
  if (glyph === "specs") return <IconSpecs size={18} />;
  return <IconWarning size={18} />;
}

function BoardTaskCard({ card, menuDismissal, onLaunch }: { card: BoardCardView; menuDismissal: number; onLaunch: () => void }) {
  return (
    <div
      data-testid={`board-card-${card.id}`}
      className="board-card"
      data-task-id={card.id}
      data-task-status={card.status}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
        // A focused card owns this chord; an input or a menu within it does not.
        if (!(event.target instanceof Element) || !event.target.classList.contains("glow-card")) return;
        event.preventDefault();
        event.stopPropagation();
        onLaunch();
      }}
    >
      <Card>
        <div className="row" style={{ gap: "var(--sp-3)", minWidth: 0 }}>
          {/* The key, in the chrome's mono at the tag rung. `kind="key"` is the design's
              own `AUTH-101` pill, which update 3 puts beside the title. */}
          <Chip kind="key" label={card.key} />
          <span className="truncate grow" style={{ fontWeight: 600 }}>
            {card.title}
          </span>
          {/* The card's actions. `Card.onKebab` draws a trigger and nothing to open, so the
              menu is the Glow `Kebab` inside the card: Escape, the roving tabindex, the
              `role="menu"` promise and the refused row's reason are all its, and a second
              implementation of them here is what the library exists to prevent. The
              trigger's name is the mockup's. */}
          <Kebab
            dismissRequest={menuDismissal}
            items={card.kebab}
            disabledReason={card.kebabReason}
            triggerLabel="Task actions"
          />
        </div>

        {/* The design's 12px `--ink2` at line 137, not the metadata rung's muted: this is
            the two-line body of every card on the board and `.meta` made all of it a grey
            meant for a timestamp. `glow.css` clamps it to two lines, which the mockup does
            too. */}
        <p className="glow-card-desc">{card.description}</p>

        {/* Decision 8: no criteria, no bar. Guarded here rather than inside `Bar`, which
            draws "no acceptance criteria written" at a zero denominator, which is true and not
            worth repeating under every card on the board. */}
        {card.criteria.written > 0 && (
          <div className="col" style={{ gap: "var(--sp-0)" }}>
            <Bar met={card.criteria.met} written={card.criteria.written} />
          </div>
        )}

        <div className="row" style={{ gap: "var(--sp-3)", flexWrap: "wrap" }}>
          <Pill state={card.pill.state} label={card.pill.label} live={card.pill.live} />
          {/* Dropped entirely where there is nothing to put in it: an empty metadata row
              still takes its gap, and a row of blanks reads as data that failed to load. */}
          {card.meta.length > 0 && (
            <span className="meta tabular" style={{ marginLeft: "auto" }}>
              {card.meta.join("  ")}
            </span>
          )}
        </div>
      </Card>
    </div>
  );
}

function BoardColumn({ column, reason, refusalSpace, menuDismissal, launchCard }: {
  column: BoardColumnView;
  reason: string | null;
  refusalSpace: string | null;
  menuDismissal: number;
  launchCard: BoardView["launchCard"];
}) {
  return (
    <section
      className="col board-column"
      aria-label={column.title}
      data-testid={`board-column-${column.id}`}
      data-column-id={column.id}
      style={{
        flex: `1 1 ${COLUMN_BASIS}`,
        minWidth: COLUMN_FLOOR,
        maxWidth: COLUMN_BASIS,
        gap: "var(--sp-5)",
      }}
    >
      <div className="row board-column-head">
        <h2
          className="truncate"
          data-testid="board-column-title"
          style={{ margin: 0, fontSize: "var(--text-section)", fontWeight: 600 }}
        >
          {column.title}
        </h2>
        {/* The count, as a label rather than a control: a span in the mono face, where the
            two chips that are buttons would put a focus stop in the tab order on a number
            nobody can press. `kind="count"` rather than `key`, because a task key is
            machine vocabulary and a number is not: the tag's uppercase and its 0.06em do
            nothing to `12` and left it a grey dimmer than the name beside it. */}
        <span data-testid="board-column-count">
          <Chip kind="count" label={column.count} />
        </span>
      </div>

      {refusalSpace !== null && (
        <div className="board-drop-refusal-space">
          {/* Reserve the workflow sentence before pickup. The shorter transition refusal
              occupies that same space, so its arrival cannot push a column's cards. */}
          <p className="board-drop-refusal" aria-hidden="true">{refusalSpace}</p>
          {reason !== null && <p className="board-drop-refusal" data-drop-refusal>{reason}</p>}
        </div>
      )}

      {column.cards.map((card) => (
        <BoardTaskCard key={card.id} card={card} menuDismissal={menuDismissal} onLaunch={() => launchCard(card.id, "card")} />
      ))}

      {/* Review now answers the gate a drop created; the other feet keep their reasons.
          The wrapper is what makes the foot full width and dashed: `board.css` holds both,
          and neither belongs on the library's ghost button, which is a control anywhere
          else in the product. */}
      <div className="board-column-add">
        <Button
          variant="ghost"
          onClick={column.add.onPress ?? (() => {})}
          {...(column.add.because ? { disabled: true, disabledReason: column.add.because } : { disabled: false })}
          testId="board-column-add"
        >
          {column.add.label}
        </Button>
      </div>
    </section>
  );
}

function BoardColumns({ board }: { board: BoardView }) {
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  const [targets, setTargets] = useState<readonly BoardDragTarget[]>([]);
  const [menuDismissal, setMenuDismissal] = useState(0);
  // A removal or status refresh invalidates a held card as surely as unmount does. The
  // signature stays stable during visual updates, which must not cancel their own drag.
  const cards = JSON.stringify(board.columns.flatMap((column) => column.cards.map((card) => [card.id, card.status])));
  useLayoutEffect(() => () => cancel.current?.(), [cards]);

  return (
    <div
      ref={root}
      className="row"
      data-testid="board-columns"
      // `flex-start`, which is line 125. Stretched, a short column drew its dashed foot at
      // the bottom of the tallest one, with a column of empty space above it.
      style={{ flex: "none", gap: "var(--sp-7)", alignItems: "flex-start" }}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary || cancel.current) return;
        const target = event.target;
        if (!(target instanceof Element)) return;
        // Card is focusable but its id is on its wrapper. A kebab's glyph is also a valid
        // event target, so excluding only the button itself would still pick up cards.
        if (target.closest("button, a, input, textarea, select, [role=menu], [contenteditable=true]")) return;
        const handle = target.closest<HTMLElement>("[data-task-id]");
        const container = root.current;
        if (!handle || !container?.contains(handle)) return;
        const card = board.columns.flatMap((column) => column.cards).find((entry) => entry.id === handle.dataset.taskId);
        if (!card) return;
        let hot: Element | null = null;
        const clear = () => {
          handle.removeAttribute("data-dragging");
          hot?.removeAttribute("data-drop-hot");
          hot = null;
          cancel.current = null;
          setTargets([]);
        };
        cancel.current = beginBoardDrag({
          origin: event.nativeEvent,
          handle, container, status: card.status,
          refuseColumn: (column) => board.refuseColumn(column, card.status),
          onStart: (answers) => {
            handle.dataset.dragging = "true";
            setTargets(answers);
            // Dismiss sheets through Kebab so it can preserve outside focus and return
            // focus from a closing sheet to its existing trigger.
            setMenuDismissal((version) => version + 1);
          },
          onOver: (answer) => {
            // Pointer-frequency paint stays out of React. Only accepted columns get a
            // live selector; a refusal remains a sentence in the header.
            hot?.removeAttribute("data-drop-hot");
            hot = answer?.reason === null
              ? container.querySelector(`[data-column-id="${answer.column.id}"]`)
              : null;
            hot?.setAttribute("data-drop-hot", "true");
          },
          onDrop: (column) => { clear(); board.dropCard(card.id, column); },
          onRefuse: (answer) => { clear(); board.refuseCard(answer); },
          onCancel: clear,
        });
      }}
    >
      {board.columns.map((column) => (
        <BoardColumn
          key={column.id}
          column={column}
          reason={targets.find((target) => target.column.id === column.id)?.reason ?? null}
          // **This reserves real height at rest and the Board shows a gap for it**, about
          // 114px between every column's head and its first card, photographed at 1440 on
          // 2026-09-20. Reserving it only during a drag was tried and is worse: the space
          // would then *appear* at pointerdown and push the cards out from under the
          // pointer, which is what `pickup_uses_reserved_refusal_space_…` exists to forbid.
          //
          // The fix is to stop it participating in flow at all — `onOver`'s own comment
          // says a refusal "remains a sentence in the header", and an absolutely positioned
          // sentence near the head needs no reservation. Recorded in
          // `docs/superpowers/TODO.md` rather than taken here, because it is a layout
          // change to a surface the design has moved on.
          refusalSpace={board.refuseColumn(COLUMNS[0]!, "in_review")}
          menuDismissal={menuDismissal}
          launchCard={board.launchCard}
        />
      ))}
    </div>
  );
}

/**
 * Specs, which was a surface of its own until spec 048 and is a view of this one.
 *
 * Lazy, as it was: a launch that never opens a spec never fetches it. The component is
 * the Specs surface unchanged, so it reads `spec_list` and the plan gate as it always did.
 */
const SpecsSurface = lazy(() =>
  import("../specs/SpecsSurface").then((m) => ({ default: m.SpecsSurface })),
);

/**
 * Board: the tasks in their columns, or the specs behind them.
 *
 * The switch is two tabs above whichever is showing. Which one is in the store and not in
 * this component, because three routes outside Board open the specs: a plan waiting in
 * the sidebar, the Agents surface's plan link, and the palette.
 */
export function BoardSurface() {
  const view = useWorkspace((s) => s.boardView);
  const show = useWorkspace((s) => s.showBoard);
  return (
    <div className="col grow" style={{ minWidth: 0, minHeight: 0, gap: "var(--sp-4)" }}>
      <Tabs value={view} onValueChange={(next) => show(next as BoardShows)} style={{ flex: "none" }}>
        <TabsList className="tv" aria-label={t("board.view.label")}>
          <TabsTrigger value="tasks">{t("board.view.tasks")}</TabsTrigger>
          <TabsTrigger value="specs">{t("board.view.specs")}</TabsTrigger>
        </TabsList>
      </Tabs>
      {view === "specs" ? <SpecsSurface /> : <BoardTasks />}
    </div>
  );
}

function BoardTasks() {
  const board = useBoard();
  const root = useRef<HTMLDivElement>(null);
  /**
   * The board's own heading, which is where the keyboard lands when the last card goes.
   *
   * `tabIndex={-1}` below is what makes a heading focusable at all. It is a holder rather
   * than a stop, the same arrangement `Modal` gives its card: Tab still walks from here
   * into the first real control rather than stopping on a title.
   */
  const heading = useRef<HTMLHeadingElement>(null);
  /**
   * The control the confirm dialog gives the keyboard back to.
   *
   * **Queried by the card it belongs to, never read off `document.activeElement`.** Reading
   * the active element gave the dialog itself: React runs a child's effects before its
   * parent's, so `Modal` had already focused its own card by the time this ran, and
   * cancelling then returned the keyboard to a node that was being removed, landing it on
   * `document.body` with the Task still there. Naming the element by the card it belongs to
   * does not depend on that ordering at all, which is why it is the whole fix and there is
   * no second one: a layout effect would reach the same outcome by a different route, and
   * two mechanisms for one rule is a mechanism no test can hold on its own.
   *
   * Cleared whenever this surface moves the keyboard itself, below. `Modal` returns focus
   * `MODAL_EXIT_MS` after it closes, which is long after a removal's own focus request has
   * landed, so a stale value here would take the keyboard back off the card this surface
   * had just put it on.
   *
   * State rather than a ref, and that is load-bearing: `Modal` copies `returnFocusTo` into
   * a ref during *its* render, so a value written to a ref after that render is one it
   * never sees. Setting state in a layout effect re-renders before paint, which is early
   * enough for `Modal` to have the element and still before its passive focus effect runs.
   */
  const [cameFrom, setCameFrom] = useState<HTMLElement | null>(null);
  const [launchFrom, setLaunchFrom] = useState<HTMLElement | null>(null);
  const launchId = board.pendingLaunch?.id;
  const launchSource = board.pendingLaunch?.source;
  useEffect(() => {
    if (!launchId) return;
    // A drag returns to its own focusable card: no pointer element owns the gesture.
    // The chord returns there too; the menu returns to its surviving kebab trigger.
    // A partial-start failure can move the card while this dialog remains open, so a
    // refreshed column set also resolves the target against the card's new DOM node.
    const selector = launchSource === "menu" ? ".glow-kebab-trigger" : ".glow-card";
    setLaunchFrom(root.current?.querySelector<HTMLElement>(`[data-testid="board-card-${launchId}"] ${selector}`) ?? null);
  }, [launchId, launchSource, board.columns]);
  const askingAbout = board.pendingDelete?.id ?? null;
  useEffect(() => {
    if (askingAbout === null) return;
    setCameFrom(
      root.current?.querySelector<HTMLElement>(
        `[data-testid="board-card-${askingAbout}"] .glow-kebab-trigger`,
      ) ?? null,
    );
  }, [askingAbout]);

  /**
   * The keyboard, put back on something that still exists after a card has gone.
   *
   * In an effect rather than in the action, because the neighbour is only in the tree once
   * the read that followed the removal has rendered. Two rules beyond that, and both are
   * about a value being trusted after an await:
   *
   * - **Deferred while a dialog owns the keyboard.** An archive finishing behind an open
   *   confirmation moved focus to a card *behind* the modal, where Tab containment does not
   *   stop the other keys. The request is not consumed, so it is applied when the dialog
   *   goes and is re-resolved against the board as it is then.
   * - **Resolved against the cards that actually rendered.** The preferred card may itself
   *   have been removed by a second removal already in flight; a query that returned null
   *   and consumed the request anyway left the keyboard on `document.body` with other cards
   *   on screen. So the fallbacks are walked in order and the request is consumed only once
   *   something has been focused.
   */
  useEffect(() => {
    const wanted = board.focus;
    if (!wanted) return;
    // The dialog has the keyboard and is going to give it back to `cameFrom`. Leaving the
    // request standing is the point: it is applied, and re-resolved, once the dialog goes.
    if (board.pendingDelete !== null || board.pendingLaunch !== null) return;
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(selector) ?? null;
    const target =
      (wanted.kind === "card"
        ? find(`[data-testid="board-card-${wanted.id}"] .glow-kebab-trigger`) ??
          find(`[data-column-id="${wanted.column}"] [data-task-id] .glow-kebab-trigger`) ??
          find("[data-task-id] .glow-kebab-trigger")
        : null) ?? heading.current;
    if (!target) return;
    target.focus();
    // Nothing left for the dialog to return the keyboard to: this surface has just decided
    // where it goes, and `Modal`'s own return fires later.
    setCameFrom(null);
    setLaunchFrom(null);
    board.focusDone();
  }, [board.focus, board.pendingDelete, board.focusDone, board]);

  return (
    <div
      ref={root}
      className="col grow"
      data-testid="board-surface"
      style={{
        gap: "var(--sp-7)",
        // The design's `20px 20px 24px` at line 102. It was `--sp-4` on all four sides,
        // which is halved on three edges and 14px short on the fourth, so every column and
        // every chip was pushed into the chrome. 24 is not a rung and `--sp-9` is 26: two
        // pixels more air at the foot of a scrolling region is the one place a rung may
        // round up, because nothing is aligned to it.
        padding: "var(--sp-8) var(--sp-8) var(--sp-9)",
        minWidth: 0,
        minHeight: 0,
        overflow: "auto",
      }}
    >
      {/* The design draws one row here, a 22px title and nothing else. This keeps the
          kicker and the one line because they are the product's surface header and seven
          other surfaces wear them; what left is the fourth element, an instruction
          paragraph no other surface has, which is now one `.meta` line at the foot. */}
      <header className="col" style={{ flex: "none", gap: "var(--sp-1)", minWidth: 0 }}>
        <span className="label">{board.kicker}</span>
        <h1 className="surface-title" ref={heading} tabIndex={-1} data-testid="board-heading">
          {board.title}
        </h1>
        <p className="surface-line">{board.line}</p>
      </header>

      {/* The strip, drawn whenever the read has answered: three chips of the design's five,
          and the two that are not here are in the list at the foot rather than missing. */}
      {board.loaded && board.problem === null && (
        <div
          className="row"
          data-testid="board-stats"
          // The root's gap is 16 and the design gives this one strip 20, at line 116: the
          // one gap on the surface it deliberately made larger, because the strip and the
          // columns are two regions rather than two rows of one.
          style={{ flex: "none", gap: "var(--sp-5)", flexWrap: "wrap", marginBottom: "var(--sp-1)" }}
        >
          {board.stats.map((chip) =>
            chip.tone === "cyan" || chip.tone === "amber" ? (
              <StatChip
                key={chip.label}
                tone={chip.tone}
                value={chip.value}
                label={chip.label}
                live={chip.live}
                icon={<StatGlyph glyph={chip.glyph} />}
              />
            ) : (
              <StatChip
                key={chip.label}
                tone={chip.tone}
                value={chip.value}
                label={chip.label}
                icon={<StatGlyph glyph={chip.glyph} />}
              />
            ),
          )}
        </div>
      )}

      {board.problem !== null && (
        <div data-testid="board-unreadable" style={{ flex: "none" }}>
          <Empty
            absent="The board could not be read"
            route={{ kind: "control", label: "Read the board again", onPress: board.reload }}
          >
            {/* The host's own words. A sentence of this surface's would be a second
                account of one failure, and the useful half is the part Tervin did not
                write. */}
            <p className="meta">{board.problem}</p>
          </Empty>
        </div>
      )}

      {board.empty && (
        <div data-testid="board-empty" style={{ flex: "none" }}>
          <Empty
            absent="Nothing on the board yet."
            // A control and not a chord: Specs is a view of this surface since spec 048,
            // and approving a plan there is what files its Tasks here. The label is a
            // literal because `empty.dom.test.tsx` reads every empty state's route here.
            route={{
              kind: "control",
              label: "Open Specs",
              onPress: () => useWorkspace.getState().showBoard("specs"),
            }}
          >
            <p className="meta">
              A Task is one piece of delegated work: a spec somebody wrote, a Role, and a
              branch it runs on. Specs are the files under .tervin/specs/ in this project,
              and Tervin reads them rather than writing them. Approving a plan under Specs
              is what files its Tasks here.
            </p>
          </Empty>
        </div>
      )}

      {board.loaded && board.problem === null && !board.empty && (
        <BoardColumns board={board} />
      )}

      {board.offBoard !== null && (
        <p className="meta" data-testid="board-offboard" style={{ flex: "none", margin: 0 }}>
          {board.offBoard}
        </p>
      )}

      {/* Like the delete dialog, Glow owns Tab containment and Escape here; this is
          a local surface dialog, so overlayOpen does not gain a workspace flag. */}
      <LaunchModal taskId={board.pendingLaunch?.id ?? null} returnFocusTo={launchFrom}
        onClose={board.cancelLaunch} onLaunched={board.launched} onFailure={board.reload} />

      {/* Last, and stated rather than omitted. Every row here is something the design draws
          on this surface that the tree cannot: a feature simply missing looks like one
          nobody thought of, and a dim control that will never work is worse than either. */}
      <section
        className="col"
        aria-label="What this board does not draw yet"
        data-testid="board-absences"
        style={{ flex: "none" }}
      >
        <Panel className="col">
          <div
            className="col"
            style={{ gap: "var(--sp-3)", padding: "var(--sp-7)", minWidth: 0 }}
          >
            <span className="label">not built in this tree yet</span>
            {board.absences.map((absence) => (
              <p key={absence.what} className="meta" style={{ margin: 0 }}>
                <span className="dim">{absence.what}</span> {absence.because}
              </p>
            ))}
          </div>
        </Panel>
      </section>

      {/* The delete confirmation. A delete cascades to the
          criteria, the transitions, the verdicts and the gate requests, there is no undo,
          and Archive is the reversible path one row above it in the same menu. The sentence
          is the one the notice afterwards says, in the future tense: what goes, and what
          the product cannot take back for you either way.

          Deliberately not in `overlayOpen`, and for the reason Settings is not: that guard
          exists so a keystroke cannot fall through a layer into a pane, and Board is a
          surface, so the terminal is already off screen when this is on. `Modal` contains
          Tab and stops Escape itself, so nothing here reaches the workspace behind. */}
      <Modal
        open={board.pendingDelete !== null}
        title="Delete this Task?"
        subtitle={board.pendingDelete?.key}
        onClose={board.cancelDelete}
        returnFocusTo={cameFrom}
        footer={
          <>
            {/* **The safe answer is the primary one**, which is `ApprovalSheet`'s own
                arrangement and its argument: that sheet used to draw the destructive red
                on the control that stops an action rather than on the one that lets it
                through, and the accent now sits on the refusal. Exactly one primary per
                view, so Delete beside it is a plain ghost. The word on it is the whole of
                what it says it does. */}
            <Button variant="primary" size="modal" onClick={board.cancelDelete}>
              Keep it
            </Button>
            <Button
              variant="ghost"
              size="modal"
              onClick={board.confirmDelete}
              testId="board-delete-confirm"
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="meta" style={{ margin: 0 }}>
          {board.pendingDelete === null
            ? ""
            : board.pendingDelete.criteria === 0
              ? `${board.pendingDelete.key} goes, with its transitions, its verdicts and any gate request standing on it. Its Ledger rows are sealed and stay. Nothing here can be undone.`
              : `${board.pendingDelete.key} goes, with its ${board.pendingDelete.criteria} acceptance criteria, its transitions, its verdicts and any gate request standing on it. Its Ledger rows are sealed and stay. Nothing here can be undone.`}
        </p>
        <p className="meta" style={{ margin: 0 }}>
          Archive keeps the card and everything it recorded, and takes it off the board.
        </p>
      </Modal>
    </div>
  );
}
