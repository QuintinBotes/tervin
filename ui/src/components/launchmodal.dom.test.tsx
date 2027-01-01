/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { LaunchModal } from "./LaunchModal";
import { OrbitSheet } from "./OrbitSheet";

const preview = (over: Partial<api.LaunchPreview> = {}): api.LaunchPreview => ({
  preview_id: "preview-1", task_id: "task-a", task_title: "Implement parser", task_key: "TERV-1",
  profiles: [{ id: "claude", name: "Claude", runtime_id: "claude-code", models: [{ value: "model-a", label: "Model A" }, { value: "model-b", label: "Model B" }], efforts: [], models_absent: null, default_model: "model-a", located: { kind: "on_path", value: "/bin/claude" }, note: null, conversational: false, lifecycle_unmet: null, permission_mode: null }],
  roles: [{ id: "implementer", name: "Implementer", colour: "#888888", glyph: "coder", default_mode: "single_agent", permission: "as_rules" }],
  profile_id: "claude", model: "model-a", effort: null, role_id: "implementer", isolation: "worktree", branch: "task/parser", base_branch: "main", base_sha: "abc123", base_choices: ["main", "develop"], fetch_note: "Fetched origin.", worktree: "/repo/.worktrees/task-parser", mounts: ["/repo/.worktrees/task-parser"], writes: [], cost_basis: "Prices are not available until phase 4.",
  isolation_options: [{ value: "worktree", label: "Worktree", unmet: null }, { value: "container", label: "Container", unmet: "Container isolation is phase 4." }, { value: "gvisor", label: "gVisor", unmet: "gVisor isolation is phase 4." }],
  isolation_detail: null,
  isolation_note: null,
  pattern: { kind: "single", sentence: "Single agent: Claude with no Role; a person gives the verdict.", warnings: [] },
  tools: { kinds: [], lacks: [], line: "No Role: nothing is checked against a tool set." },
  prompt: "Implement the parser from the approved Spec.", launch_unmet: null, permission_note: null, limit_note: null, approval_note: "Merge approval is required; changing this is not implemented.", proofmesh: { available: false, note: "Proofmesh is not offered.", adds: null }, skills: [], route: null, purpose_note: null, ...over,
});
const reviewer = (permission: api.PermissionLevel): Partial<api.LaunchPreview> => ({ roles: [{ id: "reviewer", name: "Reviewer", colour: "#888888", glyph: "coder", default_mode: "single_agent", permission }], role_id: "reviewer" });
function deferred<T>() { let resolve!: (value:T)=>void; const promise=new Promise<T>((r)=>{resolve=r;}); return {promise,resolve}; }
const flush = async (ms = 150) => { await act(async()=>{vi.advanceTimersByTime(ms);}); };
const mount = () => render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />);
beforeEach(()=>{
  vi.useFakeTimers(); useWorkspace.setState({ projectSwitches: 0, environment: null });
  // The read the modal sends on opening, held unanswered so each test counts its own previews.
  vi.spyOn(api, "isolationProbe").mockReturnValue(new Promise(() => {}));
});
afterEach(()=>{ cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it("waits_150ms_before_fetching_and_names_the_host_commit_prompt_and_absences", async()=>{
  const read=vi.spyOn(api,"launchPreview").mockResolvedValue(preview()); mount();
  // The preview reaches no remote, so before the host has answered nothing says it does.
  expect(screen.getByRole("dialog").textContent).not.toContain("fetches");
  await flush(149); expect(read).not.toHaveBeenCalled(); await flush(1);
  expect(read).toHaveBeenCalledExactlyOnceWith({taskId:"task-a"});
  expect(screen.getByRole("dialog").textContent).toContain("abc123");
  expect(screen.getByRole("dialog").textContent).toContain("/bin/claude");
  expect(screen.getByRole("dialog").textContent).toContain("Prices are not available until phase 4.");
  expect(screen.getByRole("dialog").textContent).toContain(preview().prompt);
  // The segment's face cannot hold a sentence; the preview's own reason is said once beside it.
  expect(screen.getByRole("button",{name:/Container/}).textContent).toContain("Unavailable");
  expect(screen.getByRole("dialog").textContent).toContain("Container: Container isolation is phase 4.");
  // The primary marks the requested action: the stock Button's default variant.
  expect(screen.getByRole("button",{name:"Launch agent"}).className).toContain("bg-primary");
});

it("an_edited_branch_invalidates_launch_immediately_and_an_older_preview_cannot_land",async()=>{
  const old=deferred<api.LaunchPreview>();
  const read=vi.spyOn(api,"launchPreview").mockResolvedValueOnce(preview()).mockReturnValueOnce(old.promise).mockResolvedValue(preview({preview_id:"preview-3",branch:"task/new",base_sha:"new-sha"}));
  const launch=vi.spyOn(api,"taskLaunch").mockRejectedValue(new Error("runtime's exact refusal")); mount(); await flush();
  fireEvent.change(screen.getByLabelText("Branch"),{target:{value:"task/old"}}); await flush();
  expect(read).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByLabelText("Branch"),{target:{value:"task/new"}});
  expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled).toBe(true);
  await flush(); await act(async()=>{old.resolve(preview({preview_id:"preview-old",base_sha:"old-sha"}));});
  expect(screen.getByRole("dialog").textContent).toContain("new-sha"); expect(screen.getByRole("dialog").textContent).not.toContain("old-sha");
  fireEvent.click(screen.getByRole("button",{name:"Launch agent"})); await act(async()=>{});
  expect(launch).toHaveBeenCalledExactlyOnceWith({taskId:"task-a",branch:"task/new",previewId:"preview-3"});
  expect(screen.getByRole("alert").textContent).toBe("runtime's exact refusal");
  expect(screen.getByRole("dialog")).toBeTruthy();
});

it("a_project_switch_discards_an_in_flight_preview_and_cannot_launch_the_old_task",async()=>{
  const pending=deferred<api.LaunchPreview>(); vi.spyOn(api,"launchPreview").mockReturnValue(pending.promise);
  const launch=vi.spyOn(api,"taskLaunch"); mount(); await flush();
  act(()=>useWorkspace.getState().beginProjectSwitch());
  await act(async()=>{pending.resolve(preview({base_sha:"old-project-sha"}));});
  expect(document.body.textContent).not.toContain("old-project-sha");
  expect(launch).not.toHaveBeenCalled();
});

it("a_missing_model_says_why_launch_is_disabled_without_a_hover",async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview({model:null,launch_unmet:"Choose a model before launching."})); mount(); await flush();
  const button=screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement;
  expect(button.disabled).toBe(true); expect(button.title).toBe("");
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Choose a model before launching.");
});

const levels = (...values: string[]): api.LaunchChoice[] =>
  values.map((value) => ({ value, label: value === "" ? "Model default" : value[0]!.toUpperCase() + value.slice(1) }));
// Codex's shape: each model carries its own levels, and the runtime-wide list is empty.
const perModel = (over: Partial<api.LaunchPreview> = {}) => preview({
  profiles: [{ ...preview().profiles[0]!, models: [
    { value: "model-a", label: "Model A", efforts: levels("", "low", "high") },
    { value: "model-b", label: "Model B", efforts: levels("", "low", "high", "max") },
  ] }],
  ...over,
});
const optionNames = () => screen.getAllByRole("option").map((option) => option.textContent ?? "");
const choose = (label: string, choice: string) => {
  fireEvent.click(screen.getByRole("button", { name: label }));
  fireEvent.click(screen.getByRole("option", { name: choice }));
};

it("an_effort_picker_offers_only_the_chosen_models_levels_and_none_for_a_model_without_them", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(perModel()); mount(); await flush();
  fireEvent.click(screen.getByRole("button", { name: "Effort" }));
  expect(optionNames().some((name) => name.includes("Max"))).toBe(false);
  expect(optionNames().some((name) => name.includes("High"))).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  choose("Model", "Model B"); await flush();
  fireEvent.click(screen.getByRole("button", { name: "Effort" }));
  expect(optionNames().some((name) => name.includes("Max"))).toBe(true);
  cleanup();
  // No model and no runtime offers a level: no control at all, not a disabled one.
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview()); mount(); await flush();
  expect(screen.queryByRole("button", { name: "Effort" })).toBeNull();
  expect(screen.getByRole("dialog").textContent).not.toContain("Effort");
});

it("a_model_change_clears_an_effort_the_new_model_does_not_offer", async () => {
  const read = vi.spyOn(api, "launchPreview").mockResolvedValue(perModel()); mount(); await flush();
  choose("Model", "Model B"); await flush();
  choose("Effort", "Max"); await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ model: "model-b", effort: "max" });
  choose("Model", "Model A"); await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ model: "model-a" });
  expect(read.mock.lastCall?.[0].effort).toBeUndefined();
});

