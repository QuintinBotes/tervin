/**
 * The first-run page (#570): one screen on where agents start, what "observed" means, and
 * which switches ship off. Shown at the first launch, and again from Help in the palette
 * and the More menu.
 *
 * "Seen" is kept in `localStorage`, the store `lib/renderer.ts` already keeps per-machine
 * state in, and it is written when the page is closed rather than when it is drawn: a
 * launch that died before anybody read it shows it again.
 */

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
import { useWorkspace } from "@/lib/store";

const SEEN_KEY = "tervin.welcomed";

/** Whether this machine has closed the page before. Storage that throws counts as seen. */
export function welcomed(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    // A page that cannot be remembered would open at every launch.
    return true;
  }
}

/** Close the page and remember it was seen, whichever way it was closed. */
export function closeWelcome(): void {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // As above: unrememberable is treated as seen, so there is nothing to undo.
  }
  useWorkspace.getState().setWelcome(false);
}

export function Welcome() {
  return (
    <Dialog open onOpenChange={(open) => !open && closeWelcome()}>
      <DialogContent
        aria-modal="true"
        data-testid="welcome"
        className="max-h-[85vh] w-[600px] max-w-[92vw] overflow-y-auto sm:max-w-[92vw]"
      >
        <DialogHeader>
          <DialogTitle>{t("welcome.title")}</DialogTitle>
          <DialogDescription>{t("welcome.aTerminalFirstAgentsRun")}</DialogDescription>
        </DialogHeader>
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium">{t("welcome.whereAgentsAreStarted")}</h3>
          <p>{t("welcome.from")}{" "}<strong>{t("welcome.agents")}</strong>{" "}{t("welcome.n3OrACardOn")}{" "}<strong>{t("welcome.board")}</strong>{" "}{t("welcome.n2AnAgentStartedThere")}</p>
          <p>{t("welcome.anAgentYouTypeInto")}{" "}<code>claude</code>{t("welcome.isRecordedAsAThread")}</p>
        </section>
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium">{t("welcome.whatObservedMeans")}</h3>
          <p>{t("welcome.tervinSawTheActionAnd")}</p>
        </section>
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium">{t("welcome.offUntilYouTurnThem")}</h3>
          <ul className="list-disc pl-5">
            <li>{t("welcome.externalControl")}{" "}<code>tervin ctl</code>{" "}{t("welcome.andApplescriptSettingsBridge")}</li>
            <li>
              <code>tervin mcp</code>{t("welcome.andProjectFilesOverMcp")}</li>
            <li>{t("welcome.touchIdInFrontOf")}</li>
            <li>{t("welcome.bannersRaisedByAProgram")}</li>
            <li>{t("welcome.tokenUseCostMachineLoad")}</li>
          </ul>
          <p>{t("welcome.nothingLeavesThisMachineThat")}</p>
        </section>
        <DialogFooter>
          <Button data-testid="welcome-close" onClick={closeWelcome}>
            {t("welcome.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
