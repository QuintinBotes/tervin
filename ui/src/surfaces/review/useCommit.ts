import { useMemo, useState } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { useCheckouts } from "./useGitHistory";
import { useHostRead } from "./useHostRead";
import { short } from "./usePullRequest";
import { usePresses } from "./usePresses";
import { t } from "../../lib/strings";

/**
 * Commit and push, two presses on one checkout (#988). Each sends back exactly what was drawn,
 * and the host refuses where that is no longer what git would do.
 */
export function useCommit() {
  const { root } = useWorkspace((s) => s.reviewAt);
  const showReview = useWorkspace((s) => s.showReview);
  const staged = useHostRead(useMemo(() => () => api.gitCommitOffer(root), [root]));
  const going = useHostRead(useMemo(() => () => api.gitPushOffer(root), [root]));
  const [message, setMessage] = useState("");
  /** What git and the hooks printed on the last press that went through. */
  const [output, setOutput] = useState("");
  const again = () => { staged.again(); going.again(); };
  const { busy, done, problem, act } = usePresses(again);
  const [pressed, setPressed] = useState<"commit" | "push">("commit");

  const view = staged.value;
  const push = going.value;
  const offer = push?.offer ?? null;
  const branch = view?.branch ?? null;
  const author = view?.identity.name ?? view?.identity.email ?? null;
  // A read that failed leaves no value, and nothing to press.
  const files = view?.files ?? [];
  const to = offer ? `${offer.remote}/${offer.branch}` : "";

  function press(which: "commit" | "push", run: () => Promise<{ said: string; output: string }>) {
    setPressed(which);
    setOutput("");
    void act(async () => {
      const ended = await run();
      setOutput(ended.output);
      return ended.said;
    });
  }

  return {
    again,
    busy,
    checkouts: useCheckouts(),
    root: root ?? "",
    onRoot: (id: string) => showReview("commit", { root: id || null, path: null }),
    /** The last press's answer, drawn beside the button it was. */
    answer: { on: pressed, done, problem, output },
    commit: {
      problem: staged.problem,
      sentence: !view ? (staged.problem ? null : t("commit.readingWhatIsStaged"))
        : files.length === 0 ? t("commit.nothingIsStagedAcceptA")
        : t("commit.thisIsWhatTheCommit", { branch: branch ? t("commit.on", { branch }) : t("commit.onNoBranch"), author: author ? t("commit.as", { author }) : "" }),
      candidate: view && files.length > 0 ? { key: view.tree, files, problem: null, range: branch ?? t("commit.noBranch"), again } : null,
      message,
      onMessage: setMessage,
      label: busy && pressed === "commit" ? t("commit.committing") : t("commit.commit"),
      hooks: busy && pressed === "commit" ? t("commit.gitIsRunningWithYour") : null,
      onPress: !view || files.length === 0 ? null : () => press("commit", async () => {
        const { at, branch, head, tree } = view;
        const made = await api.gitCommit(root, at, { branch, head, tree }, message);
        // The message stays: whether it was used is the thing nobody knows.
        if (made.commit === null) throw new Error([made.note, made.output].filter(Boolean).join("\n"));
        setMessage("");
        return { said: t("commit.committedNothingWasPushed", { commit: short(made.commit), made: made.note ? ` ${made.note}` : "" }), output: made.output };
      }),
      ready: message.trim() !== "",
    },
    push: {
      problem: going.problem,
      sentence: !offer ? (going.problem ? null : t("commit.readingWhereThisBranchGoes"))
        : offer.apart
          ? t("commit.isFetchedFromAnotherAddress", { remote: offer.remote, n: offer.count })
        : offer.known === null
          ? t("commit.thisCloneHasNotSeen", { branch: offer.branch, remote: offer.remote, count: count(offer.count) })
          : t("commit.thisAddsToLastSeen", { to, known: short(offer.known), count: count(offer.count) }),
      facts: offer ? [
        { name: t("commit.remote"), value: `${offer.remote} · ${offer.urls.join(", ")}` },
        { name: t("commit.branch"), value: t("commit.at", { branch: offer.branch, head: short(offer.head) }) },
        ...(offer.upstream === null ? [{ name: t("commit.upstream"), value: t("commit.noneYetThePushSets", { to }) }]
          : offer.upstream !== to ? [{ name: t("commit.upstream"), value: t("commit.whichThisDoesNotPush", { upstream: offer.upstream }) }] : []),
      ] : [],
      commits: offer?.commits ?? [],
      more: offer && offer.count > offer.commits.length ? t("commit.olderOnesGoToo", { n: offer.count - offer.commits.length }) : null,
      command: offer && offer.refused === null ? push!.command : null,
      cannot: offer?.refused ?? null,
      label: busy && pressed === "push" ? t("commit.pushing") : t("commit.pushTo", { to }),
      hooks: busy && pressed === "push" ? t("commit.gitIsRunningWithYour2") : null,
      onPress: !offer || offer.refused !== null ? null : () => press("push", async () => {
        const pushed = await api.gitPush(root, push!.at, offer);
        // Neither other ending is a push that happened, so neither is said as one.
        if (pushed.landed !== true) throw new Error([pushed.note, pushed.output].filter(Boolean).join("\n"));
        return { said: t("commit.pushedAtTo", { branch: offer.branch, head: short(offer.head), to, pushed: pushed.note ? ` ${pushed.note}` : "" }), output: pushed.output };
      }),
    },
  };
}

function count(n: number): string {
  return `${n} ${n === 1 ? "commit goes" : "commits go"}.`;
}

/** What a checkout committed since it forked from a branch, a tag or a commit (#988). */
export function useCompare() {
  const { root } = useWorkspace((s) => s.reviewAt);
  const showReview = useWorkspace((s) => s.showReview);
  const branches = useHostRead(api.gitBranches);
  const [typed, setTyped] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const found = useHostRead(useMemo(() => (asked ? () => api.gitCompare(root, asked) : null), [root, asked]));
  const change = found.value;
  const against = asked?.replace(/^refs\/heads\//, "");
  const read = (name: string) => {
    setAsked(name.trim() || null);
    // The same name can be another commit by now.
    if (name.trim() === asked) found.again();
  };
  return {
    again: () => { branches.again(); found.again(); },
    checkouts: useCheckouts(),
    root: root ?? "",
    onRoot: (id: string) => showReview("compare", { root: id || null, path: null }),
    branches: (branches.value ?? []).map((branch) => ({ id: branch.name, label: branch.name })),
    typed,
    onTyped: setTyped,
    onRead: () => read(typed),
    // In full, because a tag of the same name would be read before the branch.
    onBranch: (name: string) => { setTyped(name); read(`refs/heads/${name}`); },
    problem: found.problem,
    sentence: !asked ? t("commit.chooseABranchOrType")
      : !change ? (found.problem ? null : t("commit.readingWhatChangedSince", { against: against ?? "" }))
      : change.files.length === 0 ? t("commit.noFileCommittedHereDiffers", { against: against ?? "" })
      : t("commit.whatWasCommittedHereSince", { against: against ?? "", base: short(change.base) }),
    candidate: change && change.files.length > 0
      ? { key: `${change.base}..${change.head}`, files: change.files, problem: null, range: `${short(change.base)}..${short(change.head)}`, again: found.again }
      : null,
  };
}
