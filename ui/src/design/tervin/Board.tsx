/**
 * The Board's columns and cards (`design/screens/Board.html`).
 *
 * **Presentational.** Every word on a card and every action comes from `useBoard()` in
 * `surfaces/board`; this lives here because Tailwind reads this folder and not that one.
 *
 * Four columns, To do, In progress, In review and Done, in a grid that fits as many as the
 * window has room for. A card says its task, its repository, and who is on it: the agent's
 * state as a glyph and a word, the attention badge while it waits on you, or "No agent"
 * with Assign agent. A Spec is a link on its card.
 *
 * **The drag is pointer events, never HTML5 drag and drop.** `lib/boarddrag.ts` says why:
 * `dragDropEnabled` keeps HTML5 `dragover` from ever reaching this window. A column is a
 * drop target only where it names a Rust column (`data-column-id`), so Done takes none.
 * The refusal a column draws during a drag is positioned over the column and takes no
 * room, so its arrival cannot push a card out from under the pointer.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TaskContributed } from "@/components/Contributed";
import { MapHeader } from "./UnknotMap";
import { RowMenu } from "./RowMenu";
import { beginBoardDrag, type BoardDragTarget } from "@/lib/boarddrag";
import { t } from "@/lib/strings";
import type {
  BoardCardView,
  BoardColumnView,
  BoardView,
} from "@/surfaces/board/useBoard";
import { LaneRows } from "./Lanes";
import { AttentionBadge, StateGlyph } from "./StateGlyph";
import { TestsLine } from "./TestsLine";

function AgentLine({ card }: { card: BoardCardView }) {
  const { agent } = card;
  if (card.ended) {
    return <StateGlyph state={card.ended} className="text-xs text-muted-foreground" />;
  }
  if (agent.kind === "none") {
    // An open arena's agents are on its lanes, drawn above.
    if (card.orbit || card.arena?.line) return null;
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 text-xs text-muted-foreground">No agent</span>
        {card.assign && (
          <Button variant="outline" size="sm" onClick={card.assign} data-testid="board-assign">
            Assign agent
          </Button>
        )}
      </div>
    );
  }
  if (agent.kind === "remote") return null;
  if (agent.kind === "unseen") {
    return (
      <span className="text-xs text-muted-foreground">
        An agent is on this Task in a Thread this window does not hold.
      </span>
    );
  }
  if (agent.glyph === "waitingApproval" || agent.glyph === "waitingAnswer") {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <AttentionBadge state={agent.glyph} onPress={agent.go} />
        <span className="text-xs text-muted-foreground">{agent.name}</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="board-agent">
      <span>{agent.name}</span>
      {agent.glyph && (
        <>
          <span aria-hidden className="text-muted-foreground">
            ·
          </span>
          <StateGlyph state={agent.glyph} />
        </>
      )}
    </div>
  );
}

function BoardCard({
  card,
  menuDismissal,
  onLaunch,
}: {
  card: BoardCardView;
  menuDismissal: number;
  onLaunch: () => void;
}) {
  return (
    <div
      data-testid={`board-card-${card.id}`}
      data-task-id={card.id}
      data-task-status={card.status}
      className={
        card.movable
          ? "cursor-grab touch-none data-[dragging=true]:opacity-45 data-[dragging=true]:select-none"
          : undefined
      }
    >
      <article
        data-card-body=""
        tabIndex={0}
        aria-label={card.title}
        title={card.clickWhy}
        onClick={(event) => {
          // A control inside the card, or its menu (portalled, but React bubbles through it).
          if ((event.target as Element).closest("button, a, input, textarea, select, [role=menu]")) return;
          if (card.openThread) card.openThread();
          else event.currentTarget.focus();
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
          // The card owns this chord; a button or a menu inside it does not.
          if (event.target !== event.currentTarget) return;
          event.preventDefault();
          event.stopPropagation();
          onLaunch();
        }}
        className="group/card relative flex flex-col gap-2 rounded-xl border bg-card p-3 text-card-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="font-medium [overflow-wrap:anywhere]">{card.title}</span>
        {/* The design draws no menu on a card. It is laid over the corner and shown under the
            pointer, the keyboard, or while open, so it takes no width from the title at rest. */}
        <span className="absolute top-2 right-2 rounded-md bg-card opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 has-[[aria-expanded=true]]:opacity-100">
          <RowMenu
            dismissRequest={menuDismissal}
            items={card.kebab}
            disabledReason={card.kebabReason}
            triggerLabel="Task actions"
          />
        </span>
        <div className="flex items-center gap-3">
          {card.role && (
            <span
              data-testid="board-role"
              title={card.role.name}
              style={{ color: card.role.colour }}
              className="inline-flex size-6 flex-none items-center justify-center rounded-full bg-muted text-xs font-semibold"
            >
              <span aria-hidden>{card.role.letter}</span>
              <span className="sr-only">Role: {card.role.name}</span>
            </span>
          )}
          <span className="min-w-0 flex-1 font-mono text-xs text-muted-foreground">
            {card.repo}
            {/* The key is the delete dialog's name for the Task; the design draws the repo alone. */}
            <span className="sr-only"> · {card.key}</span>
          </span>
          {card.openSpec && (
            <button
              type="button"
              onClick={card.openSpec}
              data-testid="board-spec"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground underline"
            >
              <FileText aria-hidden className="size-3.5" />
              Spec
            </button>
          )}
        </div>
        {card.orbit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" data-testid="board-card-orbit">{card.orbit.pill}</Badge>
            {card.orbit.cost && (
              <span className="text-xs text-muted-foreground tabular-nums" data-testid="board-card-cost">
                {card.orbit.cost}
              </span>
            )}
          </div>
        ) : card.statusWord && (
          <Badge variant="outline" data-testid="board-card-status">
            {card.statusWord}
          </Badge>
        )}
        {card.partner && (
          <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="board-card-partner">
            {card.partner.cutBy}. {card.partner.sentence}
          </span>
        )}
        {card.scf && (
          <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="board-card-scf">
            {card.scf}
          </span>
        )}
        {card.questions && (
          <span
            className="text-xs text-muted-foreground [overflow-wrap:anywhere]"
            data-testid="board-card-questions"
          >
            {card.questions}
          </span>
        )}
        {card.waitsOn && (
          <span
            className="text-xs text-muted-foreground [overflow-wrap:anywhere]"
            data-testid="board-card-waits"
          >
            {card.waitsOn}
          </span>
        )}
        {card.handoff && (
          <div className="flex flex-col items-start gap-1" data-testid="board-card-handoff">
            <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{card.handoff.line}</span>
            <Button variant="outline" size="sm" onClick={card.handoff.launch}>
              {t("board.handoff.launch")}
            </Button>
          </div>
        )}
        {card.issue && (
          <span className="text-xs text-muted-foreground" data-testid="board-card-issue">
            {card.issue}
          </span>
        )}
        {card.slice && (
          <div className="flex flex-col items-start gap-1">
            <MapHeader map={card.slice.map} />
            <Badge variant="outline" className="max-w-full whitespace-normal [overflow-wrap:anywhere]">
              {card.slice.label}
            </Badge>
          </div>
        )}
        {card.criteria && (
          <span className="text-xs text-muted-foreground" data-testid="board-card-facts">
            {card.criteria}
          </span>
        )}
        {card.tokens && (
          <span className="text-xs text-muted-foreground" data-testid="board-card-tokens">
            {card.tokens}
          </span>
        )}
        {card.remote && (
          <div className="flex flex-col gap-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]" data-testid="board-card-remote">
            {card.remote.lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button variant="outline" size="sm" onClick={card.remote.reconnect}>
                Reconnect
              </Button>
              {card.remote.fetch && (
                <Button variant="outline" size="sm" onClick={card.remote.fetch}>
                  Fetch branch
                </Button>
              )}
              {card.remote.resume?.press && (
                <Button variant="outline" size="sm" onClick={card.remote.resume.press}>
                  {card.remote.resume.label}
                </Button>
              )}
            </div>
            {card.remote.resume?.note && <span>{card.remote.resume.note}</span>}
            {card.remote.moved && <span data-testid="board-card-moved">{card.remote.moved.words}</span>}
            {card.remote.moved?.giveUp && (
              <>
                <span>{t("move.giveUp.why")}</span>
                <Button variant="outline" size="sm" className="self-start" onClick={card.remote.moved.giveUp}>
                  {t("move.giveUp")}
                </Button>
              </>
            )}
          </div>
        )}
        {card.port && (
          <span className="font-mono text-xs text-muted-foreground" data-testid="board-card-port">
            {card.port}
          </span>
        )}
        {card.shared.length > 0 && (
          <div
            className="flex flex-col gap-0.5 rounded-md border p-2 text-xs text-muted-foreground"
            data-testid="board-card-shared"
          >
            {card.shared.map((line) => (
              <span key={line}>{line}</span>
            ))}
          </div>
        )}
        {card.checks && (
          <div
            className="flex flex-col gap-1 rounded-md border p-2 text-xs text-muted-foreground"
            data-testid="board-card-checks"
          >
            {card.checks.lines.map((line, at) => (
              <span key={at} className="[overflow-wrap:anywhere]">
                {line}
              </span>
            ))}
            {card.checks.running && <span>Checks running</span>}
            {card.checks.stoppedAt && (
              <span className="font-medium text-foreground">Stopped at {card.checks.stoppedAt}</span>
            )}
            <div className="flex flex-wrap gap-2 empty:hidden">
              {card.checks.sendBack && (
                <Button variant="outline" size="sm" onClick={card.checks.sendBack} data-testid="board-send-back">
                  Send back
                </Button>
              )}
              {card.checks.runAgain && (
                <Button variant="ghost" size="sm" onClick={card.checks.runAgain} data-testid="board-run-checks">
                  Run checks again
                </Button>
              )}
            </div>
          </div>
        )}
        {card.arena && (
          <div className="flex flex-col gap-1.5" data-testid="board-card-arena">
            {card.arena.line && (
              <span className="flex flex-wrap items-center gap-2 text-xs">
                {card.arena.line.waiting && <AttentionBadge state="waitingAnswer" />}
                <span>{card.arena.line.text}</span>
              </span>
            )}
            <LaneRows lanes={card.arena.lanes} />
          </div>
        )}
        <TaskContributed taskId={card.id} />
        <AgentLine card={card} />
        {card.tests && <TestsLine tests={card.tests} />}
        {(card.openReview || card.openTerminal) && (
          <div className="flex flex-wrap gap-2">
            {card.openReview && (
              <Button variant="outline" size="sm" onClick={card.openReview}>
                Open review
              </Button>
            )}
            {/* A shell of the person's own in the worktree the launch cut (spec 051, US8). */}
            {card.openTerminal && (
              <Button variant="outline" size="sm" onClick={card.openTerminal} data-testid="board-terminal">
                Open terminal
              </Button>
            )}
          </div>
        )}
      </article>
    </div>
  );
}

