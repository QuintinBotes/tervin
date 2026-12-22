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
  onClose,
  onFiled,
}: {
  from: NewTaskFrom | null;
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

  useEffect(() => {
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
  }, []);

  const file = async (event: FormEvent) => {
    event.preventDefault();
    if (filing) return;
    if (openedOn === null) {
      setProblem("The open project has not been read yet, so there is no board to file this on.");
      return;
    }
    setFiling(true);
    setProblem(null);
    try {
      const filed = await api.taskCreate(
        openedOn,
        {
          title,
          body: body || undefined,
          specId: specId || undefined,
          roleId: roleId || undefined,
        },
        criteria
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== "")
          .map((text) => ({ text })),
      );
      pushNotice(`Filed ${filed.task.key}.`);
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
            <DialogTitle>New task</DialogTitle>
            <DialogDescription>
              An agent launched on it is sent the title and the criteria. Under a Spec nobody has
              approved it waits in the backlog until somebody does.
            </DialogDescription>
          </DialogHeader>
          {/* What is drawn is what is being filed. */}
          <fieldset disabled={filing} className="contents">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${ids}title`} className={CAPTION}>
                Title
              </label>
              <Input
                id={`${ids}title`}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              {choice("Spec", "No Spec", specs, specId, setSpecId)}
              {choice("Role", "No Role", roles, roleId, setRoleId)}
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label htmlFor={`${ids}criteria`} className={CAPTION}>
                Acceptance criteria, one on each line
              </label>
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
                <label htmlFor={`${ids}body`} className={CAPTION}>
                  Notes from the Block
                </label>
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
                >
                  Ran in {from.cwd}. Kept on the Task. A launch does not send them to its agent; a
                  Grill, an Orbit run and the pull request draft include them.
                </p>
              </div>
            )}
          </fieldset>
          {problem !== null && (
            <p className="m-0 text-sm text-destructive [overflow-wrap:anywhere]" role="alert">
              {problem}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={filing} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={filing}>
              {filing ? "Filing…" : "File task"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
