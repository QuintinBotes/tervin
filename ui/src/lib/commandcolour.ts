/**
 * The typed command line cut into programs, options, strings, paths and operators (#971).
 *
 * Pure, and a reading for colour only: nothing here decides what runs. Where the grammar goes
 * past what this reads, a word stays plain and a program has no name to look up, because a
 * wrong "does not exist" is worse than silence.
 */

export type SpanKind = "program" | "option" | "string" | "path" | "operator";

export interface CommandSpan {
  start: number;
  end: number;
  kind: SpanKind;
  /** On a program whose name can be looked up as it stands; absent on every other. */
  name?: string;
}

/** Words after which a command still follows. */
const PREFIXES = new Set(
  "if then elif else do while until ! { } time coproc fi done esac noglob nocorrect command builtin".split(" "),
);
/** Words whose own operands follow, up to the next separator. */
const HEADS = new Set("for select foreach repeat case function".split(" "));

/** A name with nothing the shell would expand. The host refuses anything else too. */
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9._+-]*$/;
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(?:\[[^\]]*\])?\+?=/;
const REDIRECT = /^(?:\d*(?:<<<|<<-?|<>|>>|>\||>&|<&|<|>)|&>>?)/;
const SEPARATOR = /^(?:&&|\|\||\|&|;;|;&|;\||[|;&()])/;

/** One past the group opened at `at`, which is a bracket; the end of the line where unclosed. */
function groupEnd(line: string, at: number): number {
  let depth = 0;
  for (let i = at; i < line.length; i++) {
    const c = line[i];
    if (c === "\\") i++;
    else if (c === "'" || c === '"' || c === "`") i = quoteEnd(line, i) - 1;
    else if (c === "(" || c === "{") depth++;
    else if ((c === ")" || c === "}") && --depth === 0) return i + 1;
  }
  return line.length;
}

/** One past the quote opened at `at`; the end of the line while it is still being typed. */
function quoteEnd(line: string, at: number): number {
  const quote = line[at];
  for (let i = at + 1; i < line.length; i++) {
    if (line[i] === "\\" && quote !== "'") i++;
    else if (line[i] === quote) return i + 1;
  }
  return line.length;
}

/** One past the word at `at`, and its quoted parts. */
function wordEnd(line: string, at: number, command: boolean): { end: number; strings: [number, number][] } {
  const strings: [number, number][] = [];
  let i = at;
  while (i < line.length) {
    const c = line[i] as string;
    if (/\s/.test(c) || /[|;&<>)]/.test(c)) break;
    if (c === "\\") i += 2;
    else if (c === "'" || c === '"') {
      const end = quoteEnd(line, i);
      strings.push([i, end]);
      i = end;
    } else if (c === "`") i = quoteEnd(line, i);
    else if (c === "$" && (line[i + 1] === "(" || line[i + 1] === "{")) i = groupEnd(line, i + 1);
    else if (c === "(") {
      // `foo()` defines a function; anywhere else a bracket is an array or a glob.
      if (command && line[i - 1] !== "=") break;
      i = groupEnd(line, i);
    } else i++;
  }
  return { end: Math.min(i, line.length), strings };
}

