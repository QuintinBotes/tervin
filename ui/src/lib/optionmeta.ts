/**
 * Which Option keys act as Meta, Ghostty's `macos-option-as-alt`.
 *
 * xterm has one switch, `macOptionIsMeta`, and cannot tell the two Option keys apart: a
 * keydown for `a` says Alt is held, not which Alt. So the side is tracked here from the
 * Option keys' own events, and the pane sets xterm's switch before each keydown reaches it.
 * `both` is what Tervin always did; `left` keeps the right Option for typing the characters
 * a layout puts there (`@`, `€`, `|` on many European layouts), which is why iTerm2 and
 * Ghostty offer it.
 */

export type OptionAsMeta = "both" | "left" | "right" | "none";

export const OPTION_AS_META: readonly OptionAsMeta[] = ["both", "left", "right", "none"];

/** The Option keys held right now, as the last key events reported them. */
export interface OptionHeld {
  left: boolean;
  right: boolean;
}

/** Fold one key event into which Option keys are held. */
export function trackOption(
  held: OptionHeld,
  event: Pick<KeyboardEvent, "type" | "code" | "altKey">,
): void {
  const down = event.type === "keydown";
  if (event.code === "AltLeft") held.left = down;
  else if (event.code === "AltRight") held.right = down;
  // A release that happened while another window had focus never arrives; a key with no
  // Alt held is the first moment that is known.
  else if (!event.altKey) held.left = held.right = false;
}

/** Whether this keydown's Option should be Meta, for xterm's `macOptionIsMeta`. */
export function optionIsMeta(setting: OptionAsMeta, held: OptionHeld): boolean {
  switch (setting) {
    case "both":
      return true;
    case "none":
      return false;
    case "left":
      return held.left;
    case "right":
      return held.right;
  }
}
