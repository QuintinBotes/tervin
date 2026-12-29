import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { sayNotSent } from "./notsent";
import { useWorkspace } from "./store";

const refused = { code: "pane_not_sent", message: "so this was not sent" };

describe("input a pane did not take", () => {
  beforeEach(() => useWorkspace.setState({ notices: [] }));

  it("is said in the window once however many keys were refused", () => {
    expect(sayNotSent(refused)).toBe(true);
    expect(sayNotSent({ ...refused })).toBe(true);
    expect(useWorkspace.getState().notices).toEqual([refused.message]);
  });

  it("leaves every other failure to the log", () => {
    expect(sayNotSent({ code: "pty_write", message: "gone" })).toBe(false);
    expect(sayNotSent(new Error("x"))).toBe(false);
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  // `main.tsx` starts the application when it is imported, so its text is read instead.
  it("is asked of every rejection nobody caught, before it is logged", () => {
    const main = readFileSync(resolve(__dirname, "../main.tsx"), "utf8");
    expect(main).toMatch(/"unhandledrejection", \(event\) => \{\s*if \(sayNotSent\(event\.reason\)\) return;/);
  });
});
