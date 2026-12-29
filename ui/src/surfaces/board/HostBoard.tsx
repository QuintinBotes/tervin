/**
 * The Board of a folder on another machine (spec 057, slice 3), while a shell kept there has focus.
 *
 * Its heading names the machine and the line under it the folder, whatever else is drawn. The Tasks
 * are this Mac's own rows, so only two presses reach the host: Launch, which first asks which commit
 * the folder is on, and Reconnect.
 */

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { LaunchModal } from "../../components/LaunchModal";
import { HostPlace } from "../../components/HostNote";
import { ReadSheet } from "../../components/HostProject";
import { Button } from "../../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../../components/ui/dialog";
import { SurfaceFrame } from "../../design/tervin/Board";
import { Empty } from "../../design/tervin/Empty";
import { Literal } from "../../design/tervin/Literal";
import { PageHeader } from "../../design/tervin/PageHeader";
import { StateGlyph } from "../../design/tervin/StateGlyph";
import * as api from "../../lib/api";
import { DRAWN_COLUMNS } from "../../lib/board";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { NewTask } from "./NewTask";

type Asked = { card: api.TaskCard; step: "send_back" | "reject" | "delete" };

export function HostBoard({ session, host, onMac }: { session: string; host: string; onMac: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [board, setBoard] = useState<api.HostBoard | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [filing, setFiling] = useState(false);
  const [launching, setLaunching] = useState<api.TaskCard | null>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  /** The Task a press is still being answered for, and whether that press asked the host. */
  const [busy, setBusy] = useState<{ id: string; reaching: boolean } | null>(null);
  const reads = useRef(0);
  const gone = useRef(false);

  const read = useCallback(async () => {
    const mine = ++reads.current;
    try {
      const now = await api.remoteBoard(session);
      if (mine !== reads.current) return;
      setBoard(now);
      setProblem(null);
    } catch (e) {
      if (mine === reads.current) setProblem(describeError(e));
    }
  }, [session]);
  useEffect(() => {
    gone.current = false;
    void read();
    return () => {
      gone.current = true;
      reads.current += 1;
    };
  }, [read]);

  /** One press about one Task, then the rows as they are now. */
  async function act(card: api.TaskCard, press: () => Promise<string | null | void>, reaching = false): Promise<boolean> {
    if (busy) return false;
    setBusy({ id: card.task.id, reaching });
    let done = true;
    try {
      const said = await press();
      if (said) useWorkspace.getState().pushNotice(said);
    } catch (e) {
      done = false;
      useWorkspace.getState().pushNotice(describeError(e));
    }
    if (gone.current) return done;
    setBusy(null);
    await read();
    return done;
  }

  const step = (card: api.TaskCard, what: api.HostStep, note?: string) =>
    act(card, () => api.remoteBoardStep(session, card.task.id, what, card.task.thread_id, note));

  const reconnect = (card: api.TaskCard) =>
    act(card, async () => {
      // tmux's own size when no client states one; the panes resize once drawn.
      const back = await api.remoteBoardReconnect(session, card.task.id, 80, 24);
      if (!back.attached) return back.report;
      const { activeTabId, attachTmuxAsTabs } = useWorkspace.getState();
      attachTmuxAsTabs(back.attached, host);
      if (gone.current) {
        // The person went elsewhere while the host was asked, and stays there. The tabs are open.
        useWorkspace.setState({ activeTabId });
        return t("hostBoard.reconnected", { host });
      }
      // The run's tab has the focus now, and it is not the kept shell this Board is drawn for.
      useWorkspace.getState().setSurface("terminal");
    }, true);

  return (
    <SurfaceFrame
      testId="host-board"
      header={
        <PageHeader title={t("hostBoard.title", { host })} headingRef={heading} headingTestId="board-heading">
          <Button size="sm" variant="outline" onClick={onMac}>{t("hostBoard.mac")}</Button>
          {/* Not before the folder is on screen: a Task is filed for that one. */}
          {board && <Button size="sm" onClick={() => setFiling(true)}>{t("board.newTask")}</Button>}
        </PageHeader>
      }
    >
      <div className="flex min-w-0 flex-none flex-col gap-1 text-xs text-muted-foreground">
        {board && <span className="font-mono text-sm text-foreground" data-testid="host-board-folder"><Literal text={board.folder} /></span>}
        <p className="m-0 text-pretty">{t("hostBoard.about", { host })}</p>
      </div>
      {problem !== null ? (
        <div data-testid="host-board-unreadable" className="flex-none">
          <Empty
            absent={t("board.theBoardCouldNotBe")}
            route={{ kind: "control", label: t("board.readTheBoardAgain"), onPress: () => void read() }}
          >
            <p className="m-0 text-xs text-muted-foreground">{problem}</p>
          </Empty>
        </div>
      ) : board === null ? (
        <p role="status" className="m-0 text-xs text-muted-foreground">{t("hostBoard.reading")}</p>
      ) : board.cards.length === 0 ? (
        <div data-testid="host-board-empty" className="flex-none">
          <Empty
            absent={t("hostBoard.none")}
            route={{ kind: "control", label: t("board.newTask"), onPress: () => setFiling(true) }}
          />
        </div>
      ) : (
        <div className="grid shrink-0 grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-4">
          {DRAWN_COLUMNS.map((column) => {
            const held = board.cards.filter((card) => column.statuses.includes(card.task.status));
            return (
              <section key={column.id} aria-label={column.title} className="flex min-w-0 flex-col gap-2">
                <h2 className="m-0 flex gap-2 text-sm font-semibold">
                  {column.title}
                  <span className="text-xs font-normal text-muted-foreground">{held.length}</span>
                </h2>
                {held.map((card) => (
                  <Card
                    key={card.task.id}
                    card={card}
                    host={host}
                    busy={busy !== null}
                    reaching={busy?.id === card.task.id && busy.reaching}
                    onLaunch={() => setLaunching(card)}
                    onReconnect={() => void reconnect(card)}
                    onStep={(what) => void step(card, what)}
                    onAsk={(what) => setAsked({ card, step: what })}
                  />
                ))}
              </section>
            );
          })}
        </div>
      )}
      {filing && board && <NewTask from={null} there={{ session, host, folder: board.folder }} onClose={() => setFiling(false)} onFiled={() => void read()} />}
      {launching && board && (
        <Launch key={launching.task.id} card={launching} session={session} host={host} folder={board.folder}
          onClose={() => { setLaunching(null); void read(); }} />
      )}
      {asked && (
        <Ask key={`${asked.step}${asked.card.task.id}`} asked={asked} host={host} onClose={() => setAsked(null)}
          onAnswer={async (note) => {
            if (await step(asked.card, asked.step, note)) {
              setAsked(null);
              // The button that asked may have gone with its card.
              heading.current?.focus();
            }
          }} />
      )}
    </SurfaceFrame>
  );
}

function Card({ card, host, busy, reaching, onLaunch, onReconnect, onStep, onAsk }: {
  card: api.TaskCard;
  host: string;
  busy: boolean;
  reaching: boolean;
  onLaunch: () => void;
  onReconnect: () => void;
  onStep: (step: "review" | "done") => void;
  onAsk: (step: Asked["step"]) => void;
}) {
  const { task, criteria, remote } = card;
  const press = (label: string, onClick: () => void, quiet = false): ReactNode => (
    <Button size="sm" variant={quiet ? "ghost" : "outline"} aria-disabled={busy || undefined} onClick={() => { if (!busy) onClick(); }}>
      {label}
    </Button>
  );
  return (
    <article aria-label={task.title} data-testid={`host-card-${task.id}`} className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-3 text-xs text-card-foreground">
      <span className="text-sm font-medium [overflow-wrap:anywhere]">{task.title}</span>
      <span className="font-mono text-muted-foreground">{task.key}</span>
      {(task.status === "done" || task.status === "cancelled") && <StateGlyph state={task.status} />}
      {criteria.length > 0 && (
        <ul className="m-0 flex list-disc flex-col gap-0.5 pl-4 text-muted-foreground">
          {criteria.map((one) => <li key={one.id} className="[overflow-wrap:anywhere]">{one.text}</li>)}
        </ul>
      )}
      {remote && [t("board.on", { alias: remote.alias }), remote.gate, remote.reach].map((line) => (
        <span key={line} className="text-muted-foreground [overflow-wrap:anywhere]">{line}</span>
      ))}
      {task.status === "in_review" && task.branch && (
        <span className="text-muted-foreground [overflow-wrap:anywhere]">{t("hostBoard.merges", { branch: task.branch, host })}</span>
      )}
      <div className="flex flex-wrap gap-2">
        {task.status === "ready_for_agent" && press(t("hostBoard.launch", { host }), onLaunch)}
        {remote && press(t(reaching ? "host.reconnecting" : "board.reconnect"), onReconnect)}
        {task.status === "in_progress" && press(t("hostBoard.review"), () => onStep("review"))}
        {task.status === "in_review" && (
          <>
            {press(t("hostBoard.done"), () => onStep("done"))}
            {press(t("board.sendBack"), () => onAsk("send_back"))}
            {press(t("verdict.reject"), () => onAsk("reject"))}
          </>
        )}
        {press(t("board.delete"), () => onAsk("delete"), true)}
      </div>
    </article>
  );
}

/** What is asked before a Task is sent back, rejected or deleted. */
function Ask({ asked, host, onAnswer, onClose }: {
  asked: Asked;
  host: string;
  onAnswer: (note?: string) => Promise<void>;
  onClose: () => void;
}) {
  const id = useId();
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const { key } = asked.card.task;
  const count = asked.card.criteria.length;
  const says = {
    send_back: { title: t("hostBoard.sendBack", { key }), why: t("hostBoard.sendBack.why"), press: t("board.sendBack") },
    reject: { title: t("hostBoard.reject", { key }), why: t("hostBoard.reject.why", { host }), press: t("verdict.reject") },
    delete: {
      title: t("board.deleteThisTask"),
      why: count === 0 ? t("board.goesWithItsTransitionsIts", { key }) : t("board.goesWithItsAcceptanceCriteria", { key, criteria: count }),
      press: t("board.delete"),
    },
  }[asked.step];
  const wants = asked.step !== "delete";
  const missing = wants && note.trim() === "";
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !sending) onClose(); }}>
      <DialogContent aria-modal="true" showCloseButton={false} className="w-[480px] max-w-[92vw] sm:max-w-[92vw]">
        <DialogHeader>
          <DialogTitle>{says.title}</DialogTitle>
          <DialogDescription>{says.why}</DialogDescription>
        </DialogHeader>
        {wants && (
          <>
            <label htmlFor={id} className="text-xs font-medium text-muted-foreground">{t("sendBack.note")}</label>
            <textarea id={id} rows={5} value={note} onChange={(event) => setNote(event.target.value)}
              className="w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50" />
          </>
        )}
        <DialogFooter>
          <Button onClick={onClose}>{wants ? t("sendBack.cancel") : t("board.keepIt")}</Button>
          <Button variant="ghost" aria-disabled={missing || sending || undefined}
            onClick={() => {
              if (missing || sending) return;
              setSending(true);
              void onAnswer(wants ? note : undefined).finally(() => setSending(false));
            }}>
            {says.press}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The yes to the reads where it was not given, then the read, then 045's own preview of every byte.
 * `asking` holds the yes while the host is asked which commit the folder is on.
 */
