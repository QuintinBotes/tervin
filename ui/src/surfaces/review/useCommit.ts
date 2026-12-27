import { useMemo, useState } from "react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { useCheckouts } from "./useGitHistory";
import { useHostRead } from "./useHostRead";
import { short } from "./usePullRequest";
import { usePresses } from "./usePresses";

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
      sentence: !view ? (staged.problem ? null : "Reading what is staged.")
        : files.length === 0 ? "Nothing is staged. Accept a file or a hunk under Changes, or use git add in a pane: a file git does not track yet can only be added there."
        : `This is what the commit takes${branch ? `, on ${branch}` : ", on no branch"}${author ? `, as ${author}` : ""}. Changes that are not staged stay as they are.`,
      candidate: view && files.length > 0 ? { key: view.tree, files, problem: null, range: branch ?? "no branch", again } : null,
      message,
      onMessage: setMessage,
      label: busy && pressed === "commit" ? "Committing" : "Commit",
      hooks: busy && pressed === "commit" ? "git is running, with your own hooks and signing. Tervin stops it after 10 minutes." : null,
      onPress: !view || files.length === 0 ? null : () => press("commit", async () => {
        const { at, branch, head, tree } = view;
        const made = await api.gitCommit(root, at, { branch, head, tree }, message);
        // The message stays: whether it was used is the thing nobody knows.
        if (made.commit === null) throw new Error([made.note, made.output].filter(Boolean).join("\n"));
        setMessage("");
        return { said: `Committed ${short(made.commit)}. Nothing was pushed.${made.note ? ` ${made.note}` : ""}`, output: made.output };
      }),
      ready: message.trim() !== "",
    },
    push: {
      problem: going.problem,
      sentence: !offer ? (going.problem ? null : "Reading where this branch goes.")
        : offer.apart
          ? `${offer.remote} is fetched from another address than this goes to, so this clone cannot say what is there. ${offer.count} ${offer.count === 1 ? "commit" : "commits"} here ${offer.count === 1 ? "is" : "are"} not on the one it fetches.`
        : offer.known === null
          ? `This clone has not seen ${offer.branch} on ${offer.remote}, so the push creates it unless it is there by now. ${count(offer.count)}`
          : `This adds to ${to}, last seen at ${short(offer.known)}. ${count(offer.count)}`,
      facts: offer ? [
        { name: "Remote", value: `${offer.remote} · ${offer.urls.join(", ")}` },
        { name: "Branch", value: `${offer.branch} at ${short(offer.head)}` },
        ...(offer.upstream === null ? [{ name: "Upstream", value: `none yet; the push sets it to ${to}` }]
          : offer.upstream !== to ? [{ name: "Upstream", value: `${offer.upstream}, which this does not push to` }] : []),
      ] : [],
      commits: offer?.commits ?? [],
      more: offer && offer.count > offer.commits.length ? `${offer.count - offer.commits.length} older ones go too.` : null,
      command: offer && offer.refused === null ? push!.command : null,
      cannot: offer?.refused ?? null,
      label: busy && pressed === "push" ? "Pushing" : `Push to ${to}`,
      hooks: busy && pressed === "push" ? "git is running, with your own hooks. Tervin stops it after 10 minutes." : null,
      onPress: !offer || offer.refused !== null ? null : () => press("push", async () => {
        const pushed = await api.gitPush(root, push!.at, offer);
        // Neither other ending is a push that happened, so neither is said as one.
        if (pushed.landed !== true) throw new Error([pushed.note, pushed.output].filter(Boolean).join("\n"));
        return { said: `Pushed ${offer.branch} at ${short(offer.head)} to ${to}.${pushed.note ? ` ${pushed.note}` : ""}`, output: pushed.output };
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
    sentence: !asked ? "Choose a branch, or type a branch, a tag or a commit."
      : !change ? (found.problem ? null : `Reading what changed since ${against}.`)
      : change.files.length === 0 ? `No file committed here differs from where it left ${against}.`
      : `What was committed here since it left ${against}, at ${short(change.base)}. Uncommitted work is not in it.`,
    candidate: change && change.files.length > 0
      ? { key: `${change.base}..${change.head}`, files: change.files, problem: null, range: `${short(change.base)}..${short(change.head)}`, again: found.again }
      : null,
  };
}
