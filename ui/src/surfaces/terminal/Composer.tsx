/**
 * The composer under the well: two rows, two explicit routes, and one primary button.
 *
 * JSX and nothing else. The route, the label on the button, the sentence above it and
 * every refusal come from `useComposer()`.
 *
 * **Two rows, and the second is a band.** `Tervin.dc.html:254-261` draws the whole
 * composer as 64px and one row — a text input and a send button — where ours was four
 * rows and about two hundred. The gap is not drift: the design's composer is a message
 * box and ours is a launcher, and an agent profile, a model and a share toggle are what
 * start a Thread in a product that actually starts them. Matching 64px by deleting those
 * would be deleting capability to match a picture. So the shape is the prompt at its
 * three-line floor, and everything else in one band under it with the primary at the far
 * end. What the band cannot hold — a sentence — takes a line of its own, and only when
 * there is a sentence: a permanently reserved empty row is the thing this replaced.
 *
 * **The text entry is a `<textarea>` and that is the one raw control this surface keeps.**
 * Glow's `Field` is a single-line `<input>`, and a prompt is routinely a paragraph: the
 * composer opens at three lines and grows to twenty-four. Everything around the box is
 * composed from the library. `docs/COMPONENTS.md` records the exception beside this entry.
 *
 * **The route pair is always on screen with the box.** The design's own rule and
 * `docs/UNIVERSAL-INPUT.md`'s: a destination that has to be found is a destination
 * somebody sends to without reading. It reads *after* the box now rather than before it,
 * which is the order the press happens in — write, see where it goes, send — and it is
 * still one tab stop from the box in either direction.
 */

import { Button } from "../../design/glow/Button";
import { Chip } from "../../design/glow/Chip";
import { Pill } from "../../design/glow/Pill";
import { Segmented } from "../../design/glow/Segmented";
import { Select } from "../../design/glow/Select";
import { Toggle } from "../../design/glow/Toggle";
import { PathComplete } from "../../components/PathComplete";
import { useComposer } from "./useComposer";
import "./terminal.css";

