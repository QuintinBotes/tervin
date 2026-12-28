/**
 * What this project's `.tervin/` holds, and the one decision it asks for.
 *
 * Warp Drive's synced half is refused permanently and the local answer offered instead: a
 * `.tervin/` directory committed to the repository, so "everyone working on this repo
 * should have these commands" needs no account and arrives for review in the same pull
 * request as the code. This is the surface for that directory.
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

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Literal, Runs, Said } from "../design/tervin/Literal";
import * as api from "../lib/api";
import {
  codePoints,
  fromCommitted,
  visibleRuns,
  type CommittedPaneReview,
  type CommittedReview,
  type ReviewText,
} from "../lib/layouts";
import { describeError, useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { asksFirst, committedCommands, fillTemplate, starts, withCommands } from "../lib/templates";
import { formatBytes } from "./BlocksPanel";
import { openLabel, startingValues, startsSentence, TemplateQuestions, WorktreeNote } from "./TabTemplates";
import { openAnswered } from "./templatestart";

/** What each kind of file is called in a listing. */
const MEMBER_LABEL: Record<api.WorkspaceMember, string> = {
  workflow: t("workspace.member.workflow"),
  notebook: t("workspace.member.notebook"),
  saved_commands: t("workspace.member.savedCommands"),
  layout: t("workspace.member.layout"),
  triggers: t("workspace.member.triggers"),
  sidecars: t("workspace.member.sidecars"),
  routing: t("workspace.member.routing"),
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
  // The committed layout being reviewed, by its path in the listing (spec 051, US10).
  const [reviewing, setReviewing] = useState<string | null>(null);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        aria-label={t("workspace.label")}
        aria-modal="true"
        showCloseButton={false}
        className="top-[12vh] flex max-h-[72vh] w-[760px] max-w-[94vw] translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-[94vw]"
      >
        <div className="flex h-10 flex-none items-center gap-2.5 border-b px-4">
          <span className="text-xs font-medium text-muted-foreground">{t("workspace.label")}</span>
          <span
            className="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground"
            title={dir?.project_root}
          >
            {dir
              ? t("workspace.header.at", { root: dir.project_root })
              : t("workspace.header.reading")}
          </span>
          <Button variant="ghost" size="xs" onClick={close}>
            {t("workspace.close")}
          </Button>
        </div>

        <div className={reviewing !== null ? "flex min-h-0 flex-1 flex-col" : "min-h-0 flex-1 overflow-auto"}>
          {reviewing !== null ? (
            <LayoutReview
              path={reviewing}
              onBack={() => setReviewing(null)}
              onOpened={() => {
                close();
                s.setSurface("terminal");
              }}
            />
          ) : !dir ? (
            <div data-slot="empty" className={NOTE}>Reading this project's .tervin/ directory…</div>
          ) : !dir.present ? (
            <div data-slot="empty" className={NOTE}>
              This project has no .tervin/ directory. One is a normal directory committed
              to the repository, holding workflows, notebooks, saved commands and launch
              configurations that everyone working on the repository gets.
            </div>
          ) : dir.entries.length === 0 && dir.problems.length === 0 && !dir.policy ? (
            // The one empty state in this panel with something to point at. `.tervin/`
            // exists and holds nothing, so the sentence names what goes in it and where
            // each kind is written from — which is the difference between a directory
            // nobody has filled and one Tervin cannot read.
            <div data-slot="empty" className={NOTE} data-testid="workspace-dir-empty">
              This project has a .tervin/ directory and nothing in it yet. Workflows and
              triggers are files you commit to it; notebooks are written by{" "}
              <strong>New notebook</strong> on the Notebooks panel. Tervin reads this
              directory and never writes it.
            </div>
          ) : (
            <>
              {dir.entries.map((entry) => (
                <Entry key={entry.path} entry={entry} enabled={enabled} onReview={setReviewing} />
              ))}
              {dir.problems.map((problem) => (
                <Problem key={problem.path} problem={problem} />
              ))}
              {dir.policy && <Policy policy={dir.policy} />}
              {/* A committed pattern that will not compile. Here rather than on the
                  notice rail, where the same report for the user's own triggers goes:
                  this is the mistake of whoever committed the file, and a cloned
                  repository must not be able to put a line in front of somebody who has
                  just opened a project. */}
              {dir.trigger_problems.map((problem) => (
                <div
                  key={problem.id}
                  data-testid="workspace-dir-trigger-problem"
                  className={ROW}
                >
                  <div className={LINE}>
                    <span className={NAME}>{problem.name}</span>
                    <span className={SUB}>triggers.toml</span>
                    <Tag title={t("workspace.tag.notRunning.why")}>
                      {t("workspace.tag.notRunning")}
                    </Tag>
                  </div>
                  <div className={SENTENCE}>{problem.sentence}</div>
                </div>
              ))}
              {dir.truncated && (
                <div className="px-6 py-2 text-xs text-muted-foreground">
                  {t("workspace.truncated")}
                </div>
              )}
            </>
          )}
        </div>

        {/* Kept while an answer is stored, even with nothing left to list: restoring the
            files puts that answer back in force, so it must stay possible to take back (#536). */}
        {reviewing === null &&
          dir &&
          (listed(dir) || dir.consent.state !== "unasked") && (
            <Decision dir={dir} onAnswer={(granted) => void s.answerWorkspaceDir(granted)} />
          )}
      </DialogContent>
    </Dialog>
  );
}

