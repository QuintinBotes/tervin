/**
 * The Specs surface's hook: the files, their review state, and the words for both.
 *
 * A Spec is two halves and this reads both through one command group. The file lives at
 * `.tervin/specs/<slug>.md`, committed and versioned with the code it describes; the
 * review state lives in the board's database. `crates/tervin-app/src/work.rs` is where
 * they meet, and nothing on this side re-derives either.
 *
 * **Every sentence the surface says is here.** That is the rule the seven surfaces phase
 * 2c re-composed are built to, and Specs joins it for the header line: `SpecsSurface.tsx`
 * draws `{header.line}` rather than composing a sentence in its JSX, which is what lets
 * `design/prose.test.ts` measure the line against the budget by reading this module.
 *
 * **What the host could not do is drawn, not swallowed.** A read that failed leaves
 * `problem` set and the list as it was; a refused approval leaves `refusal` set and the
 * Spec where it stood. Neither is thrown away, because the reader is standing in front of
 * the question and can act on the answer.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { holdUnsaved } from "../../components/drafts";
import * as api from "../../lib/api";
import { t } from "../../lib/strings";
import { useHostRead } from "../review/useHostRead";
import { placementNote } from "../../lib/placement";
import { describeError, useWorkspace, type ThreadView } from "../../lib/store";

const NO_GRILLS: api.GrillView[] = [];

/** The word a `SpecStatus` is drawn as. A status is a word, never only a tint. */
export const SPEC_STATUS_WORD: Record<api.SpecStatus, string> = {
  draft: "draft",
  clarifying: "clarifying",
  approved: "approved",
  executing: "executing",
  done: "done",
};

/**
 * The header a reader arrives at: whose plan is on screen, and where its edits land.
 *
 * The two arms are two different things a reader can be looking at, and the second is
 * the one that was here before phase 3 moved this surface: a Thread's plan, with the
 * runtime's own name for itself and the placement of its checkout.
 *
 * **`placement` is absent rather than assumed, and the third clause is why this is not a
 * ternary.** `ThreadView.placement` is null for a Thread this window did not start, and
 * "its own copy of the repo" is a claim about a checkout somebody watched being made.
 * Guessing it is the one thing this line must not do: a reader who believes an agent is
 * confined to a worktree, and is wrong, approves a plan on that belief.
 */
export function specsHeader(
  thread: ThreadView | null,
  proposedBy: string,
): { title: string; line: string } {
  const placement = thread?.placement ?? null;
  const note = placementNote(placement, thread?.info?.metadata?.cwd);
  const provenance = [
    thread ? proposedBy : t("specs.specsAreTheFilesUnder"),
    !thread
      ? t("specs.tervinReadsThemAndWrites")
      : note?.disagrees
        ? note.claim
        : placement?.kind === "isolated"
          ? t("specs.itsOwnCopyOfThe", { branch: placement.worktree.branch })
          : placement?.kind === "shared"
            ? t("specs.itEditsTheFilesThere", { path: placement.path })
            : t("specs.whereItsEditsLandWas"),
  ].join(" · ");
  return { title: thread?.title ?? t("specs.specs2"), line: provenance };
}

/** What the Traceability panel draws when no requirement carries an id (spec 023). */
export const TRACE_EMPTY =
  () => t("specs.noRequirementInThisFile");

/**
 * One Traceability row as drawn: the hops, the tag and the sub (spec 023 US1).
 *
 * A Warden word that says a test ran is drawn only beside the execution that observed it;
 * without one in the sub the row is `Open`, because a word nothing observed is the claim this
 * panel exists to refuse. `Not tested` and `Unlinked` claim no such thing.
 */
export function traceLine(row: api.TraceRow): { line: string; tag: string; sub: string; tone: string } {
  const hop = (items: string[], none: string) => (items.length > 0 ? items.join(", ") : none);
  const observed = ["Open", "Met", "Not tested", "Unlinked"].includes(row.tag) || row.sub.startsWith("per warden ingest ");
  const tag = observed ? row.tag : t("specs.open");
  return {
    line: [
      `${row.requirement_id} ${row.text}`,
      hop(row.criterion_ids, t("specs.noCriterion")),
      row.task_keys.length > 0 ? t("specs.task", { taskKeys: row.task_keys.join(", ") }) : t("specs.noTask"),
      hop(row.test_keys, t("specs.notWritten")),
    ].join("  ->  "),
    tag,
    sub: row.sub,
    tone: tag === "Met" || tag === "Observed passing" ? "text-success" : tag === "Failed" ? "text-destructive" : "text-muted-foreground",
  };
}

