/**
 * @vitest-environment jsdom
 *
 * The macOS section, and the rule that it may not draw a switch it cannot honour.
 *
 * Spec 18's mockup has this tab as nineteen toggles, all but two of them on. The build
 * has almost none of it, so the section ships a level per row instead — and the whole
 * value of that is a property only a rendered panel can be held to: a row reporting an
 * absence must carry the reason and must carry nothing to press. A toggle that would
 * never move is the silent disabled control `docs/DESIGN.md` rejects; a toggle that
 * moves and changes nothing is worse, because it reads as a feature.
 *
 * `crates/tervin-app/tests/macos_capabilities.rs` owns the other half — that the levels
 * and reasons the host sends are honest ones. This file owns what happens to them on
 * screen, so the status is stood in for: it is the one thing in a jsdom test that cannot
 * be the real Tauri boundary, and `lib/ipc.registered.test.ts` is what proves the command
 * behind it exists.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { SettingsSurface } from "./SettingsPanel";

/**
 * One row of each level, shaped exactly as the host sends them.
 *
 * Not the whole table: this is a test about how a level is drawn, and twenty copies of
 * the same assertion would only make the real table's wording load-bearing here. The
 * three rows are the three cases the renderer branches on, and `system_appearance` is
 * the one the host can report either way.
 */
/**
 * Settings' own navigation, which is every other button in the rail.
 *
 * Written out rather than derived, so that adding a page is a deliberate edit here: the
 * claim below is "these buttons and nothing else", and a list that grew itself would
 * quietly absorb a control this test exists to catch.
 *
 * Five since the rail became pages. The seven sections that were rail rows of their own —
 * macOS among them — open from a row inside the page they are filed under, which is why
 * this test presses twice to reach one.
 */
const PAGE_LABELS = ["Appearance", "Ledger", "Agents", "Bridge", "About"];

const STATUS: api.MacosStatus = {
  on_macos: true,
  platform: "macos",
  not_applicable: null,
  groups: [
    {
      title: "Notification Center",
      rows: [
        {
          id: "notify_time_sensitive",
          label: "Time Sensitive for permissions",
          detail: "Permission requests break through Focus; everything else stays quiet.",
          level: {
            level: "unsupported",
            reason:
              "A Time Sensitive notification needs an entitlement Apple issues only against a paid Developer provisioning profile, and Tervin is deliberately unsigned.",
          },
        },
      ],
    },
    {
      title: "System conventions",
      rows: [
        {
          id: "system_appearance",
          label: "Follow system appearance",
          detail: "Light and dark follow macOS; this window reports dark right now.",
          level: { level: "supported" },
        },
        {
          id: "accessibility",
          label: "VoiceOver and Reduce Motion",
          detail: "Screen reader semantics throughout, and motion that follows the system.",
          level: {
            level: "partial",
            note: "Reduce Motion is honoured. VoiceOver itself has been read by nobody: the assertions behind this are about the document.",
          },
        },
      ],
    },
  ],
};

beforeEach(() => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE } });
  vi.spyOn(api, "macosStatus").mockResolvedValue(STATUS);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * Open Settings on the macOS section. It opens on Appearance.
 *
 * Two presses since the rail became five pages: macOS is filed under About — what this
 * build does natively on this machine, under what this build is — and opens from a row on
 * that page rather than from a rail row of its own.
 */
async function openMacos() {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-about"));
  fireEvent.click(view.getByTestId("settings-nav-macos"));
  // The section reads its status once on mount; the row list does not exist until then.
  await view.findByTestId("macos-row-system_appearance");
  return view;
}