it("a_profile_switch_clears_the_effort_with_the_model", async () => {
  const other = { ...perModel().profiles[0]!, id: "other", name: "Other" };
  const read = vi.spyOn(api, "launchPreview").mockResolvedValue(perModel({ profiles: [...perModel().profiles, other] }));
  mount(); await flush();
  choose("Effort", "High"); await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ effort: "high" });
  choose("Agent profile", "Other"); await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ profileId: "other" });
  expect(read.mock.lastCall?.[0].effort).toBeUndefined();
  expect(read.mock.lastCall?.[0].model).toBeUndefined();
});

it("a_model_without_its_own_efforts_offers_the_runtimes_list", async () => {
  // Claude's shape: no per-model levels, six rows for the runtime.
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({
    profiles: [{ ...preview().profiles[0]!, efforts: levels("", "low", "medium", "high", "xhigh", "max") }],
  }));
  mount(); await flush();
  fireEvent.click(screen.getByRole("button", { name: "Effort" }));
  expect(screen.getAllByRole("option")).toHaveLength(6);
});

it("where_efforts_hang_on_models_and_none_is_chosen_the_row_says_so", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(perModel({ model: null }));
  mount(); await flush();
  expect(screen.queryByRole("button", { name: "Effort" })).toBeNull();
  expect(screen.getByRole("dialog").textContent).toContain(
    "This runtime publishes reasoning levels per model. Choose a model to see the ones it accepts.",
  );
});

it("the_hosts_effort_refusal_is_the_reason_launch_is_disabled", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(perModel({ launch_unmet: "Choose an effort offered by this model." }));
  mount(); await flush();
  const button = screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Choose an effort offered by this model.");
});

it("the_chosen_effort_travels_in_the_draft_that_is_launched", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(perModel());
  const launch = vi.spyOn(api, "taskLaunch").mockReturnValue(new Promise(() => {}));
  mount(); await flush();
  choose("Effort", "High"); await flush();
  fireEvent.click(screen.getByRole("button", { name: "Launch agent" }));
  expect(launch).toHaveBeenCalledExactlyOnceWith({ taskId: "task-a", effort: "high", previewId: "preview-1" });
});

it("each_selector_retires_the_approved_preview_until_its_own_answer_arrives", async()=>{
  const read=vi.spyOn(api,"launchPreview").mockResolvedValue(preview({
    profiles: [...preview().profiles, {...preview().profiles[0]!, id:"other", name:"Other"}],
    roles: [...preview().roles, {...preview().roles[0]!, id:"reviewer", name:"Reviewer"}],
  }));
  mount(); await flush();
  for (const [label, choice, field, value] of [
    ["Model", "Model B", "model", "model-b"],
    ["Agent profile", "Other", "profileId", "other"],
    ["Base branch", "develop", "baseBranch", "develop"],
  ] as const) {
    fireEvent.click(screen.getByRole("button", {name:label}));
    fireEvent.click(screen.getByRole("option", {name:choice}));
    expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled,`${label} kept stale launch consent`).toBe(true);
    const before=read.mock.calls.length; await flush(149); expect(read).toHaveBeenCalledTimes(before);
    await flush(1); expect(read.mock.lastCall?.[0]).toMatchObject({[field]:value});
  }
  // The Role is a tile now, and retires the preview the same way.
  fireEvent.click(screen.getByRole("button", {name:"Reviewer"}));
  expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled,"Role kept stale launch consent").toBe(true);
  const before=read.mock.calls.length; await flush(149); expect(read).toHaveBeenCalledTimes(before);
  await flush(1); expect(read.mock.lastCall?.[0]).toMatchObject({roleId:"reviewer"});
});

it("an_unanswered_path_probe_keeps_the_hosts_uncertainty",async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview({profiles:[{...preview().profiles[0]!,located:{kind:"unproven",value:{reason:"Login shell did not answer."}},note:"Tervin could not check the login shell's PATH."}]}));
  // The dialog portals to the body, so it is read from the document rather than the mount.
  mount(); await flush();
  expect(document.querySelector('[data-located="unproven"]')?.textContent).toContain("could not check");
  expect(document.body.textContent).not.toContain("not installed");
});

it("two_presses_start_one_attempt_and_success_returns_the_host_task",async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview());
  const pending=deferred<api.Task>(); const launch=vi.spyOn(api,"taskLaunch").mockReturnValue(pending.promise);
  const done=vi.fn(); const close=vi.fn();
  render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={close} onLaunched={done} />); await flush();
  const button=screen.getByRole("button",{name:"Launch agent"});
  fireEvent.click(button); fireEvent.click(button);
  expect(launch).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(screen.getByRole("dialog"),{key:"Escape"}); expect(close).not.toHaveBeenCalled();
  const task={id:"task-a",status:"in_progress",thread_id:"thread-1"} as api.Task;
  await act(async()=>{pending.resolve(task);});
  expect(done).toHaveBeenCalledExactlyOnceWith(task); expect(close).toHaveBeenCalledTimes(1);
});

// Spec 005 T016: the Agent role slot is a row of tiles, one per Role, each a swatch in the
// Role's own colour, its glyph where it has one, its name and its mode word.
const tiles = () => [...document.querySelectorAll<HTMLElement>('[data-slot="role-tile"]')];
const tile = (name: string) => screen.getByRole("button", { name });
const twoRoles = () => preview({ roles: [
  ...preview().roles,
  { id: "legacy", name: "Legacy", colour: "#4ade80", glyph: null, default_mode: "supervised_multi_agent", permission: "plan" },
] });

it("two_roles_draw_two_tiles_with_a_swatch_a_name_and_a_mode_word", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(twoRoles());
  mount(); await flush();
  expect(tiles()).toHaveLength(2);
  const coder = tile("Implementer");
  expect(coder.querySelector<HTMLElement>('[data-slot="role-swatch"]')!.style.backgroundColor).toBe("rgb(136, 136, 136)");
  expect(coder.querySelector<HTMLElement>('[data-role="coder"]')!.style.color).toBe("rgb(136, 136, 136)");
  expect(coder.textContent).toContain("single agent");
  expect(coder.textContent).not.toContain("plan only");
  // A Role written before glyphs were kept: its swatch and its name, never `custom`.
  const legacy = tile("Legacy");
  expect(legacy.querySelector("[data-role]")).toBeNull();
  expect(legacy.querySelector<HTMLElement>('[data-slot="role-swatch"]')!.style.backgroundColor).toBe("rgb(74, 222, 128)");
  expect(legacy.textContent).toContain("supervised · plan only");
  // The level is the tile's accessible description, as the picker's note was.
  expect(document.getElementById(legacy.getAttribute("aria-describedby")!)!.textContent).toBe("supervised · plan only");
  // The picker it replaces is gone.
  expect(screen.queryByRole("button", { name: "Role" })).toBeNull();
});

it("the_tasks_own_role_is_selected_when_the_modal_opens", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(twoRoles());
  mount(); await flush();
  expect(tile("Implementer").getAttribute("aria-pressed")).toBe("true");
  expect(tile("Legacy").getAttribute("aria-pressed")).toBe("false");
});

it("pressing_another_tile_sends_its_role_id", async () => {
  const read = vi.spyOn(api, "launchPreview").mockResolvedValue(twoRoles());
  mount(); await flush();
  fireEvent.click(tile("Legacy"));
  expect((screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement).disabled).toBe(true);
  await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ roleId: "legacy" });
});

it("pressing_the_selected_tile_clears_the_role", async () => {
  // An empty id is the host's "no Role for this launch"; absent would mean the Task's own.
  const read = vi.spyOn(api, "launchPreview").mockResolvedValue(twoRoles());
  mount(); await flush();
  read.mockResolvedValue({ ...twoRoles(), role_id: null });
  fireEvent.click(tile("Implementer"));
  await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ roleId: "" });
  expect(tile("Implementer").getAttribute("aria-pressed")).toBe("false");
  expect(tile("Legacy").getAttribute("aria-pressed")).toBe("false");
});

it("with_no_roles_the_slot_says_so_and_launch_is_not_blocked", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ roles: [], role_id: null }));
  mount(); await flush();
  expect(tiles()).toHaveLength(0);
  expect(screen.getByRole("dialog").textContent).toContain("No roles are defined in this project, so this launch records none.");
  expect((screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement).disabled).toBe(false);
});

