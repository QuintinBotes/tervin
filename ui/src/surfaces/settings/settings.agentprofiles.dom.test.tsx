/**
 * @vitest-environment jsdom
 *
 * The Agents tab's profile list, when `agents.toml` holds two profiles under one id.
 *
 * The same file the composer's picker and the top bar's menu draw from, and the same
 * rule — kept here in its own file because this list has a control the other two do not.
 * `app.profilepicker.dom.test.tsx` asserts the rule where React first reported it
 * (*"Encountered two children with the same key, `codex`"*); what is asserted here is the
 * radio group, and the reason it needs its own claim is that a `<input type="radio">` is
 * not a list row. Two of them under one `name` with the same `checked` is a group with
 * two selected members — the browser resolves that by keeping the last one — and pressing
 * the second would save a `default_profile` that every lookup resolves back to the first.
 * The setting would read as applied and nothing would have changed.
 *
 * Both rows are still drawn. This panel is the one that names the file and tells the user
 * an unparseable edit is reported with the loaded profiles left in use, so it is the last
 * surface in the product that may quietly show one of two profiles a person can see in
 * their own file.
 *
 * `agentsOverview` is stood in for because a jsdom process has no Tauri host. That the
 * duplicate can reach the UI at all is a fact about the Rust side rather than about this
 * component: `ProfileConfig::read` does not de-duplicate, deliberately, because dropping
 * one would delete a profile somebody wrote.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/** One profile in the shape `agent_runtime::profile::AgentProfile` serialises to. */
function profile(over: Partial<api.AgentProfile> = {}): api.AgentProfile {
  return {
    id: "claude",
    name: "Claude Code",
    runtime_id: "claude-code",
    binary: "claude",
    args: [],
    env: {},
    model: null,
    permission_mode: null,
    badge: null,
    sensitive: false,
    ...over,
  };
}

/** Where the panel says the profiles live, and what the refusal has to name. */
const PROFILES_PATH = "~/.config/tervin/agents.toml";

/** The overview with the duplicate in it, as `commands::agents_overview` returns one. */
function overview(profiles: api.AgentProfile[]): api.AgentsOverview {
  return {
    profiles,
    default_profile: "codex",
    launch_options: {},
    tiers: {},
    profiles_path: PROFILES_PATH,
    mcp_path: "~/.config/tervin/mcp.json",
  } as api.AgentsOverview;
}

const DUPLICATE = [
  profile({ id: "codex", name: "Codex", runtime_id: "codex", binary: "codex" }),
  profile({ id: "codex", name: "Codex at work", runtime_id: "codex", binary: "codex" }),
];

beforeEach(() => {
  // Seeded rather than fetched: the list is drawn from the store, and a profile left
  // behind by another file would decide what this one counts.
  useWorkspace.setState({
    notices: [],
    agents: overview(DUPLICATE),
    agentsDiscovery: null,
  });
  vi.spyOn(api, "agentsUnclassified").mockResolvedValue([]);
  vi.spyOn(api, "eventRawPayload").mockResolvedValue(null);
});

afterEach(cleanup);

/** Settings, open on Agents, with the mount fetches flushed. */
async function agentsSection() {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-agents"));
  await act(async () => {});
  return view;
}

/** The default-profile radios, in the order the list draws them. */
function radios(root: HTMLElement): HTMLInputElement[] {
  return [...root.querySelectorAll<HTMLInputElement>('input[name="default-profile"]')];
}

