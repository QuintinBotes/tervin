//! Routines (spec 030, US2): at a local time on the days a person chose, launch the Tasks
//! that are ready for an agent.
//!
//! **The pure parts only**: what a schedule may say, and which moments it is due or was
//! missed, worked out from an instant handed in. The claim that makes a fire happen once is
//! in `store.rs`, and what launches is in `tervin-app`.

use jiff::civil::{Date, Time, Weekday};
use jiff::{SignedDuration, ZonedDateTime};
use serde::{Deserialize, Serialize};
use tervin_core::{TaskId, Timestamp};

/// How long after its minute a routine may still fire.
///
/// Two minutes is four of the host's thirty-second ticks, so a tick a loaded machine ran late
/// still fires, and a Tervin opened at 09:00 does not launch agents for 02:00.
pub const DUE_GRACE: SignedDuration = SignedDuration::from_mins(2);

/// How many missed dates one look back records: a week, which holds every day a schedule can
/// list exactly once, so a Tervin closed for a month does not come back with thirty rows.
const MISSED_DAYS: usize = 7;

/// The longest name a routine may have, in characters: it is drawn on one Settings line and
/// is who the Ledger says launched each Task.
pub const MAX_ROUTINE_NAME: usize = 60;

/// A day a schedule lists, in the week's order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Day {
    Mon,
    Tue,
    Wed,
    Thu,
    Fri,
    Sat,
    Sun,
}

impl Day {
    fn of(date: Date) -> Self {
        match date.weekday() {
            Weekday::Monday => Self::Mon,
            Weekday::Tuesday => Self::Tue,
            Weekday::Wednesday => Self::Wed,
            Weekday::Thursday => Self::Thu,
            Weekday::Friday => Self::Fri,
            Weekday::Saturday => Self::Sat,
            Weekday::Sunday => Self::Sun,
        }
    }
}

/// What a routine does and when, as `routines.config_json` holds it.
///
/// It names no Role and no isolation: a Task launches under its own, so a routine cannot
/// swap a stricter one for a looser. A field this build does not know refuses the row, which
/// then never fires.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Schedule {
    /// `HH:MM`, 24 hours, in the machine's own zone.
    pub at: String,
    pub days: Vec<Day>,
    pub profile_id: String,
}

/// One date's fire: the date that is its key, and the span it may happen in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Window {
    /// The local date, `YYYY-MM-DD`. One fire per routine per key.
    pub key: String,
    pub opens: Timestamp,
    pub closes: Timestamp,
}

impl Window {
    /// What is recorded for a date nothing fired on: what was observed, and no cause.
    pub fn missed_reason(&self, now: &ZonedDateTime) -> String {
        let said = |at: Timestamp| {
            at.as_jiff()
                .to_zoned_datetime(now.time_zone().clone())
                .strftime("%H:%M")
                .to_string()
        };
        format!(
            "No fire was recorded between {} and {}.",
            said(self.opens),
            said(self.closes)
        )
    }
}

impl Schedule {
    /// Whether a routine may hold this, or the sentence that says why it may not.
    pub fn check(&self) -> Result<(), String> {
        if self.time().is_none() {
            return Err(format!(
                "{:?} is not a time. Write it as HH:MM, from 00:00 to 23:59.",
                self.at
            ));
        }
        if self.days.is_empty() {
            return Err("Choose at least one day.".into());
        }
        if (1..self.days.len()).any(|n| self.days[..n].contains(&self.days[n])) {
            return Err("A day is listed twice.".into());
        }
        if self.profile_id.trim().is_empty() {
            return Err("Choose the agent this routine launches.".into());
        }
        Ok(())
    }

    fn time(&self) -> Option<Time> {
        let (hour, minute) = self.at.split_once(':')?;
        let two = |text: &str| {
            (text.len() == 2 && text.bytes().all(|b| b.is_ascii_digit()))
                .then(|| text.parse().ok())
                .flatten()
        };
        Time::new(two(hour)?, two(minute)?, 0, 0).ok()
    }

    /// `date`'s window, or `None` where the schedule does not list that day.
    ///
    /// A time a zone skips opens as much later as the clocks moved, and one that happens
    /// twice opens at the first; the key is the date, so the second fires nothing.
    fn window(&self, date: Date, now: &ZonedDateTime) -> Option<Window> {
        if !self.days.contains(&Day::of(date)) {
            return None;
        }
        let opens = now
            .time_zone()
            .to_zoned_datetime(date.to_datetime(self.time()?))
            .ok()?;
        let opens = Timestamp::from_timestamp(opens.timestamp().as_second(), 0)?;
        Some(Window {
            key: date.to_string(),
            opens,
            closes: opens.checked_add(DUE_GRACE)?,
        })
    }

