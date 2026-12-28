/**
 * A fenced block in a document: its text, a way to put it at the prompt, and a diagram where the
 * block is Mermaid (#1014).
 *
 * The last two are the file panel's alone, which says so through {@link InFilePanel}: the same renderer
 * draws what a language server says in a hover box, and that is not a file somebody opened.
 */

import { createContext, useContext, useEffect, useState } from "react";
import type { MdBlock } from "../lib/markdown";
import { drawDiagram, type Diagram } from "../lib/diagram";
import { describeError, themeIsDark, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { Button } from "@/components/ui/button";
import { Picture } from "./PictureFile";
import { paneAtItsPrompt, paneWriteRefusal, writeToPane } from "./TerminalPane";

/** Closes the panel a document is in, or null where the document is in no panel. */
export const InFilePanel = createContext<(() => void) | null>(null);

// A command line is wrapped rather than clipped: a reader who cannot see the end of a
// command cannot check it, and this panel exists for checking things.
export const CODE_BLOCK =
  "m-0 overflow-x-auto rounded-md border bg-background p-2 font-mono text-sm leading-normal break-words whitespace-pre-wrap";

export function CodeBlock({ block }: { block: Extract<MdBlock, { kind: "code" }> }) {
  const leave = useContext(InFilePanel);
  const source = (
    <pre className={CODE_BLOCK} data-testid="markdown-code">
      {block.text}
    </pre>
  );
  if (leave !== null && block.closed && block.language?.toLowerCase() === "mermaid") {
    return <MermaidBlock text={block.text} source={source} />;
  }
  return (
    <div className="flex min-w-0 flex-col">
      {source}
      {!block.closed && (
        // The file, not the viewer: a fence that never closed means everything
        // after it was read as code, and the reader should know which it is.
        <span className="text-xs text-foreground">
          This fence is not closed in the file, so everything after it is shown as code.
        </span>
      )}
      {leave !== null && block.closed && block.text.trim() !== "" && (
        <Button
          size="xs"
          variant="ghost"
          className="self-end text-muted-foreground"
          data-testid="code-to-prompt"
          title={t("viewer.code.prompt.why")}
          onClick={() => {
            const why = putAtPrompt(block.text);
            if (why === null) leave();
            else useWorkspace.getState().pushNotice(why);
          }}
        >
          {t("viewer.code.prompt")}
        </Button>
      )}
    </div>
  );
}

/** Type `text` at the focused pane's prompt, with no Return, or answer why nothing was typed. */
function putAtPrompt(text: string): string | null {
  const s = useWorkspace.getState();
  const paneId = s.tabs.find((tab) => tab.id === s.activeTabId)?.activePaneId ?? null;
  if (paneId === null) return t("viewer.code.noPane");
  if (s.panes[paneId]?.secureInput) return t("viewer.code.password");
  // A full-screen program is one of the things that is not a prompt.
  if (!paneAtItsPrompt(paneId)) return t("viewer.code.noPrompt");
  const wrote = writeToPane(paneId, text);
  if (wrote !== "written") {
    return paneWriteRefusal(wrote, t("app.notice.noShellForText"), t("viewer.code.lines"));
  }
  s.setSurface("terminal");
  return null;
}

function MermaidBlock({ text, source }: { text: string; source: React.ReactNode }) {
  const [drawn, setDrawn] = useState<{ of: string; diagram: Diagram } | { of: string; why: string } | null>(null);
  const dark = useWorkspace((s) => themeIsDark(s.appearance.theme, s.systemAppearance));
  useEffect(() => {
    let current = true;
    drawDiagram(text).then(
      (diagram) => current && setDrawn({ of: text, diagram }),
      (e) => current && setDrawn({ of: text, why: describeError(e) }),
    );
    return () => {
      current = false;
    };
  }, [text, dark]);
  // An answer about the text this block held a moment ago is not one about this text.
  const now = drawn?.of === text ? drawn : null;
  if (now !== null && "diagram" in now) {
    const { svg, width, height } = now.diagram;
    return (
      <div data-testid="diagram">
        <Picture of={svg} type="image/svg+xml" alt={t("viewer.diagram.alt")} size={{ width, height }} />
      </div>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {source}
      {now !== null && (
        <span className="text-xs break-words whitespace-pre-wrap text-foreground" data-testid="diagram-broken">
          {t("viewer.diagram.broken", { why: now.why })}
        </span>
      )}
    </div>
  );
}
