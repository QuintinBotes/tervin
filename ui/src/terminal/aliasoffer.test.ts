import { describe, expect, it } from "vitest";
import { aliasOffer, aliasesIn } from "./aliasoffer";

const said = (text: string) => `aliases=${btoa(String.fromCharCode(...new TextEncoder().encode(text)))}`;

describe("an alias at the start of a line (#1008)", () => {
  it("is_read_as_the_shell_said_it", () => {
    expect([...aliasesIn(`${said("g\0git\0é\0echo 'é;'\0none\0")};sig=1.2.3`)!]).toEqual([
      ["g", "git"],
      ["é", "echo 'é;'"],
      ["none", ""],
    ]);
    expect(aliasesIn("aliases=;sig=1.2.3")!.size).toBe(0);
    expect(aliasesIn("cmd=bHM=")).toBeNull();
  });

  const offer = (line: string, aliases: Record<string, string>) =>
    aliasOffer(line, new Map(Object.entries(aliases)))?.expansion ?? null;

  it("is_the_first_word_whole_and_no_other", () => {
    const aliases = { ll: "ls -l", g: "git" };
    expect(offer("ll", aliases)).toBe("ls -l");
    expect(offer("  g status", aliases)).toBe("git");
    for (const line of ["", "lll", "ll;", "\\ll", "echo ll", "A=1 ll"]) expect(offer(line, aliases), line).toBeNull();
  });

  it.each([
    ["its own name, which the shell would expand once more", { a: "a -G" }],
    ["its own name later on", { a: "true; a -G" }],
    ["its own name beside a redirection", { a: "a>&1 PREFIX" }],
    ["its own name in quotes", { a: "eval 'a'" }],
    ["a blank at the end of another", { a: "b", b: "sudo " }],
    ["its own name by way of another", { a: "b x", b: "a y" }],
    ["a blank at the end, after which the next word is an alias too", { a: "sudo " }],
    ["a history reference", { a: "echo !!" }],
    ["more than one line", { a: "true\nfalse" }],
    ["nothing", { a: "" }],
  ])("is_not_offered_where_the_typed_line_would_not_run_the_same: %s", (_why, aliases) => {
    expect(offer("a b", aliases as Record<string, string>)).toBeNull();
  });

  it("is_offered_where_only_another_alias_names_itself", () => {
    expect(offer("ll", { ll: "ls -l", ls: "ls -G" })).toBe("ls -l");
  });
});
