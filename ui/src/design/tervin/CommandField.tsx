/**
 * The box a person writes a command in, at the foot of a pane (#1032). When it is there and when it
 * may take the keyboard is `terminal/commandfield`'s to say; this draws it and reads its keys.
 *
 * A `<textarea>` and no editor, for the reasons `lib/editing.ts` gives: the platform's own caret,
 * selection, undo, input methods and VoiceOver are what "edits like text" means. Not wrapped, so
 * the line the caret is on is a line of the command.
 */

import { useId, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { Kbd } from "@/components/ui/kbd";
import { t } from "@/lib/strings";
import { controlIn, NOT_HISTORY, type CommandField as Field } from "@/terminal/commandfield";

/** Past this many lines the box scrolls, so that the output it is about stays in view. */
const MOST_LINES = 8;

const BUTTON =
  "flex flex-none items-center gap-1.5 rounded-md px-2 py-0.5 text-xs text-terminal-muted hover:text-terminal-foreground focus-visible:ring-2 focus-visible:ring-ring";

export function CommandField({
  field,
  nameId,
  active,
  hidden,
  shellKey,
  onFocus,
  onHeight,
  toShell,
  control,
  history,
  complete,
}: {
  field: Field;
  /** The element that holds the pane's name. */
  nameId: string;
  active: boolean;
  /** A full-screen program has the pane, whose last row is its own. */
  hidden: boolean;
  shellKey: ReactNode;
  onFocus: () => void;
  /** How much of the pane's foot it lies over, in pixels. */
  onHeight: (px: number) => void;
  toShell: () => void;
  /** Send the shell a Ctrl-C or a Ctrl-D, from an empty field. */
  control: (key: "c" | "d") => void;
  history: () => void;
  /** Ask what completes the line up to the caret. */
  complete: (line: string) => void;
}) {
  const view = useSyncExternalStore(field.subscribe, field.read);
  const label = useId();
  const frame = useRef<HTMLDivElement | null>(null);
  const drawn = !hidden && (view.there || view.note !== null);

  useLayoutEffect(() => {
    const el = frame.current;
    if (!drawn || !el) return;
    const measure = () => onHeight(el.offsetHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => {
      watch.disconnect();
      onHeight(0);
    };
    // `onHeight` is made anew by each render of the pane and does the same thing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn]);

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Return and the arrows are the input method's while it is composing.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const box = e.currentTarget;
    const bare = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
    const ctrl = e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    const before = box.value.slice(0, box.selectionStart);
    if (e.key === "Enter" && bare) {
      e.preventDefault();
      // A key that is held runs one command and not one at each prompt after it.
      if (!e.repeat) void field.send();
    } else if (e.key === "Enter" && (e.altKey || e.shiftKey) && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      field.insert("\n");
    } else if (e.key === "Tab" && bare) {
      e.preventDefault();
      const { line } = field;
      if (line.trim() && box.selectionStart === box.selectionEnd) complete(line);
    } else if (ctrl && e.key === "r") {
      e.preventDefault();
      history();
    } else if (e.key === "ArrowUp" && bare && !before.includes("\n") && box.selectionStart === box.selectionEnd) {
      e.preventDefault();
      history();
    } else if (ctrl && (e.key === "c" || e.key === "d")) {
      // Ctrl-D is "delete forward" to a Mac text field, which nobody means by it here.
      e.preventDefault();
      if (box.value === "") control(e.key);
      else if (e.key === "c") field.clear();
    }
  }

  const repeated = NOT_HISTORY.exec(view.text)?.[0];
  return (
    <>
      {active && (
        <span role="status" className="sr-only" data-testid="command-field-said">
          {t(view.there ? "commandField.here" : "commandField.gone")}
        </span>
      )}
      {drawn && (
        <div
          ref={frame}
          data-testid="command-field"
          className="absolute inset-x-0 bottom-0 z-[7] flex flex-col gap-1 border-t border-terminal-border bg-terminal-card px-4 py-2 text-terminal-foreground"
          // A press here is not one in the terminal behind it, but it does choose the pane.
          onMouseDown={(e) => {
            e.stopPropagation();
            onFocus();
          }}
          onContextMenu={(e) => e.stopPropagation()}
        >
          <span id={label} className="sr-only">
            {t("commandField.label")}
          </span>
          {view.there && (
            <textarea
              ref={field.attach}
              data-command-field=""
              aria-labelledby={`${label} ${nameId}`}
              aria-describedby={repeated ? `${label}-history` : undefined}
              placeholder={t("commandField.placeholder")}
              rows={Math.min(MOST_LINES, view.text.split("\n").length)}
              wrap="off"
              // Not `disabled`, which would give the keyboard away while the shell answers.
              readOnly={view.busy}
              aria-busy={view.busy}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="off"
              autoComplete="off"
              onFocus={() => {
                field.keyboardIsIn("field");
                onFocus();
              }}
              onInput={field.wrote.bind(field)}
              onSelect={field.wrote.bind(field)}
              onKeyDown={onKeyDown}
              onPaste={(e) => {
                const held = controlIn(e.clipboardData.getData("text/plain"));
                if (!held) return;
                e.preventDefault();
                field.say("commandField.refused.held", { held });
              }}
              className="w-full resize-none bg-transparent outline-none placeholder:text-terminal-muted"
              style={{ font: "inherit", lineHeight: 1.4 }}
            />
          )}
          <div className="flex min-w-0 items-start gap-3 font-sans text-xs text-terminal-muted">
            <p role="status" className="min-w-0 flex-1" data-testid="command-field-note">
              {view.busy
                ? t("commandField.sending")
                : view.note
                  ? t(view.note.key, view.note.vars)
                  : repeated && (
                      <span id={`${label}-history`}>{t("commandField.history", { what: repeated })}</span>
                    )}
            </p>
            {view.there && (
              <button type="button" className={BUTTON} onClick={toShell} data-testid="command-field-shell">
                {t("commandField.shell")} {shellKey && <Kbd>{shellKey}</Kbd>}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