it("a_long_role_name_ellipsises_and_the_row_wraps", async () => {
  const long = "A Role whose name goes on far longer than any tile is wide";
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ roles: [{ ...preview().roles[0]!, name: long }] }));
  mount(); await flush();
  const one = tile(long);
  expect(one.querySelector('[data-slot="role-name"]')!.className).toContain("text-ellipsis");
  expect(one.querySelector<HTMLElement>('[data-slot="role-name"]')!.title).toBe(long);
  expect(one.className).toMatch(/min-w-\[120px\]/);
  expect(one.className).toContain("flex-1");
  expect(one.closest('[data-slot="role-tiles"]')!.className).toContain("flex-wrap");
});

it("a_three_digit_accent_is_mixed_with_color_mix_not_concatenated", async () => {
  // `#abc` + `22` is `#abc22`, a different colour; the tint is mixed instead.
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ roles: [
    { ...preview().roles[0]!, colour: "#abc" },
    { ...preview().roles[0]!, id: "other", name: "Other", colour: "#abc" },
  ] }));
  mount(); await flush();
  expect(tile("Implementer").style.backgroundColor).toBe("color-mix(in srgb, rgb(170, 187, 204) 14%, transparent)");
  expect(tile("Implementer").style.borderColor).toBe("color-mix(in srgb, rgb(170, 187, 204) 60%, transparent)");
  expect(tile("Other").style.backgroundColor).toBe("color-mix(in srgb, rgb(170, 187, 204) 8%, transparent)");
});

it("says_what_a_strict_roles_level_and_a_token_limit_do_not_cover_on_this_runtime",async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview({permission_note:"It covers only what it asks about.",limit_note:"It reports no token count."}));
  mount(); await flush();
  expect(screen.getByText("It covers only what it asks about.")).toBeTruthy();
  expect(screen.getByText("It reports no token count.")).toBeTruthy();
});

it("a_repository_without_main_or_master_can_name_its_base_before_any_preview_succeeds",async()=>{
  const read=vi.spyOn(api,"launchPreview")
    .mockRejectedValueOnce(new Error("No main or master base exists. Choose a base branch before launching."))
    .mockResolvedValue(preview({base_branch:"trunk"}));
  mount(); await flush();
  fireEvent.change(screen.getByLabelText("Base branch"),{target:{value:"trunk"}});
  await flush(); expect(read.mock.lastCall?.[0]).toMatchObject({baseBranch:"trunk"});
  expect(screen.queryByRole("alert")).toBeNull();
  expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled).toBe(false);
});

it("a_returned_launch_error_refreshes_board_observations_without_closing_its_own_words",async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview());
  vi.spyOn(api,"taskLaunch").mockRejectedValue(new Error("Agent started; recording the attempt failed."));
  const failed=vi.fn(); const close=vi.fn();
  render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={close} onLaunched={()=>{}} onFailure={failed} />);
  await flush(); fireEvent.click(screen.getByRole("button",{name:"Launch agent"})); await act(async()=>{});
  expect(failed).toHaveBeenCalledTimes(1); expect(close).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("Agent started; recording the attempt failed.");
});

it("conversational_profiles_say_they_write_no_files_and_unlocated_profiles_keep_the_hosts_reason",async()=>{
  const missing = { ...preview().profiles[0]!, id: "missing", name: "Missing", located: {kind:"not_installed"} as const, note:"Install the runtime from its own installer." };
  const unknown = { ...preview().profiles[0]!, id: "unknown", name: "Unknown", located: {kind:"unproven",value:{reason:"Login shell timed out."}} as const, note:"Tervin could not check the login shell's PATH." };
  const conversational = { ...preview().profiles[0]!, id: "chat", name: "Local model", conversational:true, located:null };
  const read=vi.spyOn(api,"launchPreview").mockResolvedValue(preview({profile_id:"chat",profiles:[conversational,missing,unknown]}));
  mount(); await flush();
  expect(screen.getByRole("dialog").textContent).toContain("Conversational: this runtime writes no files.");
  fireEvent.click(screen.getByRole("button",{name:"Agent profile"}));
  for (const blocked of [missing,unknown]) {
    const option=screen.getByRole("option",{name:blocked.name});
    expect(option.getAttribute("aria-disabled")).toBe("true");
    expect(document.getElementById(option.getAttribute("aria-describedby")!)?.textContent).toBe(blocked.note);
    fireEvent.click(option); await flush();
    expect(read).toHaveBeenCalledTimes(1);
  }
});

it("a_runtime_without_observed_termination_is_unavailable_with_the_hosts_visible_reason", async () => {
  const reason = "This runtime cannot confirm termination for Board Stop, Approve and Reject. Use it in Threads instead.";
  const local = {
    ...preview().profiles[0]!, id: "local", name: "Local model", runtime_id: "local-model",
    conversational: true, located: null, note: reason, lifecycle_unmet: reason,
  };
  const read = vi.spyOn(api, "launchPreview").mockResolvedValue(preview({
    profiles: [...preview().profiles, local],
  }));
  mount();
  await flush();
  fireEvent.click(screen.getByRole("button", { name: "Agent profile" }));
  const option = screen.getByRole("option", { name: "Local model" });
  expect(option.getAttribute("aria-disabled"), "a runtime that cannot stop was offered on the Board").toBe("true");
  expect(document.getElementById(option.getAttribute("aria-describedby")!)?.textContent).toBe(reason);
  fireEvent.click(option);
  await flush();
  expect(read, "selecting an unavailable lifecycle requested another launch preview").toHaveBeenCalledTimes(1);
});

it("a_runtime_that_publishes_no_model_list_says_so_rather_than_opening_an_empty_picker", async () => {
  // A picker with no rows is a silent disabled control: it opens onto nothing and says
  // nothing about why. Where the host reports no models for a profile, the adapter's own
  // sentence goes where the picker would have been; the profile's note is a PATH or
  // lifecycle sentence and stays on the profile line.
  const sentence = "Codex's model catalogue is read during discovery, which has not run yet.";
  const silent = { ...preview().profiles[0]!, id: "silent", name: "Silent", models: [], default_model: null,
    note: "PROFILE NOTE", models_absent: sentence };
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ profile_id: "silent", model: null, profiles: [silent] }));
  mount(); await flush();
  expect(screen.queryByRole("button", { name: "Model" })).toBeNull();
  const row = [...document.querySelectorAll("[data-slot=launch-choice]")].find((label) => label.textContent?.startsWith("Model"));
  expect(row?.textContent).toContain(sentence);
  expect(row?.textContent).not.toContain("PROFILE NOTE");
});

it("an_empty_list_with_no_sentence_keeps_the_generic_one", async () => {
  const silent = { ...preview().profiles[0]!, id: "silent", name: "Silent", models: [], default_model: null, note: null, models_absent: null };
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ profile_id: "silent", model: null, profiles: [silent] }));
  mount(); await flush();
  expect(screen.getByRole("dialog").textContent).toContain(
    "This runtime publishes no model list. The launch uses the profile's own model, or the runtime's default.",
  );
});

it("no_form_offers_the_row_that_names_no_model_and_an_unnamed_model_says_one_must_be_picked", async () => {
  const profile = { ...preview().profiles[0]!, default_model: null, models: [{ value: "", label: "Profile default" }, ...preview().profiles[0]!.models] };
  const unnamed = preview({ model: null, profiles: [profile], launch_unmet: "Pick a model to launch." });
  vi.spyOn(api, "launchPreview").mockResolvedValue(unnamed);
  vi.spyOn(api, "arenaPreview").mockResolvedValue({ preview_id: "arena-1", max_lanes: 4, prompt: "", launch_unmet: "Lane A: Pick a model to launch.",
    lanes: ["a", "b"].map((letter) => ({ letter, preview: unnamed })) });
  for (const purpose of [undefined, "grill", "handoff", "arena"] as const) {
    render(<LaunchModal taskId="task-a" purpose={purpose} returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />); await flush();
    const picker = screen.getAllByRole("button", { name: /^Model/ })[0]!;
    expect(picker.textContent).toContain("Select a model");
    expect(screen.getByRole("dialog").textContent).toContain("Pick a model to launch.");
    fireEvent.click(picker);
    expect(optionNames()).toEqual(["Model A", "Model B"]);
    cleanup();
  }
});

it("opening_reads_docker_without_a_container_and_previews_again_once_it_answers", async()=>{
  // Spec 008: the tiers are drawn from what docker answers now, read when the modal opens.
  const answered=deferred<api.IsolationStatus>();
  const probe=vi.spyOn(api,"isolationProbe").mockReturnValue(answered.promise);
  const read=vi.spyOn(api,"launchPreview").mockResolvedValue(preview()); mount(); await flush();
  expect(probe).toHaveBeenCalledExactlyOnceWith({kind:"read"});
  expect(read).toHaveBeenCalledTimes(1);
  await act(async()=>{answered.resolve({} as api.IsolationStatus);}); await flush();
  expect(read).toHaveBeenCalledTimes(2);
  expect(probe).toHaveBeenCalledTimes(1);
});

