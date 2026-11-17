# Spec 033 code review, round 1

Run on 2026-11-17 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-033-code-review-brief.txt` (codex-cli 0.169.0; 156,369 tokens) against 8bcfa75e on wave-3-protocol-currency-2. The final answer is recorded below unedited. Its P1 is issue #213, confirmed from the source.

```

Static, read-only review of `dc53b498..HEAD`. I read the eight commits and changed no files or used the network. I did not run tests because these tests create files and subprocesses.

1. **Option selection**

   No option with a missing, unknown, `allow_always`, or `reject_always` kind is selected by the current matching code.

   [Parsing](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/protocol.rs:459) preserves string kinds and turns a missing or non-string kind into `""`. The only production readers of `PermissionOption.kind` are `is_allow_once` and `is_reject_once`, which use exact equality.

   [Selection](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1687) is:

   | Arbiter result | Eligible option | Without one |
   |---|---|---|
   | `Allow` | First exact `allow_once` | `cancelled` |
   | `Deny` | First exact `reject_once` | `cancelled` |
   | `Unanswered` | First exact `reject_once` | `cancelled` |

   An approval cannot select a kind-less option.

2. **An answered request with no matching option**

   The record preserves the two relevant facts. For example, `Allow` with only `allow_always` produces `permission.denied` whose reason begins “Allowed by Tervin Rules” and explains that no once-only allowance was offered. This records the adapter’s cancellation, rather than inventing a person’s refusal.

   [The adapter](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1733) writes no replacement audit row. A person’s [approval audit row](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:2990) therefore remains `user / approved`, including its scope.

   The Warning accurately describes the missing option and local cancellation. It promises nothing about subsequent agent execution.

3. **Unanswered**

   The local records preserve “unanswered”:

   - [The held branch](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/state.rs:2750) writes audit outcome `unanswered` and ledger gate `EnforcedUnanswered`, then returns `ArbiterDecision::Unanswered`. The ledger’s generic outcome is `Refused`; its gate retains the distinction from a decision to deny.
   - [Permission requests](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1690) skip `Normalizer::decided` for `Unanswered`, whether selecting a rejection or cancelling.
   - [Hosted writes](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:2009) note “Tervin wrote nothing,” return the existing unanswered error, and return before filesystem mutation.
   - [Terminal creation](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:2120) similarly notes “Tervin started nothing” and returns before spawning.

   Consequently, these branches emit neither permission decision event nor session denial: both would require calling [Normalizer::decided](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/normalize.rs:458).

   The wire still conveys a rejection or cancellation, as the accepted ACP 1 design requires; it does not identify that as a person’s decision. Hosted errors explicitly say Rules were not answered.

   The hosted Warning sentences are true. The permission Warning’s “sent” clause has the delivery defect described below. None of these new sentences promises that the agent did not independently act.

   The comment about `wait: None` is accurate for `TervinArbiter`: no timeout fires; a dropped hold sender can produce `Some(Err(_))`. Injected arbiters such as `NobodyHome` can return `Unanswered` directly.

4. **ACP 1 wire behavior**

   T069 changes records and diagnostics, not response payloads: exact `reject_once` when available, otherwise `cancelled`, and the same `ERR_REFUSED` responses from hosted writes and terminal creation.

   T068 changes more individual inputs than the tests enumerate, consistently with its intended rule. For example, with `Deny` and options ordered `reject_maybe`, `reject_once`, the old code selected the unknown first option; the new code selects `reject_once`. It also rejects every other unknown spelling and non-string kind. Ordinary exact once-only selections remain unchanged.

5. **T066**

   The same-session fix is correct: [Add’s helper](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3674) leaves the spec empty and puts all supplied arguments on the profile. Thread launch and [Task launch](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/work.rs:3985) each copy those arguments once.

   The test would fail if the helper again populated both argument vectors: the Python agent would record the repeated flags and script argument.

   It would **not** fail if duplication were restored inside `agents_add_acp`, or inside the actual Thread launch assembly. It calls the helper directly and reproduces the launch assignments itself. That is the coverage finding below.

   Restart is also not universally safe. Custom adapters are not rebuilt from saved ACP profiles. An unmatched custom runtime ID cannot launch after restart; an ID matching a built-in adapter can instead acquire that adapter’s arguments. The concrete duplicate-argument case below is pre-existing, rather than introduced by T066.

