import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import * as api from "./api";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));

it("the_orbit_commands_name_the_task_and_only_launch_carries_the_sheet", async () => {
  const taskId = "task_1";
  const shown: api.OrbitShown = {
    mode: "supervised", digest: "abc", detach: false, line: "orbit run --goal -", goal: "Cache the reader",
  };
  await api.orbitDoctor();
  await api.orbitInit();
  await api.orbitPreview(taskId, shown.mode, shown.detach);
  await api.orbitLaunch(taskId, shown);
  await api.orbitResume(taskId);
  await api.orbitRefresh(taskId);
  await api.orbitRuns();
  await api.orbitReport(taskId);
  await api.orbitVerify(taskId);
  expect(vi.mocked(invoke).mock.calls).toEqual([
    ["orbit_doctor", { digest: undefined }],
    ["orbit_init"],
    ["orbit_preview", { taskId, mode: "supervised", detach: false }],
    ["orbit_launch", { taskId, shown }],
    ["orbit_resume", { taskId }],
    ["orbit_refresh", { taskId }],
    ["orbit_runs"],
    ["orbit_report", { taskId }],
    ["orbit_verify", { taskId }],
  ]);
});

it("both_ways_to_approve_keep_the_override_separate_from_the_note", async () => {
  const orbitOverride = { reason: "The check is flaky on CI only", tree_hash: "a".repeat(40) };
  await api.taskVerdict("t", "approve", "ready", undefined, orbitOverride);
  await api.gateAnswer("g", "approve", "ready", undefined, orbitOverride);
  expect(invoke).toHaveBeenCalledWith("task_verdict", {
    taskId: "t", verdict: "approve", note: "ready", head: undefined, orbitOverride,
  });
  expect(invoke).toHaveBeenCalledWith("gate_answer", {
    id: "g", outcome: "approve", note: "ready", head: undefined, orbitOverride,
  });
});
