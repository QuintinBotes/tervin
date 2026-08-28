/**
 * Whether a runtime is there, and the state in which Tervin must not answer.
 *
 * **This exists because the window contradicted itself.** On a fresh install with no agent
 * on the machine, the top bar read `claude-code | Claude Code`, the composer drew a Claude
 * Code dropdown and a Start Thread button, and the status rail underneath said "`claude` is
 * not installed: it is on neither Tervin's PATH nor your login shell's PATH." Both halves
 * came from this store in the same render, and the confident one was on top.
 *
 * The cause: a profile is a line in `agents.toml` and a runtime is a binary on disk.
 * `agents.toml` is written at first run whatever the machine holds, so the profile existed
 * where the binary never did — and one got *selected* for the user.
 *
 * **The first fix was wrong and is worth recording.** It filtered such profiles out of the
 * picker entirely, which `failure-modes.e2e.ts` rejects for a reason that survives:
 * registering an agent before installing it is reasonable, and a configured row that
 * silently vanishes is worse than one that says what is missing. So nothing is hidden. What
 * changed is that a *default* naming an absent runtime is dropped rather than presented as
 * in use.
 */
import { describe, expect, it } from "vitest";

import { runtimeIsInstalled } from "./store";
import type * as api from "./api";

/** Only the field this predicate reads. */
function discovery(
  found: { runtime_id: string; available: boolean }[],
): api.AgentsDiscovery {
  return { discovered: found, import_candidates: [] } as unknown as api.AgentsDiscovery;
}

describe("whether a runtime has been observed present", () => {
  it("a_runtime_discovery_named_available_is_installed", () => {
    expect(runtimeIsInstalled(discovery([{ runtime_id: "acp", available: true }]), "acp")).toBe(
      true,
    );
  });

  it("a_runtime_discovery_probed_and_did_not_find_is_not_installed", () => {
    // The reported bug, as a claim.
    expect(
      runtimeIsInstalled(discovery([{ runtime_id: "claude-code", available: false }]), "claude-code"),
    ).toBe(false);
  });

  it("a_runtime_discovery_never_mentioned_is_not_installed_once_it_has_answered", () => {
    // A profile written by hand, or by another machine, naming an adapter this build does
    // not register. Discovery answered and did not name it, which is an observation.
    expect(runtimeIsInstalled(discovery([{ runtime_id: "acp", available: true }]), "codex")).toBe(
      false,
    );
  });

  it("nothing_is_claimed_before_discovery_has_answered", () => {
    // The middle state, and the whole reason this is a function rather than a boolean on
    // the profile. `agentsDiscovery` is null until the probe answers and *stays* null if it
    // never runs — the composer draws before any probe by design. Answering false here
    // would report a missing binary nobody looked for, which is the same mistake as the
    // bug, pointing the other way.
    expect(runtimeIsInstalled(null, "claude-code")).toBe(true);
  });

  it("an_empty_answer_is_an_answer", () => {
    // Probed, found nothing. Distinct from not having probed, and they must not agree.
    expect(runtimeIsInstalled(discovery([]), "claude-code")).toBe(false);
  });
});
