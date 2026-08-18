# Spec 27 — Local model endpoints: persist them, and find more of them

Raised by the owner: *"Did you fix the discovery of agents on local like claude or codex
or others like lm studio and hugging face and all others?"*

Two defects, confirmed at the source on 2026-08-18 before this spec was written. Neither
is a missing feature; both are a feature that half-works and does not say so.

## Context

**An endpoint the user adds by hand is gone on the next launch.**
`agents_add_local_model` (`crates/tervin-app/src/commands.rs:3141`) calls
`state.agents.write().add_local_model(...)`, and that function
(`crates/agent-runtime/src/registry.rs:131-143`) does only `self.runtimes.retain(...)`
followed by `self.runtimes.push(...)` — an in-memory `Vec`. Nothing on that path writes to
disk. The user fills in a name and an address, sees it work, quits, and it is not there.

The machinery it should be using is next door and already correct:
`ProfileConfig::save()` (`crates/agent-runtime/src/profile.rs:347`) writes
`config_dir()/agents.toml` through `tervin_core::paths::write_private`, and
`agents_save_profiles` — defined immediately below `agents_add_local_model` in the same
file — already does this for profiles.

**Only four endpoints are probed.** `known_local_endpoints()`
(`crates/agent-runtime/src/local/mod.rs:68`) lists LM Studio `:1234`, Ollama `:11434`,
vLLM `:8000`, llama.cpp `:8080`. Its own doc comment already concedes the shape of the
problem: *"This list is a convenience, not a limit."*

## Slices

### 27.1 — A hand-added endpoint survives a restart

Give local endpoints a persisted home and load them into the registry at startup.

**The constraint that decides the design, and it is not negotiable.**
`agents_add_local_model` takes `api_key: Option<String>`. **Do not persist that value.**
The decision on record (`docs/v1/RESUME.md`, "Decisions taken") is that the macOS Keychain
is the wrong answer for an unsigned app, and that what Tervin stores is the *name* of an
environment variable whose value is read from the environment at use time. Writing a
bearer token in plaintext into `agents.toml` would be a new secret-at-rest path and is
exactly what that decision forbids. If the UI currently collects a key rather than a
variable name, that is part of this slice: collect the name, and say in the field what it
is for.

A key already typed into the running process keeps working for that session — dropping it
on the floor would be a regression dressed up as a fix — but it is not what gets written.

*Exit:* a test adds an endpoint, drops and rebuilds the registry from disk, and finds the
endpoint present with its address intact and no key in the file. Asserting the *absence*
of the secret is the load-bearing half: `grep` the written file for the token and fail if
it is there.

### 27.2 — Say what is actually listening, or do not name it

Extend the probed set. Candidates, all OpenAI-compatible: Jan `:1337`, GPT4All `:4891`,
KoboldCpp `:5001`, text-generation-webui `:5000`, LiteLLM proxy `:4000`, LocalAI,
`mlx-lm`, and HF TGI.

**The port collisions are the design question, not a list to type.** LocalAI, `mlx-lm` and
HF TGI all default to `:8080`, which llama.cpp already claims. Printing "llama.cpp server"
because something answered on `:8080` is the honesty rule broken in the one panel whose
whole job is to report what is there. Two acceptable answers, and a third needs an
argument: identify the server from what it returns (`/v1/models`, a `Server` header, a
product-specific route), or name the row after the address rather than after a product
Tervin cannot prove is behind it.

A row may say "something OpenAI-compatible is answering on 127.0.0.1:8080". It may not
guess which product that is.

*Exit:* a test drives a real hand-written HTTP server on a chosen port — the way
`agent-runtime`'s existing SSE tests do, not a mock of the client — and asserts that two
different servers on the same port produce two different rows, and that an unidentifiable
one is named by address rather than by a guessed product.

### 27.3 — Claude Code and Codex are a different question, and the answer is already no

The owner's question named `claude` and `codex` alongside LM Studio. Those are not
endpoints; they are binaries, and they resolve through `tervin_core::binaries`, which spec
11.5b already fixed. Confirm rather than assume: check that a binary reachable only
through the login shell's PATH — which is what any per-user install looks like to a `.app`
launched from Finder — is found by the same resolution the GUI uses, and if it is, this
slice changes nothing and says so.

The install route is not the variable it first looked like. This spec was drafted naming
Homebrew as the install route, and on the machine that raised the question `claude` is
`~/.local/bin/claude`, a symlink into `~/.local/share/claude/versions/` written by the
native installer, while `codex` is not installed at all. Naming a package manager would
have tested one directory and proved nothing about the other; the question that survives
either install is whether the discovery row and the launch name are one answer.

*Exit:* either a defect is found and fixed, or a written statement that the binary path
was re-checked, with what was run — including, per binary, whether it could be checked on
the machine that ran it. A binary that is absent is an unverified answer written down, not
a green tick.

**Answered.** No defect: `an_agent_the_owner_named_is_found_by_the_same_resolution_a_launch_uses`
passes, and nothing was changed. The statement the criterion asks for is
[docs/TESTING.md § "A binary an agent runs from, re-checked per machine"](../../TESTING.md#a-binary-an-agent-runs-from-re-checked-per-machine),
which names all six binaries, the two that could be checked on this machine and the four
that could not, and records the same test run a second time against `launchd`'s
`/usr/bin:/bin:/usr/sbin:/sbin` — which is the environment the claim is actually about,
and which the ordinary run does not exercise. The test's own `println!` is not that
statement: it vanishes with the run, and a green suite reporting four unverified answers
is exactly what this criterion was written against.

## Verification

```sh
cargo test --workspace --no-fail-fast
pnpm exec vitest run
```

Manual: add an endpoint in Settings, quit, relaunch, confirm it is still listed. That is
the whole bug, and it needs a window.
