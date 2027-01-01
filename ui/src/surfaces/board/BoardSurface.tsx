/**
 * Board: the tasks in four columns, or the Specs behind them (`design/screens/Board.html`).
 *
 * The header, the columns and the cards are drawn by `design/tervin/Board.tsx`, which
 * Tailwind reads; this file holds what is not drawing: where the keyboard goes, the two
 * dialogs, and the empty states, whose sentences stay literal here because
 * `components/empty.dom.test.tsx` reads them out of this file. Every word on a card comes
 * from `useBoard()`.
 */

import { lazy, useEffect, useRef, useState, type RefObject } from "react";
import * as api from "../../lib/api";
import { HostNote } from "../../components/HostNote";
import { LaunchModal } from "../../components/LaunchModal";
import { OrbitSheet } from "../../components/OrbitSheet";
import { PartnerSheet } from "../../components/PartnerSheet";
import { Tabs, TabsList, TabsTrigger } from "../../components/ui/tabs";
import { focusedHost, focusedKept } from "../../lib/hostpane";
import { heldFor, holdHost, useHostRead } from "../../lib/hostread";
import { isServiceOn, useExtras } from "../../lib/extras";
import { useWorkspace, type BoardView as BoardShows } from "../../lib/store";
import { t } from "../../lib/strings";
import { Button } from "../../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { Empty } from "../../design/tervin/Empty";
import { BoardColumns, SurfaceFrame } from "../../design/tervin/Board";
import { TokenLimitDialog } from "../../design/tervin/TokenLimit";
import { PageHeader } from "../../design/tervin/PageHeader";
import type { NewTaskFrom } from "../../lib/blocktask";
import { HostBoard } from "./HostBoard";
import { NewTask } from "./NewTask";
import { ScfView } from "./ScfView";
import { StartScf } from "./StartScf";
import { MoveAgent } from "./MoveAgent";
import { ScfResult } from "./ScfResult";
import { SendBack } from "./SendBack";
import { useBoard } from "./useBoard";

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
  const host = useWorkspace(focusedHost);
  const session = useWorkspace(focusedKept);
  const there = useHostRead((all) => session !== null && heldFor(all, session).board);
  const tasks = useWorkspace((s) => s.boardView === "tasks" && s.newTaskFrom === null);
  // What asks for a Spec, or files a Task from a Block, is about this Mac's project, and so is
  // the Board it leaves behind.
  useEffect(() => {
    if (there && !tasks && session) holdHost(session, { board: false });
  }, [there, tasks, session]);
  if (there && tasks && host && session) {
    return <HostBoard key={session} host={host} session={session} onMac={() => holdHost(session, { board: false })} />;
  }
  return <MacBoard />;
}

function MacBoard() {
  const scfOn = useExtras((s) => isServiceOn("service:scf", s.now));
  const shown = useWorkspace((s) => s.boardView);
  const view = shown === "scf" && !scfOn ? "tasks" : shown;
  const show = useWorkspace((s) => s.showBoard);
  /**
   * The board's own heading, which is where the keyboard lands when the last card goes.
   *
   * Focusable but not a Tab stop, the same arrangement the dialog gives its card: Tab still
   * walks from here into the first real control rather than stopping on a title.
   */
  const heading = useRef<HTMLHeadingElement>(null);
  /**
   * The project New task was pressed in, or null. Compared rather than cleared: a switch
   * closes the sheet in the render that sees it. The root and not `projectSwitches`, which
   * also counts a `cd` that moved nothing and would throw away what was typed.
   */
  const here = useWorkspace((s) => s.environment?.project_root ?? "");
  const [newTaskAt, setNewTaskAt] = useState<string | null>(null);
  /** What a Block filled the sheet with (spec 012 US5), taken from the store once. */
  const asked = useWorkspace((s) => s.newTaskFrom);
  const [from, setFrom] = useState<NewTaskFrom | null>(null);
  useEffect(() => {
    if (!asked) return;
    setFrom(asked);
    setNewTaskAt(asked.root);
    useWorkspace.getState().newTaskShown();
  }, [asked]);
  /**
   * SCF's view is offered only once a server is named (spec 042 T009) and while SCF is on for this
   * project, and never mixed into a column.
   */
  const [named, setNamed] = useState(false);
  const scf = named && scfOn;
  useEffect(() => {
    let live = true;
    api.scfSettingsGet().then((saved) => { if (live) setNamed(Boolean(saved?.url)); }, () => {});
    return () => { live = false; };
  }, []);
  return (
    <SurfaceFrame
      header={<>
        <PageHeader title={t("board.board")} headingRef={heading} headingTestId="board-heading">
          <Tabs value={view} onValueChange={(next) => show(next as BoardShows)}>
            <TabsList aria-label={t("board.view.label")}>
              <TabsTrigger value="tasks">{t("board.view.tasks")}</TabsTrigger>
              <TabsTrigger value="specs">{t("board.view.specs")}</TabsTrigger>
              {scf && <TabsTrigger value="scf">{t("board.view.scf")}</TabsTrigger>}
            </TabsList>
          </Tabs>
          {view === "tasks" && (
            <Button
              size="sm"
              onClick={() => {
                setFrom(null);
                setNewTaskAt(here);
              }}
            >{t("board.newTask")}</Button>
          )}
        </PageHeader>
        <HostNote of="board" />
      </>}
    >
      {view === "specs" ? <SpecsSurface /> : view === "scf" && scf ? <ScfView /> : (
        <BoardTasks
          scf={scf}
          heading={heading}
          newTask={newTaskAt === here}
          newTaskFrom={from}
          closeNewTask={() => setNewTaskAt(null)}
        />
      )}
    </SurfaceFrame>
  );
}

