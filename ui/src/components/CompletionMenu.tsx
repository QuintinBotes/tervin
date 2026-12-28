/**
 * The shell's own completions, drawn by Tervin.
 *
 * Nothing here knows what `git commit -` means. The candidates come from the user's own
 * completion system — compsys under `zsh -f`, or fish's, or bash's — asked in the pane's
 * directory, and Tervin's whole contribution is to draw the answer somewhere it can be
 * read and navigated instead of dumped into the scrollback. That is also the limit of the
 * claim the footer makes: the shell's completion ran, and the command on the prompt did
 * not.
 *
 * ## On ⌘E, and on Tab only where the person chose it
 *
 * Tab belongs to the shell, whose completion is better than anything Tervin would write for
 * arbitrary commands, so this opens on ⌘E and Tab keeps working as it did. The setting of #993
 * lets a Tab open it as well. `terminal/heldtab` then asks first, so the menu arrives with its
 * answer, and Tab again closes it and goes to the shell: the shell asked here is started without
 * the person's own configuration, and theirs may know more.
 *
 * ## In a shell Tervin set up inside the pane's, that shell answers
 *
 * One in `ssh` or a container, set up with the line of #994, is asked with a key that line bound
 * (#1033). What it sends is that machine's text, line included, and the host types the choice.
 *
 * ## The field filters, and asks nothing
 *
 * What is typed here narrows the rows by the palette's own matching and never reaches the prompt
 * or the shell. It can match inside a word because every row still continues what is at the
 * prompt: the text there is not replaced, only added to.
 *
 * ## It types the completion with no Return
 *
 * Accepting writes the missing characters into the pane and stops. Same route as Saved
 * Commands, the directory picker and the palette — `writeToPane`, which is `pty_write`
 * of the text and nothing else, no newline and no paste frame — because running a command
 * because someone pressed Return in a picker is a different and more surprising thing than
 * filling one in for them.
 *
 * ## Three answers, three sentences
 *
 * A menu that could only draw rows would draw an empty box for all three of the cases
 * where there are none, and each of them has a different cause the user can act on: the
 * pane has no readable command line, the prompt is empty, or the shell was asked and had
 * nothing (`support` carries its own note for that one, which is why the type crossing
 * IPC is `ShellCompletions` and not a bare array).
 *
 * ## The strip above the candidates
 *
 * [`CommandInspector`] draws what Tervin Rules makes of the line — the commands it
 * splits into, each one's program and arguments, and the tier the classifier gives it.
 * It answers a different question from the candidates below it ("what could I type
 * next" versus "what have I already typed"), and it is here because this is the surface
 * that is open while a line is being finished.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, errorCode, useWorkspace, type CompletionSubject } from "../lib/store";
import { t } from "../lib/strings";
import { Runs } from "../design/tervin/Literal";
import { askSetUpShell } from "../terminal/farshell";
import { rank } from "./CommandPalette";
import { AliasOffer, OptionLines } from "./LineHelp";
import { giveTab, paneWriteRefusal, writeToPane } from "./TerminalPane";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";

/**
 * The word the completion replaces: everything after the last space.
 *
 * Quoting is not parsed, and that is a real limit rather than an oversight. An argument
 * written `'two words'` is split at its own space, so a candidate for it is measured
 * against `words'` rather than against the whole argument. Parsing shell quoting here
 * would be a second, worse copy of the parser the shell already ran to produce these
 * candidates; the case does not arise for the flags and subcommands this exists for, and
 * saying so beats a half-parser that is wrong in a different set of cases.
 */
export function wordBeingCompleted(line: string): string {
  const cut = line.lastIndexOf(" ");
  return cut === -1 ? line : line.slice(cut + 1);
}

