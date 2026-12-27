/**
 * A `.command` file opened from Finder (#985): the whole of it, where it is, and Run.
 *
 * Nothing runs by opening one. The press goes through `lib/steprunner.ts`, which is the one
 * place that sends Return, under the argument it makes for itself: every line was shown before.
 * What it submits is the file's own path, in a new tab, and just before that write the host
 * reads the file again and refuses unless it is the file on this sheet.
 */

import { useRef } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Literal } from "@/design/tervin/Literal";
import * as api from "../lib/api";
import { describeStepRun, livePorts, startStepRun, unseenIn, type StepRun } from "../lib/steprunner";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { paneAtPrompt, stepPaneAccess } from "./TerminalPane";

/**
 * How long a new tab's shell has to draw its first prompt. A line sent sooner is read by
 * whatever the person's startup files are asking. Twenty seconds is well past a slow login
 * shell, and a shell that needs longer is waiting for an answer in that tab.
 */
const FIRST_PROMPT_MS = 20_000;

/** Set from the press until the line is sent or refused, so the queue is not read meanwhile. */
let sending = false;

/** Show the file this window has been asked to open, if it is showing none. */
export async function showNextCommandFile(): Promise<void> {
  const free = () => !sending && useWorkspace.getState().commandFile === null;
  if (!free()) return;
  try {
    const next = await api.commandFileNext();
    if (next && free()) useWorkspace.setState({ commandFile: next });
  } catch (e) {
    useWorkspace.getState().pushNotice(describeError(e));
  }
}

/** Put the sheet away without running anything, and show the next file if one waits. */
export function dismissCommandFile(): void {
  const file = useWorkspace.getState().commandFile;
  if (!file) return;
  useWorkspace.setState({ commandFile: null });
  void api.commandFileClose(file.id).catch(() => {}).then(showNextCommandFile);
}

/** Wait for the tab's first prompt, or say why its shell cannot be given a line. */
async function readyForLine(paneId: string): Promise<string | null> {
  for (const end = Date.now() + FIRST_PROMPT_MS; Date.now() < end; ) {
    const pane = useWorkspace.getState().panes[paneId];
    if (!pane || pane.exited) return t("commandFile.tabEnded");
    // The default profile can open a shell on another machine, where this path is another file.
    if (pane.remote) return t("commandFile.remote");
    // A shell Tervin cannot observe is refused by the run itself, in the pane's own words.
    if (paneAtPrompt(paneId) || stepPaneAccess.observe(paneId).kind === "unobserved") return null;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return t("commandFile.noPrompt");
}

/** Run the file the sheet showed, in the tab `openTab` makes. Resolves once it is sent or refused. */
export async function runCommandFile(
  file: api.CommandFile,
  openTab: (cwd: string) => string,
): Promise<void> {
  const say = useWorkspace.getState().pushNotice;
  sending = true;
  useWorkspace.setState({ commandFile: null });
  try {
    const paneId = openTab(file.cwd);
    const unready = await readyForLine(paneId);
    if (unready) {
      say(t("commandFile.notRun", { path: file.path, reason: unready }));
      return;
    }
    const live = livePorts(stepPaneAccess);
    let last: StepRun | null = null;
    let sent = false;
    await new Promise<void>((settled) => {
      const run = startStepRun(
        {
          name: file.path,
          paneId,
          cwd: file.cwd,
          steps: [{ name: null, command: file.line }],
          // A person pressed Run on the sheet; the file is not one of the project's.
          origin: null,
        },
        {
          ...live,
          async submit(...step) {
            await api.commandFileCheck(file.id, file.seal);
            const written = live.submit(...step);
            if (!written) throw new Error(t("commandFile.tabEnded"));
            await written;
            sent = true;
            settled();
          },
          // Kept here and not in the store, which holds one sequence at a time: a file that
          // starts a server would hold every workflow back until it ended.
          report: (now) => {
            last = now;
          },
        },
      );
      void run.outcome.then(() => {
        // Once it is sent, how it went is the tab's to show.
        if (!sent && last) say(describeStepRun(last));
        settled();
      });
    });
  } finally {
    sending = false;
    void api.commandFileClose(file.id).catch(() => {}).then(showNextCommandFile);
  }
}

export function CommandFileSheet({
  file,
  openTab,
}: {
  file: api.CommandFile;
  openTab: (cwd: string) => string;
}) {
  const cancel = useRef<HTMLButtonElement | null>(null);
  // The path is what is typed at the prompt, so a name that hides part of itself is refused.
  const hidden = unseenIn(file.path + (file.target ?? ""));
  const refused =
    file.refused ?? (hidden.length > 0 ? t("commandFile.hiddenName", { marks: hidden.join(", ") }) : null);
  const inText = unseenIn((file.text ?? "").replace(/[\n\t]/g, ""));
  const warnings = [
    file.from_internet === null
      ? null
      : file.from_internet
        ? t("commandFile.internetFrom", { app: file.from_internet })
        : t("commandFile.internet"),
    inText.length > 0 ? t("commandFile.hiddenText", { marks: inText.join(", ") }) : null,
    file.rules,
  ].filter((line) => line !== null);
  return (
    <Dialog open onOpenChange={(open) => !open && dismissCommandFile()}>
      <DialogContent
        aria-modal="true"
        initialFocus={cancel}
        data-testid="command-file"
        className="max-h-[85vh] w-[640px] max-w-[92vw] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 sm:max-w-[92vw]"
      >
        <DialogHeader className="border-b px-4 py-3 pr-10">
          <DialogTitle className="text-[15px] font-semibold">{t("commandFile.title")}</DialogTitle>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-4 py-3 text-xs [overflow-wrap:anywhere] select-text">
          <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [&_dd]:m-0 [&_dt]:text-muted-foreground">
            <dt>{t("commandFile.where")}</dt>
            <dd><Literal text={file.path} testId="command-file-path" /></dd>
            {file.target && (
              <>
                <dt>{t("commandFile.target")}</dt>
                <dd><Literal text={file.target} testId="command-file-target" /></dd>
              </>
            )}
          </dl>
          {refused && <p role="alert" data-testid="command-file-refused" className="m-0">{refused}</p>}
          {warnings.map((line) => (
            <p key={line} data-testid="command-file-warning" className="m-0 flex items-start gap-2">
              <TriangleAlert aria-hidden className="mt-0.5 size-3.5 flex-none" />
              <span>{line}</span>
            </p>
          ))}
          {file.text !== null && (
            <pre data-testid="command-file-text" className="m-0 rounded-lg border bg-terminal p-3 text-terminal-foreground whitespace-pre-wrap">
              <Literal text={file.text} preserveNewlines />
            </pre>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t bg-muted/50 px-4 py-3">
          {!refused && (
            <span className="min-w-0 flex-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {t("commandFile.what", { cwd: file.cwd })} <Literal text={file.line} testId="command-file-line" />
            </span>
          )}
          <Button ref={cancel} variant="outline" onClick={dismissCommandFile}>
            {t(refused ? "commandFile.close" : "commandFile.cancel")}
          </Button>
          {!refused && (
            <Button data-testid="command-file-run" onClick={() => void runCommandFile(file, openTab)}>
              {t("commandFile.run")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
