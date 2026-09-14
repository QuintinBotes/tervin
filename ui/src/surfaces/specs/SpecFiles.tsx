/**
 * The Specs surface's first half: the project's spec files, and their review state.
 *
 * Composed out of `design/glow`, which is what a new region is built out of. The plan
 * gate beside it is the migrated `PlanSurface` and keeps the markup its own tests are
 * written against; nothing here reaches into that.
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

import { useState } from "react";
import type * as api from "../../lib/api";
import { Button, Chip, Empty } from "../../design/glow";
import { SPEC_STATUS_WORD, type ProposedPlan, type SpecsView } from "./useSpecs";

/**
 * How far in a line under a row has to start to line up with the row's own text.
 *
 * The same `calc` the plan region uses one file over, and for the same reason: the 2 is
 * the seam's width and the 16 is the row's inset, so if either moves in `base.css` this
 * follows it and a literal would not.
 */
const ROW_TEXT_INSET = "calc(var(--sp-7) + 2px)";

/**
 * The shortest the spec editor is allowed to get, in pixels.
 *
 * The plan region's `DOCUMENT_FLOOR`, and the number is that one's: `--text-body` is 13px
 * and the body's leading of 1.45 makes a line 18.85px, so 240 is a hair under thirteen
 * lines, which is what it takes to hold a section and its first few items at once.
 */
const EDITOR_FLOOR = 240;

