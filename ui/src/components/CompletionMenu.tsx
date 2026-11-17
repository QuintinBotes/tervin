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
 * ## Not on Tab, and the menu is not the reason
 *
 * `keymap.ts` records the decision three times over: Tab belongs to the shell, whose
 * completion is better than anything Tervin would write for arbitrary commands. This
 * opens on ⌘E and Tab keeps working exactly as it did.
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

import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, errorCode, useWorkspace, type CompletionSubject } from "../lib/store";
import { t } from "../lib/strings";
import { paneWriteRefusal, writeToPane } from "./TerminalPane";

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

export function CompletionMenu({ subject }: { subject: CompletionSubject }) {
  const setCompletionMenu = useWorkspace((s) => s.setCompletionMenu);
  const [answer, setAnswer] = useState<Answer>({ kind: "asking" });
  const [selected, setSelected] = useState(0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const selectedRef = useRef<HTMLButtonElement | null>(null);

  const line = subject.line;
  // A line with nothing on it is not asked about. zsh answers it with every command on
  // `PATH`, which is several thousand rows and half a second spent producing them, and
  // "what commands exist" is not the question ⌘E was pressed to ask.
  const askable = line !== null && line.trim() !== "";

  // The panel takes the keyboard rather than a filter box, because there is nothing to
  // type into: the query is the command line the user already typed. Without this the
  // arrows would reach whatever had focus before the overlay opened.
  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    // The same condition `askable` names, written out so the compiler can see the
    // narrowing: `line` is `string | null` and a boolean computed elsewhere does not
    // carry that.
    if (line === null || line.trim() === "") return;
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
  }, [line, subject.cwd]);

  // Keeps the highlighted row on screen when the list is longer than the panel. Guarded
  // for the one environment without it rather than for a browser: jsdom implements no
  // `scrollIntoView` at all.
  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [selected]);

  const candidates = answer.kind === "answered" ? answer.result.candidates : [];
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
    if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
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
      style={{ position: "fixed", inset: 0, zIndex: 160 }}
    >
      <div
        ref={panelRef}
        // Focusable so the panel can hold the keyboard — the arrows and Return are
        // answered here, not on the rows, which are drawn rather than focused. It writes
        // no `outline: none` of its own any more: `base.css`'s `[tabindex="-1"]` rule
        // owns that decision for every focus holder in the product, so this panel and
        // the approval sheet's scrim now answer it the same way. The mark for where the
        // keyboard is inside the panel is the selected row's fill and its accent edge,
        // which is on the row Return would act on rather than around all of them.
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className="overlay-surface col"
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
        style={{
          position: "absolute",
          left: "50%",
          transform: "translateX(-50%)",
          // Above the status rail and the hint bar, near where a prompt usually sits.
          bottom: "14vh",
          width: "min(680px, 94vw)",
          maxHeight: "56vh",
        }}
      >
        {/* The redesign's overlay header. The glyph is `❯` — the prompt the line beside
            it is sitting at — and it is `aria-hidden` because read aloud it is the name
            of a punctuation character rather than a fact about the menu. */}
        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-3) var(--sp-4)",
            gap: "var(--sp-4)",
            borderBottom: "1px solid var(--tervin-hairline)",
            alignItems: "baseline",
          }}
        >
          <span
            aria-hidden="true"
            className="mono"
            style={{ flex: "none", color: "var(--tervin-accent)", fontSize: "var(--text-body)" }}
          >
            ❯
          </span>
          <span
            className="mono truncate grow"
            data-testid="completion-line"
            style={{ fontSize: "var(--text-title)", color: "var(--tervin-ink)" }}
          >
            {line ?? ""}
          </span>
          {answer.kind === "asking" && askable && (
            // Said rather than left blank: the shell takes a fifth of a second at best
            // and two thirds of one for `git checkout `, which is long enough for an
            // empty panel to read as a broken one.
            <span className="meta">Asking your shell…</span>
          )}
          {candidates.length > 0 && (
            <span className="meta tabular" data-testid="completion-count">
              {candidates.length}
            </span>
          )}
          {/*
            What the host said about this shell, as the host said it. The reference build
            draws the word "Supported" here in green and always; this draws whichever of
            the four levels came back, and only once an answer has arrived — a badge
            painted while the question is still out would be a capability claimed on
            configuration, which is the one thing the honesty rule names outright.

            Green for `supported` alone, because in this design green means *observed
            working*, and here it has been: these candidates are the observation. The
            other three are muted, and `partial` and `unsupported` carry the host's own
            note or reason as the tooltip rather than a sentence written here — the type
            makes both fields mandatory precisely so there is one to show.
          */}
          {answer.kind === "answered" && (
            <span
              className="label"
              data-testid="completion-support"
              title={
                answer.result.support.level === "partial"
                  ? answer.result.support.note
                  : answer.result.support.level === "unsupported"
                    ? answer.result.support.reason
                    : undefined
              }
              style={{
                flex: "none",
                color:
                  answer.result.support.level === "supported"
                    ? "var(--tervin-green)"
                    : "var(--tervin-muted)",
              }}
            >
              {answer.result.support.level}
            </span>
          )}
        </div>

        {/* Who answered, directly under the line they answered about — the redesign's
            place for it, and it moved here from the footer because it is the menu's one
            claim about where these rows came from rather than a hint about the keyboard.
            The sentence itself is unchanged and still branches: see below. */}
        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-3) var(--sp-4)",
            borderBottom: "1px solid var(--tervin-hairline)",
          }}
        >
          {/* Two different claims, and which one is true depends on where the
              candidates came from. Crediting the shell for flags that were read out of
              a program Tervin executed would be the exact substitution `help_program`
              exists to prevent, and the footer would stop naming the one program that
              ran. Either way the lookup writes nothing to the pane, which is all the
              last clause claims. */}
          <span className="meta grow" data-testid="completion-source" style={{ textWrap: "pretty" }}>
            {ranHelp ? (
              // "Nothing came back from your shell", not "your shell had nothing": for a
              // shell Tervin has no driver for, the shell was never asked, and the two
              // are not the same fact about the user's setup.
              <>
                No completions came from your shell, so Tervin ran{" "}
                <code className="mono">{ranHelp} --help</code> and read its flags. You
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

        {askable && line !== null && <CommandInspector line={line} cwd={subject.cwd} />}

        <div className="grow" style={{ overflow: "auto", minHeight: 0 }}>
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
                  // `.palette-row`, the redesign's one picker row: the fill alone marks
                  // the selection, with no rule between rows and no 2px accent edge. The
                  // argument is at the rule in `base.css` and it is the same control
                  // here — a block of candidates read down, with exactly one current and
                  // hover moving it, so the mark is the whole row and a border has
                  // nothing left to add.
                  className="palette-row"
                  style={{ alignItems: "baseline" }}
                >
                  <span
                    className="mono"
                    style={{
                      // The value is what is being read and chosen, so it takes the
                      // body size rather than the metadata one the description gets.
                      fontSize: "var(--text-body)",
                      color: "var(--tervin-ink)",
                      // Wide enough for a long flag, and fixed so the descriptions line
                      // up into a column that can be read down.
                      minWidth: 180,
                      flex: "none",
                    }}
                  >
                    {candidate.value}
                  </span>
                  <span className="meta truncate grow" title={candidate.description ?? ""}>
                    {candidate.description ?? ""}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="empty" data-testid="completion-empty">
              <EmptyReason subject={subject} answer={answer} />
            </div>
          )}
        </div>

        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-2) var(--sp-3)",
            borderTop: "1px solid var(--tervin-line)",
            gap: "var(--sp-2)",
          }}
        >
          {/* What accepting one does, which is the redesign's footer and the picker
              invariant said as an outcome rather than as a rule. The keys stay with it
              because this is the only row left that is about the keyboard, and a menu
              whose arrows are undocumented is a list somebody scrolls with a mouse. The
              second half is `writeToPane`'s rule: the characters are typed and nothing is
              sent with them, and what the person's own key bindings then do with typed
              text is theirs, which Tervin neither reads nor overrides. */}
          <span className="meta grow" style={{ textWrap: "pretty" }}>
            ↑↓ to move, ↵ to insert. Accepting one types the missing characters at the
            prompt. No Return is sent with them; your shell&rsquo;s key bindings apply.
          </span>
          <button className="btn btn-xs" data-testid="completion-close" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The width of the key column in a fact list.
 *
 * The same value `ProjectInstructions` uses, deliberately rather than a number chosen
 * for this strip: `20-design-pass.md` 20.9 has to pin one width across every fact list
 * in the app, and a fourth already-drifted variant makes that a harder job than a third.
 */
