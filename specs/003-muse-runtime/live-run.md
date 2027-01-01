# The one live run

What T002, T012, T020, T024, T029 and T045 waited for, in one command. **It was run on 2026-12-29**, with
the owner's word, on Muse 1.5.5; `research.md` R12 has what it said. It
spends model turns on the Muse account you are signed in to, so another run, on a newer Muse, is again the owner's to allow.

## Before

- `muse` 1.5.5 on the PATH and signed in. Tervin does not sign in and does not read your
  credentials: `muse` does, as it does in a terminal.
- Your Muse configuration is used as it is. A saved Muse rule that allows `touch` would settle the
  request before Tervin sees it; the record then says `resolvedBy "policy"`, and the run says
  nothing about the profile.

## The command

```sh
TERVIN_LIVE_MUSE=1 cargo test -p agent-runtime --test muse_session --test muse_echo -- \
  --nocapture --test-threads=1 the_real_host_asks whether_input_tokens a_projects_skill_loads
```

Keep the two `--test` names and the three filters: `TERVIN_LIVE_MUSE=1` also switches on
`muse_starts_each_command_in_a_fresh_shell` in `fresh_shell.rs`, which is another spec's and costs
two turns more.

**Model**: `muse-spark-1.3`, or the one in `TERVIN_LIVE_MUSE_MODEL`. It was in the catalogue 1.4.20
answered, and it ran on 1.5.5. A model Muse does not have fails the launch or the turn, and
its words are printed.

**Turns**: three expected, four at most. One turn may be several model calls. Every launch runs in
a new temporary directory, empty but for the skill the last test writes, and every request Muse makes is refused. Muse keeps the sessions in
its own history. Each turn has five minutes.

| Test | Turns |
|---|---|
| `the_real_host_asks_and_a_denied_command_leaves_no_file` | 1 on `:ask-me`; 1 more on `:read-only` only if the first did not ask |
| `whether_input_tokens_includes_cached_tokens_is_recorded_from_one_real_turn` | 2, in one session: the second is the one that may have a cached prompt |
| `a_projects_skill_loads_only_on_a_host_started_to_trust_the_workspace` | 0: echo provider, empty configuration, no network |

## What each outcome decides

Copy the `RECORD` lines into `research.md`. They name counts, profiles and Muse's own words, and no
path or account. The Muse version and schema must be 1.5.5's: on another schema the bridge stays Partial
whoever was credited, and the test fails and prints which.

The gate is read for **the one command the prompt names**, by its approval id. A refusal of anything else
counts as nothing.

| The run says | Then |
|---|---|
| `:ask-me`: `the command itself Credited`, the file does not exist, `bridge Supported` | **T002** and **T020** done. `:ask-me` is the profile; **T012** registers `MuseRuntime::new().with_gating_profile(":ask-me")` |
| `:ask-me`: `NeverAsked`, then `:read-only`: `Credited` | **T002** and **T020** done with `:read-only`. T012 registers that one, and `docs/AGENTS.md` says that a `touch` in the workspace was seen to ask; not that every write does |
| Both `NeverAsked` | The test fails. Muse stays unregistered. No file: the model did not run that exact command, so nothing was learnt; run it once more. A file, and a `resolvedBy "policy"` line or a saved rule that allows `touch`: your own rule let it run, so nothing was learnt about the profile. A file and neither of those: no profile gates, and T012 is closed as not possible |
| Asked, refused, and the file exists | The test fails. The gate does not hold. Muse stays unregistered, and it is a defect to report |
| `NotCredited`, or the bridge is not `Supported` | The test fails, and the bridge's own sentence says whether the schema differs or Muse did not credit the refusal. T012 waits until it is known why |
| An `approval/resolved` with `resolvedBy "llmJudge"` | **T045**: the judge can settle a stage first on that profile. T012 may still register it, and the panel must say so. An `approval/reviewing` alone shows only that it looked |
| `inputTokens excludes cachedTokens` | **T024**: `input_tokens` is `inputTokens` |
| `inputTokens includes cachedTokens` | **T024**: `input_tokens` is `inputTokens` minus `cachedTokens` |
| `promptTokens is neither sum`, or no call with all three counts and a cached prompt | The test fails and `input_tokens` stays absent |
| Skills: absent untrusted, present trusted | **T029**'s premise holds: the flag is what loads a project's skills, so the consent guards something |
| Skills: present in both | The test fails. Muse loads project skills without trust, and US4.2 is wrong as written |

**Not settled by it**: whether a request left pending is asked again on resume (T025, T043), a
question from a real turn (T034's countdown), and `muse acp` (T044, which
`muse_starts_each_command_in_a_fresh_shell` can show).
