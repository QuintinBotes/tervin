/**
 * Two things ⌘E's menu says of the line already typed (#1008): what its first word is an alias for,
 * and what each of its options does.
 *
 * An option's line is the program's own `--help`, read under the switch and the rules completion
 * has (`help_parse.rs`): a name on the search path, `--help` and no other word, and only where the
 * shell offers nothing for that option. So this asks the completion question, about the line as far
 * as its last option, and runs nothing by another way. No line is made up: an option the help does
 * not settle says there is none.
 */

import { useEffect, useMemo, useState } from "react";
import * as api from "../lib/api";
import { useMasked } from "../lib/cover";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import { aliasAt, expandAlias, paneAliases } from "./TerminalPane";
import { Button } from "./ui/button";

export function AliasOffer({ paneId, line, onDone }: { paneId: string; line: string; onDone: () => void }) {
  const masked = useMasked();
  // As it was when the menu opened: the press looks again.
  const alias = useMemo(() => aliasAt(paneId, line), [paneId, line]);
  if (alias === null) return null;
  return (
    <div data-testid="alias-offer" className="flex flex-none items-center gap-2 border-b px-3 py-2 text-xs">
      <span className="flex-none text-muted-foreground">{t("aliasOffer.sentence", { name: alias.name })}</span>
      <code className="min-w-0 flex-1 truncate font-mono" title={masked(alias.expansion)}>
        {masked(alias.expansion)}
      </code>
      <Button
        variant="outline"
        size="sm"
        // The menu answers Return on its panel, for the row that is marked there.
        onKeyDown={(e) => e.key === "Enter" && e.stopPropagation()}
        onClick={() => {
          if (expandAlias(paneId, line, alias)) onDone();
          else useWorkspace.getState().pushNotice(t("aliasOffer.gone"));
        }}
      >
        {t("aliasOffer.type")}
      </Button>
    </div>
  );
}

/** Up to its last option, of the part of the line with nothing in it that a shell reads otherwise. */
export function asFarAsItsOptions(line: string): string | null {
  const plain = /^(?:\s*[^\s'"\\$`|&;<>()*?[\]{}~#!^]+(?=\s|$))*/.exec(line)![0];
  const words = plain.split(/(\s+)/);
  const end = words.indexOf("--");
  const own = end === -1 ? words : words.slice(0, end);
  const last = own.reduce((at, word, i) => (i > 0 && /^-./.test(word) ? i : at), -1);
  return last === -1 ? null : own.slice(0, last + 1).join("");
}

type Read = { kind: "off" } | { kind: "read"; answer: api.ShellCompletions } | { kind: "failed" };

/** `answer` is what the shell said of the whole line, or null until it has. */
export function OptionLines({
  paneId,
  line,
  cwd,
  answer,
}: {
  paneId: string;
  line: string;
  cwd: string | null;
  answer: api.ShellCompletions | null;
}) {
  const masked = useMasked();
  const asked = asFarAsItsOptions(line);
  const [read, setRead] = useState<Read | null>(null);
  // One question where the line ends in an option: the menu's own. Otherwise its answer is nothing to
  // this one, and coming in must not ask, and run the program, a second time.
  const same = asked === line;
  const menus = same ? answer : null;

  useEffect(() => {
    if (asked === null) return;
    let cancelled = false;
    const find = async (): Promise<Read | null> => {
      // Asked first so that a shell is not started for an answer the switch forbids. The host
      // reads the switch again.
      if ((await api.settingsGet(api.HELP_PARSING_KEY)) !== "true") return { kind: "off" };
      if (same) return menus && { kind: "read", answer: menus };
      return { kind: "read", answer: await api.shellComplete(asked, cwd, false) };
    };
    find()
      .catch((): Read => ({ kind: "failed" }))
      .then((found) => !cancelled && setRead(found));
    return () => {
      cancelled = true;
    };
  }, [asked, same, cwd, menus]);

  if (asked === null || read === null) return null;
  const options = read.kind === "read" ? read.answer.options : [];
  const program = read.kind === "read" ? read.answer.help_program : null;
  // The host looks in the names a new shell has. One given in this pane since is only here, and only
  // zsh says them. The hook leaves out a function whose name begins with `_`.
  const names = paneAliases(paneId);
  const name = asked.trim().split(/\s/)[0]!;
  const renamed = names.has(name) || name.startsWith("_");
  const typed = asked.split(/\s+/).filter((word) => /^-./.test(word));
  return (
    <div
      data-testid="option-lines"
      role="group"
      aria-label={t("optionHelp.name")}
      className="flex max-h-[18vh] min-w-0 flex-none flex-col gap-1 overflow-auto border-b px-3 py-2 text-xs"
    >
      {options.map(({ option, help: said }, i) => ({ option, help: renamed ? null : said, i })).map(({ option, help, i }) => (
        <div key={i} data-testid="option-line" className="flex min-w-0 items-baseline gap-2">
          <code className="min-w-[11rem] flex-none font-mono text-foreground">{masked(option)}</code>
          <span className={help === null ? "text-muted-foreground" : "min-w-0 flex-1 truncate"} title={help ?? undefined}>
            {help ?? t("optionHelp.none")}
          </span>
        </div>
      ))}
      <span className="text-muted-foreground">
        {options.length > 0 && program !== null
          ? `${t("optionHelp.source", { program })}${names.size === 0 ? ` ${t("optionHelp.unsaid")}` : ""}`
          : t("optionHelp.noneFor", { options: masked(typed.join(" ")) })}
        {read.kind === "off" && ` ${t("optionHelp.off")}`}
        {read.kind === "read" && program === null && ` ${t("optionHelp.notRun")}`}
        {/\s-\S/.test(line.slice(asked.length)) && ` ${t("optionHelp.rest")}`}
      </span>
    </div>
  );
}