const FACT_KEY_WIDTH = "11rem";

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
      className="col"
      style={{
        flex: "none",
        gap: "var(--sp-1)",
        padding: "var(--sp-2) var(--sp-3)",
        borderBottom: "1px solid var(--tervin-line)",
        // Four rows and the sentence under them, against the panel's own 56vh. A
        // pipeline can be a dozen commands long, and a strip that grew with it would
        // push the candidates — which is what the panel was opened for — off the
        // bottom of it.
        maxHeight: "22vh",
        overflow: "auto",
      }}
    >
      <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
        <span className="label">Tervin Rules</span>
        {parse && (
          <span className="meta tabular grow" data-testid="inspector-count">
            {parse.commands.length === 1 ? "1 command" : `${parse.commands.length} commands`}
          </span>
        )}
        {parse && parse.commands.length > 1 && (
          // The verdict for the line, which is not always the worst of the rows below:
          // `curl … | sh` is two low commands and one critical line, and a strip that
          // only drew rows would report the canonical installer one-liner as ordinary.
          // Drawn only for a compound line — with one command the two are the same
          // assessment, and repeating it would be a second chip saying nothing new.
          <>
            <span className="meta" data-testid="inspector-line-label">
              whole line
            </span>
            <span
              className={`chip tone-${api.riskTone(parse.line.level)}`}
              data-testid="inspector-line-tier"
              style={{ flex: "none" }}
            >
              {parse.line.level}
            </span>
          </>
        )}
      </div>

      {parse?.cross_command_reasons.map((reason) => (
        // Attributed to the line by the classifier, not by this file deciding which row
        // deserves it. Neither `curl` nor `sh` earned this sentence; the pipe did.
        <div key={reason} className="meta" data-testid="inspector-line-reason">
          {reason}
        </div>
      ))}

      {failed && (
        // Said rather than left blank. The Rust side cannot fail — it returns a value,
        // not a result — so reaching this means the call itself did not arrive, and a
        // strip that silently disappeared would read as a line with nothing to say
        // about it.
        <div className="meta">Tervin Rules could not read this line: {failed}</div>
      )}

      {parse?.expansion && (
        // The substitution, before the parse of it. Everything below describes the
        // expanded line, and a user comparing it against what is on their prompt has to
        // be told why the two differ — otherwise the strip looks like it misread them.
        <div className="row" style={{ gap: "var(--sp-2)", alignItems: "baseline" }}>
          <span className="meta" style={{ minWidth: FACT_KEY_WIDTH, flex: "none" }}>
            Alias expanded
          </span>
          <span className="mono truncate grow" data-testid="inspector-expansion">
            {parse.expansion.expanded}
          </span>
        </div>
      )}

      {parse?.caveats.map((caveat) => (
        // What the tiers were read without. An alias table Tervin could not read makes
        // every tier here a tier for the line as typed rather than the line that runs,
        // and an empty table is how that failure looks from the inside — identical to a
        // machine with no aliases. Amber because it is a limit on what is below it.
        <div key={caveat} className="meta tone-amber" data-testid="inspector-caveat">
          {caveat}
        </div>
      ))}

      {parse?.commands.length === 0 && (
        // `FOO=bar` on its own: the split finds no command in it, which is not the same
        // as finding one and rating it low.
        <div className="meta">Tervin Rules found no command to classify in this line.</div>
      )}

      {parse?.commands.map((command, i) => (
        <div
          // The raw text repeats across `sleep 1; sleep 1`, so the position is part of
          // the identity.
          key={`${command.raw}#${i}`}
          data-testid="inspector-command"
          className="row"
          style={{ gap: "var(--sp-2)", alignItems: "baseline" }}
        >
          <span
            className="mono truncate"
            data-testid="inspector-program"
            style={{ minWidth: FACT_KEY_WIDTH, flex: "none", color: "var(--tervin-ink)" }}
          >
            {command.program}
          </span>

          <span className="col grow" style={{ gap: 1, minWidth: 0 }}>
            <span className="row truncate" style={{ gap: "var(--sp-2)" }}>
              {command.env.map(([name, value]) => (
                // Shown because it is not visible as intent anywhere else:
                // `NODE_ENV=production` is the whole reason a deploy is critical rather
                // than high, and it is the one token that is not part of the command.
                <span key={name} className="mono tone-ink2" data-testid="inspector-env">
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
                // The role only picks the colour. `first` is never labelled
                // "subcommand": it is one for `git push` and a path for `rm -rf /tmp/x`,
                // and the classifier does not claim to know which.
                <span
                  key={`${argument.text}#${at}`}
                  className={
                    argument.role === "operand"
                      ? "mono tone-muted truncate"
                      : argument.role === "flag"
                        ? "mono tone-ink2"
                        : "mono"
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
              <span key={reason} className="meta" data-testid="inspector-reason">
                {reason}
              </span>
            ))}
          </span>

          <span
            // `chip tone-x` rather than `chip-x`, which is how the approval sheet draws
            // the same tier: the base chip's border is already the muted line, and only
            // the text needs to carry the level.
            className={`chip tone-${api.riskTone(command.risk.level)}`}
            data-testid="inspector-tier"
            style={{ flex: "none" }}
          >
            {command.risk.level}
          </span>
          <span className="meta" data-testid="inspector-gate" style={{ flex: "none" }}>
            {command.risk.enforceable ? "gated" : "observed"}
          </span>
        </div>
      ))}

      {parse && parse.commands.length > 0 && (
        <div className="meta" data-testid="inspector-disclosure">
          Tervin Rules gates what an agent asks to run. It does not gate this: pressing
          Return sends the line to your shell. These tiers are what the classifier reads,
          not a decision anyone has made about it.
        </div>
      )}
    </div>
  );
}

/**
 * Why there is nothing to show, in the words that name a cause rather than an absence.
 *
 * Four different states arrive here and three of them are not "the shell had nothing":
 * Tervin could not read the line, there was no line to read, or the request failed. A
 * single "No completions" would report all four as the shell's answer, which is the
 * quiet dishonesty this component's type exists to prevent.
 */
function EmptyReason({ subject, answer }: { subject: CompletionSubject; answer: Answer }) {
  if (subject.line === null) {
    return (
      <>
        Tervin cannot read this pane's command line, so there is nothing to complete.
        Shell integration is not loaded in it, which is usual for a pane opened on{" "}
        <code>ssh</code> or on a shell Tervin was told not to inject. A command spanning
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

  const support = answer.result.support;
  if (support.level === "partial" || support.level === "unsupported") {
    // The note the Rust side refused to let anyone omit, shown verbatim. It is the only
    // thing that tells a bash user on a stock macOS that nothing is registered for the
    // command rather than that the command has no flags.
    return <>{support.level === "partial" ? support.note : support.reason}</>;
  }
  return <>Your shell was asked and offered nothing for this line.</>;
}
