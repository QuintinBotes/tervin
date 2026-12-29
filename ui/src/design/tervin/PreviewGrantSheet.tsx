/**
 * The grant sheet: the person's press that lets one running Thread drive one preview (spec
 * 044, security design D7 and "What the person sees" 2). It names the address in full and
 * what the page may do with what the agent types; Refuse grants nothing. Drawn in the main
 * window only, never near the page.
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

export function PreviewGrantSheet({ address, opened, threads, error, onStart, onClose }: {
  address: string;
  opened: string;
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
      <DialogContent
        aria-modal="true"
        showCloseButton={false}
        className="max-h-[85vh] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{t("previewGrantSheet.letAnAgentDriveThis")}</DialogTitle>
          <DialogDescription>
            <span className="mb-2 block font-mono text-foreground [overflow-wrap:anywhere]">
              {opened}
            </span>{t("previewGrantSheet.startOpensANewWindow")}{" "}<span className="font-mono text-foreground">{address}</span>{t("previewGrantSheet.thePageCanSendWhat")}</DialogDescription>
        </DialogHeader>
        {threads.length > 0 ? (
          <fieldset disabled={starting} className="flex min-w-0 flex-col gap-2">
            <legend className="mb-2 text-xs font-medium text-muted-foreground">{t("previewGrantSheet.chooseARunningThread")}</legend>
            {threads.map(({ id, name }) => (
              <label key={id} className="flex items-center gap-2 [overflow-wrap:anywhere]">
                <input
                  type="radio"
                  name="preview-thread"
                  className="accent-primary"
                  checked={chosen === id}
                  onChange={() => setChosen(id)}
                />
                {name}
              </label>
            ))}
          </fieldset>
        ) : (
          <p className="m-0 text-muted-foreground">{t("previewGrantSheet.noThreadIsRunning")}</p>
        )}
        {error && <p role="alert" className="m-0 text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" disabled={starting} onClick={onClose}>{t("previewGrantSheet.refuse")}</Button>
          <Button disabled={!selected || starting} onClick={() => void start()}>
            {starting ? t("previewGrantSheet.starting") : t("previewGrantSheet.start")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