    /// The windows from today back through the week that opened at or after `since`, newest
    /// first. `since` is when the schedule became what it is and on: a time that passed
    /// before then was never this routine's to keep.
    fn windows(&self, since: Timestamp, now: &ZonedDateTime) -> Vec<Window> {
        let mut date = now.date();
        let mut found = Vec::new();
        // One more than the days missed, so yesterday's window that is still open at
        // midnight does not cost the oldest of them.
        for _ in 0..=MISSED_DAYS {
            found.extend(self.window(date, now).filter(|w| w.opens >= since));
            let Ok(before) = date.yesterday() else { break };
            date = before;
        }
        found
    }

    /// The window `now` stands in, or `None`.
    pub fn due(&self, since: Timestamp, now: &ZonedDateTime) -> Option<Window> {
        let at = moment(now);
        self.windows(since, now)
            .into_iter()
            .find(|w| w.opens <= at && at < w.closes)
    }

    /// The windows that have ended, newest first, at most a week of them. The caller knows
    /// which of them something was recorded for.
    pub fn ended(&self, since: Timestamp, now: &ZonedDateTime) -> Vec<Window> {
        let at = moment(now);
        let mut ended = self.windows(since, now);
        ended.retain(|w| w.closes <= at);
        ended.truncate(MISSED_DAYS);
        ended
    }
}

/// `now` as the board's own instant.
fn moment(now: &ZonedDateTime) -> Timestamp {
    let at = now.timestamp();
    Timestamp::from_timestamp_millis(at.as_millisecond()).unwrap_or_default()
}

/// One stored routine.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Routine {
    pub id: String,
    /// The project whose Tasks it launches. The host's, never the webview's.
    pub project_root: String,
    pub name: String,
    /// The schedule, or why the stored one does not read: such a routine never fires.
    pub schedule: Result<Schedule, String>,
    /// The schedule as stored, which is what a claim compares.
    pub config_json: String,
    /// Who git said was saving it. `None` is a repository with no `user.name`.
    pub owner_name: Option<String>,
    pub owner_email: Option<String>,
    pub enabled: bool,
    /// Since when this time and these days have been in force and switched on.
    pub active_since: Timestamp,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

/// What a person may say about a routine. Everything else on the row is the host's, and a
/// field this does not name is refused rather than ignored.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RoutineDraft {
    /// The routine being changed, or `None` for a new one.
    pub id: Option<String>,
    pub name: String,
    pub at: String,
    pub days: Vec<Day>,
    pub profile_id: String,
    pub enabled: bool,
}

/// How one fire ended, or that it has not been seen to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FireOutcome {
    /// The date is taken. Kept for ever by a fire Tervin ended in the middle of.
    Claimed,
    Fired,
    /// Nothing was launched, for a reason that is the routine's and not a Task's.
    Refused,
    Missed,
}

/// What one Task of a fire came to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FireTaskOutcome {
    Launched,
    Refused,
    /// The launch failed at or after the agent's start, so an agent may have run.
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoutineFireTask {
    pub task_id: TaskId,
    pub outcome: FireTaskOutcome,
    pub reason: Option<String>,
    pub thread_id: Option<String>,
}