function Launch({ card, session, host, folder, onClose }: {
  card: api.TaskCard; session: string; host: string; folder: string; onClose: () => void;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const [ticket, setTicket] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);

  const look = async (agreement: string) => {
    setAsking(agreement);
    setProblem(null);
    try {
      const answer = await api.remoteBoardLook(session, agreement);
      if (!gone.current) setTicket(answer);
    } catch (e) {
      if (gone.current) return;
      setProblem(describeError(e));
      // Another yes is needed: the sheet says what for.
      if (["sheet_changed", "read_not_agreed"].includes((e as { code?: string } | null)?.code ?? "")) setAsking(null);
    }
  };

  if (ticket !== null) {
    return (
      <LaunchModal taskId={card.task.id} there={{ session, ticket, host, folder }} returnFocusTo={null} onClose={onClose}
        onLaunched={() => useWorkspace.getState().pushNotice(t("board.agentLaunchedOn2", { title: card.task.title }))} />
    );
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent aria-modal="true" showCloseButton={false} className="max-h-[85vh] w-[640px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]">
        <DialogHeader>
          <DialogTitle>{t("hostBoard.launch", { host })}</DialogTitle>
          <DialogDescription>{`${card.task.key} · ${card.task.title}`}</DialogDescription>
          <HostPlace host={host} folder={folder} />
        </DialogHeader>
        {asking === null ? (
          <ReadSheet session={session} host={host} why={problem} back={t("hostBoard.close")} onBack={onClose} onYes={(agreement) => void look(agreement)} />
        ) : (
          <>
            {problem === null ? (
              <p role="status" className="m-0 text-xs text-muted-foreground">{t("hostBoard.look", { host })}</p>
            ) : (
              <p role="alert" className="m-0 text-xs text-pretty text-destructive [overflow-wrap:anywhere]">{problem}</p>
            )}
            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>{t("hostBoard.close")}</Button>
              {problem !== null && <Button onClick={() => void look(asking)}>{t("hostBoard.lookAgain")}</Button>}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
