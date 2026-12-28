/**
 * The three things on a Thread's timeline that are worth a colour.
 *
 * A refusal, an error, a warning. Nothing else, and the "nothing else" is the load
 * bearing half: the finding this exists for is that "I'm not going to run that." was
 * drawn in the same grey as "Usage updated", and the fix for that is *not* to colour
 * more rows. A timeline where everything is coloured is one where nothing stands out,
 * which is the state it was already in — in grey.
 *
 * ## Read from the payload, never from the prose
 *
 * Every answer here comes from a structured field a runtime actually sent: the kind of
 * the event, and for a diagnostic its own `severity`. **No sentence is inspected.**
 *
 * That is a deliberate limit with a visible cost, and it is worth stating rather than
 * discovering. When an agent declines in prose — an `agent.message` reading "I'm not
 * going to run that" — this returns `null` and the row stays grey, because the only way
 * to colour it would be to guess at English, and a classifier that reads "not going to
 * run" would read "I'm not going to run the slow variant" the same way. Tervin never
 * claims a capability it does not have, and "can tell a refusal from a sentence" is one
 * it does not have. What Tervin *does* know is when an action was refused, because a
 * refusal that went through a gate arrives as `permission.denied` with an authority and
 * a reason attached — and that is the row this makes loud.
 *
 * ## The palette is not this file's to choose
 *
 * `docs/DESIGN.md` names the tones and Paper Chrome forbids colour as decoration; what
 * is allowed is severity. So each level maps to a token that already exists for exactly
 * this meaning — amber for something that needs a person, red for something that failed
 * or was blocked — and no new colour is introduced. `ui/src/design/accent.test.ts`
 * enumerates every rule that reaches for teal, and nothing here does.
 */
import type { TervinEvent } from "./api";
import { t } from "./strings";

/**
 * How loud a timeline row should be. `null` is by far the most common answer and is not
 * a gap: it is a row that reports something happening, which is most of them.
 */
export type EventSeverity = "refusal" | "error" | "warning";

/**
 * The token each level is drawn in. Existing tones; no palette is invented here.
 *
 * The redesign's (spec 048): the destructive ink for what did not happen, and the
 * foreground ink for a warning, because the old amber became ink rather than a colour
 * and the attention colour is the waiting components' alone.
 */
export const SEVERITY_TONE: Record<EventSeverity, string> = {
  // Blocked, and by something that made a decision. A refusal is the clearest case of
  // "this did not happen".
  refusal: "var(--destructive)",
  error: "var(--destructive)",
  warning: "var(--foreground)",
};

/**
 * A short word for what the level is, for a screen reader and for a test.
 *
 * Colour cannot be the only carrier: `docs/DESIGN.md`'s contrast rules are about
 * legibility and this is about a reader who has no colour at all. The row puts this in
 * `data-severity`, which is also what makes "is this row distinguishable from an
 * informational one" a question a test can ask without sampling pixels.
 */
export function severityLabel(level: EventSeverity): string {
  return level === "refusal" ? t("severity.refused") : level === "error" ? t("severity.error") : t("severity.warning");
}

/**
 * What, if anything, makes this event louder than the rows around it.
 *
 * Keyed on the event kind, with one payload field read: a diagnostic carries its own
 * severity and is the only kind whose loudness is not decided by its name.
 */
export function severityOf(event: TervinEvent): EventSeverity | null {
  const payload = event.payload as { type?: string; severity?: string };
  switch (payload.type) {
    // A gate said no. The authority and the reason travel with it, so this is the one
    // refusal Tervin can name without reading a sentence.
    case "permission.denied":
      return "refusal";

    // The Thread itself did not finish. Distinct from a command that exited non-zero,
    // which is the user's code failing and is the Block's business rather than a
    // problem with the run.
    case "thread.failed":
      return "error";

    // The only kind that carries its own level. `info` and `hint` are diagnostics a
    // tool chose to emit and are not a call for attention, so they take no tone —
    // which is what keeps a linter's advice from reading like a build failure.
    case "diagnostic.detected":
      return payload.severity === "error"
        ? "error"
        : payload.severity === "warning"
          ? "warning"
          : null;

    default:
      return null;
  }
}