describe("two agent profiles saved under one id", () => {
  it("draws_both_rows_rather_than_the_one_react_would_have_kept", async () => {
    const view = await agentsSection();

    // React reconciles by key. With the id as the key one of these two names was the
    // row it drew and the other was a profile the user could see in their file and not
    // on screen — on the panel whose whole job is saying what is in that file.
    expect(view.container.textContent).toContain("Codex at work");
    expect(radios(view.container)).toHaveLength(2);
  });

  it("does_not_ask_react_to_reconcile_two_rows_under_one_key", async () => {
    // The symptom itself, asserted rather than inferred from the rows above: a key
    // collision is a console warning and a dropped row, and a fix that kept the rows by
    // some other means would still leave the warning behind.
    const warnings: unknown[][] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((...args) => {
      warnings.push(args);
    });
    try {
      await agentsSection();
    } finally {
      spy.mockRestore();
    }

    const keyed = warnings.filter((w) => String(w[0] ?? "").includes("same key"));
    expect(keyed).toEqual([]);
  });

  it("refuses_the_second_radio_and_says_which_file_to_change", async () => {
    const view = await agentsSection();
    const [first, second] = radios(view.container);

    // The first resolves, so it is live and its title is the ordinary one.
    expect(first!.disabled).toBe(false);
    expect(first!.title).toBe("Use as the default");
    // The second cannot be selected, started, or told apart from the first by anything
    // that resolves an id, so it is refused and the reason names the id and the file.
    expect(second!.disabled).toBe(true);
    expect(second!.title).toContain('"codex"');
    expect(second!.title).toContain(PROFILES_PATH);
  });

  it("says_it_in_a_word_and_not_only_in_a_tooltip_the_reader_cannot_open", async () => {
    // `docs/INDICATION.md` §5's own caveat, at the one control it bites hardest on: a
    // browser dispatches no pointer events to a disabled element, so the `title` above
    // is unreachable for exactly the reader who needs it — and a radio has no label of
    // its own to change the way a button's does. The word is on the row.
    const view = await agentsSection();
    const rows = [...view.container.querySelectorAll<HTMLElement>('input[name="default-profile"]')].map(
      (radio) => radio.parentElement!,
    );

    expect(rows[1]!.textContent).toContain("duplicate id");
    // And only on the row that is refused: a marker on both would say the file has two
    // problems where it has one.
    expect(rows[0]!.textContent).not.toContain("duplicate id");
  });

  it("checks_only_the_row_the_default_actually_resolves_to", async () => {
    const view = await agentsSection();

    // `default_profile: "codex"` resolves to the first match. A radio group with two
    // checked members is the interface claiming a selection it cannot express, and the
    // browser would settle it by keeping the later one — the profile that is not in use.
    expect(radios(view.container).filter((r) => r.checked)).toHaveLength(1);
    expect(radios(view.container)[0]!.checked).toBe(true);
  });

  it("leaves_a_list_without_duplicates_exactly_as_it_was", async () => {
    // The ordinary case is the majority of installs, and a refusal that leaked into it
    // would disable a control nobody could re-enable. No row is shadowed, so every
    // radio is live and the checked one is the default.
    useWorkspace.setState({
      agents: overview([
        profile(),
        profile({ id: "codex", name: "Codex", runtime_id: "codex", binary: "codex" }),
      ]),
    });
    const view = await agentsSection();

    expect(radios(view.container).every((r) => !r.disabled)).toBe(true);
    expect(radios(view.container).filter((r) => r.checked)).toHaveLength(1);
  });
});

describe("circuit-breaker's own row (spec 022 FR-008)", () => {
  const row = async (found: api.BreakerFound) => {
    vi.spyOn(api, "circuitBreakerFound").mockResolvedValue(found);
    useWorkspace.setState({ agentsDiscovery: { discovered: [], import_candidates: [] } });
    const view = await agentsSection();
    const drawn = view.getByTestId("settings-breaker");
    return `${drawn.innerHTML} ${drawn.textContent}`;
  };

  it("the_cb_row_carries_its_own_evals_sentence_and_nothing_else_describes_its_effect", async () => {
    const text = await row({ path: "/opt/bin/cb", version: "0.2.0", problem: null });
    expect(text).toContain("Found");
    expect(text).toContain("/opt/bin/cb");
    expect(text).toContain("worse on three of five cases and better on none (mean delta -0.147), not re-scored since.");
    const { STRINGS } = await import("../../lib/strings");
    const about = Object.entries(STRINGS).filter(([key, words]) =>
      /breaker/.test(key + words) && /worse|better|improve|fewer|faster|scored/i.test(words));
    expect(about.map(([key]) => key)).toEqual(["settings.breaker.evals"]);
  });

  it("a_cb_that_cannot_be_used_says_why_and_is_never_called_not_installed_unproven", async () => {
    const text = await row({ path: null, version: null, problem: "The login shell did not answer." });
    expect(text).toContain("None to use");
    expect(text).toContain("The login shell did not answer.");
    expect(text).not.toMatch(/not installed|Not found/);
  });
});
