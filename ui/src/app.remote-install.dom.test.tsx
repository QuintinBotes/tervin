/**
 * @vitest-environment jsdom
 *
 * Offering to install the shell hook on the far side of a pane, and remembering the answer.
 *
 * Every claim here is about bytes and about memory, because those are the two ways this
 * feature can be dishonest. It can type something into a pane that the user did not agree
 * to — a script they never saw, or one sent for an answer that was not "install" — and it
 * can forget an answer, which turns "Never for this host" into a question asked again
 * tomorrow. So the assertions are made against the `ptyWrite` spy rather than against
 * whether a sheet is on screen: a sheet that is gone proves nothing about what was sent.
 *
 * Below the IPC boundary everything is real — a real `Terminal`, the real workspace, the
 * real sheet. The three calls that cross into Rust are stood in for in the shapes
 * `crates/tervin-app/src/commands.rs` defines: `pty_spawn`'s answer, the event channel,
 * and `remote_integration_plan`. What the install text *does* is not the subject here and
 * cannot be: it is asserted in `crates/shell-integration/tests/remote_install.rs`, which
 * runs it against a real filesystem and types it at real zsh, fish and nushell prompts.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { overlayOpen, useWorkspace } from "./lib/store";

/** The id `pty_spawn` hands the first pane back, which is not the id the UI made for it. */
const BACKEND_PANE = "backend-pane-1";

/**
 * A plan in the shape `remote_integration_plan` answers with.
 *
 * The install text is the real shape rather than a placeholder — one line, the script
 * base64-encoded, piped to `sh`, ending in the newline that submits it — because the
 * claim being made about it is that the UI passes it through untouched, and a fixture
 * that could not be typed at a prompt would not be a test of that.
 */
const PLAN: api.RemoteIntegrationPlan = {
  shell: "zsh",
  script_path: "$HOME/.local/share/tervin/tervin.zsh",
  rc_path: "${ZDOTDIR:-$HOME}/.zshrc",
  install_script: "# Tervin shell integration for zsh, on this host.\nset -e\nmkdir -p ...\n",
  uninstall_script: "# Tervin shell integration for zsh — remove.\nset -e\n",
  install_text: "printf %s 'IyBUZXJ2aW4gc2hlbGwgaW50ZWdyYXRpb24=' | base64 -d | sh\n",
  uninstall_text: "printf %s 'IyByZW1vdmU=' | base64 -d | sh\n",
  // About this machine and nothing else — the fields a second shell in the pane is
  // offered. Absolute, unlike the remote paths above, because nothing expands `$HOME`
  // for a shell that is already running here.
  local_script_path: "/Users/someone/Library/Application Support/tervin/shell/tervin.zsh",
  local_loader:
    '[ -f "/Users/someone/Library/Application Support/tervin/shell/tervin.zsh" ] && . "/Users/someone/Library/Application Support/tervin/shell/tervin.zsh"',
  // The sentence the sheet must show before Install and repeat in the notice after it.
  // Real text rather than a placeholder, for the same reason `install_text` is: what is
  // claimed about it is that the UI passes it through, and a marker the user could not
  // act on would not be a test of that.
  marker_requirement:
    "The shell at this prompt read its startup files before the install ran, so nothing changes in the session you are in. The hook also stays inert until a connection carries `LC_TERVIN` \u2014 an SSH pane Tervin opens sends it. A hand-typed `ssh` does not, unless it is written `ssh -o SendEnv=LC_TERVIN <host>`.",
};

/** Handlers the app subscribed, by event name. */
let listeners: Map<string, ((payload: unknown) => void)[]>;
/** Every write to a pane, decoded, in order. Empty is the assertion most of these make. */
let typed: string[];
/** Every setting written, so "remembered" can be checked where a restart would read it. */
let saved: [string, string][];
let spawnCount = 0;

