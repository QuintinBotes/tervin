# Wave 1 review, round 5: 008 GO

Run on 2026-11-16 by the coordinating session with `codex exec --sandbox read-only -c model_reasoning_effort=high - < docs/superpowers/plans/2026-11-16-wave1-review-brief-round5.txt` (codex-cli 0.169.0; 148,539 tokens) against 2ae1460 on wave-1-review-gates. With round 4's GO for 007 and 009, every wave 1 gate is now GO. The final answer is recorded below unedited.

```

008-R4-1 CLOSED — specs/008-isolation/architecture-decision.md:528 requires matching recorded pid, kernel start time and executable path, rechecked immediately before signalling; :515 clears the previous client before every later spawn; :542 quarantines records lacking identity.

008-R4-2 CLOSED — specs/008-isolation/architecture-decision.md:602 specifies the outcome writes; :622 preserves successful launches; :628 restricts failed-launch retirement to “failed”; :633 preserves uncertain launches and makes their cleaned records non-quarantining marks. The corrections at :286 and :403 supersede unconditional retirement.

The kernel reads are appropriate under the decided design. ESRCH, a different start time and a zombie establish that the recorded client cannot send further requests; refused reads or a differing path do not. Apple’s implementation supplies the specified start-time and status fields. With arg=0, an established zombie can answer ESRCH, which reaches the same correct “gone” classification. [Apple kernel source](https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/kern/proc_info.c)

I found no ordering within the amended launch protocol where recovery mistakes the previous turn’s dead client for an unrecorded live client. Before the later spawn, clearing must succeed; after it, missing identity quarantines. Keeping that quarantine until the person deletes the record correctly handles the indistinguishable “never spawned” and “spawned, not recorded” cases.

The four-record negative test catches restoration of command-line killing, omission of the start-time comparison, and omission of the path comparison. PID is the kernel lookup key, rather than a separate equality that can simply be omitted.

The outcome ordering agrees with the cited code: start returns at work.rs:3986, success persistence follows at :3995 and :3998, and registration follows attempt_launch at :4121. Persistence failures remain partial success. I found no specified ordering that writes “failed” for a handed-over session or retires a successful or uncertain launch through recovery. Marks permit existing person actions and can be removed after deletion or claim replacement.

New findings:

P3, non-blocking — specs/008-isolation/architecture-decision.md:550. The signal-race description should include reuse during the two-call identity recheck. Concrete ordering: proc_pidinfo returns the client’s start time; the client exits and is reaped; its pid is reused by another docker process; proc_pidpath returns the same executable path; kill signals the replacement. This is another placement of the accepted PID-reuse residual, not a new blocking attribution defect. An exec/path change after observation likewise remains unpinned, but retains the same spawned process.

P3, non-blocking — specs/008-isolation/architecture-decision.md:667. The failed-only fixtures for only_a_record_that_says_the_launch_failed_takes_the_failed_launch_retirement would still pass under unconditional retirement: both its clean and dirty failed-launch inputs receive the same treatment. The successful-recovery and uncertain-recovery tests would fail that regression, so the suite covers it. Add those outcomes to this individual test if its name is intended as its standalone claim.

RECORD_LIMIT at 8 KiB is a reasonable argued bound for the additional executable path: the two bounded, control-free paths require at most roughly 4 KiB together when escaped, leaving substantial space for metadata. The amended oversized-record fixture is 9 KiB. This remains a design argument, not an executed boundary measurement.

The direct cfg(unix) libc dependency is valid; the locked 0.2.189 supplies the calls. Implementation must update agent-runtime’s dependency list in Cargo.lock, without adding a new package. The stated non-macOS identity failure is consistent with the design and fails the container launch through the guard’s cleanup path.

Protected areas confirmed — review-gate.md:1152 accurately accounts for the amendments: records remain files under config_dir()/containers/; outcome and state extend the already listed IsolationStatus payload; attempt_launch gains file writes without an additional board write. No unlisted protected area is touched.

GO for 008, including the decided and completed designs. No blocking amendment or further architectural change is required before the [REVIEW] tasks start. This was read-only; no files changed, and no implementation tests or Docker scenarios were run.
```
