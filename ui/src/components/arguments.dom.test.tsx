/**
 * @vitest-environment jsdom
 *
 * An argument's choices, saved prompts and sets of variables (#984), at the IPC boundary: what is
 * asked of the host, after which press, and what is on screen when it is asked.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { buildSnapshot, parseSnapshot } from "../lib/session";
import { NEW_THREAD_DRAFT, useWorkspace } from "../lib/store";
import { openWithVariables } from "../lib/variablesets";
import { VariablesSection } from "../surfaces/settings/variables";
import { ArgumentField } from "./ArgumentField";
import { SavedPrompts } from "./SavedPrompts";

const SOURCE: api.ArgumentSource = { kind: "workflow", path: "workflows/deploy.yaml" };
const OFFER: api.ChoicesOffer = { command: "git branch --list", cwd: "/work/site", allowed: true, reason: "" };

beforeEach(() => vi.restoreAllMocks());
afterEach(cleanup);

function field(over: Partial<api.WorkflowParameter>, value = "", source = SOURCE) {
  const onChange = vi.fn();
  const view = render(
    <ArgumentField
      parameter={{ name: "env", default: null, description: null, ...over }}
      value={value}
      onChange={onChange}
      source={source}
      testId="arg"
      onSubmit={vi.fn()}
      onBack={vi.fn()}
    />,
  );
  return { ...view, onChange };
}

describe("an argument's choices", () => {
  it("a_fixed_list_fills_the_field_and_still_takes_any_value", () => {
    const view = field({ choices: ["staging", "production"] });
    fireEvent.click(view.getAllByTestId("arg-choice")[1]!);
    expect(view.onChange).toHaveBeenLastCalledWith("production");
    fireEvent.change(view.getByTestId("arg"), { target: { value: "a branch of mine" } });
    expect(view.onChange).toHaveBeenLastCalledWith("a branch of mine");
  });

  it("a_command_runs_only_after_a_press_under_the_whole_of_it_and_its_folder", async () => {
    const offer = vi.spyOn(api, "argumentChoicesOffer").mockResolvedValue(OFFER);
    const run = vi
      .spyOn(api, "argumentChoicesRun")
      .mockResolvedValue({ choices: ["main", "-f"], left_out: 1, truncated: false });
    const view = field({ choices_command: OFFER.command });
    expect(offer).not.toHaveBeenCalled();

    fireEvent.click(view.getByTestId("arg-offer"));
    const shown = await view.findByTestId("arg-command");
    expect(shown.textContent).toContain(OFFER.command);
    expect(shown.textContent).toContain(OFFER.cwd);
    expect(run).not.toHaveBeenCalled();

    fireEvent.click(view.getByTestId("arg-run"));
    await waitFor(() => expect(view.getAllByTestId("arg-choice")).toHaveLength(2));
    expect(run).toHaveBeenCalledExactlyOnceWith(SOURCE, "env", OFFER.command, OFFER.cwd);
    expect(view.container.textContent).toContain("1 more was left out");
  });

  it("a_command_the_rules_hold_back_has_no_button_that_runs_it", async () => {
    vi.spyOn(api, "argumentChoicesOffer").mockResolvedValue({ ...OFFER, allowed: false, reason: "It deletes files." });
    const view = field({ choices_command: OFFER.command });
    fireEvent.click(view.getByTestId("arg-offer"));
    await view.findByTestId("arg-command");
    expect(view.queryByTestId("arg-run")).toBeNull();
    expect(view.container.textContent).toContain("It deletes files.");
  });

  it("a_printed_value_that_is_an_option_or_that_the_shell_acts_on_says_so", async () => {
    vi.spyOn(api, "argumentChoicesOffer").mockResolvedValue(OFFER);
    vi.spyOn(api, "argumentChoicesRun").mockResolvedValue({ choices: ["-f", "a;b", "main"], left_out: 0, truncated: false });
    for (const [value, says] of [["-f", "as an option"], ["a;b", "is not quoted"], ["main", null]] as const) {
      const view = field({ choices_command: OFFER.command }, value);
      fireEvent.click(view.getByTestId("arg-offer"));
      fireEvent.click(await view.findByTestId("arg-run"));
      await waitFor(() => expect(view.getAllByTestId("arg-choice")).toHaveLength(3));
      const caution = view.queryByTestId("arg-caution")?.textContent ?? null;
      if (says) expect(caution).toContain(says);
      else expect(caution).toBeNull();
      cleanup();
    }
  });
});

describe("saved prompts", () => {
  const prompt: api.SavedPromptView = {
    name: "review",
    text: "Review {{area}}",
    parameters: [{ name: "area", default: null, description: null, choices: ["the parser"] }],
  };

  it("a_saved_prompt_goes_after_the_draft_in_the_composer_and_sends_nothing", async () => {
    vi.spyOn(api, "savedPrompts").mockResolvedValue([prompt]);
    const rendered = vi.spyOn(api, "savedPromptRender").mockResolvedValue("Review the parser");
    const sent = [vi.spyOn(api, "threadSend"), vi.spyOn(api, "threadStart")];
    useWorkspace.setState({
      savedPromptsOpen: true,
      activeThreadId: null,
      pendingHandoff: null,
      composerDrafts: { [NEW_THREAD_DRAFT]: "Be brief." },
    });
    const view = render(<SavedPrompts />);
    fireEvent.click(await view.findByTestId("saved-prompt"));
    fireEvent.click(await view.findByTestId("saved-prompt-value-area-choice"));
    fireEvent.click(view.getByTestId("saved-prompt-compose"));
    await waitFor(() => expect(useWorkspace.getState().pendingHandoff).toBe("Be brief.\n\nReview the parser"));
    expect(rendered).toHaveBeenCalledWith("review", [["area", "the parser"]]);
    expect(useWorkspace.getState().savedPromptsOpen).toBe(false);
    for (const call of sent) expect(call).not.toHaveBeenCalled();
  });

  it("keeping_a_prompt_writes_its_text_and_the_choices_of_each_hole", async () => {
    vi.spyOn(api, "savedPrompts").mockResolvedValue([]);
    const save = vi.spyOn(api, "savedPromptSave").mockResolvedValue(undefined);
    const view = render(<SavedPrompts />);
    fireEvent.click(await view.findByRole("button", { name: "Keep a prompt" }));
    fireEvent.change(view.getByTestId("saved-prompt-name"), { target: { value: "review" } });
    fireEvent.change(view.getByTestId("saved-prompt-text"), { target: { value: "Review {{area}} for {{who:me}}" } });
    fireEvent.change(view.getByTestId("saved-prompt-choices-area"), { target: { value: "parser\nstore\n" } });
    fireEvent.click(view.getByTestId("saved-prompt-save"));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith(
      { name: "review", text: "Review {{area}} for {{who:me}}", arguments: [{ name: "area", choices: ["parser", "store"] }] },
      null,
    );
  });

  it("a_hole_called_constructor_is_a_name_like_any_other", async () => {
    vi.spyOn(api, "savedPrompts").mockResolvedValue([]);
    const save = vi.spyOn(api, "savedPromptSave").mockResolvedValue(undefined);
    const view = render(<SavedPrompts />);
    fireEvent.click(await view.findByRole("button", { name: "Keep a prompt" }));
    fireEvent.change(view.getByTestId("saved-prompt-name"), { target: { value: "review" } });
    fireEvent.change(view.getByTestId("saved-prompt-text"), { target: { value: "Review {{constructor}}" } });
    fireEvent.click(view.getByTestId("saved-prompt-save"));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ name: "review", text: "Review {{constructor}}", arguments: [] }, null));
  });
});

describe("sets of variables", () => {
  const set: api.VariableSet = { id: "vs_1", name: "staging", variables: { REGION: "eu" }, secrets: ["DEPLOY_TOKEN"] };

  it("settings_says_every_program_in_the_tab_can_read_a_secret", async () => {
    vi.spyOn(api, "variableSets").mockResolvedValue([set]);
    const view = render(<VariablesSection />);
    await view.findByTestId("variable-set");
    expect(view.getByTestId("variables-who-reads").textContent).toContain(
      "Every program you run in that tab can read all of these, the secrets too",
    );
  });

  it("a_secret_goes_to_the_host_once_and_is_not_on_screen_after", async () => {
    vi.spyOn(api, "variableSets").mockResolvedValue([set]);
    const save = vi.spyOn(api, "variableSetSave").mockResolvedValue(null);
    const view = render(<VariablesSection />);
    fireEvent.click(await view.findByRole("button", { name: "Edit staging" }));
    const box = view.getByTestId("variable-set-secret") as HTMLInputElement;
    // Nothing comes back for a secret already held, and it is not readable as it is typed.
    expect(box.value).toBe("");
    expect(box.type).toBe("password");
    fireEvent.change(box, { target: { value: "s3cret-value" } });
    fireEvent.submit(box.form!);
    await waitFor(() => expect(view.queryByTestId("variable-set-secret")).toBeNull());
    expect(save).toHaveBeenCalledExactlyOnceWith(set, { DEPLOY_TOKEN: "s3cret-value" }, set);
    expect(document.body.innerHTML).not.toContain("s3cret-value");
  });

  it("a_line_that_is_not_a_variable_is_named_by_its_number_and_not_repeated", async () => {
    vi.spyOn(api, "variableSets").mockResolvedValue([set]);
    const save = vi.spyOn(api, "variableSetSave").mockResolvedValue(null);
    const view = render(<VariablesSection />);
    fireEvent.click(await view.findByRole("button", { name: "Edit staging" }));
    fireEvent.change(view.getByTestId("variable-set-lines"), { target: { value: "A=1\nhunter2" } });
    fireEvent.submit((view.getByTestId("variable-set-secret") as HTMLInputElement).form!);
    expect((await view.findByRole("alert")).textContent).toBe("Line 2 is not NAME=value.");
    expect(save).not.toHaveBeenCalled();
  });

  it("a_secret_the_keychain_would_not_give_up_is_said_after_a_delete", async () => {
    vi.spyOn(api, "variableSets").mockResolvedValue([set]);
    vi.spyOn(api, "variableSetDelete").mockResolvedValue("Still in your Keychain: DEPLOY_TOKEN");
    const view = render(<VariablesSection />);
    fireEvent.click(await view.findByRole("button", { name: "Delete staging and its secrets" }));
    expect((await view.findByRole("alert")).textContent).toBe("Still in your Keychain: DEPLOY_TOKEN");
  });

  it("a_tab_opened_with_a_set_carries_its_id_and_the_saved_session_does_too", () => {
    act(() => openWithVariables(set));
    const state = useWorkspace.getState();
    const pane = Object.values(state.panes).find((p) => p.variableSet)!;
    expect(pane.variableSet).toBe("vs_1");
    expect(state.surface).toBe("terminal");
    const saved = JSON.stringify(buildSnapshot(state, "2026-12-27T00:00:00Z"));
    expect(parseSnapshot(saved)!.panes.find((p) => p.id === pane.id)!.variableSet).toBe("vs_1");
  });
});
