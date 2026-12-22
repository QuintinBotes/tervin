-- A finished fleet, for `tests/e2e/fleet-scale.e2e.ts` (spec 010 T049).
--
-- The caller first makes `temp.fleet(threads, calls)` with one row. Every Thread then gets a
-- `thread.started` and `calls` finished tool calls, a second apart. Stamped now, because
-- retention removes events by age and the window reads the newest Threads.
--
-- It restates the shape of two tables, so `crates/block-engine/tests/fleet_seed.rs` runs this
-- file against a store the product opened and reads the rows back through it.

INSERT INTO threads (id, updated_at, state, json)
WITH RECURSIVE t(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM t, temp.fleet WHERE n + 1 < threads),
  clock(now) AS (SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
SELECT printf('fleet_%04d', n), now, '"completed"',
  json_object(
    'id', printf('fleet_%04d', n),
    'agent', json_object('runtime_id', 'claude-code', 'display_name', 'Claude Code', 'tier', 'structured'),
    'state', 'completed',
    'project', NULL, 'cwd', '/', 'git_branch', NULL, 'worktree', NULL, 'host', 'local',
    'task_title', printf('synthetic %d', n),
    'lineage', json_object('parent', NULL, 'children', json_array()),
    'pane_id', NULL, 'resume_id', NULL, 'permission_mode', 'default',
    'created_at', now, 'updated_at', now,
    'cost', json_object(),
    'counts', json_object('events', 0, 'blocks', 0, 'files_changed', 0, 'diagnostics', 0, 'tests', 0, 'pending_approvals', 0))
FROM t, clock;

INSERT INTO events (id, thread_id, ts, kind, runtime_id, summary, payload, links)
WITH RECURSIVE t(n) AS (SELECT 0 UNION ALL SELECT n + 1 FROM t, temp.fleet WHERE n + 1 < threads),
  -- Step 0 starts the Thread; a call is an odd step and the even one after it.
  s(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM s, temp.fleet WHERE i < calls * 2),
  step(n, i, kind, payload) AS (
    SELECT n, i,
      CASE WHEN i = 0 THEN 'thread.started' WHEN i % 2 = 1 THEN 'tool.requested' ELSE 'tool.completed' END,
      CASE
        WHEN i = 0 THEN json_object('type', 'thread.started', 'tier', 'structured')
        WHEN i % 2 = 1 THEN json_object('type', 'tool.requested', 'tool_use_id', printf('call_%d_%d', n, i),
          'tool_name', 'Bash', 'input_summary', 'cargo test')
        ELSE json_object('type', 'tool.completed', 'tool_use_id', printf('call_%d_%d', n, i - 1),
          'tool_name', 'Bash', 'is_error', json('false'), 'output_summary', '', 'duration_ms', 1000)
      END
    FROM t, s)
SELECT printf('fleet_%04d_%03d', n, i), printf('fleet_%04d', n),
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now', printf('-%d seconds', (SELECT calls * 2 FROM temp.fleet) - i)),
  kind, 'claude-code', kind, payload, '[]'
FROM step ORDER BY n, i;
