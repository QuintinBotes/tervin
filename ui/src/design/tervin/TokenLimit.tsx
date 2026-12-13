/**
 * A Task's token limit: where the person sets it, and where the agent it stopped asks (#111).
 */

import { useId, useRef, useState, type ReactNode } from "react";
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
import * as api from "@/lib/api";
import { describeError, useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";

/** A whole number of tokens as somebody types one, `50,000` included, or null. */
function tokensIn(text: string): number | null {
  const digits = text.replace(/[,\s]/g, "");
  // Digits alone: `Number` reads the `50.000` some places write for fifty thousand as fifty.
  const n = /^\d+$/.test(digits) ? Number(digits) : 0;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function LimitField({ text, onText, children }: {
  text: string; onText: (text: string) => void; children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs">{t("tokenLimit.field")}</label>
      <div className="flex flex-wrap items-center gap-2">
        <Input id={id} value={text} inputMode="numeric" className="w-40"
          onChange={(event) => onText(event.target.value)} />
        {children}
      </div>
    </div>
  );
}

/** Raise the limit that holds this request, or stop the agent. Nothing for any other request. */
export function RaiseTokenLimit({ request }: { request: api.ApprovalRequest }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const limit = request.limit;
  if (!limit) return null;
  const next = tokensIn(text);
  // At or below what is used, the same action would be held again at once.
  const enough = next !== null && next > limit.used;
  const { refreshApprovals, resolveApproval, pushNotice } = useWorkspace.getState();

  async function act(work: () => Promise<unknown>) {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      pushNotice(describeError(e));
    }
    setBusy(false);
  }

  return (
    <form
      data-testid="token-limit-raise"
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!enough) return;
        void act(async () => {
          await api.taskTokenLimit(limit.task_id, next);
          await refreshApprovals();
        });
      }}
    >
      <LimitField text={text} onText={setText}>
        <Button type="submit" variant="outline" disabled={busy || !enough}>
          {t("tokenLimit.raise")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              await resolveApproval(request.id, { outcome: "deny", reason: t("tokenLimit.stop.reason") });
              // A request already answered elsewhere says nothing about what runs now.
              const { lastApprovalAnswer: said } = useWorkspace.getState();
              const denied = said?.requestId === request.id && said.result === "denied";
              if (denied && request.thread_id) await api.threadInterrupt(request.thread_id);
            })
          }
        >
          {t("tokenLimit.stop")}
        </Button>
      </LimitField>
      {!enough && (
        <span className="text-xs">{t("tokenLimit.raise.above", { used: limit.used.toLocaleString() })}</span>
      )}
    </form>
  );
}

/** The Task's limit, set by its owner. Closed where `task` is null. */
export function TokenLimitDialog({ task, onSave, onClose }: {
  task: { id: string; key: string; limit: number | null } | null;
  onSave: (limit: number | null) => void;
  onClose: () => void;
}) {
  // Kept past the close, which is when focus goes back to the card it was about.
  const about = useRef<string | null>(null);
  if (task) about.current = task.id;
  return (
    <Dialog open={task !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent aria-modal="true" className="w-[440px] max-w-[92vw] sm:max-w-[92vw]"
        finalFocus={() => document.querySelector<HTMLElement>(
          `[data-testid="board-card-${about.current}"] [data-slot="row-menu-trigger"]`,
        )}>
        {task && <LimitForm key={task.id} task={task} onSave={onSave} />}
      </DialogContent>
    </Dialog>
  );
}

function LimitForm({ task, onSave }: {
  task: { key: string; limit: number | null }; onSave: (limit: number | null) => void;
}) {
  const [text, setText] = useState(task.limit === null ? "" : String(task.limit));
  const off = text.trim() === "";
  const next = tokensIn(text);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (off || next !== null) onSave(off ? null : next);
      }}
    >
      <DialogHeader>
        <DialogTitle>{t("tokenLimit.title")}</DialogTitle>
        <DialogDescription>{task.key}</DialogDescription>
      </DialogHeader>
      <LimitField text={text} onText={setText} />
      <p className="m-0 text-xs text-muted-foreground">{t("tokenLimit.hint")}</p>
      {!off && next === null && (
        <p role="alert" className="m-0 text-xs">{t("tokenLimit.notANumber")}</p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={!off && next === null}>{t("tokenLimit.save")}</Button>
      </DialogFooter>
    </form>
  );
}
