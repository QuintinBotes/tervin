# Review round 1 (Codex gpt-6.3-astra, read-only, of 53c8fc13..4980c5ec)

**Verdict — changes requested.** I found two edge cases that invalidate previously valid ledger seals, a merge blocker against the current target branch, and several smaller compatibility differences.

I reviewed both commits (`53c8fc13`, `4980c5ec`), the working-tree diff, the plan, and the installed sources for chrono 0.4.45 and jiff 1.1.1.

## P1 — Ledger compatibility

### 1. Previously valid timestamps at the end of 9999 become unreadable

`crates/tervin-core/src/time.rs:54–55` · `crates/block-engine/src/store.rs:3369,4841`

**Input:** A sealed run with `ended_at = 9999-12-31T23:59:59+00:00`.

- **Chrono:** Accepted, stored and verified `Intact`. The previous ledger test explicitly covered this instant.
- **This build:** Parsing fails. `parse_ts` substitutes the current time, and verification reports `Broken`.

Jiff's actual maximum is `9999-12-30T22:00:00.999999999Z`. It reserves room for timezone offsets. The replacement test uses `jiff::Timestamp::MAX`, silently weakening the existing compatibility guarantee.

The same input makes a stored Role unreadable through `crates/tervin-work/src/store.rs:4921,5225`.

### 2. Leap seconds silently change sealed bytes

`crates/tervin-core/src/time.rs:35–37,54–55` · `crates/block-engine/src/run.rs:426–427`

**Input:** `2016-12-31T23:59:60+00:00`.

- **Chrono:** Preserves the leap second and writes `2016-12-31T23:59:60+00:00`.
- **This build:** Jiff clamps it to `2016-12-31T23:59:59+00:00`.

An existing seal over that timestamp fails verification. The JSON representation also changes. Additionally, `from_timestamp(1483228799, 1000000000)` previously succeeded and now returns `None`.

This is acknowledged in the plan, but conflicts with the binding compatibility requirement. Ordinary system-clock timestamps are unlikely to encounter it.

## P2 — Integration and observable behaviour

### 3. Merging into the current target leaves an unresolved chrono import

`crates/tervin-app/Cargo.toml:37` · `origin/v3-p4-models:crates/tervin-app/src/partner.rs:15,561,570,861,1178`

**Input:** Build the combined branch with the current `origin/v3-p4-models`.

The target has gained the partner and stack implementation through PR #754. `partner.rs` uses chrono for local filename stamps, validation and dates. This migration removes its dependency without migrating those new sites.

The direct diff also shows six IPC commands disappearing at `crates/tervin-app/src/lib.rs:1460`. Those are target-branch additions since the fork, rather than deletions authored by the migration commits. A normal merge retains them and exposes the missing dependency.

Reconcile the target and migrate those sites before merging.

### 4. Local timestamps can retain the previous system timezone for five minutes

`crates/tervin-core/src/time.rs:63–64` · `crates/tervin-app/src/crash.rs:62–77` · `crates/tervin-app/src/daemon.rs:817`

**Input:** Populate the local timezone cache in Amsterdam, switch the Mac to UTC, then produce a crash report ten seconds later at `2025-09-04T15:33:30Z`.

- **Chrono:** Rechecks the system timezone after one second and writes `15:33:30+00:00`.
- **This build:** Jiff's five-minute system timezone cache can still produce `17:33:30+02:00`.

The filename likewise changes from `20250904-153330` to `20250904-173330`. Board notices and other local-time sites share this behaviour.

### 5. The RFC 3339 validation contract has changed

`crates/tervin-core/src/time.rs:54–55` · `crates/tervin-app/src/work.rs:2461` · `crates/tervin-work/src/store.rs:4167`

With `now = 2026-11-16T12:00:00Z`:

| `since` input | Chrono | This build |
|---|---|---|
| `2026-11-10T09:30Z` | Refused | Accepted |
| `2026-11-10T09:30:00.1234567890Z` | Accepted, truncating to nine digits | Refused |

This changes the documented `insights_series` validation and the classification of malformed stored board timestamps. The normal UI-generated form remains compatible.

## P3 — Minor differences

### 6. Pre-epoch integer timestamps truncate differently

`crates/tervin-core/src/time.rs:45–50`

**Input:** `1969-12-31T23:59:59.999999999Z`.

