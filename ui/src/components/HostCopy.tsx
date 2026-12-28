/**
 * Copy a file or a folder to a host or from it, with the person's own `scp` (#1012), or `sftp` for a
 * whole folder from it (#1026), whose names the host is asked for first.
 *
 * The line is shown whole and Tervin never runs it. The press opens a pane with the line waiting
 * for its prompt, as a saved layout's command waits, and the Return is the person's: `scp` then
 * asks its questions and draws its progress where they are.
 */

import { useRef, useState } from "react";
import { open as choose } from "@tauri-apps/plugin-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import * as api from "../lib/api";
import { copyLine } from "../lib/hostcopy";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

const FIELD = "flex min-w-0 flex-col gap-1 text-muted-foreground";

export function HostCopySheet({
  alias,
  onClose,
  onOpened,
}: {
  alias: string;
  onClose: () => void;
  onOpened: () => void;
}) {
  const [asked, setAsked] = useState<api.CopyRequest>({ alias, way: "from_host", local: "~/Downloads", remote: "", name: "" });
  const [whole, setWhole] = useState(false);
  const [leaveOut, setLeaveOut] = useState(false);
  const [asking, setAsking] = useState(false);
  const [shown, setShown] = useState<{ line: string; plan: api.CopyPlan } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // An answer about fields that have changed since is an answer about another copy.
  const turn = useRef(0);
  const down = asked.way === "from_host";

  function change(next: Partial<api.CopyRequest>) {
    turn.current++;
    setAsked((was) => ({ ...was, ...next }));
    setShown(null);
    setProblem(null);
    setAsking(false);
  }

  /** The line for what is asked now, drawn. Null where there is none or the fields moved on. */
  async function compose(): Promise<string | null> {
    const mine = ++turn.current;
    setAsking(whole);
    try {
      const plan = await (whole ? api.hostCopyFolder(asked, leaveOut) : api.hostCopyPlan(asked));
      if (mine !== turn.current) return null;
      const line = copyLine(plan.argv, useWorkspace.getState().environment?.shell, plan.make, plan.then);
      setShown(line === null ? null : { line, plan });
      setProblem(line === null ? t("hostCopy.shell") : null);
      return line;
    } catch (e) {
      if (mine === turn.current) {
        setShown(null);
        setProblem(describeError(e));
      }
      return null;
    } finally {
      if (mine === turn.current) setAsking(false);
    }
  }

  async function open() {
    const read = shown?.line;
    // Asked again: a file may have been made on this Mac since the line was drawn. Not for a folder,
    // which brings the names that were read here; its line refuses a name that is taken.
    const again = whole ? read : await compose();
    // On the way here each answer names another folder to arrive in: only a refusal counts there.
    if (!read || !again || (!down && again !== read)) return;
    const s = useWorkspace.getState();
    s.addPane({
      id: crypto.randomUUID(),
      title: t("hostCopy.pane", { host: alias }),
      cwd: s.environment?.project_root ?? ".",
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
      pendingCommand: read,
    });
    onOpened();
  }

  async function pick(directory: boolean) {
    try {
      const path = await choose({ directory, multiple: false });
      if (typeof path === "string") change({ local: path });
    } catch (e) {
      setProblem(describeError(e));
    }
  }

  return (
    <section
      aria-label={t("hostCopy.sheet", { host: alias })}
      className="flex min-w-0 flex-col gap-2 border-b px-4 py-3 text-xs"
      data-testid="host-copy-sheet"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <span className="text-sm font-medium">{t("hostCopy.sheet", { host: alias })}</span>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["hostCopy.from", "from_host", false],
            ["hostCopy.folder", "from_host", true],
            ["hostCopy.to", "to_host", false],
          ] as const
        ).map(([label, way, folder]) => {
          const on = asked.way === way && whole === folder;
          return (
            <Button
              key={label}
              size="xs"
              variant={on ? "secondary" : "outline"}
              aria-pressed={on}
              onClick={() => {
                setWhole(folder);
                change({ way, local: way === "from_host" ? "~/Downloads" : "" });
              }}
            >
              {t(label, { host: alias })}
            </Button>
          );
        })}
      </div>
      <form
        className="flex min-w-0 flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void compose();
        }}
      >
        <label className={FIELD}>
          {t(whole ? "hostCopy.remote.folder" : down ? "hostCopy.remote.from" : "hostCopy.remote.to", { host: alias })}
          <Input value={asked.remote} autoFocus onChange={(e) => change({ remote: e.target.value })} />
        </label>
        <div className="flex min-w-0 items-end gap-2">
          <label className={`${FIELD} flex-1`}>
            {t(down ? "hostCopy.local.into" : "hostCopy.local.what")}
            <Input value={asked.local} onChange={(e) => change({ local: e.target.value })} />
          </label>
          {!down && (
            <Button type="button" variant="outline" onClick={() => void pick(false)}>
              {t("hostCopy.pick.file")}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => void pick(true)}>
            {t("hostCopy.pick.folder")}
          </Button>
        </div>
        {down && (
          <label className={FIELD}>
            {t("hostCopy.name")}
            <Input value={asked.name} onChange={(e) => change({ name: e.target.value })} />
          </label>
        )}
        {whole && (
          <>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={leaveOut}
                onChange={(e) => {
                  setLeaveOut(e.target.checked);
                  change({});
                }}
              />
              {t("hostCopy.leaveOut")}
            </label>
            <p className="text-pretty text-muted-foreground" role="status">
              {t(asking ? "hostCopy.asking" : "hostCopy.asks", { host: alias })}
            </p>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>{t("hostCopy.cancel")}</Button>
          <Button type="submit" variant="outline">
            {t("hostCopy.show")}
          </Button>
        </div>
      </form>
      {problem && (
        <p role="alert" className="text-pretty text-destructive [overflow-wrap:anywhere]">
          {problem}
        </p>
      )}
      {shown && (
        <>
          <pre
            className="max-h-60 overflow-auto rounded-md border p-2 font-mono whitespace-pre-wrap [overflow-wrap:anywhere] select-text"
            data-testid="host-copy-line"
          >
            {shown.line}
          </pre>
          {shown.plan.notes.map((note) => (
            <p key={note} className="text-pretty [overflow-wrap:anywhere]">
              {note}
            </p>
          ))}
          <Names title={t("hostCopy.names", { n: shown.plan.names.length })} names={shown.plan.names} />
          <Names title={t("hostCopy.leftOut", { n: shown.plan.left_out.length })} names={shown.plan.left_out} />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="min-w-0 flex-1 text-pretty text-muted-foreground">{t("hostCopy.agree")}</span>
            <Button onClick={() => void open()}>{t("hostCopy.press")}</Button>
          </div>
        </>
      )}
    </section>
  );
}

/** Every one of them, as one text: a row each would be twenty thousand elements. */
export function Names({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null;
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-1">
      <span className="font-medium">{title}</span>
      <pre className="max-h-40 overflow-auto rounded-md border p-2 font-mono whitespace-pre-wrap [overflow-wrap:anywhere] select-text">
        {names.join("\n")}
      </pre>
    </section>
  );
}