function backend(): void {
  listeners = new Map();
  typed = [];
  saved = [];
  spawnCount = 0;

  vi.spyOn(api, "on").mockImplementation(
    (event: string, handler: (payload: never) => void) => {
      const list = listeners.get(event) ?? [];
      list.push(handler as (payload: unknown) => void);
      listeners.set(event, list);
      return Promise.resolve(() => {});
    },
  );

  vi.spyOn(api, "ptySpawn").mockImplementation(async () => {
    spawnCount += 1;
    return {
      pane_id: `backend-pane-${spawnCount}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });

  vi.spyOn(api, "ptyWrite").mockImplementation(async (_paneId, bytes) => {
    typed.push(new TextDecoder().decode(bytes));
  });

  vi.spyOn(api, "remoteIntegrationPlan").mockImplementation(async (shell) => ({
    ...PLAN,
    shell,
  }));

  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
}

/** Let the browser catch up: frame callbacks, a spawn's `.then`, and a plan's. */
async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

async function paneReady(): Promise<void> {
  for (let i = 0; i < 60 && spawnCount < 1; i++) await settle(1);
  if (spawnCount < 1) throw new Error("no pane called pty_spawn, so there is no terminal");
  await settle();
}

/** Deliver `pane://integration`, exactly as `handle_block_events` emits it. */
async function integration(payload: Record<string, unknown>): Promise<void> {
  const handlers = listeners.get("pane://integration") ?? [];
  if (handlers.length === 0) throw new Error("no pane subscribed to pane://integration");
  await act(async () => {
    for (const handler of handlers) handler({ paneId: BACKEND_PANE, ...payload });
  });
  await settle();
}

/** `ssh build-server`, confirmed: bytes came back and no prompt mark came with them. */
const SSH_UNREPORTED = {
  state: "unreported",
  kind: "ssh",
  target: "build-server",
  configuredTarget: "deploy@10.0.0.5",
  shell: null,
  command: "ssh build-server",
};

function sheet(container: HTMLElement): HTMLElement | null {
  return container.querySelector("[data-testid='remote-integration-sheet']");
}

function press(container: HTMLElement, testid: string): void {
  const button = container.querySelector(`[data-testid='${testid}']`);
  if (!button) throw new Error(`${testid} is not on screen`);
  fireEvent.click(button);
}

/** Answer the question the sheet has to ask about SSH: which shell that prompt runs. */
async function chooseZsh(container: HTMLElement): Promise<void> {
  press(container, "remote-shell-zsh");
  await settle();
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

afterEach(cleanup);

describe("the offer to install the hook on the other side of a pane", () => {
  it("appears_only_once_bytes_have_come_back_with_no_prompt_mark", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();

    // A command line naming a host is a hypothesis: `ssh build-server` may well reach a
    // host that already loads the hook. Offering an install on the strength of it would
    // be offering to write to a machine on a guess.
    await integration({
      state: "entered",
      kind: "ssh",
      target: "build-server",
      configuredTarget: null,
      shell: null,
      command: "ssh build-server",
    });
    expect(sheet(container)).toBeNull();

    await integration(SSH_UNREPORTED);
    expect(sheet(container)).not.toBeNull();
    // And nothing has been typed into the pane by putting a question on screen.
    expect(typed).toEqual([]);
  });

  it("shows_the_script_that_would_run_before_anything_can_be_sent", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    const view = sheet(container)!;

    // Nothing is shown until the shell is chosen, because the script is a different
    // script per shell and there is nothing honest to render before that.
    expect(view.querySelector("[data-testid='remote-install-script']")).toBeNull();
    await chooseZsh(container);

    // The whole text, and the two destinations beside it.
    expect(view.querySelector("[data-testid='remote-install-script']")?.textContent).toBe(
      PLAN.install_script,
    );
    expect(view.textContent).toContain(PLAN.script_path);
    expect(view.textContent).toContain(PLAN.rc_path);
    // The evidence that raised it, and what the user's own config says the alias means.
    expect(view.textContent).toContain("ssh build-server");
    expect(view.textContent).toContain("deploy@10.0.0.5");
    expect(typed).toEqual([]);
  });

  it("says_what_the_install_alone_will_not_do_before_it_can_be_agreed_to", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    await chooseZsh(container);

    // Writing the file is not the capability, and the two are indistinguishable from
    // the pane: an install that reported success and a prompt that never reports look
    // exactly alike. Both halves of what is still needed are on screen above the
    // button, in the backend's words rather than the sheet's, before Install is
    // pressed — a requirement stated only afterwards is not part of a consent.
    const said = container.querySelector(
      "[data-testid='remote-marker-requirement']",
    )?.textContent;
    expect(said).toBe(PLAN.marker_requirement);
    expect(said).toContain("nothing changes in the session you are in");
    expect(said).toContain("LC_TERVIN");
  });

  it("will_not_send_an_install_for_a_shell_nobody_chose", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);

    // `ssh build-server` names no shell and nothing here can see the far side, so the
    // sheet has to ask. Install stays out of reach until it has an answer, and says so
    // rather than sitting there dead.
    const install = container.querySelector<HTMLButtonElement>(
      "[data-testid='remote-install']",
    )!;
    expect(install.disabled).toBe(true);
    expect(install.title).toContain("Pick the shell above first");

    press(container, "remote-install");
    await settle();
    expect(typed).toEqual([]);
    expect(sheet(container)).not.toBeNull();
  });

  it("preselects_the_shell_a_command_line_actually_named", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    // `docker exec -it api bash` states which shell the prompt runs. That is a fact the
    // command line gave, not a guess, so it is the selection — and the sheet says where
    // it came from.
    await integration({
      state: "unreported",
      kind: "container",
      target: "api",
      configuredTarget: null,
      shell: "bash",
      command: "docker exec -it api bash",
    });

    // Both halves of what the command line stated: the shell, and the fact that this
    // is a container. The second decides which startup file the install writes — a
    // container's bash reads `.bashrc` and an `ssh` bash reads none of it — so a plan
    // asked for without it writes files that container will never open.
    expect(api.remoteIntegrationPlan).toHaveBeenCalledWith("bash", "container");
    expect(
      container.querySelector("[data-testid='remote-shell-reason']")?.textContent,
    ).toContain("names bash");
    expect(
      container.querySelector<HTMLButtonElement>("[data-testid='remote-install']")!.disabled,
    ).toBe(false);
  });

  it("is_not_offered_for_a_shell_tervin_ships_no_hook_for", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();

    // `docker exec -it api sh` states which shell that prompt runs, and it is one
    // Tervin has no hook for. Installing zsh's hook into that container would not make
    // this prompt report anything, so there is nothing to offer — a sheet here would be
    // a control claiming a capability by existing. The pane still says why.
    await integration({
      state: "unreported",
      kind: "container",
      target: "api",
      configuredTarget: null,
      shell: "sh",
      command: "docker exec -it api sh",
    });

    expect(sheet(container)).toBeNull();
    expect(useWorkspace.getState().notices).toContain(
      "Blocks are not forming in this pane: `docker exec -it api sh` is running and no " +
        "prompt marks have arrived from inside it.",
    );
  });

  it("says_which_shells_installation_has_never_been_watched_working_for", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);

    // The generated PowerShell script has been run by nobody: no machine that has run
    // `crates/shell-integration/tests/remote_install.rs` had `pwsh` on it. The other
    // four are exercised there against a real shell, so they say nothing.
    await chooseZsh(container);
    expect(container.querySelector("[data-testid='remote-shell-unobserved']")).toBeNull();

    press(container, "remote-shell-power_shell");
    await settle();
    expect(
      container.querySelector("[data-testid='remote-shell-unobserved']")?.textContent,
    ).toContain("never watched this one work");
  });

  it("takes_the_keyboard_while_the_question_is_on_screen", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);

    await integration(SSH_UNREPORTED);

    // Both halves matter and neither is enough alone. `overlayOpen` is what stops
    // Tervin's own chords from reaching the pane; focus on the sheet is what stops
    // ordinary typing from being sent to a prompt on another machine while a question
    // about that machine is up.
    expect(overlayOpen(useWorkspace.getState())).toBe(true);
    expect(document.activeElement).toBe(sheet(container));

    press(container, "remote-later");
    await settle();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
  });

  it("releases_the_keyboard_when_the_pane_that_asked_the_question_is_closed", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    expect(overlayOpen(useWorkspace.getState())).toBe(true);

    // The sheet is drawn by the pane whose id the offer names and by no other, so
    // closing that pane takes the only thing that could answer it off the screen. Left
    // in the store the offer keeps `overlayOpen` true with nothing visible: every pane
    // stops accepting keystrokes, every Tervin chord is swallowed, and the workspace
    // looks frozen with no dialog to explain it.
    const paneId = useWorkspace.getState().remoteIntegrationOffer!.paneId;
    act(() => {
      useWorkspace.getState().removePane(paneId);
    });
    await settle();

    expect(useWorkspace.getState().remoteIntegrationOffer).toBeNull();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
    expect(sheet(container)).toBeNull();
    // Closing a pane is not an answer about a host, so nothing was written down.
    expect(typed).toEqual([]);
    expect(useWorkspace.getState().remoteIntegrationHosts).toEqual([]);
  });

  it("takes_the_question_back_when_the_pane_starts_reporting_again", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    expect(sheet(container)).not.toBeNull();

    // A command that took the prompt has given it back — the shell drew a prompt mark,
    // which is the evidence that outranks everything said before it. The sentence on
    // the rail is already withdrawn there; the sheet has to go with it, or the user is
    // left holding a modal question about a host they are no longer on, whose answer
    // would then be remembered against that host for ever.
    await integration({ state: "reporting", host: "local" });

    expect(useWorkspace.getState().remoteIntegrationOffer).toBeNull();
    expect(sheet(container)).toBeNull();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
    expect(typed).toEqual([]);
    expect(useWorkspace.getState().remoteIntegrationHosts).toEqual([]);
  });

  it("escape_answers_not_now_rather_than_never", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);

    // A key pressed to get a sheet off the screen is not a decision about a machine.
    // Recording one would be putting words in someone's mouth — and it is the one
    // answer with no undo except Settings.
    pressKey(sheet(container)!, "Escape");
    await settle();

    expect(sheet(container)).toBeNull();
    expect(typed).toEqual([]);
    expect(useWorkspace.getState().remoteIntegrationHosts).toEqual([]);
  });

  it("is_not_offered_where_writing_a_startup_file_would_be_the_wrong_answer", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();

    // A pod's filesystem is gone at the next restart and `sudo -i` reads another
    // account's startup file. Both panes still say why no Blocks are forming — that is
    // 04.4 and it is unchanged — and neither is offered an install.
    for (const payload of [
      {
        state: "unreported",
        kind: "cluster",
        target: "api-7d9",
        configuredTarget: null,
        shell: "sh",
        command: "kubectl exec -it api-7d9 -- sh",
      },
      {
        state: "unreported",
        kind: "elevated",
        target: "root",
        configuredTarget: null,
        shell: null,
        command: "sudo -i",
      },
    ]) {
      await integration(payload);
      expect(sheet(container)).toBeNull();
      expect(useWorkspace.getState().panes[Object.keys(useWorkspace.getState().panes)[0]!]
        ?.noBlocksReason).toBeTruthy();
    }
  });
});