/** The file's text at the one treatment this surface gives a document. */
const DOCUMENT: React.CSSProperties = {
  margin: 0,
  padding: "var(--sp-4)",
  background: "var(--tervin-bg)",
  border: "1px solid var(--tervin-line)",
  borderRadius: "var(--radius-chip)",
  // `--text-body` and never `--font-mono-size`, which is the terminal's own size: zooming
  // a pane must not resize a document in a chrome panel.
  fontSize: "var(--text-body)",
  whiteSpace: "pre-wrap",
  wordBreak: "break-word",
};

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
    <section
      className="col"
      data-testid="specs-files"
      style={{ flex: "none", gap: "var(--sp-2)", minWidth: 0 }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="label">spec files</span>
        {specs.loaded && specs.problem === null && (
          <span className="meta dim">
            {specs.specs.length === 1 ? "1 file" : `${specs.specs.length} files`}
          </span>
        )}
      </div>

      {/* What the host could not do, in its own words. An empty list drawn over a read
          that failed would say this project has no Specs, which is a different fact from
          not knowing. */}
      {specs.problem !== null && (
        <span className="meta" data-testid="specs-problem" style={{ textWrap: "pretty" }}>
          The spec files could not be read: {specs.problem}
        </span>
      )}

      {/* The bound, said once for the list rather than per row. A list cut short that did
          not say so would be a set of files that are simply not there. */}
      {specs.truncated && (
        <span className="meta dim" data-testid="specs-truncated">
          This directory holds more spec files than Tervin lists, so what is above is part
          of it.
        </span>
      )}

      {specs.loaded && specs.problem === null && specs.specs.length === 0 && (
        <div data-testid="specs-empty">
          <Empty
            absent="No Specs in this project yet."
            route={{
              kind: "path",
              path: ".tervin/specs/",
              because:
                "a Spec is a committed file, so it is written where the rest of the " +
                "repository is written and arrives here with the next read",
            }}
          >
            A Spec is a markdown file with frontmatter over five sections: Requirements,
            Acceptance criteria, Open questions, Constraints and Decisions.
          </Empty>
        </div>
      )}

      {specs.specs.length > 0 && (
        <div role="list" aria-label="Specs in this project" style={{ minWidth: 0 }}>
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

      {specs.detail && (
        <SpecDetailPanel specs={specs} detail={specs.detail} proposed={proposed} />
      )}
    </section>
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
        className="run-row"
        data-testid={`spec-row-${spec.slug}`}
        aria-pressed={selected}
        onClick={onSelect}
        style={{
          width: "100%",
          textAlign: "left",
          background: "none",
          border: "none",
          borderBottom: "1px solid var(--tervin-hairline)",
          cursor: "pointer",
          padding: 0,
        }}
      >
        <span className="run-seam" aria-hidden="true" />
        <div className="run-body" style={{ padding: "var(--dc-5) var(--sp-7)" }}>
          <div className="run-head">
            <span
              style={{
                flex: "1 1 190px",
                minWidth: 0,
                fontSize: "var(--text-subsection)",
                textWrap: "pretty",
              }}
            >
              {spec.title}
            </span>
            <span className="run-state">
              {/* The status as a word. Colour is never the only statement of a state, so
                  the chip carries the word and the word is the claim. */}
              <span className="run-word">{SPEC_STATUS_WORD[spec.status]}</span>
            </span>
          </div>
          <div className="run-sub">
            <span className="mono selectable">{spec.slug}.md</span>
            {/* The one fraction on this surface, and it is a real one: the criteria a
                person wrote are the denominator. No bar is drawn from it. */}
            {spec.criteria_total > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular">
                  {spec.criteria_met} of {spec.criteria_total} criteria met
                </span>
              </>
            )}
            {spec.open_questions > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {spec.open_questions === 1
                    ? "1 open question"
                    : `${spec.open_questions} open questions`}
                </span>
              </>
            )}
            {spec.unparsed_lines > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {spec.unparsed_lines === 1
                    ? "1 line shown raw"
                    : `${spec.unparsed_lines} lines shown raw`}
                </span>
              </>
            )}
          </div>
          {/* Why this file could not be read, where it could not. Drawn on the row rather
              than only in the detail, because a reader scanning the list has to see that
              one of them is not what it looks like. */}
          {spec.problem !== null && (
            <div className="run-detail">
              <span className="meta selectable" style={{ textWrap: "pretty" }}>
                {spec.problem}
              </span>
            </div>
          )}
        </div>
      </button>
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

  return (
    <div
      className="col"
      data-testid="spec-detail"
      style={{ flex: "none", gap: "var(--sp-4)", minWidth: 0, paddingTop: "var(--sp-4)" }}
    >
      {/* What validation found, and which of it stops an approval. Two lists would be two
          claims about one document, so it is one list and each row says which it is. */}
      {detail.findings.length > 0 && (
        <div className="col" style={{ gap: "var(--sp-2)", minWidth: 0 }}>
          <div className="label" style={{ padding: `0 ${ROW_TEXT_INSET}` }}>
            validation
          </div>
          {detail.findings.map((finding, i) => (
            <div
              key={`${finding.kind}-${i}`}
              className="row"
              style={{ gap: "var(--sp-2)", padding: `0 ${ROW_TEXT_INSET}`, minWidth: 0 }}
            >
              <span className={finding.blocks_approval ? "run-word tone-amber" : "run-word"}>
                {finding.blocks_approval ? "stops approval" : "worth knowing"}
              </span>
              <span className="meta selectable" style={{ textWrap: "pretty", maxWidth: "76ch" }}>
                {finding.message}
              </span>
            </div>
          ))}
        </div>
      )}

      {detail.questions.length > 0 && (
        <div className="col" style={{ gap: "var(--sp-2)", minWidth: 0 }}>
          <div className="label" style={{ padding: `0 ${ROW_TEXT_INSET}` }}>
            open questions
          </div>
          {detail.questions.map((question) => (
            <Question
              key={question.id}
              question={question}
              busy={specs.busy}
              onResolve={(resolution) => specs.resolve(question.id, resolution)}
            />
          ))}
        </div>
      )}

      {/* The lines the parser could not place, verbatim and in the file's order. */}
      {detail.raw.length > 0 && (
        <div className="col" data-testid="spec-raw" style={{ gap: "var(--sp-2)", minWidth: 0 }}>
          <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline", padding: `0 ${ROW_TEXT_INSET}` }}>
            <span className="label">shown raw</span>
            <span className="meta dim">
              Tervin could not say which part of the Spec these lines are, so it is showing
              them as written rather than leaving them out.
            </span>
          </div>
          <pre className="mono selectable" style={DOCUMENT}>
            {detail.raw.join("\n")}
          </pre>
        </div>
      )}

      {/* The file itself, editable. Editing writes nothing: Save is the one control in
          this product that writes `.tervin/specs/<slug>.md`, which is section 8.2's rule
          about when a Spec's file changes. */}
      <div className="col" style={{ gap: "var(--sp-2)", minWidth: 0 }}>
        <div className="label" style={{ padding: `0 ${ROW_TEXT_INSET}` }}>
          {unchanged ? "the file as it is on disk" : "the file as it stands here"}
        </div>
        <textarea
          className="mono selectable"
          data-testid="spec-document"
          value={text}
          onChange={(e) => specs.edit(e.target.value)}
          spellCheck={false}
          style={{ ...DOCUMENT, width: "100%", minHeight: EDITOR_FLOOR, resize: "none" }}
        />
      </div>

      <div
        className="row"
        style={{ gap: "var(--sp-2)", flexWrap: "wrap", minWidth: 0, alignItems: "center" }}
      >
        {unchanged ? (
          <Button
            variant="ghost"
            disabled
            disabledReason="Nothing has been changed, so the file already holds what is above."
            onClick={() => specs.save()}
            testId="spec-save"
          >
            Save to the file
          </Button>
        ) : (
          <Button
            variant="ghost"
            onClick={() => specs.save()}
            title={`Writes ${detail.summary.path}`}
            testId="spec-save"
          >
            {specs.busy ? "Saving" : "Save to the file"}
          </Button>
        )}
        {/* Two conditions, and they are two because they are different facts. The
            findings are about the document; `approvable` is about the box in front of
            the reader, and ruling R17 is why it exists: Approve names the digest of the
            text the host has on disk, so approving with an unsaved edit in the box would
            approve the old document and throw the edit away. */}
        {approveRefusal === null ? (
          <Button
            variant="primary"
            onClick={() => specs.approve()}
            title="Approves the text above, by its digest, and promotes every Task already filed under it"
            testId="spec-approve"
          >
            {specs.busy ? "Approving" : "Approve this Spec"}
          </Button>
        ) : (
          <Button
            variant="primary"
            disabled
            disabledReason={approveRefusal}
            onClick={() => specs.approve()}
            testId="spec-approve"
          >
            Approve this Spec
          </Button>
        )}
        <Button
          variant="ghost"
          onClick={() => specs.revalidate()}
          title="Reads the file again and reports what validation finds now. Tervin does not watch it, so an edit made outside this window is not noticed until you press this."
          testId="spec-revalidate"
        >
          Check the file again
        </Button>
        <Chip kind="stat" label="tasks" badge={String(detail.task_count)} />
      </div>

      {/* The refusal, in the host's own words, beside the control that was refused. */}
      {specs.refusal !== null && (
        <span className="meta" data-testid="spec-refusal" style={{ textWrap: "pretty", maxWidth: "76ch" }}>
          {specs.refusal}
        </span>
      )}

      {approvalIsStale && (
        <span
          className="meta"
          data-testid="spec-approval-stale"
          style={{ textWrap: "pretty", maxWidth: "76ch" }}
        >
          This Spec was approved, and the file has changed since. What is above is not
          the text anybody approved.
        </span>
      )}

      {/* The plan gate. A control where there is a plan to file and a sentence where
          there is not, which is ruling R10 read the way round it is usually read: what
          fills an absence is named, and nothing is drawn as a control that does nothing. */}
      {proposed !== null && proposed.tasks.length > 0 && (
        <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap", alignItems: "center" }}>
          {specs.planWasFiled(proposed) ? (
            <Button
              variant="ghost"
              disabled
              disabledReason="This plan has already been filed. Its Tasks are on the Board, and approving it again would file nothing."
              onClick={() => specs.fileProposedTasks(proposed)}
              testId="spec-file-plan"
            >
              Plan filed
            </Button>
          ) : (
            <Button
              variant="ghost"
              onClick={() => specs.fileProposedTasks(proposed)}
              title="Files every step of the plan below as a Task under this Spec"
              testId="spec-file-plan"
            >
              {specs.busy
                ? "Filing"
                : proposed.tasks.length === 1
                  ? "File the 1 proposed Task"
                  : `File the ${proposed.tasks.length} proposed Tasks`}
            </Button>
          )}
        </div>
      )}
      <span className="meta dim" data-testid="spec-tasks-absent" style={{ textWrap: "pretty", maxWidth: "76ch" }}>
        {detail.task_count > 0
          ? "The cards themselves are on the Board."
          : proposed !== null && proposed.tasks.length > 0
            ? "No Tasks are filed under this Spec. Approving the plan below files them: ready for an agent under an approved Spec, in Backlog under one nobody has approved."
            : "No Tasks are filed under this Spec. Approving a proposed plan is what files them, and no Thread on screen has proposed one."}
      </span>
    </div>
  );
}