function BoardTasks({
  scf,
  heading,
  newTask,
  newTaskFrom,
  closeNewTask,
}: {
  scf: boolean;
  heading: RefObject<HTMLHeadingElement | null>;
  newTask: boolean;
  newTaskFrom: NewTaskFrom | null;
  closeNewTask: () => void;
}) {
  const board = useBoard(scf);
  const root = useRef<HTMLDivElement>(null);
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
   * Cleared whenever this surface moves the keyboard itself, below. The dialog returns focus
   * after its exit animation, which is long after a removal's own focus request has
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
  const launchId = board.pendingOrbit?.id ?? board.pendingLaunch?.id;
  const launchSource = board.pendingOrbit ? "menu" : board.pendingLaunch?.source;
  useEffect(() => {
    if (!launchId) return;
    // A drag returns to its own focusable card: no pointer element owns the gesture.
    // The chord returns there too; the menu returns to its surviving kebab trigger.
    // A partial-start failure can move the card while this dialog remains open, so a
    // refreshed column set also resolves the target against the card's new DOM node.
    const selector = launchSource === "menu" ? '[data-slot="row-menu-trigger"]' : "[data-card-body]";
    setLaunchFrom(root.current?.querySelector<HTMLElement>(`[data-testid="board-card-${launchId}"] ${selector}`) ?? null);
  }, [launchId, launchSource, board.columns]);
  const askingAbout = board.pendingDelete?.id ?? null;
  useEffect(() => {
    if (askingAbout === null) return;
    setCameFrom(
      root.current?.querySelector<HTMLElement>(
        `[data-testid="board-card-${askingAbout}"] [data-slot="row-menu-trigger"]`,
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
    if (board.pendingDelete || board.pendingLaunch || board.pendingOrbit || board.pendingPartner || board.pendingScf || board.pendingMove || board.pendingLease || board.pendingLimit) return;
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(selector) ?? null;
    const target =
      (wanted.kind === "card"
        ? find(`[data-testid="board-card-${wanted.id}"] [data-slot="row-menu-trigger"]`) ??
          find(`[data-board-column="${wanted.column}"] [data-task-id] [data-slot="row-menu-trigger"]`) ??
          find('[data-task-id] [data-slot="row-menu-trigger"]')
        : null) ?? heading.current;
    if (!target) return;
    target.focus();
    // Nothing left for the dialog to return the keyboard to: this surface has just decided
    // where it goes, and `Modal`'s own return fires later.
    setCameFrom(null);
    setLaunchFrom(null);
    board.focusDone();
  }, [board.focus, board.pendingDelete, board.pendingLimit, board.focusDone, board, heading]);

  return (
    // `display: contents`: the frame lays the board out, and this node is only the root the
    // focus rules query and the region the tests mount against.
    <div ref={root} data-testid="board-surface" style={{ display: "contents" }}>
      {board.problem !== null && (
        <div data-testid="board-unreadable" className="flex-none">
          <Empty
            absent={t("board.theBoardCouldNotBe")}
            route={{ kind: "control", label: t("board.readTheBoardAgain"), onPress: board.reload }}
          >
            {/* The host's own words. A sentence of this surface's would be a second
                account of one failure, and the useful half is the part Tervin did not
                write. */}
            <p className="m-0 text-xs text-muted-foreground">{board.problem}</p>
          </Empty>
        </div>
      )}

      {board.empty && (
        <div data-testid="board-empty" className="flex-none">
          <Empty
            absent={t("board.nothingOnTheBoardYet")}
            // A control and not a chord: Specs is a view of this surface since spec 048,
            // and approving a plan there is what files its Tasks here. The label is a
            // literal because `empty.dom.test.tsx` reads every empty state's route here.
            route={{
              kind: "control",
              label: t("board.openSpecs"),
              onPress: () => useWorkspace.getState().showBoard("specs"),
            }}
          >
            <p className="m-0 text-xs text-muted-foreground">{t("board.aTaskIsOnePiece")}</p>
          </Empty>
        </div>
      )}

      {board.sliceProblem && <p className="text-xs text-muted-foreground">{board.sliceProblem}</p>}
      {board.loaded && board.problem === null && !board.empty && (
        <BoardColumns board={board} />
      )}

      {board.offBoard !== null && (
        <p className="m-0 flex-none text-xs text-muted-foreground" data-testid="board-offboard">
          {board.offBoard}
        </p>
      )}

      {newTask && <NewTask key={newTaskFrom?.body} from={newTaskFrom} onClose={closeNewTask} onFiled={board.reload} />}
      {board.pendingSendBack && <SendBack asked={board.pendingSendBack} />}

      {/* Like the delete dialog, the dialog owns Tab containment and Escape here; this is
          a local surface dialog, so overlayOpen does not gain a workspace flag. */}
      <LaunchModal taskId={board.pendingLaunch?.id ?? null} purpose={board.pendingLaunch?.purpose} returnFocusTo={launchFrom}
        onClose={board.cancelLaunch} onLaunched={board.launched} onFailure={board.reload} />
      {board.pendingPartner && (
        <PartnerSheet key={board.pendingPartner.id} taskId={board.pendingPartner.id} mode="implement"
          returnFocusTo={null} onClose={board.cancelPartner} />
      )}
      {board.pendingScf && <StartScf key={board.pendingScf.task.id} card={board.pendingScf} onClose={board.cancelScf} />}
      {board.pendingMove && <MoveAgent key={board.pendingMove.task.id} card={board.pendingMove} onClose={board.cancelMove} onMoved={board.moved} />}
      {board.pendingLease && <ScfResult key={board.pendingLease.task.id} card={board.pendingLease} onClose={board.cancelLease} />}
      {board.pendingOrbit && (
        <OrbitSheet key={board.pendingOrbit.id} taskId={board.pendingOrbit.id}
          returnFocusTo={launchFrom} onClose={board.cancelOrbit} onLaunched={board.orbitLaunched} />
      )}

      <TokenLimitDialog task={board.pendingLimit} onSave={board.setLimit} onClose={board.cancelLimit} />

      {/* The delete confirmation. A delete cascades to the
          criteria, the transitions, the verdicts and the gate requests, there is no undo,
          and Archive is the reversible path one row above it in the same menu. The sentence
          is the one the notice afterwards says, in the future tense: what goes, and what
          the product cannot take back for you either way.

          Deliberately not in `overlayOpen`, and for the reason Settings is not: that guard
          exists so a keystroke cannot fall through a layer into a pane, and Board is a
          surface, so the terminal is already off screen when this is on. `Modal` contains
          Tab and stops Escape itself, so nothing here reaches the workspace behind. */}
      <Dialog
        open={board.pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) board.cancelDelete();
        }}
      >
        <DialogContent
          aria-modal="true"
          showCloseButton={false}
          // A removal's own focus request is waiting, and the dialog would answer after it.
          finalFocus={board.focus ? false : cameFrom ? () => cameFrom : undefined}
          className="w-[440px] max-w-[92vw] sm:max-w-[92vw]"
        >
          <DialogHeader>
            <DialogTitle>{t("board.deleteThisTask")}</DialogTitle>
            {board.pendingDelete?.key && (
              <DialogDescription>{board.pendingDelete.key}</DialogDescription>
            )}
          </DialogHeader>
          <p className="m-0 text-xs text-muted-foreground">
            {board.pendingDelete === null
              ? ""
              : board.pendingDelete.criteria === 0
                ? t("board.goesWithItsTransitionsIts", { key: board.pendingDelete.key })
                : t("board.goesWithItsAcceptanceCriteria", { key: board.pendingDelete.key, criteria: board.pendingDelete.criteria })}
          </p>
          <p className="m-0 text-xs text-muted-foreground">{t("board.archiveKeepsTheCardAnd")}</p>
          <DialogFooter>
            {/* **The safe answer is the primary one**, which is `ApprovalSheet`'s own
                arrangement and its argument: that sheet used to draw the destructive red
                on the control that stops an action rather than on the one that lets it
                through, and the accent now sits on the refusal. Exactly one primary per
                view, so Delete beside it is a plain ghost. The word on it is the whole of
                what it says it does. */}
            <Button onClick={board.cancelDelete}>{t("board.keepIt")}</Button>
            <Button variant="ghost" onClick={board.confirmDelete} data-testid="board-delete-confirm">{t("board.delete")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
