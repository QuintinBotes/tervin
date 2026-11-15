/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { LaunchModal } from "./LaunchModal";

const preview = (over: Partial<api.LaunchPreview> = {}): api.LaunchPreview => ({
  preview_id: "preview-1", task_id: "task-a", task_title: "Implement parser", task_key: "TERV-1",
  profiles: [{ id: "claude", name: "Claude", runtime_id: "claude-code", models: [{ value: "model-a", label: "Model A" }, { value: "model-b", label: "Model B" }], default_model: "model-a", located: { kind: "on_path", value: "/bin/claude" }, note: null, conversational: false, lifecycle_unmet: null }],
  roles: [{ id: "implementer", name: "Implementer", colour: "#888888", default_mode: "single_agent" }],
  profile_id: "claude", model: "model-a", role_id: "implementer", isolation: "worktree", branch: "task/parser", base_branch: "main", base_sha: "abc123", base_choices: ["main", "develop"], fetch_note: "Fetched origin.", worktree: "/repo/.worktrees/task-parser", mounts: ["/repo/.worktrees/task-parser"], cost_basis: "Prices are not available until phase 4.",
  isolation_options: [{ value: "worktree", label: "Worktree", unmet: null }, { value: "container", label: "Container", unmet: "Container isolation is phase 4." }, { value: "gvisor", label: "gVisor", unmet: "gVisor isolation is phase 4." }],
  prompt: "Implement the parser from the approved Spec.", launch_unmet: null, approval_note: "Merge approval is required; changing this is not implemented.", ...over,
});
function deferred<T>() { let resolve!: (value:T)=>void; const promise=new Promise<T>((r)=>{resolve=r;}); return {promise,resolve}; }
const flush = async (ms = 150) => { await act(async()=>{vi.advanceTimersByTime(ms);}); };
const mount = () => render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={() => {}} onLaunched={() => {}} />);
beforeEach(()=>{ vi.useFakeTimers(); useWorkspace.setState({ projectSwitches: 0, environment: null }); });
afterEach(()=>{ cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

it("waits_150ms_before_fetching_and_names_the_host_commit_prompt_and_absences", async()=>{
  const read=vi.spyOn(api,"launchPreview").mockResolvedValue(preview()); mount();
  expect(screen.getByRole("dialog").textContent).toContain("fetch");
  await flush(149); expect(read).not.toHaveBeenCalled(); await flush(1);
  expect(read).toHaveBeenCalledExactlyOnceWith({taskId:"task-a"});
  expect(screen.getByRole("dialog").textContent).toContain("abc123");
  expect(screen.getByRole("dialog").textContent).toContain("/bin/claude");
  expect(screen.getByRole("dialog").textContent).toContain("Prices are not available until phase 4.");
  expect(screen.getByRole("dialog").textContent).toContain(preview().prompt);
  expect(screen.getByRole("button",{name:/Container/}).textContent).toContain("phase 4");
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

it("each_selector_retires_the_approved_preview_until_its_own_answer_arrives", async()=>{
  const read=vi.spyOn(api,"launchPreview").mockResolvedValue(preview({
    profiles: [...preview().profiles, {...preview().profiles[0]!, id:"other", name:"Other"}],
    roles: [...preview().roles, {...preview().roles[0]!, id:"reviewer", name:"Reviewer"}],
  }));
  mount(); await flush();
  for (const [label, choice, field, value] of [
    ["Model", "Model B", "model", "model-b"],
    ["Agent profile", "Other", "profileId", "other"],
    ["Role", "Reviewer", "roleId", "reviewer"],
    ["Base branch", "develop", "baseBranch", "develop"],
  ] as const) {
    fireEvent.click(screen.getByRole("button", {name:label}));
    fireEvent.click(screen.getByRole("option", {name:choice}));
    expect((screen.getByRole("button",{name:"Launch agent"}) as HTMLButtonElement).disabled,`${label} kept stale launch consent`).toBe(true);
    const before=read.mock.calls.length; await flush(149); expect(read).toHaveBeenCalledTimes(before);
    await flush(1); expect(read.mock.lastCall?.[0]).toMatchObject({[field]:value});
  }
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
  // `null` because this host answer names no Role. The second argument is ruling R5's word,
  // and the claim that it is resolved against the host's Task rather than the draft is the
  // test below.
  expect(done).toHaveBeenCalledExactlyOnceWith(task, null); expect(close).toHaveBeenCalledTimes(1);
});

it("hands_the_launched_roles_own_name_to_the_caller_because_nothing_else_on_this_side_has_it",async()=>{
  // A `Task` carries a `role_id` and the board's listing carries nothing else, so the
  // preview this dialog fetched is the only place a Role's *name* exists on this side.
  // `useBoard` is what puts it on the Thread the launch started; ruling R5 refuses to draw
  // an id as a label, so without this argument the link has no word to carry.
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview());
  const task={id:"task-a",status:"in_progress",thread_id:"thread-1",role_id:"implementer"} as api.Task;
  vi.spyOn(api,"taskLaunch").mockResolvedValue(task);
  const done=vi.fn();
  render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={()=>{}} onLaunched={done} />); await flush();
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Launch agent"}));});
  expect(done).toHaveBeenCalledExactlyOnceWith(task,{id:"implementer",name:"Implementer",colour:"#888888",default_mode:"single_agent"});
});

it("reports_no_role_for_one_the_preview_this_window_holds_never_listed",async()=>{
  // The absence, and it is not hypothetical: a Role created on the board after this preview
  // was composed is one this dialog was never told the name of. R5's answer is the absence
  // of the element rather than a guess, so `null` travels and the card draws no role word.
  vi.spyOn(api,"launchPreview").mockResolvedValue(preview());
  const task={id:"task-a",status:"in_progress",thread_id:"thread-1",role_id:"archaeologist"} as api.Task;
  vi.spyOn(api,"taskLaunch").mockResolvedValue(task);
  const done=vi.fn();
  render(<LaunchModal taskId="task-a" returnFocusTo={null} onClose={()=>{}} onLaunched={done} />); await flush();
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Launch agent"}));});
  expect(done).toHaveBeenCalledExactlyOnceWith(task,null);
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
  // nothing about why. Where the host reports no models for a profile, the sentence goes
  // where the picker would have been, and it names what the launch will use instead.
  const silent = { ...preview().profiles[0]!, id: "silent", name: "Silent", models: [], default_model: null, note: null };
  vi.spyOn(api, "launchPreview").mockResolvedValue(preview({ profile_id: "silent", model: null, profiles: [silent] }));
  mount(); await flush();
  expect(screen.queryByRole("button", { name: "Model" })).toBeNull();
  expect(screen.getByRole("dialog").textContent).toContain(
    "This runtime publishes no model list. The launch uses the profile's own model, or the runtime's default.",
  );
});
