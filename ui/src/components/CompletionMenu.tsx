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
 * ## It types rather than executes
 *
 * Accepting writes the missing characters into the pane and stops. Same route as Saved
 * Commands, the directory picker and the palette — `writeToPane`, which is `pty_write`
 * with no newline — because running a command because someone pressed Return in a picker
 * is a different and more surprising thing than filling one in for them.
 *
 * ## Three answers, three sentences
 *
 * A menu that could only draw rows would draw an empty box for all three of the cases
 * where there are none, and each of them has a different cause the user can act on: the
 * pane has no readable command line, the prompt is empty, or the shell was asked and had
 * nothing (`support` carries its own note for that one, which is why the type crossing
 * IPC is `ShellCompletions` and not a bare array).
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../lib/api";
import { describeError, errorCode, useWorkspace, type CompletionSubject } from "../lib/store";
import { writeToPane } from "./TerminalPane";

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
 * The keystrokes that turn `line` into `line` with `candidate` in place of its last word.
 *
 * Usually just the missing tail. Under `zsh -f` it is always the tail, because with no rc
 * files there is no `matcher-list` and compsys matches on prefix alone — but fish and
 * bash both offer candidates that do not extend what was typed (fish matches inside a
 * word, and a bash completion function may return anything at all). Appending a suffix
 * that was never a suffix would produce `git checCheckout`, so the word is deleted first.
 *
 * DEL rather than backspace: `\x7f` is what the terminal sends for the Backspace key and
 * what readline and ZLE both read as "erase the character behind the cursor". `\b` is
 * cursor-left, which would move over the word and then type on top of it.
 */
export function insertionFor(line: string, candidate: string): string {
  const word = wordBeingCompleted(line);
  if (candidate.startsWith(word)) return candidate.slice(word.length);
  return "\x7f".repeat(word.length) + candidate;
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
    writeToPane(subject.paneId, insertionFor(line, candidate.value));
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
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onMouseDown={(e) => e.stopPropagation()}
        className="overlay-surface col"
        data-testid="completion-menu"
        aria-label="Shell completions"
        style={{
          position: "absolute",
          left: "50%",
          transform: "translateX(-50%)",
          // Above the status rail and the hint bar, near where a prompt usually sits.
          bottom: "14vh",
          width: "min(680px, 94vw)",
          maxHeight: "56vh",
          outline: "none",
        }}
      >
        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-2) var(--sp-3)",
            gap: "var(--sp-2)",
            borderBottom: "1px solid var(--tervin-line)",
            alignItems: "baseline",
          }}
        >
          <span
            className="mono truncate grow"
            data-testid="completion-line"
            style={{ fontSize: "var(--text-body)", color: "var(--tervin-ink)" }}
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
        </div>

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
                  className="row"
                  style={{
                    width: "100%",
                    padding: "3px var(--sp-3)",
                    gap: "var(--sp-3)",
                    textAlign: "left",
                    borderRadius: 0,
                    background: i === selected ? "var(--tervin-hover)" : "transparent",
                    borderLeft:
                      i === selected
                        ? "2px solid var(--tervin-accent)"
                        : "2px solid transparent",
                  }}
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
          {/* Two different claims, and which one is true depends on where the
              candidates came from. Crediting the shell for flags that were read out of
              a program Tervin executed would be the exact substitution `help_program`
              exists to prevent — and "the command on the prompt was not run" would stop
              being true of the second case. */}
          <span className="meta grow" data-testid="completion-source">
            {ranHelp ? (
              // "Nothing came back from your shell", not "your shell had nothing": for a
              // shell Tervin has no driver for, the shell was never asked, and the two
              // are not the same fact about the user's setup.
              <>
                ↑↓ to move, ↵ to insert. No completions came from your shell for this
                line, so Tervin ran <code className="mono">{ranHelp} --help</code> and
                read its flags — you turned that on in Settings. The command on the
                prompt was not run.
              </>
            ) : (
              <>
                ↑↓ to move, ↵ to insert. Your own shell's completion answered, in this
                pane's directory; the command on the prompt was not run.
              </>
            )}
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
        Tervin cannot read this pane's command line, so there is nothing to complete. It
        reads the row the shell reported its prompt on, and this pane's shell has not
        reported one — either shell integration is not installed for it, or something
        set <code>PS1</code> after Tervin's hook appended its marker. A command spanning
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
