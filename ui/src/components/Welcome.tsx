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
          <DialogDescription>
            A terminal first. Agents run beside your shell, and Tervin keeps a record of what each
            of them did.
          </DialogDescription>
        </DialogHeader>
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium">Where agents are started</h3>
          <p>
            From <strong>Agents</strong> (⌘3) or a card on <strong>Board</strong> (⌘2). An agent
            started there runs under Tervin Rules, in its own git worktree unless you choose the
            project directory.
          </p>
          <p>
            An agent you type into a pane yourself, such as <code>claude</code>, is recorded as a
            Thread but is not gated: Tervin sees what it does and cannot stop it.
          </p>
        </section>
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium">What “observed” means</h3>
          <p>
            Tervin saw the action and could not stop it. Where a runtime waits for Tervin's answer
            the interface says approved or denied; where it does not, it says observed, never
            approved.
          </p>
        </section>
        <section className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium">Off until you turn them on</h3>
          <ul className="list-disc pl-5">
            <li>External control: <code>tervin ctl</code> and AppleScript (Settings › Bridge)</li>
            <li>
              <code>tervin mcp</code>, and project files over MCP, each by its own switch (Settings ›
              Bridge)
            </li>
            <li>Touch ID in front of High and Critical approvals</li>
            <li>Banners raised by a program in a pane (Settings › Notifications)</li>
            <li>
              Token use, cost, machine load, tool versions, and each pane's Python environment, Node
              version and Kubernetes context (Settings › Readouts)
            </li>
          </ul>
          <p>Nothing leaves this machine that you did not attach.</p>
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
