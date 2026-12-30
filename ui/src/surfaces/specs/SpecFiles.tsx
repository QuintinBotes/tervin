/**
 * The Specs surface's first half: the project's spec files, and their review state.
 *
 * Drawn on the stock components and the theme tokens (spec 048 phase 7), in the Board's
 * language: a bordered card per Spec, a word for its status, and the same muted line under
 * it.
 *
 * ## Three claims this region is careful about
 *
 * **What could not be parsed is shown.** Section 6's clause for this surface is
 * "unparsed lines shown raw", and `ParsedSpec::raw` carries every line the host could not
 * place in a section. They are drawn verbatim, under a label saying what they are. A
 * surface that quietly omitted the half of a document it did not understand would be
 * lying about what the file says, which is the reason `spec_file.rs` keeps them at all.
 *
 * **A criterion count is the one fraction here.** Acceptance criteria are written by a
 * person and counted as written, which is the only denominator this product accepts. No
 * other number in this region has a total, and none of them is drawn as a bar.
 *
 * **The plan gate is a control when there is a plan, and a sentence when there is not.**
 * The row that says "these Tasks were filed under this Spec" carries the count and, where
 * a Planner Thread has proposed one, the control that files that plan's steps as Tasks.
 * With no plan on screen there is nothing to file, so the sentence says that rather than a
 * dim button implying a plan is waiting somewhere. Ruling R10 is the same rule read the
 * other way: an absence is drawn with the sentence naming what fills it.
 *
 * **Where the filed Tasks land is the host's answer.** Ruling R5 with decision 25, and
 * this region does not predict it: the sentence states the rule, and the notice afterwards
 * says which of the two happened.
 */

import { useEffect, useId, useState, type ReactNode } from "react";
import { Check } from "lucide-react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { useWarden } from "../../lib/useWarden";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ClarifyPanel } from "@/design/tervin/Clarify";
import { Empty } from "@/design/tervin/Empty";
import { MapHeader } from "@/design/tervin/UnknotMap";
import { t } from "@/lib/strings";
import { Picker } from "@/design/tervin/Picker";
import { RoleTile } from "@/design/tervin/roles";
import { IssuesSheet } from "./IssuesSheet";
import { useClarify } from "./useClarify";
import { SPEC_STATUS_WORD, TRACE_EMPTY, decidedLine, isDecided, traceLine, unsavedAnswer, type ProposedPlan, type SpecsView } from "./useSpecs";

