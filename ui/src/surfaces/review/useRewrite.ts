import { useMemo, useState } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { useCheckouts } from "./useGitHistory";
import { useHostRead } from "./useHostRead";
import { usePresses } from "./usePresses";
import { t } from "../../lib/strings";

/** Stashes: what each holds, and putting one back (spec 013 US4). */
export function useStashes() {
  const list = useHostRead(api.gitStashList);
  const [open, setOpen] = useState<string | null>(null);
  const [into, setInto] = useState("");
  const shown = useHostRead(useMemo(() => (open ? () => api.gitStashShow(open) : null), [open]));
  const checkouts = useCheckouts();
  const { busy, done, problem, act, asks } = usePresses(list.again);
  const root = into || null;
  const where = checkouts.find((row) => row.id === into)?.label ?? t("rewrite.yourProjectDirectory");
  return {
    again: list.again,
    busy,
    done,
    problem: problem ?? list.problem,
    checkouts,
    into,
    onInto: setInto,
    sentence: !list.value ? (list.problem ? null : t("rewrite.readingTheStashes"))
      : list.value.length === 0 ? t("rewrite.thereIsNoStashIn")
      : t("rewrite.stashesBelongToTheWhole"),
    rows: (list.value ?? []).map((stash) => ({
      sha: stash.sha,
      subject: stash.subject,
      date: new Date(stash.date).toLocaleString(),
      open: stash.sha === open,
      onOpen: () => setOpen(stash.sha === open ? null : stash.sha),
      files: stash.sha === open ? shown.value ?? [] : [],
      fileProblem: stash.sha === open ? shown.problem : null,
      actions: [
        {
          label: t("rewrite.apply"),
          onPress: () => { void act(async () => {
            await api.gitStashApply(root, stash.sha);
            return t("rewrite.appliedToAndKept", { where });
          }); },
        },
        {
          label: t("rewrite.pop"),
          onPress: () => { void act(async () => {
            await api.gitStashPop(root, stash.sha);
            return t("rewrite.appliedToAndTakenOff", { where, sha: stash.sha });
          }); },
        },
      ],
      drop: asks(stash.sha, t("rewrite.drop"),
        t("rewrite.thisTakesOffTheList", { subject: stash.subject }),
        async () => {
          await api.gitStashDrop(stash.sha, true);
          return t("rewrite.droppedUntilGitCleansUp", { sha: stash.sha });
        }),
    })),
  };
}

const VERBS = [
  { verb: "pick", get label() { return t("rewrite.pick"); } },
  { verb: "squash", get label() { return t("rewrite.squash"); } },
  { verb: "reword", get label() { return t("rewrite.reword"); } },
  { verb: "drop", get label() { return t("rewrite.drop2"); } },
] as const;