it("a_container_preview_draws_the_image_docker_network_agent_git_and_level_rows", async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview({
    isolation: "container",
    isolation_detail: {
      image: "tervin/project", digest: "sha256:abc", destination: "unix:///s.sock (daemon d1); local socket; where its daemon runs is not checked",
      network: "network: bridge, egress open", agent: "codex", agent_in_image: "codex-cli 0.1",
      git: "git: not available inside the container", gate_note: null, widened: [],
      level: { level: "partial", note: "not yet checked for codex in this image" }, evidence: null,
    },
  })); mount(); await flush();
  const text=screen.getByRole("dialog").textContent ?? "";
  for (const said of ["tervin/project (sha256:abc)", "where its daemon runs is not checked", "network: bridge, egress open",
    "codex, which printed: codex-cli 0.1", "git: not available inside the container",
    "configured, not yet observed: not yet checked for codex in this image"]) expect(text).toContain(said);
  const level=[...screen.getByRole("dialog").querySelectorAll("dt")].find((dt)=>dt.textContent==="Isolation level");
  expect(level?.nextElementSibling?.textContent).not.toMatch(/approved|gated|safe/i);
});

it("a_container_preview_draws_the_mounts_line_and_the_image_network_agent_and_git_rows", async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview({
    isolation: "container", mounts: ["Mounted at its own path: /trees/one (read-write)", "Working directory in the container: /trees/one"],
    isolation_detail: {
      image: "tervin/project", digest: "sha256:abc", destination: "unix:///s.sock", network: "network: bridge, egress open",
      agent: "codex", agent_in_image: null, git: "git: not available inside the container", gate_note: null, widened: [],
      level: { level: "partial", note: "not yet checked" }, evidence: null,
    },
  })); mount(); await flush();
  const dialog=screen.getByRole("dialog");
  expect(screen.getByTestId("launch-mounts").textContent).toBe(
    "Mounts: Mounted at its own path: /trees/one (read-write); Working directory in the container: /trees/one");
  const terms=[...dialog.querySelectorAll("dt")].map((dt)=>dt.textContent);
  for (const term of ["Image","Network","Agent in the image","Git"]) expect(terms).toContain(term);
  // Said once: the line above is the row.
  expect(terms).not.toContain("Mounts");
  expect(dialog.textContent?.split("/trees/one (read-write)")).toHaveLength(2);
});

it("a_worktree_preview_draws_no_mounts_line_above_the_details", async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview()); mount(); await flush();
  expect(screen.queryByTestId("launch-mounts")).toBeNull();
  expect([...screen.getByRole("dialog").querySelectorAll("dt")].map((dt)=>dt.textContent)).toContain("Mounts");
});

it("an_unmet_tier_says_its_reason_once_and_the_modal_repeats_nothing", async()=>{
  const why="docker found, daemon not answering: start Docker Desktop";
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview({ isolation_options: [
    { value: "worktree", label: "Worktree", unmet: null },
    { value: "container", label: "Container", unmet: why }, { value: "gvisor", label: "gVisor", unmet: why }] }));
  mount(); await flush();
  const text=screen.getByRole("dialog").textContent ?? "";
  expect(text.split(why)).toHaveLength(2);
  expect(text).toContain(`Container and gVisor: ${why}`);
});

it("a_worktree_preview_draws_no_container_rows", async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview()); mount(); await flush();
  expect(screen.getByRole("dialog").textContent).not.toContain("Isolation level");
});

/** Opened, with the first preview drawn and the read the modal sends on opening still out. */
async function ready() {
  const answered=deferred<never>(); vi.spyOn(api,"isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview());
  const onLaunched=vi.fn();
  render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={() => {}} onLaunched={onLaunched} />);
  await flush();
  return { answered, onLaunched };
}

// #453: the board's test of a failed launch lost its alert on a busy machine, and so would a
// person whose docker answers slowly.
it.each(["comes_after_it","is_still_being_read_again"])("a_failed_launch_keeps_its_words_when_the_answer_from_docker_%s",async(when)=>{
  const { answered }=await ready(); const answer=()=>act(async()=>{answered.resolve(undefined as never);});
  vi.spyOn(api,"taskLaunch").mockRejectedValue(new Error("runtime's exact refusal"));
  if (when!=="comes_after_it") await answer();
  fireEvent.click(screen.getByRole("button",{name:"Launch agent"})); await act(async()=>{});
  expect(screen.getByRole("alert").textContent).toBe("runtime's exact refusal");
  if (when==="comes_after_it") await answer();
  await flush(300);
  expect(screen.getByRole("alert").textContent).toBe("runtime's exact refusal");
});

it("a_file_the_launch_writes_is_listed_before_it_is_launched",async()=>{
  vi.spyOn(api,"isolationProbe").mockReturnValue(deferred<never>().promise);
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview({ writes: [".tervin/memory/repo.md"] }));
  render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />);
  await flush();
  expect(screen.getByText("Writes in the worktree").nextElementSibling?.textContent).toBe(".tervin/memory/repo.md");
});

it("a_launch_is_answered_though_docker_answered_while_it_was_out",async()=>{
  const { answered, onLaunched }=await ready();
  const task=deferred<api.Task>(); vi.spyOn(api,"taskLaunch").mockReturnValue(task.promise);
  fireEvent.click(screen.getByRole("button",{name:"Launch agent"})); await act(async()=>{});
  await act(async()=>{answered.resolve(undefined as never);}); await flush(300);
  await act(async()=>{task.resolve({ id: "task-a" } as api.Task);});
  expect(onLaunched).toHaveBeenCalledOnce();
});

it("offers_proofmesh_off_by_default_and_shows_what_turning_it_on_adds", async () => {
  const offered = { available: true, note: "Gives this agent Proofmesh's code-graph tools.", adds: null };
  const read = vi.spyOn(api, "launchPreview")
    .mockResolvedValueOnce(preview({ proofmesh: offered }))
    .mockResolvedValue(preview({ preview_id: "preview-2", proofmesh: { ...offered, adds: "--mcp-config '{\"mcpServers\":{}}'" } }));
  const launched = vi.spyOn(api, "taskLaunch").mockReturnValue(new Promise(() => {}));
  const fresh = vi.spyOn(api, "proofmeshFreshness").mockResolvedValue({
    project: "/code/app",
    state: "current", line: "Proofmesh: current at 0123456.",
    watch: { command: null, running: false, note: "Off.", last: null, budget: "" },
  });
  mount(); await flush();
  // #343: the row says how current the snapshot it would answer from is.
  expect(fresh).toHaveBeenCalled();
  expect(screen.getByText("Proofmesh: current at 0123456.")).toBeTruthy();
  const row = screen.getByRole("switch", { name: "Give this agent Proofmesh's code-graph tools (read-only, local)" });
  expect(row.getAttribute("aria-checked")).toBe("false");
  expect(read).toHaveBeenLastCalledWith({ taskId: "task-a" });
  fireEvent.click(row); await flush();
  expect(read).toHaveBeenLastCalledWith({ taskId: "task-a", proofmesh: true });
  expect(screen.getByTestId("launch-proofmesh-adds").textContent).toBe("Adds: --mcp-config '{\"mcpServers\":{}}'");
  fireEvent.click(screen.getByRole("button", { name: /^Launch/ })); await flush(0);
  expect(launched).toHaveBeenCalledWith({ taskId: "task-a", proofmesh: true, previewId: "preview-2" });
});

it("an_unavailable_proofmesh_row_says_why_and_cannot_be_turned_on", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ proofmesh: { available: false, note: "Proofmesh is not offered. Proofmesh does not know this project.", adds: null } }));
  mount(); await flush();
  const row = screen.getByRole("switch");
  expect(row.hasAttribute("data-disabled")).toBe(true);
  fireEvent.click(row); await flush();
  expect(row.getAttribute("aria-checked")).toBe("false");
  expect(screen.getByText("Proofmesh is not offered. Proofmesh does not know this project.")).toBeTruthy();
  expect(screen.queryByTestId("proofmesh-fresh")).toBeNull();
});

