/**
 * @vitest-environment jsdom
 *
 * What "Add an ACP agent" is allowed to say when the agent did not run.
 *
 * The honesty rule, on the one surface that had its own copy of the sentence the rest
 * of the codebase had already stopped saying. `crates/agent-runtime/src/path.rs` splits
 * "could not be found" into three answers on purpose — installed somewhere Tervin's own
 * PATH does not reach, genuinely absent, and *unproven* — and `Located::note` owns the
 * wording so the three cannot drift apart between adapters. This panel discarded that
 * and printed a flat "was not found on PATH. Threads will fail to start until it is."
 *
 * That is wrong in the case the whole module exists for: a `.app` opened from Finder,
 * where `$SHELL` is unset or the login shell overruns the probe budget, produces
 * `available: false` with absence *not* established. Telling the user their binary is
 * missing, and predicting every Thread will fail, is a claim Tervin has not earned —
 * and `registry.rs` already forbids exactly this string on the Rust side.
 *
 * `api.agentsAddAcp` is stood in for because a jsdom process has no Tauri host; the
 * notes it returns are the real ones, composed by `Located::note` and asserted against
 * a real login shell in `path.rs`. What this file asserts is that the panel prints them
 * rather than replacing them with a guess.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/** A discovery in the shape `commands::agents_add_acp` returns. */
function discovery(over: Partial<api.Discovery> = {}): api.Discovery {
  return {
    runtime_id: "acp-gemini",
    display_name: "Gemini",
    available: false,
    presence: { kind: "absent" },
    checked_at: "2026-11-16T09:41:07Z",
    version: null,
    path: null,
    notes: [],
    capabilities: {} as api.Capabilities,
    ...over,
  };
}

beforeEach(() => {
  useWorkspace.setState({ notices: [] });
  vi.spyOn(api, "agentsUnclassified").mockResolvedValue([]);
  vi.spyOn(api, "eventRawPayload").mockResolvedValue(null);
});

afterEach(cleanup);

/** Settings, open on Agents, with a command typed and submitted. */
async function addAgent(command = "gemini --experimental-acp") {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-advanced"));
  fireEvent.click(view.getByTestId("settings-nav-agents"));
  await act(async () => {});

  fireEvent.change(view.getByTestId("add-acp-name"), { target: { value: "Gemini" } });
  fireEvent.change(view.getByTestId("add-acp-command"), { target: { value: command } });
  fireEvent.click(view.getByTestId("add-acp-submit"));
  await waitFor(() => view.getByTestId("add-acp-result"));
  return view.getByTestId("add-acp-result").textContent ?? "";
}

describe("what the panel says about an agent it could not run", () => {
  it("reports_that_tervin_cannot_tell_rather_than_that_the_binary_is_absent", async () => {
    // The login shell would not answer, so absence was never established. This is the
    // population the PATH work was written for: a bundle opened from Finder.
    const note =
      "`gemini` was not found on the PATH Tervin was started with, and your login " +
      "shell's PATH could not be read (`$SHELL` is not set), so Tervin cannot tell " +
      "whether it is installed.";
    vi.spyOn(api, "agentsAddAcp").mockResolvedValue(discovery({ notes: [note] }));

    const result = await addAgent();

    expect(result).toContain("cannot tell");
    // The two claims that are not Tervin's to make here. The first says the binary is
    // absent; the second predicts a failure from it.
    expect(result).not.toContain("not found on PATH.");
    expect(result).not.toContain("Threads will fail to start");
  });

  it("passes_on_a_real_absence_as_an_absence", async () => {
    // The other side of the same rule: when the login shell *did* answer and the
    // binary is on neither PATH, absence is established and saying so is correct.
    // A surface that softened this would be as wrong as one that overstated it.
    const note =
      "`nope` is not installed: it is on neither Tervin's PATH nor your login shell's PATH.";
    vi.spyOn(api, "agentsAddAcp").mockResolvedValue(discovery({ notes: [note] }));

    const result = await addAgent("nope --acp");

    expect(result).toContain("not installed");
    expect(result).toContain("Added.");
  });

  it("says_the_agent_was_added_and_names_the_version_when_it_ran", async () => {
    vi.spyOn(api, "agentsAddAcp").mockResolvedValue(
      discovery({ available: true, version: "0.4.1", path: "/opt/homebrew/bin/gemini" }),
    );

    const result = await addAgent();

    expect(result).toBe("Added Gemini (0.4.1).");
  });

  it("does_not_invent_a_reason_when_discovery_gave_none", async () => {
    // `notes` should always carry one, but an empty list must not become an empty
    // sentence or a fabricated cause — the fallback says only what is known.
    vi.spyOn(api, "agentsAddAcp").mockResolvedValue(discovery({ notes: [] }));

    const result = await addAgent();

    expect(result).toContain("could not confirm");
    expect(result).not.toContain("not found on PATH");
  });
});
