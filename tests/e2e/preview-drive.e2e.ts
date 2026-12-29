/**
 * An agent let to drive a preview, in the assembled application (spec 044, T028).
 *
 * The agent is `fixtures/claude-code.py`, a stand-in speaking Claude Code's protocol with no
 * model or account, and the page is a server of this file's own that records what reached it.
 * The claims are about the page and the agent, never the sheet alone: a click a rule denies
 * does not land and the agent hears why, and after Stop the agent can reach no page.
 *
 * Local only: 127.0.0.1 and the throwaway profile. The preview window opens behind.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { ask, openAgentsSurface, selectAgentProfile } from "./agents";
import { appBinaryPath, profileHome } from "./app";
import { ipc, waitForWorkspace } from "./ipc";

const claude = path.join(profileHome(), "bin", "claude");
const log = path.join(profileHome(), "stand-in.log");
const SHEET = '[data-testid="approval-sheet"]';
const WHY = "No agent clicks in this project.";

const asked: string[] = [];
const server = http.createServer((request, response) => {
  asked.push(request.url ?? "");
  response.setHeader("content-type", "text/html");
  response.end(`<!doctype html><button id=b onclick="fetch('/clicked')">b</button>`);
});

/** Press the last button in `scope` starting with `words`, in the page: no keyboard is needed. */
const pressed = (scope: string, words: string) =>
  browser.execute(
    (within: string, start: string) => {
      const all = Array.from(document.querySelectorAll<HTMLElement>(`${within} button`));
      const button = all.filter((b) => b.innerText.trim().startsWith(start)).at(-1);
      button?.click();
      return button !== undefined;
    },
    scope,
    words,
  );

const press = (scope: string, words: string) =>
  browser.waitUntil(() => pressed(scope, words), {
    timeout: 20_000,
    timeoutMsg: `nothing in ${scope} reads "${words}"`,
  });

/** Have the agent run one `ctl browser-act`, allow the line itself, and answer what it heard. */
async function act(words: string): Promise<string> {
  if (!(await $('[data-testid="thread-composer"]').isExisting())) await openAgentsSurface();
  const from = fs.readFileSync(log, "utf8").length;
  await ask(`run: '${appBinaryPath}' ctl browser-act ${words}`);
  await browser.waitUntil(
    async () => {
      await pressed(SHEET, "Allow once");
      return /^(RAN|REFUSED) /m.test(fs.readFileSync(log, "utf8").slice(from));
    },
    { timeout: 60_000, timeoutMsg: `the agent never heard back about \`${words}\`` },
  );
  return fs.readFileSync(log, "utf8").slice(from);
}

describe("an agent driving a preview", () => {
  let rule = "";
  let document = "";

  before(async function () {
    // Without Apple's command line tools `/usr/bin/python3` is only a stub that offers them.
    if (spawnSync("/usr/bin/python3", ["-c", ""]).status !== 0) {
      console.log("[e2e] not run: no working python3, so the stand-in agent cannot start");
      this.skip();
    }
    fs.mkdirSync(path.dirname(claude), { recursive: true });
    const script = path.join(process.cwd(), "tests/e2e/fixtures/claude-code.py");
    fs.writeFileSync(claude, `#!/bin/sh\nexec /usr/bin/python3 '${script}' "$@"\n`, { mode: 0o755 });
    fs.writeFileSync(log, "");
    await new Promise<void>((up) => server.listen(0, "127.0.0.1", up));
    await waitForWorkspace();
    await ipc("ctl_set", { enabled: true });
    // Before any prompt: the default profile is the developer's own `claude` if this is not found.
    const { discovered } = await ipc<{ discovered: { runtime_id: string; path: string | null }[] }>("agents_discovery");
    expect(discovered.find((d) => d.runtime_id === "claude-code")?.path).toContain(claude);

    // One window for every spec: another's agent may be chosen, and its Thread the one in front.
    await openAgentsSurface();
    await $('[data-testid="agents-new-thread"]').click();
    await selectAgentProfile("Claude Code", "claude");
    await ask("run: true");
    await browser.waitUntil(async () => /^RAN 0/m.test(fs.readFileSync(log, "utf8")), {
      timeout: 60_000,
      timeoutMsg: "the stand-in never ran its first command",
    });
    const { port } = server.address() as { port: number };
    await ipc("preview_open", { address: `http://127.0.0.1:${port}/` });
    await browser.waitUntil(async () => asked.includes("/"), {
      timeout: 30_000,
      timeoutMsg: "the preview never asked for its page",
    });
    await pressed("main", "All agents");
    await press("main", "Let an agent drive");
    await browser.waitUntil(
      () =>
        browser.execute(() => {
          // By its agent, which no other spec runs: another's Thread can be offered first.
          const offered = window.document.querySelectorAll<HTMLElement>("[role=dialog] label");
          const mine = Array.from(offered).find((l) => l.innerText.includes("Claude Code"));
          mine?.querySelector<HTMLElement>("input[type=radio]")?.click();
          return mine !== undefined;
        }),
      { timeout: 10_000, timeoutMsg: "the grant sheet did not offer the stand-in's Thread" },
    );
    await press("[role=dialog]", "Start");
    await browser.waitUntil(
      async () => (await ipc<{ driving: unknown }[]>("drive_list")).some((p) => p.driving !== null),
      { timeout: 20_000, timeoutMsg: "no preview was let to the Thread" },
    );
    document = (await act("console")).match(/"document":(\d+)/)?.[1] ?? "";
    expect(document).not.toBe("");
  });

  after(async () => {
    if (!server.listening) return;
    if (rule) await ipc("rules_remove", { id: rule });
    await ipc("ctl_set", { enabled: false });
    fs.rmSync(claude, { force: true });
    // A preview is a process of its own that outlives the app. The port is this file's, so the
    // address names only the ones it opened.
    const { port } = server.address() as { port: number };
    const open = spawnSync("/usr/bin/pgrep", ["-f", `preview open http://127.0.0.1:${port}/`], { encoding: "utf8" });
    for (const pid of open.stdout.split("\n").filter(Boolean)) process.kill(Number(pid), "SIGTERM");
    server.closeAllConnections();
    server.close();
  });

  it("a_click_a_rule_denies_does_not_land_and_the_agent_hears_why", async () => {
    // The control: the same click lands before the rule, so its absence after is the rule's doing.
    await act(`click '#b' --document ${document}`);
    await browser.waitUntil(
      async () => {
        await pressed(SHEET, "Allow once");
        return asked.includes("/clicked");
      },
      { timeout: 20_000, timeoutMsg: "a click with no rule against it never reached the page" },
    );
    const pattern = { match: "prefix", prefix: "browser-act click" };
    const draft = { name: "No clicks here", pattern, effect: "deny", reason: WHY };
    rule = (await ipc<{ id: string }>("rules_add", { draft })).id;

    const landed = asked.length;
    expect(await act(`click '#b' --document ${document}`)).toContain(WHY);
    await browser.pause(1000);
    expect(asked.length).toBe(landed);
  });

  it("after_stop_the_agent_reaches_no_page", async () => {
    await openAgentsSurface();
    await pressed("main", "All agents");
    await press("main", "Stop");
    await browser.waitUntil(
      async () => (await ipc<{ driving: unknown }[]>("drive_list")).every((p) => p.driving === null),
      { timeout: 20_000, timeoutMsg: "Stop left the preview let to the Thread" },
    );
    expect(await act("console")).toContain("No preview is let to Thread");
  });
});