/** Rebase: one agent's branch onto the project, a choice per commit (spec 013 US4). */
export function useRebase() {
  const { root } = useWorkspace((s) => s.reviewAt);
  const showReview = useWorkspace((s) => s.showReview);
  const pushNotice = useWorkspace((s) => s.pushNotice);
  const checkouts = useCheckouts().filter((row) => row.id !== "");
  // The commits as first read, which choices are made on, and what those choices come to.
  const base = useHostRead(useMemo(() => (root ? () => api.gitRebasePlan(root, null) : null), [root]));
  const [choices, setChoices] = useState<{ on: api.RebasePlan; steps: api.RebaseStep[] } | null>(null);
  const [draft, setDraft] = useState<{ sha: string; message: string } | null>(null);
  const plan = base.value;
  // Choices made on a plan that has since been read again are not about these commits.
  const chosen = choices !== null && choices.on === plan ? choices.steps : null;
  const preview = useHostRead(useMemo(
    () => (root && chosen ? () => api.gitRebasePlan(root, chosen) : null), [root, chosen]));
  const steps: api.RebaseStep[] = chosen
    ?? (plan?.rows ?? []).map((row) => ({ sha: row.sha, verb: "pick", message: row.message }));
  const now = chosen ? preview.value : plan;
  // What a choice came to can be about another branch by then, and what is drawn is not.
  const moved = plan !== null && now !== null
    && (now.branch !== plan.branch || now.head_sha !== plan.head_sha || now.target_sha !== plan.target_sha);
  const command = moved ? null : now?.command_line ?? null;

  function choose(sha: string, change: Partial<api.RebaseStep>) {
    if (!plan) return;
    setChoices({ on: plan, steps: steps.map((step) => (step.sha === sha ? { ...step, ...change } : step)) });
  }

  const { busy, done, problem, asks } = usePresses(base.again);
  const dropped = (plan?.rows ?? []).filter((_, i) => steps[i]!.verb === "drop").map((row) => `“${row.subject}”`);
  const branch = plan?.branch.replace("refs/heads/", "") ?? "";

  return {
    again: base.again,
    busy,
    done,
    problem: problem ?? base.problem ?? preview.problem,
    checkouts,
    root: root ?? "",
    onRoot: (id: string) => showReview("rebase", { root: id, path: null }),
    sentence: !root ? t("rewrite.chooseWhoseCopyOfThe")
      : !plan ? (base.problem ? null : t("rewrite.readingTheCommits"))
      : t("rewrite.commitsOfOldestFirstOnto", { n: plan.rows.length, branch, target: plan.target_sha.slice(0, 8) }),
    rows: (plan?.rows ?? []).map((row, i) => ({
      sha: row.sha,
      short: row.sha.slice(0, 8),
      subject: row.subject,
      verbs: VERBS.map(({ verb, label }) => ({
        label,
        chosen: steps[i]!.verb === verb,
        onPress: () => choose(row.sha, { verb }),
      })),
      message: steps[i]!.verb !== "reword" ? null : {
        text: draft?.sha === row.sha ? draft.message : steps[i]!.message,
        onText: (message: string) => setDraft({ sha: row.sha, message }),
        // Taken when the box is left: each one is a question for the host.
        onLeave: () => {
          if (draft?.sha !== row.sha) return;
          choose(row.sha, { message: draft.message });
          setDraft(null);
        },
      },
    })),
    cannot: moved ? t("rewrite.thisCopyOfTheRepo") : now?.problem ?? null,
    command,
    run: !plan || !root || command === null ? null : asks(`run\u0000${command}`, t("rewrite.runTheRebase"),
      t("rewrite.thisRewritesRunItWhen", { branch, dropped: dropped.length > 0 ? ` ${t("rewrite.andLeavesOut", { dropped: dropped.join(", ") })}` : "", headSha: plan.head_sha.slice(0, 12), steps: steps.some((step) => step.verb === "reword") ? ` ${t("rewrite.tervinStoresEachNewMessage")}` : "" }),
      async () => {
        const ran = await api.gitRebaseRun(root, steps, command);
        if (ran.stopped !== null) {
          // What is left to settle is a section of Review, drawn with the changes.
          pushNotice(t("rewrite.theRebaseStoppedPartwaySettle", { stopped: ran.stopped }));
          showReview("changes");
          return t("rewrite.theRebaseStoppedPartway");
        }
        return t("rewrite.rebasedGitBranchNameBrings", { before: ran.before });
      }),
  };
}

/** Checkpoints: one agent's copy of the repo as it was before each prompt and after each command, and putting it back (spec 017). */
export function useCheckpoints() {
  const { root } = useWorkspace((s) => s.reviewAt);
  const showReview = useWorkspace((s) => s.showReview);
  const list = useHostRead(useMemo(() => (root ? () => api.checkpointList(root) : null), [root]));
  const { busy, done, problem, asks } = usePresses(list.again);
  return {
    again: list.again,
    busy,
    done,
    problem: problem ?? list.problem,
    checkouts: useCheckouts().filter((row) => row.id !== ""),
    root: root ?? "",
    onRoot: (id: string) => showReview("checkpoints", { root: id, path: null }),
    sentence: !root ? t("rewrite.chooseWhoseCopyOfThe2")
      : !list.value ? (list.problem ? null : t("rewrite.readingTheCheckpoints"))
      : list.value.length === 0 ? t("rewrite.noCheckpointYetOneIs")
      : t("rewrite.takenBeforeEachPromptWent"),
    rows: (list.value ?? []).map((checkpoint) => ({
      sha: checkpoint.sha,
      short: checkpoint.sha.slice(0, 8),
      label: checkpoint.label,
      date: new Date(checkpoint.date).toLocaleString(),
      restore: !root ? null : asks(checkpoint.sha, t("rewrite.restore"),
        t("rewrite.thisPutsTheFilesIn"),
        async () => {
          const before = await api.checkpointRestore(root, checkpoint.sha);
          return t("rewrite.restoredCheckpointHoldsTheFiles", { before: before.slice(0, 8) });
        }),
    })),
  };
}
