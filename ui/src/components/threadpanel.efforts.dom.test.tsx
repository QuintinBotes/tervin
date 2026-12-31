/**
 * @vitest-environment jsdom
 *
 * A model's efforts travel with the model.
 *
 * Codex's catalogue publishes `supported_reasoning_levels` per model, and the sets
 * genuinely disagree: on the binary installed here `gpt-5.6-luna` accepts `max` and
 * `gpt-5.5` does not. One runtime-wide list cannot describe that, which is why the
 * adapter's `LaunchOptions.efforts` is empty for Codex and each model row carries its
 * own. The fixtures below are that catalogue's shape, with the labels and the notes the
 * adapter builds from it.
 *
 * The defect this file stands against is narrow and was real: the adapter answered the
 * "no one list" problem by publishing no efforts at all, so a Codex Thread could not be
 * given a reasoning effort from the composer. An empty list is the honest answer only
 * where nothing is known, and here the answer was in the JSON beside the model names.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

/** One reasoning level, as `codex debug models --bundled` describes it. */
const level = (value: string, label: string, note: string): api.LaunchChoice => ({
  value,
  label,
  note,
});

/** The empty row every per-model list opens on: "override nothing", named not chosen. */
const modelDefault = (named: string): api.LaunchChoice => ({
  value: "",
  label: "Model default",
  note: `Nothing is overridden. Codex's catalogue names ${named} as this model's default.`,
});

const LOW = level("low", "Low", "Fast responses with lighter reasoning");
const MEDIUM = level("medium", "Medium", "Balances speed and reasoning depth for everyday tasks");
const HIGH = level("high", "High", "Greater reasoning depth for complex problems");
const XHIGH = level("xhigh", "Xhigh", "Extra high reasoning depth for complex problems");
const MAX = level("max", "Max", "Maximum reasoning depth for the hardest problems");

/** Two of the models the installed binary lists, with the levels it lists for each. */
const LUNA: api.LaunchChoice = {
  value: "gpt-5.6-luna",
  label: "GPT-5.6-Luna",
  note: "Everyday work.",
  efforts: [modelDefault("medium"), LOW, MEDIUM, HIGH, XHIGH, MAX],
};
const OLDER: api.LaunchChoice = {
  value: "gpt-5.5",
  label: "GPT-5.5",
  note: "The generation before it.",
  // No `max`. This is the whole reason efforts cannot be a runtime-wide list.
  efforts: [modelDefault("medium"), LOW, MEDIUM, HIGH, XHIGH],
};

/** The "Profile default" row, which names no model and so can name no effort set. */
const PROFILE_DEFAULT: api.LaunchChoice = {
  value: "",
  label: "Profile default",
  note: "Whatever the profile or the CLI's own configuration selects.",
};

function withCodex(models: api.LaunchChoice[]) {
  useWorkspace.setState({
    agents: {
      profiles: [
        {
          id: "p_codex",
          name: "Codex",
          runtime_id: "codex",
          binary: "codex",
          args: [],
          env: {},
          model: null,
          permission_mode: null,
          badge: null,
          sensitive: false,
        },
      ],
      default_profile: "p_codex",
      // Empty, and true: the runtime names no one list, and each model names its own.
      launch_options: { codex: { models, efforts: [], modes: [] } },
      tiers: {},
      profiles_path: "~/.config/tervin/agents.toml",
      mcp_path: "~/.config/tervin/mcp.json",
    } as unknown as api.AgentsOverview,
    activeProfileId: "p_codex",
  });
}

const values = (select: HTMLSelectElement) => [...select.options].map((o) => o.value);

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    composerDrafts: {},
    queuedPrompts: {},
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

