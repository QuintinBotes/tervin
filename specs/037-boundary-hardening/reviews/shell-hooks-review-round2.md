# Spec 037 design review: shell-hooks, round 2

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-037-review-brief-shell-hooks-round2.txt` (codex-cli 0.169.0; 110,156 tokens) against d878a002 on wave-3-boundary-hardening. The final answer is recorded below unedited.

```

Reviewed `wave-3-boundary-hardening` at `d878a002`. The relevant code is unchanged from round 1. No files changed. I ran in-memory probes on bash 3.2.57 and zsh 5.9; fish, PowerShell and nushell conclusions are source-based. I did not run the PTY suite.

**1. S1–S7 disposition**

“CLOSED” means addressed sufficiently in the amended design, including explicitly accepted limitations.

| Finding | Status | Reason |
|---|---|---|
| S1 — P2, host injection | **CLOSED** | Whole-host ASCII validation and `localhost` fallback cover all four writers; hostile-host regressions are specified. [plan.md:629](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:629), [tasks.md:229](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:229). |
| S2 — P2, arbitrary-byte round trips | **CLOSED** | Exactness is limited to UTF-8 and `%FF` replacement is pinned. The comparison with today’s raw hooks needs the P3 correction below. [plan.md:640](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:640). |
| S3 — P3, shell-specific encoding | **CLOSED** | Locale placement, unsigned ordinals, fish’s builtin, whole-string PowerShell UTF-8 conversion and distinguishing inputs are explicit. [plan.md:606](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:606). |
| S4 — P3, prompt cost | **CLOSED** | Safe-path return, maximal runs, result variable and replacement of fish’s external `hostname` cover the stated cwd-report scope. [plan.md:609](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:609), [tasks.md:230](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:230). |
| S5 — P3, other fields | **CLOSED** | Base64 framing remains safe; unchecked PowerShell status is explicitly retained as a limitation. [plan.md:648](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:648). |
| S6 — P3, nushell | **CLOSED** | T076 covers the whole stream, title injection, `%41` and the observed version. D7 makes the scope decision explicit. [tasks.md:233](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:233), [plan.md:892](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:892). |
| S7 — P3, observation and claims | **CLOSED** | Collection extends through the resulting prompt; inputs are escaped; assertions concern signals rather than an unproved Block-status overwrite. [plan.md:664](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:664), [tasks.md:229](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/tasks.md:229). |

**2. Wire compatibility**

No additional format change appears. The parser interprets an identical byte stream identically, and older hooks remain readable exactly as before. OSC 133, OSC 7373 and host comparison remain unchanged. [signals.rs:311](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:311), [signals.rs:342](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:342).

The intended serialization changes affect results: `/tmp/%41` becomes `/tmp/%2541` on the wire and records `/tmp/%41`; rejected hosts become local. Both are stated. There is also a non-UTF-8 behavior difference described under finding P3 below; it requires no parser change.

**3. Real hostnames and the fallback**

Yes. Linux’s `sethostname` accepts names outside DNS syntax: its implementation checks length and permissions, then copies the bytes without an alphabet restriction. Thus `lab+1` is a possible actual kernel hostname, independently of systemd’s stricter naming policy. [Linux implementation](https://github.com/torvalds/linux/blob/v6.12/kernel/sys.c#L1312-L1335).

For a remote Linux machine named `lab+1`, with bash reporting `HOSTNAME=lab+1` and cwd `/tmp/work`, today’s hook writes:

```text
ESC ] 7 ; file://lab+1/tmp/work BEL
```

On a differently named receiving machine, Tervin records `Cwd { host: Some("lab+1"), path: "/tmp/work" }`. The amendment writes `file://localhost/tmp/work` and records `host: None`. This is precisely the documented limit. [tervin.bash:30](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.bash:30), [plan.md:637](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:637).

I accept `localhost` for this scope. It preserves useful local cwd reporting and follows the existing missing-host policy. Omitting OSC 7 leaves the previous cwd and host unchanged, which can also be stale. The fallback’s loss of remote attribution must remain explicit.

**4. Encoder outputs**

As specified, all four algorithms produce:

| Input | Output |
|---|---|
| `é` | `%C3%A9` |
| `😀` | `%F0%9F%98%80` |
| `%` | `%25` |
| BEL | `%07` |
| ESC | `%1B` |

A builtin-only sketch following the plan produced these exact results on bash 3.2.57 and zsh 5.9, restored the caller’s locale, and ran at subshell level zero. This establishes feasibility; T072/T073 still need to verify the implementation.

Fish 4.0.2’s [encoder source](https://github.com/fish-shell/fish-shell/blob/4.0.2/src/common.rs#L358-L377) confirms the byte loop and exact safe alphabet. PowerShell’s specified whole-string [UTF-8 conversion](https://learn.microsoft.com/en-us/dotnet/api/system.text.utf8encoding.getbytes?view=net-10.0) preserves the emoji’s surrogate pair before byte iteration. [plan.md:609](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:609).

**5. Remaining findings**

- **P3 — “As today” misstates current non-UTF-8 hook behavior.** With zsh 5.9 or bash 3.2.57, `LC_ALL=C`, host `localhost` and cwd bytes `/tmp/x\xFF`, the current writer emits raw `FF`. `parse_osc7` rejects that payload at its initial UTF-8 check, so no `Cwd` is produced. After encoding, `/tmp/x%FF` passes that check and records `/tmp/x�`. The amended result is correct, but it is today’s *percent-decoder* behavior, not today’s raw-hook behavior. Correct that distinction in [spec.md:95](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/spec.md:95) and [plan.md:644](/Users/quintinbotes/Projects/tervin-boundary/specs/037-boundary-hardening/plan.md:644), and carry the accurate wording into SECURITY.md. Evidence: [signals.rs:312](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:312), [signals.rs:914](/Users/quintinbotes/Projects/tervin-boundary/crates/terminal-core/src/signals.rs:914).

- **P3 — PowerShell’s retained status can also be stale.** After a native command exits `7`, a later successful `Write-Output ok` leaves `$LASTEXITCODE` at `7`; this hook reports `133;D;7` for that later history entry. This is a source-based conclusion, consistent with [Microsoft’s definition](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_automatic_variables?view=powershell-7.5#lastexitcode). The numeric qualification is correct, but [tervin.ps1:5](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.ps1:5)’s “Blocks are still exact” remains too strong given [line 46](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.ps1:46) and [line 54](/Users/quintinbotes/Projects/tervin-boundary/crates/shell-integration/assets/tervin.ps1:54). T075 should qualify that header and document possible staleness alongside unchecked status. No status-algorithm change is required for this directory-reporting work.

Neither P3 requires redesigning the encoders or widening the protected code change. Include their documentation corrections in T075.

**GO for starting code on T072–T076.**
```
