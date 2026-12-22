import type * as api from "./lib/api";

/** What `thread_events` answers for a record it read whole, or with what was left out of it. */
export const storedPage = (events: api.TervinEvent[], left: Partial<api.ThreadPage> = {}): api.ThreadPage => ({
  events,
  omitted: 0,
  cut: false,
  unreadable: 0,
  before: null,
  ...left,
});