6. **Tests**

   The new tests are named as behavioral claims. The adapter integration tests use a real Python process and real pipes; the parser unit test exercises the actual parser directly. T066 also launches a real ACP-speaking Python process and reads its recorded argv.

   The option assertions check the received outcome and selected ID. The unanswered tests check both absence of decision records and presence of the relevant Warning. That positive Warning check prevents an earlier path-validation failure from accidentally satisfying the negative assertions.

   They catch the original adapter regressions. They do not cover failed delivery, and T066 has the production-caller gap below. The fixtures establish protocol behavior against these scripts, not behavior of a vendor agent.

7. **Documents**

   The deferrals accurately distinguish implemented ACP 1 behavior from deferred ACP 2, version-switch, record, and registry work. The T066 descriptions correctly scope its fix to the same app session and disclose the copied launch assignments.

   The T069 completion descriptions inherit the unconditional “sent” claim, which is false on failed delivery. The historical test counts are reported results; I did not independently reproduce them. I found no additional document-only blocker or new claim that ACP 2 is implemented.

The findings are:

- **P1 — A restored added profile can still receive `--acp` twice. Pre-existing; exposed by the requested restart check.**

  **Input:** Add an agent named `Gemini`, binary `/usr/bin/python3`, arguments `["/absolute/argv_agent.py", "--acp", "--model=x"]`; save it, restart, then launch its profile.

  [The helper derives](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:3666) runtime ID `gemini-acp`. [Startup](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/state.rs:1382) rebuilds the built-in registry and saved model endpoints, without rebuilding this custom ACP adapter. The profile therefore resolves to the built-in Gemini spec, whose arguments contain [`--acp`](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:134).

  Thread launch copies the saved arguments, and [ACP start appends the spec arguments](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:288). The process receives:

  ```text
  python3 /absolute/argv_agent.py --acp --model=x --acp
  ```

  T066’s same-session test does not exercise this reconstruction.

- **P2 — An unanswered Warning claims delivery before delivery succeeds.**

  **Input:** An initialized agent requests permission with `{"optionId":"no","kind":"reject_once"}`, closes its stdin read descriptor while retaining stdout, and the arbiter returns `Unanswered`.

  [Line 1718](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1718) records “Tervin sent the agent’s reject option” before `respond` runs. The subsequent [pipe write](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:974) fails, and `respond` returns false, but the false Warning remains.

  With only `allow_once` offered, [line 1750](/Users/quintinbotes/Projects/tervin-protocol/crates/agent-runtime/src/acp/mod.rs:1750) similarly claims “Tervin sent cancelled” before a failing write.

- **P2 — T066’s test can pass with duplication restored in the production caller.**

  **Concrete regression input:** Use the test’s existing script and `--acp --model=x` arguments. Restore duplication immediately after the helper call in `agents_add_acp` by assigning `spec.args = profile.args.clone()` before registration.

  The real command then registers duplicated argument sources and launches the process with repeated arguments. Nevertheless, [the test](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:12083) bypasses that command, obtains the unchanged helper’s empty spec, and passes. Likewise, its [copied launch assignments](/Users/quintinbotes/Projects/tervin-protocol/crates/tervin-app/src/commands.rs:12104) cannot detect duplication introduced only in production Thread assembly.

  This is a source-based regression counterexample; I did not modify files to execute it.

**NO-GO under the requested scope.** Before merging:

1. Make restored added profiles preserve their argument semantics, or refuse an ambiguous restoration before spawning; cover the `Gemini` restart sequence above.
2. Make unanswered delivery notes depend on the write result, and test failed delivery over a real pipe.
3. Exercise the production Add and launch path sufficiently that restoring duplication in either caller fails the T066 regression test.
```
