# Codex review of the built diff, round 1 (gpt-6.3-astra, read-only, 2026-12-26)

## Findings

**P1 — The release check cannot succeed against a private repository.**  
`crates/tervin-app/src/newer_version.rs:17,247–254` · `SECURITY.md:4`  
**Introduced by this change.** The repository describes itself as private. Enable the switch and press Check now. The anonymous request receives HTTP 404 even when a release exists. Both successful answers are unreachable while the repository remains private. [GitHub’s release API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) permits anonymous access to public resources only and [returns 404 for inaccessible private resources](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api#404-not-found-for-an-existing-resource). A publicly readable release source is needed to preserve the privacy requirement.

**P1 — A request can start after the switch has been turned off.**  
`crates/tervin-app/src/newer_version.rs:199–203,254`  
**Introduced by this change.** Let the automatic checker claim the row, suspend it before `latest()`, turn the switch off in another window or process, then resume the checker. It sends the request unconditionally. The subsequent `kv_swap` protects the stored answer but does nothing to prevent transmission. This contradicts requirement 1 and `SECURITY.md:170`.

**P2 — Moving the clock backwards permits another automatic request.**  
`crates/tervin-app/src/newer_version.rs:175–181,480–488`  
**Introduced by this change.** Check automatically at noon, set the clock back one hour, and allow the next ten-minute tick. The stored timestamp is in the future, so another request goes out. The new test explicitly expects this behaviour, despite the 24-hour limit.

**P2 — Two checks within one second can overwrite each other's answers.**  
`crates/tervin-app/src/newer_version.rs:183–192,199–211`  
**Introduced by this change.** Start an automatic check and press Check now within the same Unix second. Both claims have identical serialized values. Let the automatic request return the installed version first, then let the manual request fail with HTTP 500. The failure loses its conditional write, and the manual command returns “No newer release.” Each claim needs a unique identity.

**P2 — A malformed response can produce “No newer release.”**  
`crates/tervin-app/src/newer_version.rs:219–237`  
**Introduced by this change.** Return HTTP 200 with `["v2.2.0"]` to a 2.2.0 build. Serde accepts a positional array when deserializing this struct. The comparison succeeds despite the reply containing no `tag_name` field. Require a JSON object with the named field.

**P2 — About can continue showing a successful answer after an automatic failure.**  
`ui/src/surfaces/settings/newerversion.tsx:35–50,71–79`  
**Introduced by this change.** Open About with yesterday's successful equal-version result. Leave it open until the automatic check receives HTTP 500. Rust records the failure, but the component reads only on mount and local actions. It continues displaying “No newer release.” Changes from another window are equally invisible.

**P2 — The restart warning promises agent termination that the exit handler does not guarantee.**  
`ui/src/lib/strings.ts:2753` · `crates/tervin-app/src/lib.rs:1807–1833`  
**The claim is new. The shutdown behaviour predates this change.** Launch an ACP agent that continues writing after stdin closes, as demonstrated by `crates/agent-runtime/tests/shutdown_wait.rs:29–44`, then quit Tervin. The exit handler does not invoke ordinary agent sessions’ shutdown-and-wait path. Losing the Thread does not establish that its child stopped.

**P3 — The restart warning omits gates and sidecars.**  
`ui/src/lib/strings.ts:2753`  
**Introduced by this change.** Both are explicitly stopped at `lib.rs:1816–1817`, and the plan requires both to be mentioned. The daemon survival and protocol-incompatibility wording is consistent with the implementation.

**P3 — The switch description omits the manual exception.**  
`ui/src/lib/strings.ts:2737`  
**Introduced by this change.** “At most once a day” is unconditional in About. Repeated Check now presses can send additional requests. SECURITY.md describes the exception correctly.

## Checks that passed

- The absent row defaults to off.
- The HTTP client uses a fixed destination and generic headers, with no configured credentials, proxy, redirects or retries.
- Version parsing rejects suffixes, leading zeroes, overflow and non-ASCII digits. Numeric comparison handles builds ahead of the release correctly.
- `settings_set` rejects the reserved key through `OWNED_KEYS` at `commands.rs:13010`.

This was a read-only source review. No files were edited or tests executed. I could not independently confirm live repository visibility because the GitHub metadata lookup was blocked and its approval request failed. The first finding therefore relies on the repository's documented private status.

**NO-GO**

## What was done with each

| Finding | Answer |
|---|---|
| P1, private repository | Not a defect: the repository is public (`gh repo view --json visibility`, 2026-12-26). The document's opening lines are out of date. If it went private the check says "GitHub answered 404". |
| P1, a request after the switch is off | Fixed: the row is read again as the request goes (`a_switch_turned_off_between_the_claim_and_the_request_sends_nothing`). SECURITY.md says one already going out is not called back. |
| P2, clock set back | Fixed: the day starts again and nothing is sent (`a_day_is_counted_from_the_last_request_and_a_clock_set_back_starts_it_again`). |
| P2, two checks in one second | Fixed: each claim is numbered (`two_checks_in_one_second_do_not_share_a_claim`). |
| P2, a bare array read as a release | Fixed: the field is read by name (`a_failed_check_says_why_and_never_that_nothing_is_newer`). |
| P2, About keeps an old answer | Fixed: it reads the stored row again each minute (`an_automatic_failure_replaces_the_answer_already_on_screen`). |
| P2, agents said to end | Fixed: the notice says they lose their connection and may keep running. |
| P3, gates and sidecars; P3, the press | Fixed in the wording. |
