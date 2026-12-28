/**
 * Review's change sets and the open one (`design/screens/Review.html`).
 *
 * **Presentational.** Every word and every action comes from `useChanges()` in
 * `surfaces/review`; this lives here because Tailwind reads this folder and not that one.
 *
 * A change set is one tree with uncommitted work: the project directory, or the copy of
 * the repo Tervin cut for an agent. Accept and Reject act on one hunk, a whole file, or
 * every file of a set; a hunk goes by its digest, never its index (issue #156). Reject asks
 * first, because what it discards is in no commit and not in the index.
 */

import { Fragment, useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ProofmeshFresh } from "@/components/ProofmeshFresh";
import { cn } from "@/lib/utils";
import { t } from "@/lib/strings";
import type { useChanges } from "@/surfaces/review/useChanges";
import type { Deletion, DeletionCheck, FileDiff, Hunk } from "@/lib/api";
import { lineCounts } from "@/surfaces/review/useChanges";
import { DiffView, hunkHeader } from "./DiffView";
import { StateGlyph } from "./StateGlyph";
import { TestsLine } from "./TestsLine";

type Review = ReturnType<typeof useChanges>;
type Detail = NonNullable<Review["detail"]>;
type Confirm = { text: string; onConfirm: () => void; onCancel: () => void };

