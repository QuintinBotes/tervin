/**
 * The workflows a project committed, and the one place they are run from.
 *
 * A workflow is a named sequence of command lines kept in `.tervin/workflows/` — "how
 * you cut a release here" written down in the repository rather than in a chat message.
 * `WorkspaceDirectory` is where the directory is read and answered for; this is where
 * one of the files in it is filled in and started.
 *
 * ## What is agreed to is the rendered lines
 *
 * `lib/steprunner.ts` is the only thing in the product that presses Return, and its
 * header says what buys that: consent given to a sequence shown in full beforehand. This
 * surface is that showing. The step list on the review screen is not a summary and not a
 * count — it is the exact strings that go to the prompt, produced by the host from the
 * file and the values, so nothing is assembled here out of parts.
 *
 * The rendering happens in Rust for the reason `SavedCommands` gives: what counts as a
 * hole is decided in one place. A second implementation here would eventually disagree
 * with `saved::render` about `${HOME}` or `awk '{print $1}'`, and the disagreement would
 * reach a shell.
 *
 * ## Nothing here is enabled by a file existing
 *
 * `workflow_plan` refuses until this project's `.tervin/` has been read and enabled, and
 * again after any of it changes. So a repository that arrives with a clone lists its
 * workflows and can start none of them, and the panel says so with the route to the
 * question rather than leaving a row that fails when it is pressed.
 *
 * ## Values are text, and there are no types
 *
 * Warp's format gives an argument a name, a description and a default and says nothing
 * about what it is. Tervin does not invent one: a value is substituted as written and
 * never shell-quoted, which is why the line is read before it runs. A hole left empty
 * stays shown in the command — `rm -rf {{path}}` must not become `rm -rf` — and the
 * review screen names the ones still standing.
 *
 * ## Export is a file, and the copy says so
 *
 * Warp Drive's other half is a share link, and Tervin refuses it permanently: it needs
 * an account, a server and somebody to run them. So the control here reads "Export to a
 * file", what comes back is the path that was written, and the footer says there is
 * nowhere else for it to go. A button labelled Share that produced a file path would be
 * the fake feature parity DESIGN.md lists as an instant reject, which is why
 * `export.dom.test.tsx` asserts the words rather than trusting them.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { save as chooseDestination } from "@tauri-apps/plugin-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CommandDialog } from "@/components/ui/command";
import { Literal } from "@/design/tervin/Literal";
import { EXTENSION_HANDLE } from "../design/themes";
import * as api from "../lib/api";
import { t } from "../lib/strings";
import { describeError, errorCode, useWorkspace } from "../lib/store";
import {
  describeStepRun,
  livePorts,
  startStepRun,
  type StepRun,
  type StepRunHandle,
} from "../lib/steprunner";
import { paneObservability, stepPaneAccess } from "./TerminalPane";

/**
 * Which screen the panel is on, when a run is not.
 *
 * A run in flight draws over all three, because a panel showing a list of workflows
 * while one of them is typing into a pane would be the wrong thing on screen.
 */
type Mode =
  | { kind: "list" }
  /** Filling in one workflow's holes. Only reached when it has any. */
  | { kind: "fill"; workflow: api.WorkflowView }
  /** Reading the lines that would be submitted, before anything is. */
  | { kind: "plan"; workflow: api.WorkflowView; values: [string, string][]; plan: api.WorkflowPlan };

