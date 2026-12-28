/**
 * @vitest-environment jsdom
 *
 * Typed letters drawn before a slow machine answers (#1009), in a mounted pane.
 *
 * Real but for the Tauri boundary: xterm, the pane, and a far side that is OpenSSH's own `sshd`
 * on this Mac with a terminal of its own and `bash` or `cat` in it. The bytes are held for
 * `ONE_WAY` in each direction, which is the slow link. Where this machine cannot serve, those
 * tests are skipped and say so. Not here: a window that paints, and a link that loses packets.
 */

import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, connect, type AddressInfo } from "node:net";
import { tmpdir, userInfo } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { TerminalPane, paneObservability, paneTerminal } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_guesses";
/** Milliseconds each way. An answer then takes 240 at least, which no machine load hides. */
const ONE_WAY = 120;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let feed: (text: string) => void;
let send: (bytes: Uint8Array) => void;
/** What listens to the host, kept across tests because `terminal/farshell` listens once. */
const listeners: [string, (payload: unknown) => void][] = [];
const tell = (event: string, payload: unknown) => {
  for (const [name, heard] of listeners) if (name === event) heard(payload);
};

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  global.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  global.matchMedia ??= () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  });
});

beforeEach(() => {
  send = () => {};
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "ptyWrite").mockImplementation(async (_id, bytes) => send(bytes));
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation((event, heard) => {
    listeners.push([event, heard as (payload: unknown) => void]);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    const output = fromItsShell(onOutput);
    feed = (text) => output(new TextEncoder().encode(text));
    return {
      pane_id: "backend_guesses",
      shell: "ssh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** A pane opened on `ssh`. One on any other program is on this Mac, whatever its record says. */
const FAR: Partial<Pane> = { remote: true, program: "ssh", args: ["far"] };

async function open(pane: Partial<Pane> = FAR, appearance = {}): Promise<Terminal> {
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, ...appearance },
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
        ...pane,
      },
    },
  });
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  return paneTerminal(PANE)!;
}

/** The letters drawn over the grid. */
const drawn = () => [...document.querySelectorAll(".typing-guess")].map((el) => el.textContent).join("");

/** Everything the terminal holds, which is what search, copy, Blocks and a saved pane read. */
function held(term: Terminal): string {
  const buffer = term.buffer.active;
  const rows: string[] = [];
  for (let y = 0; y < buffer.length; y++) rows.push(buffer.getLine(y)!.translateToString(true));
  return rows.join("\n").trimEnd();
}

/** Every text the layer has held, however shortly. */
function watched(): string[] {
  const seen: string[] = [];
  const watcher = new MutationObserver(() => seen.push(drawn()));
  watcher.observe(document.body, { subtree: true, childList: true });
  return seen;
}

/** An echo that takes 80ms, for the claims that are about the pane and not about the far side. */
function echoing() {
  // Its own pane's: a late one is not for the next test's.
  const output = feed;
  send = (bytes) => void setTimeout(() => output(new TextDecoder().decode(bytes)), 80);
}

async function echoed(term: Terminal, text: string) {
  for (const ch of text) {
    const before = term.buffer.active.cursorX;
    term.input(ch);
    await waitFor(() => expect(term.buffer.active.cursorX).toBe(before + 1), { interval: 5 });
  }
}

