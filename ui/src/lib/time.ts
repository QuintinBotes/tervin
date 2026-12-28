import { readerLocale, t } from "./strings";

// Host timestamps and measured durations arrive in milliseconds; the UI reads seconds.
const MS_PER_SECOND = 1000;
// Base-sixty remainders keep seconds and minutes from overflowing their displayed unit.
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
// Below ten seconds a measured tenth is useful; beyond that it adds a digit nobody reads.
const PRECISE_DURATION_MS = 10 * MS_PER_SECOND;
// One decimal preserves measured tenths without claiming millisecond precision in a row.
const DURATION_DECIMALS = 1;
// Two places keep the remainder aligned while a clock ticks from nine to ten.
const REMAINDER_DIGITS = 2;
// Calendar subtraction keeps Yesterday correct across month, year and daylight-saving changes.
const PREVIOUS_DAY = 1;

/**
 * A ticking clock uses whole seconds because a tenth would be stale between redraws.
 * Unlike a completed duration, it floors the time observed so far and clamps clock skew
 * to zero when the host's start timestamp is just ahead of the browser's clock.
 */
export function formatElapsed(ms: number): string {
  return formatWholeSeconds(Math.max(0, Math.floor(ms / MS_PER_SECOND)));
}

/**
 * A completed measurement keeps tenths below ten seconds, then rounds to whole seconds.
 * Unlike an elapsed clock, its final timestamps can support that fractional precision.
 */
export function formatDuration(ms: number): string {
  if (ms < PRECISE_DURATION_MS) {
    return `${(ms / MS_PER_SECOND).toFixed(DURATION_DECIMALS)}s`;
  }
  return formatWholeSeconds(Math.round(ms / MS_PER_SECOND));
}

// Both duration words share the carry arithmetic, so rounding cannot produce "1m 60s".
// Hours keep accumulating past a day to preserve the units used by running and finished work.
function formatWholeSeconds(seconds: number): string {
  if (seconds < SECONDS_PER_MINUTE) return `${seconds}s`;
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  if (minutes < MINUTES_PER_HOUR) {
    return `${minutes}m ${String(seconds % SECONDS_PER_MINUTE).padStart(REMAINDER_DIGITS, "0")}s`;
  }
  return `${Math.floor(minutes / MINUTES_PER_HOUR)}h ${String(minutes % MINUTES_PER_HOUR).padStart(REMAINDER_DIGITS, "0")}m`;
}

/**
 * How long somebody or something has been waiting, in the coarse words a glance needs:
 * `40 s`, `2 min`, `1 h 05 min`. A ticking row redraws every few seconds, so seconds past
 * the first minute would change faster than anyone reads them.
 */
export function formatWaited(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / MS_PER_SECOND));
  if (seconds < SECONDS_PER_MINUTE) return `${seconds} s`;
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  if (minutes < MINUTES_PER_HOUR) return `${minutes} min`;
  return `${Math.floor(minutes / MINUTES_PER_HOUR)} h ${String(minutes % MINUTES_PER_HOUR).padStart(REMAINDER_DIGITS, "0")} min`;
}

/**
 * History's rows and session ranges use the same local, 24-hour clock on every date.
 * The separate day label supplies the date so an older session still shows its time range.
 */
export function formatClock(iso: string): string {
  return new Date(iso).toLocaleTimeString(readerLocale(), {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/**
 * Debug preserves the host's clock instead of applying this machine's zone or locale.
 * An unreadable timestamp stays verbatim, so a record never becomes `Invalid Date`.
 */
export function timeOf(at: string): string {
  const found = /T(\d{2}:\d{2}:\d{2})/.exec(at);
  return found ? found[1]! : at;
}

/**
 * History names Today and Yesterday because those are the days people scan for by name.
 * Older dates carry the year only when it differs; an explicit now makes midnight testable.
 */
export function dayLabel(iso: string, now: number = Date.now()): string {
  const when = new Date(iso);
  const today = new Date(now);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - PREVIOUS_DAY);
  if (when.toDateString() === today.toDateString()) return t("history.group.today");
  if (when.toDateString() === yesterday.toDateString()) return t("history.group.yesterday");
  return when.toLocaleDateString(readerLocale(), {
    month: "short",
    day: "numeric",
    year: when.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}
