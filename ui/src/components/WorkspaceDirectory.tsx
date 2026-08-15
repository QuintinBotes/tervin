/**
 * What this project's `.tervin/` holds, and the one decision it asks for.
 *
 * `COMPETITIVE-SPEC.md` section 5 refuses Warp Drive's synced half permanently and offers the
 * local answer instead: a `.tervin/` directory committed to the repository, so "everyone
 * working on this repo should have these commands" needs no account and arrives for
 * review in the same pull request as the code. This is the surface for that directory.
 *
 * ## Nothing here runs anything
 *
 * The directory arrives with `git clone`, from someone the user has not necessarily met,
 * and every file in it is a command line. So the guarantee is structural rather than
 * careful: discovery reads bytes and returns values — `block-engine`'s
 * `no_route_here_writes_or_runs_anything` fails the build if a write or a spawn appears
 * on that path — and this panel has exactly one control, which records an answer.
 *
 * It is also why this is a panel you open rather than a dialog that opens itself. A
 * cloned repository must not be able to interrupt someone on project open. What open
 * does is put one sentence on the notice rail saying the directory is there and that
 * nothing in it is enabled; reading it is then the user's move.
 *
 * ## Every row shows its command lines
 *
 * Consent to a committed directory is consent to command lines, so the lines are here in
 * full, unrendered, holes and all. A row that said "3 steps" would be asking someone to
 * approve a number.
 *
 * ## Files that could not be read are shown, not hidden
 *
 * Same argument the MCP row in `ProjectInstructions` makes: a runtime that silently
 * ignores its own broken config leaves the person who wrote it with nothing to go on.
 * The parser's own message, with its line and column, is what the author needs.
 */

import { useEffect } from "react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { formatBytes } from "./BlocksPanel";

/** What each kind of file is called in a listing. */
const MEMBER_LABEL: Record<api.WorkspaceMember, string> = {
  workflow: "Workflow",
  notebook: "Notebook",
  saved_commands: "Saved commands",
  layout: "Launch configuration",
};

