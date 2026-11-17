/**
 * @vitest-environment jsdom
 *
 * The default agent and model chip: what a launch will use, and what it refuses to guess.
 *
 * The chip is not a report of anything running. It answers the question a person has
 * before pressing anything, which is what the next launch will be, so the claims here are
 * about the profile the workspace has selected and about the two absences beside it: no
 * profile at all, and a profile that names no model.
 *
 * The second is the honesty claim. A profile with no `model` leaves the choice to the
 * runtime's own default, and Tervin does not know what that is until a session reports one.
 * A model name drawn here from anywhere else would be the bar claiming to know something a
 * launch has not decided yet.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type * as api from "../../lib/api";
import { keymapFor } from "../../lib/keymap";
import { useWorkspace } from "../../lib/store";
import { DefaultAgentChip } from "./DefaultAgentChip";

function profile(over: Partial<api.AgentProfile> = {}): api.AgentProfile {
  return {
    id: "p1",
    name: "Work account",
    runtime_id: "claude-code",
    binary: "claude",
    args: [],
    env: {},
    model: null,
    permission_mode: null,
    badge: null,
    sensitive: false,
    ...over,
  };
}

/** The workspace's agents, with the profiles the test is about. */
function configured(
  profiles: api.AgentProfile[],
  activeProfileId: string | null,
  model_selection: Record<string, api.CapabilityLevel> = {},
): void {
  useWorkspace.setState({
    agents: { profiles, profiles_path: "/Users/dev/.tervin/agents.toml", tiers: {}, model_selection } as never,
    activeProfileId,
  });
}

const ACP_REASON = "The model is chosen by the agent's own configuration. ACP has no model selector.";

function chip() {
  const view = render(<DefaultAgentChip keymap={keymapFor({}, [])} />);
  return { view, el: view.getByTestId("default-agent-chip") };
}

beforeEach(() => {
  useWorkspace.setState({ agents: null, activeProfileId: null, profileMenuOpen: false });
});

afterEach(() => cleanup());

describe("what the chip names", () => {
  it("names_the_runtime_and_the_profile_a_launch_would_use", () => {
    configured([profile()], "p1");

    const { el } = chip();
    // The adapter's own id and not a prettier name: there is no table of prettier names in
    // this tree, and inventing one would be a second vocabulary for the same thing.
    expect(el.textContent).toContain("claude-code");
    expect(el.textContent).toContain("Work account");
  });

  it("names_the_model_where_the_profile_names_one", () => {
    configured([profile({ model: "claude-opus-4-5" })], "p1");

    expect(chip().el.textContent).toContain("claude-opus-4-5");
  });

  it("omits_the_model_for_a_runtime_that_declared_it_cannot_choose_one", () => {
    configured([profile({ runtime_id: "gemini-acp", model: "opus" })], "p1", {
      "gemini-acp": { level: "unsupported", reason: ACP_REASON },
    });

    const { view, el } = chip();
    // The ACP adapter reads no model, so drawing the profile's would name one nothing sends.
    expect(view.queryByTestId("default-agent-model")).toBeNull();
    expect(el.textContent).toContain("gemini-acp");
    expect(el.textContent).toContain("Work account");
    expect(el.getAttribute("title")?.endsWith(ACP_REASON)).toBe(true);
  });

  it("draws_the_model_for_a_runtime_whose_model_selection_is_partial", () => {
    // Partial is a choice with a note, not a refusal.
    configured([profile({ model: "opus" })], "p1", {
      "claude-code": { level: "partial", note: "Some models are refused by this account." },
    });

    expect(chip().view.getByTestId("default-agent-model").textContent).toBe("opus");
  });

  it("decides_from_the_overview_while_discovery_has_not_arrived", () => {
    configured([profile({ runtime_id: "gemini-acp", model: "opus" })], "p1", {
      "gemini-acp": { level: "unsupported", reason: ACP_REASON },
    });
    useWorkspace.setState({ agentsDiscovery: null });

    expect(chip().view.queryByTestId("default-agent-model")).toBeNull();
  });

  it("draws_the_model_for_a_runtime_the_overview_does_not_name", () => {
    // A profile pointing at an adapter that is not registered: no declaration is no refusal.
    configured([profile({ runtime_id: "unregistered", model: "opus" })], "p1", {
      "gemini-acp": { level: "unsupported", reason: ACP_REASON },
    });

    expect(chip().view.getByTestId("default-agent-model").textContent).toBe("opus");
  });

  it("draws_no_model_at_all_for_a_profile_that_names_none", () => {
    configured([profile()], "p1");

    const { el } = chip();
    // Not "default", not the runtime's name again, and not a model read from somewhere
    // else: the launch has not decided, and the chip says only what it knows.
    expect(el.textContent).toBe("claude-codeWork account");
  });

  it("says_there_is_no_agent_profile_rather_than_no_agent", () => {
    // There may well be agents on this machine. What is absent is a profile saying which
    // one a launch should use, and Settings is where one is written.
    const { el } = chip();
    expect(el.textContent).toBe("No agent profile");
  });
});

describe("the picker under it", () => {
  it("opens_the_profile_menu_the_chord_and_the_palette_already_reach", () => {
    configured([profile()], "p1");
    const { view, el } = chip();

    expect(view.queryByTestId("agent-profile-menu")).toBeNull();
    fireEvent.click(el);

    // The open state lives in the store rather than in this component, because ⇧⌘P opens
    // it too and `runAction` has only the store to reach.
    expect(useWorkspace.getState().profileMenuOpen).toBe(true);
    expect(view.getByTestId("agent-profile-menu")).toBeTruthy();
  });

  it("keeps_a_duplicate_id_visible_and_refuses_it_with_the_word_beside_it", () => {
    // `agents.toml` can hold two profiles under one id, and every lookup takes the first
    // match. Hiding the second would leave nothing on screen saying the file has two.
    configured([profile(), profile({ name: "Personal account" })], "p1");
    const { view, el } = chip();
    fireEvent.click(el);

    const menu = view.getByTestId("agent-profile-menu");
    expect(menu.textContent).toContain("Personal account");
    expect(menu.textContent).toContain("duplicate id");
  });
});