describe("answering the offer", () => {
  it("install_writes_the_bytes_the_backend_returned_and_nothing_else", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    await chooseZsh(container);

    press(container, "remote-install");
    await settle();

    // Byte for byte, in one write. The UI adds no newline of its own and trims nothing:
    // what was shown for consent decodes from exactly these bytes, and a UI that
    // reassembled them would be sending a script nobody agreed to.
    expect(typed).toEqual([PLAN.install_text]);
    expect(sheet(container)).toBeNull();
    // Said afterwards, and stopping short of every claim it is not in a position to
    // make. Bytes were submitted at a prompt; that the far side ran them, and that the
    // host now has the hook, are facts about a machine nothing here has contacted.
    const notice = useWorkspace
      .getState()
      .notices.find((n) => n.startsWith("The install script"));
    expect(notice).toContain("was submitted at this pane's prompt on build-server");
    expect(notice).not.toContain("installed on");
    expect(notice).toContain("Settings");
    // And the part that used to be a claim rather than a fact. It said "Blocks form
    // there from the next prompt if it worked", which is false in every flow: the
    // shell at that prompt read its startup files before the script ran, and the
    // loader that was written returns on its first line until a connection carries the
    // marker. The requirement comes from the backend, so this notice and the sheet
    // that was consented to cannot say different things.
    expect(notice).toContain(PLAN.marker_requirement);
    expect(notice).toContain("Blocks will not form here until then");
    // Beside the pane's own sentence rather than instead of it: whether Blocks form
    // there is settled by a prompt mark arriving, and none has.
    expect(useWorkspace.getState().notices).toContain(
      "Blocks are not forming in this pane: `ssh build-server` is running and no prompt " +
        "marks have arrived from inside it. `~/.ssh/config` resolves build-server to " +
        "deploy@10.0.0.5.",
    );
  });

  it("not_now_writes_zero_bytes_into_the_pane", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    await chooseZsh(container);

    press(container, "remote-later");
    await settle();

    expect(typed).toEqual([]);
    expect(sheet(container)).toBeNull();
    // And nothing was remembered, so the same host is asked about again — which is what
    // "not now" means and what separates it from the button next to it.
    expect(useWorkspace.getState().remoteIntegrationHosts).toEqual([]);
    expect(saved.filter(([key]) => key === "remoteIntegrationHosts")).toEqual([]);

    await integration(SSH_UNREPORTED);
    expect(sheet(container)).not.toBeNull();
    expect(typed).toEqual([]);
  });

  it("never_for_this_host_is_the_last_time_that_host_is_mentioned", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);

    press(container, "remote-never");
    await settle();
    expect(sheet(container)).toBeNull();
    expect(typed).toEqual([]);

    // The same pane going there again, and a second pane doing it later, are the same
    // question — and it has been answered.
    await integration(SSH_UNREPORTED);
    expect(sheet(container)).toBeNull();

    const answers = useWorkspace.getState().remoteIntegrationHosts;
    expect(answers).toHaveLength(1);
    expect(answers[0]).toMatchObject({ kind: "ssh", target: "build-server", answer: "declined" });
    // A decline chose no shell, so none is recorded: Settings must not offer to
    // uninstall something that was never installed.
    expect(answers[0]?.shell).toBeNull();
  });

  it("an_answer_is_still_there_after_the_settings_are_read_back", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    await chooseZsh(container);
    press(container, "remote-install");
    await settle();

    // Written where a restart will find it. The store is module state that survives a
    // remount, so the restart is modelled by reading the setting back in rather than by
    // pretending the process ended.
    const persisted = saved.filter(([key]) => key === "remoteIntegrationHosts").at(-1)?.[1];
    expect(persisted).toBeTruthy();
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
      key === "remoteIntegrationHosts" ? persisted! : null,
    );
    await act(async () => {
      useWorkspace.setState({ remoteIntegrationHosts: [] });
      await useWorkspace.getState().loadAppearance();
    });

    expect(useWorkspace.getState().remoteIntegrationHosts).toMatchObject([
      { kind: "ssh", target: "build-server", answer: "installed", shell: "zsh" },
    ]);
    await integration(SSH_UNREPORTED);
    expect(sheet(container)).toBeNull();
  });

  it("drops_a_remembered_answer_that_is_not_in_a_shape_it_recognises", async () => {
    backend();
    await mountApp();
    await paneReady();

    // A settings file edited by hand, or written by an older build. An entry that is not
    // recognised is dropped rather than repaired: the cost of dropping it is one question
    // asked again, and the cost of keeping it is a destination compared against something
    // that is not a name.
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
      key === "remoteIntegrationHosts"
        ? JSON.stringify([
            { kind: "ssh", target: "keeper", answer: "declined", shell: null, at: "2026-08-12" },
            { kind: "ssh", target: 7, answer: "declined", shell: null, at: "2026-08-12" },
            { kind: "vm", target: "elsewhere", answer: "declined", shell: null, at: "x" },
            { kind: "ssh", target: "no-answer", answer: "maybe", shell: null, at: "x" },
            "not an object",
          ])
        : null,
    );
    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    expect(useWorkspace.getState().remoteIntegrationHosts).toMatchObject([
      { target: "keeper" },
    ]);
  });

  it("forget_brings_the_question_back", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    press(container, "remote-never");
    await settle();
    await integration(SSH_UNREPORTED);
    expect(sheet(container)).toBeNull();

    // The undo, which is the only reason a permanent answer is offered at all.
    await act(async () => {
      useWorkspace.getState().forgetRemoteIntegrationHost("ssh", "build-server");
    });
    expect(saved.filter(([key]) => key === "remoteIntegrationHosts").at(-1)?.[1]).toBe("[]");

    await integration(SSH_UNREPORTED);
    expect(sheet(container)).not.toBeNull();
  });

  it("keeps_one_answer_per_destination_rather_than_one_for_all_of_them", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SSH_UNREPORTED);
    press(container, "remote-never");
    await settle();

    // A container called `build-server` is not the host called `build-server`, and a
    // second host is not the first one. Both are still asked about.
    await integration({
      state: "unreported",
      kind: "container",
      target: "build-server",
      configuredTarget: null,
      shell: "bash",
      command: "docker exec -it build-server bash",
    });
    expect(sheet(container)).not.toBeNull();
    expect(sheet(container)?.textContent).toContain("container");
  });
});

