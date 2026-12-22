# Plan: bounded runs end what they started (#116), and a sidecar's nonce needs its process tree (#142)

Both only narrow. The owner took both recommended answers on 2026-12-22.

## 1. `run_bounded` and `run_briefly_bounded` (`crates/tervin-core/src/binaries.rs`)

**Today** a stop kills the program Tervin spawned. A shell shim's `node` child runs on.

**Change.** The child is started with `setsid`, and a stop (deadline or output bound) sends SIGKILL
to its process group, then reaps it.

- *A session, not only a group.* Three callers run `$SHELL -ic` or `-lic`. With a controlling
  terminal, an interactive zsh in a group that is not in front stops itself: observed on a
  pseudo-terminal, `zsh -ic 'echo hi'` with `setpgid` alone never answered, and with `setsid` it did.
- *No reused id is signalled.* The group is signalled only while the child is unreaped. Once a
  wait has answered, or has failed, no group is signalled.
- *A child that exited is as before.* What it left running is left running.
- *A caller that set its own group.* `setsid` is refused to a group leader; the child then already
  leads the group a stop needs, so it is started. No caller does this today.

**What is left.** A descendant that moved to a group or session of its own is not reached.
Three other bounded runs are copies of their own and are not changed here: `shell-integration`'s
`completion.rs` and `aliases.rs`, and `git-service`'s `output_within`, which sends SIGTERM on purpose.
A Ctrl-C typed at a terminal Tervin was started from no longer reaches these children.

**Callers read**: the login PATH probe, `login_env_var`, `candidates_from_aliases`, isolation's
docker calls, `cargo metadata`, host plugin lists, `stack-partner check`, Proofmesh's export, MCP
listing, `repo list` and JSON verbs, provider status, publish guard, stack doctor, graph and tool
versions, toolchain versions, Unknot, Proofmesh verification, Warden. None reads a terminal, sets
a group, or needs to share Tervin's.

## 2. A sidecar's nonce under the wide access mode (`crates/tervin-app/src/ctl.rs`)

**Today** `descent` returns early under `same-user`: any program holding the nonce, which sits in
the sidecar's environment where any program running as the person can read it, acts and draws under
the sidecar's name.

**Change.** The early return goes. Under either mode a live nonce is honoured only from the process
Tervin started for that launch or one descended from it (`peer::judge`, by id and start time), and
a refusal is the same audit pair. The refusals stop offering the wide mode, which no longer helps.
Requests without a nonce are judged by `admit` as before.

**What is left.** A program the sidecar starts, or hands its connection to, speaks as the sidecar.
A child of the sidecar that detached from it (its parent is launchd) is refused under either mode;
before, the wide mode answered it.