export function commandSpans(line: string): CommandSpan[] {
  const spans: CommandSpan[] = [];
  /** The next word is a program. */
  let command = true;
  /** The next word is what a redirection names. */
  let target = false;
  /** Inside `[[ … ]]`, where `&&` joins tests rather than commands. */
  let test = false;
  /** Past a `case`, whose patterns stand where a command would. */
  let nameable = true;
  let i = 0;
  while (i < line.length) {
    if (/\s/.test(line[i] as string)) {
      i++;
      continue;
    }
    const rest = line.slice(i);
    if (/^(?:[<>=]\(|\(\()/.test(rest)) {
      // `<(…)` and `((…))`: what is inside is not read. zsh lets a command follow the second.
      const sum = rest.startsWith("((");
      i = groupEnd(line, sum ? i : i + 1);
      command = sum && command;
      target = false;
      continue;
    }
    const redirect = REDIRECT.exec(rest)?.[0];
    const operator = redirect ?? (command || rest[0] !== "(" ? SEPARATOR.exec(rest)?.[0] : undefined);
    if (operator) {
      spans.push({ start: i, end: i + operator.length, kind: "operator" });
      i += operator.length;
      if (redirect) target = true;
      else if (!test) command = true;
      continue;
    }

    const { end, strings } = wordEnd(line, i, command && !target);
    const word = line.slice(i, end);
    if (command && !target && !test) {
      if (PREFIXES.has(word) || HEADS.has(word) || word === "[[") {
        spans.push({ start: i, end, kind: "operator" });
        if (word === "[[") test = true;
        if (word === "case") nameable = false;
        command = PREFIXES.has(word);
      } else if (ASSIGNMENT.test(word)) {
        for (const [from, to] of strings) spans.push({ start: from, end: to, kind: "string" });
      } else if (word.startsWith("-")) {
        // An option of `command` or `builtin`.
        spans.push({ start: i, end, kind: "option" });
      } else {
        const defines = /^\s*\(/.test(line.slice(end));
        const span: CommandSpan = { start: i, end, kind: "program" };
        if (nameable && !defines && PLAIN_NAME.test(word)) span.name = word;
        spans.push(span);
        command = false;
      }
    } else if (test && word === "]]") {
      spans.push({ start: i, end, kind: "operator" });
      test = false;
      command = true;
    } else {
      spans.push(...argumentSpans(word, i, end, strings, target));
    }
    target = false;
    // A lone `(` or `)` that nothing above took still has to move the reader on.
    i = Math.max(end, i + 1);
  }
  return spans;
}

function argumentSpans(
  word: string,
  start: number,
  end: number,
  strings: [number, number][],
  target: boolean,
): CommandSpan[] {
  const out: CommandSpan[] = strings.map(([from, to]) => ({ start: from, end: to, kind: "string" }));
  if (word.startsWith("-") && word.length > 1) {
    const equals = word.indexOf("=");
    const stop = Math.min(equals < 0 ? end : start + equals, strings[0]?.[0] ?? end);
    return [{ start, end: stop, kind: "option" }, ...out];
  }
  if (out.length > 0) return out;
  const path = word.includes("/") ? !word.includes("://") : /^(?:~|\.{1,2}$)/.test(word);
  if (path || (target && !/^(?:\d+|-)$/.test(word))) return [{ start, end, kind: "path" }];
  return [];
}

/** Builtins that can add, remove or reload a name, or replace the shell. */
const CHANGES_NAMES = new Set(
  (
    ". source eval exec alias unalias function functions unfunction autoload hash unhash rehash " +
    "enable disable set unset setopt unsetopt emulate zmodload trap fc r bindkey zle vared read mapfile " +
    "readarray getopts shopt compdef"
  ).split(" "),
);

/** `!` is history expansion, so what ran is not what was typed; `()` defines a function. */
const UNREADABLE = /!|\(\s*\)/;
/** `PATH` by name, or an assignment to one of the parameters zsh finds its names in. */
const NAME_TABLES =
  /\bPATH\b|::=|(?:^|[^\w-])\w*(?:path|PATH|DOTDIR|aliases|functions|commands|builtins|reswords|options)(?:\[|\+?=|:=)/;

/**
 * Whether running `line` can leave the shell knowing other names than it did.
 *
 * A program runs in a process of its own and cannot, whatever it is. A function runs in the
 * shell and can do anything, an alias is read through, and a line this cannot read counts as
 * one that can.
 */
export function mayChangeNames(
  line: string,
  aliases: Record<string, string>,
  functions: ReadonlySet<string>,
  /** Aliases already read through: one that led to nothing the first time does not later. */
  seen = new Set<string>(),
): boolean {
  if (UNREADABLE.test(line) || NAME_TABLES.test(line)) return true;
  return commandSpans(line).some((span) => {
    if (span.kind === "operator") return HEADS.has(line.slice(span.start, span.end));
    if (span.kind !== "program") return false;
    const word = line.slice(span.start, span.end);
    if (Object.hasOwn(aliases, word)) {
      const value = aliases[word] as string;
      // An alias that ends in a space has the next word read as an alias too.
      if (/\s$/.test(value) && mayChangeNames(line.slice(span.end), aliases, functions, seen)) return true;
      // `alias ls='ls -G'` names itself, and is `ls` the second time.
      if (!seen.has(word)) {
        seen.add(word);
        return mayChangeNames(value, aliases, functions, seen);
      }
    }
    if (functions.has(word) || CHANGES_NAMES.has(word)) return true;
    return span.name === undefined && !/^[A-Za-z0-9_./~+-]+$/.test(word);
  });
}