export function Workflows() {
  const s = useWorkspace();
  const [list, setList] = useState<api.WorkflowList | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  const [refusal, setRefusal] = useState<string | null>(null);
  /** What the last export wrote, or why it did not. Cleared when another one starts. */
  const [exported, setExported] = useState<string | null>(null);
  /** The run this panel started, so a run somebody else started is not drawn as ours. */
  const [runId, setRunId] = useState<string | null>(null);
  const handle = useRef<StepRunHandle | null>(null);

  const close = () => s.setWorkflowsOpen(false);

  // Read on open rather than from a store field. The listing is of files on disk, and a
  // `git pull` since the panel was last opened is exactly the case where a stale one
  // would offer a command that is no longer in the repository.
  useEffect(() => {
    api
      .workflows()
      .then(setList)
      .catch((e) => s.pushNotice(describeError(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enabled = list?.consent.state === "given";
  const tab = s.tabs.find((t) => t.id === s.activeTabId);
  const paneId = tab?.activePaneId ?? null;
  const run = runId && s.stepRun?.id === runId ? s.stepRun : null;
  /**
   * A sequence somewhere in the workspace that has not finished.
   *
   * One at a time, and the reason is the store rather than the runner: `stepRun` is a
   * single slot, so a second run would overwrite the first one's progress and every
   * sentence about either would be about whichever reported last. Refused with the name
   * of the run in the way, which is also the answer to "why is Run disabled".
   *
   * It is not `run` above: this panel draws its own run as a run. What this catches is
   * one started before the panel was closed and reopened, which is exactly when nothing
   * else on screen would say a sequence is in flight.
   */
  const inFlight = s.stepRun && s.stepRun.outcome === null ? s.stepRun : null;

  /** Ask the host for the lines this workflow would submit. */
  const review = useCallback(
    async (workflow: api.WorkflowView, values: [string, string][]) => {
      setRefusal(null);
      try {
        const plan = await api.workflowPlan(workflow.path, values);
        setMode({ kind: "plan", workflow, values, plan });
      } catch (e) {
        // The two the host raises by name are answerable here rather than in the rail:
        // "not enabled" has a route, and "no such workflow" means this listing is out of
        // date. Anything else is a failure and belongs on the rail like the rest.
        if (errorCode(e) === "workspace_not_enabled" || errorCode(e) === "no_such_workflow") {
          setRefusal(describeError(e));
        } else {
          s.pushNotice(describeError(e));
        }
      }
    },
    [s],
  );

  /**
   * Open one workflow: its fill screen where it has holes, its lines where it has none.
   *
   * Both are showing rather than running, which is what lets the command palette name a
   * workflow directly. A row there and a row here are the same act — this function — so
   * there is one answer to what opening a workflow does and no second one that could
   * quietly acquire a Return.
   */
  const choose = useCallback(
    (workflow: api.WorkflowView) => {
      setRefusal(null);
      if (workflow.parameters.length > 0) setMode({ kind: "fill", workflow });
      else void review(workflow, []);
    },
    [review],
  );

  /**
   * The workflow the palette named, opened once the listing has been read.
   *
   * The request is *taken* rather than remembered, and that is the whole design: clearing
   * it is what lets Back reach the list without being bounced straight out of it, and it
   * is also what lets the palette — which opens over this panel — name a second workflow,
   * or the same one again, and be answered. A flag held in the component could do the
   * first of those and would silently drop the second.
   *
   * A directory nobody has enabled is deliberately not answered here. The list already
   * carries that sentence and the route to the question, and saying it a second time on
   * the way past would be two refusals for one cause.
   */
  useEffect(() => {
    const path = s.workflowFocus;
    if (!list || !path) return;
    s.setWorkflowsOpen(true, null);
    const workflow = list.workflows.find((w) => w.path === path);
    // The project's answer is not about an extension's, which was answered for at its install.
    const extensions = path.startsWith(EXTENSION_HANDLE);
    if (!extensions && list.consent.state !== "given") return;
    if (workflow) {
      choose(workflow);
    } else {
      // The palette drew its row from the listing read when the project was opened; this
      // one was read a moment ago. A file that has left the repository between the two is
      // said rather than silently ignored — otherwise the panel opens on its list and
      // looks like the row did nothing.
      setRefusal(
        extensions
          ? `${path} is not in an extension in use any more. This list was read just now.`
          : `${path} is not in this project's .tervin/ any more. This list was read just now.`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, s.workflowFocus]);

  /**
   * Write one workflow to a file the user names.
   *
   * Not gated on `.tervin/` being enabled, and the line is the one `notebook_open` draws:
   * reading a document is reading. Consent gates the route that puts a committed command
   * line at a prompt, and copying a file the user can already open in their editor is not
   * that route — so a repository nobody has enabled can still have its workflows read out.
   */
  const exportToFile = useCallback(async (workflow: api.WorkflowView) => {
    setExported(null);
    try {
      const destination = await chooseDestination({
        defaultPath: basename(workflow.path),
        filters: [{ name: "Workflow", extensions: ["yaml", "yml"] }],
      });
      // Null is the dialog being dismissed, which is not an error and gets no message.
      if (typeof destination !== "string") return;
      const written = await api.workflowExport(workflow.path, destination);
      // The path the host used, not the one that went in: a `~/` is expanded on that
      // side, and a sentence naming a path nothing wrote to is a sentence that is wrong.
      setExported(`Wrote ${written.bytes.toLocaleString()} bytes to ${written.path}.`);
    } catch (e) {
      setExported(describeError(e));
    }
  }, []);

  /**
   * Run what is drawn. An extension's is read again first: one whose files changed, or that was
   * removed, since its lines were listed runs nothing, and the lines as they are now are drawn.
   */
  async function runReviewed(workflow: api.WorkflowView, values: [string, string][], plan: api.WorkflowPlan) {
    if (plan.extension !== null) {
      setRefusal(null);
      try {
        const now = await api.workflowPlan(plan.path, values);
        if (now.digest !== plan.digest) {
          setMode({ kind: "plan", workflow, values, plan: now });
          setRefusal(t("extensions.planChanged", { id: plan.extension }));
          return;
        }
      } catch (e) {
        setMode({ kind: "list" });
        setRefusal(describeError(e));
        return;
      }
      // Another press, or another panel, may have started one while this was read.
      const going = useWorkspace.getState().stepRun;
      if (going !== null && going.outcome === null) return;
    }
    start(plan);
  }

  function start(plan: api.WorkflowPlan) {
    if (!paneId) {
      s.pushNotice("There is no pane to run a workflow in.");
      return;
    }
    const started = startStepRun(
      {
        name: plan.name,
        paneId,
        cwd: s.panes[paneId]?.cwd ?? null,
        steps: plan.steps.map((step) => ({ name: step.name, command: step.command })),
        // What makes the run recordable, and it has to be here as well as on the Tasks
        // surface: both screens list the same files, and a workflow with an unfilled hole
        // can only be run from this panel. Without it `describeLastRun` would draw "Never
        // run from Tervin" against a file this panel had just run — see `runrecord.ts` on
        // why the root has to travel with a path that is relative to `.tervin/`.
        origin: list ? { root: list.project_root, path: plan.path } : null,
      },
      livePorts(stepPaneAccess),
    );
    handle.current = started;
    setRunId(started.id);
    void started.outcome.then(() => {
      // Said once on the rail as well as here, because a sequence outlives the panel:
      // it is normal to start one and go and look at the pane it is running in. The
      // sentence comes from `describeStepRun` so the two cannot differ.
      const finished = useWorkspace.getState().stepRun;
      if (finished && finished.id === started.id) {
        useWorkspace.getState().pushNotice(describeStepRun(finished));
      }
    });
  }

  return (
    <Overlay onClose={close} label="Workflows">
      <div className="flex h-10 flex-none items-center gap-2.5 border-b px-4">
        <span className="text-xs font-medium text-muted-foreground">Workflows</span>
        <span className="text-xs text-muted-foreground min-w-0 overflow-hidden text-ellipsis whitespace-nowrap min-h-0 flex-1" title={list?.project_root}>
          {list ? `.tervin/workflows/ in ${list.project_root}` : "Reading .tervin/…"}
        </span>
        <Button variant="ghost" size="sm" data-testid="workflows-close" onClick={close}>
          Close
        </Button>
      </div>

      {run ? (
        <RunView
          run={run}
          onCancel={() => handle.current?.cancel()}
          onBack={() => {
            setRunId(null);
            setMode({ kind: "list" });
          }}
        />
      ) : mode.kind === "fill" ? (
        <FillForm
          workflow={mode.workflow}
          refusal={refusal}
          onBack={() => {
            setRefusal(null);
            setMode({ kind: "list" });
          }}
          onReview={(values) => void review(mode.workflow, values)}
        />
      ) : mode.kind === "plan" ? (
        <PlanView
          plan={mode.plan}
          refusal={refusal}
          paneId={paneId}
          inFlight={inFlight}
          onBack={() => {
            setRefusal(null);
            setMode({ kind: "list" });
          }}
          onRun={() => void runReviewed(mode.workflow, mode.values, mode.plan)}
        />
      ) : (
        <ListView
          list={list}
          enabled={enabled}
          refusal={refusal}
          exported={exported}
          inFlight={inFlight}
          onOpenDirectory={() => {
            close();
            s.setWorkspaceDirOpen(true);
          }}
          onExport={(workflow) => void exportToFile(workflow)}
          onChoose={choose}
        />
      )}
    </Overlay>
  );
}

/** The file's own name, which is what a save dialog should open with. */
function basename(path: string): string {
  const parts = path.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

/** Every workflow in the directory, and what stands between them and running. */
function ListView({
  list,
  enabled,
  refusal,
  exported,
  inFlight,
  onChoose,
  onExport,
  onOpenDirectory,
}: {
  list: api.WorkflowList | null;
  enabled: boolean;
  refusal: string | null;
  exported: string | null;
  inFlight: StepRun | null;
  onChoose: (workflow: api.WorkflowView) => void;
  onExport: (workflow: api.WorkflowView) => void;
  onOpenDirectory: () => void;
}) {
  if (!list) return <div data-slot="empty" className="p-6 text-sm text-muted-foreground max-w-[62ch]">Reading this project's workflows…</div>;

  // Written once and drawn on both paths below. The empty state is exactly where one of
  // these sentences belongs — a workflow the palette offered and this listing no longer
  // holds is most likely the only one there was — and a refusal that appeared on every
  // screen except that one would leave the panel looking like the row did nothing.
  const said = refusal && (
    <div
      className="text-xs text-foreground py-1.5 px-2.5"
      data-testid="workflows-refusal"
    >
      {refusal}
    </div>
  );

  if (list.workflows.length === 0 && list.problems.length === 0) {
    return (
      <>
        {said}
        {/* No control and no chord, and that is the honest answer rather than a missing
            one: Tervin reads `.tervin/` and never writes it, so there is no button here
            that would create a workflow. What a reader can act on is the path, which is
            what the sentence names. */}
        <div data-slot="empty" className="p-6 text-sm text-muted-foreground max-w-[62ch]" data-testid="workflows-empty">
          This project has no workflows. One is a YAML file you commit to{" "}
          <code>.tervin/workflows/</code>. Tervin reads that directory and never writes
          it.
        </div>
      </>
    );
  }

  return (
    <>
      <div className="min-h-0 min-w-0 flex-1 overflow-auto">
        {!enabled && list.present && (
          <div
            className="flex min-w-0 flex-col gap-1.5 py-2 px-2.5 border-b"
            data-testid="workflows-not-enabled"
          >
            <span className="text-xs text-muted-foreground">
              {list.consent.state === "stale"
                ? "This project's .tervin/ has changed since it was enabled, so nothing in it can be started until it has been read again."
                : "This project's .tervin/ is not enabled, so nothing in it can be started until the command lines have been read."}
            </span>
            <div className="flex min-w-0 items-center gap-1.5">
              <Button
                variant="outline" size="sm"
                data-testid="workflows-open-directory"
                onClick={onOpenDirectory}
              >
                Open Project directory
              </Button>
            </div>
          </div>
        )}
        {said}
        {exported && (
          // The path, in full and selectable: it is the whole answer to "where did it
          // go", and there is no second place to look it up.
          <div
            className="text-xs text-muted-foreground select-text py-1.5 px-2.5 text-pretty"
            data-testid="workflows-export-result"
          >
            {exported}
          </div>
        )}
        {inFlight && (
          // Said here because this is where someone would otherwise press Run and be
          // told no. The sentence is `describeStepRun`'s, so it is the same one the rail
          // is carrying about that sequence.
          <div
            className="text-xs text-muted-foreground py-1.5 px-2.5"
            data-testid="workflows-in-flight"
          >
            {describeStepRun(inFlight)}
          </div>
        )}

        {list.workflows.map((workflow) => (
          <Row
            key={workflow.path}
            workflow={workflow}
            enabled={enabled || workflow.extension !== null}
            onChoose={onChoose}
            onExport={onExport}
          />
        ))}

        {list.problems.map((problem) => (
          <div
            key={problem.path}
            data-testid="workflows-problem"
            className="flex min-w-0 flex-col gap-0.5 py-1.5 px-2.5"
          >
            <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap">{problem.path}</span>
            {/* The parser's own message, line and column included. Whoever committed the
                file is the reader of this, and "invalid workflow" tells them nothing. */}
            <span className="text-xs text-muted-foreground select-text text-pretty">
              {problem.sentence}
            </span>
          </div>
        ))}

        {list.truncated && (
          <div className="text-xs text-muted-foreground py-1.5 px-2.5">
            Discovery stopped at its cap, so this is part of what is in there rather than
            all of it.
          </div>
        )}
      </div>

      <Footer>
        <span className="text-xs text-muted-foreground min-h-0 min-w-0 flex-1 text-pretty">
          A workflow runs in the focused pane, one step at a time. Each step goes through
          Tervin Rules first, and the run stops at the first one that does not succeed.
          Export writes the file where you point it on this machine.
        </span>
      </Footer>
    </>
  );
}

/** One workflow in the list, with what it is made of said plainly. */
function Row({
  workflow,
  enabled,
  onChoose,
  onExport,
}: {
  workflow: api.WorkflowView;
  enabled: boolean;
  onChoose: (workflow: api.WorkflowView) => void;
  onExport: (workflow: api.WorkflowView) => void;
}) {
  const steps = workflow.steps.length;
  return (
    <div
      data-testid="workflow-row"
      className={`flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5 outline-none ${enabled ? "cursor-pointer hover:bg-accent focus-visible:bg-accent" : ""}`}
      role={enabled ? "button" : undefined}
      tabIndex={enabled ? 0 : undefined}
      onClick={enabled ? () => onChoose(workflow) : undefined}
      onKeyDown={
        enabled
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onChoose(workflow);
              }
            }
          : undefined
      }
    >
      <div className="flex min-w-0 gap-1.5 items-baseline">
        <span className="overflow-hidden text-ellipsis whitespace-nowrap min-w-[12rem]"  title={workflow.name}>
          {workflow.name}
        </span>
        <span className="text-xs text-muted-foreground min-w-0 overflow-hidden text-ellipsis whitespace-nowrap min-h-0 flex-1">
          {workflow.path}
          {workflow.tags.length > 0 && ` · ${workflow.tags.join(", ")}`}
        </span>
        {/* What the file actually is. A Warp file is one command however many lines it
            spans; only a `steps:` file has a step that a later one waits on. */}
        {workflow.extension !== null && (
          <Badge variant="outline">{t("extensions.from", { id: workflow.extension })}</Badge>
        )}
        <Badge variant="outline">
          {workflow.format === "warp"
            ? "Warp format · one command"
            : `${steps} step${steps === 1 ? "" : "s"}`}
        </Badge>
        {workflow.parameters.length > 0 && (
          <Badge variant="outline" title={workflow.parameters.map((p) => p.name).join(", ")}>
            {workflow.parameters.length} to fill
          </Badge>
        )}
        {/* Stops on both click and keydown, for `FileExplorer`'s reason: Return on this
            button would otherwise export the file *and* open the fill screen behind it.
            Offered whether or not `.tervin/` is enabled — writing a copy of a file the
            user can already read is not the thing consent is about. */}
        {workflow.extension === null && <Button
          variant="ghost" size="sm"
          data-testid="workflow-export"
          onClick={(e) => {
            e.stopPropagation();
            onExport(workflow);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          Export to a file
        </Button>}
      </div>
      {workflow.description && <div className="text-xs text-muted-foreground">{workflow.description}</div>}
      {!enabled && (
        <div className="text-xs text-muted-foreground">
          Found · not enabled. Its command lines cannot be prepared until this project's
          .tervin/ is enabled.
        </div>
      )}
      {workflow.unused_arguments.length > 0 && (
        // The author's typo, and nothing else in the product would ever tell them: an
        // argument with a carefully written default that no command interpolates.
        <div className="text-xs text-foreground">
          {workflow.unused_arguments.join(", ")} declared under arguments: and used by no
          command.
        </div>
      )}
      {workflow.unrecognised.length > 0 && (
        <div className="text-xs text-muted-foreground">
          Keys this build does not act on: {workflow.unrecognised.join(", ")}
        </div>
      )}
    </div>
  );
}

/** One field per hole, defaults prefilled so the common case is one keystroke. */
function FillForm({
  workflow,
  refusal,
  onBack,
  onReview,
}: {
  workflow: api.WorkflowView;
  refusal: string | null;
  onBack: () => void;
  onReview: (values: [string, string][]) => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(workflow.parameters.map((p) => [p.name, p.default ?? ""])),
  );
  const firstRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => firstRef.current?.focus(), []);

  const entries = workflow.parameters.map(
    (p) => [p.name, values[p.name] ?? ""] as [string, string],
  );

  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col p-2 gap-2 overflow-auto">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span>{workflow.name}</span>
          {workflow.extension !== null && (
            <span className="text-xs text-muted-foreground">{t("extensions.from", { id: workflow.extension })}</span>
          )}
          {workflow.description && <span className="text-xs text-muted-foreground">{workflow.description}</span>}
        </div>

        {workflow.parameters.map((p, i) => (
          <label key={p.name} className="flex min-w-0 flex-col gap-1">
            <span className="text-xs text-muted-foreground">{p.name}</span>
            {p.description && <span className="text-xs text-muted-foreground">{p.description}</span>}
            <Input
              ref={i === 0 ? firstRef : undefined}
              data-testid={`workflow-value-${p.name}`}
              value={values[p.name] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [p.name]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  onReview(entries);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  onBack();
                }
              }}
              placeholder={p.default ?? ""}
              spellCheck={false}
            />
          </label>
        ))}

        {/* Said rather than implied. Warp's format has no types, and a value that looks
            like a number is a string on a command line either way. */}
        <span className="text-xs text-muted-foreground">
          Values are substituted as written and are not quoted for the shell. The next
          screen is the commands themselves, before any of them is submitted.
        </span>
        {refusal && (
          <span className="text-xs text-foreground" data-testid="workflow-fill-refusal">
            {refusal}
          </span>
        )}
      </div>

      <Footer>
        <div className="min-h-0 min-w-0 flex-1" />
        <Button variant="outline" size="sm" data-testid="workflow-back" onClick={onBack}>
          Back
        </Button>
        <Button
          variant="outline" size="sm"
          data-testid="workflow-review"
          onClick={() => onReview(entries)}
        >
          Show the commands
        </Button>
      </Footer>
    </>
  );
}

/** Every line this run would submit, in order, before one of them is. */
function PlanView({
  plan,
  refusal,
  paneId,
  inFlight,
  onBack,
  onRun,
}: {
  plan: api.WorkflowPlan;
  refusal: string | null;
  paneId: string | null;
  inFlight: StepRun | null;
  onBack: () => void;
  onRun: () => void;
}) {
  // Asked here rather than kept in state: a pane can be closed while a plan is on
  // screen, and the answer that matters is the one at the moment Run is offered. The
  // runner asks again before every step regardless, which is what makes this a courtesy
  // rather than the check.
  const readiness = paneId ? paneObservability(paneId) : { kind: "no-shell" as const };
  const ready = readiness.kind === "observed" && inFlight === null;

  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col p-2 gap-2 overflow-auto">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span>{plan.name}</span>
          {plan.extension !== null && (
            <span className="text-xs text-muted-foreground">{t("extensions.from", { id: plan.extension })}</span>
          )}
          <span className="text-xs text-muted-foreground">
            {plan.format === "warp"
              ? "Warp format: one command, which either succeeds or does not."
              : `${plan.steps.length} steps, in this order. The run stops at the first one that does not succeed.`}
          </span>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          {plan.steps.map((step, i) => (
            <div
              key={`${i}-${step.command}`}
              data-testid="workflow-plan-step"
              className="flex min-w-0 flex-col gap-0.5"
            >
              <span className="text-xs text-muted-foreground">
                {i + 1}
                {step.name ? ` · ${step.name}` : ""}
              </span>
              <pre
                className="font-mono select-text m-0 p-1.5 whitespace-pre-wrap break-all rounded-md border bg-muted text-xs"
              >
                <Literal text={step.command} preserveNewlines />
              </pre>
            </div>
          ))}
        </div>

        {refusal && (
          <span role="status" className="text-xs text-foreground" data-testid="workflow-plan-refusal">
            {refusal}
          </span>
        )}

        {plan.unfilled.length > 0 && (
          <span className="text-xs text-foreground" data-testid="workflow-plan-unfilled">
            {plan.unfilled.join(", ")} not filled in. They stay in the commands, so a step
            fails at the prompt instead of running with an argument missing.
          </span>
        )}

        {inFlight ? (
          <span className="text-xs text-foreground" data-testid="workflow-busy">
            “{inFlight.name}” has not finished. Tervin follows one sequence at a time, so
            this one cannot be started until that one is over.
          </span>
        ) : (
          readiness.kind !== "observed" && (
            <span className="text-xs text-foreground" data-testid="workflow-pane-refusal">
              {readiness.kind === "no-shell"
                ? "The focused pane has no shell running, so there is nothing to submit a sequence to."
                : readiness.reason}
            </span>
          )
        )}
      </div>

      <Footer>
        <span className="text-xs text-muted-foreground min-h-0 min-w-0 flex-1">
          {ready
            ? "Each step is put to Tervin Rules, typed at the focused pane's prompt, and sent. The run stops at the first step that does not succeed."
            : inFlight
              ? "Nothing will be submitted while another sequence is still going."
              : "This pane cannot report what a step did, so nothing will be submitted to it."}
        </span>
        <Button variant="outline" size="sm" data-testid="workflow-back" onClick={onBack}>
          Back
        </Button>
        <Button
          variant="default" size="sm"
          data-testid="workflow-run"
          onClick={onRun}
          disabled={!ready}
          title={
            ready
              ? undefined
              : inFlight
                ? `“${inFlight.name}” has not finished.`
                : "This pane cannot report what a step did."
          }
        >
          Run
        </Button>
      </Footer>
    </>
  );
}

/** A run in flight, and what it did, one line per step. */
function RunView({
  run,
  onCancel,
  onBack,
}: {
  run: StepRun;
  onCancel: () => void;
  onBack: () => void;
}) {
  const over = run.outcome !== null;
  return (
    <>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col p-2 gap-2 overflow-auto">
        {/* One sentence, written by `describeStepRun` so the rail and this cannot
            disagree about what happened. */}
        <span className="text-pretty" data-testid="workflow-run-status">
          {describeStepRun(run)}
        </span>

        <div className="flex min-w-0 flex-col gap-1.5">
          {run.steps.map((step, i) => {
            const record = run.done.find((d) => d.index === i);
            const current = !over && i === run.at;
            return (
              <div key={`${i}-${step.command}`} data-testid="workflow-run-step" className="flex min-w-0 flex-col gap-0.5">
                <div className="flex min-w-0 gap-1.5 items-baseline">
                  <span className="text-xs text-muted-foreground">
                    {i + 1}
                    {step.name ? ` · ${step.name}` : ""}
                  </span>
                  <span className="text-xs text-muted-foreground min-h-0 min-w-0 flex-1">
                    {record
                      ? record.exitCode === null
                        ? record.status
                        : `${record.status} · exit ${record.exitCode}`
                      : current
                        ? // Where in the step it is, is the sentence above: written once
                          // by `describeStepRun`, so this row does not get a second
                          // vocabulary for the same four phases.
                          "in flight"
                        : // Not "skipped": nothing decided against these. The run stopped
                          // before reaching them, and they are still in the file.
                          over
                          ? "not submitted"
                          : "waiting its turn"}
                  </span>
                </div>
                <span className="break-all">
                  <Literal text={step.command} preserveNewlines />
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <Footer>
        <span className="text-xs text-muted-foreground min-h-0 min-w-0 flex-1">
          {over
            ? "Every step that ran left a Block in this pane, with its output and exit code."
            : "Cancelling stops the next step being submitted. A step already running in the pane is not killed."}
        </span>
        {over ? (
          <Button variant="outline" size="sm" data-testid="workflow-run-back" onClick={onBack}>
            Back to workflows
          </Button>
        ) : (
          <Button variant="outline" size="sm" data-testid="workflow-cancel" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </Footer>
    </>
  );
}

/** The shared footer, so the four screens cannot drift apart visually. */
function Footer({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex min-w-0 flex-none py-1.5 px-2 border-t gap-1.5 items-center"
    >
      {children}
    </div>
  );
}

/** The panel shell: the palette's dialog, wider, closed through the same `close`. */
function Overlay({
  children,
  onClose,
  label,
}: {
  children: React.ReactNode;
  onClose: () => void;
  label: string;
}) {
  return (
    <CommandDialog label={label} onClose={onClose} className="max-h-[72vh] w-[760px]">
      {children}
    </CommandDialog>
  );
}
