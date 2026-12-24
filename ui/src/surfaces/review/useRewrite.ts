import { useMemo, useState } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { useCheckouts } from "./useGitHistory";
import { useHostRead } from "./useHostRead";
import { usePresses } from "./usePresses";

/** Stashes: what each holds, and putting one back (spec 013 US4). */
export function useStashes() {
  const list = useHostRead(api.gitStashList);
  const [open, setOpen] = useState<string | null>(null);
  const [into, setInto] = useState("");
  const shown = useHostRead(useMemo(() => (open ? () => api.gitStashShow(open) : null), [open]));
  const checkouts = useCheckouts();
  const { busy, done, problem, act, asks } = usePresses(list.again);
  const root = into || null;
  const where = checkouts.find((row) => row.id === into)?.label ?? "Your project directory";
  return {
    again: list.again,
    busy,
    done,
    problem: problem ?? list.problem,
    checkouts,
    into,
    onInto: setInto,
    sentence: !list.value ? (list.problem ? null : "Reading the stashes.")
      : list.value.length === 0 ? "There is no stash in this repository."
      : "Stashes belong to the whole repository, whichever checkout they were made in.",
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
          label: "Apply",
          onPress: () => { void act(async () => {
            await api.gitStashApply(root, stash.sha);
            return `Applied to ${where}, and kept.`;
          }); },
        },
        {
          label: "Pop",
          onPress: () => { void act(async () => {
            await api.gitStashPop(root, stash.sha);
            return `Applied to ${where}, and taken off the list. git stash store ${stash.sha} puts it back.`;
          }); },
        },
      ],
      drop: asks(stash.sha, "Drop",
        `This takes “${stash.subject}” off the list without applying it.`,
        async () => {
          await api.gitStashDrop(stash.sha, true);
          return `Dropped. Until git cleans up, git stash store ${stash.sha} puts it back.`;
        }),
    })),
  };
}

const VERBS = [
  { verb: "pick", label: "Pick" },
  { verb: "squash", label: "Squash" },
  { verb: "reword", label: "Reword" },
  { verb: "drop", label: "Drop" },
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
    sentence: !root ? "Choose whose copy of the repo to rebase onto your project directory."
      : !plan ? (base.problem ? null : "Reading the commits.")
      : `${plan.rows.length} ${plan.rows.length === 1 ? "commit" : "commits"} of ${branch}, oldest first, onto ${plan.target_sha.slice(0, 8)}, where your project directory is.`,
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
    cannot: moved ? "This copy of the repo, or your project directory, has moved since these commits were read. Refresh to read them again." : now?.problem ?? null,
    command,
    run: !plan || !root || command === null ? null : asks(`run\u0000${command}`, "Run the rebase",
      `This rewrites ${branch}${dropped.length > 0 ? ` and leaves out ${dropped.join(", ")}` : ""}. Run it when no agent is working in this copy of the repo. git branch <name> ${plan.head_sha.slice(0, 12)} brings back what it replaced.${steps.some((step) => step.verb === "reword") ? " Tervin stores each new message in git first; the command names it by its id." : ""}`,
      async () => {
        const ran = await api.gitRebaseRun(root, steps, command);
        if (ran.stopped !== null) {
          // What is left to settle is a section of Review, drawn with the changes.
          pushNotice(`The rebase stopped partway. Settle it under Conflicts. ${ran.stopped}`);
          showReview("changes");
          return "The rebase stopped partway.";
        }
        return `Rebased. git branch <name> ${ran.before} brings back what it replaced.`;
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
    sentence: !root ? "Choose whose copy of the repo to see the checkpoints of."
      : !list.value ? (list.problem ? null : "Reading the checkpoints.")
      : list.value.length === 0 ? "No checkpoint yet. One is taken before each prompt goes to the agent, and after each command that finishes here."
      : "Taken before each prompt went to the agent and after each command that finished here, newest first. Files git ignores, and repositories cloned inside this one, are not in them, and a restore leaves them alone. Stop the agent before restoring.",
    rows: (list.value ?? []).map((checkpoint) => ({
      sha: checkpoint.sha,
      short: checkpoint.sha.slice(0, 8),
      label: checkpoint.label,
      date: new Date(checkpoint.date).toLocaleString(),
      restore: !root ? null : asks(checkpoint.sha, "Restore",
        "This puts the files in this copy of the repo back as they were here. Commits stay as they are. Tervin first takes a checkpoint of the files as they are now, so nothing is lost.",
        async () => {
          const before = await api.checkpointRestore(root, checkpoint.sha);
          return `Restored. Checkpoint ${before.slice(0, 8)} holds the files as they were, and restoring it puts them back.`;
        }),
    })),
  };
}
