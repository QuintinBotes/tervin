/**
 * The line every terminal pane opens with (`design/screens/TerminalSplit.html`).
 *
 * The directory, the branch where git answered for that directory, then at the right what
 * the pane's agent is doing, and the split and close buttons. Drawn on a single pane too:
 * the folder and branch moved here from the top bar, and a pane that hid them until it was
 * split would leave them nowhere.
 *
 * **Presentational.** `TerminalPane`'s `PaneHead` reads the store and hands this what to
 * say; it lives here because Tailwind reads this folder and not that one. Set in the
 * terminal's face, as the design's pane is; the badges are the interface's.
 *
 * **The focused pane in a split carries a 2px line along its top, and says "focused" to a
 * screen reader.** A line is a shape as well as a colour, so the state is not colour alone.
 */

import type { PointerEvent, ReactNode } from "react";
import { Columns2, GitBranch, Pause, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { t } from "@/lib/strings";
import { StateGlyph, type GlyphState } from "./StateGlyph";

export interface PaneHeaderBranch {
  name: string;
  ahead: number;
  behind: number;
  /** A rebase or a merge mid-flight, as git names it. */
  operation: string | null;
  title: string;
}

/** One thing this pane's programs run in, as its shell said: a word for the kind, and its name (#1010). */
export interface PaneHeaderRunsIn {
  kind: "python" | "node" | "kube";
  text: string;
  title: string;
}

export interface PaneHeaderAgent {
  name: string;
  /** Null where Tervin cannot say what the agent is doing: the name is drawn alone. */
  state: GlyphState | null;
  /** Tervin can see this agent's actions but not stop them. */
  observed: boolean;
  /** The tier ("Worktree", "Container", "gVisor") or "Project directory", where Tervin placed the Thread and nothing contradicts it. */
  isolation: string | null;
  title: string;
  onOpen: (() => void) | null;
  /**
   * Commands the agent is running now, which are counted here and not drawn: a card inside
   * the live grid would take rows from the agent's own interface (spec 049, Q6's default).
   * They nest in its card when the command that launched it finishes.
   */
  commands?: number;
}

export function PaneHeader({
  nameId,
  name,
  renamed,
  renameField,
  onRename,
  where,
  whereTitle,
  branch,
  runsIn = [],
  waiting,
  agent,
  broadcast,
  zoom = null,
  keyPrefix,
  split,
  focused,
  onSplit,
  onClose,
  onDragStart = null,
  readouts,
  programStatus,
}: {
  /** The id `PaneTree` labels the pane's group by, so the name is always in the document. */
  nameId: string;
  name: string;
  /** A name somebody typed is drawn; the ordinal is for a screen reader only. */
  renamed: boolean;
  /** The rename field while a name is being typed, in the name's place. */
  renameField: ReactNode | null;
  onRename: () => void;
  /** What the program in this pane says about itself, in its own words. */
  programStatus?: ReactNode;
  where: string;
  whereTitle: string;
  branch: PaneHeaderBranch | null;
  runsIn?: PaneHeaderRunsIn[];
  /** An approval for this pane's Thread is pending, and drawn at the pane's foot. */
  waiting: boolean;
  agent: PaneHeaderAgent | null;
  broadcast: boolean;
  /**
   * This pane fills its tab and hides the others: how many, and how many of those want
   * you. Null when it is not zoomed (spec 051, US4).
   */
  zoom?: { hidden: number; waiting: number } | null;
  keyPrefix: string | null;
  split: boolean;
  focused: boolean;
  /** Null where there is no workspace to split into (the quick window). */
  onSplit: (() => void) | null;
  onClose: (() => void) | null;
  /**
   * A press on an empty part of the header, which becomes a drag of the pane once it has
   * travelled. Null where there is nowhere to move it to (the quick window).
   */
  onDragStart?: ((event: PointerEvent<HTMLElement>) => void) | null;
  readouts?: ReactNode;
}) {
  const marked = split && focused;
  return (
    <header
      data-testid="pane-head"
      data-focused={marked ? "" : undefined}
      onPointerDown={(event) => {
        // The left button only, never a ⌃-click (the context menu on macOS), and never a
        // press on a control, the rename field, the name or the directory: each of those is
        // pressed for itself, and one that wandered a few pixels must not move the pane.
        if (!onDragStart || event.button !== 0 || event.ctrlKey) return;
        const on = event.target as Element;
        if (on.closest("button, input, [data-testid=pane-head-name], [data-testid=pane-head-where]")) {
          return;
        }
        onDragStart(event);
      }}
      className={cn(
        "tv flex h-[34px] flex-none items-center gap-3.5 overflow-hidden border-b border-terminal-border bg-terminal pr-1.5 pl-3 font-mono text-xs whitespace-nowrap text-terminal-foreground",
        marked && "shadow-[inset_0_2px_0_var(--primary)]",
      )}
    >
      {renameField ?? (
        <span
          id={nameId}
          data-testid="pane-head-name"
          className={renamed ? "shrink-0 font-medium" : "sr-only"}
          onDoubleClick={onRename}
          title={t("paneHead.rename")}
        >
          {name}
        </span>
      )}
      {marked && (
        <span className="sr-only" data-testid="pane-head-focused">
          {t("paneHead.focused")}
        </span>
      )}
      {where && (
        <span
          className="min-w-0 overflow-hidden text-ellipsis font-medium"
          title={whereTitle}
          data-testid="pane-head-where"
          onDoubleClick={onRename}
        >
          {where}
        </span>
      )}
      {branch && (
        <span
          className="inline-flex min-w-0 items-center gap-1.5 text-terminal-muted"
          title={branch.title}
          data-testid="pane-head-branch"
        >
          <GitBranch aria-hidden className="size-3.5 shrink-0" />
          <span className="overflow-hidden text-ellipsis">{branch.name}</span>
          {branch.ahead > 0 && <span>{`↑${branch.ahead}`}</span>}
          {branch.behind > 0 && <span>{`↓${branch.behind}`}</span>}
          {branch.operation && <span>{`· ${branch.operation}`}</span>}
        </span>
      )}
      {runsIn.map(({ kind, text, title }) => (
        <span
          key={kind}
          className="min-w-0 overflow-hidden text-ellipsis text-terminal-muted"
          title={title}
          data-testid={`pane-head-${kind}`}
        >
          {text}
        </span>
      ))}
      {programStatus}
      {broadcast && (
        <span
          className="inline-flex h-[22px] items-center rounded-full border border-terminal-border px-2 font-sans font-medium"
          title={t("paneHead.broadcast.why")}
          data-testid="pane-head-broadcast"
        >
          {t("paneHead.broadcast")}
        </span>
      )}
      {zoom && (
        <span
          className="inline-flex h-[22px] items-center rounded-full border border-terminal-border px-2 font-sans font-medium"
          title={t("paneHead.zoomed.why", { n: zoom.hidden })}
          data-testid="pane-head-zoom"
        >
          {t("paneHead.zoomed", { n: zoom.hidden })}
          {zoom.waiting > 0 && (
            <>
              {" · "}
              <span className="text-attention-text" data-testid="pane-head-zoom-waiting">
                {t("paneHead.zoomed.waiting", { n: zoom.waiting })}
              </span>
            </>
          )}
        </span>
      )}
      {keyPrefix && (
        <span
          className="inline-flex h-[22px] items-center rounded-full border border-terminal-border px-2 font-sans font-medium"
          title={t("paneHead.keyPrefix.why", { chord: keyPrefix })}
          data-testid="pane-head-key-prefix"
        >
          {t("paneHead.keyPrefix", { chord: keyPrefix })}
        </span>
      )}
      <span className="min-w-2 flex-1" />
      {readouts}
      {waiting ? (
        <span
          className="inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-full bg-attention px-2 font-sans font-semibold text-attention-foreground"
          data-testid="pane-head-waiting"
        >
          <Pause aria-hidden className="size-3.5" />
          {t("glyph.waitingApproval")}
        </span>
      ) : (
        agent && <AgentState agent={agent} />
      )}
      {onSplit && (
        <button
          type="button"
          aria-label={t("paneHead.split")}
          title={t("paneHead.split")}
          data-testid="pane-head-split"
          onClick={onSplit}
          // The pane's own mousedown focuses the pane and then its terminal; a click on a
          // header control is not a request to type there.
          onMouseDown={(event) => event.stopPropagation()}
          className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-md text-terminal-muted hover:bg-terminal-card hover:text-terminal-foreground"
        >
          <Columns2 aria-hidden className="size-4" />
        </button>
      )}
      {onClose && (
        <button
          type="button"
          aria-label={t("paneHead.close")}
          title={t("paneHead.close")}
          data-testid="pane-head-close"
          onClick={onClose}
          onMouseDown={(event) => event.stopPropagation()}
          className="inline-flex size-[26px] shrink-0 items-center justify-center rounded-md text-terminal-muted hover:bg-terminal-card hover:text-terminal-foreground"
        >
          <X aria-hidden className="size-4" />
        </button>
      )}
    </header>
  );
}

function AgentState({ agent }: { agent: PaneHeaderAgent }) {
  const words = (
    <>
      {agent.state ? (
        <>
          {/* The name gives way and the state does not: at 400px it read "Runr". */}
          <span className="min-w-0 truncate">{agent.name}</span>
          <span className="inline-flex shrink-0 items-center gap-1">
            {" · "}
            <StateGlyph state={agent.state} />
          </span>
        </>
      ) : (
        agent.name
      )}
      {agent.observed && <span className="text-terminal-muted">{" · "}{t("glyph.observed")}</span>}
      {(agent.commands ?? 0) > 0 && (
        <span className="text-terminal-muted" data-testid="pane-head-agent-commands">
          {" · "}
          {t("paneHead.agentCommands", { n: agent.commands ?? 0 })}
        </span>
      )}
      {agent.isolation && (
        <span className="text-terminal-muted" data-testid="pane-head-isolation">
          {" · "}
          {agent.isolation}
        </span>
      )}
    </>
  );
  // 12 characters: a glyph and the longest state, which the path and branch give way to.
  const shape = "inline-flex min-w-[12ch] shrink items-center gap-1 overflow-hidden text-ellipsis";
  return agent.onOpen ? (
    <button
      type="button"
      className={cn(shape, "rounded-md px-1 hover:bg-terminal-card")}
      title={agent.title}
      data-testid="pane-head-agent"
      onClick={agent.onOpen}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {words}
    </button>
  ) : (
    <span className={shape} title={agent.title} data-testid="pane-head-agent">
      {words}
    </span>
  );
}