/**
 * The text to send after `line` that continues its last word into `candidate`, or null
 * when the candidate does not begin with that word. It is the bytes sent and no more: what
 * the receiving line then holds is the line editor's, under the person's own key bindings.
 *
 * The missing tail, when the candidate begins with the word. Under `zsh -f` it always
 * does, because with no rc files there is no `matcher-list` and compsys matches on prefix
 * alone — but fish and bash both offer candidates that do not extend what was typed (fish
 * matches inside a word, and a bash completion function may return anything at all), and
 * appending a suffix that was never a suffix would produce `git checCheckout`.
 *
 * Those are refused rather than typed over the word, because replacing it means erasing it
 * first, and what an erase does is the receiving editor's to decide, not Tervin's. A count
 * of DELs was tried and was wrong three ways: in UTF-16 units it took the space before an
 * emoji, off the screen it counted `^A` as two, and for plain ASCII under a person's own
 * `bindkey '^?' backward-kill-word` it took the whole command before the word, with vi
 * command mode reading DEL as a cursor move besides (pane-writes reviews, rounds 1 and 2).
 * None of that is visible from here, so no DEL is written at all.
 */
export function insertionFor(line: string, candidate: string): string | null {
  const word = wordBeingCompleted(line);
  return candidate.startsWith(word) ? candidate.slice(word.length) : null;
}

/** What the backend has said so far about the line in front of us. */
type Answer =
  | { kind: "asking" }
  | { kind: "answered"; result: api.ShellCompletions }
  // The code travels with the message because one of the four describes the shell
  // rather than the attempt — see `api.COMPLETION_UNSUPPORTED` and `EmptyReason`.
  | { kind: "failed"; message: string; code: string | null };

/** No rows, and no category in context, each one object so the ranking is not run per render. */
const NONE: readonly api.ShellCompletion[] = [];
const NO_BOOST: ReadonlySet<string> = new Set();