function Campaign({ specs }: { specs: SpecsView }) {
  const { status, selected, choose, plan, problem, written, filed, write, file } = specs.campaign;
  const reasonId = useId();
  const reason = specs.busy ? t("unknot.specs.busy") : !specs.loaded ? t("unknot.specs.loading") : null;
  if (!status?.campaigns.length && !problem) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <span className={LABEL}>{t("unknot.campaign")}</span>
      {status && <>
        <MapHeader map={status.map} />
        <Picker
          label={t("unknot.campaign")}
          placeholder={t("unknot.campaigns")}
          groups={[{ label: t("unknot.campaigns"), rows: status.campaigns.map(({ id }) => ({ id, label: id })) }]}
          value={selected}
          onChange={choose}
        />
      </>}
      {problem && <p role="alert" className={NOTE}>{problem}</p>}
      {selected && !plan && !problem && <p className={NOTE}>{t("unknot.reading")}</p>}
      {plan && <>
        <MapHeader map={plan.map} />
        <span className="text-sm font-medium">{plan.objective}</span>
        {plan.proposed.map((task, i) => (
          <div key={i} data-testid="spec-proposed-row" className="text-sm [overflow-wrap:anywhere]">{task.title}</div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          {written ? (
            <span className="font-mono text-xs [overflow-wrap:anywhere]">{written.path}</span>
          ) : (
            <Button variant="outline" disabled={!!reason} aria-describedby={reason ? reasonId : undefined} onClick={write}>
              {t("unknot.write")}
            </Button>
          )}
          {filed ? <span className={NOTE}>{t("unknot.filed")}</span> : plan.proposed.length > 0 && (
            <Button disabled={specs.busy} aria-describedby={specs.busy ? reasonId : undefined} onClick={file}>
              {t("unknot.file", { n: plan.proposed.length })}
            </Button>
          )}
          {reason && <span className={NOTE} id={reasonId}>{reason}</span>}
        </div>
      </>}
    </div>
  );
}

/** The inset a line under a row starts at, to line up with the row's own text. */
const LINE_INSET = "px-3";

/**
 * The shortest the spec editor is allowed to get, in pixels.
 *
 * The plan region's `DOCUMENT_FLOOR`, and the number is that one's: a body line is 20px
 * at `text-sm`, so 240 holds twelve lines, which is what it takes to show a section and
 * its first few items at once.
 */
const EDITOR_FLOOR = 240;

/** The file's text at the one treatment this surface gives a document. */
const DOCUMENT =
  "m-0 w-full rounded-md border bg-background p-3 font-mono text-sm break-words whitespace-pre-wrap select-text";

const LABEL = "text-xs font-medium text-muted-foreground";
const NOTE = "text-xs text-muted-foreground [text-wrap:pretty]";

/**
 * A button that says why it is dead as text beside it, joined with `aria-describedby`.
 *
 * A `title` is hidden from a reader who never hovers and unreachable from a keyboard, so
 * a disabled control's reason is an element on screen. Enabled, the control carries its
 * `title` and draws nothing extra.
 */
function Guarded({
  disabledReason,
  children,
  ...props
}: { disabledReason: string | null } & Omit<React.ComponentProps<typeof Button>, "disabled">) {
  const reasonId = useId();
  const disabled = disabledReason !== null;
  return (
    <>
      <Button
        {...props}
        disabled={disabled}
        aria-describedby={disabled ? reasonId : undefined}
      >
        {children}
      </Button>
      {disabled ? (
        <span id={reasonId} className={NOTE}>
          {disabledReason}
        </span>
      ) : null}
    </>
  );
}

export function SpecFiles({
  specs,
  proposed = null,
}: {
  specs: SpecsView;
  /**
   * The plan beside this region, with the Tasks it would file, from `proposedPlan`.
   * `null` where no Thread has proposed one, which is the ordinary case and is drawn as a
   * sentence rather than as a dim control.
   */
  proposed?: ProposedPlan | null;
}) {
  return (
    <section data-testid="specs-files" className="flex min-w-0 flex-none flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <span className={LABEL}>{t("specFiles.specFiles")}</span>
        {specs.loaded && specs.problem === null && (
          <span className="text-xs text-muted-foreground">
            {specs.specs.length === 1 ? "1 file" : t("specFiles.files", { n: specs.specs.length })}
          </span>
        )}
      </div>

      {/* What the host could not do, in its own words. An empty list drawn over a read
          that failed would say this project has no Specs, which is a different fact from
          not knowing. */}
      {specs.problem !== null && (
        <span className="text-xs [text-wrap:pretty]" data-testid="specs-problem">{t("specFiles.theSpecFilesCouldNot", { problem: specs.problem })}</span>
      )}

      {/* The bound, said once for the list rather than per row. A list cut short that did
          not say so would be a set of files that are simply not there. */}
      {specs.truncated && (
        <span className={NOTE} data-testid="specs-truncated">{t("specFiles.thisDirectoryHoldsMoreSpec")}</span>
      )}

      <Campaign specs={specs} />
      {specs.loaded && specs.problem === null && specs.specs.length === 0 && (
        <div data-testid="specs-empty">
          <Empty
            absent={t("specFiles.noSpecsInThisProject")}
            route={{
              kind: "path",
              path: ".tervin/specs/",
              because:
                t("specFiles.aSpecIsACommitted"),
            }}
          >{t("specFiles.aSpecIsAMarkdown")}</Empty>
        </div>
      )}

      {specs.specs.length > 0 && (
        <div role="list" aria-label={t("specFiles.specsInThisProject")} className="flex min-w-0 flex-col gap-2">
          {specs.specs.map((spec) => (
            <SpecRow
              key={spec.id}
              spec={spec}
              selected={spec.id === specs.selectedId}
              onSelect={() => specs.select(spec.id)}
            />
          ))}
        </div>
      )}

      {specs.detail?.summary.speckit && (
        <FeaturePanel key={specs.detail.summary.id} specs={specs} detail={specs.detail} />
      )}
      {specs.detail && !specs.detail.summary.speckit && (
        <SpecDetailPanel specs={specs} detail={specs.detail} proposed={proposed} />
      )}
    </section>
  );
}

/** One fact under a row's title, with the dot between facts drawn only when there is one. */
function Facts({ children }: { children: ReactNode[] }) {
  const facts = children.filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
      {facts.map((fact, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <span aria-hidden="true">·</span>}
          {fact}
        </span>
      ))}
    </div>
  );
}

/**
 * One Spec in the list.
 *
 * A button, because pressing it selects the Spec: a `div` with an `onClick` is a control
 * a keyboard cannot reach, which is the honesty rule as a screen reader hears it.
 */
