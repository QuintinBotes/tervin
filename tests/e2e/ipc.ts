/**
 * Calling a Tervin IPC command from inside the running webview.
 *
 * `withGlobalTauri` is off, so `window.__TAURI__` does not exist — but
 * `__TAURI_INTERNALS__` does, because it is the bootstrap every Tauri v2 webview
 * gets and it is what `@tauri-apps/api` calls underneath. This crosses the real IPC
 * boundary by the same route `ui/src/lib/api.ts` takes; it is not a test-only door
 * into the backend.
 *
 * Reach for it only when the claim is about state the interface does not show —
 * the project root resolved before the first frame, or a Block row that exists in
 * SQLite whether or not a panel is open. Anything a user can see should be asserted
 * the way a user sees it.
 */

interface Stash {
  __TAURI_INTERNALS__: { invoke(cmd: string, args: unknown): Promise<unknown> };
  __tervinIpc?: { ok?: unknown; error?: string } | null;
}

/**
 * Invoke `command` and return its result.
 *
 * The answer is stashed on `window` and read back rather than returned, because
 * `browser.execute` runs its script synchronously: a returned promise serialises as
 * an empty object and the assertion would pass on nothing.
 */
export async function ipc<T>(
  command: string,
  args: Record<string, unknown> = {},
): Promise<T> {
  await browser.execute(
    (name: string, callArgs: Record<string, unknown>) => {
      const w = window as unknown as Stash;
      w.__tervinIpc = null;
      w.__TAURI_INTERNALS__.invoke(name, callArgs).then(
        (value) => {
          w.__tervinIpc = { ok: value };
        },
        (error) => {
          w.__tervinIpc = { error: String(error) };
        },
      );
    },
    command,
    args,
  );

  let answer: { ok?: unknown; error?: string } | null = null;
  await browser.waitUntil(
    async () => {
      answer = await browser.execute(() => (window as unknown as Stash).__tervinIpc ?? null);
      return answer !== null;
    },
    { timeout: 15_000, timeoutMsg: `the ${command} command never answered` },
  );

  // Written inside a callback, so the compiler still believes `answer` is the `null`
  // it was declared as. `waitUntil` returning is what makes it not null.
  const result = answer as unknown as { ok?: unknown; error?: string };
  if (result.error) throw new Error(`${command} failed: ${result.error}`);
  return result.ok as T;
}

/**
 * Wait for the workspace to be on screen and listening.
 *
 * The window paints, and the webview answers IPC, before the shell and the Block
 * database are ready; a keystroke sent into that gap is dropped and an assertion
 * made in it is asserting against an app that is still starting. The workspace root
 * having children is the observable signal that startup finished.
 */
export async function waitForWorkspace(): Promise<void> {
  await $("#root").waitForExist({ timeout: 60_000 });
  await browser.waitUntil(
    async () => Number(await $("#root").getProperty("childElementCount")) > 0,
    { timeout: 60_000, timeoutMsg: "the workspace never rendered" },
  );
  // A machine that has never closed the first-run page, which is every CI runner, opens on it,
  // and it keeps the keyboard from every pane. Closed by its own button, as a person does.
  await browser.waitUntil(
    async () =>
      await browser.execute(() => {
        const close = document.querySelector<HTMLElement>('[data-testid="welcome-close"]');
        close?.click();
        return !close && localStorage.getItem("tervin.welcomed") !== null;
      }),
    { timeout: 20_000, timeoutMsg: "the first-run page would not close" },
  );
}
