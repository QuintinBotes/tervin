//! The wall-clock instant every crate shares, and the exact text it is written as.
//!
//! The ledger seal hashes [`Timestamp::to_rfc3339`], SQLite rows hold it and compare it as
//! text, and IPC carries the serde form. Those bytes were chrono's, and they must not move
//! when the clock library does (#386): `tests/timestamp_text.rs` pins each one. jiff's own
//! `Display` trims fractional seconds to the fewest digits (`.12`) where chrono printed a
//! group of three, six or nine (`.120`), so nothing here relies on jiff's default precision.

use std::fmt;
use std::ops::{Add, Sub};

use jiff::tz::{Offset, TimeZone};
use jiff::{SignedDuration, ZonedDateTime};
use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// Wall-clock instant used across every module, so timeline ordering is
/// comparable between terminal, git, and agent sources.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub struct Timestamp(jiff::Timestamp);

/// How many fractional digits [`Timestamp::to_rfc3339_opts`] writes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SecondsFormat {
    Secs,
    Millis,
    /// Three, six or nine digits, the fewest that hold the value; none for a whole second.
    AutoSi,
}

impl Timestamp {
    pub fn now() -> Self {
        Self(jiff::Timestamp::now())
    }

    pub fn from_timestamp(secs: i64, nanos: u32) -> Option<Self> {
        let nanos = i32::try_from(nanos).ok().filter(|n| *n < 1_000_000_000)?;
        jiff::Timestamp::new(secs, nanos).ok().map(Self)
    }

    pub fn from_timestamp_millis(millis: i64) -> Option<Self> {
        jiff::Timestamp::from_millisecond(millis).ok().map(Self)
    }

    /// Seconds since the Unix epoch.
    pub fn timestamp(&self) -> i64 {
        self.0.as_second()
    }

    pub fn timestamp_millis(&self) -> i64 {
        self.0.as_millisecond()
    }

    /// Reads RFC 3339 with any offset (`Z`, `+00:00`, `+02:00`), as every form Tervin wrote.
    pub fn parse_rfc3339(text: &str) -> Result<Self, jiff::Error> {
        text.parse().map(Self)
    }

    pub fn as_jiff(self) -> jiff::Timestamp {
        self.0
    }

    /// This instant in the system's time zone, for text a person reads (`%H:%M`).
    pub fn local(self) -> ZonedDateTime {
        self.0.to_zoned_datetime(TimeZone::system())
    }

    pub fn checked_add(self, by: SignedDuration) -> Option<Self> {
        self.0.checked_add(by).ok().map(Self)
    }

    pub fn checked_sub(self, by: SignedDuration) -> Option<Self> {
        self.0.checked_sub(by).ok().map(Self)
    }

    /// `2025-09-04T15:33:30.924544+00:00`: the text the ledger seals and SQLite stores.
    pub fn to_rfc3339(&self) -> String {
        rfc3339(self.0, Offset::UTC, auto_si(self.0), false)
    }

    pub fn to_rfc3339_opts(&self, format: SecondsFormat, use_z: bool) -> String {
        let precision = match format {
            SecondsFormat::Secs => 0,
            SecondsFormat::Millis => 3,
            SecondsFormat::AutoSi => auto_si(self.0),
        };
        rfc3339(self.0, Offset::UTC, precision, use_z)
    }
}

/// A local wall-clock instant as chrono's `DateTime<Local>::to_rfc3339` wrote it.
pub fn local_rfc3339(at: &ZonedDateTime) -> String {
    let ts = at.timestamp();
    rfc3339(ts, at.offset(), auto_si(ts), false)
}

/// Chrono's `AutoSi`: the smallest of 0, 3, 6 or 9 digits that loses nothing.
fn auto_si(ts: jiff::Timestamp) -> usize {
    // Negative before the epoch; the printed fraction is the distance past the whole second.
    let nanos = ts.subsec_nanosecond().rem_euclid(1_000_000_000);
    if nanos == 0 {
        0
    } else if nanos % 1_000_000 == 0 {
        3
    } else if nanos % 1_000 == 0 {
        6
    } else {
        9
    }
}

fn rfc3339(ts: jiff::Timestamp, offset: Offset, precision: usize, use_z: bool) -> String {
    if use_z && offset == Offset::UTC {
        format!("{ts:.precision$}")
    } else {
        format!("{:.precision$}", ts.display_with_offset(offset))
    }
}

/// chrono's `Debug`, which is the serde form: snapshots and logs read the same as before.
impl fmt::Debug for Timestamp {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.to_rfc3339_opts(SecondsFormat::AutoSi, true))
    }
}

impl Serialize for Timestamp {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_rfc3339_opts(SecondsFormat::AutoSi, true))
    }
}

impl<'de> Deserialize<'de> for Timestamp {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let text = String::deserialize(deserializer)?;
        Self::parse_rfc3339(&text).map_err(serde::de::Error::custom)
    }
}

impl From<jiff::Timestamp> for Timestamp {
    fn from(ts: jiff::Timestamp) -> Self {
        Self(ts)
    }
}

impl Add<SignedDuration> for Timestamp {
    type Output = Self;
    fn add(self, by: SignedDuration) -> Self {
        Self(self.0 + by)
    }
}

impl Sub<SignedDuration> for Timestamp {
    type Output = Self;
    fn sub(self, by: SignedDuration) -> Self {
        Self(self.0 - by)
    }
}

impl Sub for Timestamp {
    type Output = SignedDuration;
    fn sub(self, earlier: Self) -> SignedDuration {
        self.0.duration_since(earlier.0)
    }
}
