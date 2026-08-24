/**
 * The onboarding wrapper, against the command it calls and the shape it declares.
 *
 * Two things worth asserting here and nothing else. The first is the one
 * `ipc.registered.test.ts` cannot ask: whether the *arguments* line up. Tauri matches a
 * JavaScript key to a Rust parameter by name, so a wrapper that sent one would have it
 * silently ignored, and a wrapper that sent none to a command expecting one would have
 * the parameter arrive as `null`.
 *
 * The second is the mirror itself. `OnboardingSurvey` is a hand-written copy of a
 * `serde` shape whose whole point is that an absent source is *absent* — the Rust side
 * omits the key. A field written `x: T | null` here would tell every component that a
 * null arrives and has to be drawn, which is the row saying zero that the response
 * exists to make undrawable.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Every `invoke` the wrapper made, in order. */
const calls = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[]);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args: args ?? {} });
    return Promise.resolve({});
  },
  // `api.ts` imports it for the terminal's output channel; nothing here opens one.
  Channel: class {},
}));

const api = await import("./api");

const HERE = new URL("./", import.meta.url).pathname;
const COMMANDS_RS = join(HERE, "..", "..", "..", "crates", "tervin-app", "src", "commands.rs");
const API_TS = join(HERE, "api.ts");

beforeEach(() => {
  calls.length = 0;
});

/**
 * The binding names in a Rust parameter list, split at the commas that separate
 * parameters rather than the ones inside a type.
 *
 * `State<'_, Arc<AppState>>` contains two commas of its own, so a plain split reports
 * three parameters where there is one.
 */
function topLevelParameters(list: string): string[] {
  const names: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of list) {
    if ("<([".includes(character)) depth += 1;
    else if (">)]".includes(character)) depth -= 1;
    if (character === "," && depth === 0) {
      names.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  names.push(current);
  return names
    .map((p) => p.trim().split(":")[0]!.trim())
    .filter((p) => p.length > 0);
}

describe("the onboarding survey wrapper", () => {
  it("asks_for_the_survey_with_no_arguments_the_host_would_ignore", async () => {
    await api.onboardingSurvey();

    expect(calls).toHaveLength(1);
    expect(calls[0]!.command).toBe("onboarding_survey");
    expect(
      Object.keys(calls[0]!.args),
      "the host takes only its own State, so any key sent here is one it discards",
    ).toEqual([]);

    // And the other side of that claim, read from the real source rather than assumed:
    // the command declares no parameter of its own either.
    const source = readFileSync(COMMANDS_RS, "utf8");
    const signature = source.match(/pub async fn onboarding_survey\s*\(([^)]*)\)/);
    expect(signature, `commands.rs declares no onboarding_survey:\n${COMMANDS_RS}`).not.toBeNull();
    const declared = topLevelParameters(signature![1]!);
    expect(
      declared,
      "a parameter added on the Rust side without one being sent here arrives as null",
    ).toEqual(["state"]);
  });

  it("declares_an_absent_source_as_missing_rather_than_as_null", () => {
    const source = readFileSync(API_TS, "utf8");
    const body = source.match(/export interface OnboardingSurvey \{([\s\S]*?)\n\}/);
    expect(body, "the OnboardingSurvey interface was not found; this scan is broken").not.toBeNull();

    const fields = body![1]!
      .split("\n")
      .map((line) => line.replace(/\/\/.*$/, "").trim())
      .filter((line) => /^[a-z_]+\??:/.test(line));

    // Guard: a regex that matched nothing would make both assertions below vacuous.
    expect(fields.length, `the field scan found ${fields.length} fields`).toBeGreaterThan(4);

    const nullable = fields.filter((f) => f.includes("null"));
    expect(
      nullable,
      `These fields say a null can arrive:\n${nullable.join("\n")}\n` +
        `Nothing on the Rust side sends one — the key is omitted — and a component ` +
        `written to draw the null draws the empty row this shape exists to prevent.`,
    ).toEqual([]);

    const required = fields.filter((f) => !/^[a-z_]+\?:/.test(f));
    expect(
      required,
      `These fields are declared as always present:\n${required.join("\n")}\n` +
        `Every source in the survey can be missing, because a machine can lack it.`,
    ).toEqual([]);
  });
});
