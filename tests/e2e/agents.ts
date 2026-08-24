/**
 * Registering an agent and choosing it, the way a person does.
 *
 * Both scenarios that drive an agent need the same three steps — type a command line
 * into Settings, pick the profile, send a prompt — and both need them done through the
 * interface rather than over IPC. `agents_add_acp` was one of the ten commands spec 01
 * found defined and never registered, so a scenario that called the backend directly
 * would go green on a build where the button does nothing.
 */
import { Key } from "webdriverio";

/** ⌘, — the `settings.open` binding in ui/src/lib/keymap.ts. */
async function openSettings(): Promise<void> {
  await browser.keys([Key.Command, ","]);
  await $('[data-testid="settings-dialog"]').waitForDisplayed({
    timeoutMsg: "⌘, did not open the Settings panel",
  });
}

/**
 * `agents_add_acp` derives the profile id from the display name: `slug(name) + "-acp"`.
 * See crates/tervin-app/src/commands.rs.
 */
export function profileIdFor(displayName: string): string {
  return `${displayName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-acp`;
}

/**
 * Register an ACP agent by typing its command line into Settings, and answer with
 * what the panel said about it.
 *
 * The text is returned rather than asserted here, because the two callers want
 * opposite things from it: one needs the agent to have been found, the other needs
 * Tervin to say plainly that it was not.
 */
export async function registerAcpAgent(name: string, commandLine: string): Promise<string> {
  await openSettings();
  await $('[data-testid="settings-nav-agents"]').click();

  await $('[data-testid="add-acp-name"]').setValue(name);
  await $('[data-testid="add-acp-command"]').setValue(commandLine);
  await $('[data-testid="add-acp-submit"]').click();

  // The panel reports what it found. Waiting on it rather than on a fixed pause is
  // what makes the profile guaranteed to exist before the composer is asked for it.
  const result = await $('[data-testid="add-acp-result"]');
  await result.waitForDisplayed({ timeoutMsg: "adding the ACP agent never reported back" });
  const text = await result.getText();

  await $('[data-testid="settings-close-button"]').click();
  await $('[data-testid="settings-dialog"]').waitForDisplayed({ reverse: true });
  return text;
}

/** ⌘3 — `surface.agents`, where the Thread and its timeline live. */
export async function openAgentsSurface(): Promise<void> {
  await browser.keys([Key.Command, "3"]);
  await $('[data-testid="thread-composer"]').waitForDisplayed({
    timeout: 20_000,
    timeoutMsg: "⌘3 did not reach the Agents surface",
  });
}

/**
 * Choose which agent the next Thread runs as, through the command palette.
 *
 * Not through the composer's profile `<select>` beside it, and this is a limitation of
 * the driver rather than a preference. WebdriverIO implements `selectByAttribute` as a
 * click on the `<option>`; WKWebView accepts that click, answers success, and changes
 * nothing — no selection moves and no `change` event fires, so React never hears about
 * it. The first run of the permission-gate scenario passed that call and then launched
 * the *default* profile, which is the real `claude` CLI, which failed on "Not logged
 * in". A green-looking selector that silently selects nothing is worse than one that
 * throws, so the palette — which is keyboard-only and a documented way to switch
 * profile (`CommandPalette.tsx`, "this is the fast path for switching account") — is
 * the route used here.
 *
 * The query is asserted to match exactly one entry before Return is pressed, because
 * the palette runs whichever row is highlighted.
 */
export async function selectAgentProfile(name: string): Promise<void> {
  const entry = `Agent: ${name}`;
  await browser.keys([Key.Command, "k"]);
  const input = await $('[data-testid="palette-input"]');
  await input.waitForDisplayed({ timeoutMsg: "⌘K did not open the command palette" });
  await input.setValue(name);

  await browser.waitUntil(
    async () => {
      const rows = await $$('[data-testid="palette-result"]').map((el) => el.getText());
      return rows.length === 1 && rows[0]!.includes(entry);
    },
    { timeout: 10_000, timeoutMsg: `the palette did not narrow to \`${entry}\` alone` },
  );
  await browser.keys([Key.Enter]);
  await input.waitForDisplayed({ reverse: true, timeoutMsg: "the palette stayed open" });

  // The composer names the profile it will launch, which is the only place the app says
  // out loud which agent a Thread will be. Asserted rather than assumed: this is
  // exactly the step that failed silently before.
  await expect($('[data-testid="thread-profile-line"]')).toHaveText(
    expect.stringContaining(profileIdFor(name)),
  );
}

/** Type a prompt into the composer and send it, the way a person would. */
export async function ask(text: string): Promise<void> {
  const composer = await $('[data-testid="thread-composer"]');
  await composer.waitForDisplayed();
  await composer.setValue(text);
  await $('[data-testid="thread-send"]').click();
}
