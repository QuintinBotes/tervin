// A small agent on the official ACP SDK, so version 2 is spoken by somebody else's code and not by
// Tervin's reading of it. It has no model: the first word of a prompt says what to do. It runs a
// command and touches a file itself, as a version 2 agent does.
//
//   node acp_v2_agent.mjs v1|v2|both

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { Readable, Writable } from "node:stream";
import * as v1 from "@agentclientprotocol/sdk";
import * as v2 from "@agentclientprotocol/sdk/experimental/v2";

const SESSION = "sdk-session";
const { agent: A, client: C } = v2.methods;
const OPTIONS = [
  { optionId: "yes", name: "Allow", kind: "allow_once" },
  { optionId: "always", name: "Always allow", kind: "allow_always" },
  { optionId: "no", name: "Reject", kind: "reject_once" },
];

let mode = "careful";
const modes = () => [
  {
    type: "select",
    configId: "how",
    name: "Mode",
    category: "mode",
    currentValue: mode,
    options: [
      { value: "careful", name: "Careful" },
      { value: "quick", name: "Quick" },
    ],
  },
];

let calls = 0;
let messages = 0;
/** The turn that is running: told of a prompt sent meanwhile, and of a cancel. */
let turn = null;

async function work(client, text) {
  const update = (body) => client.notify(C.session.update, { sessionId: SESSION, update: body });
  const messageId = `m${++messages}`;
  const say = (said) =>
    update({
      sessionUpdate: "agent_message_chunk",
      messageId,
      content: { type: "text", text: said },
    });
  const [verb, ...rest] = text.split(" ");
  const what = rest.join(" ");
  const toolCallId = `call-${++calls}`;
  const call = (patch) => update({ sessionUpdate: "tool_call_update", toolCallId, ...patch });
  const ask = async (subject) => {
    await update({ sessionUpdate: "state_update", state: "requires_action" });
    const { outcome } = await client.request(
      C.session.requestPermission,
      { sessionId: SESSION, title: `Please: ${text}`, subject, options: OPTIONS },
      { cancellationSignal: turn.stop.signal },
    );
    await say(`outcome ${JSON.stringify(outcome)}. `);
    await update({ sessionUpdate: "state_update", state: "running" });
    return outcome.outcome === "selected" && outcome.optionId === "yes";
  };
  const run = async () => {
    await call({ status: "in_progress" });
    const out = execFileSync("/bin/sh", ["-c", what], { encoding: "utf8" });
    await call({
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: out } }],
    });
  };

  await update({ sessionUpdate: "state_update", state: "running" });
  switch (verb) {
    // Asks, and keeps to the answer.
    case "run":
    // Asks, and does it whatever the answer was.
    case "defy":
    // Does not ask.
    case "quiet": {
      const rawInput = { command: what };
      await call({ title: `Run ${what}`, kind: "execute", status: "pending", rawInput });
      const command = { type: "command", command: what, cwd: process.cwd(), toolCallId };
      if (verb === "quiet" || (await ask(command)) || verb === "defy") await run();
      else await call({ status: "cancelled" });
      break;
    }
    case "read":
    case "write": {
      const kind = verb === "read" ? "read" : "edit";
      const toolCall = { toolCallId, title: `${verb} it`, kind, locations: [{ path: what }] };
      await call({ ...toolCall, status: "pending" });
      if (await ask({ type: "tool_call", toolCall })) {
        if (verb === "read") await say(readFileSync(what, "utf8"));
        else writeFileSync(what, "written by the agent\n");
        await call({ status: "completed" });
      } else {
        await call({ status: "cancelled" });
      }
      break;
    }
    // Works until it is told something else.
    case "wait":
      await say("waiting. ");
      await say(`then heard: ${await turn.heard}`);
      break;
    default:
      await say(text);
  }
}

async function start(client, text, after) {
  let hear;
  const stop = new AbortController();
  turn = { stop, heard: new Promise((resolve) => (hear = resolve)), hear };
  stop.signal.addEventListener("abort", () => hear("nothing"));
  let stopReason = "end_turn";
  // The turn is open from here, and it speaks only after the answer to what opened it is out.
  await new Promise((resolve) => setTimeout(resolve, after));
  try {
    await work(client, text);
  } catch (error) {
    stopReason = "error";
    process.stderr.write(`${error?.stack ?? error}\n`);
  }
  if (stop.signal.aborted) stopReason = "cancelled";
  turn = null;
  await client.notify(C.session.update, {
    sessionId: SESSION,
    update: {
      sessionUpdate: "state_update",
      state: "idle",
      stopReason,
      ...(stopReason === "error" ? { error: { code: -32603, message: "the agent broke" } } : {}),
    },
  });
}

const two = v2
  .agent({ name: "tervin-test-agent" })
  .onRequest(A.initialize, () => ({
    protocolVersion: 2,
    info: { name: "tervin-test-agent", version: "1.0.0" },
    capabilities: { session: { prompt: {}, mcp: { stdio: {} } } },
  }))
  .onRequest(A.session.new, () => ({ sessionId: SESSION, configOptions: modes() }))
  .onRequest(A.session.resume, ({ params, client }) => {
    void start(client, `resumed ${params.sessionId}`, 50);
    return { configOptions: modes() };
  })
  .onRequest(A.session.setConfigOption, ({ params }) => {
    if (params.configId === "how") mode = params.value;
    return { configOptions: modes() };
  })
  .onRequest(A.session.prompt, ({ params, client }) => {
    const text = params.prompt.map((block) => block.text ?? "").join("");
    if (turn) turn.hear(text);
    // Accepted now; the work goes on after this answer, and `idle` is what ends it.
    else void start(client, text, 5);
    return { messageId: `u${++messages}` };
  })
  .onNotification(A.session.cancel, () => turn?.stop.abort());

const one = v1
  .agent({ name: "tervin-test-agent" })
  .onRequest(v1.methods.agent.initialize, () => ({ protocolVersion: 1, agentCapabilities: {} }));

const speaks = process.argv[2] ?? "v2";
const router = v2.agentProtocolRouter();
if (speaks !== "v2") router.withV1(one);
if (speaks !== "v1") router.withV2(two);
router.connect(v2.ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