/// One date's fire, with the Tasks it reached in the order it reached them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoutineFire {
    pub id: String,
    pub routine_id: String,
    /// The routine's name when it fired, so a later rename does not rename history.
    pub routine_name: String,
    pub fire_key: String,
    /// When the date was taken; for a missed one, when its window closed.
    pub claimed_at: Timestamp,
    pub ended_at: Option<Timestamp>,
    pub outcome: FireOutcome,
    pub reason: Option<String>,
    /// Ready Tasks the fire did not get to.
    pub left_over: Option<u32>,
    pub tasks: Vec<RoutineFireTask>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(text: &str) -> ZonedDateTime {
        text.parse().expect("a zoned instant")
    }

    fn since(text: &str) -> Timestamp {
        Timestamp::parse_rfc3339(text).expect("an instant")
    }

    fn weekdays(time: &str) -> Schedule {
        serde_json::from_value(serde_json::json!({
            "at": time, "days": ["mon", "tue", "wed", "thu", "fri"], "profile_id": "p"
        }))
        .expect("a schedule")
    }

    const LONG_AGO: &str = "2026-01-01T00:00:00Z";

    #[test]
    fn a_schedule_is_due_on_a_listed_day_from_its_minute_until_its_grace_ends() {
        let nightly = weekdays("02:00");
        let due = |now: &str| nightly.due(since(LONG_AGO), &at(now)).map(|w| w.key);
        // 2026-11-17 is a Tuesday.
        assert_eq!(due("2026-11-17T01:59:59[Europe/Amsterdam]"), None);
        let key = Some("2026-11-17".to_string());
        assert_eq!(due("2026-11-17T02:00:00[Europe/Amsterdam]"), key);
        assert_eq!(due("2026-11-17T02:01:59[Europe/Amsterdam]"), key);
        assert_eq!(due("2026-11-17T02:02:00[Europe/Amsterdam]"), None);
        assert_eq!(due("2026-11-17T09:00:00[Europe/Amsterdam]"), None);
        // Saturday.
        assert_eq!(due("2026-11-21T02:00:30[Europe/Amsterdam]"), None);
    }

    #[test]
    fn a_minute_before_midnight_is_still_due_after_it_under_its_own_date() {
        let late = weekdays("23:59");
        let due = late.due(
            since(LONG_AGO),
            &at("2026-11-21T00:00:30[Europe/Amsterdam]"),
        );
        // Friday's, read on Saturday.
        assert_eq!(due.map(|w| w.key), Some("2026-11-20".to_string()));
    }

    #[test]
    fn a_time_that_passed_before_the_routine_was_switched_on_is_neither_due_nor_missed() {
        let nightly = weekdays("02:00");
        let on_at = since("2026-11-17T01:01:00Z"); // 02:01 in Amsterdam
        let now = at("2026-11-17T02:01:30[Europe/Amsterdam]");
        assert_eq!(nightly.due(on_at, &now), None);
        let later = at("2026-11-17T09:00:00[Europe/Amsterdam]");
        assert_eq!(nightly.ended(on_at, &later), vec![]);
    }

    #[test]
    fn at_most_a_week_of_ended_windows_is_looked_back_on() {
        let daily = Schedule {
            days: vec![
                Day::Mon,
                Day::Tue,
                Day::Wed,
                Day::Thu,
                Day::Fri,
                Day::Sat,
                Day::Sun,
            ],
            ..weekdays("02:00")
        };
        let ended = daily.ended(
            since(LONG_AGO),
            &at("2026-11-17T01:00:00[Europe/Amsterdam]"),
        );
        let keys: Vec<_> = ended.iter().map(|w| w.key.as_str()).collect();
        assert_eq!(keys.first(), Some(&"2026-11-16"));
        assert_eq!(keys.last(), Some(&"2026-11-10"));
        assert_eq!(keys.len(), 7);
        // A window still open has not ended.
        let open = daily.ended(
            since(LONG_AGO),
            &at("2026-11-17T02:01:00[Europe/Amsterdam]"),
        );
        assert!(open.iter().all(|w| w.key != "2026-11-17"));
    }

    #[test]
    fn a_missed_date_says_no_fire_was_recorded_and_names_no_cause() {
        let now = at("2026-11-17T09:00:00[Europe/Amsterdam]");
        let ended = weekdays("02:00").ended(since(LONG_AGO), &now);
        assert_eq!(
            ended[0].missed_reason(&now),
            "No fire was recorded between 02:00 and 02:02."
        );
    }

    /// Amsterdam's clocks go from 02:00 to 03:00 on 2026-03-29 and back at 03:00 on 2026-10-25.
    #[test]
    fn a_time_the_clocks_skip_fires_later_and_a_time_they_repeat_keeps_one_key() {
        let mut nightly = weekdays("02:30");
        nightly.days = vec![Day::Sun];
        let due = |now: &str| nightly.due(since(LONG_AGO), &at(now)).map(|w| w.key);
        assert_eq!(
            due("2026-03-29T03:30:10[Europe/Amsterdam]"),
            Some("2026-03-29".into())
        );
        assert_eq!(
            due("2026-10-25T02:30:10+02:00[Europe/Amsterdam]"),
            Some("2026-10-25".into())
        );
        assert_eq!(due("2026-10-25T02:30:10+01:00[Europe/Amsterdam]"), None);
    }

    #[test]
    fn a_schedule_that_names_no_moment_is_refused_in_a_sentence() {
        for time in ["", "2:00", "24:00", "02:60", "02:00:00", "+2:00", "０２:00"] {
            assert!(weekdays(time).check().is_err(), "{time:?}");
        }
        for time in ["00:00", "23:59"] {
            assert_eq!(weekdays(time).check(), Ok(()), "{time:?}");
        }
        let with = |days: Vec<Day>, profile_id: &str| Schedule {
            at: "02:00".into(),
            days,
            profile_id: profile_id.into(),
        };
        assert!(with(vec![], "p").check().is_err());
        assert!(with(vec![Day::Mon, Day::Mon], "p").check().is_err());
        assert!(with(vec![Day::Mon], " ").check().is_err());
    }

    #[test]
    fn a_stored_schedule_with_a_field_this_build_does_not_know_does_not_read() {
        let read = serde_json::from_str::<Schedule>(
            r#"{"at":"02:00","days":["mon"],"profile_id":"p","merge":true}"#,
        );
        assert!(read.is_err());
    }
}