export function Composer() {
  const composer = useComposer();

  return (
    <div
      className="col"
      data-testid="composer"
      style={{
        flex: "none",
        gap: "var(--sp-2)",
        padding: "var(--sp-2)",
        borderTop: "1px solid var(--tervin-line)",
        background: "var(--tervin-panel)",
      }}
    >
      {/* Row one: the prompt. */}
      <div style={{ position: "relative" }}>
        {/* Above the box so it never covers what is being typed. */}
        {composer.pathQuery && (
          <div
            style={{
              position: "absolute",
              bottom: "calc(100% + var(--sp-2))",
              left: 0,
              right: 0,
              zIndex: 40,
            }}
          >
            <PathComplete
              query={composer.pathQuery.query}
              relativeTo={composer.relativeTo}
              selected={composer.pathSelected}
              onCount={composer.onPathCount}
              onAccept={composer.onPathAccept}
            />
          </div>
        )}

        <textarea
          ref={composer.inputRef}
          value={composer.prompt}
          rows={composer.rows}
          aria-label={composer.label}
          data-testid="composer-box"
          placeholder={composer.placeholder}
          style={{ width: "100%", resize: "vertical", fontFamily: "inherit" }}
          onChange={(event) =>
            composer.onPrompt(event.target.value, event.target.selectionStart ?? 0)
          }
          onClick={(event) =>
            composer.onCaret(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)
          }
          onBlur={composer.onBlur}
          onKeyDown={(event) => {
            const answer = composer.onKey({
              key: event.key,
              shift: event.shiftKey,
              ctrl: event.ctrlKey,
              alt: event.altKey,
              meta: event.metaKey,
            });
            // Unhandled keys reach the platform untouched: swallowing them is how an
            // emulation breaks IME, dead keys and accessibility.
            if (answer === null) return;
            event.preventDefault();
            if (answer !== "picker-accept") return;
            // Accepting a completion, not sending the prompt. The row is pressed rather
            // than the path read out of it, so the picker stays the one place that knows
            // what it is offering.
            document
              .querySelectorAll<HTMLElement>('[role="option"]')
              [composer.pathSelected]?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
          }}
        />
      </div>

      {/* Row two: the band. Every control the composer has, vertically centred, with the
          primary at the far end — `Tervin.dc.html:254`'s own arrangement, minus the
          prototype's icon-only send. `terminal.css` carries the geometry and the one rule
          that lets a sentence out of the row onto a line of its own. */}
      <div className="composer-band" data-testid="composer-band">
        <span role="group" aria-label={composer.routeLabel} data-testid="composer-route">
          <Segmented
            options={composer.routeOptions}
            value={composer.route}
            onChange={composer.onRoute}
            size="chip"
          />
        </span>

        {/* The picker where there is something to pick, and the absence in its place where
            there is not. A chooser over an empty list is the silent disabled control the
            design system rejects, and the sentence is the honest form of the same fact. */}
        {composer.hasProfiles && (
          <span data-testid="composer-profile" style={{ minWidth: 0 }}>
            <Select
              label={composer.profileLabel}
              groups={composer.profileGroups}
              value={composer.profileValue}
              onChange={composer.onProfile}
              placeholder={composer.profileLabel}
              title={composer.profileWhy}
              size="chip"
            />
          </span>
        )}
        {composer.profileAbsence !== null && (
          <span className="meta" data-testid="composer-profile-absence">
            {composer.profileAbsence}
          </span>
        )}
        {/* The runtime the chosen profile runs on. The picker's face draws the name alone,
            so this is the half of the old profile line that was not already on screen. */}
        {composer.profileRuntime !== null && (
          <span className="mono meta" data-testid="composer-profile-runtime">
            {composer.profileRuntime}
          </span>
        )}

        {/* Only where the adapter offers models *and* the running runtime lets one be
            chosen. Where it reported that it cannot, the reason takes the control's place:
            that is the capability model doing the job it exists for, rather than a picker
            whose choice the next Thread would silently ignore. */}
        {composer.hasModels && composer.modelUnsupported === null && (
          <span data-testid="composer-model" title={composer.modelWhy} style={{ minWidth: 0 }}>
            <Select
              label={composer.modelLabel}
              groups={composer.modelGroups}
              value={composer.modelValue}
              onChange={composer.onModel}
              placeholder={composer.modelPlaceholder}
              size="chip"
            />
          </span>
        )}
        {composer.modelUnsupported !== null && (
          <span
            className="meta selectable composer-reason"
            data-testid="composer-model-unsupported"
          >
            {composer.modelUnsupported}
          </span>
        )}

        {/* The switch and the words it has none of its own, kept in one wrapper so a band
            that reflows never separates them. */}
        <span
          className="row composer-share"
          style={{ gap: "var(--dc-2)" }}
          title={composer.shareWhy}
        >
          <Toggle
            on={composer.shareWorktree}
            onChange={composer.onShareWorktree}
            label={composer.shareLabel}
          />
          <span className="meta">{composer.shareLabel}</span>
        </span>

        {/* An element rather than `margin-left: auto` on the button, because the pill
            beside it travels with it and is not always drawn: the rule would otherwise
            have to move between two elements depending on which of them came first. */}
        <span className="composer-band-gap" aria-hidden="true" />

        {/* The one live element on an idle composer is absent: this pill is drawn only
            while the runtime says a turn is in flight, which is what the Stop beside it
            is about. */}
        {composer.primary.stops && <Pill state="running" label="turn in flight" register="machine" />}
        <Button
          // `stops` and not the label: the label is localised, so a string comparison
          // would have left the button primary-coloured while it stopped a turn in any
          // other locale. The condition itself stays `useComposer`'s — a Stop is offered
          // only where the runtime declares `interrupt: supported`, which R9 keeps.
          variant={composer.primary.stops ? "danger" : "primary"}
          // The band's rung rather than the form's, which is the design's own 32px send
          // (`Tervin.dc.html:260`) and is what keeps the tallest thing in this row four
          // pixels from the 28px controls beside it instead of eight. The word stays: an
          // icon-only primary is the silent control the design system rejects, and this
          // label is a claim about what the press does.
          size="inline"
          testId="composer-send"
          onClick={composer.primary.onPress}
          // The reason and the refusal move together, because the union that carries
          // them is what stops a disabled control going quiet: a `disabled` with no
          // sentence does not typecheck, and a refusal Tervin cannot explain is drawn as
          // an enabled button that does nothing.
          {...(composer.primary.reason !== null
            ? { disabled: true as const, disabledReason: composer.primary.reason }
            : { disabled: composer.primary.disabled as false })}
        >
          {composer.primary.label}
        </Button>
      </div>

      {/* Under the band, and each drawn only where it has something to say. A row that is
          always there and usually empty is the reserved space this composition removed;
          a sentence that only exists in a tooltip is the other way of losing it. */}

      {/* What will leave the machine with this prompt, before it does. `attachmentsFor`
          sends every staged item with the next send, and a staging area the reader cannot
          see is the honesty rule's last clause failing one step back: they are not code
          paths that send what nobody attached, but they are attachments nobody was shown.
          Each is removable, because a list that can only be added to accumulates. */}
      {composer.attachmentsLead && (
        <div className="col" data-testid="composer-attachments" style={{ gap: "var(--sp-1)" }}>
          <span className="meta">{composer.attachmentsLead}</span>
          <div className="row" style={{ gap: "var(--dc-2)", flexWrap: "wrap" }}>
            {composer.attachments.map((attachment) => (
              <span key={attachment.key} className="row" style={{ gap: "var(--sp-1)" }}>
                {/* `key` and not a filter: an attachment is a label in machine
                    vocabulary rather than something to press, and the chip type is what
                    keeps it out of the tab order. The control beside it is the removal. */}
                <Chip kind="key" label={attachment.label} />
                <Button
                  variant="ghost"
                  size="band"
                  testId="composer-attachment-remove"
                  label={`${attachment.remove} ${attachment.label}`}
                  onClick={attachment.onRemove}
                >
                  {attachment.remove}
                </Button>
              </span>
            ))}
            <Button
              variant="ghost"
              size="band"
              testId="composer-attachments-clear"
              onClick={composer.onAttachmentsClear}
            >
              {composer.attachmentsClear}
            </Button>
          </div>
        </div>
      )}

      {/* The refusal is shown beside the control it applies to, before the control is
          reached. A disabled button on its own is a silent no. */}
      {composer.note && (
        <div className="meta tone-amber" data-testid="composer-turn-limit">
          {composer.note}
        </div>
      )}

      {composer.heldLine && (
        <div className="col" data-testid="composer-queue" style={{ gap: "var(--sp-1)" }}>
          {/* Not "queued by the agent". The runtime has never been told these exist, which
              is exactly why each one can still be cancelled. */}
          <div className="meta">{composer.heldLine}</div>
          {composer.held.map((entry) => (
            <div key={entry.id} className="row" style={{ gap: "var(--dc-2)" }}>
              <span
                className="truncate grow"
                data-testid="composer-queued-prompt"
                title={entry.why ?? undefined}
              >
                {entry.text}
              </span>
              {entry.attachments > 0 && (
                <span className="chip chip-teal" data-testid="composer-queued-attachments">
                  {entry.attachmentsLabel}
                </span>
              )}
              <Button
                variant="ghost"
                size="band"
                testId="composer-queued-cancel"
                title={entry.cancelWhy}
                onClick={entry.onCancel}
              >
                {entry.cancel}
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Where this send lands, said before it is pressed rather than after it has
          written. Its own line under the band because the band centres and elides, and a
          path with its end cut off is the half that says which of two checkouts this is.
          It is also what explains the switch above it: the clause about a copy of the
          directory is the isolation toggle's own consequence, stated where the path it
          applies to is named in full. */}
      {composer.destination && (
        <div
          className="meta selectable"
          data-testid="composer-destination"
          style={{ wordBreak: "break-word" }}
        >
          {composer.destination}
        </div>
      )}

      {composer.routeNote && (
        <div className="meta" data-testid="composer-route-note">
          {composer.routeNote}
        </div>
      )}
    </div>
  );
}
