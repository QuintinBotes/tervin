import { useMemo, useState } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { useCheckouts } from "./useGitHistory";
import { useHostRead } from "./useHostRead";
import { usePresses } from "./usePresses";
import { keep, letGo, useTyped } from "./typed";
import { short } from "./usePullRequest";
import { t } from "../../lib/strings";

const commits = (n: number) => `${n} ${n === 1 ? "commit" : "commits"}`;

/**
 * A pull request from any pushed branch (#1016). What Create sends is what is drawn, and the host
 * refuses where that is no longer what it finds. Read when opened, on a choice and on Refresh.
 */
export function useBranchPull() {
  const { root } = useWorkspace((s) => s.reviewAt);
  const showReview = useWorkspace((s) => s.showReview);
  // Null is what the host answers with: the branch the checkout is on, and the default one.
  const [branch, setBranch] = useState<string | null>(null);
  const [base, setBase] = useState<string | null>(null);
  const read = useHostRead(useMemo(() => () => api.gitPullOffer(root, branch, base), [root, branch, base]));
  const { busy, done, problem, act } = usePresses(read.again);

  const view = read.value;
  const from = view?.branch ?? branch;
  const into = view?.base ?? base;
  const bringing = view?.bringing ?? null;
  const existing = view?.existing ?? null;
  // Under the branch it is about: another one's commits are what its own title and text start from.
  const place = `${view?.repo ?? ""}\u0000${from ?? ""}`;
  const typed = useTyped((s) => s.pulls[place]);
  const drawn = { title: typed?.title ?? bringing?.title ?? "", body: typed?.body ?? bringing?.body ?? "" };
  const rows = (view?.pushed ?? []).map((name) => ({ id: name, label: name }));
  const here = view !== null && from !== null && from === view.here;
  const unseen = view !== null && from !== null && view.repo !== null && !view.pushed.includes(from);
  const behind = bringing !== null && bringing.unpushed > 0;

  return {
    again: read.again,
    busy,
    done,
    failure: problem,
    checkouts: useCheckouts(),
    root: root ?? "",
    onRoot: (id: string) => showReview("pull", { root: id || null, path: null }),
    branches: rows,
    from,
    into,
    onFrom: setBranch,
    onInto: setBase,
    problem: read.problem ?? view?.problem ?? null,
    sentence: !view ? (read.problem ? null : t("branchPull.readingThisBranchAndGithub")) : view.cannot,
    existing: existing && {
      title: `#${existing.number} ${existing.title}`,
      line: t("branchPull.thisBranchHasAPull", { state: existing.state, existing: existing.draft ? t("branchPull.draft") : "", base: existing.base }),
      url: existing.url,
    },
    facts: bringing && view ? [
      { name: t("branchPull.repository"), value: `github.com/${view.repo}` },
      { name: t("branchPull.from"), value: t("branchPull.atAsThisCloneLast", { from: from ?? "", head: short(bringing.head) }) },
      { name: t("branchPull.into"), value: into ?? "" },
      { name: t("branchPull.holds"), value: bringing.count === null ? t("branchPull.thisCloneHasNotSeen", { into: into ?? "" })
        : t("branchPull.thatDoesNotHave", { count: commits(bringing.count), into: into ?? "" }) },
    ] : [],
    commits: bringing?.commits ?? [],
    more: bringing?.count && bringing.count > bringing.commits.length ? t("branchPull.olderOnesToo", { n: bringing.count - bringing.commits.length }) : null,
    unpushed: behind ? t("branchPull.onHereAreNotOn", { commits: commits(bringing.unpushed), from: from ?? "", n: bringing.unpushed, push: here ? "" : ` ${t("branchPull.pushThere")}` }) : null,
    /** The way to push, for the one branch Commit and push here is about. */
    onPush: here && (unseen || behind) ? () => showReview("commit", { root, path: null }) : null,
    create: !view?.create || !bringing ? null : {
      title: drawn.title,
      onTitle: (title: string) => keep("pulls", place, { ...typed, title }),
      body: drawn.body,
      onBody: (body: string) => keep("pulls", place, { ...typed, body }),
      command: view.create.command,
      ready: drawn.title.trim() !== "",
      label: busy ? t("branchPull.openingThePullRequest") : t("branchPull.createPullRequest"),
      onPress: () => void act(async () => {
        const made = await api.gitPullCreate(root, view.at, {
          title: drawn.title, body: drawn.body, repo: view.repo!, branch: from!, base: view.create!.base, head: bringing.head,
        });
        if (!made.url) throw new Error(made.problem ?? t("branchPull.ghDidNotSayWhich"));
        letGo("pulls", place);
        return t("branchPull.opened", { url: made.url, made: made.problem ? ` ${made.problem}` : "" });
      }),
    },
  };
}
