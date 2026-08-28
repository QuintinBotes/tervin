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
 *
 * ## Triggers are the one member that is already doing something
 *
 * Every other file here waits to be chosen. A `.tervin/triggers.toml` is compiled the
 * moment the project opens and matches every pane's output from then on — because
 * highlighting a line, saying so, and leaving a note on a Block run nothing and send
 * nothing, and spec 07.2 is explicit that none of them needs a gate.
 *
 * What the answer covers for that file is the two actions that leave the pane: running a
 * command, and starting a Thread with the matched command's output attached. So a
 * trigger row says which of the two it is, and every row says whether it is already
 * matching. Drawing them all as "found · not enabled" would be the more comfortable
 * claim and the false one.
 */

import { useEffect } from "react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { formatBytes } from "./BlocksPanel";

/** What each kind of file is called in a listing. */
const MEMBER_LABEL: Record<api.WorkspaceMember, string> = {
  workflow: t("workspace.member.workflow"),
  notebook: t("workspace.member.notebook"),
  saved_commands: t("workspace.member.savedCommands"),
  layout: t("workspace.member.layout"),
  triggers: t("workspace.member.triggers"),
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
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label={t("workspace.label")}
      onClick={close}
      style={{ display: "grid", placeItems: "start center", paddingTop: "12vh", zIndex: 160 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface col"
        style={{ width: "min(760px, 94vw)", maxHeight: "72vh" }}
      >
        <div className="panel-header">
          <span className="label">{t("workspace.label")}</span>
          <span className="meta truncate grow" title={dir?.project_root}>
            {dir
              ? t("workspace.header.at", { root: dir.project_root })
              : t("workspace.header.reading")}
          </span>
          <button className="btn btn-xs btn-ghost" onClick={close}>
            {t("workspace.close")}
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
            // The one empty state in this panel with something to point at. `.tervin/`
            // exists and holds nothing, so the sentence names what goes in it and where
            // each kind is written from — which is the difference between a directory
            // nobody has filled and one Tervin cannot read.
            <div className="empty" data-testid="workspace-dir-empty">
              This project has a .tervin/ directory and nothing in it yet. Workflows and
              triggers are files you commit to it; notebooks are written by{" "}
              <strong>New notebook</strong> on the Notebooks panel. Tervin reads this
              directory and never writes it.
            </div>
          ) : (
            <>
              {dir.entries.map((entry) => (
                <Entry key={entry.path} entry={entry} enabled={enabled} />
              ))}
              {dir.problems.map((problem) => (
                <Problem key={problem.path} problem={problem} />
              ))}
              {/* A committed pattern that will not compile. Here rather than on the
                  notice rail, where the same report for the user's own triggers goes:
                  this is the mistake of whoever committed the file, and a cloned
                  repository must not be able to put a line in front of somebody who has
                  just opened a project. */}
              {dir.trigger_problems.map((problem) => (
                <div
                  key={problem.id}
                  data-testid="workspace-dir-trigger-problem"
                  className="col"
                  style={{ gap: "var(--sp-0)", padding: "var(--sp-2) var(--sp-6)" }}
                >
                  <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
                    <span className="truncate" style={{ minWidth: "12rem" }}>
                      {problem.name}
                    </span>
                    <span className="meta truncate grow" style={{ minWidth: 0 }}>
                      triggers.toml
                    </span>
                    <span
                      className="tag tone-amber"
                      title={t("workspace.tag.notRunning.why")}
                    >
                      {t("workspace.tag.notRunning")}
                    </span>
                  </div>
                  <div className="meta selectable" style={{ textWrap: "pretty" }}>
                    {problem.sentence}
                  </div>
                </div>
              ))}
              {dir.truncated && (
                <div className="meta" style={{ padding: "var(--sp-2) var(--sp-6)" }}>
                  {t("workspace.truncated")}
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
      style={{ gap: "var(--sp-0)", padding: "var(--sp-2) var(--sp-6)" }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="truncate" style={{ minWidth: "12rem" }} title={entry.name}>
          {entry.name}
        </span>
        <span className="meta truncate grow" style={{ minWidth: 0 }}>
          {MEMBER_LABEL[entry.member]} · {entry.path} · {formatBytes(entry.bytes)}
          {entry.panes !== null && t("workspace.entry.panes", { n: entry.panes })}
        </span>
        <StatusTag enabled={enabled} member={entry.member} />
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
      {entry.triggers.map((trigger, i) => (
        <TriggerRow key={`${i}-${trigger.name}`} trigger={trigger} enabled={enabled} />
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
 * One committed trigger: what fires it, and what it does when it does.
 *
 * The pattern and the actions in full, for the reason a command line is in full: this is
 * the thing being read before it is agreed to. The two actions that leave the pane say
 * what will happen to them under the answer that stands right now, because they are the
 * only part of this file the answer decides.
 */
function TriggerRow({
  trigger,
  enabled,
}: {
  trigger: api.WorkspaceTrigger;
  enabled: boolean;
}) {
  return (
    <div
      data-testid="workspace-dir-trigger"
      className="col"
      style={{ gap: "var(--sp-0)", paddingLeft: "var(--sp-2)" }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="meta truncate" style={{ minWidth: "8rem", maxWidth: "8rem" }}>
          {trigger.name}
        </span>
        <span
          className="mono selectable grow"
          style={{ minWidth: 0, textWrap: "pretty", wordBreak: "break-word" }}
        >
          {trigger.pattern}
        </span>
        {!trigger.enabled && (
          <span
            className="tag tone-muted"
            title={t("workspace.tag.offInFile.why")}
          >
            {t("workspace.tag.offInFile")}
          </span>
        )}
      </div>
      {trigger.actions.map((action, i) => (
        <ActionRow key={i} action={action} enabled={enabled && trigger.enabled} />
      ))}
    </div>
  );
}

/** What one action would do, and whether the answer that stands lets it. */
function ActionRow({
  action,
  enabled,
}: {
  action: api.TriggerAction;
  enabled: boolean;
}) {
  // The three that run nothing and send nothing, so none of them waits for the answer
  // below and saying "not enabled" beside one would be a claim Tervin cannot make good
  // on. Two of them are happening; `highlight` is not performed anywhere in this build,
  // and drawing it as active would be the comfortable claim rather than the true one.
  if (action.action === "highlight" || action.action === "notify" || action.action === "capture") {
    return (
      <div className="meta row" style={{ gap: "var(--sp-2)" }}>
        <span style={{ minWidth: "8rem", maxWidth: "8rem" }}>{REPORTS[action.action]}</span>
        <span className="grow" style={{ minWidth: 0 }}>
          {ALREADY_ACTIVE[action.action]}
        </span>
      </div>
    );
  }

  const detail =
    action.action === "run"
      ? action.command
      : action.prompt;
  return (
    <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
      <span className="meta" style={{ minWidth: "8rem", maxWidth: "8rem" }}>
        {action.action === "run" ? t("workspace.action.runs") : t("workspace.action.startsThread")}
      </span>
      <span
        className="mono selectable grow"
        style={{ minWidth: 0, textWrap: "pretty", wordBreak: "break-word" }}
      >
        {detail}
      </span>
      {action.action === "start_thread" &&
        (action.attach_output ? (
          <span
            className="tag tone-amber"
            title={t("workspace.tag.outputAttached.why")}
          >
            {t("workspace.tag.outputAttached")}
          </span>
        ) : (
          <span
            className="tag tone-muted"
            title={t("workspace.tag.noOutputAttached.why")}
          >
            {t("workspace.tag.noOutputAttached")}
          </span>
        ))}
      {enabled ? (
        <span className="tag tone-green" title={t("workspace.tag.enabled.why")}>
          {t("workspace.tag.enabled")}
        </span>
      ) : (
        <span className="tag tone-muted" title={t("workspace.tag.notEnabled.why")}>
          {t("workspace.tag.notEnabled")}
        </span>
      )}
    </div>
  );
}

/** What each of the three ungated actions is called in a row. */
const REPORTS = {
  // What the file asked for, which is not the same as what happens — see `ActionRow`.
  highlight: t("workspace.action.highlight"),
  notify: t("workspace.action.notify"),
  capture: t("workspace.action.capture"),
} as const;

/**
 * What each of them amounts to under the answer that stands, whatever that answer is.
 *
 * `notify` is spelled out rather than filed under "runs nothing and sends nothing",
 * because what it does is put *this file's author's* words on the reader's screen. That
 * is the smallest thing in this directory and still the only one that reaches the
 * interface without being asked, so the row that asks for consent says so. It is not on a
 * row that does not ask for it: a committed trigger without `notify = true` is matched in
 * silence, which is what makes this row a disclosure rather than a decoration.
 */
const ALREADY_ACTIVE = {
  highlight: t("workspace.active.highlight"),
  notify: t("workspace.active.notify"),
  capture: t("workspace.active.capture"),
} as const;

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
      // a notebook has no order its author promised. The sentence used to add that the
      // prose around the cells is in the document, which is where a reader of a notebook
      // already is; the reason it does not is here rather than on screen.
      return entry.commands.length === 0
        ? t("workspace.reach.notebook.prose")
        : t("workspace.reach.notebook.cells");
    case "saved_commands":
      return t("workspace.reach.savedCommands");
    case "layout":
      return t("workspace.reach.layout");
    case "triggers":
      // The one member that is not waiting to be chosen, and the sentence that keeps
      // the green "enabled" on the row above from over-claiming.
      //
      // It no longer lists the three ungated actions a second time. `ALREADY_ACTIVE`
      // states each of them on its own row a few pixels below, in the same panel and
      // usually in the same eyeful — "Marking, saying so and noting a match on a Block
      // run nothing and happen either way" was the summary of three rows that are each
      // already there, and a summary of what is visible underneath it is the sentence a
      // reader skips. What stayed is the half no row below repeats: that Enabling covers
      // the two actions that leave the pane, and that a command a trigger runs still
      // goes to Tervin Rules.
      return t("workspace.reach.triggers");
  }
}

/** A file that is in `.tervin/` and could not be used. */
function Problem({ problem }: { problem: api.WorkspaceProblem }) {
  return (
    <div
      data-testid="workspace-dir-problem"
      className="col"
      style={{ gap: "var(--sp-0)", padding: "var(--sp-2) var(--sp-6)" }}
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
          title={t("workspace.tag.unreadable.why")}
        >
          {t("workspace.tag.unreadable")}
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
 *
 * A `triggers.toml` gets neither word. It is compiled at project open and is matching
 * whatever the answer is, so both of them would be false at the file level — what the
 * answer decides is per action, and the rows underneath say it.
 */
function StatusTag({ enabled, member }: { enabled: boolean; member: api.WorkspaceMember }) {
  if (member === "triggers") {
    return (
      <span
        className="tag tone-muted"
        title={t("workspace.tag.matchingNow.why")}
      >
        {t("workspace.tag.matchingNow")}
      </span>
    );
  }
  return enabled ? (
    <span className="tag tone-green" title={t("workspace.tag.enabled.why")}>
      {t("workspace.tag.enabled")}
    </span>
  ) : (
    <span className="tag tone-muted" title={t("workspace.tag.found.why")}>
      {t("workspace.tag.found")}
    </span>
  );
}

/** How many of one kind of action every committed trigger in this directory asks for. */
function triggerActions(
  dir: api.WorkspaceDirectory,
  kind: api.TriggerAction["action"],
): number {
  return dir.entries.reduce(
    (n, entry) =>
      n +
      entry.triggers.reduce(
        (m, trigger) => m + trigger.actions.filter((a) => a.action === kind).length,
        0,
      ),
    0,
  );
}

/**
 * The panel's one control, and what pressing it actually does.
 *
 * The sentence beside it used to open "Nothing starts on its own", which was written when
 * the only members were workflows and notebooks and every one of them was run by hand. It
 * stopped being true the moment `.tervin/triggers.toml` was read: a committed trigger's
 * `run` is dispatched on a pattern match with nobody present, and `RulesEngine::evaluate`
 * allows anything its rules do not name and its classifier does not call risky *without
 * asking anybody* — so "every step of it still goes to Tervin Rules" does not retract the
 * headline. It is the one sentence on the one screen where somebody decides this, so it
 * now says what enabling starts, counted, before it says what it does not.
 */
function Decision({
  dir,
  onAnswer,
}: {
  dir: api.WorkspaceDirectory;
  onAnswer: (granted: boolean) => void;
}) {
  const consent = dir.consent;
  // The two actions the answer decides, counted apart. A `start_thread` is the one thing
  // it covers that is not a command line, so it is not in `command_count` — and a `run`
  // is in that count without being distinguishable there from a workflow step somebody
  // has to press a key to start, which is the whole difference this decision turns on.
  const runs = triggerActions(dir, "run");
  const threads = triggerActions(dir, "start_thread");
  const unattended = runs + threads;
  const lines =
    dir.command_count > 0
      ? t("workspace.decision.lines", { n: dir.command_count })
      : t("workspace.decision.above");
  // Said in the stale banner too, because a `triggers.toml` under a stale answer is not
  // dormant — it is matching, which is a different thing from being enabled.
  const patterns = dir.entries.reduce((n, entry) => n + entry.triggers.length, 0);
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
          {t("workspace.stale", { when: formatWhen(consent.at) })}
          {patterns > 0 && t("workspace.stale.matching", { n: patterns })}
        </div>
      )}
      {consent.state !== "given" && unattended > 0 && (
        <div className="meta tone-amber" data-testid="workspace-dir-unattended">
          {t("workspace.unattended.lead")}
          {runs > 0 && t("workspace.unattended.runs", { n: runs })}
          {runs > 0 && threads > 0 && t("workspace.unattended.and")}
          {threads > 0 && t("workspace.unattended.threads", { n: threads })}
          {t("workspace.unattended.rules")}
          {threads > 0 && t("workspace.unattended.output")}
        </div>
      )}
      <div className="row" style={{ gap: "var(--sp-3)", alignItems: "center" }}>
        {consent.state === "given" ? (
          <>
            <span className="meta grow">
              {t("workspace.decision.given", { when: formatWhen(consent.at), lines })}
            </span>
            <button
              className="btn"
              data-testid="workspace-dir-withdraw"
              onClick={() => onAnswer(false)}
            >
              {t("workspace.decision.withdraw")}
            </button>
          </>
        ) : (
          <>
            <span className="meta grow">{t("workspace.decision.pending", { lines })}</span>
            <button
              className="btn btn-primary"
              data-testid="workspace-dir-enable"
              onClick={() => onAnswer(true)}
            >
              {t("workspace.decision.enable")}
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