function SpecRow({
  spec,
  selected,
  onSelect,
}: {
  spec: api.SpecSummary;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <div role="listitem">
      <button
        type="button"
        data-testid={`spec-row-${spec.slug}`}
        aria-pressed={selected}
        onClick={onSelect}
        className="flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-xl border bg-card px-3 py-2.5 text-left text-card-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-ring aria-pressed:bg-accent"
      >
        <div className="flex min-w-0 items-start gap-2">
          <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere] [text-wrap:pretty]">
            {spec.title}
          </span>
          {selected && <Check aria-hidden className="mt-0.5 size-4 text-primary" />}
          {/* The status as a word. Colour is never the only statement of a state. */}
          <Badge variant="outline">{spec.speckit ? "spec-kit" : SPEC_STATUS_WORD[spec.status]}</Badge>
        </div>
        <Facts>
          {[
            <span key="slug" className="font-mono select-text">
              {spec.speckit ? `specs/${spec.slug}/spec.md` : `${spec.slug}.md`}
            </span>,
            spec.speckit?.status && <span key="status">{spec.speckit.status}</span>,
            // The one fraction on this surface, and it is a real one: the criteria a
            // person wrote are the denominator. No bar is drawn from it.
            spec.criteria_total > 0 && (
              <span key="criteria" className="tabular-nums">{t("specFiles.ofCriteriaMet", { criteriaMet: spec.criteria_met, criteriaTotal: spec.criteria_total })}</span>
            ),
            spec.open_questions > 0 && (
              <span key="questions">
                {spec.open_questions === 1
                  ? t("specFiles.n1OpenQuestion")
                  : t("specFiles.openQuestions", { openQuestions: spec.open_questions })}
              </span>
            ),
            spec.speckit && !spec.speckit.plan && <span key="plan">{t("specFiles.noPlanYet")}</span>,
            spec.speckit && !spec.speckit.tasks && <span key="tasks">{t("specFiles.noTasksYet")}</span>,
            spec.unparsed_lines > 0 && (
              <span key="raw">
                {spec.unparsed_lines === 1
                  ? t("specFiles.n1LineShownRaw")
                  : t("specFiles.linesShownRaw", { unparsedLines: spec.unparsed_lines })}
              </span>
            ),
          ]}
        </Facts>
        {/* Why this file could not be read, where it could not. Drawn on the row rather
            than only in the detail, because a reader scanning the list has to see that
            one of them is not what it looks like. */}
        {spec.problem !== null && (
          <span className="text-xs text-muted-foreground select-text [text-wrap:pretty]">
            {spec.problem}
          </span>
        )}
      </button>
    </div>
  );
}

/**
 * Spec 023: each hop drawn only where a link exists, the tag the last hop's state. With
 * `specId`, a person can have Warden answer for the tests the criteria name (spec 019 US1).
 */
function TracePanel({ trace, specId = null }: { trace: api.TraceRow[]; specId?: string | null }) {
  const names = trace.some((row) => row.test_keys.length > 0);
  const warden = useWarden(specId !== null && names ? (shown) => api.specTraceWarden(specId, shown) : null);
  const showRun = useWorkspace((s) => s.showRun);
  const { probe, answer } = warden;
  const absent = probe && !probe.found ? probe.note : null;
  return (
    <div data-testid="spec-trace" className="flex min-w-0 flex-col gap-2">
      <div className={`${LABEL} ${LINE_INSET}`}>{t("specFiles.traceability")}</div>
      {trace.length === 0 && <p className={`${NOTE} ${LINE_INSET}`}>{TRACE_EMPTY()}</p>}
      {specId !== null && trace.length > 0 && !names && <p className={`${NOTE} ${LINE_INSET}`}>{t("specs.noTestNamed")}</p>}
      {absent && <p className={`${NOTE} ${LINE_INSET} [overflow-wrap:anywhere]`}>{absent}</p>}
      {(answer?.rows ?? trace).map((row) => {
        const drawn = traceLine(row);
        const run = answer?.runs[row.execution_id ?? ""];
        return (
          <div key={row.requirement_id} data-testid="trace-row" className={`flex min-w-0 items-start gap-2 ${LINE_INSET}`}>
            <Badge variant="outline" className={drawn.tone}>
              {drawn.tag}
            </Badge>
            <div className="flex min-w-0 flex-col">
              <span className="font-mono text-xs whitespace-pre-wrap select-text">{drawn.line}</span>
              {drawn.sub !== absent && <span className={`${NOTE} [overflow-wrap:anywhere]`}>{drawn.sub}</span>}
              {run && (
                <Button variant="link" size="sm" className="h-auto self-start p-0 text-xs" onClick={() => showRun(run)}>
                  {t("warden.openRun")}
                </Button>
              )}
            </div>
          </div>
        );
      })}
      {probe?.found && probe.store_found && (
        <div className={`flex flex-col items-start gap-1 ${LINE_INSET}`}>
          <p className={`m-0 ${NOTE} [overflow-wrap:anywhere]`}>
            {t(answer ? "warden.asked" : "warden.asks", { cli: probe.cli, store: probe.store })}
          </p>
          {warden.asking && <p role="status" className={`m-0 ${NOTE}`}>{t("warden.asking")}</p>}
          {warden.problem && <p role="alert" className="m-0 text-xs [overflow-wrap:anywhere]">{warden.problem}</p>}
          {warden.onAsk && <Button variant="outline" size="sm" onClick={warden.onAsk}>{t("warden.ask")}</Button>}
        </div>
      )}
    </div>
  );
}

