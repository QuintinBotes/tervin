/**
 * @vitest-environment jsdom
 *
 * Releasing a subscription, when the release fails.
 *
 * `api.on` promised it "never rejects", and the promise covered only the subscribe
 * half. The unsubscribe it resolves to is typed `() => void` and is not one — Tauri's
 * `_unlisten` is `async` — so every caller released with a bare `un()` and none of them
 * could have known there was a rejection to catch. When the webview's own
 * `unregisterListener` failed on an entry it had already dropped, that rejection reached
 * `main.tsx`'s `unhandledrejection` handler and was drawn to the user as a fault. It is
 * not one: the goal of an unsubscribe is "no more events", and a listener that is
 * already gone has met it.
 *
 * Driven through the real `@tauri-apps/api/event` rather than a stub of it — the thing
 * under test is exactly the seam between `api.on` and that module, and a mock of
 * `listen` would return whatever unsubscribe this test felt like writing. What is
 * replaced is only the webview underneath: `window.__TAURI_INTERNALS__`, the object the
 * Tauri runtime injects, and `window.__TAURI_EVENT_PLUGIN_INTERNALS__`, whose
 * `unregisterListener` is where the reported TypeError was raised.
 *
 * **What this observes, and where.** In the shipped app the rejection surfaces as
 * `window`'s `unhandledrejection` event, which is the one `main.tsx` listens for. jsdom
 * does not implement that dispatch at all, so the assertion is made one level down, at
 * the runtime that does track it: Node's `unhandledRejection`. Same rejection, same
 * question — did anything catch it — measured where this environment can see it.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as api from "./api";

/** Every `invoke` that crossed the bridge, in order. */
let invoked: { command: string; args: Record<string, unknown> }[] = [];

/** The event callbacks `transformCallback` handed out, by the id it returned. */
let callbacks: Record<number, (message: unknown) => void> = {};

/** What the webview knows about each live subscription, keyed by its event id. */
let listeners: Record<number, { handlerId: number }> = {};

let nextCallbackId = 1;
let nextEventId = 1;

/** Rejections nothing caught, as Node saw them. */
let unhandled: unknown[] = [];

const noteRejection = (reason: unknown) => {
  unhandled.push(reason);
};

beforeEach(() => {
  invoked = [];
  callbacks = {};
  listeners = {};
  nextCallbackId = 1;
  nextEventId = 1;
  unhandled = [];
  process.on("unhandledRejection", noteRejection);

  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: Record<string, unknown>) => {
      invoked.push({ command, args });
      switch (command) {
        case "plugin:event|listen": {
          const eventId = nextEventId++;
          listeners[eventId] = { handlerId: args.handler as number };
          return Promise.resolve(eventId);
        }
        case "plugin:event|unlisten":
          return Promise.resolve(null);
        case "ui_log":
          return Promise.resolve(null);
        default:
          return Promise.reject(new Error(`unstubbed command: ${command}`));
      }
    },
    transformCallback: (callback: (message: unknown) => void) => {
      const id = nextCallbackId++;
      callbacks[id] = callback;
      return id;
    },
  };

  (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
    // Kept as a real property read rather than a hand-thrown message: what the webview
    // does here is look the entry up and take its handler id, and when the entry has
    // already gone that read *is* the TypeError the owner saw. The engines word it
    // differently — Safari says "undefined is not an object", V8 says "Cannot read
    // properties of undefined" — so the test reproduces the mechanism, not the string.
    // The `!` is the assumption, and it is the webview's own: the entry is looked up
    // and read without a check, which is why a dropped one is a TypeError and not a
    // quiet no-op. It erases to nothing, so what runs here is the same property read.
    unregisterListener: (_event: string, eventId: number) => {
      delete callbacks[listeners[eventId]!.handlerId];
      delete listeners[eventId];
    },
  };
});

afterEach(() => {
  process.off("unhandledRejection", noteRejection);
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  delete (window as unknown as Record<string, unknown>).__TAURI_EVENT_PLUGIN_INTERNALS__;
});

/**
 * Give Node the turn it needs to decide a rejection was never handled.
 *
 * `unhandledRejection` is emitted after the microtask queue drains, so an `await` on a
 * resolved promise is not enough to have missed one.
 */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Hand an event to whatever `listen` registered for `eventId`, the way the host does. */
