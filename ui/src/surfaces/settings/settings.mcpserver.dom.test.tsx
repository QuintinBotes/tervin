/**
 * @vitest-environment jsdom
 *
 * The switch that hands an agent what has run on this machine.
 *
 * Three claims, and the first two are the ones a reviewer should be hardest on:
 *
 *  1. **Off until the host says otherwise, and no control drawn from a guess.** A toggle
 *     rendered before the answer arrives claims a state nobody observed — and the state
 *     it would claim here is "your history is being served".
 *  2. **Its own switch.** External control turns on a socket that can type at your
 *     prompt. This turns on a record of your command history being readable by an agent.
 *     Somebody who made the first decision must not discover they had made the second, so
 *     the two are separate rows reading separate keys.
 *  3. **The hint says what it will not send.** CLAUDE.md's egress rule is a promise the
 *     user is entitled to read before they switch this on, not only a comment in Rust.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { SettingsSurface } from "./SettingsSurface";
import { KNOWLEDGE_KEY, MCP_SERVER_KEY, PASSAGES_KEY } from "./agents";
import { useWorkspace } from "../../lib/store";

/** The Bridge tab, with the host answering `stored` for the MCP key. */
async function bridge(stored: string | null): Promise<HTMLElement> {
  vi.spyOn(api, "settingsGet").mockImplementation(async (key: string) =>
    key === MCP_SERVER_KEY ? stored : null,
  );
  let container!: HTMLElement;
  await act(async () => {
    container = render(<SettingsSurface />).container;
  });
  // Two presses: the bridge is none of the design's eight sections, so it is a group
  // under Advanced. Found by test id rather than by the word on the control, because the
  // control's visible word is "Show" and the section's name is on the row beside it.
  const press = async (id: string) => {
    const at = container.querySelector<HTMLButtonElement>(`[data-testid="settings-nav-${id}"]`);
    if (at) await act(async () => at.click());
  };
  await press("advanced");
  await press("bridge");
  return container;
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined as never);
  useWorkspace.setState({ notices: [] });
});
afterEach(cleanup);

describe("Serving the Ledger over MCP", () => {
  it("is_off_on_a_profile_that_has_never_touched_it", async () => {
    // The default is the whole safety argument. An absent row must read as off, because
    // the failure of defaulting the other way is a machine's history readable by any
    // agent its owner configured, with nobody having decided that.
    const container = await bridge(null);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="mcp-server-toggle"]')).not.toBeNull(),
    );
    const toggle = container.querySelector('[data-testid="mcp-server-toggle"] [role="switch"]');
    expect(toggle?.getAttribute("aria-checked")).toBe("false");
  });

  it("reads_its_own_key_and_not_the_external_control_one", async () => {
    // Two decisions, two keys. A shared switch would mean somebody enabling `tervin ctl`
    // silently enabling this.
    await bridge(null);
    await waitFor(() => expect(api.settingsGet).toHaveBeenCalled());
    const keys = vi.mocked(api.settingsGet).mock.calls.map(([k]) => k);
    expect(keys).toContain(MCP_SERVER_KEY);
    expect(MCP_SERVER_KEY).not.toBe("ctl.enabled");
  });

  it("says_what_it_will_not_send_before_anybody_switches_it_on", async () => {
    // The egress rule is a promise the user is entitled to read at the point of the
    // decision, not only a comment in a Rust module they will never open.
    const container = await bridge(null);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="mcp-server-toggle"]')).not.toBeNull(),
    );
    const text = container.textContent ?? "";
    expect(text).toContain("no command output");
    expect(text).toContain("no file contents");
    expect(text).toContain("no environment");
    // And that an answer is attributed to a tool rather than to the person.
    expect(text).toContain("never as you");
  });

  it("does_not_claim_it_is_listening_when_it_is_switched_on", async () => {
    // There is no socket and no port: the agent starts the process and speaks to that
    // process's stdin. A row implying something is bound and waiting would describe a
    // different product with a different attack surface.
    const container = await bridge("on");
    await waitFor(() =>
      expect(container.querySelector('[data-testid="mcp-server-how"]')).not.toBeNull(),
    );
    const said = container.querySelector('[data-testid="mcp-server-how"]')?.textContent ?? "";
    expect(said).toContain("Nothing listens until an agent starts it");
    expect(said).toContain("no socket and no port");
  });

  it("draws_no_toggle_until_the_host_has_answered", async () => {
    // A control over an unread state claims one. Here the claim would be about whether
    // the machine's history is currently being served.
    vi.spyOn(api, "settingsGet").mockImplementation(() => new Promise(() => {}));
    let container!: HTMLElement;
    await act(async () => {
      container = render(<SettingsSurface />).container;
    });
    for (const id of ["advanced", "bridge"]) {
      const at = container.querySelector<HTMLButtonElement>(`[data-testid="settings-nav-${id}"]`);
      if (at) await act(async () => at.click());
    }
    expect(container.querySelector('[data-testid="mcp-server-toggle"]')).toBeNull();
    expect(container.textContent).toContain("Asking the host whether the MCP server is on");
  });

  it("the_notes_switch_is_its_own_and_says_what_it_hands_over_and_what_it_cannot_do", async () => {
    // The server on is not the notes on: a third decision, read under a third key.
    const container = await bridge("on");
    await waitFor(() =>
      expect(container.querySelector('[data-testid="mcp-knowledge-toggle"]')).not.toBeNull(),
    );
    const toggle = container.querySelector<HTMLElement>(
      '[data-testid="mcp-knowledge-toggle"] [role="switch"]',
    )!;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(container.textContent).toContain("no agent is shown a note before you have");
    await act(async () => toggle.click());
    expect(api.settingsSet).toHaveBeenCalledWith(KNOWLEDGE_KEY, "on");
    expect(KNOWLEDGE_KEY).not.toBe(MCP_SERVER_KEY);
  });

  it("the_passages_switch_sits_beside_the_server_switch_and_says_what_it_hands_over", async () => {
    const container = await bridge("on");
    await waitFor(() =>
      expect(container.querySelector('[data-testid="mcp-passages-toggle"]')).not.toBeNull(),
    );
    const toggle = container.querySelector<HTMLElement>('[data-testid="mcp-passages-toggle"] [role="switch"]')!;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(container.textContent).toContain("That is file contents, going to whichever agent runs the server");
    await act(async () => toggle.click());
    expect(api.settingsSet).toHaveBeenCalledWith(PASSAGES_KEY, "on");
    expect(new Set([PASSAGES_KEY, KNOWLEDGE_KEY, MCP_SERVER_KEY]).size).toBe(3);
  });

  it("with_passages_off_the_notes_hint_still_says_no_file_contents", async () => {
    const container = await bridge("on");
    await waitFor(() =>
      expect(container.querySelector('[data-testid="mcp-knowledge-toggle"]')).not.toBeNull(),
    );
    expect(container.textContent).toContain("It sends no file contents");
  });
});