export function CompletionMenu({ subject }: { subject: CompletionSubject }) {
  const setCompletionMenu = useWorkspace((s) => s.setCompletionMenu);
  const [answer, setAnswer] = useState<Answer>(
    subject.answer ? { kind: "answered", result: subject.answer } : { kind: "asking" },
  );
  // Another machine's programs are not this one's, so theirs are not explained by it (#1008).
  const elsewhere = useWorkspace((s) => {
    const pane = s.panes[subject.paneId];
    return Boolean(pane?.remote || pane?.tmuxCc);
  });
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const filterRef = useRef<HTMLInputElement | null>(null);
  const selectedRef = useRef<HTMLButtonElement | null>(null);

  const { far } = subject;
  // A set-up shell sends its line with the answer (#1033).
  const [line, setLine] = useState(subject.line);
  const [notes, setNotes] = useState("");
  // A line with nothing on it is not asked about. zsh answers it with every command on
  // `PATH`, which is several thousand rows and half a second spent producing them, and
  // "what commands exist" is not the question ⌘E was pressed to ask.
  const askable = far !== undefined || (line !== null && line.trim() !== "");

  // The filter takes the keyboard, or the panel where there is no line to have rows for.
  // Without this the arrows would reach whatever had focus before the overlay opened.
  useEffect(() => {
    (filterRef.current ?? panelRef.current)?.focus();
  }, []);

  useEffect(() => {
    if (!far) return;
    let cancelled = false;
    // A task later, so the development build's second run of this presses no second key.
    const press = setTimeout(() => {
      askSetUpShell(far).then(
        (said) => {
          if (cancelled) return;
          setLine(said.line);
          setNotes(said.notes);
          setAnswer({ kind: "answered", result: said.result });
        },
        (e) => !cancelled && setAnswer({ kind: "failed", message: describeError(e), code: errorCode(e) }),
      );
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(press);
    };
  }, [far]);

  useEffect(() => {
    // The same condition `askable` names, written out so the compiler can see the
    // narrowing: `line` is `string | null` and a boolean computed elsewhere does not
    // carry that.
    if (far || line === null || line.trim() === "" || subject.answer) return;
    let cancelled = false;
    api
      .shellComplete(line, subject.cwd)
      .then((result) => {
        if (cancelled) return;
        setAnswer({ kind: "answered", result });
        setSelected(0);
      })
      .catch((e) => {
        if (cancelled) return;
        setAnswer({ kind: "failed", message: describeError(e), code: errorCode(e) });
      });
    return () => {
      cancelled = true;
    };
  }, [far, line, subject.cwd, subject.answer]);

  // Keeps the highlighted row on screen when the list is longer than the panel. Guarded
  // for the one environment without it rather than for a browser: jsdom implements no
  // `scrollIntoView` at all.
  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  const offered = answer.kind === "answered" ? answer.result.candidates : NONE;
  const candidates = useMemo(
    () =>
      rank(
        offered.map((candidate) => ({
          label: candidate.value,
          category: "",
          ...(candidate.description ? { hint: candidate.description } : {}),
          candidate,
        })),
        query,
        NO_BOOST,
      ).map((row) => row.candidate),
    [offered, query],
  );
  // The program that was executed to produce this answer, when one was. Null for every
  // answer a shell gave, which is every answer unless `--help` parsing is on.
  const ranHelp = answer.kind === "answered" ? answer.result.help_program : null;

  function close() {
    setCompletionMenu(null);
  }

  function accept(candidate: api.ShellCompletion) {
    // `line` cannot be null here — there are no candidates to accept without one — and
    // the check is what tells the compiler so as well.
    if (line === null) return;
    // A candidate can be one that does not extend the word, which would need the word
    // erased, and it is a name the shell found or a program's `--help` text, which can hold
    // a line break or another byte that would act as a key. The menu stays open over either
    // refusal so it does not look like a completion that landed.
    const text = insertionFor(line, candidate.value);
    if (text === null) {
      useWorkspace.getState().pushNotice(t("app.notice.completionDoesNotExtend"));
      return;
    }
    if (far) {
      // The host types it, only at the prompt it was offered for.
      api.farShellFill(far.backendId, text).then(close, (e) =>
        useWorkspace.getState().pushNotice(describeError(e)),
      );
      return;
    }
    const wrote = writeToPane(subject.paneId, text);
    if (wrote !== "written") {
      useWorkspace
        .getState()
        .pushNotice(paneWriteRefusal(wrote, t("app.notice.noShellForText")));
      return;
    }
    close();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    // Return and the arrows are the input method's while it is composing.
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab" && subject.answer && !e.shiftKey) {
      e.preventDefault();
      close();
      giveTab(subject.paneId);
    } else if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
      e.preventDefault();
      setSelected((i) => Math.min(i + 1, Math.max(0, candidates.length - 1)));
    } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
      e.preventDefault();
      setSelected((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const candidate = candidates[selected];
      if (candidate) accept(candidate);
    } else if (e.key === "Escape") {
      // Reached only when `overlay.close` has been unbound. With the default binding the
      // window handler answers Escape first and closes this through `runAction`; a user
      // who cleared that binding would otherwise have a menu with no keyboard way out.
      e.preventDefault();
      close();
    }
  }

  return (
    <div
      // A transparent layer rather than a scrim. The line being completed is on the
      // terminal directly behind this, and dimming it would hide the question.
      onMouseDown={close}
      className="fixed inset-0 z-[160]"
    >
      <div
        ref={panelRef}
        // Focusable so the panel can hold the keyboard — the arrows and Return are
        // answered here, not on the rows, which are drawn rather than focused. The mark
        // for where the keyboard is inside the panel is the selected row's fill, which is
        // on the row Return would act on rather than around all of them.
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className="tv absolute bottom-[14vh] left-1/2 flex max-h-[56vh] w-[min(680px,94vw)] -translate-x-1/2 flex-col overflow-hidden rounded-xl bg-popover text-sm text-popover-foreground ring-1 ring-foreground/10 outline-none"
        data-testid="completion-menu"
        // A name on a `div` with no role is dropped: the accessible-name algorithm has
        // nothing to attach it to, so the panel announced as nothing while carrying a
        // label that said what it was. `group` is what it is — a panel holding the line
        // at the prompt, the shell's answer about it, and the list of candidates — and
        // it deliberately is not `dialog`: this is anchored to the prompt rather than
        // laid over the window, and it does not hold the keyboard away from everything
        // else the way `aria-modal` claims.
        role="group"
        aria-label="Shell completions"
      >
        {/* The redesign's overlay header. The glyph is `❯` — the prompt the line beside
            it is sitting at — and it is `aria-hidden` because read aloud it is the name
            of a punctuation character rather than a fact about the menu. */}
        <div className="flex flex-none items-baseline gap-3 border-b px-4 py-3">
          <span aria-hidden="true" className="flex-none font-mono text-sm text-primary">
            ❯
          </span>
          <span
            className="min-w-0 flex-1 overflow-hidden font-mono text-[15px] text-ellipsis whitespace-nowrap text-foreground"
            data-testid="completion-line"
          >
            <Runs text={line ?? ""} />
          </span>
          {answer.kind === "asking" && askable && (
            // Said rather than left blank: the shell takes a fifth of a second at best
            // and two thirds of one for `git checkout `, which is long enough for an
            // empty panel to read as a broken one.
            <span className="text-xs text-muted-foreground">
              {far ? t("farshell.asking", { command: far.command }) : "Asking your shell…"}
            </span>
          )}
          {offered.length > 0 && (
            <span className="text-xs text-muted-foreground tabular-nums" data-testid="completion-count">
              {query.trim() ? `${candidates.length} of ${offered.length}` : offered.length}
            </span>
          )}
          {/*
            What the host said about this shell, as the host said it, and only once an
            answer has arrived — a badge painted while the question is still out would be
            a capability claimed on configuration, which is the one thing the honesty rule
            names outright.

            Success colour for `supported` alone, because here it has been observed
            working: these candidates are the observation. The other three are muted, and
            `partial` and `unsupported` carry the host's own note or reason as the tooltip
            rather than a sentence written here — the type makes both fields mandatory
            precisely so there is one to show. The word is the statement; the colour only
            agrees with it.
          */}
          {answer.kind === "answered" && (
            <span
              className={
                answer.result.support.level === "supported"
                  ? "flex-none text-xs font-medium text-success"
                  : "flex-none text-xs font-medium text-muted-foreground"
              }
              data-testid="completion-support"
              title={
                answer.result.support.level === "partial"
                  ? answer.result.support.note
                  : answer.result.support.level === "unsupported"
                    ? answer.result.support.reason
                    : undefined
              }
            >
              {answer.result.support.level}
            </span>
          )}
        </div>

        {/* Who answered, directly under the line they answered about — the redesign's
            place for it, and it moved here from the footer because it is the menu's one
            claim about where these rows came from rather than a hint about the keyboard.
            The sentence itself is unchanged and still branches: see below. */}
        <div className="flex flex-none items-center border-b px-4 py-3">
          {/* Two different claims, and which one is true depends on where the
              candidates came from. Crediting the shell for flags that were read out of
              a program Tervin executed would be the exact substitution `help_program`
              exists to prevent, and the footer would stop naming the one program that
              ran. Either way the lookup writes nothing to the pane, which is all the
              last clause claims. */}
          <span className="min-w-0 flex-1 text-xs text-muted-foreground text-pretty" data-testid="completion-source">
            {far ? (
              answer.kind === "answered" && (
                <>
                  <Runs text={t("farshell.completes", { command: far.command })} /> {notes}
                </>
              )
            ) : ranHelp ? (
              // "Nothing came back from your shell", not "your shell had nothing": for a
              // shell Tervin has no driver for, the shell was never asked, and the two
              // are not the same fact about the user's setup.
              <>
                No completions came from your shell, so Tervin ran{" "}
                <code className="font-mono">{ranHelp} --help</code> and read its flags. You
                turned that on in Settings. Asking sent nothing to the prompt.
              </>
            ) : (
              <>
                Your own shell's completion answered, in this pane's directory; asking
                sent nothing to the prompt. Tervin ships no completion specs.
              </>
            )}
          </span>
        </div>

        {askable && (
          <input
            ref={filterRef}
            data-testid="completion-filter"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelected(0);
            }}
            placeholder={t("completionMenu.filter")}
            aria-label={t("completionMenu.filter")}
            spellCheck={false}
            autoComplete="off"
            className="flex-none border-b bg-transparent px-4 py-2 font-mono text-sm text-foreground outline-hidden placeholder:text-muted-foreground"
          />
        )}

        {/* This Mac's aliases, Rules and help say nothing of a line on that machine. */}
        {!far && askable && line !== null && <AliasOffer paneId={subject.paneId} line={line} onDone={close} />}
        {!far && askable && line !== null && <CommandInspector line={line} cwd={subject.cwd} />}
        {/* Not with a Tab's menu, whose question runs no program whatever Settings says. */}
        {!far && askable && line !== null && !subject.answer && !elsewhere && (
          <OptionLines
            paneId={subject.paneId}
            line={line}
            cwd={subject.cwd}
            answer={answer.kind === "answered" ? answer.result : null}
          />
        )}

        <div className="min-h-0 flex-1 overflow-auto p-1.5">
          {candidates.length > 0 ? (
            <div role="listbox" aria-label="Shell completions">
              {candidates.map((candidate, i) => (
                <button
                  key={`${candidate.value}#${i}`}
                  ref={i === selected ? selectedRef : undefined}
                  role="option"
                  aria-selected={i === selected}
                  data-testid="completion-candidate"
                  // `mousedown` rather than `click`: click fires after blur, and the
                  // layer behind this one closes the menu on mousedown.
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    accept(candidate);
                  }}
                  onMouseEnter={() => setSelected(i)}
                  // The fill alone marks the selection, with no rule between rows and no
                  // edge: a block of candidates read down, with exactly one current and
                  // hover moving it, so the mark is the whole row.
                  className="flex min-h-8 w-full items-baseline gap-2 rounded-md px-2 py-1 text-left text-sm text-muted-foreground aria-selected:bg-accent aria-selected:text-foreground"
                >
                  {/* The value is what is being read and chosen, so it takes the body size
                      rather than the metadata one the description gets. Wide enough for a
                      long flag, and fixed so the descriptions line up into a column that
                      can be read down. */}
                  <span className="min-w-[180px] flex-none font-mono text-sm text-foreground">
                    <Runs text={candidate.value} />
                  </span>
                  <span
                    className="min-w-0 flex-1 overflow-hidden text-xs text-ellipsis whitespace-nowrap text-muted-foreground"
                    title={candidate.description ?? ""}
                  >
                    {candidate.description ?? ""}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div data-slot="empty" className="max-w-[62ch] p-4 text-sm text-muted-foreground" data-testid="completion-empty">
              <EmptyReason subject={subject} answer={answer} />
            </div>
          )}
        </div>

        <div className="flex flex-none items-center gap-2 border-t px-3 py-2">
          {/* What accepting one does, which is the redesign's footer and the picker
              invariant said as an outcome rather than as a rule. The keys stay with it
              because this is the only row left that is about the keyboard, and a menu
              whose arrows are undocumented is a list somebody scrolls with a mouse. The
              second half is `writeToPane`'s rule: the characters are typed and nothing is
              sent with them, and what the person's own key bindings then do with typed
              text is theirs, which Tervin neither reads nor overrides. */}
          <span className="min-w-0 flex-1 text-xs text-muted-foreground text-pretty">
            ↑↓ to move, ↵ to insert. Accepting one types the missing characters at the
            prompt. No Return is sent with them; your shell&rsquo;s key bindings apply.
            {subject.answer && ` ${t("completionMenu.tab")}`}
          </span>
          <Button variant="outline" size="sm" data-testid="completion-close" onClick={close}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * What Tervin Rules makes of the line, drawn above the candidates.
 *
 * ## It shows the classifier's parse, and holds none of its own
 *
 * Every word in this strip — the split into commands, each program, its arguments in
 * the order they were typed, its tier — arrives from `command_inspect`, which calls the
 * same `rules_engine::classify` path that judges an agent's tool calls. There is no
 * parser in this file and there must not be one: a second one would agree on `git push`
 * and disagree on `git commit -m 'fix; really'`, and the disagreement would surface as a
 * strip confidently describing a line as two commands while the classifier saw one.
 *
 * That extends to what is *not* rearranged. The arguments are drawn in one pass over one
 * ordered list, because grouping them by kind writes a command line the user never typed
 * — and the pair it splits, `--context prod-cluster`, is usually the reason the line is
 * critical at all.
 *
 * ## Three things a per-command row cannot say
 *
 * The tier of the line is not always the worst of the rows: `curl … | sh` is two low
 * commands and one critical line, so `cross_command_reasons` carries what the pipe is
 * that neither half is. `caveats` carries what the tiers were read *without* — an alias
 * table Tervin could not read, or a zsh global alias it declines to apply. Both arrive
 * attributed from Rust rather than worked out here.
 *
 * ## The tiers are observations, and the copy says so
 *
 * Tervin gates what an agent asks to run; it gates nothing a user types into their own
 * shell, because those bytes go to a pty and the shell runs them. `command_inspect`
 * marks every assessment it returns `enforceable: false` for exactly that reason, and
 * the word below is read off that field rather than written in as a constant — a
 * literal "observed" would keep reading correctly right up until the day it did not.
 */
function CommandInspector({ line, cwd }: { line: string; cwd: string | null }) {
  const [parse, setParse] = useState<api.CommandInspection | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .commandInspect(line, cwd)
      .then((result) => {
        if (cancelled) return;
        setParse(result);
        setFailed(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setParse(null);
        setFailed(describeError(e));
      });
    return () => {
      cancelled = true;
    };
  }, [line, cwd]);

  // Nothing drawn until there is something to draw. The classifier answers in well
  // under a frame — it is a split and a table of rules over one line of text, with no
  // process behind it — so a placeholder would flash rather than inform.
  if (!parse && !failed) return null;

  return (
    <div
      data-testid="command-inspector"
      // Four rows and the sentence under them, against the panel's own 56vh. A pipeline
      // can be a dozen commands long, and a strip that grew with it would push the
      // candidates — which is what the panel was opened for — off the bottom of it.
      className="flex max-h-[22vh] min-w-0 flex-none flex-col gap-1 overflow-auto border-b px-3 py-2"
    >
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="text-xs font-medium text-muted-foreground">Tervin Rules</span>
        {parse && (
          <span className="min-w-0 flex-1 text-xs text-muted-foreground tabular-nums" data-testid="inspector-count">
            {parse.commands.length === 1 ? "1 command" : `${parse.commands.length} commands`}
          </span>
        )}
        {parse && (parse.commands.length > 1 || (parse.commands[0]?.risk.level ?? "low") !== parse.line.level) && (
          // The verdict for the line, which is not always the worst of the rows below:
          // `curl … | sh` is two low commands and one critical line, and a strip that
          // only drew rows would report the canonical installer one-liner as ordinary.
          // With one command the two are mostly the same assessment, and repeating it
          // would be a second chip saying nothing new. `echo |` is one that differs (#366).
          <>
            <span className="text-xs text-muted-foreground" data-testid="inspector-line-label">
              whole line
            </span>
            <Badge variant={tierVariant(parse.line.level)} data-testid="inspector-line-tier" className="flex-none">
              {parse.line.level}
            </Badge>
          </>
        )}
      </div>

      {parse?.cross_command_reasons.map((reason) => (
        // Attributed to the line by the classifier, not by this file deciding which row
        // deserves it. Neither `curl` nor `sh` earned this sentence; the pipe did.
        <div key={reason} className="text-xs text-muted-foreground" data-testid="inspector-line-reason">
          {reason}
        </div>
      ))}

      {failed && (
        // Said rather than left blank. The Rust side cannot fail — it returns a value,
        // not a result — so reaching this means the call itself did not arrive, and a
        // strip that silently disappeared would read as a line with nothing to say
        // about it.
        <div className="text-xs text-muted-foreground">Tervin Rules could not read this line: {failed}</div>
      )}

      {parse?.expansion && (
        // The substitution, before the parse of it. Everything below describes the
        // expanded line, and a user comparing it against what is on their prompt has to
        // be told why the two differ — otherwise the strip looks like it misread them.
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-[11rem] flex-none text-xs text-muted-foreground">Alias expanded</span>
          <span
            className="min-w-0 flex-1 overflow-hidden font-mono text-xs text-ellipsis whitespace-nowrap"
            data-testid="inspector-expansion"
          >
            {parse.expansion.expanded}
          </span>
        </div>
      )}

      {parse?.caveats.map((caveat) => (
        // What the tiers were read without. An alias table Tervin could not read makes
        // every tier here a tier for the line as typed rather than the line that runs,
        // and an empty table is how that failure looks from the inside — identical to a
        // machine with no aliases. Drawn in the foreground ink, with its own sentence,
        // because it is a limit on what is below it.
        <div key={caveat} className="text-xs text-foreground" data-testid="inspector-caveat">
          {caveat}
        </div>
      ))}

      {parse?.commands.length === 0 && (
        // `FOO=bar` on its own: the split finds no command in it, which is not the same
        // as finding one and rating it low.
        <div className="text-xs text-muted-foreground">Tervin Rules found no command to classify in this line.</div>
      )}

      {parse?.commands.map((command, i) => (
        <div
          // The raw text repeats across `sleep 1; sleep 1`, so the position is part of
          // the identity.
          key={`${command.raw}#${i}`}
          data-testid="inspector-command"
          className="flex min-w-0 items-baseline gap-2"
        >
          <span
            className="min-w-[11rem] flex-none overflow-hidden font-mono text-xs text-ellipsis whitespace-nowrap text-foreground"
            data-testid="inspector-program"
          >
            {command.program}
          </span>

          <span className="flex min-w-0 flex-1 flex-col gap-px">
            <span className="flex min-w-0 gap-2 overflow-hidden whitespace-nowrap">
              {command.env.map(([name, value]) => (
                // Shown because it is not shown as intent anywhere else:
                // `NODE_ENV=production` is the whole reason a deploy is critical rather
                // than high, and it is the one token that is not part of the command.
                <span key={name} className="font-mono text-xs text-foreground" data-testid="inspector-env">
                  {name}={value}
                </span>
              ))}
              {command.arguments.map((argument, at) => (
                // In the order they were typed. Drawn as flags-then-operands this row
                // reads `apply -f --context k8s/ prod-cluster` for a line that was
                // written `apply -f k8s/ --context prod-cluster`: `--context` loses the
                // value that makes it critical and `-f` gains one that is not its own.
                // A strip claiming to show the classifier's reading may not invent a
                // command line to show it in.
                //
                // The role only picks the ink. `first` is never labelled "subcommand":
                // it is one for `git push` and a path for `rm -rf /tmp/x`, and the
                // classifier does not claim to know which.
                <span
                  key={`${argument.text}#${at}`}
                  className={
                    argument.role === "operand"
                      ? "min-w-0 overflow-hidden font-mono text-xs text-ellipsis whitespace-nowrap text-muted-foreground"
                      : "font-mono text-xs text-foreground"
                  }
                  data-testid={
                    argument.role === "first"
                      ? "inspector-first-argument"
                      : `inspector-${argument.role}`
                  }
                >
                  {argument.text}
                </span>
              ))}
            </span>
            {command.risk.reasons.map((reason) => (
              // The classifier's own sentence, verbatim. Summarising it here would be
              // this file forming an opinion about a command, which is the one thing it
              // is not allowed to do.
              <span key={reason} className="text-xs text-muted-foreground" data-testid="inspector-reason">
                {reason}
              </span>
            ))}
          </span>

          <Badge variant={tierVariant(command.risk.level)} data-testid="inspector-tier" className="flex-none">
            {command.risk.level}
          </Badge>
          <span className="flex-none text-xs text-muted-foreground" data-testid="inspector-gate">
            {command.risk.enforceable ? "gated" : "observed"}
          </span>
        </div>
      ))}

      {parse && parse.commands.length > 0 && (
        <div className="text-xs text-muted-foreground" data-testid="inspector-disclosure">
          Tervin Rules gates what an agent asks to run. It does not gate this: pressing
          Return sends the line to your shell. These tiers are what the classifier reads,
          not a decision anyone has made about it.
        </div>
      )}

      {parse?.commands.some((command) => command.program === "git" && command.risk.level === "low") && (
        // Spec 054 FR-027: what a low git command keeps is narrower than "safe", and SECURITY.md's
        // Known gaps says the rest.
        <div className="text-xs text-muted-foreground" data-testid="inspector-git-low">
          A low git command keeps remote history, your changes to tracked files and the commits its
          reflog can recover, under your git configuration. It can still overwrite ignored or
          untracked files, replace a version only staged, remove a stash entry it has applied, and
          drop commits only an operation in progress holds.
        </div>
      )}
    </div>
  );
}

