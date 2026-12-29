/**
 * New task: a title, its Spec, its Role and its acceptance criteria.
 *
 * No field for a Task's body unless a Block filled one in (spec 012 US5): a launch sends its
 * agent the title and the criteria and not the body. What a Block gave is drawn and may be
 * edited, because nothing is filed that the person was not shown.
 *
 * The host files the card and its criteria in one write and decides the status and the key,
 * so a refusal means no card, and the sheet stays open with what was typed.
 */

import { useEffect, useId, useState, type FormEvent } from "react";
import { HostPlace } from "@/components/HostNote";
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
import { Picker, type PickerRow } from "@/design/tervin/Picker";
import { RoleTile } from "@/design/tervin/roles";
import * as api from "../../lib/api";
import type { NewTaskFrom } from "../../lib/blocktask";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "@/lib/strings";

const FIELD =
  "w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
const CAPTION = "text-xs font-medium text-muted-foreground";
const NONE = "";

/** A list for a picker, or the sentence saying it could not be read. */
interface Choices {
  rows: PickerRow[];
  problem: string | null;
}
const READING: Choices = { rows: [], problem: null };

export function NewTask({
  from,
  there,
  onClose,
  onFiled,
}: {
  from: NewTaskFrom | null;
  /** The kept shell whose folder it is filed for, on another machine: no Spec and no Role is there. */
  there?: { session: string; host: string; folder: string };
  onClose: () => void;
  onFiled: () => void;
}) {
  const ids = useId();
  const projectKey = useWorkspace((s) => s.environment?.project_key ?? null);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  // The project this sheet was opened on. Sent rather than the current one, so a switch
  // while it is open is the host's to refuse.
  const [openedOn] = useState(projectKey);
  const [title, setTitle] = useState(from?.title ?? "");
  const [body, setBody] = useState(from?.body ?? "");
  const [criteria, setCriteria] = useState("");
  const [specId, setSpecId] = useState(NONE);
  const [roleId, setRoleId] = useState(NONE);
  const [specs, setSpecs] = useState(READING);
  const [roles, setRoles] = useState(READING);
  const [problem, setProblem] = useState<string | null>(null);
  const [filing, setFiling] = useState(false);

  const elsewhere = there !== undefined;
  useEffect(() => {
    if (elsewhere) return;
    let current = true;
    const listed = (read: Promise<PickerRow[]>, put: (choices: Choices) => void) =>
      void read
        .then((rows) => ({ rows, problem: null }))
        .catch((e: unknown) => ({ rows: [], problem: describeError(e) }))
        .then((choices) => {
          if (current) put(choices);
        });
    listed(
      api.specList().then((found) =>
        // A spec-kit feature has no board row to file under.
        found
          .filter((spec) => !spec.speckit)
          .map((spec) => ({ id: spec.id, label: spec.title, note: spec.status })),
      ),
      setSpecs,
    );
    listed(
      api.roleList().then((found) =>
        found.map(({ role }) => ({
          id: role.id,
          label: role.name,
          icon: role.glyph ? <RoleTile role={role.glyph} colour={role.colour} /> : undefined,
        })),
      ),
      setRoles,
    );
    return () => {
      current = false;
    };
  }, [elsewhere]);

  const file = async (event: FormEvent) => {
    event.preventDefault();
    if (filing) return;
    if (!there && openedOn === null) {
      setProblem(t("newTask.theOpenProjectHasNot"));
      return;
    }
    setFiling(true);
    setProblem(null);
    try {
      const lines = criteria
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== "");
      const filed = there
        ? await api.remoteBoardFile(there.session, title, lines)
        : await api.taskCreate(
            openedOn!,
            {
              title,
              body: body || undefined,
              specId: specId || undefined,
              roleId: roleId || undefined,
            },
            lines.map((text) => ({ text })),
          );
      pushNotice(t("newTask.filed", { key: filed.task.key }));
      onFiled();
      onClose();
    } catch (e: unknown) {
      setProblem(describeError(e));
      setFiling(false);
    }
  };

  const choice = (
    caption: string,
    none: string,
    from: Choices,
    value: string,
    put: (id: string) => void,
  ) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className={CAPTION}>{caption}</span>
      <Picker
        label={caption}
        placeholder={none}
        value={value}
        groups={[{ label: caption, rows: [{ id: NONE, label: none }, ...from.rows] }]}
        onChange={put}
      />
      {from.problem !== null && <p className="m-0 text-xs text-muted-foreground">{from.problem}</p>}
    </div>
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !filing) onClose();
      }}
    >
      <DialogContent
        aria-modal="true"
        className="max-h-[85vh] w-[560px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]"
      >
        <form className="flex flex-col gap-4" onSubmit={(event) => void file(event)}>
          <DialogHeader>
            <DialogTitle>{t("newTask.newTask")}</DialogTitle>
            <DialogDescription>
              {there ? t("newTask.there", { host: there.host }) : t("newTask.anAgentLaunchedOnIt")}
            </DialogDescription>
            {there && <HostPlace host={there.host} folder={there.folder} />}
          </DialogHeader>
          {/* What is drawn is what is being filed. */}
          <fieldset disabled={filing} className="contents">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${ids}title`} className={CAPTION}>{t("newTask.title")}</label>
              <Input
                id={`${ids}title`}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            {!there && <div className="grid grid-cols-2 gap-4">
              {choice(t("newTask.spec"), t("newTask.noSpec"), specs, specId, setSpecId)}
              {choice(t("newTask.role"), t("newTask.noRole"), roles, roleId, setRoleId)}
            </div>}
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${ids}criteria`} className={CAPTION}>{t("newTask.acceptanceCriteriaOneOnEach")}</label>
              <textarea
                id={`${ids}criteria`}
                className={FIELD}
                rows={4}
                value={criteria}
                onChange={(event) => setCriteria(event.target.value)}
              />
            </div>
            {from !== null && (
              <div className="flex min-w-0 flex-col gap-1.5">
                <label htmlFor={`${ids}body`} className={CAPTION}>{t("newTask.notesFromTheBlock")}</label>
                <textarea
                  id={`${ids}body`}
                  aria-describedby={`${ids}from`}
                  className={FIELD}
                  rows={6}
                  value={body}
                  onChange={(event) => setBody(event.target.value)}
                />
                <p
                  id={`${ids}from`}
                  className="m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]"
                >{t("newTask.ranInKeptOnThe", { cwd: from.cwd })}</p>
              </div>
            )}
          </fieldset>
          {problem !== null && (
            <p className="m-0 text-sm text-destructive [overflow-wrap:anywhere]" role="alert">
              {problem}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={filing} onClick={onClose}>{t("newTask.cancel")}</Button>
            <Button type="submit" disabled={filing}>
              {filing ? t("newTask.filing") : t("newTask.fileTask")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
