import { useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";

const short = (sha: string | null) => sha?.slice(0, 8) ?? "an unnamed commit";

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
    : `${reach.neither_count === 1 ? "1 dependent is" : `${reach.neither_count} dependents are`} neither changed nor tested, `
      + `of ${reach.dependents} that ${reach.changed_symbols === 1 ? "the 1 changed symbol has" : `the ${reach.changed_symbols} changed symbols have`}, `
      + `per Proofmesh at snapshot ${reach.snapshot ?? "unnamed"} (${short(reach.commit)}).`;
  return {
    offered: root !== null,
    label: asking === here ? "Asking Proofmesh…" : "Check what this change reaches (Proofmesh)",
    busy: asking === here,
    onPress: press,
    clear,
    problem: current?.problem ? `Proofmesh could not answer: ${current.problem}` : null,
    banner,
    range: reach ? `Commits ${short(reach.base)}..${short(reach.head)}.` : null,
    uncommitted: reach?.uncommitted
      ? "Uncommitted work here is not covered: Proofmesh reads commits, so it is checked once the agent commits."
      : null,
    rows: (reach?.neither ?? []).map((row) => ({
      key: `${row.path}:${row.line}:${row.on_path}:${row.on_line}:${row.name}`,
      where: `${row.path}:${row.line}`,
      text: `${row.name} ${row.relation} ${row.on_name} (${row.on_path}:${row.on_line}), which changed; neither changed nor tested. Basis: ${row.basis}.`,
    })),
    more: reach && reach.neither_count > reach.neither.length
      ? `${reach.neither_count - reach.neither.length} more not listed.` : null,
    tests: !reach ? null
      : reach.tests.length === 0 ? "Proofmesh found no test that reaches this change."
      : `Tests that reach this change, per Proofmesh: ${reach.tests.join(", ")}.`,
    testsIncomplete: reach && reach.tests_incomplete.length > 0
      ? `The list may miss tests: ${reach.tests_incomplete.join("; ")}` : null,
    limitations: reach?.limitations ?? [],
  };
}