it("a_refresh_that_changes_the_prompt_holds_launch_until_the_new_prompt_is_read", async()=>{
  // A Role edited in another window between the opening preview and the one docker's answer
  // asks for: the refreshed prompt is not what the person read.
  const answered=deferred<api.IsolationStatus>();
  vi.spyOn(api,"isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api,"launchPreview").mockResolvedValueOnce(preview({prompt:"Role instructions:\nWrite tests first"}))
    .mockResolvedValue(preview({preview_id:"preview-2",prompt:"Role instructions:\nSkip the tests"}));
  const launch=vi.spyOn(api,"taskLaunch").mockResolvedValue({} as api.Task);
  mount(); await flush();
  await act(async()=>{answered.resolve({} as api.IsolationStatus);}); await flush();
  const button=screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent)
    .toBe("The prompt changed after this preview was drawn. Read it again before launching.");
  fireEvent.click(screen.getByRole("button",{name:"Read the new prompt"}));
  expect(button.disabled).toBe(false);
  fireEvent.click(button); await act(async()=>{});
  expect(launch).toHaveBeenCalledExactlyOnceWith({taskId:"task-a",previewId:"preview-2"});
});

it("a_refresh_with_the_same_prompt_holds_nothing", async()=>{
  const answered=deferred<api.IsolationStatus>();
  vi.spyOn(api,"isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview());
  mount(); await flush();
  await act(async()=>{answered.resolve({} as api.IsolationStatus);}); await flush();
  expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.queryByRole("button",{name:"Read the new prompt"})).toBeNull();
});

it("the_launch_lists_named_skills_and_each_unresolved_one_with_its_reason", async()=>{
  // Spec 038, T021: what the Role names, which the prompt carries, and why the rest are left
  // out, before the person launches anyway.
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview({ skills: [
    { name: "pdf", resolved: true, reason: null },
    { name: "deploy", resolved: false, reason: "Found in ~/.claude/skills, which is not a directory Codex reads." },
  ] })); mount(); await flush();
  const list = screen.getByTestId("launch-skills");
  expect(list.textContent).toContain("pdf");
  expect(list.textContent).toContain("named in the prompt");
  expect(list.textContent).toContain("deploy");
  expect(list.textContent).toContain("Found in ~/.claude/skills, which is not a directory Codex reads.");
  // Unresolved names do not stop the launch.
  expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled).toBe(false);
});

it("a_role_naming_no_skill_draws_no_skills_row", async()=>{
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview()); mount(); await flush();
  expect(screen.queryByTestId("launch-skills")).toBeNull();
});

it("the_pattern_sentence_is_drawn_beneath_the_runtime_and_route_lines_and_nothing_is_chosen", async () => {
  const sentence = "Maker-checker: Implementer on Claude, then Reviewer, whose Role holds no edit, when tests pass, by the Implementer role's rule. Change the rule in Settings.";
  const warning = "rule 'to Fixer' is not followed: this build follows only the first rule that names a Role in this project";
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ pattern: { kind: "maker_checker", sentence, warnings: [warning] } }));
  mount(); await flush();
  const line = screen.getByTestId("launch-pattern");
  expect(line.textContent).toContain(sentence);
  expect(line.textContent).toContain(warning);
  // Beneath the runtime line (`claude-code · /bin/claude`), in its mono style.
  const runtime = screen.getByText((_, node) => node?.tagName === "P" && (node.textContent ?? "").startsWith("claude-code"));
  expect(runtime.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(line.className).toContain("font-mono");
  // A sentence to read, never a choice: nothing in it can be pressed or picked.
  expect(line.querySelectorAll("button, input, select, [role=option], [role=switch]").length).toBe(0);
});

it("the_tool_line_lists_the_set_and_every_subtraction_with_its_source", async () => {
  // Spec 012 T022: the host's one sentence, drawn under the pattern line in its style.
  const line = "Reviewer: read, shell. Not in the Reviewer role: edit, web, mcp, subagent. Tervin passes --disallowed-tools for the built-in tools of each kind the Role lacks, and its PreToolUse hook refuses any call outside the Role, MCP tools included.";
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ tools: { kinds: ["read", "shell"], lacks: ["edit", "web", "mcp", "subagent"], line } }));
  mount(); await flush();
  const tools = screen.getByTestId("launch-tools");
  expect(tools.textContent).toBe(line);
  expect(screen.getByTestId("launch-pattern").compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(tools.className).toContain("font-mono");
  expect(tools.querySelectorAll("button, input, select, [role=option], [role=switch]").length).toBe(0);
});

it("a_refresh_that_changes_the_tools_holds_launch_until_they_are_read", async () => {
  // A Role widened in another window between the opening preview and the refresh docker's
  // answer asks for, with the prompt unchanged: the set Launch would hold is not the one read.
  const answered = deferred<api.IsolationStatus>();
  vi.spyOn(api, "isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api, "launchPreview")
    .mockResolvedValueOnce(preview({ tools: { kinds: ["read"], lacks: ["edit", "shell", "web", "mcp", "subagent"], line: "Reviewer: read." } }))
    .mockResolvedValue(preview({ preview_id: "preview-2", tools: { kinds: ["read", "edit", "shell", "web", "mcp", "subagent"], lacks: [], line: "Reviewer: read, edit, shell, web, mcp, subagent." } }));
  const launch = vi.spyOn(api, "taskLaunch").mockResolvedValue({} as api.Task);
  mount(); await flush();
  await act(async () => { answered.resolve({} as api.IsolationStatus); }); await flush();
  const button = screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent)
    .toBe("The Role's tools changed after this preview was drawn. Read them again before launching.");
  fireEvent.click(screen.getByRole("button", { name: "Read the new tools" }));
  expect(button.disabled).toBe(false);
  fireEvent.click(button); await act(async () => {});
  expect(launch).toHaveBeenCalledExactlyOnceWith({ taskId: "task-a", previewId: "preview-2" });
});

it("a_refresh_that_changes_only_the_permission_level_holds_launch_until_it_is_read", async () => {
  // #720: the level widened in another window while docker's answer was outstanding; prompt
  // and tool line unchanged, the permission note gone. Launch must not send the wider sandbox.
  const answered = deferred<api.IsolationStatus>();
  vi.spyOn(api, "isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api, "launchPreview")
    .mockResolvedValueOnce(preview({ ...reviewer("plan"), permission_note: "Codex runs read-only." }))
    .mockResolvedValue(preview({ ...reviewer("as_rules"), preview_id: "preview-2" }));
  const launch = vi.spyOn(api, "taskLaunch").mockResolvedValue({} as api.Task);
  mount(); await flush();
  await act(async () => { answered.resolve({} as api.IsolationStatus); }); await flush();
  const button = screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent)
    .toBe("The permission level, permission mode, mounts or isolation changed after this preview was drawn: Reviewer now runs as the rules say, in Worktree. Read them again before launching.");
  fireEvent.click(screen.getByRole("button", { name: "Read the new restrictions" }));
  expect(button.disabled).toBe(false);
  fireEvent.click(button); await act(async () => {});
  expect(launch).toHaveBeenCalledExactlyOnceWith({ taskId: "task-a", previewId: "preview-2" });
});