describe("the macOS section", () => {
  it("every_row_is_drawn_with_the_level_it_reports", async () => {
    const view = await openMacos();

    for (const group of STATUS.groups) {
      expect(view.getByText(group.title)).toBeTruthy();
      for (const row of group.rows) {
        const el = view.getByTestId(`macos-row-${row.id}`);
        expect(el.textContent).toContain(row.label);
        // The row says what it is about, not only whether Tervin does it: "Absent" with
        // no subject is a verdict on a question the reader was never told.
        expect(el.textContent).toContain(row.detail);
      }
    }

    // Three levels, three words, and none of them the type's own name.
    expect(view.getByTestId("macos-level-system_appearance").textContent).toBe("Built");
    expect(view.getByTestId("macos-level-accessibility").textContent).toBe("Partly");
    expect(view.getByTestId("macos-level-notify_time_sensitive").textContent).toBe("Absent");
  });

  it("a_row_that_reports_an_absence_carries_the_reason_and_nothing_to_press", async () => {
    const view = await openMacos();
    const row = view.getByTestId("macos-row-notify_time_sensitive");

    // Verbatim. Summarising a reason is how a permanent limit becomes a shrug — this one
    // is a consequence of shipping unsigned, which SECURITY.md records as a decision.
    expect(view.getByTestId("macos-reason-notify_time_sensitive").textContent).toBe(
      "A Time Sensitive notification needs an entitlement Apple issues only against a paid Developer provisioning profile, and Tervin is deliberately unsigned.",
    );

    // The claim this file exists for. Not "the toggle is disabled" — there is no toggle,
    // because a control on a row that says the thing does not exist is a control that
    // cannot do anything.
    expect(row.querySelectorAll("input, select, textarea, button").length).toBe(0);
  });

  it("no_row_in_the_section_offers_a_switch_for_something_this_build_does_not_do", async () => {
    const view = await openMacos();

    for (const group of STATUS.groups) {
      for (const row of group.rows) {
        if (row.level.level === "supported" || row.level.level === "partial") continue;
        const el = view.getByTestId(`macos-row-${row.id}`);
        expect(el.querySelectorAll("input, select, textarea, button").length).toBe(0);
      }
    }

    // And nothing anywhere in the section sets a macOS preference: nineteen designed
    // switches, none shipped.
    //
    // Scoped to the section rather than to the dialog, and the narrowing is a consequence
    // of the rail rather than a weakening of the claim. macOS opens inside the About page
    // now, so the dialog also holds About's own controls — the update-consent switch among
    // them — and a query over the whole panel would be asserting that About has no
    // controls, which is a claim about a different section entirely. The element is the
    // one `aria-controls` names, so what is measured is exactly what the row revealed.
    const section = view
      .getByTestId("settings-surface")
      .querySelector("#settings-group-body-macos")!;
    expect(section.querySelectorAll("input, select, textarea").length).toBe(0);
    expect([...section.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "Open Appearance",
    ]);

    // The rail is still five rows, and every section is still reachable, which is the claim
    // `settings.nav.dom.test.tsx` owns in full, checked here only far enough that a rail
    // which had quietly lost a row would fail this too. The Close beneath them went with
    // the dialog in phase 2b: Settings is a surface, and the way out is another surface.
    const rail = view.getByTestId("settings-surface").querySelector("nav")!;
    expect([...rail.querySelectorAll("button")].map((b) => b.textContent)).toEqual(PAGE_LABELS);
  });

  it("a_caveated_row_shows_the_note_rather_than_only_the_word_partly", async () => {
    const view = await openMacos();
    // "Partly" on its own is the fake feature parity in miniature: it claims a capability
    // and hides which half is missing.
    expect(view.getByTestId("macos-note-accessibility").textContent).toContain(
      "read by nobody",
    );
  });

  it("the_built_row_sends_you_to_appearance_instead_of_repeating_its_switch", async () => {
    const view = await openMacos();

    fireEvent.click(view.getByTestId("macos-open-appearance"));

    // Appearance's own control, which is the only place the setting is written. Two
    // switches for one setting would be two places to disagree about which is in force.
    expect(view.getByTestId("theme-sync")).toBeTruthy();
    expect(view.queryByTestId("macos-row-system_appearance")).toBeNull();
  });

  it("an_unreadable_status_says_so_rather_than_drawing_an_empty_section", async () => {
    vi.spyOn(api, "macosStatus").mockRejectedValue(new Error("no window"));
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-about"));
    fireEvent.click(view.getByTestId("settings-nav-macos"));

    const notice = await view.findByTestId("macos-unread");
    // An empty macOS section reads as "Tervin does none of this", which happens to be
    // nearly true and is still not what a failed read is evidence for.
    expect(notice.textContent).toContain("could not read");
    expect(notice.textContent).toContain("no window");
  });

  it("off_the_platform_the_section_is_one_sentence_and_no_rows", async () => {
    vi.spyOn(api, "macosStatus").mockResolvedValue({
      on_macos: false,
      platform: "linux",
      not_applicable:
        "This build is running on linux. Everything in this section is macOS integration.",
      groups: [],
    });
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-about"));
    fireEvent.click(view.getByTestId("settings-nav-macos"));

    const notice = await view.findByTestId("macos-not-applicable");
    expect(notice.textContent).toContain("linux");
    // Twenty rows explaining that Linux has no Dock would be twenty copies of one fact.
    expect(view.queryByTestId("macos-row-dock_badge")).toBeNull();
  });
});
