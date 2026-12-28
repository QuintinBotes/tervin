// The phone's page (#929). It loads nothing else, keeps nothing after it is closed, and can ask Tervin
// for exactly the acts in `phone.rs`: pair, sign in, list, refuse.
"use strict";

const at = (id) => document.getElementById(id);
const said = (text) => (at("said").textContent = text);

let session = null;
/** The passkey that signed in, so refusing asks for that one and not for a choice. */
let passkey = null;

const text = (buffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const bytes = (base64) =>
  Uint8Array.from(atob(base64.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

async function ask(act) {
  let reply;
  try {
    reply = await fetch("/act", { method: "POST", body: JSON.stringify(act) });
  } catch {
    throw new Error("Your Mac did not answer. It may be asleep, offline, or Tervin may be closed.");
  }
  const answer = await reply.json().catch(() => ({ error: "Your Mac did not answer in a way this page can read." }));
  if (reply.ok) return answer;
  throw Object.assign(new Error(answer.error), { refused: true });
}

async function prove({ challenge, host }) {
  const given = await navigator.credentials.get({
    publicKey: {
      challenge: bytes(challenge),
      rpId: host,
      allowCredentials: passkey ? [{ type: "public-key", id: passkey }] : [],
      userVerification: "required",
      timeout: 60000,
    },
  });
  return {
    raw: given.rawId,
    answer: {
      credential: text(given.rawId),
      client_data: text(given.response.clientDataJSON),
      authenticator_data: text(given.response.authenticatorData),
      signature: text(given.response.signature),
      user: given.response.userHandle ? text(given.response.userHandle) : null,
    },
  };
}

/** One thing at a time, and its failure in words. */
async function doing(button, what) {
  button.disabled = true;
  try {
    await what();
  } catch (e) {
    // The browser's own word for a prompt that was closed or ran out.
    said(e.name === "NotAllowedError" ? "Nothing was done: the passkey was not given." : e.message);
  } finally {
    button.disabled = false;
  }
}

function signedOut() {
  session = null;
  at("list").hidden = true;
  at("in").hidden = false;
  at("rows").replaceChildren();
}

const KINDS = {
  command: "Wants to run a command.",
  file_write: "Wants to write a file.",
  file_delete: "Wants to delete a file.",
  tool_call: "Wants to use a tool.",
  network_request: "Wants to reach the network.",
};

const time = (iso) =>
  new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function draw(row) {
  const item = document.createElement("li");
  const line = (words, quiet) => {
    const p = document.createElement("p");
    p.textContent = words;
    if (quiet) p.className = "quiet";
    item.append(p);
  };
  line(`${row.name}, ${row.program}`);
  line(`${KINDS[row.kind] ?? "Wants to do something."} Risk: ${row.risk}.`);
  line(`Waiting since ${time(row.since)}, ${row.until ? `until ${time(row.until)}` : "until you answer"}.`, true);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Refuse";
  button.setAttribute("aria-label", `Refuse ${row.name}, waiting since ${time(row.since)}`);
  button.onclick = () =>
    doing(button, async () => {
      let result;
      try {
        const { answer } = await prove(await ask({ act: "refuse_start", session, request: row.request }));
        ({ result } = await ask({ act: "refuse_finish", session, answer }));
      } catch (e) {
        // The list may be of a phone that was forgotten since, and looking says so.
        if (e.refused) await list().catch(() => {});
        throw e;
      }
      // Said whatever becomes of the list: the answer has arrived.
      const done = {
        refused: `Refused: ${row.name}.`,
        late: `${row.name} is refused on record, but its agent had stopped waiting and did not hear it.`,
        gone: `${row.name} was answered already, or stopped waiting. Nothing was done.`,
      }[result];
      const again = await list().then(
        () => "",
        (e) => ` The list below is old. ${e.message}`,
      );
      said(done + again);
    });
  item.append(button);
  return item;
}

async function list() {
  const { rows } = await ask({ act: "list", session }).catch((e) => {
    // Only a phone that may no longer look is refused a list.
    if (e.refused) signedOut();
    throw e;
  });
  at("rows").replaceChildren(...rows.map(draw));
  said(rows.length ? `${rows.length} waiting.` : "Nothing is waiting.");
}

at("again").onclick = () => doing(at("again"), list);

at("sign-in").onclick = () =>
  doing(at("sign-in"), async () => {
    passkey = null;
    const { raw, answer } = await prove(await ask({ act: "sign_in_start" }));
    ({ session } = await ask({ act: "sign_in_finish", answer }));
    passkey = raw;
    at("in").hidden = true;
    at("list").hidden = false;
    await list();
  });

at("pair").onsubmit = (event) => {
  event.preventDefault();
  void doing(event.submitter, async () => {
    const { challenge, host, user } = await ask({ act: "pair_start", code: at("code").value });
    const { response } = await navigator.credentials.create({
      publicKey: {
        challenge: bytes(challenge),
        rp: { id: host, name: "Tervin" },
        user: { id: bytes(user), name: "Tervin", displayName: "Tervin" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
        attestation: "none",
        timeout: 60000,
      },
    });
    await ask({
      act: "pair_finish",
      name: at("name").value,
      made: { client_data: text(response.clientDataJSON), authenticator_data: text(response.getAuthenticatorData()) },
    });
    at("code").value = "";
    said("Now answer on your Mac: is this phone yours? Then sign in here.");
  });
};

if (!window.PublicKeyCredential) said("This browser has no passkeys, so this page cannot be used from it.");
