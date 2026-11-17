/**
 * The composer under the well: two rows, two explicit routes, and one primary button.
 *
 * JSX and nothing else. The route, the label on the button, the sentence above it and
 * every refusal come from `useComposer()`.
 *
 * **Two rows, and the second is a band that holds one row.** `Tervin.dc.html:254-261`
 * draws the whole composer as 64px and one row — a text input and a send button — where
 * ours was four rows and about two hundred. The gap is not drift: the design's composer is
 * a message box and ours is a launcher, and an agent profile, a model and an isolation
 * switch are what start a Thread in a product that actually starts them. Matching 64px by
 * deleting those would be deleting capability to match a picture.
 *
 * So the shape is the prompt at its three-line floor, then the band, then the launch line.
 * **The band was photographed wrapping and the fix was arrangement rather than
 * arithmetic.** The previous pass sized this row against a 576px centre column and never
 * rendered it; measured at 1440x900 in Glow with the Threads column and the dock open the
 * column is 708 wide, the band is 696, and the items in it came to 828. Three of those
 * pixels counts were things the design solves by putting them somewhere else, and each one
 * moved rather than shrank: the isolation switch and its 142px of words are on the launch
 * line beside the sentence that states their consequence; the literal runtime id is gone
 * because the picker's own rows already carry it; and neither picker draws a 22px tile at
 * the band rung, which is `Tervin.dc.html:259`'s own chip. The row now measures 481.
 *
 * What the band still cannot hold — a sentence — takes a line of its own, and only when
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
import { RoleTile } from "../../design/glow/icons";
import { PathComplete } from "../../components/PathComplete";
import { t } from "../../lib/strings";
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
            className="col"
            style={{
              position: "absolute",
              bottom: "calc(100% + var(--sp-2))",
              left: 0,
              right: 0,
              zIndex: 40,
              gap: "var(--sp-2)",
            }}
          >
            {/* The design's mention list, `Tervin.dc.html:242-252`: a panel above the
                composer headed ADDRESS A LIVE THREAD, one row per Thread, the handle in
                mono and the role and state at the right.

                **Above the file list rather than instead of it**, because `@` means both
                things on this route: it addresses a Thread, which is ruling R2's overturned
                half, and it attaches a file, which is what `attachmentsFor` has always
                harvested out of the prompt. R2 recorded that the completer runs on both
                routes and it never has — it is agent-only and always was — so "the Terminal
                route keeps the file picker it has" cannot be met by moving it there without
                deleting file completion from the one route that has it. Both lists answer
                the one token, so typing a path empties this one and typing a name empties
                the other.

                Drawn only where it has rows. An empty panel headed *address a live Thread*
                would be a control offering something the product cannot do right now, and
                there is no sentence to draw in its place: the file list underneath is
                already saying what this `@` can still complete. */}
            {composer.mentions.length > 0 && (
              <div
                className="overlay-surface composer-mentions"
                data-testid="composer-mentions"
              >
                <div className="label composer-mention-head">{composer.mentionLead}</div>
                <div role="listbox" aria-label={t("thread.mention.label")}>
                  {composer.mentions.map((mention) => (
                    <button
                      key={mention.id}
                      role="option"
                      aria-selected={mention.selected}
                      className="palette-row composer-mention"
                      data-testid="composer-mention"
                      // The Thread's own name in full, which the handle is a capped slug
                      // of and the row has no width to draw beside the state.
                      title={mention.name}
                      // `mousedown` rather than `click`: click fires after blur, which
                      // would already have closed the picker.
                      onMouseDown={(event) => {
                        event.preventDefault();
                        mention.onAccept();
                      }}
                    >
                      {/* Ruling R5, and today this is every row: no Role can exist in this
                          product — `save_role` has test callers only and no `role_*`
                          command is registered — so `thread.role` is null throughout and
                          the row draws no tile and no role word. Not a neutral grey tile in
                          its place: that is a mark with nothing to mark, and an empty label
                          is a claim. The element is here so the row draws the role the day
                          one exists.

                          The library's 24px tile rather than the design's 18: `RoleTile` is
                          the one role tile the product has and its size is the design's own
                          figure for the Threads card. A second rung for a graphic that
                          nothing can currently draw is not worth the seventh height. */}
                      {mention.role !== null && <RoleTile role={mention.role} />}
                      <span className="mono truncate composer-mention-handle">
                        {mention.handle}
                      </span>
                      <span className="meta composer-mention-detail">{mention.detail}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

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
            // what it is offering — which is now two places, a Thread and a file, and the
            // index is across both: the Thread rows are options and they come first in the
            // DOM, so this is unchanged by the list above it existing.
            document
              .querySelectorAll<HTMLElement>('[role="option"]')
              [composer.pickerSelected]?.dispatchEvent(
                new MouseEvent("mousedown", { bubbles: true }),
              );
          }}
        />
      </div>

      {/* Row two: the band, and it is one row at the width the surface actually draws it.
          `Tervin.dc.html:254`'s own arrangement: the route at the left, the model chip at
          the right against the primary, and everything the design's prototype does not
          have to carry moved off the row rather than shrunk on it. `terminal.css` carries
          the measurement and the one rule that lets a sentence out of the row onto a line
          of its own. */}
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
            design system rejects, and the sentence is the honest form of the same fact.

            **It stays in the band, and that is a measurement rather than a preference.**
            The design has no profiles at all, so its band has no picker; ours does, and
            with the isolation switch on the line below and the runtime literal gone the
            row measures 481 of 696 at 1440 with both side columns open. Which agent runs
            this prompt is the most consequential thing the composer decides, and a choice
            that is per-launch does not belong in window chrome that governs every pane. */}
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

        {/* An element rather than `margin-left: auto` on the button, because the pill
            beside it travels with it and is not always drawn: the rule would otherwise
            have to move between two elements depending on which of them came first. */}
        <span className="composer-band-gap" aria-hidden="true" />

        {/* Only where the adapter offers models *and* the running runtime lets one be
            chosen. Where it reported that it cannot, the reason takes the control's place:
            that is the capability model doing the job it exists for, rather than a picker
            whose choice the next Thread would silently ignore.

            At the right of the band against the primary, which is where `:259` draws it —
            the model is the one launch flag a reader changes between two sends, so it sits
            where the press is rather than at the far end from it. */}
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
        {composer.modelAbsent !== null && (
          <span className="meta selectable composer-reason" data-testid="composer-model-absent">
            {composer.modelAbsent}
          </span>
        )}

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

      {/* The launch line: the isolation switch and the directory it decides, on one line
          under the band.

          **The switch used to be in the band and this is where it belongs.** It was the
          longest item in the row — a 40px `Toggle` and 142px of words — and what those
          words mean is written out in full one line down, because the directory a send
          lands in and whether the agent edits it or a copy of it is one sentence, not two
          facts in two places. The design does not have to solve this: its status strip
          carries a `Worktree` field as a *readout* of the running Thread's isolation
          (`Tervin.dc.html:638`, `activeIso`), and a readout is not a control. Until the
          strip grows the field, the control is here, beside its own consequence, and the
          band is one row.

          The whole line is drawn only where there is a destination, which is the agent
          route: on the terminal route this send fills a pane, there is no launch, and a
          switch that changes nothing about the press beside it is a silent control.

          The path is `wordBreak: break-word` and on its own element, because the band
          centres and elides and a path with its end cut off is the half that says which
          of two checkouts this is. */}
      {composer.destination && (
        <div className="composer-launch" data-testid="composer-launch">
          <span className="composer-share" title={composer.shareWhy}>
            <Toggle
              on={composer.shareWorktree}
              onChange={composer.onShareWorktree}
              label={composer.shareLabel}
            />
            {/* The switch draws no text of its own, so the words and the control are one
                wrapper: separated, it is announced as "switch, on" with nothing saying of
                what. */}
            <span className="meta">{composer.shareLabel}</span>
          </span>
          <span
            className="meta selectable grow"
            data-testid="composer-destination"
            style={{ wordBreak: "break-word" }}
          >
            {composer.destination}
          </span>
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
