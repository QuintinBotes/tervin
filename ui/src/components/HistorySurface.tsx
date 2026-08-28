/**
 * History.
 *
 * Every command Tervin has seen, searchable months later. This is the surface that
 * makes Blocks worth capturing: a shell's own history holds command text and nothing
 * else, so "what was the flag that fixed the build in March" is unanswerable in a
 * normal terminal — the output, the exit code, and the directory are all gone.
 *
 * Search runs against SQLite FTS5 over command *and* output, which is the part a shell
 * cannot do. Filters narrow by status, bookmark, project, tag and host, because on a
 * machine with a year of history a text query alone returns too much.
 *
 * ## Why the filters are what they are
 *
 * Each one answers a question people actually ask. "Failed only" is how you find the
 * error you half-remember. "Bookmarked" is the deliberate archive. "This project" is
 * the difference between your history and everyone's. There is no date picker: `since`
 * exists in the backend, and a calendar widget is a worse way to reach it than typing
 * a word into a search box that already searches output.
 *
 * Host is the one filter whose control is not always here. Its vocabulary is the set of
 * machines Blocks have actually been recorded on, and on a machine that has never had a
 * remote Block that set has one entry — so the control would offer a choice between
 * "everything" and "everything". It appears at two, which is the first point at which
 * selecting a host changes what the list shows.
 *
 * The host *column* on each row is raised at the same count and for the same reason: two
 * machines is where a name beside a command starts telling two rows apart. A Block whose
 * host was never reported is drawn `unknown` there and is in no option in the control,
 * because `all_hosts` in `block-engine` excludes it — it is a label, not a filter value,
 * and inventing a sentinel to select would be offering a machine nobody can identify.
 */

import { useEffect, useState } from "react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { BlocksPanel, formatBytes, formatDuration, toneForStatus } from "./BlocksPanel";
import { PromptHistory } from "./PromptHistory";
import { TwoColumn } from "../App";
import { t } from "../lib/strings";

/**
 * Two kinds of history, which are genuinely different things.
 *
 * Commands are what you ran; prompts are what you asked. They live on one surface because
 * both answer "what was I doing" — and in separate views because a search that returns
 * both is a search that returns neither well.
 */
type View = "commands" | "prompts";

