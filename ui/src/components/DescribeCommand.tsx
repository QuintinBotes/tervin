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
 * `writeToPane`: no Return, so it is never run.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, useWorkspace } from "../lib/store";
import { Button } from "./ui/button";
import { CommandDialog, CommandInput } from "./ui/command";
import { Shortcut } from "./Shortcut";
import { paneWriteRefusal, writeToPane } from "./TerminalPane";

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
  const inputRef = useRef<HTMLInputElement | null>(null);
  // An answer to an earlier question is dropped rather than shown under a later one.
  const asked = useRef(0);

  const close = useCallback(() => s.setDescribeCommand(false), [s]);
  // The endpoints that answered discovery: a model endpoint is the conversational tier.
  const endpoints = (s.agentsDiscovery?.discovered ?? []).filter(
    (d) => d.capabilities.tier === "conversational" && d.available,
  );
  const endpoint = endpoints.find((e) => e.runtime_id === chosen) ?? endpoints[0] ?? null;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function ask() {
    if (!endpoint || text.trim() === "") return;
    const mine = ++asked.current;
    setAnswer({ kind: "asking" });
    api
      .proposeCommandLine(endpoint.runtime_id, text)
      .then((line) => mine === asked.current && setAnswer({ kind: "line", line }))
      .catch((e) => mine === asked.current && setAnswer({ kind: "failed", reason: describeError(e) }));
  }

  function fill(line: string) {
    const tab = s.tabs.find((t) => t.id === s.activeTabId);
    const paneId = tab?.activePaneId;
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

  return (
    <CommandDialog label="Describe a command" onClose={close} className="w-[760px]">
      <CommandInput
        ref={inputRef}
        data-testid="describe-command-input"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (answer.kind === "line" && e.metaKey) fill(answer.line);
            else ask();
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
        {s.agentsDiscovery === null ? (
          <div data-testid="describe-command-pending" className="text-muted-foreground">
            Looking for model endpoints.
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
                  onClick={() => setChosen(e.runtime_id)}
                >
                  {e.display_name}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground" data-testid="describe-command-sends">
              Sends only what you typed above, with an instruction asking for one line, to{" "}
              {endpoint.display_name}, using the first model it lists. Agents that can act are
              not offered here.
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
              <code
                data-testid="describe-command-line"
                className="block overflow-x-auto rounded border px-2 py-1 font-mono whitespace-pre"
              >
                {answer.line}
              </code>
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
          onClick={ask}
        >
          Ask
        </Button>
        <Button
          size="sm"
          data-testid="describe-command-fill"
          disabled={answer.kind !== "line"}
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
