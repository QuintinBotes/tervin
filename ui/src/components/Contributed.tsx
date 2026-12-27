/**
 * What a sidecar or an extension's program put on a pane or a Task, where it belongs (#956).
 *
 * The program's name, which Tervin supplies, always stands before what it says, and what does not
 * fit is taken from the claim before the name. No tone is the attention colour or a verdict's: a
 * warning is a triangle and weight, anything else a puzzle piece. Nothing here can be pressed, and
 * nothing is a live region, so a program that writes often interrupts nobody.
 *
 * Each part reads only its own target from `lib/contributions.ts`, and is a leaf: a change draws
 * this again and not the header, the terminal or the board around it.
 */

import { Puzzle, TriangleAlert } from "lucide-react";
import { Runs } from "@/design/tervin/Literal";
import type { SidecarBadge } from "../lib/api";
import { useContributed, type Contributed } from "../lib/contributions";
import { visibleRuns } from "../lib/layouts";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";

/** The most a pane's header draws. Two names and their texts are about what a split leaves room for. */
const IN_HEADER = 2;
/** The most rows of one program a card draws. A card is one of a column's, and Settings has them all. */
const ON_CARD = 3;

const FROM = { sidecar: "contributions.from", extension: "contributions.extension.from" } as const;

/** Text for a tooltip and a screen reader, with the code points {@link Theirs} draws written out. */
const plain = (text: string) =>
  visibleRuns(text)
    .map((run) => (typeof run === "string" ? run : `[${run.escape}]`))
    .join("");

function sentence({ by, name, badge }: Contributed): string {
  const from = t(FROM[by], { name: plain(name) });
  if (!badge) return from;
  const text = plain(badge.text);
  return t(badge.tone === "warn" ? "contributions.said.warn" : "contributions.said", { from, text });
}

function Glyph({ tone }: { tone?: SidecarBadge["tone"] }) {
  const Icon = tone === "warn" ? TriangleAlert : Puzzle;
  return <Icon aria-hidden data-tone={tone} className="size-3.5 shrink-0" />;
}

/** The program's own characters: an invisible one is drawn as its code point. */
function Theirs({ text }: { text: string }) {
  return (
    <bdi>
      <Runs text={text} />
    </bdi>
  );
}

/** In a pane's header: one badge for each program, two of them drawn and the rest counted. */
export function PaneContributed({ paneId }: { paneId: string }) {
  const target = useWorkspace((s) => s.panes[paneId]?.backendId);
  const all = useContributed(target);
  if (all.length === 0) return null;
  const said = all.map(sentence);
  return (
    <span
      data-testid="pane-head-contributed"
      title={said.join("\n")}
      className="inline-flex min-w-0 items-center gap-1.5 overflow-hidden font-sans"
    >
      <span className="sr-only">{said.join(". ")}</span>
      {all.slice(0, IN_HEADER).map(
        ({ by, name, badge }) =>
          badge && (
            <span
              key={`${by} ${name}`}
              aria-hidden
              className="inline-flex h-[22px] min-w-0 items-center gap-1 overflow-hidden rounded-full border border-terminal-border px-2"
            >
              <Glyph tone={badge.tone} />
              <span className="max-w-[16ch] shrink-0 truncate text-terminal-muted">
                <Theirs text={name} />
              </span>
              <span className={badge.tone === "warn" ? "min-w-0 truncate font-semibold" : "min-w-0 truncate"}>
                <Theirs text={badge.text} />
              </span>
            </span>
          ),
      )}
      {all.length > IN_HEADER && (
        <span aria-hidden className="shrink-0 text-terminal-muted">
          +{all.length - IN_HEADER}
        </span>
      )}
    </span>
  );
}

/** On a Task's card: each program's name, its badge and its first rows, which do nothing. */
export function TaskContributed({ taskId }: { taskId: string }) {
  const all = useContributed(taskId);
  if (all.length === 0) return null;
  return (
    // Not the card's to press or to be picked up by: an outsider's row does nothing (spec 041).
    <div
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      data-testid="board-card-contributed"
      className="flex flex-col gap-1 text-xs text-muted-foreground [overflow-wrap:anywhere]"
    >
      {all.map((entry) => (
        <div key={`${entry.by} ${entry.name}`} className="flex flex-col gap-0.5">
          <span className="flex items-center gap-1">
            <Glyph tone={entry.badge?.tone} />
            <span className="sr-only">{sentence(entry)}</span>
            <span aria-hidden className="min-w-0">
              <Theirs text={entry.name} />
              {entry.badge && (
                <>
                  {": "}
                  <span className={entry.badge.tone === "warn" ? "font-semibold text-foreground" : "text-foreground"}>
                    <Theirs text={entry.badge.text} />
                  </span>
                </>
              )}
            </span>
          </span>
          {entry.rows.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 pl-4.5">
              {entry.rows.slice(0, ON_CARD).map((row) => (
                <li key={`${row.list}\u0000${row.id}`} className="flex flex-wrap gap-x-2">
                  <span className="text-foreground">
                    <Theirs text={row.main} />
                  </span>
                  {row.tag && <Theirs text={row.tag} />}
                  {row.sub && <Theirs text={row.sub} />}
                </li>
              ))}
              {entry.rows.length > ON_CARD && (
                <li>{t("contributions.more", { n: entry.rows.length - ON_CARD })}</li>
              )}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
