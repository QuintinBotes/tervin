/**
 * Move an agent to another machine (spec 063, #1035): what goes, what stays, and that Tervin cannot
 * stop its commands there, all before anything of the work or the conversation is sent. Check asks
 * the machine what it has and tells it the folder. Move sends what the sheet shows, and the host
 * reads all of it again first.
 */
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Picker } from "@/design/tervin/Picker";
import { Names } from "../../components/HostCopy";
import * as api from "../../lib/api";
import { formatBytes } from "../../components/BlocksPanel";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

const TEXT = "whitespace-pre-wrap [overflow-wrap:anywhere]";

function Lines({ title, lines }: { title: string; lines: string[] }) {
  if (lines.length === 0) return null;
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-1">
      <span className="font-medium">{title}</span>
      <ul className="flex flex-col gap-1 text-muted-foreground">
        {lines.map((line) => <li key={line} className={TEXT}>{line}</li>)}
      </ul>
    </section>
  );
}

const sized = (rows: api.MoveRow[]) => rows.map((row) => `${row.name} · ${formatBytes(row.bytes)}`);

export function MoveAgent({ card, onClose, onMoved }: {
  card: api.TaskCard;
  onClose: () => void;
  /** It started there: open its pane. */
  onMoved: (alias: string) => void;
}) {
  const sshHosts = useWorkspace((s) => s.connections?.ssh_hosts);
  const aliases = (sshHosts ?? []).filter((one) => !one.is_pattern).map((one) => one.alias);
  const [alias, setAlias] = useState("");
  const [repo, setRepo] = useState("");
  const [sheet, setSheet] = useState<api.MoveSheet | null>(null);
  const [asking, setAsking] = useState(false);
  const [step, setStep] = useState<api.MoveStep | null>(null);
  const [moving, setMoving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [went, setWent] = useState<api.MoveWent | null>(null);
  /** State is a render late, and a second click can come before it. */
  const busy = useRef(false);
  /** An answer about a machine or folder that has changed since is about another move. */
  const turn = useRef(0);

  useEffect(() => {
    const heard = api.on<api.MoveStepSaid>("move://step", (said) => {
      if (said.taskId === card.task.id) setStep(said.step);
    });
    return () => void heard.then((stop) => stop());
  }, [card.task.id]);

  function change() {
    turn.current++;
    setSheet(null);
    setProblem(null);
    setAsking(false);
  }

  async function check() {
    if (busy.current || !alias || !repo.trim()) return;
    change();
    const mine = turn.current;
    setAsking(true);
    try {
      const answer = await api.agentMoveCheck(card.task.id, alias, repo.trim());
      if (mine === turn.current) setSheet(answer);
    } catch (e) {
      if (mine === turn.current) setProblem(describeError(e));
    } finally {
      if (mine === turn.current) setAsking(false);
    }
  }

  async function move() {
    if (!sheet || busy.current) return;
    busy.current = true;
    setMoving(true);
    setStep(null);
    setProblem(null);
    try {
      const end = await api.agentMove(sheet);
      setWent(end);
      if (end.known) onMoved(sheet.alias);
    } catch (e) {
      // What it showed may no longer be so: only a new Check makes a sheet that can be moved by.
      setProblem(describeError(e));
    } finally {
      setSheet(null);
      busy.current = false;
      setMoving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !moving) onClose(); }}>
      <DialogContent
        aria-modal="true"
        showCloseButton={false}
        className="max-h-[85vh] w-[680px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]"
      >
        <DialogHeader>
          <DialogTitle>{t("move.title", { key: card.task.key })}</DialogTitle>
          <DialogDescription>{t("move.what")}</DialogDescription>
        </DialogHeader>
        {!moving && !went && (
          <form
            className="flex min-w-0 flex-col gap-2 text-sm"
            onSubmit={(event) => { event.preventDefault(); void check(); }}
          >
            {aliases.length === 0
              ? <p>{t("move.noHosts")}</p>
              : (
                <Picker
                  label={t("move.machine")}
                  placeholder={t("move.machine.pick")}
                  value={alias}
                  groups={[{ label: t("move.machines"), rows: aliases.map((one) => ({ id: one, label: one })) }]}
                  onChange={(next) => { setAlias(next); change(); }}
                />
              )}
            {alias && (
              <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                {t("move.repo", { host: alias })}
                <Input
                  className="font-mono"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="/home/you/project"
                  value={repo}
                  onChange={(event) => { setRepo(event.target.value); change(); }}
                />
              </label>
            )}
            {alias && <p role="status" className="text-xs text-muted-foreground">{t(asking ? "move.asking" : "move.asks", { host: alias })}</p>}
            {alias && repo.trim() && !sheet && !asking && (
              <Button type="submit" size="sm" variant="outline" className="self-start">{t("move.check")}</Button>
            )}
          </form>
        )}
        {sheet && !moving && (
          <div className="flex min-w-0 flex-col gap-3 text-sm select-text" data-testid="move-sheet">
            <p className="font-medium">{t("move.notStopped")}</p>
            <Lines title={t("move.host")} lines={[sheet.resolved, ...sheet.hostKeys]} />
            <Lines
              title={t("move.goes")}
              lines={[t("move.goes.commits", { n: sheet.commits, host: sheet.alias }), ...sheet.crosses]}
            />
            <Names title={t("move.changed", { n: sheet.changed.length })} names={sized(sheet.changed)} />
            <Names title={t("move.new", { n: sheet.new.length })} names={sized(sheet.new)} />
            <Names title={t("move.removed", { n: sheet.removed.length })} names={sheet.removed} />
            <Lines
              title={t("move.talk")}
              lines={[
                t("move.talk.size", {
                  size: formatBytes(sheet.conversation.bytes + sheet.conversation.besideBytes),
                  n: sheet.conversation.beside,
                }),
                t("move.talk.secret"),
              ]}
            />
            <Names title={t("move.ignored", { n: sheet.ignored.length })} names={sheet.ignored} />
            <Lines title={t("move.stays")} lines={sheet.stays} />
            <Lines title={t("move.checks", { host: sheet.alias })} lines={sheet.checks} />
            <Lines title={t("move.misses")} lines={sheet.misses} />
            <Lines title={t("move.command")} lines={[sheet.command]} />
            <Lines title={t("move.message")} lines={[sheet.firstMessage]} />
            <Lines title={t("move.left", { host: sheet.alias })} lines={sheet.left} />
            <p className="text-muted-foreground">{t("move.byHand")}</p>
          </div>
        )}
        {moving && <p role="status" className="text-sm" data-testid="move-step">{t(step ? `move.step.${step}` : "move.step.looking")}</p>}
        {problem && <p role="alert" className="text-sm text-destructive select-text">{problem}</p>}
        {went && <p role="status" className={`text-sm select-text ${TEXT}`} data-testid="move-went">{went.words}</p>}
        {!moving && (
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>{t(went ? "move.close" : "move.cancel")}</Button>
            {sheet && <Button onClick={() => void move()}>{t("move.press", { host: sheet.alias })}</Button>}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
