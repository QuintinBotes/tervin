/**
 * The lines under a side tab's name (#974): folder and branch, what changed and the pull request,
 * and what its agent is doing.
 *
 * Presentational: `surfaces/terminal/sidetabs.ts` decides every value. Each state is a glyph and a
 * word, and an answer that is old or was never read says so in words.
 */

import {
  Folder,
  GitBranch,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  type LucideIcon,
} from "lucide-react";
import { t } from "@/lib/strings";
import { Input } from "@/components/ui/input";
import { StateGlyph, type GlyphState } from "./StateGlyph";

type PullState = "open" | "draft" | "closed" | "merged" | "unread";

export interface SideTabRow {
  folder: { name: string; title: string } | null;
  branch: { name: string; old: boolean; title: string } | null;
  /** `added` and `removed` are null where the lines were not counted; `files` is git's own count. */
  changes: { added: number | null; removed: number | null; files: number; old: boolean; title: string } | null;
  pull: { number: number | null; state: PullState; old: boolean; title: string } | null;
  /** `state` is null where Tervin cannot say what the agent is doing: the name is drawn alone. */
  agent: { name: string; state: GlyphState | null; more: number } | null;
}

const PULL_ICON: Record<PullState, LucideIcon> = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  closed: GitPullRequestClosed,
  merged: GitMerge,
  unread: GitPullRequest,
};

const LINE = "flex w-full min-w-0 items-center gap-1.5";

export function SideTabFacts({ row }: { row: SideTabRow }) {
  const { folder, branch, changes, pull, agent } = row;
  if (!folder && !branch && !changes && !pull && !agent) return null;
  const PullIcon = PULL_ICON[pull?.state ?? "open"];
  const old = <span className="flex-none">{t("sideTab.old")}</span>;
  return (
    <span
      data-testid="side-tab-facts"
      className="flex w-full min-w-0 flex-none flex-col gap-0.5 text-left text-xs font-normal text-muted-foreground"
    >
      {folder && (
        <span className={LINE} title={folder.title} data-fact="folder">
          <Folder aria-hidden className="size-3 flex-none" />
          <span className="truncate">{folder.name}</span>
        </span>
      )}
      {branch && (
        <span className={LINE} title={branch.title} data-fact="branch">
          <GitBranch aria-hidden className="size-3 flex-none" />
          <span className="truncate">{branch.name}</span>
          {branch.old && old}
        </span>
      )}
      {changes && (
        <span className={`${LINE} tabular-nums`} title={changes.title} data-fact="changes">
          {changes.added === null || changes.removed === null ? (
            t("sideTab.files", { n: changes.files })
          ) : changes.files === 0 ? (
            t("sideTab.clean")
          ) : (
            <>
              <span aria-hidden className="text-success">{`+${changes.added}`}</span>
              <span aria-hidden className="text-destructive">{`−${changes.removed}`}</span>
              <span className="sr-only">{t("sideTab.lines", { added: changes.added, removed: changes.removed })}</span>
            </>
          )}
          {changes.old && old}
        </span>
      )}
      {pull && (
        <span className={LINE} title={pull.title} data-fact="pull">
          <PullIcon aria-hidden className="size-3 flex-none" />
          <span className="truncate">
            {pull.number !== null && `#${pull.number} `}
            {t(`sideTab.pull.${pull.state}`)}
          </span>
          {pull.old && old}
        </span>
      )}
      {agent && (
        <span className={LINE} data-fact="agent">
          <span className="truncate">{agent.name}</span>
          {agent.state && <StateGlyph state={agent.state} className="flex-none gap-1" />}
          {agent.more > 0 && <span className="flex-none">{t("sideTab.moreAgents", { n: agent.more })}</span>}
        </span>
      )}
    </span>
  );
}

/** The box that filters the side tabs. Escape empties it and Return goes to the first tab left. */
export function SideTabSearch({
  value,
  onChange,
  onFirst,
  note,
}: {
  value: string;
  onChange: (value: string) => void;
  onFirst: () => void;
  /** How many tabs are drawn and whether a hidden one waits, or null while nothing is typed. */
  note: string | null;
}) {
  return (
    <div className="flex flex-none flex-col gap-1 px-1.5 pt-1.5">
      <Input
        type="search"
        data-side-tab-search=""
        value={value}
        aria-label={t("sideTab.search")}
        placeholder={t("sideTab.search")}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onChange("");
          else if (e.key === "Enter") onFirst();
          else return;
          e.preventDefault();
        }}
        className="h-7 text-xs md:text-xs"
      />
      <span role="status" className="px-1 text-xs text-muted-foreground empty:hidden">
        {note}
      </span>
    </div>
  );
}