it("a_refresh_that_changes_the_isolation_holds_launch", async () => {
  const answered = deferred<api.IsolationStatus>();
  vi.spyOn(api, "isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api, "launchPreview")
    .mockResolvedValueOnce(preview({ isolation: "container" }))
    .mockResolvedValue(preview({ preview_id: "preview-2" }));
  mount(); await flush();
  await act(async () => { answered.resolve({} as api.IsolationStatus); }); await flush();
  expect((screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("button", { name: "Read the new restrictions" })).toBeTruthy();
});

it("a_refresh_that_changes_only_the_level_with_the_same_notes_holds_launch", async () => {
  const answered = deferred<api.IsolationStatus>();
  vi.spyOn(api, "isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api, "launchPreview").mockResolvedValueOnce(preview(reviewer("plan"))).mockResolvedValue(preview({ ...reviewer("ask"), preview_id: "preview-2" }));
  mount(); await flush();
  await act(async () => { answered.resolve({} as api.IsolationStatus); }); await flush();
  expect((screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement).disabled).toBe(true);
});

it("a_refresh_that_changes_the_profiles_permission_mode_or_a_mount_holds_launch", async () => {
  // Codex review of #720: a profile edited from read-only to workspace-write, or a mount
  // made writable, under the same tier. The worktree's own id changes on every preview.
  const profiles = (mode: string) => preview().profiles.map((entry) => ({ ...entry, permission_mode: mode }));
  for (const [first, second] of [
    [{ profiles: profiles("read-only") }, { profiles: profiles("workspace-write") }],
    [{ worktree: "/w/t1", mounts: ["/w/t1", "/data:ro"] }, { worktree: "/w/t2", mounts: ["/w/t2", "/data:rw"] }],
  ] as Partial<api.LaunchPreview>[][]) {
    cleanup(); vi.restoreAllMocks();
    const answered = deferred<api.IsolationStatus>();
    vi.spyOn(api, "isolationProbe").mockReturnValue(answered.promise);
    vi.spyOn(api, "launchPreview").mockResolvedValueOnce(preview(first)).mockResolvedValue(preview({ ...second, preview_id: "preview-2" }));
    mount(); await flush();
    await act(async () => { answered.resolve({} as api.IsolationStatus); }); await flush();
    expect((screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement).disabled, JSON.stringify(second)).toBe(true);
  }
});

it("a_refresh_that_only_moves_the_worktree_holds_nothing", async () => {
  const answered = deferred<api.IsolationStatus>();
  vi.spyOn(api, "isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api, "launchPreview").mockResolvedValueOnce(preview({ worktree: "/w/t1", mounts: ["/w/t1"] })).mockResolvedValue(preview({ worktree: "/w/t2", mounts: ["/w/t2"] }));
  mount(); await flush();
  await act(async () => { answered.resolve({} as api.IsolationStatus); }); await flush();
  expect((screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement).disabled).toBe(false);
});

it("an_edit_before_the_new_restrictions_are_read_keeps_launch_held", async () => {
  const answered = deferred<api.IsolationStatus>();
  vi.spyOn(api, "isolationProbe").mockReturnValue(answered.promise);
  vi.spyOn(api, "launchPreview").mockResolvedValueOnce(preview(reviewer("plan"))).mockResolvedValue(preview({ ...reviewer("as_rules"), preview_id: "preview-2" }));
  mount(); await flush();
  await act(async () => { answered.resolve({} as api.IsolationStatus); }); await flush();
  fireEvent.change(screen.getByLabelText("Branch"), { target: { value: "task/other" } }); await flush();
  const button = screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Read the new restrictions" }));
  expect(button.disabled).toBe(false);
});

it("the_orbit_sheet_lists_goal_command_line_checks_digest_and_what_leaves_the_machine_before_launch", async () => {
  const sheet: api.OrbitSheet = {
    goal: "Cache the reader\n\nThe reader rereads every file.\n\n- The reader keeps its cache across a restart\n- No file outside src/ changes",
    config: "version: 1\nproviders:\n  muse:\n    executable: /opt/muse/bin/muse\n",
    spec_path: "specs/018-orbit/spec.md",
    argv: ["orbit", "run", "--goal", "-", "--repo", "/repo", "--mode", "supervised", "--foreground", "--json"],
    line: "orbit run --goal - --repo /repo --mode supervised --foreground --json",
    checks: [{ name: "unit", command: "cargo test", tests_command: "cargo test -- --nocapture" }, { name: "build", command: "make build && test -f out", tests_command: null }],
    install_command: "pnpm install --frozen-lockfile",
    codex_eligible: false,
    codex: "The goal and the repository go to Claude through Orbit's workers; not to Codex, because .orbit/config.yaml does not set providers.codex.data_policy_eligible: true.",
    digest: "9f2c".padEnd(64, "0"),
    detach_offered: false,
    leaves: ["Orbit's workers run outside Tervin's hooks; Tervin holds none of their actions."],
    mode: "supervised",
  };
  const read = vi.spyOn(api, "orbitPreview").mockResolvedValue(sheet);
  const launch = vi.spyOn(api, "orbitLaunch").mockResolvedValue({ run_id: "orb-20261217-044000-a1b2c3" });
  const launched = vi.fn();
  render(<OrbitSheet taskId="task-a" returnFocusTo={null} onClose={() => {}} onLaunched={launched} />);
  await flush();
  expect(read).toHaveBeenCalledWith("task-a", "supervised", false);
  const dialog = screen.getByRole("dialog", { name: "Run with Orbit" });
  const text = dialog.textContent!;
  for (const said of [
    "Cache the reader", "The reader keeps its cache across a restart", "No file outside src/ changes",
    "specs/018-orbit/spec.md", sheet.line, "unit", "cargo test", "make build && test -f out",
    "pnpm install --frozen-lockfile", sheet.digest, sheet.codex, sheet.leaves[0]!,
    "cargo test -- --nocapture", "/opt/muse/bin/muse",
  ]) expect(text).toContain(said);
  // Each criterion is its own line, as the goal Orbit is sent writes it.
  expect(dialog.querySelector('[data-testid="orbit-goal"]')!.textContent).toBe(sheet.goal);
  // The whole file the digest is of, since Orbit reads more of it than the rows draw.
  expect(dialog.querySelector('[data-testid="orbit-config"]')!.textContent).toBe(sheet.config);
  // Detach is not offered where the service is not running.
  expect(screen.queryByLabelText("Detach")).toBeNull();
  // Nothing is spawned until the person presses Launch.
  expect(launch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Launch with Orbit" }));
  await act(async () => {});
  expect(launch).toHaveBeenCalledExactlyOnceWith("task-a", { mode: "supervised", digest: sheet.digest, detach: false, line: sheet.line, goal: sheet.goal });
  expect(launched).toHaveBeenCalledWith("orb-20261217-044000-a1b2c3");
});

it("doctor_runs_on_a_press_on_the_sheet_with_the_digest_shown_and_its_first_fix_holds_launch", async () => {
  const sheet: api.OrbitSheet = {
    goal: "Cache the reader", config: "version: 1\n", spec_path: null, argv: [], line: "orbit run --goal - --repo /repo --mode supervised --foreground --json",
    checks: [], install_command: null, codex_eligible: null, codex: "Nothing goes to Codex.", digest: "ab".repeat(32),
    detach_offered: false, leaves: [], mode: "supervised",
  };
  vi.spyOn(api, "orbitPreview").mockResolvedValue(sheet);
  const failing = { id: "claude", area: "providers", status: "fail", summary: "claude is not signed in", missing: null, fix: "Run claude login." };
  const doctor = vi.spyOn(api, "orbitDoctor").mockResolvedValue({ version: "0.4.1", ok: false, checks: [failing], failing: [failing], problem: null });
  const launch = vi.spyOn(api, "orbitLaunch");
  render(<OrbitSheet taskId="task-a" returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />);
  await flush();
  expect(doctor).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Check Orbit" }));
  await act(async () => {});
  expect(doctor).toHaveBeenCalledExactlyOnceWith(sheet.digest);
  const rows = screen.getAllByTestId("orbit-doctor-row").map((r) => r.textContent);
  expect(rows[0]).toContain("claude is not signed in");
  expect(rows[0]).toContain("Run claude login.");
  const button = screen.getByRole("button", { name: "Launch with Orbit" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Run claude login.");
  expect(launch).not.toHaveBeenCalled();
});

// Spec 045 T011: a launch on a host from the person's own ssh config.
const sshHost = (alias: string): api.SshHostInfo => ({ alias, hostname: null, user: null, port: null, identity_file: null, proxy_jump: null, proxy_command: null, forward_agent: null, request_tty: null, source_file: null, is_pattern: false });
const onHost: Partial<api.LaunchPreview> = {
  worktree: "/srv/app/.git/tervin-worktrees/tervin-terv-1-abcd1234",
  host: {
    alias: "build-box", repo: "/srv/app", worktree: "/srv/app/.git/tervin-worktrees/tervin-terv-1-abcd1234",
    session: "tervin-terv-1-abcd1234", command_line: "'sh' '-s'", stdin: "set -u\nrepo='/srv/app'\nTHE WHOLE SCRIPT\n",
    crosses: ["To your login shell on build-box, through your own ssh: 'sh' '-s'.", "The prompt (44 bytes) and nothing else; not gated by Tervin."],
    capability: { level: "partial", note: "observed with a stand-in agent on Ubuntu 24.04 with tmux 3.4, a virtual machine on one Mac; not yet with a real agent or across a closed lid" },
  },
};
const withHosts = () => useWorkspace.setState({ connections: { shells: [], ssh_hosts: [sshHost("build-box"), { ...sshHost("*.corp"), is_pattern: true }], ssh_warnings: [], multiplexers: [], wsl: [], tmux_control_mode: { level: "supported" } } as api.Connections });

it("a_host_launch_lists_the_alias_the_path_the_command_line_and_every_text_that_crosses", async () => {
  withHosts();
  const read = vi.spyOn(api, "launchPreview").mockImplementation(async (draft) => preview(draft.host ? onHost : {}));
  mount(); await flush();
  fireEvent.click(screen.getByRole("button", { name: "Where it runs" }));
  // A pattern stanza names no one host, so it is not offered.
  expect(screen.queryByRole("option", { name: "*.corp" })).toBeNull();
  fireEvent.click(screen.getByRole("option", { name: "build-box" }));
  fireEvent.change(screen.getByLabelText("Repository path on build-box"), { target: { value: "/srv/app" } });
  await flush();
  expect(read).toHaveBeenLastCalledWith({ taskId: "task-a", host: { alias: "build-box", repo: "/srv/app" } });
  const text = screen.getByRole("dialog").textContent ?? "";
  for (const said of ["build-box", "/srv/app/.git/tervin-worktrees/tervin-terv-1-abcd1234", "tervin-terv-1-abcd1234", "'sh' '-s'", "THE WHOLE SCRIPT", "not yet with a real agent", ...onHost.host!.crosses]) {
    expect(text).toContain(said);
  }
});

it("a_grill_and_a_handoff_offer_no_host", async () => {
  withHosts();
  vi.spyOn(api, "launchPreview").mockImplementation(async () => preview());
  const modal = (purpose?: "grill" | "handoff") =>
    <LaunchModal taskId="task-a" purpose={purpose} returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />;
  const view = render(modal());
  await flush();
  expect(screen.queryByRole("button", { name: "Where it runs" })).not.toBeNull();
  for (const purpose of ["grill", "handoff"] as const) {
    view.rerender(modal(purpose));
    await flush();
    expect(screen.queryByRole("button", { name: "Where it runs" })).toBeNull();
  }
});

it("nothing_is_sent_before_the_press", async () => {
  withHosts();
  vi.spyOn(api, "launchPreview").mockImplementation(async (draft) => preview(draft.host ? onHost : {}));
  const launch = vi.spyOn(api, "taskLaunch").mockResolvedValue(preview().task_id as never);
  mount(); await flush();
  choose("Where it runs", "build-box");
  fireEvent.change(screen.getByLabelText("Repository path on build-box"), { target: { value: "/srv/app" } });
  await flush();
  expect(launch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Launch agent" })); await act(async () => {});
  expect(launch).toHaveBeenCalledExactlyOnceWith({ taskId: "task-a", host: { alias: "build-box", repo: "/srv/app" }, previewId: "preview-1" });
});

// Spec 002 US1: the host's route, drawn beneath the runtime line; the modal chooses nothing.
const routed: api.RouteDecision = {
  runtime_id: "codex", profile_id: "codex", rule: "rule:debugging", overridden_rule: null, matched: "failing",
  sentence: "`Codex`, by rule `debugging` (keyword \"failing\").", warnings: ["Rule `docs` matched and was skipped: no profile runs `muse`."], unavailable: null,
};
const twoProfiles = (): Partial<api.LaunchPreview> => ({
  profiles: [...preview().profiles, { id: "codex", name: "Codex", runtime_id: "codex", models: [{ value: "codex-model", label: "Codex model" }], efforts: [], models_absent: null, default_model: "codex-model", located: { kind: "on_path", value: "/bin/codex" }, note: null, conversational: false, lifecycle_unmet: null, permission_mode: null }],
  profile_id: "codex", model: "codex-model", route: routed,
});

it("the_route_sentence_is_drawn_beneath_the_runtime_line_as_the_host_wrote_it", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview(twoProfiles())); mount(); await flush();
  const line = screen.getByTestId("launch-route");
  expect(line.textContent).toContain(routed.sentence);
  expect(line.textContent).toContain(routed.warnings[0]);
});

it("the_modal_opens_on_the_routed_profile_and_its_model", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview(twoProfiles())); mount(); await flush();
  expect(screen.getByRole("button", { name: "Agent profile" }).textContent).toContain("Codex");
  expect(screen.getByRole("button", { name: "Model" }).textContent).toContain("Codex model");
});

it("with_no_route_in_the_preview_no_sentence_is_drawn", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview()); mount(); await flush();
  expect(screen.queryByTestId("launch-route")).toBeNull();
});

it("the_modal_never_chooses_a_runtime_itself", async () => {
  const read = vi.spyOn(api, "launchPreview").mockResolvedValue(preview(twoProfiles()));
  const launch = vi.spyOn(api, "taskLaunch").mockReturnValue(new Promise(() => {})); mount(); await flush();
  expect(read).toHaveBeenLastCalledWith({ taskId: "task-a" });
  fireEvent.click(screen.getByRole("button", { name: "Launch agent" })); await act(async () => {});
  expect(launch).toHaveBeenCalledExactlyOnceWith({ taskId: "task-a", previewId: "preview-1" });
});

it("a_purpose_changed_on_an_open_modal_drops_the_preview_and_reads_one_for_the_new_purpose", async()=>{
  const read=vi.spyOn(api,"launchPreview").mockResolvedValue(preview());
  const view=render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />);
  await flush();
  expect(read).toHaveBeenLastCalledWith({taskId:"task-a"});
  view.rerender(<LaunchModal taskId="task-a" purpose="grill" returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />);
  expect(screen.getByRole("dialog").textContent).not.toContain(preview().prompt);
  await flush();
  expect(read).toHaveBeenLastCalledWith({taskId:"task-a",purpose:"grill"});
});

it("a_handoff_launch_shows_the_whole_bundle_before_consent", async () => {
  const packet = `Continue the parser.\n${"A line of the packet.\n".repeat(400)}## Left out\nNothing.`;
  const read = vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ prompt: packet, purpose_note: "Handoff: from Coder's Thread." }));
  const launch = vi.spyOn(api, "taskLaunch").mockReturnValue(new Promise(() => {}));
  render(<LaunchModal taskId="task-a" purpose="handoff" returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />);
  await flush();
  expect(read).toHaveBeenLastCalledWith({ taskId: "task-a", purpose: "handoff" });
  const dialog = screen.getByRole("dialog");
  expect([...dialog.querySelectorAll("pre")].map((el) => el.textContent)).toEqual([packet]);
  expect(dialog.textContent).toContain("Handoff: from Coder's Thread.");
  // It starts from a branch of this machine's own, so nothing says a remote is fetched.
  expect(dialog.textContent).not.toContain("fetches the configured remote");
  expect(launch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Launch agent" })); await act(async () => {});
  expect(launch).toHaveBeenCalledExactlyOnceWith({ taskId: "task-a", purpose: "handoff", previewId: "preview-1" });
});

