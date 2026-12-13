import { describe, expect, it } from "vitest";
import { optionIsMeta, trackOption, type OptionHeld } from "./optionmeta";

const key = (type: string, code: string, altKey: boolean) => ({ type, code, altKey });

describe("which Option key is Meta", () => {
  it("is both by default and neither when switched off, whichever side is held", () => {
    const held: OptionHeld = { left: false, right: true };
    expect(optionIsMeta("both", held)).toBe(true);
    expect(optionIsMeta("none", held)).toBe(false);
  });

  it("tells the left Option from the right one", () => {
    const held: OptionHeld = { left: false, right: false };
    trackOption(held, key("keydown", "AltRight", true));
    trackOption(held, key("keydown", "KeyA", true));
    expect(optionIsMeta("left", held)).toBe(false);
    expect(optionIsMeta("right", held)).toBe(true);

    trackOption(held, key("keyup", "AltRight", false));
    trackOption(held, key("keydown", "AltLeft", true));
    expect(optionIsMeta("left", held)).toBe(true);
    expect(optionIsMeta("right", held)).toBe(false);
  });

  it("forgets an Option released while the window was not looking", () => {
    const held: OptionHeld = { left: true, right: true };
    trackOption(held, key("keydown", "KeyA", false));
    expect(held).toEqual({ left: false, right: false });
  });
});