/**
 * The selected spec-kit feature: its questions, to answer, and its file, to read.
 *
 * Nothing here edits or approves the file, which is spec-kit's. An answer is held here and its
 * question stays open until Save has written it into `spec.md`'s Clarifications (spec 032 US2).
 */
function FeaturePanel({ specs, detail }: { specs: SpecsView; detail: api.SpecDetail }) {
  const clarify = useClarify(detail.summary.id, specs.revalidate);
  const unsaved = detail.questions.filter(unsavedAnswer).length;
  const open = detail.questions.filter((question) => !isDecided(question));
  return (
    <div data-testid="feature-detail" className="flex min-w-0 flex-none flex-col gap-4 pt-4">
      {detail.findings.map((finding) => (
        <span key={finding.kind} className={`${LINE_INSET} ${NOTE}`}>
          {finding.message}
        </span>
      ))}
      {open.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className={`${LABEL} ${LINE_INSET}`}>{t("specFiles.questions")}</div>
          {open.map((question) => (
            <Question
              key={question.id}
              question={question}
              doubled={false}
              busy={specs.busy}
              onResolve={(answer, option) => specs.resolve(question, answer, option)}
            />
          ))}
          {unsaved > 0 && (
            <div className={`flex min-w-0 flex-wrap items-center gap-2 ${LINE_INSET}`}>
              <Button
                data-testid="feature-save-answers"
                disabled={specs.busy}
                onClick={() => specs.saveAnswers()}
                title={t("specFiles.addsEachAnswerUnderClarifications")}
              >
                {unsaved === 1 ? t("specFiles.save1AnswerToSpec") : t("specFiles.saveAnswersToSpecMd", { unsaved })}
              </Button>
            </div>
          )}
          {specs.refusal !== null && (
            <span
              data-testid="feature-save-refusal"
              role="alert"
              className={`max-w-[76ch] text-xs [text-wrap:pretty] ${LINE_INSET}`}
            >
              {specs.refusal}
            </span>
          )}
        </div>
      )}
      <div className={LINE_INSET}><ClarifyPanel clarify={clarify} /></div>
      <Grills specs={specs} />
      <Decided detail={detail} />
      {/* Spec 023 T014: FR lines are the requirements; a feature with none draws no panel. */}
      {detail.trace.length > 0 && <TracePanel trace={detail.trace} />}
      {detail.tasks_md && <TasksMd specs={specs} file={detail.tasks_md} />}
      {detail.read_problem !== null && (
        <span className={`${LINE_INSET} ${NOTE}`}>{detail.read_problem}</span>
      )}
      <div className="flex min-w-0 flex-col gap-2">
        <div className={`${LABEL} ${LINE_INSET}`}>{t("specFiles.theFileAsItIs")}</div>
        <pre data-testid="feature-document" className={DOCUMENT}>
          {detail.text}
        </pre>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => specs.revalidate()}>{t("specFiles.checkTheFileAgain")}</Button>
      </div>
    </div>
  );
}

/** A feature's `tasks.md`: what it describes, the import, and where it and the board differ. */
function TasksMd({ specs, file }: { specs: SpecsView; file: api.TasksMd }) {
  const [issues, setIssues] = useState(false);
  const id = specs.detail?.summary.id ?? null;
  // The project of the list it was chosen from, as the import sends.
  const project = specs.specs.find((row) => row.id === id)?.project_root ?? null;
  return (
    <div data-testid="feature-tasks" className={`flex min-w-0 flex-col gap-2 ${LINE_INSET}`}>
      <div className={LABEL}>tasks.md</div>
      <span className={NOTE}>
        {t("specFiles.onTheBoard", { file: file.lines === 1 ? "1 task" : t("specFiles.tasks", { lines: file.lines }), imported: file.imported })}
        {file.unreadable > 0 &&
          ` ${t("specFiles.notImportedItStartsLike", { file: file.unreadable === 1 ? "1 line" : t("specFiles.lines", { unreadable: file.unreadable }) })}`}
      </span>
      {file.differences.map((said) => (
        <span key={said} className="max-w-[76ch] text-xs select-text [text-wrap:pretty]">
          {said}
        </span>
      ))}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button
          disabled={specs.busy}
          onClick={() => specs.importTasks()}
          title={t("specFiles.filesATaskForEach")}
        >{t("specFiles.importTasksMd")}</Button>
        {file.to_tick > 0 && (
          <Button
            disabled={specs.busy}
            onClick={() => specs.saveTicks()}
            title={t("specFiles.writesXOnTheLines")}
          >{t("specFiles.tickWhatIsDoneIn")}</Button>
        )}
        {file.imported > 0 && id !== null && project !== null && (
          <Button
            variant="outline"
            disabled={specs.busy}
            data-testid="feature-issues"
            onClick={() => setIssues(true)}
            title={t("specFiles.readsGithubThroughYourGh")}
          >{t("specFiles.fileAsGithubIssues")}</Button>
        )}
      </div>
      {issues && id !== null && project !== null && (
        <IssuesSheet projectRoot={project} specId={id} onClose={() => setIssues(false)} />
      )}
    </div>
  );
}