function BoardColumn({
  column,
  reason,
  menuDismissal,
  launchCard,
}: {
  column: BoardColumnView;
  reason: string | null;
  menuDismissal: number;
  launchCard: BoardView["launchCard"];
}) {
  return (
    <section
      aria-label={column.title}
      data-testid={`board-column-${column.id}`}
      data-board-column={column.id}
      data-column-id={column.drop?.id}
      className="relative flex min-w-0 flex-col gap-2 rounded-xl transition-[background-color,box-shadow] duration-150 data-[drop-hot=true]:bg-accent data-[drop-hot=true]:ring-2 data-[drop-hot=true]:ring-primary"
    >
      <h2 className="m-0 flex gap-2 text-sm font-semibold">
        <span data-testid="board-column-title">{column.title}</span>
        <span className="text-xs font-normal text-muted-foreground" data-testid="board-column-count">
          {column.count}
        </span>
      </h2>
      {reason !== null && (
        <p
          data-drop-refusal
          className="absolute inset-x-0 top-7 z-10 rounded-md border bg-popover p-2 text-xs text-muted-foreground"
        >
          {reason}
        </p>
      )}
      {column.cards.map((card) => (
        <BoardCard
          key={card.id}
          card={card}
          menuDismissal={menuDismissal}
          onLaunch={() => launchCard(card.id, "card")}
        />
      ))}
    </section>
  );
}

