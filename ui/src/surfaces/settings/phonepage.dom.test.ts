/**
 * @vitest-environment jsdom
 *
 * The page a phone opens (#929), run as Tervin serves it. The Mac and the passkey are stand-ins here:
 * `crates/tervin-app/tests/phone.rs` drives the real door, and no phone has opened this page yet.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const file = (name: string) => readFileSync(resolve(__dirname, "../../../../crates/tervin-app/src/phone", name), "utf8");

const ROW = { request: 1, name: "Thread 1", program: "Codex", kind: "command", risk: "high", since: "2026-12-28T10:00:00Z", until: null };

type Reply = { status: number; body: unknown } | "unreachable";
const yes = (body: unknown): Reply => ({ status: 200, body });
const no = (error: string): Reply => ({ status: 403, body: { error } });

/** Signed in, with one agent waiting. Later answers are what `mac` holds for the act. */
async function open() {
  document.body.innerHTML = file("page.html").replace(/^[\s\S]*<body>|<\/body>[\s\S]*$/g, "");
  const mac: Record<string, Reply> = {
    sign_in_start: yes({ challenge: "AAAA", host: "desk.example.ts.net" }),
    sign_in_finish: yes({ session: "s", name: "Mine" }),
    list: yes({ rows: [ROW] }),
    refuse_start: yes({ challenge: "AAAA", host: "desk.example.ts.net" }),
    refuse_finish: yes({ result: "refused" }),
  };
  vi.stubGlobal("fetch", async (_: string, { body }: { body: string }) => {
    const reply = mac[JSON.parse(body).act]!;
    if (reply === "unreachable") throw new TypeError("Load failed");
    return { ok: reply.status === 200, json: async () => reply.body };
  });
  vi.stubGlobal("PublicKeyCredential", class {});
  const some = new Uint8Array([1, 2, 3]).buffer;
  const response = { clientDataJSON: some, authenticatorData: some, signature: some, userHandle: some };
  Object.defineProperty(navigator, "credentials", {
    configurable: true,
    value: { get: async () => ({ rawId: some, response }) },
  });
  new Function(file("page.js"))();
  await press("sign-in");
  expect(said()).toBe("1 waiting.");
  return mac;
}

const at = (id: string) => document.getElementById(id)!;
const said = () => at("said").textContent;
const refuse = () => press(at("rows").querySelector("button")!);
async function press(button: string | HTMLElement) {
  (typeof button === "string" ? at(button) : button).click();
  await new Promise((done) => setTimeout(done, 20));
}

afterEach(() => vi.unstubAllGlobals());

it("a_refusal_that_arrived_is_said_also_when_the_list_cannot_be_read_after_it", async () => {
  const mac = await open();
  mac.list = "unreachable";
  await refuse();
  expect(said()).toContain("Refused: Thread 1.");
  expect(said()).toContain("The list below is old. Your Mac did not answer.");

  mac.list = yes({ rows: [] });
  mac.refuse_finish = yes({ result: "late" });
  await refuse();
  expect(said()).toBe("Thread 1 is refused on record, but its agent had stopped waiting and did not hear it.");
  expect(at("rows").children).toHaveLength(0);
});

it("a_phone_that_was_forgotten_keeps_no_rows_on_its_page", async () => {
  for (const why of ["No phone is paired.", "Sign in again.", "The phone's door is closed on your Mac."]) {
    for (const by of ["again", "refuse"]) {
      const mac = await open();
      mac.list = no(why);
      mac.refuse_start = no(why);
      await (by === "again" ? press("again") : refuse());
      expect(said()).toBe(why);
      expect(at("rows").children).toHaveLength(0);
      expect(at("list").hidden).toBe(true);
      expect(at("in").hidden).toBe(false);
    }
  }
});

it("a_mac_that_does_not_answer_does_not_sign_the_phone_out", async () => {
  const mac = await open();
  mac.list = "unreachable";
  await press("again");
  expect(said()).toContain("Your Mac did not answer.");
  expect(at("list").hidden).toBe(false);
});