export function WorkspaceDirectory() {
  const s = useWorkspace();
  const dir = s.workspaceDir;
  const close = () => s.setWorkspaceDirOpen(false);

  // Re-read on open. The listing in the store is from project open, and a `git pull`
  // since then is exactly the case the answer has to be asked again for.
  useEffect(() => {
    void s.refreshWorkspaceDir();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enabled = dir?.consent.state === "given";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Project directory"
      onClick={close}
      style={{
        position: "fixed",
        inset: 0,
        background: "color-mix(in srgb, var(--tervin-bg) 70%, transparent)",
        display: "grid",
        placeItems: "start center",
        paddingTop: "12vh",
        zIndex: 160,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="col"
        style={{
          width: "min(760px, 94vw)",
          maxHeight: "72vh",
          background: "var(--tervin-panel)",
          border: "1px solid var(--tervin-line)",
          borderRadius: "var(--radius-lg)",
          overflow: "hidden",
        }}
      >
        <div className="panel-header">
          <span className="label">Project directory</span>
          <span className="meta truncate grow" title={dir?.project_root}>
            {dir ? `.tervin/ in ${dir.project_root}` : "Reading .tervin/…"}
          </span>
          <button className="btn btn-xs btn-ghost" onClick={close}>
            Close
          </button>
        </div>

        <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
          {!dir ? (
            <div className="empty">Reading this project's .tervin/ directory…</div>
          ) : !dir.present ? (
            <div className="empty">
              This project has no .tervin/ directory. One is a normal directory committed
              to the repository, holding workflows, notebooks, saved commands and launch
              configurations that everyone working on the repository gets.
            </div>
          ) : dir.entries.length === 0 && dir.problems.length === 0 ? (
            <div className="empty">
              This project has a .tervin/ directory and nothing in it yet.
            </div>
          ) : (
            <>
              {dir.entries.map((entry) => (
                <Entry key={entry.path} entry={entry} enabled={enabled} />
              ))}
              {dir.problems.map((problem) => (
                <Problem key={problem.path} problem={problem} />
              ))}
              {dir.truncated && (
                <div className="meta" style={{ padding: "var(--sp-2) var(--sp-6)" }}>
                  Discovery stopped at its cap, so this is part of what is in there rather
                  than all of it.
                </div>
              )}
            </>
          )}
        </div>

        {dir?.present && (dir.entries.length > 0 || dir.problems.length > 0) && (
          <Decision dir={dir} onAnswer={(granted) => void s.answerWorkspaceDir(granted)} />
        )}
      </div>
    </div>
  );
}

/** One file, with the exact lines it would run under it. */
function Entry({ entry, enabled }: { entry: api.WorkspaceEntry; enabled: boolean }) {
  const note = reach(entry);
  return (
    <div
      data-testid="workspace-dir-entry"
      className="col"
      style={{ gap: 2, padding: "var(--sp-2) var(--sp-6)" }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="truncate" style={{ minWidth: "12rem" }} title={entry.name}>
          {entry.name}
        </span>
        <span className="meta truncate grow" style={{ minWidth: 0 }}>
          {MEMBER_LABEL[entry.member]} · {entry.path} · {formatBytes(entry.bytes)}
          {entry.panes !== null && ` · ${entry.panes} panes`}
        </span>
        <StatusTag enabled={enabled} />
      </div>
      {entry.description && <div className="meta">{entry.description}</div>}
      {entry.commands.map((command, i) => (
        <div
          key={`${i}-${command.command}`}
          className="row"
          style={{ gap: "var(--sp-2)", alignItems: "baseline" }}
        >
          {command.name && (
            <span className="meta truncate" style={{ minWidth: "8rem", maxWidth: "8rem" }}>
              {command.name}
            </span>
          )}
          {/* The command line is its own element and is never assembled from parts: it
              is the thing being read before it is agreed to, and it is what a reader
              will select and copy. */}
          <span
            className="mono selectable grow"
            style={{ minWidth: 0, textWrap: "pretty", wordBreak: "break-word" }}
          >
            {command.command}
          </span>
        </div>
      ))}
      {note && (
        <div className="meta" data-testid="workspace-dir-reach">
          {note}
        </div>
      )}
    </div>
  );
}

/**
 * Where this file's command lines can actually be used, in one sentence.
 *
 * All four members answered in one place, because two of them are answered "nowhere yet"
 * and that is exactly the answer a row would otherwise leave out. Enabling a directory
 * puts a green *enabled* on every row in it — which is true of the consent and not of the
 * reach: `commands::saved_commands` reads the local store and makes no row for a
 * committed `commands.toml`, and Connections → Launch configurations offers the layouts
 * this machine has saved and not the ones in `.tervin/layouts/`. Both refusals are
 * written down in COMPETITIVE-SPEC.md, which is a document the person reading this panel
 * is not holding; a user who enables the directory and then goes looking for "Tail a
 * service" in Saved commands has to find out here rather than there.
 *
 * Nothing for a workflow: it is run from the Workflows panel, which is where the row's
 * own listing came from, and a sentence saying so would be restating the panel.
 */
function reach(entry: api.WorkspaceEntry): string | null {
  switch (entry.member) {
    case "workflow":
      return null;
    case "notebook":
      // The lines above are the cells inside the document's prose, and they run one at a
      // time rather than as a sequence — a workflow halts at its first failing step, and
      // a notebook has no order its author promised.
      return entry.commands.length === 0
        ? "Prose only: this notebook has no command cells in it."
        : "Command cells, run one at a time from the Notebooks panel. The prose around them is in the document.";
    case "saved_commands":
      return (
        "Listed here, and not adopted: Saved commands offers the ones you saved on this " +
        "machine, and does not offer these. Enabling covers the lines above; it does not " +
        "put them in the picker."
      );
    case "layout":
      return (
        "Listed here, and not adopted: Connections → Launch configurations offers the " +
        "ones stored on this machine, and does not offer this one. Enabling covers what " +
        "is above; it does not add a way to launch it."
      );
  }
}

/** A file that is in `.tervin/` and could not be used. */
function Problem({ problem }: { problem: api.WorkspaceProblem }) {
  return (
    <div
      data-testid="workspace-dir-problem"
      className="col"
      style={{ gap: 2, padding: "var(--sp-2) var(--sp-6)" }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="truncate" style={{ minWidth: "12rem" }} title={problem.path}>
          {problem.path}
        </span>
        <span className="meta truncate grow" style={{ minWidth: 0 }}>
          {MEMBER_LABEL[problem.member]}
        </span>
        <span
          className="tag tone-amber"
          title="Tervin could not read this file, so there is nothing here to enable."
        >
          could not be read
        </span>
      </div>
      <div className="meta selectable" style={{ textWrap: "pretty" }}>
        {problem.sentence}
      </div>
    </div>
  );
}

/**
 * Whether this row is covered by an answer.
 *
 * "found · not enabled" rather than "disabled": nothing has switched it off, and nobody
 * has switched it on. The distinction is the whole state of a directory that has just
 * arrived with a clone.
 */
function StatusTag({ enabled }: { enabled: boolean }) {
  return enabled ? (
    <span className="tag tone-green" title="Covered by the answer recorded below.">
      enabled
    </span>
  ) : (
    <span
      className="tag tone-muted"
      title="Tervin found this file and has not been told it may be used."
    >
      found · not enabled
    </span>
  );
}

/** The panel's one control, and what pressing it actually does. */
function Decision({
  dir,
  onAnswer,
}: {
  dir: api.WorkspaceDirectory;
  onAnswer: (granted: boolean) => void;
}) {
  const consent = dir.consent;
  return (
    <div
      className="col"
      style={{
        flex: "none",
        gap: "var(--sp-2)",
        padding: "var(--sp-3) var(--sp-6)",
        borderTop: "1px solid var(--tervin-line)",
      }}
    >
      {consent.state === "stale" && (
        <div className="meta" data-testid="workspace-dir-stale">
          These files have changed since you enabled them on {formatWhen(consent.at)}, so
          that answer no longer covers what is above. Nothing from here is enabled.
        </div>
      )}
      <div className="row" style={{ gap: "var(--sp-3)", alignItems: "center" }}>
        {consent.state === "given" ? (
          <>
            <span className="meta grow">
              Enabled on {formatWhen(consent.at)}, for exactly these {dir.command_count}{" "}
              command lines. Any change to any of them asks again.
            </span>
            <button
              className="btn"
              data-testid="workspace-dir-withdraw"
              onClick={() => onAnswer(false)}
            >
              Withdraw
            </button>
          </>
        ) : (
          <>
            <span className="meta grow">
              Enabling records that you have read these {dir.command_count} command lines.
              Nothing starts on its own: a workflow is still run by hand from Workflows,
              every step of it still goes to Tervin Rules, and a change to any of these
              files asks again rather than inheriting this answer.
            </span>
            <button
              className="btn btn-primary"
              data-testid="workspace-dir-enable"
              onClick={() => onAnswer(true)}
            >
              Enable for this project
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** An RFC 3339 timestamp as a date somebody can read, or as itself if it will not parse. */
function formatWhen(at: string): string {
  const when = new Date(at);
  return Number.isNaN(when.getTime()) ? at : when.toLocaleString();
}