/** The surface: the header, what sits above both columns, the list, and the open set. */
export function ReviewFrame({
  header,
  top,
  list,
  children,
}: {
  header: ReactNode;
  top: ReactNode;
  list: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="tv flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      {header}
      {/* What sits above the columns can be taller than half the window, so all of it scrolls
          and the columns keep a height a diff can be read in. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {top}
        <div className="flex min-h-[480px] flex-1">
          {list}
          <section
            aria-label={t("review.changeSet")}
            data-testid="review-detail"
            // A card clips its own corners, so as a flex item it may shrink to nothing: at 800px
            // high a diff was cut to its first line and there was nothing to scroll.
            className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-auto px-5 py-4 [&>*]:shrink-0"
          >
            {children}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Where a deletion is taken out: the drawn hunk with a removed row at its first line. */
function hunkOf(hunks: Hunk[], d: Deletion) {
  return hunks.find((h) => h.lines.some((l) => l.kind === "removed" && l.old_lineno === d.line));
}

function DeletionList({ commit, deleted }: { commit: string; deleted: Deletion[] }) {
  return (
    <div data-testid="review-deletions" className="flex flex-col gap-0.5 px-3.5 py-1 font-sans text-xs text-terminal-muted [overflow-wrap:anywhere] whitespace-normal">
      {deleted.map((d) => (
        <span key={`${d.name}:${d.line}`} title={d.limitations.join("\n")}>
          {deletionSentence(commit.slice(0, 8), d)}
        </span>
      ))}
    </div>
  );
}

/** Each deletion Proofmesh checked, under the hunk that takes it out (#344). */
function deletionNotes(checked: DeletionCheck | null, hunks: Hunk[]) {
  if (checked?.state !== "deleted") return undefined;
  return (hunk: Hunk) => {
    const here = checked.deleted.filter((d) => hunkOf(hunks, d) === hunk);
    return here.length === 0 ? null : <DeletionList commit={checked.commit} deleted={here} />;
  };
}

/** Deletions no drawn hunk takes out, said once above the diff rather than under a wrong hunk. */
function unplacedDeletions(checked: DeletionCheck | null, hunks: Hunk[]) {
  if (checked?.state !== "deleted") return null;
  const rest = checked.deleted.filter((d) => hunkOf(hunks, d) === undefined);
  return rest.length === 0 ? null : <DeletionList commit={checked.commit} deleted={rest} />;
}

/** What a reviewer said of a line of this hunk (#829). It is judged in From reviewers, not here. */
function HunkFindings({ findings }: { findings: ReturnType<NonNullable<Detail["file"]>["findings"]> }) {
  if (findings.length === 0) return null;
  return (
    <div data-testid="hunk-findings" className="flex flex-col gap-0.5 px-3.5 py-1 font-sans text-xs text-terminal-muted [overflow-wrap:anywhere] whitespace-normal">
      {findings.map((f) => (
        <span key={f.key}>
          {t("review.per", { reviewer: f.reviewer, where: f.where, severity: f.severity ? `, ${f.severity}` : "", text: f.text, cut: f.cut ? `${f.cut} ` : "", state: f.state })}
        </span>
      ))}
    </div>
  );
}

function deletionSentence(commit: string, d: Deletion): string {
  if (d.verdict === "supported") return t("review.deletion.unused", { commit, name: d.name });
  if (d.verdict !== "refuted") return t("review.deletion.unknown", { commit, name: d.name });
  const where = d.users.map((u) => (u.line === null ? u.path : `${u.path}:${u.line}`)).join(", ");
  const left = d.used - d.users.length;
  if (d.used === 0 && d.why) return t("review.deletion.used_unnamed", { commit, name: d.name, why: d.why });
  return t("review.deletion.used", { commit, name: d.name, n: d.used })
    + (where ? ` ${where}` : "")
    + (left > 0 ? ` ${t("impact.list.more", { n: left })}` : "");
}

export function ChangeSetList({ sets }: { sets: Review["sets"] }) {
  return (
    <nav
      aria-label={t("review.changeSets")}
      data-testid="review-sets"
      className="flex w-66 flex-none flex-col gap-1 overflow-auto border-r p-2"
    >
      {sets.map((set) => (
        <button
          key={set.key}
          type="button"
          aria-current={set.selected ? "true" : undefined}
          onClick={set.onSelect}
          className={cn(
            "flex flex-col items-start gap-0.5 rounded-lg px-2.5 py-2 text-left font-medium text-muted-foreground",
            set.selected ? "bg-accent text-foreground" : "hover:bg-muted",
          )}
        >
          <span>{set.title}</span>
          <span className="text-xs font-normal text-muted-foreground">{set.meta}</span>
        </button>
      ))}
    </nav>
  );
}

/** A destructive answer's second step, with the sentence that says what it costs. */
function ConfirmRow({ confirm }: { confirm: Confirm }) {
  return (
    <div role="group" aria-label={t("review.confirm")} className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-destructive">{confirm.text}</span>
      <Button variant="destructive" onClick={confirm.onConfirm}>
        {t("review.reject.do")}
      </Button>
      <Button variant="outline" onClick={confirm.onCancel}>
        {t("review.reject.cancel")}
      </Button>
    </div>
  );
}

export function ChangeSetDetail({
  detail,
  importers,
  busy,
  applying,
  report,
}: {
  detail: Detail;
  importers: (path: string) => ReactNode;
  busy: boolean;
  applying: string | null;
  report: Review["report"];
}) {
  const file = detail.file;
  const deletions = file && deletionNotes(file.deletions, file.hunks);
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
          <h2 className="m-0 text-[15px] font-semibold">{detail.title}</h2>
          <span className="text-xs text-muted-foreground">{detail.meta}</span>
          <span className="text-xs text-muted-foreground" data-testid="review-line">
            {detail.line}
          </span>
          <span className="flex flex-wrap gap-1">
            {detail.views.map((view) => (
              <Button key={view.label} variant="link" size="xs" className="h-auto p-0 text-muted-foreground underline" onClick={view.onPress}>
                {view.label}
              </Button>
            ))}
          </span>
          {detail.tests && <TestsLine tests={detail.tests} testId="review-tests" />}
        </div>
        {detail.acceptAll && detail.rejectAll && (
          <div className="flex gap-2">
            <Button variant="outline" size="lg" disabled={busy} onClick={detail.rejectAll.onPress}>
              {t("review.rejectAll")}
            </Button>
            <Button size="lg" disabled={busy} onClick={detail.acceptAll.onPress}>
              {detail.acceptAll.label}
            </Button>
          </div>
        )}
      </div>
      {detail.rejectAll?.confirm && <ConfirmRow confirm={detail.rejectAll.confirm} />}
      {detail.nothingToAccept && <p className="m-0 text-xs text-muted-foreground">{detail.nothingToAccept}</p>}
      {applying && <p role="status" className="m-0 text-xs text-muted-foreground">{applying}</p>}
      {report && (
        <div role="status" data-testid="review-report" className="flex flex-col gap-0.5 text-sm">
          {report.text && <span>{report.text}</span>}
          {report.failures.map((failure) => (
            <span key={failure} className="text-destructive">{failure}</span>
          ))}
        </div>
      )}
      {detail.none && <p className="m-0 text-sm text-muted-foreground">{detail.none}</p>}

      {file && (
        <article data-testid="review-file" className="overflow-hidden rounded-xl border bg-card">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b py-2 pr-2 pl-3.5">
            <span className="min-w-0 font-mono font-medium [overflow-wrap:anywhere]">{file.path}</span>
            <span className="text-xs text-muted-foreground">{file.counts}</span>
            <span className="flex-1 text-xs text-muted-foreground">{file.position}</span>
            {file.changedBy && (
              <span
                className="text-xs text-muted-foreground"
                title={file.attribution ? [file.attribution.author, file.attribution.overlap, file.attribution.limit].filter(Boolean).join("\n") : undefined}
              >
                {file.changedBy}
              </span>
            )}
            {file.accepted && <StateGlyph state="accepted" />}
            {file.onBlame && <Button variant="ghost" onClick={file.onBlame}>{t("review.blame")}</Button>}
            {file.onReject && (
              <Button variant="outline" disabled={busy} onClick={file.onReject}>
                {t("review.rejectFile")}
              </Button>
            )}
            {file.onAccept && (
              <Button variant="outline" disabled={busy} onClick={file.onAccept}>
                {t("review.acceptFile")}
              </Button>
            )}
          </div>
          {importers(file.path)}
          {/* The attribution's long form is the title on "changed by" and screen-reader text:
              the design's file header is one row. */}
          {file.attribution && !(file.confirm || file.cannot || file.accepted) && (
            <span data-testid="review-attribution" className="sr-only">
              <span>{file.attribution.author}</span>
              {file.attribution.overlap && <span> {file.attribution.overlap}</span>}
              {file.attribution.limit && <span> {file.attribution.limit}</span>}
            </span>
          )}
          {(file.confirm || file.cannot || file.accepted) && (
            <div className="flex flex-col gap-1 border-b px-3.5 py-2 text-xs text-muted-foreground">
              {file.confirm && <ConfirmRow confirm={file.confirm} />}
              {file.accepted && <span>{t("review.accepted")}</span>}
              {file.cannot && <span>{file.cannot}</span>}
              {file.attribution && (
                <span data-testid="review-attribution" className="flex flex-col gap-0.5">
                  <span>{file.attribution.author}</span>
                  {file.attribution.overlap && <span>{file.attribution.overlap}</span>}
                  {file.attribution.limit && <span>{file.attribution.limit}</span>}
                </span>
              )}
            </div>
          )}
          {file.deletions?.state === "unanswered" && (
            <p role="status" className="m-0 border-b px-3.5 py-2 text-xs text-muted-foreground">
              {file.deletions.why}
            </p>
          )}
          {!file.binary && unplacedDeletions(file.deletions, file.hunks)}
          {/* Every deletion line is Proofmesh's, so how stale its snapshot is goes with them (#343). */}
          {!file.binary && file.deletions?.state === "deleted" && (
            <div className="border-b px-3.5 py-2">
              <ProofmeshFresh />
            </div>
          )}
          {file.binary ? (
            <p className="m-0 px-3.5 py-2 text-sm text-muted-foreground">{file.binary}</p>
          ) : (
            <DiffView hunks={file.hunks} onLine={file.onLine} edit={file.edit} hunkNotes={(hunk) => (
              <>
                {deletions?.(hunk)}
                <HunkFindings findings={file.findings(hunk)} />
              </>
            )} hunkActions={file.hunk ? (hunk) => {
              const actions = file.hunk!(hunk);
              const header = hunkHeader(hunk);
              return (
                <>
                  <Button variant="outline" size="xs" disabled={busy} aria-label={`${t("review.acceptHunk")} ${header}`}
                    onClick={actions.onAccept}>
                    {t("review.acceptHunk")}
                  </Button>
                  <Button variant="outline" size="xs" disabled={busy} aria-label={`${t("review.rejectHunk")} ${header}`}
                    onClick={actions.onReject}>
                    {t("review.rejectHunk")}
                  </Button>
                  {actions.confirm && <ConfirmRow confirm={actions.confirm} />}
                </>
              );
            } : undefined} />
          )}
        </article>
      )}

      <ReviewersPanel findings={detail.findings} />
      <CommentTray comments={detail.comments} />

      {(detail.others.length > 0 || detail.more) && (
        <div data-testid="review-others" className="flex flex-col overflow-hidden rounded-xl border bg-card">
          {detail.others.map((other) => (
            <Fragment key={other.path}>
              <button
                type="button"
                onClick={other.onOpen}
                className="flex items-center gap-3 border-0 border-b border-solid border-border px-3.5 py-2 text-left hover:bg-muted"
              >
                <span className="min-w-0 flex-1 font-mono [overflow-wrap:anywhere]">{other.path}</span>
                <span className="text-xs text-muted-foreground">{other.counts}</span>
                {/* The word alone for Not reviewed, as the design draws it; Accepted keeps its check. */}
                {other.accepted ? (
                  <StateGlyph state="accepted" className="w-30 text-foreground" />
                ) : (
                  <span className="w-30 text-xs text-muted-foreground">{t("glyph.notReviewed")}</span>
                )}
              </button>
              {importers(other.path)}
            </Fragment>
          ))}
          {detail.more && (
            <div className="px-3.5 py-2">
              <Button variant="link" className="h-auto p-0 text-muted-foreground underline" onClick={detail.more.onPress}>
                {detail.more.label}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** What git's header says beside the lines: a mode, a rename, a new or deleted file. */
function headerNotes(file: FileDiff): string {
  return file.raw_header.slice(1).filter((line) => !/^(index|---|\+\+\+) /.test(line)).join(" · ");
}

/**
 * The range an Approve of Orbit's work merges (spec 018 T031). Two commits, so nothing here
 * stages, discards or comments; every file is listed, and its lines are drawn when opened.
 */
export function CandidateDetail({ candidate, title = t("orbit.diff.title") }: {
  candidate: Pick<NonNullable<Review["verdict"]["candidate"]>, "files" | "problem" | "range" | "again">;
  title?: string;
}) {
  const { files, problem, range } = candidate;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[15px] font-semibold">{title}</h2>
        <span className="text-xs text-muted-foreground">
          {[range, files && t("review.filesChanged", { n: files.length }), files && lineCounts(files)].filter(Boolean).join(" · ")}
        </span>
      </div>
      {problem ? (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="m-0 text-sm [overflow-wrap:anywhere] text-destructive">{problem}</p>
          <Button variant="outline" onClick={candidate.again}>{t("orbit.diff.again")}</Button>
        </div>
      ) : !files && <p role="status" className="m-0 text-sm text-muted-foreground">{t("orbit.diff.loading")}</p>}
      {files?.map((file, i) => {
        const shown = open[file.path] ?? i === 0;
        const notes = headerNotes(file);
        return (
          <article key={file.path} data-testid="candidate-file" className="flex-none overflow-hidden rounded-xl border bg-card">
            <button type="button" aria-expanded={shown}
              onClick={() => setOpen((held) => ({ ...held, [file.path]: !shown }))}
              className="flex w-full items-center gap-3 px-3.5 py-2 text-left hover:bg-muted">
              <span className="min-w-0 flex-1 font-mono [overflow-wrap:anywhere]">{file.path}</span>
              <span className="text-xs text-muted-foreground">{file.binary ? "binary" : lineCounts([file])}</span>
            </button>
            {notes && <p className="m-0 border-t px-3.5 py-2 font-mono text-xs [overflow-wrap:anywhere] text-muted-foreground">{notes}</p>}
            {shown && file.binary && (
              <p className="m-0 border-t px-3.5 py-2 text-sm text-muted-foreground">{t("review.binary", { path: file.path })}</p>
            )}
            {shown && file.hunks.length > 0 && <DiffView hunks={file.hunks} />}
          </article>
        );
      })}
    </>
  );
}

/**
 * Outside reviewers on this change set (spec 043 US2): Review with <name>, the sheet that says
 * what goes to which program, each run with its findings under "From reviewers".
 */
export function ReviewersPanel({ findings }: { findings: Detail["findings"] }) {
  const { offers, problem, sheet, runs } = findings;
  if (offers.length === 0 && !problem && !sheet && runs.length === 0) return null;
  return (
    <section aria-label={t("review.fromReviewers")} data-testid="review-findings"
      className="flex flex-col gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-sm select-text">
      <span className="text-xs font-medium text-muted-foreground">{t("review.fromReviewers")}</span>
      {problem && <p role="alert" className="m-0 text-xs text-destructive">{problem}</p>}
      {offers.length > 0 && !sheet && (
        <div className="flex flex-wrap gap-2">
          {offers.map((offer) => (
            <Button key={offer.label} variant="outline" size="sm" onClick={offer.onPress}>{offer.label}</Button>
          ))}
        </div>
      )}
      {sheet && (
        <div role="group" aria-label={sheet.title} data-testid="reviewer-sheet" className="flex flex-col gap-1.5 rounded-lg border px-3 py-2">
          <span className="font-medium">{sheet.title}</span>
          <p className="m-0">{sheet.sentence}</p>
          <div className="flex flex-wrap gap-1 text-xs" aria-label={t("review.arguments")}>
            {sheet.command.map((arg, i) => (
              <code key={i} className="rounded border px-1 font-mono [overflow-wrap:anywhere]">{arg}</code>
            ))}
          </div>
          <p className="m-0 text-xs text-muted-foreground">{t("review.in", { cwd: sheet.cwd })}</p>
          <ul className="m-0 pl-4 font-mono text-xs" aria-label={t("review.filesSent")}>
            {sheet.files.map((file) => <li key={file} className="[overflow-wrap:anywhere]">{file}</li>)}
          </ul>
          <p className="m-0 text-xs text-muted-foreground">{sheet.scope}</p>
          <pre data-testid="reviewer-payload" className="m-0 max-h-64 overflow-auto rounded border bg-muted px-2 py-1 font-mono text-xs whitespace-pre">{sheet.payload}</pre>
          <p className="m-0 text-xs text-muted-foreground">{sheet.handed}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={sheet.onRun}>{t("review.run")}</Button>
            <Button variant="ghost" size="sm" onClick={sheet.onCancel}>{t("review.cancel")}</Button>
          </div>
        </div>
      )}
      {runs.map((run) => (
        <div key={run.key} data-testid="reviewer-run" className="flex flex-col gap-1 border-t pt-2">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="text-xs font-medium">{run.title}</span>
            {run.status && <span role="status" className="text-xs text-muted-foreground">{run.status}</span>}
            {run.stop && <Button variant="outline" size="xs" onClick={run.stop}>{t("review.stop")}</Button>}
          </div>
          {run.lines.map((line, i) => (
            <p key={i} className="m-0 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{line}</p>
          ))}
          {run.head && <p className="m-0 text-xs text-muted-foreground">{run.head}</p>}
          {run.changed && <p className="m-0 text-xs text-muted-foreground">{run.changed}</p>}
          {run.findings.map((f) => (
            <div key={f.key} data-testid="reviewer-finding" className="flex flex-col gap-0.5">
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="font-mono text-xs text-muted-foreground">{f.where}</span>
                {f.severity && <span className="text-xs">{f.severity}</span>}
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{f.text}</span>
              </div>
              {f.failingCase && <p className="m-0 font-mono text-xs [overflow-wrap:anywhere]">{t("review.failingCase", { failingCase: f.failingCase })}</p>}
              {f.evidence && <p className="m-0 text-xs [overflow-wrap:anywhere]">{t("review.evidence", { evidence: f.evidence })}</p>}
              {f.cut && <p className="m-0 text-xs text-muted-foreground">{f.cut}</p>}
              {f.placement && <p className="m-0 text-xs text-muted-foreground">{f.placement}</p>}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground">{f.state}</span>
                {f.verify && <Button variant="outline" size="xs" onClick={f.verify}>{t("review.verify")}</Button>}
                {f.fill && <Button variant="outline" size="xs" onClick={f.fill}>{t("review.fillAPaneWithThe")}</Button>}
                {f.propose && <Button variant="outline" size="xs" onClick={f.propose}>{t("review.commentWithIt")}</Button>}
                <Button variant="ghost" size="xs" onClick={f.drop}>{t("review.drop")}</Button>
              </div>
            </div>
          ))}
          {run.notDrawn && <p className="m-0 text-xs text-muted-foreground">{run.notDrawn}</p>}
        </div>
      ))}
    </section>
  );
}

type Disabled = { disabled: true; disabledReason: string } | { disabled: false };

/** A control whose reason for being disabled is drawn beside it, never only in a tooltip. */
function WithReason({ disabled, children }: { disabled: Disabled; children: (describedBy?: string) => ReactNode }) {
  const id = useId();
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-2">
      {children(disabled.disabled ? id : undefined)}
      {disabled.disabled && <span id={id} className="text-xs text-muted-foreground">{disabled.disabledReason}</span>}
    </span>
  );
}

/**
 * Comments on lines of this change set, and Send to the Thread that wrote it (spec 043 US1).
 * Drawn only once there is something in it: a line pressed, a comment held, or a send's answer.
 */
export function CommentTray({ comments }: { comments: Detail["comments"] }) {
  const field = useId();
  const { draft, rows, send, held, sent, problem } = comments;
  if (!draft && rows.length === 0 && !sent && !problem) return null;
  return (
    <section aria-label={t("review.comments")} data-testid="review-comments"
      className="flex flex-col gap-2 rounded-xl border bg-card px-3.5 py-2.5 text-sm select-text">
      {draft && (
        <div className="flex flex-col gap-1">
          <label htmlFor={field} className="text-xs font-medium text-muted-foreground">{draft.label}</label>
          <Input id={field} value={draft.text} onChange={(event) => draft.onText(event.target.value)} />
          <div className="flex flex-wrap items-center gap-2">
            <WithReason disabled={draft.add ? { disabled: false } : { disabled: true, disabledReason: t("review.writeTheCommentFirst") }}>
              {(describedBy) => (
                <Button variant="outline" size="sm" disabled={!draft.add} aria-describedby={describedBy}
                  onClick={() => draft.add?.()}>{t("review.addComment")}</Button>
              )}
            </WithReason>
            <Button variant="ghost" size="sm" onClick={draft.cancel}>{t("review.cancel")}</Button>
          </div>
        </div>
      )}
      {rows.map((row) => (
        <div key={row.key} data-testid="review-comment" className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className="font-mono text-xs text-muted-foreground">{row.address}</span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{row.text}</span>
            <Button variant="ghost" size="sm" onClick={row.remove}>{t("review.remove")}</Button>
          </div>
          {row.stale && <span className="text-xs text-muted-foreground">{row.stale}</span>}
          {row.include && (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={row.include.checked}
                onChange={(event) => row.include!.onChange(event.target.checked)} />{t("review.includeItWhenSending")}</label>
          )}
        </div>
      ))}
      {held && <p className="m-0 text-xs text-muted-foreground">{held}</p>}
      {send && (
        <WithReason disabled={send.disabled}>
          {(describedBy) => (
            <Button size="sm" disabled={send.disabled.disabled} aria-describedby={describedBy} onClick={send.onPress}>
              {send.label}
            </Button>
          )}
        </WithReason>
      )}
      {sent && <p role="status" className="m-0 text-xs text-muted-foreground">{sent}</p>}
      {problem && <p role="alert" className="m-0 text-xs text-destructive">{problem}</p>}
    </section>
  );
}