/** A second zsh started at the pane's own prompt, confirmed silent. */
const SUBSHELL_UNREPORTED = {
  state: "unreported",
  kind: "subshell",
  target: null,
  configuredTarget: null,
  shell: "zsh",
  command: "zsh",
};

describe("the offer to load the hook into a second shell in the same pane", () => {
  it("offers_a_line_rather_than_an_install_and_names_a_file_on_this_machine", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SUBSHELL_UNREPORTED);

    const view = sheet(container);
    expect(view).not.toBeNull();
    // The command line named the shell, so nothing is asked and the plan is fetched for
    // it directly. A picker here would invite overruling an observation with a guess.
    // No destination: a second shell on this machine installs nothing at all, so
    // there is no startup file for the answer to pick.
    expect(api.remoteIntegrationPlan).toHaveBeenCalledWith("zsh", null);
    expect(view!.querySelector("[data-testid='remote-shell-zsh']")).toBeNull();

    // What is shown is the one line, and the path it names is the local one. The remote
    // paths in the same plan are `$HOME`-relative and would name a file that is not
    // here — and `[ -f ]` would make that silent.
    expect(view!.querySelector("[data-testid='remote-install-script']")?.textContent).toBe(
      PLAN.local_loader,
    );
    expect(view!.textContent).toContain(PLAN.local_script_path);
    expect(view!.textContent).not.toContain(PLAN.rc_path);
    // Nothing is claimed about installing, because nothing is installed.
    expect(view!.textContent).toContain("Nothing is installed and no file is written");
    expect(typed).toEqual([]);
  });

  it("load_the_hook_here_submits_the_line_and_remembers_nothing", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SUBSHELL_UNREPORTED);

    press(container, "remote-install");
    await settle();

    // The line, with the newline that submits it, and nothing else in the write.
    expect(typed).toEqual([`${PLAN.local_loader}\n`]);
    expect(sheet(container)).toBeNull();
    // Nothing was installed, so nothing is recorded and Settings gains no row offering
    // to undo something that ends when that shell does.
    expect(useWorkspace.getState().remoteIntegrationHosts).toEqual([]);
    expect(saved.filter(([key]) => key === "remoteIntegrationHosts")).toEqual([]);
    const notice = useWorkspace.getState().notices.find((n) => n.includes("loaded into"));
    expect(notice).toContain("lasts as long as that shell does");
    expect(notice).not.toContain("Settings");
  });

  it("never_for_this_shell_is_remembered_against_the_shell_it_names", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();
    await integration(SUBSHELL_UNREPORTED);

    press(container, "remote-never");
    await settle();
    expect(typed).toEqual([]);

    await integration(SUBSHELL_UNREPORTED);
    expect(sheet(container)).toBeNull();
    expect(useWorkspace.getState().remoteIntegrationHosts).toMatchObject([
      { kind: "subshell", target: "zsh", answer: "declined", shell: null },
    ]);

    // And a *host* called zsh would be a different question. The key is prefixed by
    // kind for exactly this.
    await integration({
      state: "unreported",
      kind: "ssh",
      target: "zsh",
      configuredTarget: null,
      shell: null,
      command: "ssh zsh",
    });
    expect(sheet(container)).not.toBeNull();
  });

  it("is_not_offered_for_a_second_shell_no_line_can_be_handed_to", async () => {
    backend();
    const { container } = await mountApp();
    await paneReady();

    // `nu` takes no line — its `source` resolves while it parses, so the hook is a whole
    // file in a directory it reads at startup — and `nix-shell` names no shell at all,
    // so there is nothing to pick a hook for without guessing. Both panes keep the
    // sentence 04.4 gives them; neither is offered a control that would do nothing.
    for (const payload of [
      { ...SUBSHELL_UNREPORTED, shell: "nu", command: "nu" },
      { ...SUBSHELL_UNREPORTED, shell: null, command: "nix-shell" },
    ]) {
      await integration(payload);
      expect(sheet(container)).toBeNull();
      expect(
        useWorkspace.getState().panes[Object.keys(useWorkspace.getState().panes)[0]!]
          ?.noBlocksReason,
      ).toBeTruthy();
    }
  });
});