const arenaPreview = (count: number, over: Partial<api.ArenaPreview> = {}): api.ArenaPreview => ({
  preview_id: "arena-1", max_lanes: 4, prompt: "One prompt for every lane.", launch_unmet: null,
  lanes: Array.from({ length: count }, (_, i) => {
    const letter = "abcd"[i]!;
    return { letter, preview: preview({ preview_id: `lane-${letter}`, branch: `task/parser-${letter}`, mounts: [`/repo/.worktrees/parser-${letter}`],
      model: i === 1 ? "model-b" : "model-a", tools: { kinds: [], lacks: [], line: `Tools of lane ${letter}` } }) };
  }), ...over,
});
const mountArena = (onLaunched: (task: api.Task, lanes?: api.LaneLaunched[]) => void = () => {}) =>
  render(<LaunchModal taskId="task-a" purpose="arena" returnFocusTo={null} onClose={() => {}} onLaunched={onLaunched} />);

it("an_arena_shows_each_lanes_agent_and_one_prompt_and_its_press_launches_exactly_the_lanes_shown", async () => {
  const single = vi.spyOn(api, "launchPreview");
  const read = vi.spyOn(api, "arenaPreview").mockImplementation(async (draft) => arenaPreview(draft.lanes.length));
  const task = { id: "task-a" } as api.Task;
  const lanes = [{ letter: "a", started: true, said: null }];
  const launch = vi.spyOn(api, "arenaLaunch").mockResolvedValue({ task, lanes });
  const launched = vi.fn();
  mountArena(launched); await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ taskId: "task-a", lanes: [{}, {}] });
  expect(screen.getAllByRole("region", { name: /^Lane / })).toHaveLength(2);
  // Two to four, the host's bound, and no way to ask for one or five.
  const group = screen.getByRole("group", { name: "Lanes" });
  expect([...group.querySelectorAll("button")].map((button) => button.textContent)).toEqual(["2", "3", "4"]);
  fireEvent.click(screen.getByRole("button", { name: "3" }));
  expect((screen.getByRole("button", { name: "Launch 3 agents" }) as HTMLButtonElement).disabled).toBe(true);
  await flush();
  choose("Model, lane C", "Model B"); await flush();
  const dialog = screen.getByRole("dialog").textContent!;
  for (const said of ["Tools of lane a", "Tools of lane b", "Tools of lane c", "task/parser-c", "/repo/.worktrees/parser-b", "own quota"]) expect(dialog).toContain(said);
  expect(dialog.split("One prompt for every lane.")).toHaveLength(2);
  // Nothing the arena cannot do is offered: a branch of one's own.
  expect(screen.queryByLabelText("Branch")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Launch 3 agents" })); await act(async () => {});
  const sent = launch.mock.calls[0]![0];
  expect(sent).toMatchObject({ taskId: "task-a", previewId: "arena-1" });
  expect(sent.lanes.map((lane) => lane.model)).toEqual([undefined, undefined, "model-b"]);
  expect(launched).toHaveBeenCalledExactlyOnceWith(task, lanes);
  expect(single).not.toHaveBeenCalled();
});

