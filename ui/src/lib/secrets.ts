/**
 * Where a key, a token or a password stands in lines of text, by its shape (#981).
 *
 * Pure, and a reading for what is drawn: nothing here protects anything, and a value with none
 * of these shapes is not found. The repository had no list of shapes to reuse: publish-guard is
 * a program of its own that is asked and answers, and the other lists are of variable names.
 *
 * Every pattern is linear in the line: a run is tried once, at its start, and what can repeat
 * inside a match is bounded. A program writes these lines, so one that took longer on a line
 * made for it would hold the window.
 */

export interface Span {
  start: number;
  end: number;
}

/** A part of one value on one line. Parts of the same value have the same `id`. */
export interface SecretSpan extends Span {
  id: number;
}

/** The shapes their issuers document, each with enough characters that a word is not one. */
const TOKEN = new RegExp(
  "(?<![A-Za-z0-9_-])(?:" +
    [
      "(?:AKIA|ASIA|ABIA|ACCA)[A-Z2-7]{16}(?![A-Za-z0-9])", // AWS
      "gh[opsur]_[A-Za-z0-9_.-]{30,}", // GitHub
      "github_pat_[A-Za-z0-9_]{30,}",
      "gl[a-z]{2,6}-[A-Za-z0-9_-]{20,}", // GitLab
      "xox[a-z](?:\\.xox[a-z])?-[A-Za-z0-9-]{10,}", // Slack
      "xapp-[A-Za-z0-9-]{20,}",
      "sk-(?:ant|proj|svcacct|admin|or)-[A-Za-z0-9_-]{20,}", // Anthropic, OpenAI, OpenRouter
      "sk-[A-Za-z0-9]{32,}",
      "[rs]k_(?:live|test)_[A-Za-z0-9]{16,}", // Stripe
      "whsec_[A-Za-z0-9+/=]{24,}",
      "AIza[A-Za-z0-9_-]{35}", // Google
      "ya29\\.[A-Za-z0-9_-]{20,}",
      "GOCSPX-[A-Za-z0-9_-]{20,}",
      "npm_[A-Za-z0-9]{36}",
      "pypi-[A-Za-z0-9_-]{50,}",
      "dckr_pat_[A-Za-z0-9_-]{20,}",
      "hf_[A-Za-z0-9]{30,}",
      "SG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}", // SendGrid
      "hv[bs]\\.[A-Za-z0-9_-]{20,}", // Vault
      "do[opr]_v1_[a-f0-9]{64}", // DigitalOcean
      "shp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}", // Shopify
      "glsa_[A-Za-z0-9_]{32,}", // Grafana
      "lin_api_[A-Za-z0-9]{30,}", // Linear
      "AGE-SECRET-KEY-1[0-9A-Z]{50,}",
      "eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}", // a signed JWT
    ].join("|") +
    ")",
  "g",
);

/** Found by what stands before the value, which is the group and ends the match. */
const AFTER: RegExp[] = [
  // The password in an address, between the name and the host.
  /:\/\/[^\s/:@]{0,256}:([^\s/@]+)(?=@)/g,
  /\b(?:Bearer|Basic) {1,4}([A-Za-z0-9._~+/=-]{16,})/gi,
  // `NAME_TOKEN=value`, as `env` and an `.env` file write it. Only capitals and no space, or
  // every `token = readToken()` in a program would be one.
  /\b[A-Z0-9_]{0,64}(?:SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|API_?KEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]{0,64}=["']?([^\s"'$][^\s"']{7,})/g,
];

const KEY_BEGIN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;
const KEY_END = /-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/;
/** A line inside a private key: base64 or a header, perhaps numbered, indented or in a diff. */
const KEY_BODY = /^(?:\d{1,6}[\s:|│]+)?-?(?:[A-Za-z0-9+/=]+|[A-Za-z-]{1,40}: .*)?$/;

/** What a key's first line may carry after its header: the rest of a key written on one line. */
const KEY_REST = /^(?:\\[rn]|\s)*(?:[A-Za-z0-9+/=]{16}|$)/;

export const beginsKey = (line: string): boolean => KEY_BEGIN.test(line);
export const insideKey = (line: string): boolean => KEY_BODY.test(line.trim());

function shapesIn(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(TOKEN)) out.push({ start: m.index, end: m.index + m[0].length });
  for (const pattern of AFTER) {
    for (const m of text.matchAll(pattern)) {
      const end = m.index + m[0].length;
      out.push({ start: end - m[1]!.length, end });
    }
  }
  return out;
}

/** In order, with those that overlap made one. */
function merged(spans: Span[]): Span[] {
  if (spans.length < 2) return spans;
  const out: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && span.start < last.end) last.end = Math.max(last.end, span.end);
    else out.push({ ...span });
  }
  return out;
}

/**
 * The covered parts of each line.
 *
 * `joined(i)` says line `i` carries on line `i - 1`, which is how a value the terminal broke at
 * its edge is still one. `own` gives what a person's patterns matched in the joined text.
 */
export function findSecrets(
  lines: readonly string[],
  joined: (i: number) => boolean = () => false,
  own: (text: string) => Span[] = () => [],
): SecretSpan[][] {
  const out: SecretSpan[][] = lines.map(() => []);
  let id = 0;
  for (let first = 0; first < lines.length; ) {
    let next = first + 1;
    while (next < lines.length && joined(next)) next++;
    const text = next === first + 1 ? lines[first]! : lines.slice(first, next).join("");
    const spans = merged([...shapesIn(text), ...own(text)]);
    for (const { start, end } of spans) {
      id++;
      for (let i = first, at = 0; i < next && at < end; at += lines[i++]!.length) {
        const from = Math.max(start - at, 0);
        const to = Math.min(end - at, lines[i]!.length);
        if (from < to) out[i]!.push({ start: from, end: to, id });
      }
    }
    first = next;
  }

  let key = 0;
  const cover = (i: number, start: number, end: number) => {
    const text = lines[i]!.slice(start, end);
    const lead = text.length - text.trimStart().length;
    if (text.trim() !== "") out[i] = [{ start: start + lead, end: start + text.trimEnd().length, id: key }];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    let from = 0;
    if (key === 0) {
      const begin = KEY_BEGIN.exec(line);
      if (!begin) continue;
      key = ++id;
      from = begin.index + begin[0].length;
      // A sentence about keys, and not one.
      if (!KEY_REST.test(line.slice(from))) {
        key = 0;
        continue;
      }
    }
    const end = KEY_END.exec(line.slice(from));
    if (end) cover(i, from, from + end.index);
    else if (from > 0 || insideKey(line)) cover(i, from, line.length);
    if (end || (from === 0 && !insideKey(line))) key = 0;
  }
  return out;
}

/** The text with each covered part replaced by `fill` of its length. */
export function filled(text: string, spans: readonly Span[], fill: (length: number) => string): string {
  let out = "";
  let at = 0;
  for (const { start, end } of spans) {
    out += text.slice(at, start) + fill(end - start);
    at = end;
  }
  return spans.length === 0 ? text : out + text.slice(at);
}

/** Spaces, so that offsets hold and nothing in a covered part reads as a link. */
export const blanked = (text: string, spans: readonly Span[]): string => filled(text, spans, (n) => " ".repeat(n));
