# Part 4 (#214), review round 1

Codex exec, codex-cli 0.172.0, model_reasoning_effort=high, read-only. Verdict as returned:

**NO-GO.** The held root blocks the directory-to-symlink swap in the integration test. The second walk cannot guarantee containment through creation, truncation, writing, or cleanup.

| Rating | Finding |
|---|---|
| P1 | Approve `/p/src/f` for an existing writable file. If `src` moves to `/outside/src` after the final identity check, `ftruncate` and `write_all` act on `/outside/src/f` and report success. [Write after validation](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:2374) |
| P1 | Approve `/p/src/new/f` with `new` absent. If the held `src` moves outside during the first walk, `mkdirat` creates `new` outside and `openat` can create `f` there. Even when revalidation refuses the write and cleanup removes `f`, the outside directory remains. [Creation before validation](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:2323) |
| P1 | Approve `/p/src/f` with `f` absent. If `src` moves outside after creation, revalidation fails. If another file replaces `f` between cleanup’s identity check and `unlinkat`, cleanup deletes the replacement outside. [Cleanup](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:2366) |
| P1 | Two approved writes to the same absent `/p/f` can both observe `ENOENT`. The first creates it and the second returns `EEXIST`. Previously both could succeed. [Exclusive create](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:2340) |
| P1 | With `/p/alias` already a symlink to absent `/p/new`, an approved write to `/p/alias` used to create `/p/new`. With no change during approval, it now fails at `O_NOFOLLOW`. [Leaf open](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/src/acp/mod.rs:2337) |

**P3 — Test fidelity.** The arbiter performs the intended swap, but the assertions also pass if the request fails before approval. The fixture sends `s1` despite negotiating `fake-session-1`. Use the fixture’s session ID and assert that `src` became the symlink. [Request](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/tests/acp_session.rs:350) · [Assertions](/Users/quintinbotes/projects/tervin-fix-adapter-approvals/crates/agent-runtime/tests/acp_session.rs:2830)

On inspection, ordinary nested creation, existing-file permissions, search-only directories on macOS, and successful writes’ created/modified distinction are preserved. Container, denied, and unanswered requests still exit before mutation. The separately documented hard-link exposure remains. I did not rerun tests in the read-only checkout.
## Answer

- P1, a move after the final check (write) and during the walk (`mkdirat`, create): the parent chain is now checked before anything is made at the file's name as well as after the open. What remains is a sample, as `workspace_dir` (#252) accepts, and AGENTS.md now says so: a directory moved out in the instant between the last check and the write takes the write with it. No call on macOS confines a write across a concurrent rename; the race #214 names, with the whole approval to run in, is closed, and every write reaches only what the walk found below the held root, never through a link.
- P1, cleanup race: taken by removing the cleanup. Nothing is removed on refusal.
- P1, two writes to one new file: taken. On `EEXIST` the file is opened instead.
- P1, a dangling link at the name: the new refusal is a fix. Before, `dangling.md -> /outside/new.md` passed `resolve_in_project` (kept by name) and `fs::write` followed it, making a file outside with no race. The unit test now asserts it is refused and nothing is made outside.
- P3, test fidelity: taken. The scenario sends the negotiated session id, and the test asserts `src` became the link.
