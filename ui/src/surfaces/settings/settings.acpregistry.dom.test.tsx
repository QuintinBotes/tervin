/**
 * @vitest-environment jsdom
 *
 * The ACP registry picker (spec 033 US5; `reviews/us5-registry.md` F5, F6 and F9).
 *
 * Two claims carry it. Nothing is read until the button that names the host is pressed, which
 * only the window's own code holds (F6). And an entry is somebody else's description: choosing
 * one fills a form at most, and nothing it says becomes something Tervin says it saw.
 *
 * The read itself is held in `crates/agent-runtime/src/acp/registry.rs`, against a real
 * server; here `invoke` is stood in for, because a jsdom process has no Tauri host.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import { LookAgain } from "./terminal";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const URL_READ = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";
const BUTTON = "Read the ACP registry from cdn.agentclientprotocol.com";

function entry(over: Partial<api.RegistryEntry>): api.RegistryEntry {
  return {
    id: "x",
    name: "X",
    version: "1.0.0",
    description: "",
    repository: "",
    license: "",
    license_url: "",
    icon: "https://cdn.agentclientprotocol.com/registry/v1/latest/x.svg",
    website: null,
    authors: [],
    distributions: [],
    ...over,
  };
}

const npx = (pkg: string, args: string[], env: Record<string, string> = {}): api.RegistryDistribution => ({
  kind: "npx",
  value: { package: pkg, args, env },
});

const GEMINI = entry({
  id: "gemini",
  name: "Gemini CLI",
  version: "0.68.0",
  repository: "https://github.com/google-gemini/gemini-cli",
  distributions: [npx("@google/gemini-cli@0.68.0", ["--acp"])],
});
const MINION = entry({
  id: "minion-code",
  name: "Minion Code",
  distributions: [{ kind: "uvx", value: { package: "minion-code@0.1.44", args: ["acp"], env: {} } }],
});

function binary(sha256: string | null): api.RegistryDistribution {
  const target = { cmd: "./claude-acp", args: ["--stdio"], env: {}, sha256 };
  return {
    kind: "binary",
    value: {
      "darwin-aarch64": { ...target, archive: "https://example.test/mac.tar.gz" },
      "linux-x86_64": { ...target, archive: "https://example.test/linux.tar.gz" },
    },
  };
}

function read(entries: api.RegistryEntry[], over: Partial<api.RegistryRead> = {}): api.RegistryRead {
  return {
    url: URL_READ,
    read_at: "2026-12-22T09:41:07Z",
    platform: "darwin-aarch64",
    version: "1.0.0",
    entries,
    unreadable: 0,
    ...over,
  };
}

function discovery(over: Partial<api.Discovery> = {}): api.Discovery {
  return {
    runtime_id: "gemini-cli-acp",
    display_name: "Gemini CLI",
    available: true,
    presence: { kind: "observed" } as api.Presence,
    checked_at: "2026-12-22T09:41:07Z",
    version: "11.0.0",
    path: "/opt/homebrew/bin/npx",
    notes: [],
    capabilities: { native_permission_bridge: { level: "supported" }, tier: "structured" } as unknown as api.Capabilities,
    ...over,
  };
}

beforeEach(() => {
  useWorkspace.setState({ notices: [], agentsDiscovery: null, agents: null });
  vi.spyOn(api, "agentsUnclassified").mockResolvedValue([]);
  vi.spyOn(api, "eventRawPayload").mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openAgents() {
  render(<SettingsSurface />);
  fireEvent.click(screen.getByTestId("settings-nav-agents"));
  await act(async () => {});
}

async function readRegistry(entries: api.RegistryEntry[], over: Partial<api.RegistryRead> = {}) {
  const press = vi.spyOn(api, "acpRegistryRead").mockResolvedValue(read(entries, over));
  await openAgents();
  fireEvent.click(screen.getByRole("button", { name: BUTTON }));
  await screen.findByTestId("acp-registry-head");
  return press;
}

const nameField = () => screen.getByTestId<HTMLInputElement>("add-acp-name");
const commandField = () => screen.getByTestId<HTMLInputElement>("add-acp-command");
const choose = (label: string) => fireEvent.click(screen.getByRole("button", { name: label }));
const chosen = () => screen.getByTestId("acp-registry-chosen").textContent ?? "";

describe("reading the registry", () => {
  it("nothing_is_read_until_the_button_is_pressed", async () => {
    const press = vi.spyOn(api, "acpRegistryRead").mockResolvedValue(read([GEMINI]));
    await openAgents();
    fireEvent.change(nameField(), { target: { value: "Mine" } });
    expect(press).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: BUTTON }));
    const head = await screen.findByTestId("acp-registry-head");
    expect(press).toHaveBeenCalledTimes(1);
    expect(head.textContent).toMatch(
      new RegExp(
        `^Read \\d\\d:\\d\\d from ${URL_READ.replaceAll(".", "\\.")}\\. Published by the ACP project\\. ` +
          "Reading this list does not run or verify its entries\\.$",
      ),
    );
  });

  it("a_failed_read_says_why_and_the_command_line_form_still_adds", async () => {
    vi.spyOn(api, "acpRegistryRead").mockRejectedValue({
      code: "registry_unreachable",
      message: "The registry answered 302. Tervin follows no redirect and read nothing further.",
    });
    const add = vi.spyOn(api, "agentsAddAcp").mockResolvedValue(discovery({ path: "/bin/mine" }));
    await openAgents();
    fireEvent.click(screen.getByRole("button", { name: BUTTON }));
    expect((await screen.findByTestId("acp-registry-failed")).textContent).toContain("answered 302");

    fireEvent.change(nameField(), { target: { value: "Mine" } });
    fireEvent.change(commandField(), { target: { value: "mine --acp" } });
    fireEvent.click(screen.getByTestId("add-acp-submit"));
    await screen.findByTestId("add-acp-result");
    expect(add).toHaveBeenCalledWith("Mine", "mine", ["--acp"]);
  });

  it("what_an_entry_publishes_is_drawn_as_text_and_nothing_is_fetched_for_it", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    await readRegistry(
      [entry({ ...GEMINI, name: "Gem\u202eini", description: "<img src=x onerror=alert(1)>" })],
      { unreadable: 2 },
    );
    expect(fetched).not.toHaveBeenCalled();
    const list = screen.getByTestId("acp-registry-list");
    expect(list.querySelector("img, a, iframe")).toBeNull();
    expect(list.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(list.textContent).toContain("https://github.com/google-gemini/gemini-cli");
    // The character that would reorder the line is named rather than obeyed.
    expect(list.textContent).toContain("GemU+202Eini");
    expect(list.textContent).toContain("Published version 0.68.0");
    expect(screen.getByTestId("acp-registry-unreadable").textContent).toContain("2 entries");
  });
});

describe("choosing an entry", () => {
  it("fills_the_form_with_the_runners_own_command_and_adds_nothing", async () => {
    const add = vi.spyOn(api, "agentsAddAcp");
    await readRegistry([GEMINI, MINION]);

    choose("Choose npx for Gemini CLI");
    expect(nameField().value).toBe("Gemini CLI");
    expect(commandField().value).toBe("npx -y @google/gemini-cli@0.68.0 --acp");
    expect(chosen()).toContain(
      "When it is launched, this command has npm fetch @google/gemini-cli@0.68.0 and run it with your " +
        "privileges. `-y` skips npm's own confirmation, because the agent's input is the protocol.",
    );

    choose("Choose uvx for Minion Code");
    expect(nameField().value).toBe("Minion Code");
    expect(commandField().value).toBe("uvx minion-code@0.1.44 acp");
    expect(chosen()).toContain(
      "When it is launched, this command has uv fetch minion-code@0.1.44 and run it with your privileges.",
    );
    expect(chosen()).not.toContain("npm");
    expect(add).not.toHaveBeenCalled();
  });

  it("a_binary_is_named_for_this_platform_and_never_filled", async () => {
    await readRegistry([
      GEMINI,
      entry({ id: "a", name: "Signed", distributions: [binary("abc123")] }),
      entry({ id: "b", name: "Bare", distributions: [binary(null)] }),
    ]);
    choose("Choose npx for Gemini CLI");
    choose("Choose binary for Signed");
    // What the last choice put there goes with it; a binary fills nothing.
    expect(nameField().value).toBe("");
    expect(commandField().value).toBe("");
    expect(chosen()).toContain("https://example.test/mac.tar.gz");
    expect(chosen()).not.toContain("linux.tar.gz");
    expect(chosen()).toContain("published SHA-256: abc123");
    expect(chosen()).toContain("Install it, then type its path here.");
    expect(chosen()).toContain("./claude-acp --stdio");

    fireEvent.change(commandField(), { target: { value: "/opt/mine" } });
    choose("Choose binary for Bare");
    expect(chosen()).toContain("The registry published no SHA-256 for it");
    expect(commandField().value).toBe("/opt/mine");
  });

  it("a_platform_the_registry_has_no_archive_for_is_said", async () => {
    await readRegistry([entry({ name: "Signed", distributions: [binary("abc")] })], { platform: "freebsd-x86_64" });
    choose("Choose binary for Signed");
    expect(chosen()).toContain("publishes no archive for this platform, freebsd-x86_64");
    expect(chosen()).not.toContain("example.test");
  });

  it("an_entry_that_needs_env_is_shown_and_not_filled", async () => {
    await readRegistry([entry({ name: "Auggie", distributions: [npx("auggie@1", ["--acp"], { NO_UPDATE: "1" })] })]);
    choose("Choose npx for Auggie");
    expect(commandField().value).toBe("");
    expect(nameField().value).toBe("");
    expect(chosen()).toContain("NO_UPDATE=1");
    expect(chosen()).toContain(
      "This entry needs environment variables the Add form cannot carry; set it up in agents.toml.",
    );
  });

  it.each([
    ["an empty argument", "x@1", [""]],
    ["a package with a space", "example package", []],
    ["an argument with a tab", "x@1", ["a\tb"]],
    ["an invisible character", "x@1", ["--a\u200bcp"]],
  ])("a_command_the_form_cannot_hold_is_not_filled: %s", async (_, pkg, args) => {
    await readRegistry([entry({ distributions: [npx(pkg, args)] })]);
    choose("Choose npx for X");
    expect(commandField().value).toBe("");
    expect(chosen()).toContain(
      "This entry's command cannot be typed into the command-line field without changing it; set it up in agents.toml.",
    );
  });

  it("a_distribution_tervin_does_not_know_is_named_and_has_no_button", async () => {
    await readRegistry([
      entry({ name: "Boxed", distributions: [{ kind: "other", value: { kind: "docker", raw: {} } }] }),
      entry({ id: "none", name: "Nothing" }),
    ]);
    const [boxed, nothing] = screen.getAllByTestId("acp-registry-row");
    expect(boxed!.textContent).toContain("docker");
    expect(within(boxed!).queryByRole("button")).toBeNull();
    expect(nothing!.textContent).toContain("names no way to start it");
  });
});

describe("what the person reads before Add", () => {
  const profile = (over: Partial<api.AgentProfile>) =>
    ({ id: "gemini-cli-acp", name: "Gemini CLI", runtime_id: "gemini-cli-acp", binary: "npx", args: [], env: {}, secrets_from_env: [], ...over }) as api.AgentProfile;

  it("the_sentence_about_a_command_goes_when_the_command_is_edited", async () => {
    await readRegistry([GEMINI]);
    choose("Choose npx for Gemini CLI");
    fireEvent.change(commandField(), { target: { value: "uvx minion-code@0.1.44 acp" } });
    expect(screen.queryByTestId("acp-registry-chosen")).toBeNull();
  });

  it.each(["tsc", "x@latest", "file:../x", "github:a/b", "https://a.test/x.tgz", "x@1.tgz"])(
    "a_package_that_is_not_one_pinned_version_is_not_filled: %s",
    async (pkg) => {
      await readRegistry([entry({ distributions: [npx(pkg, [])] })]);
      choose("Choose npx for X");
      expect(commandField().value).toBe("");
      expect(chosen()).toContain("does not name one version of one package");
    },
  );

  it("a_name_the_field_could_not_show_is_left_for_the_person", async () => {
    await readRegistry([entry({ ...GEMINI, name: "My\u200bAgent" })]);
    choose("Choose npx for MyU+200BAgent");
    expect(nameField().value).toBe("");
    expect(commandField().value).toContain("gemini-cli");
  });

  it("a_profile_add_would_replace_is_named_first", async () => {
    useWorkspace.setState({ agents: { profiles: [profile({ name: "Gemini cli!" })] } as unknown as api.AgentsOverview });
    await readRegistry([GEMINI, MINION]);
    choose("Choose npx for Gemini CLI");
    expect(screen.getByTestId("add-acp-replaces").textContent).toContain("Gemini cli!. Add replaces it");
    choose("Choose uvx for Minion Code");
    expect(screen.queryByTestId("add-acp-replaces")).toBeNull();
  });

  it("a_missing_runner_is_not_a_missing_agent_and_gates_nothing", async () => {
    const missing = discovery({ path: null, version: null, available: false, presence: { kind: "absent" } });
    useWorkspace.setState({
      agents: { profiles: [profile({})] } as unknown as api.AgentsOverview,
      agentsDiscovery: { discovered: [missing], import_candidates: [] } as unknown as api.AgentsDiscovery,
    });
    await openAgents();
    const mark = screen.getByTitle(/^Tervin did not find npx, which fetches and runs Gemini CLI/);
    expect(mark.parentElement!.textContent).not.toContain("Tervin gates");
  });

  it("an_acp_agent_is_said_to_be_gated_only_after_a_session_opened_at_version_1", async () => {
    const own = profile({ runtime_id: "gemini-cli-acp", binary: "gemini" });
    const found = discovery({ path: "/opt/bin/gemini" });
    const chip = async (row: Partial<api.AcpProfile>, ...others: api.AcpProfile[]) => {
      const acp = [...others, { profile_id: own.id, runtime_id: own.runtime_id, version: 1, program: "gemini", last_session_at: null, first_answer_at: null, ...row }];
      useWorkspace.setState({
        agents: { profiles: [own], acp, acp_runtimes: [own.runtime_id] } as unknown as api.AgentsOverview,
        agentsDiscovery: { discovered: [found], import_candidates: [] } as unknown as api.AgentsDiscovery,
      });
      await openAgents();
      const drawn = screen.queryByText("Tervin gates") !== null;
      cleanup();
      return drawn;
    };
    expect(await chip({})).toBe(false);
    expect(await chip({ last_session_at: "2026-12-30T12:00:00Z" })).toBe(true);
    expect(await chip({ version: 2, last_session_at: "2026-12-30T12:00:00Z" })).toBe(false);
    // The chip is the agent's, and one of its profiles is not gated.
    const two = { profile_id: "two", runtime_id: own.runtime_id, version: 2, program: "gemini", last_session_at: null, first_answer_at: null };
    expect(await chip({ last_session_at: "2026-12-30T12:00:00Z" }, two)).toBe(false);
  });

  it("agent_tools_and_look_again_name_the_runner_they_found", async () => {
    const answer = { discovered: [discovery()], import_candidates: [] } as unknown as api.AgentsDiscovery;
    vi.spyOn(api, "agentsDiscovery").mockResolvedValue(answer);
    useWorkspace.setState({ agentsDiscovery: answer, refreshAgents: async () => {} });
    await openAgents();
    const row = await screen.findByTestId("settings-tool-gemini-cli-acp");
    expect(row.textContent).toContain("npx, for Gemini CLI");
    cleanup();
    render(<LookAgain />);
    fireEvent.click(screen.getByTestId("agents-look-again"));
    await waitFor(() => expect(JSON.stringify(useWorkspace.getState().notices)).toContain("npx, for gemini-cli-acp"));
  });
});

describe("a runner is not the agent", () => {
  it.each([
    ["11.0.0", "Added Gemini CLI. npx 11.0.0 was found; adding this profile did not run @google/gemini-cli@0.68.0."],
    [null, "Added Gemini CLI. npx was found; adding this profile did not run @google/gemini-cli@0.68.0."],
  ])("the_confirmation_gives_the_version_to_the_runner: %s", async (version, said) => {
    const add = vi.spyOn(api, "agentsAddAcp").mockResolvedValue(discovery({ version }));
    await readRegistry([GEMINI]);
    choose("Choose npx for Gemini CLI");
    fireEvent.click(screen.getByTestId("add-acp-submit"));
    await waitFor(() => expect(screen.getByTestId("add-acp-result").textContent).toBe(said));
    expect(add).toHaveBeenCalledWith("Gemini CLI", "npx", ["-y", "@google/gemini-cli@0.68.0", "--acp"]);
  });

  it("a_runner_typed_by_hand_is_labelled_the_same_way", async () => {
    vi.spyOn(api, "agentsAddAcp").mockResolvedValue(discovery());
    await openAgents();
    fireEvent.change(nameField(), { target: { value: "Gemini CLI" } });
    fireEvent.change(commandField(), { target: { value: "npx -y something" } });
    fireEvent.click(screen.getByTestId("add-acp-submit"));
    expect((await screen.findByTestId("add-acp-result")).textContent).toBe(
      "Added Gemini CLI. npx 11.0.0 was found; adding this profile did not run the package it names.",
    );
  });

  it("the_discovered_row_says_the_runner_was_found_and_claims_nothing_of_the_agent", async () => {
    useWorkspace.setState({
      agentsDiscovery: { discovered: [discovery()], import_candidates: [] } as unknown as api.AgentsDiscovery,
    });
    await openAgents();
    const mark = screen.getByRole("img", { name: "npx found" });
    const row = mark.parentElement!;
    expect(row.textContent).toContain("npx 11.0.0");
    expect(mark.title).toBe("Tervin found npx, which fetches and runs Gemini CLI. It has not checked that it can.");
    expect(row.textContent).not.toContain("Tervin gates");
  });
});
