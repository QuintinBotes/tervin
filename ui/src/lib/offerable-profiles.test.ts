/**
 * What the composer and the top bar may offer, and the state in which they must say
 * nothing at all.
 *
 * **This exists because the window contradicted itself.** On a fresh Linux install with no
 * agent on the machine, the top bar read `claude-code | Claude Code`, the composer offered
 * a Claude Code dropdown and a Start Thread button, and the status rail underneath said
 * "`claude` is not installed: it is on neither Tervin's PATH nor your login shell's PATH."
 * Both halves were drawn from the same store at the same moment. The confident one was on
 * top.
 *
 * The cause is that a profile and a runtime are different facts. `agents.toml` is written
 * at first run and read back whatever the machine holds, so the profile exists on a machine
 * where the binary never did.
 */
import { describe, expect, it } from "vitest";

import { noRuntimeIsInstalled, offerableProfiles } from "./store";
import type * as api from "./api";

// Taken from the function rather than imported: `WorkspaceState` is deliberately not
// exported, and widening a module's surface to type a test is the wrong way round.
type State = Parameters<typeof offerableProfiles>[0];

const claude = { id: "default", runtime_id: "claude-code" } as unknown as api.AgentProfile;
const acp = { id: "gemini", runtime_id: "acp" } as unknown as api.AgentProfile;

/** Only the two fields these selectors read; everything else would be noise. */
function state(
  profiles: api.AgentProfile[],
  discovered: { runtime_id: string; available: boolean }[] | null,
): State {
  return {
    agents: { profiles } as unknown as api.AgentsOverview,
    agentsDiscovery:
      discovered === null
        ? null
        : ({ discovered, import_candidates: [] } as unknown as api.AgentsDiscovery),
  } as unknown as State;
}

describe("what may be offered as a runtime to start", () => {
  it("a_runtime_observed_missing_is_not_offered", () => {
    // The reported bug, as a claim: `claude` is not on the machine, so nothing may draw
    // a Claude Code row, however the profile got into `agents.toml`.
    const s = state([claude], [{ runtime_id: "claude-code", available: false }]);
    expect(offerableProfiles(s)).toEqual([]);
    expect(noRuntimeIsInstalled(s)).toBe(true);
  });

  it("nothing_is_withheld_before_discovery_has_answered", () => {
    // The middle state, and the reason this is not a filter on a boolean. The composer
    // draws before any probe by design, and `agentsDiscovery` stays null if the probe
    // never runs at all. Withholding here would report a missing binary nobody looked for
    // — the same mistake in the other direction.
    const s = state([claude], null);
    expect(offerableProfiles(s)).toEqual([claude]);
    expect(noRuntimeIsInstalled(s)).toBe(false);
  });

  it("an_installed_runtime_is_offered_and_a_missing_one_beside_it_is_not", () => {
    const s = state(
      [claude, acp],
      [
        { runtime_id: "claude-code", available: false },
        { runtime_id: "acp", available: true },
      ],
    );
    expect(offerableProfiles(s)).toEqual([acp]);
    // Something is installed, so this is not the empty machine.
    expect(noRuntimeIsInstalled(s)).toBe(false);
  });

  it("a_profile_naming_a_runtime_discovery_never_mentioned_is_not_offered", () => {
    // A profile written by hand, or by another machine, pointing at an adapter this build
    // does not register. Discovery has answered and did not name it, which is an
    // observation that it is not there — not a gap to fill with optimism.
    const s = state([claude], [{ runtime_id: "acp", available: true }]);
    expect(offerableProfiles(s)).toEqual([]);
  });

  it("having_no_profiles_at_all_is_not_reported_as_nothing_installed_until_asked", () => {
    // Two different emptinesses. Before the probe, an empty `agents.toml` says nothing
    // about the machine; after it, it does.
    expect(noRuntimeIsInstalled(state([], null))).toBe(false);
    expect(noRuntimeIsInstalled(state([], []))).toBe(true);
  });
});