/** One open question, with the box that answers it. */
function Question({
  question,
  busy,
  onResolve,
}: {
  question: api.SpecQuestion;
  busy: boolean;
  onResolve: (resolution: string) => void;
}) {
  const [answer, setAnswer] = useState("");

  return (
    <div
      className="col"
      data-testid={`spec-question-${question.id}`}
      style={{ gap: "var(--sp-2)", padding: `0 ${ROW_TEXT_INSET}`, minWidth: 0 }}
    >
      <span className="selectable" style={{ textWrap: "pretty", maxWidth: "76ch" }}>
        {question.text}
      </span>
      {question.resolution !== null ? (
        <span className="meta selectable" style={{ textWrap: "pretty", maxWidth: "76ch" }}>
          Resolved: {question.resolution}
        </span>
      ) : (
        <div className="row" style={{ gap: "var(--sp-2)", minWidth: 0 }}>
          <input
            className="input"
            aria-label={`Resolution for: ${question.text}`}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="How this was settled"
            style={{ flex: "1 1 240px", minWidth: 0 }}
          />
          {answer.trim() === "" ? (
            <Button
              variant="ghost"
              size="inline"
              disabled
              disabledReason="A resolution cannot be blank. Leave the question open rather than answering it with nothing."
              onClick={() => onResolve(answer)}
            >
              Resolve
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="inline"
              onClick={() => onResolve(answer)}
              title="Records the answer in the board. The file is written only by Save."
            >
              {busy ? "Saving" : "Resolve"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