describe("Typed letters in a pane whose shell is elsewhere", () => {
  it("draws_an_underlined_letter_a_screen_reader_is_not_given_and_the_buffer_never_holds", async () => {
    const term = await open();
    feed("$ ");
    await waitFor(() => expect(term.buffer.active.cursorX).toBe(2));
    echoing();
    await echoed(term, "abc");
    send = () => {};
    term.input("d");
    // In the same turn as the key: nothing was waited for.
    expect(drawn()).toBe("d");
    expect(document.querySelector("[data-typing-guesses]")!.getAttribute("aria-hidden")).toBe("true");
    expect(held(term)).toBe("$ abc");
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../design/tervin/cards.css"), "utf8");
    expect(css).toMatch(/\.typing-guess \{\s*border-bottom:/);
  });

  it("draws_nothing_in_a_pane_on_this_mac_at_a_password_or_with_the_setting_off", async () => {
    for (const [pane, appearance, secret] of [
      [{}, {}, false],
      [FAR, {}, true],
      [FAR, { guessTyping: false }, false],
    ] as const) {
      const term = await open(pane, appearance);
      if (secret) useWorkspace.getState().markPaneSecureInput(PANE, true);
      const seen = watched();
      feed("$ ");
      await waitFor(() => expect(term.buffer.active.cursorX).toBe(2));
      echoing();
      await echoed(term, "abc");
      term.input("d");
      await wait(150);
      expect(seen.join("")).toBe("");
      cleanup();
    }
  });

  it("draws_where_ssh_was_typed_in_a_shell_on_this_mac_until_that_shell_is_back", async () => {
    const term = await open({});
    feed("$ ");
    await waitFor(() => expect(term.buffer.active.cursorX).toBe(2));
    tell("pane://integration", { paneId: "backend_guesses", state: "entered", kind: "ssh", command: "ssh far" });
    echoing();
    await echoed(term, "abc");
    term.input("d");
    expect(drawn()).toBe("d");
    await wait(120);
    tell("pane://integration", { paneId: "backend_guesses", state: "reporting", host: "mac" });
    term.input("e");
    expect(drawn()).toBe("");
  });

  it("draws_no_letter_of_a_key_that_is_covered_once_it_is_here", async () => {
    const term = await open(FAR, { hideSecrets: true });
    feed("$ ");
    await waitFor(() => expect(term.buffer.active.cursorX).toBe(2));
    echoing();
    const key = "gh" + "p_" + "aB3dE5gH7jK9mN2p".repeat(2);
    await echoed(term, "abc ");
    term.input(key);
    await waitFor(() => expect(held(term)).toContain(key));
    await echoed(term, "a");
    const seen = watched();
    term.input("B");
    await wait(20);
    expect(seen.join("")).toBe("");
  });

  it("draws_nothing_on_the_alternate_screen_or_where_the_cursor_is_hidden", async () => {
    const term = await open();
    feed("$ ");
    await waitFor(() => expect(term.buffer.active.cursorX).toBe(2));
    echoing();
    await echoed(term, "abc");
    for (const [on, off] of [["\x1b[?1049h", "\x1b[?1049l"], ["\x1b[?25l", "\x1b[?25h"]] as const) {
      term.input("d");
      expect(drawn()).toBe("d");
      feed(on);
      await waitFor(() => expect(drawn()).toBe(""));
      term.input("e");
      expect(drawn()).toBe("");
      await wait(120);
      feed(off);
      await wait(20);
      // The echo is asked for again: two letters find the line, and the third is drawn.
      await echoed(term, "fgh");
    }
  });

  it("an_input_method_and_a_resize_take_the_guesses_away", async () => {
    const term = await open();
    feed("$ ");
    await waitFor(() => expect(term.buffer.active.cursorX).toBe(2));
    echoing();
    await echoed(term, "abc");
    term.input("d");
    expect(drawn()).toBe("d");
    term.textarea!.dispatchEvent(new CompositionEvent("compositionstart"));
    expect(drawn()).toBe("");
    await wait(120);
    await echoed(term, "efg");
    term.input("h");
    expect(drawn()).toBe("h");
    term.resize(60, 20);
    expect(drawn()).toBe("");
  });
});

// ---------------------------------------------------------------- a real far side

interface Host {
  dir: string;
  daemon: ChildProcess;
}

/** A throwaway `sshd`, as `session-manager`'s fixture makes one, or why there is none here. */
async function serve(): Promise<Host | string> {
  const sshd = ["/usr/sbin/sshd", "/usr/local/sbin/sshd"].find(existsSync);
  if (!sshd) return "sshd is not installed";
  const dir = mkdtempSync(join(tmpdir(), "tervin-guesses-"));
  try {
    for (const key of ["host", "user"]) {
      execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(dir, key)]);
    }
    copyFileSync(join(dir, "user.pub"), join(dir, "authorized"));
    const port = await new Promise<number>((resolve, reject) => {
      const probe = createServer().once("error", reject);
      probe.listen(0, "127.0.0.1", () => {
        const { port } = probe.address() as AddressInfo;
        probe.close(() => resolve(port));
      });
    });
    writeFileSync(
      join(dir, "sshd_config"),
      `ListenAddress 127.0.0.1\nPort ${port}\nHostKey "${dir}/host"\nAuthorizedKeysFile "${dir}/authorized"\n` +
        `StrictModes no\nUsePAM no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\n` +
        `PidFile "${dir}/pid"\nPrintMotd no\nPrintLastLog no\n`,
    );
    writeFileSync(
      join(dir, "ssh_config"),
      `Host far\n HostName 127.0.0.1\n Port ${port}\n User ${userInfo().username}\n IdentityFile "${dir}/user"\n` +
        ` IdentitiesOnly yes\n IdentityAgent none\n StrictHostKeyChecking no\n UserKnownHostsFile "${dir}/known"\n` +
        ` BatchMode yes\n LogLevel ERROR\n`,
    );
    const daemon = spawn(sshd, ["-D", "-f", join(dir, "sshd_config"), "-E", join(dir, "log")], { stdio: "ignore" });
    for (let tries = 0; tries < 100; tries++) {
      const up = await new Promise<boolean>((resolve) => {
        const socket = connect(port, "127.0.0.1", () => resolve(true)).once("error", () => resolve(false));
        socket.once("connect", () => socket.destroy());
      });
      if (up) return { dir, daemon };
      if (daemon.exitCode !== null) break;
      await wait(50);
    }
    daemon.kill();
    rmSync(dir, { recursive: true, force: true });
    return "sshd did not answer";
  } catch (e) {
    rmSync(dir, { recursive: true, force: true });
    return String(e);
  }
}

