import { useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

const short = (sha: string | null) => sha?.slice(0, 8) ?? t("reach.anUnnamedCommit");

/**
 * "Check what this change reaches": one press asks Proofmesh about the checkout on screen
 * (#340). Every line is drawn as Proofmesh's, with the snapshot and commit it read, and an
 * answer is shown only under the checkout and project that asked for it.
 */
export function useReach(root: string | null) {
  const here = useWorkspace((s) => `${s.projectSwitches}\u0000${s.environment?.project_root ?? ""}\u0000${root ?? ""}`);
  const [answer, setAnswer] = useState<{ here: string; value: api.ProofmeshReach | null; problem: string | null } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  // Only the latest press is drawn: an earlier one answering late is about older commits.
  const latest = useRef(0);
  const current = answer?.here === here ? answer : null;
  const reach = current?.value ?? null;

  function press() {
    if (root === null || asking === here) return;
    const asked = here;
    const mine = ++latest.current;
    setAsking(asked);
    api.proofmeshReach(root || null).then(
      (value) => { if (mine === latest.current) setAnswer({ here: asked, value, problem: null }); },
      (error: unknown) => {
        if (mine === latest.current) setAnswer({ here: asked, value: null, problem: describeError(error) });
      },
    ).finally(() => { if (mine === latest.current) setAsking(null); });
  }

  /** Review was read again: what was drawn may be about commits that have moved. */
  function clear() {
    latest.current += 1;
    setAnswer(null);
    setAsking(null);
  }

  const banner = !reach ? null
    : t("reach.dependentsAreNeitherChangedNor", { n: reach.neither_count, total: reach.dependents, m: reach.changed_symbols, snapshot: reach.snapshot ?? t("reach.unnamed"), commit: short(reach.commit) });
  return {
    offered: root !== null,
    label: asking === here ? t("reach.askingProofmesh") : t("reach.checkWhatThisChangeReaches"),
    busy: asking === here,
    onPress: press,
    clear,
    problem: current?.problem ? t("reach.proofmeshCouldNotAnswer", { problem: current.problem }) : null,
    banner,
    range: reach ? t("reach.commits", { base: short(reach.base), head: short(reach.head) }) : null,
    uncommitted: reach?.uncommitted
      ? t("reach.uncommittedWorkHereIsNot")
      : null,
    rows: (reach?.neither ?? []).map((row) => ({
      key: `${row.path}:${row.line}:${row.on_path}:${row.on_line}:${row.name}`,
      where: `${row.path}:${row.line}`,
      text: t("reach.whichChangedNeitherChangedNor", { name: row.name, relation: row.relation, onName: row.on_name, onPath: row.on_path, onLine: row.on_line, basis: row.basis }),
    })),
    more: reach && reach.neither_count > reach.neither.length
      ? t("reach.moreNotListed", { n: reach.neither_count - reach.neither.length }) : null,
    tests: !reach ? null
      : reach.tests.length === 0 ? t("reach.proofmeshFoundNoTestThat")
      : t("reach.testsThatReachThisChange", { tests: reach.tests.join(", ") }),
    testsIncomplete: reach && reach.tests_incomplete.length > 0
      ? t("reach.theListMayMissTests", { testsIncomplete: reach.tests_incomplete.join("; ") }) : null,
    limitations: reach?.limitations ?? [],
  };
}
