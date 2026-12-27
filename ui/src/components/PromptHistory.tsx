/**
 * Prompt history.
 *
 * The thing nothing else keeps. A shell records what you typed; no agent records what
 * you *asked* it in a form you can search. A session ends and the conversation goes with
 * it — so "what did I ask about the auth timeout last week" has no answer anywhere,
 * which is the specific frustration this exists for.
 *
 * Searches user prompts and agent replies over SQLite FTS5. Reasoning passages are
 * excluded by the indexer: they are long, model-specific, and would bury the thing you
 * actually wrote under a model's thinking about it.
 *
 * ## Retention can be seen, and is asymmetric
 *
 * Agent history is kept for a window — thirty days by default — and the control for it
 * lives next to the results rather than buried in Settings, because a search that
 * silently cannot see beyond a month is worse than one that says where it stops.
 *
 * The audit log goes with it (#162). Blocks are never pruned, and the panel says so. A command and its output are small and
 * stay useful for years; a transcript is large and stops being useful quickly. Treating
 * them the same would throw away the valuable half to save the expensive one.
 */

import { useCallback, useEffect, useState } from "react";
import * as api from "../lib/api";
import { copyText, useMasked } from "../lib/cover";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { TriangleAlert } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Shortcut } from "./Shortcut";

/**
 * The width of the "you" / "agent" column, in pixels.
 *
 * Fixed, so that the prompt text starts on one edge down the whole list — a column that
 * sized itself would step in and out by the two words' difference and make a list of
 * forty results read as two lists. 44 holds "agent" at `--text-meta` with room to spare.
 *
 * A constant rather than a literal because the expanded row's indent is derived from it:
 * that indent was a hand-carried 66 against a real edge of 65 before this.
 */
const SPEAKER_COLUMN = 44;