describe("a reasoning effort chosen for the model that accepts it", () => {
  it("offers_the_levels_the_chosen_model_accepts_and_clears_one_it_does_not", async () => {
    const start = vi
      .spyOn(api, "threadStart")
      .mockResolvedValue({
        thread_id: "thr_new",
        profile_id: "p_codex",
        runtime_id: "codex",
        capabilities: null,
        permissions: null,
        placement: null,
        attachment_notices: [],
      } as unknown as api.ThreadStartResponse);
    withCodex([PROFILE_DEFAULT, LUNA, OLDER]);

    const { getByLabelText, getByTestId } = render(<ThreadPanel />);
    const model = getByLabelText("Model") as HTMLSelectElement;

    // A model that accepts six levels, and `max` is one of them.
    fireEvent.change(model, { target: { value: "gpt-5.6-luna" } });
    let effort = getByLabelText("Effort") as HTMLSelectElement;
    expect(values(effort)).toEqual(["", "low", "medium", "high", "xhigh", "max"]);
    expect([...effort.options].map((o) => o.textContent)).toEqual([
      "Model default",
      "Low",
      "Medium",
      "High",
      "Xhigh",
      "Max",
    ]);

    fireEvent.change(effort, { target: { value: "max" } });
    expect(useWorkspace.getState().activeEffort).toBe("max");

    // The model changes, and so does the list. `max` is gone from it.
    fireEvent.change(model, { target: { value: "gpt-5.5" } });
    effort = getByLabelText("Effort") as HTMLSelectElement;
    expect(values(effort)).toEqual(["", "low", "medium", "high", "xhigh"]);

    // And the selection went with it. The picker showing the empty row while the store
    // still held `max` would be a control that says one thing and sends another.
    expect(useWorkspace.getState().activeEffort).toBe("");
    expect(effort.value).toBe("");

    // The claim that matters is about what leaves the window, so it is asserted there:
    // the launch carries the new model and no effort, rather than a level this model
    // was never offered.
    fireEvent.change(getByTestId("thread-composer"), { target: { value: "read the parser" } });
    fireEvent.click(getByTestId("thread-send"));
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(start.mock.calls[0]![0]!.model).toBe("gpt-5.5");
    expect(start.mock.calls[0]![0]!.effort).toBeNull();
  });

  it("keeps_an_effort_the_next_model_also_accepts", () => {
    // The other half: clearing is for a level the new model does not take, not for
    // every model change. A choice that is still valid is a choice the user made.
    withCodex([PROFILE_DEFAULT, LUNA, OLDER]);
    const { getByLabelText } = render(<ThreadPanel />);
    const model = getByLabelText("Model") as HTMLSelectElement;

    fireEvent.change(model, { target: { value: "gpt-5.6-luna" } });
    fireEvent.change(getByLabelText("Effort"), { target: { value: "high" } });
    fireEvent.change(model, { target: { value: "gpt-5.5" } });

    expect(useWorkspace.getState().activeEffort).toBe("high");
    expect((getByLabelText("Effort") as HTMLSelectElement).value).toBe("high");
  });
});

describe("the effort control where no model has been named", () => {
  it("says_why_no_effort_list_can_be_shown_rather_than_disabling_the_control", () => {
    withCodex([PROFILE_DEFAULT, LUNA, OLDER]);
    const { container, getByTestId, queryByLabelText } = render(<ThreadPanel />);

    // "Profile default" is the opening selection and it names no model, so which set of
    // levels applies genuinely cannot be known here: the profile picks the model.
    expect((queryByLabelText("Model") as HTMLSelectElement).value).toBe("");
    expect(queryByLabelText("Effort")).toBeNull();

    expect(getByTestId("thread-effort-per-model").textContent).toBe(
      "This runtime publishes reasoning levels per model. Choose a model to see the ones it accepts.",
    );

    // Not a disabled picker anywhere on the panel. A control that opens onto nothing
    // and says nothing is the silent disabled control CLAUDE.md rejects by name, and it
    // is what this sentence exists instead of.
    expect(container.querySelectorAll("select[disabled]")).toHaveLength(0);

    // Naming a model retires the sentence: there is a list to draw now.
    fireEvent.change(queryByLabelText("Model")!, { target: { value: "gpt-5.5" } });
    expect(queryByLabelText("Effort")).not.toBeNull();
    expect(container.querySelector("[data-testid='thread-effort-per-model']")).toBeNull();
  });

  it("says_nothing_about_efforts_for_a_runtime_that_publishes_none", () => {
    // The sentence is about an unknown list, not an absent one. A runtime that hangs no
    // levels on its models and names none for itself has nothing to explain, and a
    // sentence here would be inventing a capability to apologise for.
    withCodex([PROFILE_DEFAULT, { value: "only-model", label: "Only model" }]);
    const { container, queryByLabelText } = render(<ThreadPanel />);
    expect(queryByLabelText("Effort")).toBeNull();
    expect(container.querySelector("[data-testid='thread-effort-per-model']")).toBeNull();
  });
});

describe("a runtime that lists no model", () => {
  it("says_why_in_the_picker_s_place_and_not_where_the_runtime_takes_no_model", () => {
    withCodex([]);
    const said = "Nothing is answering at http://127.0.0.1:1.";
    const agents = useWorkspace.getState().agents!;
    const options = { ...agents.launch_options.codex!, models_absent: said };
    useWorkspace.setState({ agents: { ...agents, launch_options: { codex: options } } });
    const { getByTestId, queryByTestId } = render(<ThreadPanel />);
    expect(getByTestId("thread-model-absent").textContent).toBe(said);

    act(() =>
      useWorkspace.setState({
        agents: {
          ...useWorkspace.getState().agents!,
          model_selection: { codex: { level: "unsupported", reason: "It takes none." } },
        },
      }),
    );
    expect(queryByTestId("thread-model-absent")).toBeNull();
  });
});