/**
 * One proposed plan: what it is, and the Tasks it would file.
 *
 * **`id` is the plan's identity and it is what makes approving twice file once.** The host
 * records it and a second approval hands back the first one's cards rather than filing a
 * second set, so a double click cannot duplicate a plan and a retry after a failure cannot
 * duplicate the part that committed.
 */
export interface ProposedPlan {
  id: string;
  tasks: api.ProposedTask[];
}

/**
 * A short digest of a submitted task list.
 *
 * FNV-1a, and **not a cryptographic hash**: what it has to do is tell one finalised
 * revision from another, and both ends of the conversation are this machine. A collision
 * would present an identity the host has already recorded against a different list, and
 * the host refuses that and says so, so the failure is a refusal the reader can read and
 * never a plan silently replayed. The host keeps its own SHA-256 digest of the list and
 * that is the check; this is only what makes a revision ask a different question.
 */
function listDigest(tasks: api.ProposedTask[]): string {
  let hash = 0x811c9dc5;
  for (const task of tasks) {
    // The lengths are written in, for the reason the ledger writes them in: without them
    // a title ending where a body begins digests the same as the other split.
    for (const field of [String(task.title ?? ""), String(task.body ?? "")]) {
      const piece = `${field.length}\u0000${field}`;
      for (let i = 0; i < piece.length; i += 1) {
        hash ^= piece.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193) >>> 0;
      }
    }
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * The plan a Thread has proposed, from the steps as the reader left them.
 *
 * **The identity is the Thread, the moment of the proposal, and a digest of the list it
 * would file**, and the third part is the one a review had to add. The first two do not
 * change when the reader edits the document or skips a different step, and `plan_save`
 * appends no proposal event, so without the digest a *revised* plan carried the original
 * plan's identity: approving it replayed the original cards and silently dropped the work
 * that had been added. With it, the same list retried is the same identity and replays,
 * and a changed list is a new identity and a new plan, which is what "a revised plan is a
 * new plan" has to mean to be true.
 *
 * The Thread and the moment are still in it, because two Threads proposing word-for-word
 * the same plan are two plans and a digest alone would have made them one.
 *
 * A skipped step is not filed, because skipping one is the reader saying it should not
 * happen and a card for it would be work somebody has already declined. Nothing else is
 * dropped: a step whose description is blank is sent as it is and refused by the host,
 * which puts the refusal in front of the reader rather than filing a shorter list than
 * they approved and saying nothing.
 *
 * The files a step expects to touch become the Task's body, verbatim and one per line.
 * They are the agent's own claim about the step and belong on the card it becomes.
 */
export function proposedPlan(
  threadId: string,
  proposedAt: string,
  steps: { description: string; touches: string[]; skipped: boolean }[],
): ProposedPlan {
  const tasks = steps
    .filter((step) => !step.skipped)
    .map((step) => ({ title: step.description, body: step.touches.join("\n") }));
  return { id: `${threadId}@${proposedAt}#${listDigest(tasks)}`, tasks };
}

/** What the surface reads and what it can do about it. */
export interface SpecsView {
  campaign: {
    status: api.UnknotStatus | null;
    selected: string | null;
    choose: (id: string) => void;
    plan: api.UnknotCampaign | null;
    problem: string | null;
    written: api.SpecSummary | null;
    filed: boolean;
    write: () => void;
    file: () => void;
  };
  /** Every Spec in the project, or the empty list once the read has answered. */
  specs: api.SpecSummary[];
  /** False until the first read has answered either way. Nothing is claimed before. */
  loaded: boolean;
  /** Why the list could not be read, in the host's own words. */
  problem: string | null;
  /** Whether the host said it listed fewer files than the directory holds. */
  truncated: boolean;
  selectedId: string | null;
  detail: api.SpecDetail | null;
  /** The reader's edit of the file, or `null` while it is untouched. */
  draft: string | null;
  /** Whether a write is in flight. Every control that writes is dim while it is. */
  busy: boolean;
  /** Why the last approval did nothing, in the host's own words. */
  refusal: string | null;
  /** The project's Roles, which a proposed row may name; empty until `roleList` answers. */
  roles: api.Role[];
  select: (id: string) => void;
  edit: (text: string) => void;
  save: () => void;
  approve: () => void;
  /** `option` is the label picked, on a question that offers some. */
  resolve: (question: api.SpecQuestion, resolution: string, option?: string) => void;
  /** What the Grills of this Spec's Tasks assumed, and why it could not be read where it was not. */
  grills: api.GrillView[];
  grillsProblem: string | null;
  /** File one assumed item as an open question. */
  overturn: (taskId: string, questionId: string) => void;
  /** File a Task for each line of the selected spec-kit feature's `tasks.md`. */
  importTasks: () => void;
  /** Tick that file's lines for the Tasks that are done. */
  saveTicks: () => void;
  /** Write the answers given here to that feature's questions into its `spec.md`. */
  saveAnswers: () => void;
  /**
   * File a proposed plan's Tasks under the selected Spec.
   *
   * **Where they land is the host's answer and not this surface's.** Ruling R5 read with
   * decision 25: ready for an agent under a Spec somebody approved, in Backlog under one
   * nobody has. The sentence beside the control says the rule and the notice afterwards
   * says what happened, rather than this module predicting it and being the fourth copy
   * of a rule that already exists in two places.
   */
  fileProposedTasks: (plan: ProposedPlan) => void;
  /**
   * Whether this plan has already been filed under the Spec on screen.
   *
   * The courtesy half of the idempotency, and only the courtesy: this set lives in one
   * window's memory and two windows do not share it. What actually stops a plan being
   * filed twice is the identity the host records.
   */
  planWasFiled: (plan: ProposedPlan) => boolean;
  /**
   * Whether this Spec can be approved from here at all.
   *
   * False while the box holds an edit nobody saved, and that is ruling R17 reaching the
   * interface: Approve names the digest of what the host has on disk, so approving with
   * a dirty box would approve the *old* document and then throw the edit away. Save
   * first, or put the box back.
   */
  approvable: boolean;
  /** Why not, where `approvable` is false. `null` where it is true. */
  notApprovable: string | null;
  /**
   * Read the file again and report what validation finds now.
   *
   * The surface reads a Spec when it is selected and does not watch the file: a
   * `git pull` or an edit in somebody's editor changes what is on disk under a reader
   * who is still looking at what was there. This is the control that answers that, and
   * the sentence beside it says the file is not watched rather than implying it is.
   */
  revalidate: () => void;
}

export function useSpecs(): SpecsView {
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const switches = useWorkspace((s) => s.projectSwitches);
  // The host can move before React draws again. A callback from the old frame must
  // stop at that boundary too, including its notice and busy-state completion.
  const currentProject = useCallback(() => {
    const now = useWorkspace.getState();
    return now.projectSwitches === switches && (now.environment?.project_root ?? null) === project;
  }, [project, switches]);
  /**
   * Which read this hook is waiting for.
   *
   * Selecting A and then B starts two reads, and if A answers last it lands on B's
   * selection: the surface then shows B as selected with A's document under it, and Save
   * and Approve act on A. A counter rather than a flag, because the question is not
   * "is one in flight" but "is *this* the one still wanted".
   */
  const reading = useRef(0);
  /** How many answers `adopt` has drawn. A check sent before one of them may have read before it. */
  const landed = useRef(0);
  const [specs, setSpecs] = useState<api.SpecSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<api.SpecDetail | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  /**
   * The file as the edit in `draft` began from, which a save names as what it replaces
   * (#246). Taken at the first keystroke rather than read from `detail` at Save, because a
   * check draws the file as it is now and keeps the edit over it.
   */
  const draftBase = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Quitting names it (#1025). While a save runs too: text put back to what the file held is not
  // what it holds once the save lands.
  const unsaved = draft !== null && detail && (busy || draft !== detail.text) ? detail.summary : null;
  const unsavedAt = unsaved && `${unsaved.project_root}/.tervin/specs/${unsaved.slug}.md`;
  useEffect(() => (unsavedAt ? holdUnsaved(unsavedAt) : undefined), [unsavedAt]);
  const [refusal, setRefusal] = useState<string | null>(null);
  /**
   * The plans this window has filed, as `<spec id>:<plan id>`.
   *
   * A courtesy so the control does not invite a second press, and never the guarantee: it
   * is one window's memory, and the host's own record is what refuses the second filing.
   */
  const [filed, setFiled] = useState<ReadonlySet<string>>(() => new Set());
  const [roles, setRoles] = useState<api.Role[]>([]);
  const status = useHostRead(api.unknotStatus);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [campaignProblem, setCampaignProblem] = useState<string | null>(null);
  const [written, setWritten] = useState(new Map<string, api.SpecSummary>());
  const readCampaign = useMemo(() => campaignId ? () => api.unknotCampaign(campaignId) : null, [campaignId]);
  const campaign = useHostRead(readCampaign);

  // Like the Board, reset during render so no frame offers the previous project's
  // document for editing. The switch counter moves before the host is asked; the root
  // moves when the environment catches up and gives the list its final reload.
  const here = `${switches}\u0000${project ?? ""}`;
  const [drawnAt, setDrawnAt] = useState(here);
  if (drawnAt !== here) {
    setDrawnAt(here);
    setSpecs([]);
    setLoaded(false);
    setProblem(null);
    setSelectedId(null);
    setDetail(null);
    setDraft(null);
    setBusy(false);
    setRefusal(null);
    setFiled(new Set());
    setRoles([]);
    setCampaignId(null);
    setWritten(new Map());
    setCampaignProblem(null);
  }

  // A project switch is a new question, not a poll of a file somebody is editing.
  useEffect(() => {
    let live = true;
    void api
      .specList()
      .then((found) => {
        if (!live || !currentProject()) return;
        setSpecs(found);
        setProblem(null);
        setLoaded(true);
      })
      .catch((e: unknown) => {
        if (!live || !currentProject()) return;
        // Kept rather than swallowed. An empty list drawn over a read that failed would
        // say this project has no Specs, which is a different fact from not knowing.
        setProblem(describeError(e));
        setLoaded(true);
      });
    // A row with no Roles to offer still files, as a card with none.
    void api
      .roleList()
      .then((found) => {
        if (live && currentProject()) setRoles(found.map(({ role }) => role));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [currentProject]);

  const select = useCallback((id: string) => {
    if (!currentProject()) return;
    const mine = ++reading.current;
    setSelectedId(id);
    // Cleared rather than left standing: until the read answers there is no Spec on
    // screen, and the previous one's document under the new one's name is the same
    // disagreement a superseded read causes, reached a different way.
    setDetail(null);
    setDraft(null);
    setRefusal(null);
    void api
      .specRead(id)
      .then((found) => {
        if (!currentProject() || reading.current !== mine) return;
        setDetail(found);
      })
      .catch((e: unknown) => {
        if (!currentProject() || reading.current !== mine) return;
        setDetail(null);
        setProblem(describeError(e));
      });
  }, [currentProject]);

  // A Board card's Spec link. Selected once the list has answered, so a link to a Spec the
  // list does not hold selects nothing rather than a document that is not there.
  const wanted = useWorkspace((s) => s.wantedSpec);
  useEffect(() => {
    if (wanted === null || !loaded) return;
    if (specs.some((row) => row.id === wanted)) select(wanted);
    useWorkspace.getState().specShown();
  }, [wanted, loaded, specs, select]);

  /**
   * Take an answer from the host, and land it only if it is still the answer wanted.
   *
   * **Two guards, and the second is round 1's finding.** `submitted` is the text the write
   * was sent with: clearing the draft unconditionally threw away whatever had been typed
   * while the write was in flight. `mine` is the generation captured when the operation
   * started: without it an answer about Spec A lands on Spec B, because the reader selected
   * B while A's write was still going. `selectedId` is then B, `detail` is A, B's draft
   * survives, and **the next Save sends B's text to A's file**.
   *
   * That second one is the same class the selection path was fixed for in task 6, arriving
   * through the one route that did not get the guard. A guard covering one entry point
   * reads as complete, so the rule is stated here rather than at each call: *every* route
   * that can write `detail` captures `reading.current` before it starts and passes it here,
   * and there are five of them, `save`, `approve`, `resolve`, `fileProposedTasks` and
   * `revalidate`. `select` is the sixth and is what *bumps* the generation, which is why it
   * compares inline rather than calling this.
   *
   * **The list row still moves.** A summary for a Spec nobody is looking at is news about
   * that Spec and the row beside its name should carry it; what a superseded answer may not
   * do is move the editor the reader is now typing in. A project switch retires the list
   * as well, so no part of that answer lands once the project changes.
   */
  const adopt = useCallback((next: api.SpecDetail, submitted: string | null, mine: number) => {
    if (!currentProject()) return;
    setSpecs((current) =>
      current.map((row) => (row.id === next.summary.id ? next.summary : row)),
    );
    if (reading.current !== mine) return;
    landed.current += 1;
    setDetail(next);
    // A draft typed during the save carries on over what the save wrote, not what it replaced.
    if (submitted !== null) draftBase.current = next.read_problem === null ? next.text : null;
    setDraft((current) => (current === submitted ? null : current));
  }, [currentProject]);

  const edit = useCallback((text: string) => {
    if (!currentProject()) return;
    if (draft === null) draftBase.current = detail?.read_problem === null ? detail.text : null;
    setDraft(text);
  }, [currentProject, detail, draft]);

  const failed = useCallback((e: unknown) => {
    if (currentProject()) pushNotice(describeError(e));
  }, [currentProject, pushNotice]);
  const finished = useCallback(() => {
    if (currentProject()) setBusy(false);
  }, [currentProject]);

  const save = useCallback(() => {
    if (!currentProject() || !detail || draft === null) return;
    const submitted = draft;
    const mine = reading.current;
    setBusy(true);
    void api
      .specSave(detail.summary.id, submitted, draftBase.current)
      .then((next) => {
        if (!currentProject()) return;
        adopt(next, submitted, mine);
        pushNotice(t("specs.saved", { path: next.summary.path }));
      })
      .catch(failed)
      .finally(finished);
  }, [adopt, currentProject, detail, draft, failed, finished, pushNotice]);

  /**
   * The digest the host gave with this Spec, which is what Approve names.
   *
   * `null` where the file could not be read, and a Spec with no readable file is one
   * nothing can approve.
   */
  const reviewed = detail?.summary.hash ?? null;
  const approvable = detail !== null && draft === null && reviewed !== null;
  const notApprovable =
    detail === null
      ? t("specs.noSpecIsSelected")
      : draft !== null
        ? t("specs.theBoxHoldsAnEdit")
        : reviewed === null
          ? t("specs.thisSpecsFileCouldNot")
          : null;

  const approve = useCallback(() => {
    if (!currentProject() || !detail || draft !== null || reviewed === null) return;
    const mine = reading.current;
    setBusy(true);
    setRefusal(null);
    void api
      .specApprove(detail.summary.id, reviewed)
      .then((answer) => {
        if (!currentProject()) return;
        adopt(answer.spec, null, mine);
        // A refusal is an answer rather than a failure: the reader is looking at the
        // open question and can resolve it without leaving the screen. Guarded like the
        // detail is, because a refusal about A drawn under B is a sentence about the wrong
        // document.
        if (reading.current !== mine) return;
        if (!answer.approved) setRefusal(answer.refused_because);
        else if (answer.promoted > 0) {
          pushNotice(
            answer.promoted === 1
              ? t("specs.approvedOneTaskUnderThis")
              : t("specs.approvedTasksUnderThisSpec", { promoted: answer.promoted }),
          );
        }
      })
      .catch(failed)
      .finally(finished);
  }, [adopt, currentProject, detail, draft, reviewed, failed, finished, pushNotice]);

  const fileProposedTasks = useCallback(
    (plan: ProposedPlan) => {
      if (!currentProject() || !detail || plan.tasks.length === 0) return;
      const id = detail.summary.id;
      const mine = reading.current;
      setBusy(true);
      void api
        .planGateApprove(plan.id, id, plan.tasks)
        .then(async (filed) => {
          if (!currentProject()) return;
          // Marked before the notice, so a second press has nothing to do even if the
          // reader is quick. The host is what *enforces* it: `plan_gate_approve` records
          // the plan's identity and a second approval files nothing, which is the answer
          // when the two presses are in two windows and this set is in neither of them.
          setFiled((current) => new Set(current).add(`${id}:${plan.id}`));
          const where =
            filed.status === "ready_for_agent"
              ? t("specs.readyForAnAgent")
              : t("specs.inBacklogUntilThisSpec");
          pushNotice(
            filed.replayed
              ? // A replay applies no Role (the host's answer is the cards as they stand), and
                // only this window knows it sent any.
                plan.tasks.some((task) => task.roleId)
                ? t("specs.thisPlanWasAlreadyFiled")
                : t("specs.thisPlanWasAlreadyFiled2")
              : filed.created.length === 1
                ? t("specs.oneTaskFiledUnderThis", { where })
                : t("specs.tasksFiledUnderThisSpec", { n: filed.created.length, where }),
          );
          // The Spec is read again rather than the count being incremented here, because
          // the count is the host's answer about the board and this surface has just
          // changed what that answer is.
          adopt(await api.specRead(id), null, mine);
        })
        .catch(failed)
        .finally(finished);
    },
    [adopt, currentProject, detail, failed, finished, pushNotice],
  );

  // A Spec selected in the editor may belong to a different plan. Only a file this
  // campaign wrote supplies an id to the gate, including after switching campaigns.
  const plan = campaign.value;
  const writtenSpec = plan ? written.get(plan.id) ?? null : null;
  async function submitCampaign(action: "write" | "file") {
    if (!plan || busy || !currentProject()) return;
    setBusy(true);
    setCampaignProblem(null);
    try {
      if (action === "write") {
        const spec = await api.unknotCampaignSpec(plan.id);
        if (!currentProject()) return;
        setWritten((previous) => new Map(previous).set(plan.id, spec));
        setSpecs((rows) => [...rows.filter((row) => row.id !== spec.id), spec]);
      } else {
        const tasks = plan.proposed.map(({ title, body }) => ({ title, body }));
        const answer = await api.planGateApprove(plan.plan_id, writtenSpec?.id ?? null, tasks);
        if (!currentProject()) return;
        setFiled((previous) => new Set(previous).add(plan.plan_id));
        pushNotice(answer.replayed ? t("unknot.replayed") : t("unknot.created", { n: answer.created.length }));
      }
    } catch (error) {
      if (currentProject()) setCampaignProblem(describeError(error));
    } finally {
      finished();
    }
  }

  const revalidate = useCallback(() => {
    if (!currentProject() || !detail) return;
    const id = detail.summary.id;
    const mine = reading.current;
    const before = landed.current;
    setBusy(true);
    // It was said about the file as it was read before.
    setRefusal(null);
    void api
      .specRead(id)
      .then((next) => {
        // The whole Spec and not only its findings, which are computed from the questions:
        // findings from now beside questions from the last read draw two moments at once.
        // `adopt` with `null` keeps the reader's unsaved edit, which a check does not touch.
        // An answer drawn since this was sent may have been read after it, and carries
        // findings of its own, so this one is dropped rather than drawn over it.
        if (landed.current !== before) return;
        adopt(next, null, mine);
      })
      .catch(failed)
      .finally(finished);
  }, [adopt, currentProject, detail, failed, finished]);

  const resolve = useCallback(
    (question: api.SpecQuestion, resolution: string, option?: string) => {
      if (!currentProject() || !detail) return;
      const mine = reading.current;
      // As the import sends it: a detail read after the host moved on names another project.
      const listed = specs.find((row) => row.id === detail.summary.id);
      setBusy(true);
      void api
        .questionResolve({
          source: question.source,
          questionRef: question.id,
          ...(inFile(question.source) && { expectedProject: listed?.project_root }),
          shownSha256: detail.summary.hash ?? "",
          ...(option !== undefined && { chosenOption: option }),
          answer: resolution,
        })
        .then(({ spec, reread_problem }) => {
          if (!currentProject()) return;
          // Resolving takes an approval off and never gives one, so the sentence says how
          // many are left and nothing about approval (spec 032, the design's toast corrected).
          pushNotice(resolvedNotice(spec, reread_problem, question.source));
          // The draft is the reader's and a resolution did not touch it, so `null` here
          // means "clear nothing": an answer to a question is not an answer about the
          // text in the box.
          if (spec) adopt(spec, null, mine);
        })
        .catch(failed)
        .finally(finished);
    },
    [adopt, currentProject, detail, failed, finished, pushNotice, specs],
  );

  // Asked again whenever the Spec was read again: an answer or an overturned item changes both.
  const readGrills = useMemo(() => {
    // A feature's is its Clarify's, which needs no Task.
    if (!detail || (detail.task_count === 0 && !detail.summary.speckit)) return null;
    const { id } = detail.summary;
    return () => api.specGrills(id);
  }, [detail]);
  const grills = useHostRead(readGrills);
  // One finished while no Spec was open here was read just now, and the Spec before it.
  const newlyAsked = grills.value?.some((grill) => grill.filed > 0) ?? false;
  useEffect(() => {
    if (newlyAsked) revalidate();
    // Once an answer that says so, and not once a render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newlyAsked, grills.value]);

  // A Grill's or a Clarify's turn ended, among the rest: what it asked is on this Spec or on another.
  useEffect(() => {
    if (!detail || !readGrills) return;
    const stop = api.on("board://handoff", () => {
      const mine = reading.current;
      const before = landed.current;
      // Not `revalidate`: nobody pressed anything, so no control waits and no refusal is cleared.
      void api.specRead(detail.summary.id).then(
        (next) => {
          if (currentProject() && landed.current === before) adopt(next, null, mine);
        },
        // What is drawn is still what was last read, and the next press says what is wrong.
        () => undefined,
      );
    });
    return () => void stop.then((done) => done());
  }, [adopt, currentProject, detail, readGrills]);

  // The rows too: what a Clarify asked is counted on its feature's, whichever Spec is open.
  useEffect(() => {
    const stop = api.on("board://handoff", () => {
      void api.specList().then(
        (found) => { if (currentProject()) setSpecs(found); },
        () => undefined,
      );
    });
    return () => void stop.then((done) => done());
  }, [currentProject]);

  const overturn = useCallback(
    (taskId: string, questionId: string) => {
      if (!currentProject() || !detail) return;
      const mine = reading.current;
      setBusy(true);
      void api
        .grillOverturn(taskId, questionId)
        .then(async () => {
          if (!currentProject()) return;
          pushNotice(t("grill.overturned"));
          adopt(await api.specRead(detail.summary.id), null, mine);
        })
        .catch(failed)
        .finally(finished);
    },
    [adopt, currentProject, detail, failed, finished, pushNotice],
  );

  /** Do something to the selected feature's files, say what it did, and read it again. */
  const withFeature = useCallback(
    (act: (project: string, id: string) => Promise<string>) => {
      if (!currentProject() || !detail) return;
      const { id } = detail.summary;
      // The project of the list it was chosen from, which a detail read after the host moved
      // on would not name.
      const listed = specs.find((row) => row.id === id);
      if (!listed) return;
      const mine = reading.current;
      setBusy(true);
      setRefusal(null);
      void act(listed.project_root, id)
        .then(async (said) => {
          if (!currentProject()) return;
          pushNotice(said);
          adopt(await api.specRead(id), null, mine);
        })
        .catch(failed)
        .finally(finished);
    },
    [adopt, currentProject, detail, failed, finished, pushNotice, specs],
  );

  const importTasks = useCallback(
    () =>
      withFeature(async (project, id) => {
        const did = await api.speckitImport(project, id);
        return [
          did.created === 1 ? t("specs.filed1") : t("specs.filedTasks", { created: did.created }),
          did.already > 0 && t("specs.alreadyOnTheBoard", { already: did.already }),
          did.changed > 0 &&
            t("specs.ofThemChangedInThe", { changed: did.changed }),
          did.done_in_file > 0 && t("specs.alreadyTickedInTheFile", { doneInFile: did.done_in_file }),
          did.not_imported > 0 &&
            t("specs.notImported", { did: did.not_imported === 1 ? "1 line" : t("specs.lines", { notImported: did.not_imported }) }),
        ]
          .filter(Boolean)
          .join(" ");
      }),
    [withFeature],
  );

  const saveTicks = useCallback(
    () =>
      withFeature(async (project, id) => {
        const ticked = await api.speckitSaveTicks(project, id);
        return t("specs.tickedInTasksMd", { ticked: ticked === 1 ? "1 line" : t("specs.lines2", { ticked }) });
      }),
    [withFeature],
  );

  const shownHash = detail?.summary.hash ?? null;
  const saveAnswers = useCallback(
    () =>
      withFeature(async (project, id) => {
        const [mine, before] = [reading.current, landed.current];
        try {
          const saved = await api.clarificationsWrite(project, id, shownHash ?? "");
          return t("specs.savedIntoSpecMd", { saved: saved === 1 ? "1 answer" : t("specs.answers", { saved }) });
        } catch (e) {
          // Beside the answers it left unsaved as well as in the notice, which goes away.
          // Not beside a file read since: the refusal was about the one before it.
          if (currentProject() && reading.current === mine && landed.current === before)
            setRefusal(describeError(e));
          throw e;
        }
      }),
    [currentProject, shownHash, withFeature],
  );

  return {
    campaign: {
      status: status.value,
      selected: campaignId,
      choose: (id) => {
        if (busy || !currentProject()) return;
        setCampaignId(id);
        setCampaignProblem(null);
      },
      plan,
      problem: status.problem ?? campaign.problem ?? campaignProblem,
      written: writtenSpec,
      filed: plan !== null && filed.has(plan.plan_id),
      write: () => void submitCampaign("write"),
      file: () => void submitCampaign("file"),
    },
    specs,
    loaded,
    problem,
    truncated: specs.some((row) => row.listing_truncated),
    selectedId,
    detail,
    draft,
    busy,
    refusal,
    roles,
    select,
    edit,
    save,
    approve,
    approvable,
    notApprovable,
    resolve,
    importTasks,
    saveTicks,
    saveAnswers,
    revalidate,
    grills: grills.value ?? NO_GRILLS,
    grillsProblem: grills.problem,
    overturn,
    fileProposedTasks,
    planWasFiled: (plan: ProposedPlan) =>
      detail !== null && filed.has(`${detail.summary.id}:${plan.id}`),
  };
}

/**
 * The sentence a Resolve ends with: what is left open, or why that could not be read. A
 * spec-kit question is not resolved by it: the answer is held, and open until Save writes it.
 */
export function resolvedNotice(
  spec: api.SpecDetail | null,
  problem: string | null,
  source: api.DecisionSource = "tervin-spec",
): string {
  const did =
    inFile(source)
      ? t("specs.answeredHereAndOpenUntil")
      : t("specs.questionResolved");
  const why = spec?.read_problem ?? problem;
  if (!spec || why) return t("specs.theSpecCouldNotBe", { did, why: why ?? t("specs.noReasonWasGiven") });
  const open = spec.summary.open_questions;
  return open === 0 ? t("specs.nothingIsOpen", { did }) : t("specs.stillOpen", { did, open });
}

/** Whether a source's answers are settled by `spec.md`, which Save writes them into. */
const inFile = (source: api.DecisionSource): boolean =>
  source === "speckit-marker" || source === "clarify";

/** A question answered here whose file does not hold the answer: still open, and Save's to write. */
export const unsavedAnswer = (question: api.SpecQuestion): boolean =>
  question.decision !== null && question.resolution === null;

/** Whether a question has left the list for the Decided section: a spec-kit one does once saved. */
export const isDecided = (question: api.SpecQuestion): boolean =>
  question.decision !== null && (!inFile(question.source) || question.decision.written_to_file);

/** What a decided row says under its question (spec 032). */
export function decidedLine({ source, decision, task_key, asked }: api.DecidedRow): string {
  const at = new Date(decision.decided_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  return [
    t("specs.decidedHereAt", { at, answer: decision.answer }),
    source === "orbit" && decision.foreign_id ? t("specs.recordedByOrbitAs", { foreignId: decision.foreign_id }) : null,
    task_key ? t("specs.on", { taskKey: task_key }) : null,
    decision.unblocks.length > 0 ? t("specs.unblocks", { unblocks: decision.unblocks.join(", ") }) : null,
    asked === false ? t("specs.theFileNoLongerAsks") : null,
  ].filter(Boolean).join(" · ");
}