export function HistorySurface({ narrow }: { narrow: boolean }) {
  const s = useWorkspace();
  const [view, setView] = useState<View>("commands");
  const [query, setQuery] = useState("");
  const [failuresOnly, setFailuresOnly] = useState(false);
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false);
  const [thisProject, setThisProject] = useState(false);
  const [tag, setTag] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  // A host handed across by the Connections panel's history link, or null. Read as the
  // filter's starting value — the link is a cross-navigation, and a filter kept in local
  // state would otherwise mount empty and show everyone's commands under a click that
  // promised one machine's.
  const [host, setHost] = useState<string | null>(() => useWorkspace.getState().historyHost);
  const [hosts, setHosts] = useState<string[]>([]);

  // Consumed, not merely read: leaving History and coming back should arrive unfiltered
  // rather than resurrecting a choice the user already walked away from.
  //
  // On every arrival rather than only the first, and that is the whole of it. The
  // ⇧⌘O overlay layers over any surface, History included, so the panel's history link
  // is regularly pressed while this component is already mounted — and a mount-only read
  // made both halves of that click no-ops: the overlay closed, the filter did not move,
  // and the host stayed in the store until some later mount, days and a different task
  // away, opened History pre-filtered to a machine nobody had asked about.
  useEffect(() => {
    const handed = s.historyHost;
    if (handed === null) return;
    setHost(handed);
    useWorkspace.getState().setHistoryHost(null);
  }, [s.historyHost]);

  const blockCount = s.blocks.length;
  const runningCount = Object.keys(s.runningBlocks).length;

  // The tag vocabulary comes from what has actually been tagged. Offering a fixed set
  // would invite tags nobody uses — and today it comes back empty, because nothing in
  // the interface writes a tag yet: the column, the query and `block_set_tags` are all
  // real, and the control that would call it has not been built. So this row renders
  // nothing on a fresh install, which is the honest rendering of an empty vocabulary and
  // not a filter that has stopped working.
  //
  // A failed read is swallowed, and this is the one place in the sweep where that is
  // the honest choice rather than the lazy one: this effect re-runs on every change in
  // the Block count, so a sentence here would be re-raised by the next command to
  // finish, and the row it would explain is a *narrowing* filter — losing it leaves
  // every Block visible rather than hiding any. What is unreadable is the vocabulary,
  // not the history; the list below is read by `refreshBlocks`, which does say so.
  useEffect(() => {
    void api.blockTagsAll().then(setTags).catch(() => {});
  }, [blockCount]);

  // The same argument for hosts, with one difference: this vocabulary fills itself. A
  // Block records the host OSC 7 last named, so `local` is there from the first command
  // and a second name appears the moment one forms on the far side of an `ssh`. The
  // selection is dropped if the machine leaves the list, because a filter naming a host
  // with no Blocks would return nothing and look like a broken search.
  useEffect(() => {
    void api
      .blockHostsAll()
      .then((found) => {
        setHosts(found);
        setHost((current) => (current && found.includes(current) ? current : null));
      })
      // Swallowed on the same reasoning as the tags above, including the re-run.
      .catch(() => {});
  }, [blockCount]);

  // This surface is the *only* writer of the block query.
  //
  // Previously both this and BlocksPanel called `refreshBlocks`, which writes
  // `blockFilter` — so each re-triggered the other. The panel is now purely a renderer
  // and every filter lives here, debounced so typing does not run a query per
  // keystroke. The filter is deliberately built fresh rather than spread from the
  // store: reading `blockFilter` here would reintroduce the feedback edge.
  useEffect(() => {
    const handle = setTimeout(() => {
      void useWorkspace.getState().refreshBlocks({
        text: query.trim() || null,
        statuses: failuresOnly ? ["failed"] : [],
        bookmarked_only: bookmarkedOnly || undefined,
        project: thisProject ? currentProject() : null,
        tags: tag ? [tag] : [],
        host,
        limit: 300,
      });
    }, 140);
    return () => clearTimeout(handle);
  }, [query, failuresOnly, bookmarkedOnly, thisProject, tag, host]);

  if (view === "prompts") {
    return (
      <TwoColumn
        narrow={narrow}
        listLabel={t("history.list.prompts")}
        leftWidth={s.listColumnWidth}
        onResize={s.setListColumnWidth}
        left={
          <div className="col" style={{ minHeight: 0, width: "100%" }}>
            <ViewSwitch view={view} onChange={setView} />
            <div className="grow" style={{ minHeight: 0, display: "flex" }}>
              <PromptHistory />
            </div>
          </div>
        }
        right={<PromptsAbout />}
      />
    );
  }

  return (
    <TwoColumn
      narrow={narrow}
      listLabel={t("history.list.commands")}
      leftWidth={s.listColumnWidth}
      onResize={s.setListColumnWidth}
      left={
        <div className="col" style={{ minHeight: 0, width: "100%" }}>
          <ViewSwitch view={view} onChange={setView} />
          <div className="panel-header">
            <span className="label">Commands</span>
            {/* Tabular because both numbers move while this header is on screen: a
                command finishing takes one off `running` and puts one on the count
                beside it, and proportional figures reflow the whole line to do it. */}
            <span className="meta tabular truncate grow">
              {/* The running count is named separately rather than added in. A Block is
                  written when it finishes, so a running command is in neither the query
                  nor the number it produced — folding it into one total would make the
                  header disagree with the rows underneath it.

                  "No matches" before "Nothing captured yet", because `s.blocks` is the
                  answer to the query this surface last sent rather than the archive. A
                  filter that matched nothing made a machine holding a year of history
                  report that it had never captured a command — an absence nothing looked
                  for. Every input to `refreshBlocks` above is named here, so a filter
                  added there and forgotten here brings the false sentence back. The list
                  in the column below draws the same distinction and owns the way out. */}
              {[
                s.blocks.length === 0
                  ? query.trim() || failuresOnly || bookmarkedOnly || thisProject || tag || host
                    ? t("history.count.noMatches")
                    : runningCount === 0
                      ? t("history.count.nothingCaptured")
                      : null
                  : t("history.count.blocks", { n: s.blocks.length }),
                runningCount > 0 ? t("history.count.running", { n: runningCount }) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>

          <div
            className="row"
            style={{
              flex: "none",
              padding: "var(--sp-2) var(--sp-3)",
              gap: "var(--sp-1)",
              flexWrap: "wrap",
              borderBottom: "1px solid var(--tervin-line)",
            }}
          >
            <Filter
              on={failuresOnly}
              onToggle={() => setFailuresOnly((v) => !v)}
              label={t("history.filter.failed")}
              hint={t("history.filter.failed.hint")}
            />
            <Filter
              on={bookmarkedOnly}
              onToggle={() => setBookmarkedOnly((v) => !v)}
              label={t("history.filter.bookmarked")}
              hint={t("history.filter.bookmarked.hint")}
            />
            <Filter
              on={thisProject}
              onToggle={() => setThisProject((v) => !v)}
              label={t("history.filter.thisProject")}
              hint={t("history.filter.thisProject.hint")}
            />
            {tags.slice(0, 6).map((name) => (
              <button
                key={name}
                className="chip"
                title={t("history.filter.tag", { name })}
                aria-pressed={tag === name}
                onClick={() => setTag((current) => (current === name ? null : name))}
                style={{
                  borderColor: tag === name ? "var(--tervin-accent)" : undefined,
                  color: tag === name ? "var(--tervin-accent)" : undefined,
                }}
              >
                {name}
              </button>
            ))}
            {/* Below two machines there is nothing to choose between, and a control
                whose every setting shows the same rows is a control that does
                nothing. See the note at the top of this file. */}
            {hosts.length > 1 && (
              <select
                value={host ?? ""}
                aria-label={t("history.filter.host")}
                // The middle clause went: how a Block gets its host is the mechanism, it
                // is written out at the top of this file, and a reader choosing a machine
                // cannot act on it. What is left is the two halves they can — what the
                // control narrows to, and the one value it will not offer.
                title={t("history.filter.host.hint")}
                onChange={(e) => setHost(e.target.value || null)}
                style={{
                  // Sized to the filter buttons beside it rather than to the form
                  // controls elsewhere: a 12.5px control two pixels taller than its
                  // neighbours reads as a different kind of thing in a row where it
                  // is the same kind of thing.
                  height: "var(--h-22)",
                  padding: "0 var(--sp-3)",
                  fontSize: "var(--text-meta)",
                  borderColor: host ? "var(--tervin-accent)" : undefined,
                  color: host ? "var(--tervin-accent)" : undefined,
                }}
              >
                <option value="">{t("history.filter.host.all")}</option>
                {hosts.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div style={{ flex: "none", padding: "var(--sp-2) var(--sp-3) 0" }}>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("history.search.placeholder")}
              aria-label={t("history.search.label")}
              style={{ width: "100%" }}
              spellCheck={false}
            />
          </div>

          <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
            {/* The column follows the control above it: `hosts` is the vocabulary the
                filter is built from, so a machine that has never recorded a remote Block
                gets neither, and the two can never disagree about how many machines this
                history holds. */}
            <BlocksPanel
              failuresOnly={failuresOnly}
              hostColumn={hosts.length > 1}
              filtered={Boolean(
                query.trim() || failuresOnly || bookmarkedOnly || thisProject || tag || host,
              )}
            />
          </div>
        </div>
      }
      right={<HistoryDetail />}
    />
  );
}

/**
 * What history holds that a shell's does not.
 *
 * Shown instead of a duplicate of the list, because the list already expands a row in
 * place. This column explains the difference — and states plainly when a Block is
 * incomplete, which matters because a truncated output that looks whole is worse than
 * one that says so.
 */
function HistoryDetail() {
  const s = useWorkspace();
  const total = s.blocks.length;
  const failed = s.blocks.filter((b) => b.status === "failed" || b.error_count > 0).length;
  const truncated = s.blocks.filter((b) => b.output_truncated).length;
  const withTests = s.blocks.filter((b) => b.tests !== null).length;
  const bytes = s.blocks.reduce((sum, b) => sum + b.output_total, 0);
  const slowest = [...s.blocks]
    .filter((b) => b.duration_ms !== null)
    .sort((a, b) => (b.duration_ms ?? 0) - (a.duration_ms ?? 0))
    .slice(0, 5);

  return (
    <div className="col" style={{ minHeight: 0, width: "100%" }}>
      <div className="panel-header">
        <span className="label">About these results</span>
      </div>

      <div className="grow" style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-6)" }}>
        {total === 0 ? (
          // No route here, deliberately, and it is the one empty state in the product
          // written that way on purpose. This column summarises the list in the column
          // beside it, and on an empty History both are drawn at once — so an offer here
          // would put two key caps on one screen for one action, which is the rule this
          // slice enforces broken at the level above the one it is usually broken at.
          // The list owns the route; this says what the summary will hold.
          <div className="empty" data-testid="history-summary-empty">
            Nothing to summarise yet. Once commands have run this counts them, the
            failures among them, how much output was kept, and the five slowest. They
            appear in the list beside this, which says how to get the first one.
          </div>
        ) : (
          <>
            {/* Five key/value pairs, which is what `.fact-list` is: spec 20.9 found the
                shape drawn at three widths in the reference build and pinned one. This
                was a sixth — bare spans in a 130px column — and the width was the
                smaller half of it. `<dt>`/`<dd>` is the markup that tells a screen
                reader the number belongs to the word beside it, and the column test in
                `design/` measures every key this product draws against the one width. */}
            <dl className="fact-list">
              <Stat label={t("history.stat.blocks")} value={String(total)} />
              <Stat
                label={t("history.stat.failures")}
                value={String(failed)}
                tone={failed > 0 ? "amber" : undefined}
              />
              <Stat label={t("history.stat.withTests")} value={String(withTests)} />
              <Stat label={t("history.stat.outputStored")} value={formatBytes(bytes)} />
              {truncated > 0 && (
                <Stat
                  label={t("history.stat.truncated")}
                  value={String(truncated)}
                  tone="amber"
                  hint={t("history.stat.truncated.hint")}
                />
              )}
            </dl>

            {slowest.length > 0 && (
              <div style={{ marginTop: "var(--sp-6)" }}>
                <div className="label" style={{ marginBottom: "var(--sp-2)" }}>
                  Slowest here
                </div>
                {slowest.map((block) => (
                  <div
                    key={block.id}
                    className="row"
                    style={{ gap: "var(--sp-2)", padding: "var(--sp-0) 0" }}
                  >
                    {/* The slowest list is command, duration, and nothing else — so
                        whether the slowest thing that ran also failed was a colour and
                        only a colour. Named for the reason `BlocksPanel`'s row dot is. */}
                    <span
                      className={`dot dot-${toneForStatus(block.status)}`}
                      role="img"
                      aria-label={block.status}
                      title={block.status}
                    />
                    <span className="mono meta truncate grow" title={block.command}>
                      {block.command}
                    </span>
                    <span className="meta tabular">
                      {formatDuration(block.duration_ms ?? 0)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="meta" style={{ marginTop: "var(--sp-6)", textWrap: "pretty" }}>
              {/* The reason this surface exists at all.

                  The `<em>` is drawn as a synthetic oblique: `fonts.css` bundles Plex
                  Sans upright only, and spec 20.10.5 kept it that way rather than
                  adding a fourth file to first paint for three words across the whole
                  product. The stress is load-bearing here — both, not either — so the
                  alternative was dropping the mark, not swapping it. The font test in
                  `design/` holds the record and fails if an italic is ever bundled. */}
              Search runs over command text <em>and</em> output. A shell's history holds
              only what you typed, so the flag that fixed a build six months ago is
              findable here and nowhere else.
              {/* Notes are the one thing here that was never printed, which is why they
                  are named separately from the two that were. */}
              <div style={{ marginTop: "var(--sp-2)" }}>
                {t("history.notes")}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Commands or prompts. Two buttons rather than a dropdown: there are only two. */
function ViewSwitch({
  view,
  onChange,
}: {
  view: View;
  onChange: (view: View) => void;
}) {
  return (
    <div
      className="row"
      role="tablist"
      style={{
        flex: "none",
        padding: "var(--sp-2) var(--sp-3) 0",
        gap: "var(--sp-1)",
      }}
    >
      {(
        [
          ["commands", t("history.view.commands"), t("history.view.commands.hint")],
          ["prompts", t("history.view.prompts"), t("history.view.prompts.hint")],
        ] as const
      ).map(([id, label, hint]) => (
        <button
          key={id}
          role="tab"
          aria-selected={view === id}
          className="btn btn-xs"
          title={hint}
          onClick={() => onChange(id)}
          style={{
            borderColor: view === id ? "var(--tervin-accent)" : undefined,
            color: view === id ? "var(--tervin-accent)" : undefined,
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/**
 * What prompt history is for, stated where someone will read it.
 *
 * The detail column would otherwise be empty, and this is the one thing about the feature
 * that is not self-evident: that a shell cannot do it, and that the two histories are
 * kept on different terms.
 */
function PromptsAbout() {
  return (
    <div className="col" style={{ minHeight: 0, width: "100%" }}>
      <div className="panel-header">
        <span className="label">About prompt history</span>
      </div>
      <div
        className="grow"
        style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-6)", textWrap: "pretty" }}
      >
        <p style={{ margin: 0, fontSize: "var(--text-body)" }}>
          A shell records what you typed. No agent records what you <em>asked</em> in a
          form you can search — a session ends and the conversation goes with it.
        </p>
        <p style={{ marginTop: "var(--sp-4)", fontSize: "var(--text-body)" }}>
          Every Thread's prompts and replies are kept here, searchable by their text,
          whichever agent produced them. Reasoning passages are left out: they are long,
          model-specific, and would bury what you wrote under a model's thinking about it.
        </p>
        <div className="meta" style={{ marginTop: "var(--sp-6)" }}>
          {/* "The two histories are kept differently" was the string here, and spec
              20.6 is what made it wrong: `.label` became 10.5px uppercase mono, and a
              thirty-eight character sentence in tracked caps is 271px of text that has
              to be spelled out rather than recognised. The difference it announced is
              in the two lines under it — never deleted against expires — so the label
              names the subject and the sentences carry the fact. */}
          <div className="label" style={{ marginBottom: "var(--sp-2)" }}>
            Retention
          </div>
          <div>
            <strong>Commands</strong> are never deleted. A command and its output are
            small and stay useful for years.
          </div>
          <div style={{ marginTop: "var(--sp-1)" }}>
            <strong>Prompts</strong> expire after a window, thirty days by default,
            because a transcript is large and stops being useful quickly. The control is
            at the bottom of the list.
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * One row of the fact list: a key, and a number that changes under it.
 *
 * The tone goes on a `<span>` inside the `<dd>` rather than on the `<dd>` itself, and
 * that is not a preference — `.fact-list dd` sets a colour and outranks `.tone-amber`
 * (a class and a type against a class alone), so an amber written on the element would
 * be the one thing on this panel that says a number is worth looking at, silently
 * losing to the rule that makes the list a list.
 *
 * `hint` stays a `title` because it is a second sentence about a fact whose label is
 * already on screen — the case `.fact-list`'s own note distinguishes from a tooltip
 * that is the *only* copy of a label.
 */
function Stat({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: string;
  tone?: string;
  hint?: string;
}) {
  return (
    <div title={hint}>
      <dt>{label}</dt>
      <dd>
        <span className={`tabular ${tone ? `tone-${tone}` : ""}`}>{value}</span>
      </dd>
    </div>
  );
}

function Filter({
  on,
  onToggle,
  label,
  hint,
}: {
  on: boolean;
  onToggle: () => void;
  label: string;
  hint: string;
}) {
  return (
    <button
      className="btn btn-xs"
      onClick={onToggle}
      title={hint}
      aria-pressed={on}
      style={{
        borderColor: on ? "var(--tervin-accent)" : undefined,
        color: on ? "var(--tervin-accent)" : undefined,
      }}
    >
      {label}
    </button>
  );
}

/**
 * The project name the workspace is currently pointed at.
 *
 * The last component of the open root, which is exactly how `pty_spawn` derives the
 * `project` it writes on every Block, and — since `thread_project` — how `thread_start`
 * derives the one written on every agent event and every Block an agent produced. That
 * second half was not always true: a Thread is normally placed in a worktree of its own,
 * and the project used to be read off the directory it ran in, which is named after the
 * Thread. Everything it recorded was filed under a uuid this filter can never match.
 *
 * Exported so universal search's own "This project" filter asks the same question this
 * one does — two spellings of "the project I am in" would be two filters wearing one
 * name.
 */
export function currentProject(): string | null {
  const root = useWorkspace.getState().environment?.project_root ?? null;
  if (!root) return null;
  const parts = root.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? null;
}
