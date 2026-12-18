# fix-deps-jiff: timestamps from chrono to jiff (#386)

chrono is unmaintained (RUSTSEC-2026-0543). Every crate names it; no dependency outside the
workspace pulls it (`cargo tree -i chrono --target all -e all` lists only workspace crates).

## Shape

`tervin_core::Timestamp` stops being an alias for `chrono::DateTime<Utc>` and becomes a
newtype over `jiff::Timestamp`. Its formatting lives in one place, so every site that wrote
chrono text keeps writing the same bytes. Durations become `jiff::SignedDuration`; local
wall-clock text goes through `jiff::ZonedDateTime` in the system zone.

The newtype keeps the method names the call sites already use (`to_rfc3339`,
`to_rfc3339_opts`, `from_timestamp`, `timestamp`, `timestamp_millis`), so the diff at a call
site is the type path, not the format.

No schema step and no IPC shape change: every column and every JSON field keeps its type and
its text.

## Format table

jiff's own `Display` and serde trim fractional seconds to the fewest digits (`.12`); chrono
printed groups of 3, 6 or 9 (`.120`). That is the one real difference, and the reason the
newtype prints with `DateTimePrinter::precision(Some(0|3|6|9))` chosen from the nanoseconds
rather than relying on jiff's default.

| Text written | chrono call | Where | jiff reproduction |
|---|---|---|---|
| `2025-09-04T15:33:30.924544+00:00` (auto 0/3/6/9 digits, `+00:00`) | `to_rfc3339()` | ledger seal `Run::canonical`; SQLite rows (block-engine, tervin-work, file-index stores); disclosure, ctl watch, code map, host plugins, open files, knowledge, recorder, state, commands JSON | `print_timestamp_with_offset(ts, Offset::UTC)` at the auto precision |
| `2025-09-04T15:33:30.924544Z` (auto, `Z`) | serde `Serialize`, `Debug` | every struct field of type `Timestamp`: IPC, board and workspace JSON | `print_timestamp` at the auto precision |
| `2025-09-04T15:33:30Z` | `to_rfc3339_opts(Secs, true)` | providers `taken_at`, agent-runtime `runtime::now_text`, handoff snapshot | precision `Some(0)` |
| `2025-09-04T15:33:30.924Z` | `to_rfc3339_opts(Millis, true)` | providers `checked_at` | precision `Some(3)` |
| `…Z` auto | `to_rfc3339_opts(AutoSi, true)` | orbit `asked_at` | as serde |
| `2025-09-04` (UTC) | `.format("%Y-%m-%d")` | knowledge note heading | `Timestamp::strftime` (UTC) |
| `15:33` local | `with_timezone(&Local).format("%H:%M")` | board rules, work store, triggers, macOS notices, connect, sidecars | `to_zoned_datetime(TimeZone::system()).strftime("%H:%M")` |
| `2025-09-04 17:33:30` local | `Local::now().format(..)` | daemon log line | `ZonedDateTime::now().strftime(..)` |
| `20250904-173330` local | `Local::now().format("%Y%m%d-%H%M%S")` | crash report file name | same specifiers |
| `…+02:00` local, auto digits | `Local::now().to_rfc3339()` | crash report `when:` line | `print_timestamp_with_offset(ts, local offset)` at the auto precision |
| `1970-01-01T00:00:00+00:00` | `DateTime::default()` | containers fallback | `Default` is the epoch |

Parsing: `DateTime::parse_from_rfc3339(..).with_timezone(&Utc)` and serde `Deserialize`
become `jiff::Timestamp` parsing, which accepts both `Z` and `+00:00`, any offset, and the
space separator. It accepts a little more than chrono (`2024-01-01T00:00Z`), and rejects two
forms chrono's serde took and Tervin never wrote (`+0200`, a space before the offset; a
`:60` leap second reads as `:59`). Docker's `2026-11-16 17:05:46 +0100` is read with
`strptime("%Y-%m-%d %H:%M:%S %z")`.

## Proof

- `crates/tervin-core/tests/timestamp_text.rs` pins every row of the table above that the
  newtype prints, and that every stored form reads back to the same instant. Written and
  passing on chrono first.
- `run.rs` `a_row_with_sub_second_times_seals_as_it_did_under_chrono`: a seal over
  fractional times, digest taken from the chrono build. The existing whole-second pin, the
  schema-1 ledger fixture and the v0 to v4 schema fixtures must still verify.
- `deny.toml` loses the ignore; `cargo deny check` must pass without it.
