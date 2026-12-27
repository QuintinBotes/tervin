/**
 * The shapes a covered value has (#981). Every key here is made up, and is put together as the
 * test runs so that no secret scanner takes this file for a leak.
 */

import { describe, expect, it } from "vitest";
import { filled, findSecrets } from "./secrets";

const run = (n: number, from = "aB3dE5gH7jK9mN2p") => from.repeat(Math.ceil(n / from.length)).slice(0, n);
const dashes = "-".repeat(5);
const begin = `${dashes}BEGIN OPENSSH PRIVATE ${"KEY"}${dashes}`;
const end = `${dashes}END OPENSSH PRIVATE ${"KEY"}${dashes}`;

const drawn = (lines: string[], joined?: (i: number) => boolean) => {
  const spans = findSecrets(lines, joined);
  return lines.map((line, i) => filled(line, spans[i]!, (n) => "•".repeat(n)));
};
const covers = (value: string, before = "x ", after = " y") =>
  expect(drawn([before + value + after])[0]).toBe(before + "•".repeat(value.length) + after);

describe("what is found", () => {
  it.each([
    ["AWS", ["AK", "IA", run(16, "ABCDEFGH234567JK")]],
    ["GitHub", ["gh", "p_", run(36)]],
    ["GitHub, fine-grained", ["github", "_pat_", run(60)]],
    ["GitLab", ["gl", "pat-", run(20)]],
    ["Slack", ["xo", "xb-", run(40, "1234567890-ab")]],
    ["Anthropic", ["sk", "-ant-", run(60)]],
    ["OpenAI", ["sk", "-proj-", run(60)]],
    ["Stripe", ["sk", "_live_", run(24)]],
    ["Google", ["AI", "za", run(35)]],
    ["npm", ["np", "m_", run(36)]],
    ["a signed JWT", ["ey", "J", run(20), ".ey", "J", run(30), ".", run(40)]],
  ])("a key of %s is covered whole and the text beside it is not", (_, parts) => covers(parts.join("")));

  it("the_value_after_a_secret_name_is_covered_and_the_name_is_not", () => {
    covers(run(12), "export DB_PASSWORD=", " # note");
    covers(run(12), 'API_KEY="', '"');
    covers(run(24), "Authorization: Bearer ", "");
    covers("hunter2", "postgres://" + "me:", "@db.example/x");
  });

  it("ordinary_text_is_left_alone", () => {
    const lines = [
      "const token = readToken();",
      "TOKEN=$OTHER_TOKEN make",
      "https://example.com:8080/a@b",
      "5bff7a90 Merge pull request #780 from task-force/ghp_short",
      "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
      `the line ${begin} starts one`,
    ];
    expect(drawn(lines)).toEqual(lines);
  });

  it("a_private_key_is_covered_line_by_line_and_what_follows_it_is_not", () => {
    const body = [run(70), run(70), run(20) + "=="];
    expect(drawn(["$ cat id", begin, ...body, end, "$ "])).toEqual([
      "$ cat id", begin, ...body.map((l) => "•".repeat(l.length)), end, "$ ",
    ]);
    // Cut off before its end, as `head` leaves it.
    expect(drawn([begin, body[0]!, "$ echo done, now"])[2]).toBe("$ echo done, now");
  });

  it("a_value_broken_at_the_edge_is_one_value_with_one_id", () => {
    const value = "gh" + "p_" + run(36);
    const line = `token ${value} ok`;
    const rows = [line.slice(0, 20), line.slice(20, 40), line.slice(40)];
    const spans = findSecrets(rows, () => true);
    expect(rows.map((r, i) => filled(r, spans[i]!, (n) => "•".repeat(n))).join("")).toBe(
      `token ${"•".repeat(value.length)} ok`,
    );
    expect(new Set(spans.flat().map((s) => s.id)).size).toBe(1);
  });
});

it("a_line_made_to_be_slow_takes_no_longer_than_its_length", () => {
  const n = 200_000;
  const lines = [
    "a".repeat(n), "A_".repeat(n / 2), "TOKEN".repeat(n / 5), "://".repeat(n / 3), "://a:".repeat(n / 5),
    "eyJ".repeat(n / 3), "eyJaaaaaaaaaa.".repeat(n / 14), "SG.".repeat(n / 3), "sk-ant-".repeat(n / 7),
    "Bearer ".repeat(n / 7), `${dashes}BEGIN `.repeat(n / 11), `${begin}${" ".repeat(n)}!`,
  ];
  for (const line of lines) {
    const t0 = performance.now();
    findSecrets([line]);
    findSecrets([begin, " ".repeat(n) + "!", "1 " + " ".repeat(n) + "!"]);
    // Milliseconds each; a quadratic one takes tens of seconds, so a loaded machine cannot blur it.
    expect(performance.now() - t0, line.slice(0, 20)).toBeLessThan(2_000);
  }
});
