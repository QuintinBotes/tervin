/** @vitest-environment jsdom */

/** The language in force: chosen, laid over English, and changed under a window that stays (#1039). */

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { memo } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EnglishOriginals } from "@/design/tervin/EnglishOriginals";
import { followLanguage, languageFor, putInForce, speakFirst, useSpokenTag } from "./language";
import { useWorkspace } from "./store";
import { readerLocale, speak, spokenTag, STRINGS, t, unreadSaid } from "./strings";

const nothing = () => false;
let stop = () => {};

beforeEach(() => localStorage.clear());
afterEach(async () => {
  stop();
  stop = () => {};
  cleanup();
  await act(() => putInForce("en"));
  useWorkspace.setState((s) => ({ spokenLanguage: "en", appearance: { ...s.appearance, language: "system" } }));
});

describe("which language", () => {
  it("follows_the_mac_and_is_english_where_there_is_no_file_for_it", () => {
    expect(languageFor("system", "nl-BE")).toBe("nl");
    expect(languageFor("system", "eo")).toBe("en");
    expect(languageFor("en", "nl-NL")).toBe("en");
    expect(languageFor("nl", "en-US")).toBe("nl");
    expect(languageFor("toString", "en-US")).toBe("en");
  });

  it("reads_a_norwegian_mac_as_bokmal_and_leaves_nynorsk_english", () => {
    for (const mac of ["nb", "nb-NO", "no", "no-NO"]) expect(languageFor("system", mac)).toBe("nb");
    for (const mac of ["nn", "nn-NO"]) expect(languageFor("system", mac)).toBe("en");
  });

  it("follows_a_chinese_mac_by_its_script_and_takes_a_chosen_tag_whole", () => {
    for (const mac of ["zh", "zh-CN", "zh-SG", "zh-Hans", "zh-Hans-HK"]) expect(languageFor("system", mac)).toBe("zh-Hans");
    for (const mac of ["zh-TW", "zh-HK", "zh-MO", "zh-Hant", "zh-Hant-CN"]) expect(languageFor("system", mac)).toBe("en");
    expect(languageFor("zh-Hans", "en-US")).toBe("zh-Hans");
    expect(languageFor("zh", "en-US")).toBe("en");
  });

  it("a_launch_draws_the_remembered_language_first", async () => {
    localStorage.setItem("tervin.language", "nl");
    await speakFirst();
    expect(spokenTag()).toBe("nl");
    expect(document.documentElement.lang).toBe("nl");
    expect(t("app.settings")).toBe("Instellingen");
  });
});

describe("a sentence", () => {
  it("is_english_where_the_language_has_none", () => {
    speak({ tag: "nl", lines: { "app.history": "Geschiedenis" }, unread: nothing });
    expect(t("app.history")).toBe("Geschiedenis");
    expect(t("app.settings")).toBe(STRINGS["app.settings"]);
  });

  it("takes_the_plural_arm_its_own_language_has_for_the_count", () => {
    const key = "history.count";
    const count = (n: number | string) => t(key as never, { n });
    speak({ tag: "pl", lines: { [key]: "{n, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}" } as never, unread: nothing });
    expect([1, 3, 5, 22, "3"].map(count)).toEqual(["1 plik", "3 pliki", "5 plików", "22 pliki", "3 pliki"]);
    speak({ tag: "zh", lines: { [key]: "{n, plural, other {# 个文件}}" } as never, unread: nothing });
    expect([1, 5].map(count)).toEqual(["1 个文件", "5 个文件"]);
  });

  it("numbers_and_dates_follow_the_reader_and_the_macs_own_region_where_it_is_the_same_language", () => {
    expect(readerLocale()).toBeUndefined();
    speak({ tag: "nl", lines: {}, unread: nothing });
    expect(readerLocale()).toBe("nl");
  });
});

/** Drawn once and never told anything: what a `memo` in the tree is. */
const Kept = memo(function Kept() {
  useSpokenTag();
  return <p>{t("app.settings")}</p>;
});

describe("a change", () => {
  it("is_drawn_in_the_open_window_without_reloading_it", async () => {
    stop = followLanguage();
    render(<Kept />);
    screen.getByText("Settings");
    act(() => useWorkspace.setState((s) => ({ appearance: { ...s.appearance, language: "nl" } })));
    await screen.findByText("Instellingen");
    expect(localStorage.getItem("tervin.language")).toBe("nl");
    act(() => useWorkspace.setState((s) => ({ appearance: { ...s.appearance, language: "en" } })));
    await screen.findByText("Settings");
  });

  it("the_last_choice_wins_over_a_slower_earlier_one", async () => {
    const first = putInForce("nl");
    await putInForce("en");
    await first;
    expect(spokenTag()).toBe("en");
  });
});

describe("an unread safety sentence", () => {
  const Sheet = () => (
    <div role="dialog">
      <button type="button">{t("approval.allowOnce")}</button>
      <EnglishOriginals />
    </div>
  );

  it("is_marked_once_on_its_sheet_with_its_english_there", async () => {
    await act(() => putInForce("nl"));
    act(() => useWorkspace.setState({ spokenLanguage: "nl" }));
    render(<Sheet />);
    const mark = screen.getByTestId("english-originals");
    await waitFor(() => expect(mark.hidden).toBe(false));
    expect(screen.queryByText(STRINGS["approval.allowOnce"])).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t("originals.show") }));
    screen.getByText(STRINGS["approval.allowOnce"]);
  });

  it("loses_its_mark_once_a_speaker_has_read_it_and_english_has_none", async () => {
    speak({ tag: "nl", lines: { "approval.allowOnce": "Eén keer toestaan" }, unread: nothing });
    act(() => useWorkspace.setState({ spokenLanguage: "nl" }));
    render(<Sheet />);
    expect(screen.getByTestId("english-originals").hidden).toBe(true);
    expect(unreadSaid().size).toBe(0);
    act(() => {
      speak(null);
      useWorkspace.setState({ spokenLanguage: "en" });
    });
    expect(screen.queryByTestId("english-originals")).toBeNull();
  });
});