function deliver(eventId: number, event: string, payload: unknown): void {
  callbacks[listeners[eventId]!.handlerId]?.({ event, id: eventId, payload });
}

/** The webview forgetting a subscription before the app gets round to releasing it. */
function dropTheEntry(eventId: number): void {
  delete listeners[eventId];
}

describe("releasing a subscription whose listener the webview already dropped", () => {
  it("does_not_produce_an_unhandled_rejection", async () => {
    const sub = api.on<string>("block://finished", () => {});
    await sub;
    dropTheEntry(1);

    // Released exactly the way `App.tsx`, `TerminalPane.tsx` and `DebugSurface.tsx`
    // release: a voided promise with no `.catch` anywhere on it.
    void sub.then((un) => un());
    await settle();

    expect(unhandled).toEqual([]);
  });

  it("is_recorded_at_debug_rather_than_reported_as_an_error", async () => {
    const sub = api.on<string>("block://finished", () => {});
    await sub;
    dropTheEntry(1);

    void sub.then((un) => un());
    await settle();

    const logged = invoked.filter((call) => call.command === "ui_log");
    expect(logged).toHaveLength(1);
    // Not `error`: nothing was lost and there is nothing the person could do about it,
    // so this must not become a line that reads like a failure in the log feed.
    expect(logged[0]?.args.level).toBe("debug");
    expect(String(logged[0]?.args.message)).toContain("block://finished");
  });

  it("leaves_the_next_subscription_delivering_events", async () => {
    const first = api.on<string>("block://finished", () => {});
    await first;
    dropTheEntry(1);
    void first.then((un) => un());
    await settle();

    const seen: string[] = [];
    await api.on<string>("block://started", (payload) => seen.push(payload));
    deliver(2, "block://started", "blk_after");

    expect(seen).toEqual(["blk_after"]);
    expect(unhandled).toEqual([]);
  });
});

describe("releasing a subscription the webview still knows about", () => {
  it("unlistens_on_the_host_and_stops_the_handler", async () => {
    const seen: string[] = [];
    const sub = api.on<string>("block://finished", (payload) => seen.push(payload));
    await sub;
    deliver(1, "block://finished", "blk_before");

    void sub.then((un) => un());
    await settle();

    // The guard wraps the release; it does not skip it. Without this the fix could be
    // "swallow the unsubscribe", which stops no events at all.
    expect(invoked.map((call) => call.command)).toContain("plugin:event|unlisten");
    expect(listeners[1]).toBeUndefined();
    expect(invoked.filter((call) => call.command === "ui_log")).toEqual([]);
    expect(seen).toEqual(["blk_before"]);
    expect(unhandled).toEqual([]);
  });
});

describe("a subscription the host refuses (#396)", () => {
  it("tells_the_caller_so_and_still_resolves_to_a_release", async () => {
    const internals = (window as unknown as Record<string, { invoke: (c: string, a: Record<string, unknown>) => Promise<unknown> }>)
      .__TAURI_INTERNALS__!;
    const real = internals.invoke;
    internals.invoke = (command, args) =>
      command === "plugin:event|listen" ? Promise.reject(new Error("not allowed by ACL")) : real(command, args);
    let failed = 0;

    const release = await api.on<string>("thread://event", () => {}, () => failed++);
    release();
    await settle();

    expect(failed).toBe(1);
    expect(unhandled).toEqual([]);
  });
});

describe("a subscription in one of several windows (#330)", () => {
  const listenTarget = () =>
    invoked.find((call) => call.command === "plugin:event|listen")?.args.target;

  it("listens_for_events_sent_to_its_own_window", async () => {
    const internals = (window as unknown as Record<string, Record<string, unknown>>).__TAURI_INTERNALS__!;
    internals.metadata = { currentWebview: { label: "main-2" } };
    await api.on<string>("trigger://fired", () => {});
    // Not `Any`, which hears an event sent to another window; not `AnyLabel`, which
    // Tauri's per-window theme event filters out.
    expect(listenTarget()).toEqual({ kind: "WebviewWindow", label: "main-2" });
  });

  it("is_main_where_the_page_names_no_window", async () => {
    await api.on<string>("trigger://fired", () => {});
    expect(listenTarget()).toEqual({ kind: "WebviewWindow", label: "main" });
    expect(api.windowLabel()).toBe("main");
  });
});
