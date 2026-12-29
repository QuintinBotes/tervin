import { describe, expect, it } from "vitest";
import { commandSpans, mayChangeNames } from "./commandcolour";

/** `kind:text` for each span, in the order they are on the line. */
const read = (line: string) =>
  commandSpans(line).map((s) => `${s.kind}:${line.slice(s.start, s.end)}`);
/** The programs with a name that could be looked up. */
const names = (line: string) => commandSpans(line).flatMap((s) => (s.name === undefined ? [] : [s.name]));

describe("commandSpans", () => {
  it("tells_programs_options_strings_paths_and_operators_apart", () => {
    expect(read(`FOO=1 git commit -m "a && b" --file=x ./notes.md | tee ~/log && ls`)).toEqual([
      "program:git",
      "option:-m",
      'string:"a && b"',
      "option:--file",
      "path:./notes.md",
      "operator:|",
      "program:tee",
      "path:~/log",
      "operator:&&",
      "program:ls",
    ]);
    expect(read("cat <in 2>&1 >out")).toEqual([
      "program:cat",
      "operator:<",
      "path:in",
      "operator:2>&",
      "operator:>",
      "path:out",
    ]);
    expect(read("curl https://example.com/a")).toEqual(["program:curl"]);
  });

  it("colours_a_string_that_is_still_open_to_the_end_of_the_line", () => {
    expect(read(`echo 'a | b`)).toEqual(["program:echo", "string:'a | b"]);
  });

  it("names_only_a_word_that_is_certainly_a_command_as_it_stands", () => {
    expect(names("if foo; then bar; fi && ! baz")).toEqual(["foo", "bar", "baz"]);
    expect(names("sudo foo")).toEqual(["sudo"]);
    for (const line of [
      "./foo",
      "~/bin/foo",
      "$EDITOR x",
      "`foo`",
      "f*",
      "{a,b}",
      "'foo' x",
      "fo\\o",
      "=ls",
      "foo() { :; }".slice(0, 6),
      "arr=(foo bar)",
      "((x > 1))",
      "[[ -f a",
      "for foo in a b",
      "case x in a",
    ]) {
      expect(names(line), line).toEqual([]);
    }
    expect(names("[[ a == b && c == d ]] && ls")).toEqual(["ls"]);
    expect(names("ls *(.) (a|b)*")).toEqual(["ls"]);
    expect(names("diff <(foo a) <(bar b)")).toEqual(["diff"]);
    expect(names("case x in a) ls ;; b) ls ;; esac")).toEqual([]);
    expect(names("echo ]] foo")).toEqual(["echo"]);
  });

  it("reads_any_line_to_its_end_in_order_and_without_overlap", () => {
    // Every line of four of these pieces: a reader that never moved on would hang here.
    const pieces = ["a", " ", "(", ")", "'", '"', "\\", "$(", "<", "&", "|", ";", "=", "`", "[[ ", "]]", "case ", "-"];
    for (const a of pieces) for (const b of pieces) for (const c of pieces) for (const d of pieces) {
      const line = a + b + c + d;
      let last = 0;
      for (const span of commandSpans(line)) {
        if (span.start < last || span.end <= span.start || span.end > line.length) {
          throw new Error(`${JSON.stringify(line)}: ${JSON.stringify(span)} after ${last}`);
        }
        last = span.end;
      }
    }
  });
});

describe("mayChangeNames", () => {
  const aliases = { gs: "git status", ls: "ls -G", act: "source .venv/bin/activate", run: "command " };
  const functions = new Set(["nvm"]);
  const may = (line: string) => mayChangeNames(line, aliases, functions);

  it("lets_a_program_and_a_harmless_builtin_run_without_doubt", () => {
    for (const line of ["", "git push", "gs", "ls /usr/path", "cd ../x && cargo test", "FOO=1 make", "./run.sh", "export A=b"]) {
      expect(may(line), line).toBe(false);
    }
  });

  it("reads_an_alias_through_once_however_often_it_is_named", () => {
    // Each names the next eight times over: read every time, this is eight to the eighth.
    const chain = Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`a${i}`, Array(8).fill(`a${i + 1}`).join("; ")]),
    );
    const from = performance.now();
    expect(mayChangeNames("a0", chain, functions)).toBe(false);
    expect(performance.now() - from).toBeLessThan(200);
  });

  it("doubts_a_line_that_can_teach_the_shell_a_name_or_that_it_cannot_read", () => {
    for (const line of [
      "source x",
      ". ./x",
      "ls; source x",
      "act",
      "nvm use 20",
      "alias a=b",
      'eval "$(x)"',
      "export PATH=~/bin:$PATH",
      "path+=(~/bin)",
      "aliases[demo]=echo",
      "functions[demo]=true",
      "commands+=(demo /bin/echo)",
      ": ${aliases[demo]:=echo}",
      "PATH=/opt/tools:$PATH demo",
      "run act",
      "foo() { :; }",
      "function foo { :; }",
      "!!",
      "$CMD x",
      "builtin source x",
      "repeat 1 source x",
      "if [[ -f x ]] source x",
      "exec zsh",
    ]) {
      expect(may(line), line).toBe(true);
    }
  });
});