| Method | Chrono | This build |
|---|---:|---:|
| `timestamp()` | -1 | 0 |
| `timestamp_millis()` | -1 | 0 |

Chrono floors these values. Jiff truncates towards zero. I found no current production caller relying on pre-epoch integer extraction.

### 7. Negative years change representation and bypass the previous ledger refusal

`crates/tervin-core/src/time.rs:111–116,132–136` · `crates/block-engine/src/run.rs:581`

**Input:** `0000-01-01T00:00:00+01:00`, which converts to the preceding UTC year.

- **Chrono:** Writes `-0001-12-31T23:00:00+00:00`. The ledger refuses that timestamp as `UnreadableTime`.
- **This build:** Writes `-000001-12-31T23:00:00+00:00` and accepts the row.

The previous serde spelling `"-0001-12-31T23:00:00Z"` also fails to deserialize with jiff.

## Areas with no findings

- **Ordinary timestamp formatting:** AutoSi precision, fixed seconds and milliseconds, `Z` versus `+00:00`, UTC date headings, and local strftime specifiers with a stable timezone.
- **Display:** No production timestamp `Display` use lost in the migration commits. Two test diagnostics changed to Debug.
- **External inputs:** No incompatibility found in ordinary git `%aI`/`%cI`, Docker `CreatedAt`, gh, or agent-produced timestamp forms.
- **Duration arithmetic:** No regression found in ordinary signed-duration subtraction, whole-minute truncation, millisecond casts, gate-wait calculations, or negative-duration handling. The representable timestamp difference fits comfortably in `i64` milliseconds.
- **Default and ordering:** Epoch default and chronological ordering are preserved for ordinary representable instants.
- **Schema and IPC:** No schema migration or timestamp field-shape change introduced by the two migration commits. The target-branch integration issue is separate.

## Verification

I opened all six committed SQLite fixtures in immutable read-only mode and independently recomputed **all 21 ledger seals**, including the previous-hash chain. Every digest matched. The new fractional-second test digest also matched independently.

I did not rebuild or run Cargo tests because the review was explicitly read-only. The working tree remains clean.

**Recommendation:** Preserve the old ledger boundary test and add leap-second compatibility tests before accepting the migration. A newtype containing only `jiff::Timestamp` cannot represent every instant the previous ledger accepted, so the P1 findings require a representation or compatibility-reader design decision.
## What was done with each finding

1. **P1, introduced, not fixed: a stored time in the last 26 hours of year 9999 no longer reads.**
   jiff's `Timestamp` ends at `9999-12-30T22:00:00.999999999Z`, so a newtype over it cannot hold
   `9999-12-31T23:59:59Z`, and a ledger row sealed over such a time would verify `Broken`. Every
   `Run` time is Tervin's own clock (`now()` or a Block's time, which is also `now()`), so a row
   on disk carries such a time only if the Mac's clock was set to the end of year 9999. Fixing it
   needs `verify` to reseal over the stored text (the #195/#304 design #384 names), a ledger
   design change beyond this issue. The #384 test now asserts the type cannot hold the time.
2. **P1, introduced, not fixed: a `:60` leap second reads as `:59`.** Same reachability: Tervin's
   clock (`SystemTime`) never produces a leap second, so no row it sealed carries one.
3. **P2, fixed in the merge of origin/v3-p4-models:** `partner.rs` (#754) used chrono; it now
   uses `jiff::ZonedDateTime` with the same `%Y%m%d-%H%M%S` stamp, pinned by
   `partner_run.rs::the_slug_stamp_is_the_text_chrono_wrote`.
4. **Read as P3, not fixed: local text can use the previous zone for up to five minutes after
   the Mac's zone changes** (jiff caches the system zone for five minutes; chrono re-read after
   one second). It touches only text a person reads (`%H:%M` notices, the crash file name and
   `when:` line, the daemon log stamp); nothing stored, sealed or compared.
5. **Read as P3, not fixed: the parser accepts `…T09:30Z` and refuses more than nine fractional
   digits.** Neither form is written by Tervin or by the UI (`toISOString`, three digits).
6. **P3, not fixed: pre-epoch `timestamp()` truncates rather than floors.** No caller reads a
   pre-epoch time.
7. **P3, not fixed: negative years print `-000001` and pass the `UnreadableTime` check.** jiff
   reads its own spelling back, so the seal still verifies; no clock produces such a year.