export function BoardColumns({ board }: { board: BoardView }) {
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef<(() => void) | null>(null);
  const [targets, setTargets] = useState<readonly BoardDragTarget[]>([]);
  const [menuDismissal, setMenuDismissal] = useState(0);
  // The click the browser sends after a drag's pointerup is not a click on the card.
  const dragged = useRef(false);
  // A removal or a status refresh invalidates a held card as surely as unmount does. The
  // signature is stable during visual updates, which must not cancel their own drag.
  const cards = JSON.stringify(
    board.columns.flatMap((column) => column.cards.map((card) => [card.id, card.status])),
  );
  useLayoutEffect(() => () => cancel.current?.(), [cards]);

  return (
    <div
      ref={root}
      data-testid="board-columns"
      // Every column as tall as the tallest and at least as tall as the surface: the column is
      // what a card is dropped on, and an empty one was the height of its title.
      className="grid shrink-0 grow grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4"
      onClickCapture={(event) => {
        if (!dragged.current) return;
        dragged.current = false;
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        dragged.current = false;
        if (event.button !== 0 || !event.isPrimary || cancel.current) return;
        const target = event.target;
        if (!(target instanceof Element)) return;
        // A control inside a card is pressed, not picked up. A kebab's glyph is also an
        // event target, so excluding only the button itself would still pick up cards.
        if (target.closest("button, a, input, textarea, select, [role=menu], [contenteditable=true]")) return;
        const handle = target.closest<HTMLElement>("[data-task-id]");
        const container = root.current;
        if (!handle || !container?.contains(handle)) return;
        const card = board.columns
          .flatMap((column) => column.cards)
          .find((entry) => entry.id === handle.dataset.taskId);
        if (!card?.movable) return;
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
          handle,
          container,
          status: card.status,
          refuseColumn: (column) => board.refuseColumn(column, card.status),
          onStart: (answers) => {
            dragged.current = true;
            handle.dataset.dragging = "true";
            setTargets(answers);
            // Dismissed through RowMenu, so it can keep focus that is outside it and return
            // focus from a closing menu to its own trigger.
            setMenuDismissal((version) => version + 1);
          },
          onOver: (answer) => {
            // Pointer-frequency paint stays out of React. Only an accepted column is marked;
            // a refusal stays a sentence over its column.
            hot?.removeAttribute("data-drop-hot");
            hot =
              answer?.reason === null
                ? container.querySelector(`[data-column-id="${answer.column.id}"]`)
                : null;
            hot?.setAttribute("data-drop-hot", "true");
          },
          onDrop: (column) => {
            clear();
            board.dropCard(card.id, column);
          },
          onRefuse: (answer) => {
            clear();
            board.refuseCard(answer);
          },
          onCancel: clear,
        });
      }}
    >
      {board.columns.map((column) => (
        <BoardColumn
          key={column.id}
          column={column}
          reason={
            column.drop === null
              ? null
              : (targets.find((target) => target.column.id === column.drop!.id)?.reason ?? null)
          }
          menuDismissal={menuDismissal}
          launchCard={board.launchCard}
        />
      ))}
    </div>
  );
}

/**
 * The Board's frame: the header, then whichever view is showing, scrolling under it.
 *
 * `testId` names the scrolling region, which the Board's tests mount against.
 */
export function SurfaceFrame({
  header,
  testId,
  children,
}: {
  header: ReactNode;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      {header}
      <div
        data-testid={testId}
        className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-auto px-5 py-4"
      >
        {children}
      </div>
    </div>
  );
}
