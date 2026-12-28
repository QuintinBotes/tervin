/**
 * Describe a command in words and get one line to read (#566).
 *
 * The person types what they want, chooses which model endpoint answers, and asks. What is
 * sent is what they typed in this box and a fixed instruction asking for one line, and
 * nothing else: no directory, no history, no scrollback (`propose_command_line`). Only model
 * endpoints are offered, because an endpoint answers and cannot act, while an agent given the
 * same words could run something on its own.
 *
 * The line comes back to be read here, and "Fill the prompt" types it through
 * `writeToPane`: no Return, so it is never run. Only at a prompt the shell says it is at (#1008): a
 * pager reads every letter as a key of its own, one that keeps the ordinary screen too, and a question
 * for a password can look like no question at all. Anywhere else the line is here to copy.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { copyText, useMasked } from "../lib/cover";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Button } from "./ui/button";
import { CommandDialog, CommandInput } from "./ui/command";
import { Shortcut } from "./Shortcut";
import { paneAtItsPrompt, paneWriteRefusal, useAltScreen, writeToPane } from "./TerminalPane";

type Answer =
  | { kind: "idle" }
  | { kind: "asking" }
  | { kind: "line"; line: string }
  | { kind: "failed"; reason: string };

export function DescribeCommand() {
  const s = useWorkspace();
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer>({ kind: "idle" });
  // Discovery is read again when the box opens, so the endpoints offered are the ones
  // configured now rather than at launch, and a discovery that failed is said, not waited on.
  const [looked, setLooked] = useState<"looking" | "done">("looking");
  const inputRef = useRef<HTMLInputElement | null>(null);
  // An answer to an earlier question is dropped rather than shown under a later one.
  const asked = useRef(0);

  const masked = useMasked();
  const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;
  const fullScreen = useAltScreen(paneId);
  const secret = Boolean(paneId && s.panes[paneId]?.secureInput);
  // Looked at again and again, because a prompt is not state React has.
  const [ready, setReady] = useState(true);
  useEffect(() => {
    const look = () => setReady(paneId === null || paneAtItsPrompt(paneId));
    look();
    const timer = setInterval(look, 250);
    return () => clearInterval(timer);
  }, [paneId]);
  const held = secret
    ? t("describe.password")
    : fullScreen
      ? t("describe.fullScreen")
      : ready
        ? null
        : t("describe.noPrompt");

  const close = useCallback(() => s.setDescribeCommand(false), [s]);
  // The endpoints that answered discovery: a model endpoint is the conversational tier.
  const endpoints = (s.agentsDiscovery?.discovered ?? []).filter(
    (d) => d.capabilities.tier === "conversational" && d.available,
  );
  const endpoint = endpoints.find((e) => e.runtime_id === chosen) ?? endpoints[0] ?? null;

  function lookAgain() {
    setLooked("looking");
    void useWorkspace
      .getState()
      .refreshAgents()
      .finally(() => setLooked("done"));
  }

  useEffect(() => {
    inputRef.current?.focus();
    lookAgain();
  }, []);

  /** A new question: whatever was asked before is no longer the answer to it. */
  function forget() {
    asked.current++;
    setAnswer({ kind: "idle" });
  }

  function ask() {
    if (!endpoint || text.trim() === "" || answer.kind === "asking") return;
    const mine = ++asked.current;
    setAnswer({ kind: "asking" });
    api
      .proposeCommandLine(endpoint.runtime_id, text)
      .then((line) => mine === asked.current && setAnswer({ kind: "line", line }))
      .catch((e) => mine === asked.current && setAnswer({ kind: "failed", reason: describeError(e) }));
  }

  function fill(line: string) {
    // Asked again now: a program can have taken the screen, or asked, since this was drawn.
    if (held || (paneId && (!paneAtItsPrompt(paneId) || useWorkspace.getState().panes[paneId]?.secureInput))) {
      s.pushNotice(held ?? t("describe.taken"));
      return;
    }
    // The same rule as every picker: typed with no Return, and the box stays open when
    // nothing was typed so it does not look as if something was.
    const wrote = paneId ? writeToPane(paneId, line) : null;
    if (wrote !== "written") {
      s.pushNotice(
        wrote === null
          ? "There is no pane to send a command to."
          : paneWriteRefusal(
              wrote,
              "The focused pane has no shell this window can reach, so nothing was typed.",
            ),
      );
      return;
    }
    s.setSurface("terminal");
    close();
  }

  async function copy(line: string) {
    const copied = await copyText(line);
    if (copied !== undefined) s.pushNotice(t(copied ? "describe.copied" : "describe.notCopied"));
  }

  return (
    <CommandDialog label="Describe a command" onClose={close} className="w-[760px]">
      <CommandInput
        ref={inputRef}
        data-testid="describe-command-input"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          forget();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            // An IME candidate being accepted, or a held key, is not a request to send.
            if (e.nativeEvent.isComposing || e.repeat) return;
            // ⌘Enter fills an answer that is on screen and does nothing else; only Enter asks.
            if (e.metaKey) {
              if (answer.kind === "line") fill(answer.line);
            } else {
              ask();
            }
          } else if (e.key === "Escape") {
            e.preventDefault();
            close();
          }
        }}
        placeholder="Describe what the command should do"
        aria-label="Describe a command"
        spellCheck={false}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-3 p-4 text-sm">
        {looked === "looking" && s.agentsDiscovery === null ? (
          <div data-testid="describe-command-pending" className="text-muted-foreground">
            Looking for model endpoints.
          </div>
        ) : s.agentsDiscovery === null ? (
          <div data-testid="describe-command-unread" role="alert">
            Tervin could not find out which endpoints are running, so nothing can be asked yet.{" "}
            <Button variant="outline" size="sm" onClick={lookAgain}>
              Look again
            </Button>
          </div>
        ) : endpoint === null ? (
          <div data-testid="describe-command-none">
            <div data-slot="empty" className="max-w-[62ch] text-muted-foreground">
              No model endpoint is answering, so there is nothing to ask and nothing is sent.
              Start a local server such as LM Studio or Ollama, or add an endpoint in
              Settings, Agents: <Shortcut action="settings.open" otherwise="Settings in the command palette" />.
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Answered by">
              <span className="text-muted-foreground">Answered by</span>
              {endpoints.map((e) => (
                <Button
                  key={e.runtime_id}
                  variant={e.runtime_id === endpoint.runtime_id ? "secondary" : "outline"}
                  size="sm"
                  aria-pressed={e.runtime_id === endpoint.runtime_id}
                  onClick={() => {
                    setChosen(e.runtime_id);
                    forget();
                  }}
                >
                  {e.display_name}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground" data-testid="describe-command-sends">
              Sends only what you typed above, with an instruction asking for one line, to{" "}
              {endpoint.display_name}, using the first model it lists. Agents that can act are
              not offered here. The list was read when this box opened.
            </p>
            {answer.kind === "asking" && (
              <div className="text-muted-foreground">Asking {endpoint.display_name}.</div>
            )}
            {answer.kind === "failed" && (
              <div role="alert" data-testid="describe-command-failed">
                {endpoint.display_name} did not give a line: {answer.reason}
              </div>
            )}
            {answer.kind === "line" && (
              <div className="flex items-start gap-2">
                <code
                  data-testid="describe-command-line"
                  className="block min-w-0 flex-1 overflow-x-auto rounded border px-2 py-1 font-mono whitespace-pre"
                >
                  {masked(answer.line)}
                </code>
                <Button variant="outline" size="sm" onClick={() => void copy(answer.line)}>
                  {t("describe.copy")}
                </Button>
              </div>
            )}
            {held && (
              <p role="status" data-testid="describe-command-held" id="describe-command-held">
                {held}
              </p>
            )}
          </>
        )}
      </div>

      <div className="flex flex-none items-center gap-2 border-t px-3 py-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          Enter asks; ⌘Enter fills the prompt with the line as typed text. No Return is sent
          with it; your shell&rsquo;s key bindings apply.
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={!endpoint || text.trim() === "" || answer.kind === "asking"}
          title={
            !endpoint
              ? "No model endpoint answered, so there is nobody to ask."
              : text.trim() === ""
                ? "Type what the command should do first."
                : answer.kind === "asking"
                  ? `Already asking ${endpoint.display_name}.`
                  : undefined
          }
          onClick={ask}
        >
          Ask
        </Button>
        <Button
          size="sm"
          data-testid="describe-command-fill"
          disabled={answer.kind !== "line" || held !== null}
          aria-describedby={held ? "describe-command-held" : undefined}
          title={held ?? (answer.kind !== "line" ? "There is no line to fill yet: ask first." : undefined)}
          onClick={() => answer.kind === "line" && fill(answer.line)}
        >
          Fill the prompt
        </Button>
        <Button variant="outline" size="sm" onClick={close}>
          Close
        </Button>
      </div>
    </CommandDialog>
  );
}