export function PromptHistory() {
  const masked = useMasked();
  const s = useWorkspace();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<api.PromptHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [retention, setRetention] = useState<api.RetentionInfo | null>(null);
  /**
   * Why the retention row is missing, when it is missing because it was never read.
   *
   * The read used to end in `.catch(() => {})`, and the row is the only place in the
   * product where how long agent transcripts are kept can be seen or changed — so a
   * failed read removed the control, the current setting, and the sentence saying that
   * Blocks are not covered by it, and said nothing. A control that disappears is the
   * same defect as one that is dim and silent, minus the clue that it exists.
   */
  const [retentionUnread, setRetentionUnread] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const search = useCallback((text: string) => {
    setLoading(true);
    api
      .promptsSearch(text, 200)
      .then(setHits)
      .catch((e) => useWorkspace.getState().pushNotice(describeError(e)))
      .finally(() => setLoading(false));
  }, []);

  // Debounced, so typing does not run a query per keystroke. An empty box shows the
  // most recent rather than everything, which is the useful default when you are
  // looking for something you did earlier today.
  useEffect(() => {
    const handle = setTimeout(() => search(query.trim()), 140);
    return () => clearTimeout(handle);
  }, [query, search]);

  const readRetention = useCallback(
    () =>
      api
        .historyRetention()
        .then((info) => {
          setRetention(info);
          setRetentionUnread(null);
        })
        .catch((e) => {
          setRetention(null);
          setRetentionUnread(describeError(e));
        }),
    [],
  );
  useEffect(() => void readRetention(), [readRetention]);

  async function changeRetention(days: number) {
    try {
      const removed = await api.historySetRetention(days);
      await readRetention();
      // Says what was deleted. Silently discarding history on a settings change is the
      // kind of thing people discover much later and cannot undo.
      s.pushNotice(
        removed > 0
          ? `Kept the last ${days} days of agent history and removed ${removed} older event(s). Audit entries older than that are deleted in the background. Blocks were not touched.`
          : days === 0
            ? "Agent history and the audit log will be kept indefinitely."
            : `Agent history is kept for ${days} days, and none was old enough to remove. Audit entries older than that are deleted in the background.`,
      );
      search(query.trim());
    } catch (e) {
      s.pushNotice(describeError(e));
      // The setting is saved before anything is deleted by it, so it may be in force.
      void readRetention();
    }
  }

  return (
    <div className="tv flex h-full min-h-0 w-full flex-col">
      <div className="flex h-10 flex-none items-center gap-2.5 border-b px-4">
        <span className="text-xs font-medium text-muted-foreground">Prompts</span>
        <span className="min-w-0 flex-1 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground">
          {loading
            ? "Searching…"
            : hits.length === 0
              ? query
                ? "No matches"
                : "Nothing recorded yet"
              : `${hits.length} result${hits.length === 1 ? "" : "s"}`}
        </span>
      </div>

      <div className="flex-none px-3 py-2">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search what you asked, and what agents answered"
          aria-label="Search prompts"
          spellCheck={false}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {hits.length === 0 && !loading ? (
          <div data-slot="empty" className="max-w-[62ch] p-6 text-sm text-muted-foreground">
            {query ? (
              <>Nothing matches “{query}”. Search covers your prompts and what agents replied.</>
            ) : (
              <>
                No agent prompts recorded yet.{" "}
                <Shortcut action="thread.new" otherwise="New Thread on the Agents surface" />{" "}
                starts a Thread; its prompts and replies are kept here and searchable.
              </>
            )}
          </div>
        ) : (
          hits.map((hit) => {
            const mine = hit.kind === "user.prompted";
            const open = expanded === hit.event_id;
            return (
              <div
                key={hit.event_id}
                className="cursor-pointer border-b px-3 py-1.5 hover:bg-accent"
                onClick={() => setExpanded(open ? null : hit.event_id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setExpanded(open ? null : hit.event_id);
                  }
                }}
              >
                <div className="flex min-w-0 items-baseline gap-2">
                  {/* Who said it, in one glance, and in a word: your own prompts are the
                      ones people are usually looking for, so they get the stronger ink. */}
                  <span
                    className={
                      mine
                        ? "flex-none text-xs font-medium text-foreground tabular-nums"
                        : "flex-none text-xs text-muted-foreground tabular-nums"
                    }
                    style={{ width: SPEAKER_COLUMN, flexBasis: SPEAKER_COLUMN }}
                  >
                    {mine ? "you" : "agent"}
                  </span>
                  <span
                    className={
                      mine
                        ? "min-w-0 flex-1 text-xs break-words text-foreground"
                        : "min-w-0 flex-1 text-xs break-words text-muted-foreground"
                    }
                    style={{
                      // Collapsed rows stay two lines so a list of forty is scannable;
                      // the whole text is one click away.
                      display: "-webkit-box",
                      WebkitLineClamp: open ? "unset" : 2,
                      WebkitBoxOrient: "vertical",
                      overflow: open ? undefined : "hidden",
                      whiteSpace: open ? "pre-wrap" : undefined,
                    }}
                  >
                    {masked(hit.text)}
                  </span>
                  {hit.project && (
                    <Badge variant="outline" title="Project this was asked in">
                      {hit.project}
                    </Badge>
                  )}
                  <span className="flex-none text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                    {formatWhen(hit.ts)}
                  </span>
                </div>

                {open && (
                  <div
                    className="flex flex-wrap items-center gap-2 pt-2 pb-1"
                    // Under the prompt text, not under the speaker column: the actions
                    // are about what was said. The indent is the speaker column and the
                    // gap after it, written as that sum.
                    style={{ paddingLeft: SPEAKER_COLUMN + 8 }}
                  >
                    <span className="text-xs text-muted-foreground">{hit.runtime_id}</span>
                    <span className="text-xs text-muted-foreground">{new Date(hit.ts).toLocaleString()}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        // Recorded first, as every copy made inside Tervin is: the
                        // paste-history picker offers it back and the two sentences that
                        // say so do not distinguish between surfaces.
                        void copyText(hit.text).then((wrote) => {
                          if (wrote === false) s.pushNotice(t("pane.copy.refused"));
                        });
                      }}
                    >
                      Copy
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      title="Load this prompt into the Agents composer. It is not sent."
                      onClick={(e) => {
                        e.stopPropagation();
                        // Loaded into the composer, not sent: a prompt written for a
                        // different state of the repository usually needs a word changed.
                        s.setHandoff(hit.text);
                        s.setSurface("agents");
                      }}
                    >
                      Reuse
                    </Button>
                    {hit.thread_id && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          // Loaded from the event store: the Thread may have ended long
                          // ago and only exist on disk.
                          void s
                            .openStoredThread(hit.thread_id!)
                            .then(() => s.setSurface("agents"))
                            .catch((err) => s.pushNotice(describeError(err)));
                        }}
                      >
                        Open Thread
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {retentionUnread && (
        <div data-testid="history-retention-unread" className="flex flex-none flex-col border-t px-3 py-2">
          {/* Nothing prunes by a setting it could not read (#482), and saying so is the
              whole of the difference between a worried user and an informed one. */}
          <span className="flex items-start gap-1.5 text-xs text-foreground text-pretty">
            <TriangleAlert aria-hidden className="mt-0.5 size-3 flex-none" />
            Tervin could not read how long agent history is kept, so no period is marked
            below. Nothing is deleted by a setting it cannot read. {retentionUnread}
          </span>
        </div>
      )}

      {(retention || retentionUnread) && (
        <div className="flex flex-none flex-col gap-1 border-t px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex-none text-xs text-muted-foreground">Keep agent history for</span>
            {[7, 30, 90, 365, 0].map((days) => (
              <Button
                key={days}
                variant={retention?.days === days ? "secondary" : "outline"}
                size="xs"
                onClick={() => void changeRetention(days)}
                aria-pressed={retention?.days === days}
                title={
                  days === 0
                    ? "Never delete agent history or audit entries"
                    : `Delete agent events and audit entries older than ${days} days`
                }
              >
                {days === 0 ? "forever" : `${days}d`}
              </Button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground text-pretty">
            {/* The asymmetry is deliberate and worth stating: people assume a retention
                setting applies to everything. */}
            This covers agent history, saved pane output and the audit log. Commands, and
            the output recorded in their blocks, are kept.
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * A timestamp for scanning rather than for reading precisely.
 *
 * "3d" beats a date when the question is "was this recent"; the exact time is in the
 * expanded row for when it is not.
 */
function formatWhen(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const minutes = Math.floor((Date.now() - then) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d`;
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric" });
}