describe("Typed letters and a real shell behind a real ssh", () => {
  let host: Host | string = "not started";
  let client: ChildProcess | null = null;

  beforeAll(async () => {
    host = await serve();
  });
  beforeEach((test) => {
    if (typeof host === "string") test.skip(`no far side here: ${host}`);
  });
  afterEach(() => {
    client?.kill();
    client = null;
  });
  afterAll(() => {
    if (typeof host === "string") return;
    host.daemon.kill();
    rmSync(host.dir, { recursive: true, force: true });
  });

  /** Run `command` on the far side, in a terminal of its own, behind the slow link. */
  async function reach(command: string): Promise<Terminal> {
    const term = await open();
    // Its own pane's: what an earlier far side still says is not for this one.
    const output = feed;
    const ssh = spawn("ssh", ["-F", join((host as Host).dir, "ssh_config"), "-tt", "far", `stty cols 80 rows 24; ${command}`]);
    client = ssh;
    ssh.stdout.on("data", (bytes: Buffer) => setTimeout(() => output(bytes.toString("utf8")), ONE_WAY));
    send = (bytes) => void setTimeout(() => ssh.stdin.write(bytes), ONE_WAY);
    return term;
  }

  const line = (term: Terminal) => held(term).split("\n").at(-1)!;

  /** Put a command on the line, its end typed letter by letter so that the echo is known at the Return. */
  async function command(term: Terminal, text: string) {
    term.input(text.slice(0, -4));
    await waitFor(() => expect(line(term)).toBe(`far$ ${text.slice(0, -4)}`.trimEnd()));
    await echoed(term, text.slice(-4));
  }

  const shell = "exec env PS1='far$ ' TERM=xterm-256color bash --norc --noprofile -i";
  const zsh = "exec env PS1='far$ ' TERM=xterm-256color zsh -f -i";
  const prompted = (term: Terminal) =>
    waitFor(() => expect(line(term)).toMatch(/far\$$/), { timeout: 10_000 });

  it.each([["bash", shell], ["zsh", zsh]])("letters_are_drawn_at_once_marked_and_become_the_shells_own: %s", async (name, run) => {
    // The far side is this machine, and a Linux one need not have zsh.
    if (spawnSync("which", [name]).status !== 0) return console.warn(`not run: ${name} is not installed`);
    const term = await reach(run);
    await prompted(term);
    // Three answers, and what they teach: how far away it is, and that it echoes.
    await echoed(term, "ech");
    term.input("o");
    term.input(" ");
    term.input("h");
    expect(drawn()).toBe("o h");
    expect(line(term)).toBe("far$ ech");
    term.input("\x7f");
    expect(drawn()).toBe("o ");
    term.input("y");
    await waitFor(() => expect(line(term)).toBe("far$ echo y"));
    await waitFor(() => expect(drawn()).toBe(""));
    term.input("\r");
    await prompted(term);
    expect(held(term)).toContain("far$ echo y\ny\nfar$");
  });

  it("no_letter_of_a_password_is_ever_drawn", async () => {
    const term = await reach(shell);
    await prompted(term);
    await command(term, "read -s -p 'Password: ' it");
    const seen = watched();
    term.input("\r");
    await waitFor(() => expect(line(term)).toBe("Password:"), { timeout: 10_000 });
    // Long enough for every earlier key to have had its answer, so the place of the next is known.
    await wait(1_000);
    for (const pause of [0, 150, 700]) {
      for (const ch of "hunter2") {
        term.input(ch);
        await wait(pause);
      }
    }
    await wait(2 * ONE_WAY + 400);
    expect(seen.join("")).toBe("");
    term.input("\r");
    await prompted(term);
    // And after it the shell's echo is learnt again.
    await echoed(term, "ab");
    term.input("c");
    expect(drawn()).toBe("c");
  });

  it("no_letter_of_a_password_typed_before_its_question_came_is_drawn", async () => {
    const term = await reach(shell);
    await prompted(term);
    await command(term, "stty -echo; printf 'Password: '; cat");
    const seen = watched();
    for (const ch of "\rhunter2") term.input(ch);
    // The question itself, and not the command that prints it.
    await waitFor(() => expect(line(term)).toMatch(/^\w*Password:/), { timeout: 10_000 });
    for (const ch of "hunter2") term.input(ch);
    await wait(2 * ONE_WAY + 400);
    expect(seen.join("")).toBe("");
  });

  it("an_echo_turned_off_in_the_middle_of_a_line_is_noticed_and_the_guess_taken_back", async () => {
    // Off after three letters, with nothing printed to say so: the far side gives no sign.
    const script = "stty -icanon min 1; printf 'go: '; head -c 3 >/dev/null; stty -echo; cat >/dev/null";
    const term = await reach(script);
    await waitFor(() => expect(line(term)).toBe("go:"), { timeout: 10_000 });
    await echoed(term, "abc");
    // The one moment Tervin cannot know: it is drawn, and gone when no answer came.
    term.input("d");
    expect(drawn()).toBe("d");
    await waitFor(() => expect(drawn()).toBe(""), { timeout: 2_000 });
    const seen = watched();
    for (const ch of "efgh") {
      term.input(ch);
      await wait(100);
    }
    await wait(1_000);
    expect(seen.join("")).toBe("");
    expect(line(term)).toBe("go: abc");
  });

  it("a_key_a_program_does_not_echo_is_not_drawn", async () => {
    const term = await reach("printf 'one\\ntwo\\nthree\\n' | TERM=xterm-256color less -X +1; sleep 5");
    await waitFor(() => expect(held(term)).toContain("three"), { timeout: 10_000 });
    const seen = watched();
    for (const ch of "jkjkgG") {
      term.input(ch);
      await wait(80);
    }
    await wait(700);
    expect(seen.join("")).toBe("");
  });
});