/** The word carries the tier; the variant only lets a high or critical one read as such. */
function tierVariant(level: api.RiskLevel): "destructive" | "outline" {
  return level === "high" || level === "critical" ? "destructive" : "outline";
}

/**
 * Why there is nothing to show, in the words that name a cause rather than an absence.
 *
 * Five different states arrive here and four of them are not "the shell had nothing":
 * Tervin could not read the line, there was no line to read, the request failed, or the filter
 * matches none of the rows. A
 * single "No completions" would report all five as the shell's answer, which is the
 * quiet dishonesty this component's type exists to prevent.
 */
function EmptyReason({ subject, answer }: { subject: CompletionSubject; answer: Answer }) {
  const inTmux = useWorkspace((s) => Boolean(s.panes[subject.paneId]?.tmuxCc));
  if (subject.far) {
    const { command } = subject.far;
    if (answer.kind === "asking") return <Runs text={t("farshell.asking", { command })} />;
    if (answer.kind === "failed") return <>{answer.message}</>;
    const { candidates, support } = answer.result;
    if (candidates.length > 0) return <>{t("completionMenu.noMatch", { count: candidates.length })}</>;
    return <Runs text={support.level === "partial" ? support.note : ""} />;
  }
  if (inTmux) return <>Tervin does not complete in a pane that tmux runs. Its shell&apos;s own Tab does.</>;
  if (subject.line === null) {
    return (
      <>
        Tervin cannot read this pane's command line, so there is nothing to complete.
        Shell integration is not loaded in it, which is usual for a pane opened on{" "}
        <code className="font-mono">ssh</code> or on a shell Tervin was told not to inject. A command spanning
        more than one row reads the same way.
      </>
    );
  }
  if (subject.line.trim() === "") {
    return <>Nothing is typed at the prompt. Type part of a command, then press again.</>;
  }
  if (answer.kind === "asking") return <>Asking your shell…</>;
  if (answer.kind === "failed") {
    // The one failure that is not about this line. `completion_unsupported` means the
    // shell Tervin had already resolved was not there when the driver went to run it —
    // so the reason is shown verbatim, as a fact about the setup that ends by naming
    // what still completes, rather than wrapped in a sentence that blames a line
    // nothing was ever asked about. It is *not* the shell-with-no-driver case: that
    // arrives as a successful answer whose support level is `unsupported`, and the
    // branch below the failures draws it. See `api.COMPLETION_UNSUPPORTED`.
    if (answer.code === api.COMPLETION_UNSUPPORTED) return <>{answer.message}</>;
    // Not "your shell was not asked", which is true of only one of the four failures
    // that arrive here. A timeout and an unreadable reply are both shells that *were*
    // asked, and the second is one that answered — telling a user their shell was never
    // consulted when it was would send them to fix the wrong thing. What the rest have
    // in common is that Tervin has no answer, so that is what the sentence claims.
    return <>Tervin could not complete this line: {answer.message}</>;
  }

  // The shell answered, and the filter let none of it through.
  const offered = answer.result.candidates.length;
  if (offered > 0) return <>{t("completionMenu.noMatch", { count: offered })}</>;

  const support = answer.result.support;
  if (support.level === "partial" || support.level === "unsupported") {
    // The note the Rust side refused to let anyone omit, shown verbatim. It is the only
    // thing that tells a bash user on a stock macOS that nothing is registered for the
    // command rather than that the command has no flags.
    return <>{support.level === "partial" ? support.note : support.reason}</>;
  }
  return <>Your shell was asked and offered nothing for this line.</>;
}
