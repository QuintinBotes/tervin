/**
 * The sheet that gives one running Thread sight of every agent (#1034). It says what the Thread
 * is shown and where that goes before the press that shows it.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/lib/strings";

export function AssistantSheet({ threads, error, onStart, onClose }: {
  threads: { id: string; name: string }[];
  error: string | null;
  onStart: (threadId: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  // If the chosen Thread ends while the sheet is open, never substitute another one.
  const selected = threads.find((thread) => thread.id === chosen);

  async function start() {
    if (!selected || starting) return;
    setStarting(true);
    if (await onStart(selected.id)) onClose();
    else setStarting(false);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !starting) onClose();
      }}
    >
      <DialogContent aria-modal="true" showCloseButton={false} className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("assistant.sheet.title")}</DialogTitle>
          <DialogDescription>
            <span className="mb-2 block">{t("assistant.sheet.sees")}</span>
            <span className="mb-2 block">{t("assistant.sheet.does")}</span>
            <span className="block">{t("assistant.sheet.until")}</span>
          </DialogDescription>
        </DialogHeader>
        {threads.length > 0 ? (
          <fieldset disabled={starting} className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 text-xs font-medium text-muted-foreground">{t("assistant.sheet.legend")}</legend>
            {threads.map(({ id, name }) => (
              <label key={id} className="flex items-center gap-2 [overflow-wrap:anywhere]">
                <input
                  type="radio"
                  name="assistant-thread"
                  className="accent-primary"
                  checked={chosen === id}
                  onChange={() => setChosen(id)}
                />
                {name}
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="m-0 text-muted-foreground">{t("assistant.sheet.empty")}</p>
        )}
        {error && <p role="alert" className="m-0 text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" disabled={starting} onClick={onClose}>{t("assistant.sheet.cancel")}</Button>
          <Button disabled={!selected || starting} onClick={() => void start()}>
            {starting ? t("assistant.sheet.starting") : t("assistant.sheet.start")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
