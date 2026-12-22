/** An arena's rows for the tests of the three surfaces that draw them (spec 031). */
import type * as api from "../../lib/api";

export const lane = (letter: string, over: Partial<api.ArenaLane> = {}): api.ArenaLane => ({
  letter, thread_id: `thr_${letter}`, profile_id: "claude", profile_name: "Claude", runtime_id: "claude-code",
  model: `model-${letter}`, effort: null, branch: `tervin/a-${letter}`, worktree: `/repo/.worktrees/a-${letter}`,
  port: null, prompt_sha256: "same", outcome: "running", claimed_at: "2026-12-22T09:00:00Z", ended_at: null,
  note: null, ...over,
});

export const arena = (over: Partial<api.Arena> = {}): api.Arena => ({
  id: "arena_1", task_id: "a", base_sha: "a".repeat(40), reserved_at: "2026-12-22T09:00:00Z",
  picked: null, picked_at: null, closed_at: null, verdict: null, lanes: [lane("a"), lane("b"), lane("c")], ...over,
});