const NOTE = "max-w-[62ch] p-6 text-sm text-muted-foreground";

/** One row's inset and rhythm, shared by files, problems and trigger problems. */
const ROW = "flex min-w-0 flex-col gap-0.5 px-6 py-2";
const LINE = "flex min-w-0 items-baseline gap-2";
const NAME = "min-w-[12rem] overflow-hidden text-ellipsis whitespace-nowrap";
const SUB = "min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground";
const SUBNAME = "w-32 flex-none overflow-hidden text-ellipsis whitespace-nowrap text-xs text-muted-foreground";
const CODE = "min-w-0 flex-1 select-text font-mono break-words text-pretty";
const SENTENCE = "select-text text-xs text-muted-foreground text-pretty";

type Tone = "ok" | "plain";

/** A state in a word. Colour is never the statement: the word is, and green only agrees. */
function Tag({ tone = "plain", title, children }: { tone?: Tone; title: string; children: string }) {
  return (
    <Badge
      variant="outline"
      title={title}
      className={tone === "ok" ? "text-success" : "text-muted-foreground"}
    >
      {children}
    </Badge>
  );
}

/** One file, with the exact lines it would run under it. */
function Entry({
  entry,
  enabled,
  onReview,
}: {
  entry: api.WorkspaceEntry;
  enabled: boolean;
  onReview: (path: string) => void;
}) {
  const note = reach(entry);
  return (
    <div
      data-testid="workspace-dir-entry"
      className={ROW}
    >
      <div className={LINE}>
        <span className={NAME} title={entry.name}>
          {entry.name}
        </span>
        <span className={SUB}>
          {MEMBER_LABEL[entry.member]} · {entry.path} · {formatBytes(entry.bytes)}
          {entry.panes !== null && t("workspace.entry.panes", { n: entry.panes })}
        </span>
        <StatusTag enabled={enabled} member={entry.member} />
        {/* Offered whatever the answer is: without consent the host refuses the read, and the
            review says so, which is the panel asking (US10 AS1). */}
        {entry.member === "layout" && (
          <Button
            variant="outline"
            size="xs"
            data-testid="workspace-layout-review"
            onClick={() => onReview(entry.path)}
          >
            {t("workspace.layout.review")}
          </Button>
        )}
      </div>
      {entry.description && <div className="text-xs text-muted-foreground">{entry.description}</div>}
      {entry.commands.map((command, i) => (
        <div key={`${i}-${command.command}`} className={LINE}>
          {command.name && <span className={SUBNAME}>{command.name}</span>}
          {/* The command line is its own element and is never assembled from parts: it
              is the thing being read before it is agreed to, and it is what a reader
              will select and copy. */}
          <span className={CODE}>{command.command}</span>
        </div>
      ))}
      {entry.triggers.map((trigger, i) => (
        <TriggerRow key={`${i}-${trigger.name}`} trigger={trigger} enabled={enabled} />
      ))}
      {entry.routing.map((rule) => (
        <RoutingRow key={rule.id} rule={rule} />
      ))}
      {note && (
        <div className="text-xs text-muted-foreground" data-testid="workspace-dir-reach">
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
      className="flex min-w-0 flex-col gap-0.5 pl-2"
    >
      <div className={LINE}>
        <span className={SUBNAME}>{trigger.name}</span>
        <span className={CODE}>{trigger.pattern}</span>
        {!trigger.enabled && (
          <Tag title={t("workspace.tag.offInFile.why")}>{t("workspace.tag.offInFile")}</Tag>
        )}
      </div>
      {trigger.actions.map((action, i) => (
        <ActionRow key={i} action={action} enabled={enabled && trigger.enabled} />
      ))}
    </div>
  );
}

/**
 * One rule a repository proposes (spec 002): the runtime it names and every word it matches on,
 * each whole and wrapping, never behind an ellipsis, and each through {@link Literal}, so a
 * keyword's invisible characters are named: what is drawn is what consenting lets route.
 */
function RoutingRow({ rule }: { rule: api.RepositoryRoutingRule }) {
  const words = (testId: string, list: string[]) =>
    list.map((word, i) => (
      <span key={`${i}-${word}`} className="rounded-sm border px-1">
        <Literal text={word} testId={testId} />
      </span>
    ));
  return (
    <div data-testid="workspace-dir-routing-rule" className="flex min-w-0 flex-col gap-0.5 pl-2">
      <div className={LINE}>
        <span className={SUBNAME}>{rule.id}</span>
        <span className={CODE}>{rule.agent}</span>
        {!rule.enabled && (
          <Tag title={t("workspace.routing.off.why")}>{t("workspace.tag.offInFile")}</Tag>
        )}
      </div>
      {rule.keywords.length + rule.categories.length === 0 ? (
        <div className="text-xs text-muted-foreground">{t("workspace.routing.always")}</div>
      ) : (
        <div className="flex min-w-0 flex-wrap items-baseline gap-1 text-xs [overflow-wrap:anywhere]">
          {rule.keywords.length > 0 && <span className="text-muted-foreground">{t("workspace.routing.keywords")}</span>}
          {words("workspace-dir-routing-keyword", rule.keywords)}
          {rule.categories.length > 0 && <span className="text-muted-foreground">{t("workspace.routing.categories")}</span>}
          {words("workspace-dir-routing-category", rule.categories)}
        </div>
      )}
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
      <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <span className="w-32 flex-none">{REPORTS[action.action]}</span>
        <span className="min-w-0 flex-1">{ALREADY_ACTIVE[action.action]}</span>
      </div>
    );
  }

  const detail =
    action.action === "run"
      ? action.command
      : action.prompt;
  return (
    <div className={LINE}>
      <span className="w-32 flex-none text-xs text-muted-foreground">
        {action.action === "run" ? t("workspace.action.runs") : t("workspace.action.startsThread")}
      </span>
      <span className={CODE}>{detail}</span>
      {action.action === "start_thread" &&
        (action.attach_output ? (
          <Tag title={t("workspace.tag.outputAttached.why")}>
            {t("workspace.tag.outputAttached")}
          </Tag>
        ) : (
          <Tag title={t("workspace.tag.noOutputAttached.why")}>
            {t("workspace.tag.noOutputAttached")}
          </Tag>
        ))}
      {enabled ? (
        <Tag tone="ok" title={t("workspace.tag.enabled.why")}>
          {t("workspace.tag.enabled")}
        </Tag>
      ) : (
        <Tag title={t("workspace.tag.notEnabled.why")}>{t("workspace.tag.notEnabled")}</Tag>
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
 * this machine has saved and not the ones in `.tervin/layouts/`. Neither refusal is
 * written down anywhere the person reading this panel will meet it; a user who enables
 * the directory and then goes looking for "Tail a service" in Saved commands has to
 * find out here.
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
      // already there, and a summary of what is on screen underneath it is the sentence a
      // reader skips. What stayed is the half no row below repeats: that Enabling covers
      // the two actions that leave the pane, and that a command a trigger runs still
      // goes to Tervin Rules.
      return t("workspace.reach.triggers");
    case "sidecars":
      return t("workspace.reach.sidecars");
    case "routing":
      return t("workspace.reach.routing");
  }
}

/**
 * `policy.yaml`: its rule count, or why it is refused. No enabled tag either way, because the
 * answer below does not cover it.
 */
function Policy({ policy }: { policy: api.WorkspacePolicy }) {
  return (
    <div data-testid="workspace-dir-policy" className={ROW}>
      <div className={LINE}>
        <span className={NAME}>policy.yaml</span>
        <span className={SUB}>
          {t("workspace.member.policy")}
          {policy.problem === null && ` · ${t("workspace.policy.rules", { n: policy.rules })}`}
        </span>
        {policy.problem !== null && (
          <Tag title={t("workspace.tag.unreadable.why")}>{t("workspace.tag.unreadable")}</Tag>
        )}
      </div>
      {policy.problem !== null && <div className={SENTENCE}>{policy.problem}</div>}
      <div className="text-xs text-muted-foreground">
        {t("workspace.reach.policy")}
        {policy.allows > 0 && ` ${t("workspace.reach.policy.allows", { n: policy.allows })}`}
      </div>
    </div>
  );
}

/** A file that is in `.tervin/` and could not be used. */
function Problem({ problem }: { problem: api.WorkspaceProblem }) {
  return (
    <div
      data-testid="workspace-dir-problem"
      className={ROW}
    >
      <div className={LINE}>
        <span className={NAME} title={problem.path}>
          {problem.path}
        </span>
        <span className={SUB}>{MEMBER_LABEL[problem.member]}</span>
        <Tag title={t("workspace.tag.unreadable.why")}>{t("workspace.tag.unreadable")}</Tag>
      </div>
      <div className={SENTENCE}>{problem.sentence}</div>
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
      <Tag title={t("workspace.tag.matchingNow.why")}>{t("workspace.tag.matchingNow")}</Tag>
    );
  }
  return enabled ? (
    <Tag tone="ok" title={t("workspace.tag.enabled.why")}>
      {t("workspace.tag.enabled")}
    </Tag>
  ) : (
    <Tag title={t("workspace.tag.found.why")}>{t("workspace.tag.found")}</Tag>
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
  const commands =
    dir.command_count > 0
      ? t("workspace.decision.lines", { n: dir.command_count })
      : t("workspace.decision.above");
  // A rule is not a command line, and consenting lets it pick the agent: counted beside them.
  const rules = dir.entries.reduce((n, entry) => n + entry.routing.length, 0);
  const covered = rules > 0 ? t("workspace.decision.rules", { lines: commands, n: rules }) : commands;
  // Drawn in the same list and outside the answer, so the sentence about the answer says so.
  const lines = dir.policy ? t("workspace.decision.notPolicy", { lines: covered }) : covered;
  // Said in the stale banner too, because a `triggers.toml` under a stale answer is not
  // dormant — it is matching, which is a different thing from being enabled.
  const patterns = dir.entries.reduce((n, entry) => n + entry.triggers.length, 0);
  const withdraw = (
    <Button
      variant="outline"
      data-testid="workspace-dir-withdraw"
      onClick={() => onAnswer(false)}
    >
      {t("workspace.decision.withdraw")}
    </Button>
  );
  return (
    <div
      className="flex min-w-0 flex-none flex-col gap-2 border-t px-6 py-3"
    >
      {consent.state === "stale" && (
        <div className="text-xs text-muted-foreground" data-testid="workspace-dir-stale">
          {t("workspace.stale", { when: formatWhen(consent.at) })}
          {patterns > 0 && t("workspace.stale.matching", { n: patterns })}
        </div>
      )}
      {consent.state !== "given" && unattended > 0 && (
        <div className="text-xs font-medium text-foreground" data-testid="workspace-dir-unattended">
          {t("workspace.unattended.lead")}
          {runs > 0 && t("workspace.unattended.runs", { n: runs })}
          {runs > 0 && threads > 0 && t("workspace.unattended.and")}
          {threads > 0 && t("workspace.unattended.threads", { n: threads })}
          {t("workspace.unattended.rules")}
          {threads > 0 && t("workspace.unattended.output")}
        </div>
      )}
      <div className="flex min-w-0 items-center gap-3">
        {consent.state === "given" ? (
          <>
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">
              {t("workspace.decision.given", { when: formatWhen(consent.at), lines })}
            </span>
            {withdraw}
          </>
        ) : (
          <>
            <span className="min-w-0 flex-1 text-xs text-muted-foreground">{t("workspace.decision.pending", { lines })}</span>
            {/* An answer that does not cover these files is still an answer, and takes
                effect again if they change back. */}
            {consent.state === "stale" && withdraw}
            {listed(dir) && (
              <Button data-testid="workspace-dir-enable" onClick={() => onAnswer(true)}>
                {t("workspace.decision.enable")}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Whether `.tervin/` holds anything Tervin recognises, which is what Enable would cover. */
function listed(dir: api.WorkspaceDirectory): boolean {
  return dir.present && (dir.entries.length > 0 || dir.problems.length > 0);
}

/** An RFC 3339 timestamp as a date somebody can read, or as itself if it will not parse. */
function formatWhen(at: string): string {
  const when = new Date(at);
  return Number.isNaN(when.getTime()) ? at : when.toLocaleString();
}

// ---------------------------------------------------------------- a committed layout's review

/** A root as a sentence quotes it, or what to say when the window has none. */
function rootPart(root: string | null): ReviewText[number] {
  return root === null ? "no project" : { untrusted: root, ltr: true };
}

/**
 * The marks and the list for a command or a directory holding anything outside printable
 * ASCII: drawn order can differ from typed order, and a font can draw a character as nothing,
 * so each code point is named in the order it is typed or used (review rounds 3 and 5).
 */
function CodePointList({ text, kind }: { text: string; kind: "command" | "directory" }) {
  const list = codePoints(text);
  if (!list) return null;
  return (
    <div className={SENTENCE}>
      <span data-testid="layout-review-nonascii">
        {kind === "command"
          ? "Holds characters outside printable ASCII; drawn order can differ from typed order."
          : "Holds characters outside printable ASCII; drawn order can differ from the order the path is used in."}
      </span>
      <details data-testid="layout-review-codepoints">
        <summary>Its code points, in order</summary>
        <ol className="flex flex-wrap gap-x-2 font-mono">
          {list.map((code, i) => (
            <li key={i}>{code}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}

/** One pane as the review draws it: where it opens and why, what is typed, what was dropped. */
function ReviewPane({
  pane,
  root,
  runs = false,
}: {
  pane: CommittedPaneReview;
  /** What its directories are inside: a template can open in another folder (#982). */
  root?: string;
  /** Whether Open starts the command, which only a template does. */
  runs?: boolean;
}) {
  const typed = pane.command !== null && pane.commandRefused === null;
  const escapes = (text: string) => visibleRuns(text).some((run) => typeof run !== "string");
  return (
    <div data-testid="layout-review-pane" className={ROW}>
      <div className={LINE}>
        <span className={NAME}>
          <bdi>
            <Runs text={pane.name ?? pane.title} />
          </bdi>
        </span>
        <span className={SUB}>
          pane{" "}
          <bdi>
            <Runs text={pane.id} />
          </bdi>
        </span>
      </div>
      {pane.renamed && (
        <div className={SENTENCE} data-testid="layout-review-renamed">
          <Said text={pane.renamed} />
        </div>
      )}
      {pane.cwd !== "" && (
        <div className={LINE}>
          <span className={SUBNAME}>Written as</span>
          <Literal text={pane.cwd} testId="layout-review-cwd" />
        </div>
      )}
      {pane.cwd !== "" && <CodePointList text={pane.cwd} kind="directory" />}
      <div className={LINE}>
        <span className={SUBNAME}>Opens in</span>
        {pane.opensAt === null ? (
          <span className={SENTENCE}>Waiting for the host to say where this directory leads.</span>
        ) : (
          <Literal text={pane.opensAt} testId="layout-review-opens" />
        )}
      </div>
      {pane.opensAt !== null && <CodePointList text={pane.opensAt} kind="directory" />}
      {pane.fallback && (
        <div className={SENTENCE} data-testid="layout-review-fallback">
          <Said text={pane.fallback} />
        </div>
      )}
      {/* What "resolved" promises, and no more (review-gate.md (a′)2): the check is the window
          asking again when Open is pressed, not one the spawn makes. */}
      {pane.cwd !== "" && pane.opensAt !== null && (
        <div className={SENTENCE} data-testid="layout-review-checked">
          {pane.fallback === null
            ? `Resolved inside ${root ?? "the repository"} at the last check before the shell starts, which is this window asking the host again when Open is pressed. A directory moved, replaced or removed after that check is not checked again.`
            : `Not resolved at that check, so this pane is started at ${root ? `the root of ${root}` : "the repository root"} instead, a path likewise not checked again after Open's check.`}
        </div>
      )}
      {pane.command !== null && (
        <div className={LINE}>
          <span className={SUBNAME}>{!typed ? "Not typed" : runs && !escapes(pane.command) ? "Runs" : "Typed, not run"}</span>
          <Literal text={pane.command} testId="layout-review-command" />
        </div>
      )}
      {pane.commandRefused && (
        <div className={SENTENCE} data-testid="layout-review-refused-command">
          <Said text={pane.commandRefused} />
        </div>
      )}
      {typed && escapes(pane.command!) && (
        <div className={SENTENCE} data-testid="layout-review-typed-as-written">
          {runs
            ? "A command with a code point drawn as U+XXXX is not run. It is offered in its terminal, with the character itself."
            : "Each code point drawn as U+XXXX here is typed as the character itself."}
        </div>
      )}
      {pane.command !== null && <CodePointList text={pane.command} kind="command" />}
      {pane.dropped.length > 0 && (
        <div className={SENTENCE} data-testid="layout-review-dropped">
          Dropped from the file: {pane.dropped.join(", ")}. A committed layout may not choose what
          runs or what it runs with, so this pane opens as a login shell.
        </div>
      )}
    </div>
  );
}

/** What the review was drawn from: both routes' answers, and the project the window was in. */
interface Drawn {
  /** The window's project root when the review was read (`environment.project_root`). */
  w: string | null;
  read: api.CommittedLayout;
  dirs: api.DirectoryAnswers;
  /** The directories asked about, in order; Open asks about the same ones again. */
  sent: string[];
  review: CommittedReview;
}

type Reading =
  | { state: "reading" }
  | { state: "failed"; failure: ReviewText }
  | ({ state: "drawn" } & Drawn);

/** A template's questions answered, and the review of what would open with those answers (#982). */
interface Answered {
  values: Record<string, string>;
  filled: api.TemplateFilled;
  review: CommittedReview;
  /** What the panes open in, as a sentence names it. */
  root: string;
}

/** The reviewed layout with `filled` in it, its directories where `dirs` says they lead. */
function answeredReview(drawn: Drawn, filled: api.TemplateFilled, dirs: api.DirectoryAnswers): Omit<Answered, "values"> {
  const root = filled.worktree ? "the new worktree" : filled.folder ? "the folder you chose" : "the repository";
  const text = withCommands(drawn.read.text, filled.commands);
  return { filled, root, review: fromCommitted(text, dirs.root, dirs.answers, `the root of ${root}`) };
}

/** Where the directories asked about would lead in a worktree that is not there yet. */
function inWorktree(drawn: Drawn, place: api.WorktreePlace): api.DirectoryAnswers {
  const from = drawn.dirs.root;
  return {
    root: place.path,
    answers: drawn.dirs.answers.map((answer) =>
      "resolved" in answer ? { ...answer, resolved: place.path + answer.resolved.slice(from.length) } : answer,
    ),
  };
}

/** The first directory that leads to another place in the worktree than the review drew, or null. */
function leadsElsewhere(drawn: api.DirectoryAnswers, there: api.DirectoryAnswers): string | null {
  const within = (at: api.DirectoryAnswers, i: number) => {
    const answer = at.answers[i]!;
    return "resolved" in answer ? answer.resolved.slice(at.root.length) : "";
  };
  const i = there.answers.findIndex((answer, i) => "resolved" in answer && within(there, i) !== within(drawn, i));
  return i < 0 ? null : there.answers[i]!.written;
}

function fillFor(drawn: Drawn, values: Record<string, string>): Promise<api.TemplateFilled> {
  return fillTemplate(drawn.review.asks, committedCommands(drawn.read.text), values, drawn.sent);
}

function windowRoot(): string | null {
  return useWorkspace.getState().environment?.project_root ?? null;
}

/** A route's refusal, its sentence drawn whole as the host's. */
function routeFailure(route: "read" | "dirs", error: unknown): ReviewText {
  return [
    route === "read" ? "Reading the layout was refused: " : "Asking where its directories lead was refused: ",
    { untrusted: describeError(error), ltr: true },
    " Nothing was opened.",
  ];
}

/** Read the layout and ask where its directories lead: what the review is drawn from. */
async function readLayout(path: string): Promise<Reading> {
  const w = windowRoot();
  let read: api.CommittedLayout;
  try {
    read = await api.workspaceLayoutRead(path);
  } catch (error) {
    return { state: "failed", failure: routeFailure("read", error) };
  }
  const sent = fromCommitted(read.text, read.root).unresolved;
  let dirs: api.DirectoryAnswers;
  try {
    dirs = await api.workspaceLayoutDirs(sent);
  } catch (error) {
    return { state: "failed", failure: routeFailure("dirs", error) };
  }
  return { state: "drawn", w, read, dirs, sent, review: fromCommitted(read.text, read.root, dirs.answers) };
}

function sameAnswer(a: api.DirectoryAnswer, b: api.DirectoryAnswer): boolean {
  if (a.written !== b.written) return false;
  if ("resolved" in a || "resolved" in b) return "resolved" in a && "resolved" in b && a.resolved === b.resolved;
  return a.refused === b.refused && a.sentence === b.sentence;
}

/**
 * What differs between the reading the review was drawn from and Open's, structurally
 * (review-gate.md (b)8): every root, the text and its digest, and each answer by variant,
 * `written`, `resolved`, `refused` and `sentence`. It compares answers: two disk states that
 * give one answer are the same to it.
 */
function whatChanged(drawn: Drawn, read: api.CommittedLayout, dirs: api.DirectoryAnswers): string[] {
  const root = drawn.read.root;
  const changed: string[] = [];
  if (read.text !== drawn.read.text || read.digest !== drawn.read.digest) changed.push("the layout file changed");
  if (read.root !== root || dirs.root !== root || drawn.dirs.root !== root) changed.push("the repository root changed");
  if (
    dirs.answers.length !== drawn.dirs.answers.length ||
    dirs.answers.some((answer, i) => !sameAnswer(answer, drawn.dirs.answers[i]!))
  ) {
    changed.push("where a directory leads changed");
  }
  return changed;
}

/**
 * The review of one committed layout, and Open, the only control that opens it (spec 051,
 * US10; review-gate.md (b)7 and (b)8).
 *
 * Open asks both routes again and opens the configuration this review drew only when nothing
 * it was drawn from has changed and the window is still in the project it was drawn in, with a
 * last check of that in the same task as the call to `openLayout`. A change of project while
 * the answers are pending, there and back again included, cancels it. A route failure, a
 * change and a cancelled Open each open nothing and say why; a refused command and a reviewed
 * root fallback are not reasons to stop, because each opens as the review said.
 */
function LayoutReview({
  path,
  onBack,
  onOpened,
}: {
  path: string;
  onBack: () => void;
  onOpened: () => void;
}) {
  const [reading, setReading] = useState<Reading>({ state: "reading" });
  const [said, setSaid] = useState<ReviewText | null>(null);
  const [checking, setChecking] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [answered, setAnswered] = useState<Answered | null>(null);
  const live = useRef(true);

  async function load() {
    setReading({ state: "reading" });
    setAnswered(null);
    const next = await readLayout(path);
    if (!live.current) return;
    setReading(next);
    // What was typed is kept over a second reading, under the defaults the file has now.
    if (next.state === "drawn") setValues((typed) => ({ ...startingValues(next.review.asks), ...typed }));
  }

  /** Put the answers in, and draw what would open and run. Nothing is written. */
  async function answer(drawn: Drawn) {
    if (checking) return;
    setSaid(null);
    setChecking(true);
    try {
      const filled = await fillFor(drawn, values);
      const dirs = filled.worktree ? inWorktree(drawn, filled.worktree) : (filled.folder ?? drawn.dirs);
      if (live.current) setAnswered({ values, ...answeredReview(drawn, filled, dirs) });
    } catch (error) {
      if (live.current) setSaid([{ untrusted: describeError(error), ltr: true }]);
    } finally {
      if (live.current) setChecking(false);
    }
  }

  /** Open an answered template: the last thing the press does, after every check that `open` makes. */
  async function openTemplate(drawn: Drawn, shown: Answered) {
    // Watched to the end, a change and its reversal included: git can take a while over a worktree.
    let moved = false;
    const stop = useWorkspace.subscribe((s) => {
      moved ||= (s.environment?.project_root ?? null) !== drawn.w;
    });
    setChecking(true);
    try {
      const now = await fillFor(drawn, shown.values);
      if (!live.current) return;
      if (moved || JSON.stringify(now) !== JSON.stringify(shown.filled)) {
        setSaid(["Nothing was opened: since this review was drawn, the project or what the answers lead to changed. It is asked again below."]);
        await load();
        return;
      }
      const place = shown.filled.worktree;
      if (!place) {
        openAnswered(shown.review.config!, true, shown.filled.folder?.root ?? drawn.read.root);
        onOpened();
        return;
      }
      const cut = await api.templateWorktreeCut(place, drawn.sent);
      const say = useWorkspace.getState().pushNotice;
      if (!live.current || moved) {
        say(t("template.worktree.leftUnopened", { path: cut.root }));
        if (live.current) onOpened();
        return;
      }
      // A directory that commit does not have opens at the root, as the note under the worktree said.
      // One that leads elsewhere there is not the folder that was read, so nothing is run in it.
      const elsewhere = leadsElsewhere(inWorktree(drawn, place), cut);
      openAnswered(answeredReview(drawn, shown.filled, cut).review.config!, elsewhere === null, cut.root);
      if (elsewhere !== null) say(t("template.worktree.elsewhere", { path: elsewhere }));
      onOpened();
    } catch (error) {
      if (live.current) setSaid(["Nothing was opened: ", { untrusted: describeError(error), ltr: true }]);
    } finally {
      stop();
      if (live.current) setChecking(false);
    }
  }

  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  async function open(drawn: Drawn) {
    setSaid(null);
    const before = windowRoot();
    if (before !== drawn.w) {
      setSaid([
        "The project changed from ",
        rootPart(drawn.w),
        " to ",
        rootPart(before),
        " since this review was drawn, so nothing was opened. The review below is read again for the project the window is in.",
      ]);
      await load();
      return;
    }
    // Subscribed before either route is asked, so a change and its reversal while they are
    // pending are both seen: the answers were asked for across a change either way.
    let moved: { to: string | null } | null = null;
    const stop = useWorkspace.subscribe((s) => {
      const root = s.environment?.project_root ?? null;
      if (moved === null && root !== drawn.w) moved = { to: root };
    });
    setChecking(true);
    let failure: ReviewText | null = null;
    let read: api.CommittedLayout | null = null;
    let dirs: api.DirectoryAnswers | null = null;
    try {
      try {
        read = await api.workspaceLayoutRead(path);
      } catch (error) {
        failure = routeFailure("read", error);
      }
      if (!failure) {
        try {
          dirs = await api.workspaceLayoutDirs(drawn.sent);
        } catch (error) {
          failure = routeFailure("dirs", error);
        }
      }
    } finally {
      stop();
    }
    if (!live.current) return;
    setChecking(false);
    const cancelled = moved as { to: string | null } | null;
    if (cancelled) {
      setSaid([
        "The project changed from ",
        rootPart(drawn.w),
        " to ",
        rootPart(cancelled.to),
        " while Open was checking, so nothing was opened. The review below is read again for the project the window is in.",
      ]);
      await load();
      return;
    }
    if (failure) {
      setReading({ state: "failed", failure });
      return;
    }
    const changed = whatChanged(drawn, read!, dirs!);
    if (changed.length > 0) {
      setSaid([
        `Nothing was opened: since this review was drawn, ${changed.join(", and ")}. The review below is read again from what is there now.`,
      ]);
      await load();
      return;
    }
    // The last check, in the same task as the call that opens.
    const config = (answered ?? drawn).review.config;
    if (windowRoot() !== drawn.w || config === null) {
      await load();
      return;
    }
    if (answered) {
      await openTemplate(drawn, answered);
      return;
    }
    useWorkspace.getState().openLayout(config);
    onOpened();
  }

  const drawn = reading.state === "drawn" ? reading : null;
  const review = answered?.review ?? drawn?.review ?? null;
  const asking = drawn !== null && answered === null && asksFirst(drawn.review.asks) && drawn.review.config !== null;
  const count = answered?.review.config?.panes.filter(starts).length ?? 0;
  const rootsAgree = drawn !== null && drawn.dirs.root === drawn.read.root;
  const canOpen = review !== null && review.config !== null && rootsAgree && !checking && !asking;

  return (
    <div
      role="region"
      aria-label="Review of a committed layout"
      data-testid="layout-review"
      data-state={reading.state}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div className={`${ROW} flex-none`}>
        <div className={LINE}>
          <span className={SUBNAME}>Layout</span>
          <Literal text={path} />
        </div>
        {drawn && (
          <div className={LINE}>
            <span className={SUBNAME}>Repository root</span>
            <Literal text={drawn.read.root} />
          </div>
        )}
        <div role="status" className="text-xs text-foreground">
          {said && (
            <span data-testid="layout-review-said">
              <Said text={said} />
            </span>
          )}
        </div>
      </div>

      {/* Only the panes scroll: Open and Back sit below in a footer that does not. */}
      <div data-testid="layout-review-scroll" className="min-h-0 flex-1 overflow-auto">
      {reading.state === "reading" && (
        <div className={NOTE}>Reading the layout and asking the host where its directories lead…</div>
      )}
      {reading.state === "failed" && (
        <div className={ROW}>
          <div className={SENTENCE} data-testid="layout-review-failure">
            <Said text={reading.failure} />
          </div>
        </div>
      )}
      {review && (
        <>
          {review.refused.map((text, i) => (
            <div key={`refused-${i}`} className={ROW}>
              <div className="text-xs text-foreground" data-testid="layout-review-refusal">
                <Said text={text} />
              </div>
            </div>
          ))}
          {review.notes.map((text, i) => (
            <div key={`note-${i}`} className={ROW}>
              <div className={SENTENCE} data-testid="layout-review-note">
                <Said text={text} />
              </div>
            </div>
          ))}
          {asking && drawn && (
            <div className={`${ROW} flex flex-col gap-3`}>
              <TemplateQuestions
                fields={drawn.review.asks}
                values={values}
                onChange={setValues}
                onSubmit={() => void answer(drawn)}
                onBack={onBack}
              />
            </div>
          )}
          {answered?.filled.worktree && (
            <div className={ROW}>
              <WorktreeNote place={answered.filled.worktree} />
              <p className="m-0 text-xs text-muted-foreground">{t("template.worktree.dirs")}</p>
            </div>
          )}
          {!asking &&
            review.panes.map((pane) => (
              <ReviewPane key={pane.id} pane={pane} root={answered?.root} runs={answered !== null} />
            ))}
        </>
      )}
      </div>

      <div data-testid="layout-review-footer" className="flex min-w-0 flex-none items-center gap-3 border-t px-6 py-3">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          {canOpen && answered
            ? `Open asks the host again, and opens these only if nothing above has changed. ${startsSentence(count)}`
            : asking
            ? t("template.asksFirst")
            : canOpen
            ? "Open asks the host again, and opens these panes only if nothing above has changed. Commands are typed and wait for Return."
            : checking
              ? "Asking the host again…"
              : review && review.config === null && review.refused.length === 0
                ? "The host did not say where every directory leads, so nothing can open."
                : drawn && !rootsAgree
                  ? "The two answers named different repository roots, so nothing can open."
                  : review
                    ? "Nothing in this layout can open."
                    : null}
        </span>
        <Button variant="outline" onClick={answered ? () => setAnswered(null) : onBack}>
          Back
        </Button>
        {asking && !checking && rootsAgree && (
          <Button onClick={() => void answer(drawn)}>{t("template.review")}</Button>
        )}
        {canOpen && <Button onClick={() => void open(drawn!)}>{answered ? openLabel(count) : "Open"}</Button>}
      </div>
    </div>
  );
}