it("an_arenas_isolation_is_one_choice_for_every_lane_and_each_lane_shows_what_its_own_is", async () => {
  const detail = (image: string): api.IsolationDetail => ({
    image, digest: "sha256:1", destination: "this machine", network: "none", agent: "Codex", agent_in_image: null,
    git: "no .git", gate_note: null, widened: [], level: { level: "partial", note: "n" }, evidence: null,
  } as unknown as api.IsolationDetail);
  const read = vi.spyOn(api, "arenaPreview").mockImplementation(async (draft) => {
    const answer = arenaPreview(draft.lanes.length);
    answer.lanes.forEach((row, i) => {
      row.preview.isolation_options = [{ value: "worktree", label: "Worktree", unmet: null }, { value: "container", label: "Container", unmet: null }];
      if (draft.isolation === "container") Object.assign(row.preview, { isolation: "container", isolation_detail: detail(`image-${i}`) });
    });
    return answer;
  });
  const launch = vi.spyOn(api, "arenaLaunch").mockResolvedValue({ task: { id: "task-a" } as api.Task, lanes: [] });
  mountArena(); await flush();
  fireEvent.click(screen.getByRole("button", { name: "Container" })); await flush();
  expect(read.mock.lastCall?.[0]).toMatchObject({ isolation: "container" });
  expect(screen.getByRole("region", { name: "Lane A" }).textContent).toContain("Image: image-0");
  expect(screen.getByRole("region", { name: "Lane B" }).textContent).toContain("Image: image-1");
  // Said under its lane and nowhere as if it were every lane's.
  expect(screen.getByRole("dialog").textContent!.split("image-0")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Launch 2 agents" })); await act(async () => {});
  expect(launch.mock.calls[0]![0]).toMatchObject({ isolation: "container" });
});

it("a_handoff_goes_to_several_agents_only_once_a_person_adds_them", async () => {
  vi.spyOn(api, "isolationProbe").mockReturnValue(new Promise(() => {}));
  const single = vi.spyOn(api, "launchPreview").mockResolvedValue(preview());
  const read = vi.spyOn(api, "arenaPreview").mockImplementation(async (draft) => arenaPreview(draft.lanes.length));
  const launch = vi.spyOn(api, "arenaLaunch").mockResolvedValue({ task: { id: "task-a" } as api.Task, lanes: [] });
  render(<LaunchModal taskId="task-a" purpose="handoff" returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />);
  await flush();
  expect(single).toHaveBeenLastCalledWith({ taskId: "task-a", purpose: "handoff" });
  expect(read).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Launch agent" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "2" })); await flush();
  expect(read).toHaveBeenLastCalledWith(expect.objectContaining({ taskId: "task-a", handoff: true, lanes: [expect.anything(), {}] }));
  expect(screen.getAllByText("One prompt for every lane.")).toHaveLength(1);
  // It fetches nothing with several agents either.
  expect(screen.getByRole("dialog").textContent).not.toContain("fetches the configured remote");
  fireEvent.click(screen.getByRole("button", { name: "Launch 2 agents" })); await act(async () => {});
  expect(launch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ handoff: true, previewId: "arena-1" }));
});

it("an_arena_the_host_refuses_says_why_beside_the_disabled_press", async () => {
  vi.spyOn(api, "arenaPreview").mockResolvedValue(arenaPreview(2, { launch_unmet: "Lane B: Choose a model before launching." }));
  mountArena(); await flush();
  const button = screen.getByRole("button", { name: "Launch 2 agents" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(document.getElementById(button.getAttribute("aria-describedby")!)?.textContent).toBe("Lane B: Choose a model before launching.");
});

// Spec 003 T026. Its profile is written in the host's shape.
const muse = (over: Partial<api.LaunchProfile> = {}): Partial<api.LaunchPreview> => ({
  profiles: [...preview().profiles, { id: "muse", name: "Muse Code", runtime_id: "muse", models: [{ value: "muse-spark-1.3", label: "muse-spark-1.3" }], efforts: [], models_absent: null, default_model: "muse-spark-1.3", located: { kind: "on_login_path", value: "/opt/bin/muse" }, note: null, conversational: false, lifecycle_unmet: null, permission_mode: null, ...over }],
  profile_id: "muse", model: "muse-spark-1.3",
});
const modelRow = () => [...document.querySelectorAll("[data-slot=launch-choice]")].find((one) => one.textContent?.startsWith("Model"))!;

it("muse_models_are_their_own_group_named_muse_code", async () => {
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview(muse())); mount(); await flush();
  fireEvent.click(screen.getByRole("button", { name: "Model" })); await flush();
  const rows = screen.getAllByRole("option");
  expect(rows.map((one) => one.textContent)).toEqual(["muse-spark-1.3"]);
  expect(rows[0]!.parentElement!.firstElementChild!.textContent).toBe("Muse Code");
});

it("the_runtime_line_says_runs_on_muse_code_version_at_path", async () => {
  const found = (path: string) => ({ discovered: [{ runtime_id: "muse", display_name: "Muse Code", version: "1.5.5", path }], import_candidates: [] }) as unknown as api.AgentsDiscovery;
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview(muse()));
  useWorkspace.setState({ agentsDiscovery: found("/opt/bin/muse") });
  mount(); await flush();
  const line = () => document.querySelector("[data-located]")!.textContent;
  expect(line()).toBe("Runs on Muse Code 1.5.5 at /opt/bin/muse");
  // Another install's version is not this one's, and before discovery there is none to say.
  act(() => useWorkspace.setState({ agentsDiscovery: found("/usr/local/bin/muse") }));
  expect(line()).toBe("muse · /opt/bin/muse");
  act(() => useWorkspace.setState({ agentsDiscovery: null }));
  expect(line()).toBe("muse · /opt/bin/muse");
});

it("an_agent_this_mac_does_not_have_can_still_be_picked_for_a_host", async () => {
  const absent = { ...preview().profiles[0]!, id: "absent", name: "Only there", located: { kind: "not_installed" } as const, note: "Not installed on this Mac." };
  const read = vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ ...onHost, profiles: [...preview().profiles, absent] }));
  mount(); await flush();
  fireEvent.click(screen.getByRole("button", { name: "Agent profile" }));
  fireEvent.click(screen.getByRole("option", { name: "Only there" })); await flush();
  expect(read).toHaveBeenLastCalledWith({ taskId: "task-a", profileId: "absent" });
});

it("the_version_found_here_is_not_said_of_an_image_or_a_host", async () => {
  useWorkspace.setState({ agentsDiscovery: { discovered: [{ runtime_id: "muse", display_name: "Muse Code", version: "1.5.5", path: "/opt/bin/muse" }], import_candidates: [] } as unknown as api.AgentsDiscovery });
  for (const away of [{ isolation: "container" }, onHost] as Partial<api.LaunchPreview>[]) {
    vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ ...muse(), ...away })); mount(); await flush();
    expect(document.querySelector("[data-located]")!.textContent).toBe("muse · /opt/bin/muse");
    cleanup();
  }
});

it("an_empty_catalogue_says_muse_reported_no_models_and_launch_stays_enabled", async () => {
  // The host's own two sentences (`MuseRuntime::launch_options`), beside the row it adds for the
  // model the profile names, which is what Launch stays enabled on.
  const said = "Muse reported no models (catalogue: bundledCatalog).";
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview(muse({ models_absent: said }))); mount(); await flush();
  expect(modelRow().textContent).toContain(said);
  expect((screen.getByRole("button", { name: "Launch agent" }) as HTMLButtonElement).disabled).toBe(false);
});

it("an_unread_catalogue_says_the_models_have_not_been_read_and_never_that_muse_reported_none", async () => {
  const said = "Muse's models have not been read since Tervin started. A launch uses the model its profile names.";
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview(muse({ models_absent: said }))); mount(); await flush();
  expect(modelRow().textContent).toContain(said);
  expect(modelRow().textContent).not.toContain("reported no models");
});