/** The selected Spec in full: what it says, what is open, and what may be done to it. */
function SpecDetailPanel({
  specs,
  detail,
  proposed,
}: {
  specs: SpecsView;
  detail: api.SpecDetail;
  proposed: ProposedPlan | null;
}) {
  const text = specs.draft ?? detail.text;
  const unchanged = text === detail.text;
  const blocking = detail.findings.filter((finding) => finding.blocks_approval);
  const open = detail.questions.filter((question) => !isDecided(question));
  const approveRefusal =
    specs.notApprovable ??
    (blocking.length > 0 ? blocking.map((finding) => finding.message).join(" ") : null);
  /**
   * Whether the file has changed since whatever was approved.
   *
   * The one thing a status word on its own cannot say. `approved` names a document, so a
   * Spec approved and then edited on disk is still `approved` and is no longer the thing
   * anybody approved; holding both digests is what lets the surface say which.
   */
  const approvalIsStale =
    detail.summary.approved_hash !== null &&
    detail.summary.hash !== null &&
    detail.summary.approved_hash !== detail.summary.hash;
  /** The Role chosen on each proposed row, by its index; a new plan starts with none. */
  const [chosen, setChosen] = useState<Record<number, string>>({});
  const planId = proposed?.id ?? null;
  useEffect(() => setChosen({}), [planId]);
  const withRoles = (plan: ProposedPlan): ProposedPlan => ({
    ...plan,
    tasks: plan.tasks.map((task, i) => (chosen[i] ? { ...task, roleId: chosen[i] } : task)),
  });

  return (
    <div data-testid="spec-detail" className="flex min-w-0 flex-none flex-col gap-4 pt-4">
      {/* What validation found, and which of it stops an approval. Two lists would be two
          claims about one document, so it is one list and each row says which it is. */}
      {detail.findings.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className={`${LABEL} ${LINE_INSET}`}>{t("specFiles.validation")}</div>
          {detail.findings.map((finding, i) => (
            <div
              key={`${finding.kind}-${i}`}
              className={`flex min-w-0 items-start gap-2 ${LINE_INSET}`}
            >
              <Badge variant={finding.blocks_approval ? "secondary" : "outline"}>
                {finding.blocks_approval ? t("specFiles.stopsApproval") : t("specFiles.worthKnowing")}
              </Badge>
              <span className="max-w-[76ch] text-xs text-muted-foreground select-text [text-wrap:pretty]">
                {finding.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* An answer is about the rows it was asked for, so other rows start without one. */}
      <TracePanel key={JSON.stringify([detail.summary.id, detail.trace])} trace={detail.trace} specId={detail.summary.id} />

      {open.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className={`${LABEL} ${LINE_INSET}`}>{t("specFiles.openQuestions2")}</div>
          {open.map((question, i) => (
            <Question
              // The second of two bullets with one text has the first one's id.
              key={`${question.id} ${open.slice(0, i).filter((q) => q.id === question.id).length}`}
              question={question}
              // Two bullets of one file. A Grill's row has an id of its own whatever the file says.
              doubled={detail.questions.some(
                (q) =>
                  question.source !== "orbit" && q !== question && q.source === question.source && q.text === question.text,
              )}
              busy={specs.busy}
              onResolve={(resolution, option) => specs.resolve(question, resolution, option)}
            />
          ))}
        </div>
      )}

      <Grills specs={specs} />

      <Decided detail={detail} />

      {/* The lines the parser could not place, verbatim and in the file's order. */}
      {detail.raw.length > 0 && (
        <div data-testid="spec-raw" className="flex min-w-0 flex-col gap-2">
          <div className={`flex items-baseline gap-2 ${LINE_INSET}`}>
            <span className={LABEL}>{t("specFiles.shownRaw")}</span>
            <span className="text-xs text-muted-foreground">{t("specFiles.tervinCouldNotSayWhich")}</span>
          </div>
          <pre className={DOCUMENT}>{detail.raw.join("\n")}</pre>
        </div>
      )}

      {/* The file itself, editable. Editing writes nothing: Save is the one control in
          this product that writes `.tervin/specs/<slug>.md`, which is section 8.2's rule
          about when a Spec's file changes. */}
      <div className="flex min-w-0 flex-col gap-2">
        <div className={`${LABEL} ${LINE_INSET}`}>
          {unchanged ? t("specFiles.theFileAsItIs") : t("specFiles.theFileAsItStands")}
        </div>
        <textarea
          data-testid="spec-document"
          value={text}
          onChange={(e) => specs.edit(e.target.value)}
          spellCheck={false}
          className={`${DOCUMENT} resize-none outline-none focus-visible:ring-2 focus-visible:ring-ring`}
          style={{ minHeight: EDITOR_FLOOR }}
        />
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Guarded
          variant="outline"
          disabledReason={
            unchanged ? t("specFiles.nothingHasBeenChangedSo") : null
          }
          onClick={() => specs.save()}
          title={unchanged ? undefined : t("specFiles.writes", { path: detail.summary.path })}
          data-testid="spec-save"
        >
          {unchanged ? t("specFiles.saveToTheFile") : specs.busy ? t("specFiles.saving") : t("specFiles.saveToTheFile")}
        </Guarded>
        {/* Two conditions, and they are two because they are different facts. The
            findings are about the document; `approvable` is about the box in front of
            the reader, and ruling R17 is why it exists: Approve names the digest of the
            text the host has on disk, so approving with an unsaved edit in the box would
            approve the old document and throw the edit away. */}
        <Guarded
          disabledReason={approveRefusal}
          onClick={() => specs.approve()}
          title={
            approveRefusal === null
              ? t("specFiles.approvesTheTextAboveBy")
              : undefined
          }
          data-testid="spec-approve"
        >
          {approveRefusal === null && specs.busy ? t("specFiles.approving") : t("specFiles.approveThisSpec")}
        </Guarded>
        <Button
          variant="outline"
          onClick={() => specs.revalidate()}
          title={t("specFiles.readsTheFileAgainAnd")}
          data-testid="spec-revalidate"
        >{t("specFiles.checkTheFileAgain")}</Button>
        <Badge variant="outline" className="tabular-nums">{t("specFiles.tasks2", { n: detail.task_count })}</Badge>
      </div>

      {/* The refusal, in the host's own words, beside the control that was refused. */}
      {specs.refusal !== null && (
        <span data-testid="spec-refusal" className="max-w-[76ch] text-xs [text-wrap:pretty]">
          {specs.refusal}
        </span>
      )}

      {approvalIsStale && (
        <span data-testid="spec-approval-stale" className="max-w-[76ch] text-xs [text-wrap:pretty]">{t("specFiles.thisSpecWasApprovedAnd")}</span>
      )}

      {/* The plan gate. A control where there is a plan to file and a sentence where
          there is not, which is ruling R10 read the way round it is usually read: what
          fills an absence is named, and nothing is drawn as a control that does nothing. */}
      {proposed !== null && proposed.tasks.length > 0 && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className={`${LABEL} ${LINE_INSET}`}>{t("specFiles.proposedTasks")}</div>
          {proposed.tasks.map((task, i) => {
            const role = specs.roles.find((entry) => entry.id === chosen[i]) ?? null;
            return (
              <div
                key={i}
                data-testid="spec-proposed-row"
                className={`flex min-w-0 items-center gap-2 ${LINE_INSET}`}
              >
                {role?.glyph && <RoleTile role={role.glyph} colour={role.colour} />}
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm [overflow-wrap:anywhere]">{task.title}</span>
                  {/* A step carries no criteria (`plan.proposed` has none to give). */}
                  <span className={NOTE}>
                    {role ? t("specFiles.noCriteriaYet", { name: role.name }) : t("specFiles.roleIsSetOnThe")}
                  </span>
                </div>
                {specs.roles.length > 0 && !specs.planWasFiled(proposed) && (
                  <div className="w-44 flex-none">
                    <Picker
                      label={t("specFiles.roleFor", { title: task.title })}
                      placeholder={t("specFiles.noRole")}
                      value={chosen[i] ?? ""}
                      groups={[
                        {
                          label: t("specFiles.roles"),
                          rows: [
                            { id: "", label: t("specFiles.noRole") },
                            ...specs.roles.map((entry) => ({ id: entry.id, label: entry.name })),
                          ],
                        },
                      ]}
                      onChange={(id) => setChosen((current) => ({ ...current, [i]: id }))}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {proposed !== null && proposed.tasks.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Guarded
            variant="outline"
            disabledReason={
              specs.planWasFiled(proposed)
                ? t("specFiles.thisPlanHasAlreadyBeen")
                : null
            }
            onClick={() => specs.fileProposedTasks(withRoles(proposed))}
            title={
              specs.planWasFiled(proposed)
                ? undefined
                : t("specFiles.filesEveryStepOfThe")
            }
            data-testid="spec-file-plan"
          >
            {specs.planWasFiled(proposed)
              ? t("specFiles.planFiled")
              : specs.busy
                ? t("specFiles.filing")
                : t("specFiles.approveTaskList")}
          </Guarded>
        </div>
      )}
      <span data-testid="spec-tasks-absent" className={`max-w-[76ch] ${NOTE}`}>
        {detail.task_count > 0
          ? t("specFiles.theCardsThemselvesAreOn")
          : proposed !== null && proposed.tasks.length > 0
            ? t("specFiles.noTasksAreFiledUnder")
            : t("specFiles.noTasksAreFiledUnder2")}
      </span>
    </div>
  );
}

/**
 * What the newest Grill of each Task answered for itself, and the rest of what it wrote; on a
 * spec-kit feature, the rest of what its newest Clarify wrote.
 *
 * An agent's words, so every one is drawn as text and named as the Grill's. Overturn is the only
 * control: it asks a person, and decides nothing.
 */
function Grills({ specs }: { specs: SpecsView }) {
  const reasonId = useId();
  const assumed = specs.grills.filter((grill) => grill.assumed.length > 0);
  const said = specs.grills.filter((grill) => grill.raw.length > 0 || grill.problem !== null);
  return (
    <>
      {specs.grillsProblem !== null && (
        <p role="alert" className={`${NOTE} ${LINE_INSET}`}>{specs.grillsProblem}</p>
      )}
      {assumed.length > 0 && (
        <div data-testid="spec-assumed" className="flex min-w-0 flex-col gap-2">
          <div className={`${LABEL} ${LINE_INSET}`}>{t("grill.assumed")}</div>
          {assumed.map((grill) =>
            grill.assumed.map((item) => (
              <div
                key={item.id}
                data-testid="spec-assumed-row"
                className={`flex min-w-0 items-start gap-2 ${LINE_INSET}`}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="max-w-[76ch] select-text [overflow-wrap:anywhere]">{item.question}</span>
                  <span className={`max-w-[76ch] select-text [overflow-wrap:anywhere] ${NOTE}`}>
                    {t("grill.assumed.line", { task: grill.task_key, option: item.option, reason: item.reason })}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`${t("grill.overturn")}: ${item.question}`}
                  aria-describedby={reasonId}
                  disabled={specs.busy}
                  title={t(specs.busy ? "grill.busy" : "grill.overturn.why")}
                  onClick={() => grill.task_id && specs.overturn(grill.task_id, item.id)}
                >
                  {t("grill.overturn")}
                </Button>
              </div>
            )),
          )}
          <span id={reasonId} className={`${NOTE} ${LINE_INSET}`}>
            {t(specs.busy ? "grill.busy" : "grill.overturn.why")}
          </span>
        </div>
      )}
      {said.map((grill) => (
        <div key={grill.task_id ?? "clarify"} data-testid="spec-grill-raw" className="flex min-w-0 flex-col gap-2">
          <div className={`${LABEL} ${LINE_INSET}`}>{grill.task_key}</div>
          {grill.problem !== null && <span className={`${NOTE} ${LINE_INSET}`}>{grill.problem}</span>}
          {grill.raw.length > 0 && (
            <details className={LINE_INSET}>
              <summary className={NOTE}>{t(grill.task_id === null ? "clarify.raw" : "grill.raw")}</summary>
              {grill.raw.map((row, i) => (
                <div key={i} className="flex min-w-0 flex-col gap-1 pt-2">
                  <span className={LABEL}>{row.key || t("grill.whole")}</span>
                  {row.note !== null && <span className={NOTE}>{row.note}</span>}
                  <pre className={DOCUMENT}>{row.text}</pre>
                </div>
              ))}
            </details>
          )}
        </div>
      ))}
    </>
  );
}

/** What a Grill's or a Clarify's agent wrote beside its question, and its options, each of which fills the box. */
function Asked({ asked, clarify, onPick }: { asked: api.GrillAsk; clarify: boolean; onPick: (option: { label: string; description: string }) => void }) {
  const { task_key: task, question } = asked;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-2">
        <Badge variant="outline">{clarify ? "clarify" : "orbit"}</Badge>
        <span className={NOTE}>
          {clarify ? t("clarify.asked") : task === null ? t("grill.asked.gone") : t("grill.asked", { task })}
        </span>
      </div>
      {question === null ? (
        <span className={NOTE}>{t("grill.unread")}</span>
      ) : (
        <>
          {question.options.map((option, i) => (
            <div key={i} className="flex min-w-0 items-start gap-2">
              <Button variant="outline" size="sm" className="max-w-40 truncate" onClick={() => onPick(option)}>
                {option.label}
              </Button>
              <span className={`min-w-0 select-text [overflow-wrap:anywhere] ${NOTE}`}>
                {option.description}. {option.consequences}
              </span>
            </div>
          ))}
          {question.recommendation.trim() !== "" && (
            <span className={`select-text [overflow-wrap:anywhere] ${NOTE}`}>
              {t("grill.recommends", { option: question.recommendation, reason: question.recommendation_reason })}
            </span>
          )}
          {question.evidence.length > 0 && (
            <span className={`select-text [overflow-wrap:anywhere] ${NOTE}`}>
              {t("grill.evidence", { evidence: question.evidence.join(", ") })}
            </span>
          )}
          {task !== null && question.changes.includes("proof") && <span className={NOTE}>{t("grill.proof")}</span>}
        </>
      )}
    </div>
  );
}

/** The answers on record, with no control: changing one is asking it again in other words. */
function Decided({ detail }: { detail: api.SpecDetail }) {
  if (detail.decided.length === 0) return null;
  return (
    <div data-testid="spec-decided" className="flex min-w-0 flex-col gap-2">
      <div className={`${LABEL} ${LINE_INSET}`}>{t("specFiles.decidedOn", { slug: detail.summary.slug })}</div>
      {detail.decided.map((row, i) => (
        <div key={i} className={`flex min-w-0 flex-col gap-1 ${LINE_INSET}`}>
          <span className="max-w-[76ch] select-text [text-wrap:pretty]">{row.question}</span>
          <span className="max-w-[76ch] text-xs text-muted-foreground select-text [text-wrap:pretty]">
            {decidedLine(row)}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * One open question, with the box that answers it.
 *
 * A question the file holds more than once has no box. Both bullets are one row on the board,
 * so once one is reworded, here or anywhere else, an answer typed beside either lands on
 * whichever is left (#450).
 */
function Question({
  question,
  doubled,
  busy,
  onResolve,
}: {
  question: api.SpecQuestion;
  doubled: boolean;
  busy: boolean;
  onResolve: (resolution: string, option?: string) => void;
}) {
  const [answer, setAnswer] = useState("");
  /** The option the box was filled from, until somebody writes in it. */
  const [option, setOption] = useState<string | undefined>();

  return (
    <div
      data-testid={`spec-question-${question.id}`}
      className={`flex min-w-0 flex-col gap-2 ${LINE_INSET}`}
    >
      <span className="max-w-[76ch] select-text [overflow-wrap:anywhere] [text-wrap:pretty]">{question.text}</span>
      {question.asked && question.resolution === null && question.decision === null && (
        <Asked
          asked={question.asked}
          clarify={question.source === "clarify"}
          onPick={({ label, description }) => {
            setAnswer(`${label}: ${description}`);
            setOption(label);
          }}
        />
      )}
      {unsavedAnswer(question) && question.decision ? (
        <span className="max-w-[76ch] text-xs text-muted-foreground select-text [text-wrap:pretty]">{t("specFiles.answeredHereAtStillOpen", { at: clock(question.decision.decided_at), answer: question.decision.answer })}</span>
      ) : question.resolution !== null ? (
        <span className="max-w-[76ch] text-xs text-muted-foreground select-text [text-wrap:pretty]">{t("specFiles.resolved", { resolution: question.resolution })}</span>
      ) : doubled ? (
        <span className="max-w-[76ch] text-xs text-muted-foreground [text-wrap:pretty]">{t("specFiles.thisQuestionIsInThe")}</span>
      ) : (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Input
            aria-label={t("specFiles.resolutionFor", { text: question.text })}
            value={answer}
            onChange={(e) => {
              setAnswer(e.target.value);
              setOption(undefined);
            }}
            placeholder={t("specFiles.howThisWasSettled")}
            className="min-w-0 flex-1 basis-60"
          />
          <Guarded
            variant="outline"
            size="sm"
            disabledReason={
              answer.trim() === ""
                ? t("specFiles.aResolutionCannotBeBlank")
                : // Two writes at once can answer out of order, and the older reading would be drawn.
                  busy
                  ? t("specFiles.somethingElseOnThisSpec")
                  : null
            }
            onClick={() => onResolve(answer, option)}
            title={
              answer.trim() === ""
                ? undefined
                : t("specFiles.recordsTheAnswerInThe")
            }
          >
            {answer.trim() !== "" && busy ? t("specFiles.saving") : t("specFiles.resolve")}
          </Guarded>
        </div>
      )}
    </div>
  );
}

/** "10:42": the local time of a moment, as the host's "Decided at" refusal names it. */
function clock(at: string): string {
  const when = new Date(at);
  return `${String(when.getHours()).padStart(2, "0")}:${String(when.getMinutes()).padStart(2, "0")}`;
}
