# feat-proofmesh-agents: an agent's own Proofmesh work, for every runtime (#344, #343)

Built on feat-proofmesh-fresh (348ba408).

## What changes

1. **Verification recipes (#344 part 3).** Protected: two new IPC commands.
   - `proofmesh_recipe(id)`: reads the recipe from the person's Proofmesh for the open project with
     `get_verification` (added to `READ_TOOLS`, now eight; it is a read in Proofmesh's own
     classification). Runs nothing. The id is held to `vr_[A-Za-z0-9]{1,64}` before anything is sent.
   - `proofmesh_recipe_run(id, binding_hash)`: reads the recipe again, refuses where the hash differs
     from the one the window showed or the state is not `prepared`, then for `approve` and then `run`:
     `work::permit` (Rules, as the person's own press, the pull-request route), the CLI through
     `Program::command()` (cleared environment), and one Ledger row each, `Actor::Human` with the
     gate permit returned. A Rules refusal starts nothing and writes no row (as a pull request's).
     The run is waited for its recipe's `timeout_s` (capped at an hour) plus a minute.
   - The ledger gains an eighth moment (ledger.rs header and ARCHITECTURE move with it).
   - UI: the Thread row of a successful `prepare_verification` call to Proofmesh's server gets
     "Read the recipe"; the binding (indented JSON, bidi and zero-width characters escaped) is drawn,
     and only then "Approve and run", which names the binding hash.
2. **The agent's own check for ACP and Codex (#344).** Protected: the agent-runtime normalisers.
   One function (`agent_runtime::mcp::proofmesh_summary`) reads a verdict (and a recipe id) from a
   call to Proofmesh's own server only: `proofmesh` (Tervin's offer) or `plugin_proofmesh_proofmesh`
   (Claude Code's plugin). Claude Code: `mcp__<server>__<tool>`. Codex: the `mcpToolCall` item's
   server, tool and `result.content`. ACP: the name in `_meta.claudeCode.toolName` or the title, and
   ACP's nested `{"type":"content","content":{...}}` is now read as text. The window ties the chip
   to the same server names.
3. **Freshness (#343) on Review's deletions and the approval impact line.** UI only: `ProofmeshFresh`
   under a file's deletion check, and inside the approval impact line's disclosure once opened (the
   two lines kept for it never move, and a closed line runs no `proofmesh status`).

## Left out

- An ACP agent that names an MCP tool only in a title of another shape (for example "Tool:
  proofmesh/verify_claim") draws no chip; the protocol has no tool name.
- A recipe already approved outside Tervin cannot be run from it: only `prepared` is offered.
- Freshness is the open project's, as for Reach; a Thread in another project's worktree shows the
  open project's staleness.
