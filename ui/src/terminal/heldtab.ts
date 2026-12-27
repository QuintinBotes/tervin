/**
 * Tab, held while the shell is asked what completes the line (#993).
 *
 * Tab belongs to the shell. With "On Tab" chosen, Tervin holds one press while it asks, and
 * either draws its menu in place of it or sends the key on as it was pressed. It is sent on for
 * every other outcome: one answer or none, an answer that cannot be typed as it stands, a
 * failure, a line that changed, and `HOLD_MS` gone by. So a Tab is never lost.
 *
 * The next key, a paste or any other text for the pane sends the held Tab first, so the shell
 * reads them in the order they were pressed, and the answer that comes after that is dropped.
 */

/**
 * The longest a Tab waits. zsh answers in 180 to 510 ms here and has been seen at two thirds of a
 * second for `git checkout `; past a second the shell's own answer is the quicker one.
 */
export const HOLD_MS = 1000;

/** Keys that send nothing by themselves, so pressing one says nothing about a held Tab. */
export const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
  "Fn",
]);

export class HeldTab {
  private held: object | null = null;
  private limit: ReturnType<typeof setTimeout> | undefined;
  /** The last key was a Tab the shell got: the one after it is the shell's too, to cycle or list. */
  private shells = false;

  constructor(
    /** Ask about the line as it stands; settles true once a menu is drawn. Null is "not asked". */
    private readonly ask: (event: KeyboardEvent) => Promise<() => boolean> | null,
    /** Send one Tab to the shell. */
    private readonly send: () => void,
  ) {}

  /** Every key event of the pane, before anything is sent for it. True where this one is held. */
  takes(event: KeyboardEvent): boolean {
    if (event.type !== "keydown" || MODIFIER_KEYS.has(event.key)) return false;
    const waiting = this.held !== null;
    this.release();
    const bare = !event.metaKey && !event.altKey && !event.shiftKey && !event.ctrlKey;
    if (event.key !== "Tab" || !bare || event.isComposing) {
      this.shells = false;
      return false;
    }
    const answer = waiting || this.shells ? null : this.ask(event);
    if (!answer) {
      this.shells = true;
      return false;
    }
    // Without it the browser moves the focus out of the terminal.
    event.preventDefault();
    const mine = {};
    this.held = mine;
    this.limit = setTimeout(() => this.release(), HOLD_MS);
    answer.then(
      (draw) => {
        if (this.held !== mine) return;
        if (draw()) this.drop();
        else this.release();
      },
      () => {
        if (this.held === mine) this.release();
      },
    );
    return true;
  }

  /** Send the held Tab to the shell now, if there is one. */
  release(): void {
    if (this.held === null) return;
    this.drop();
    this.give();
  }

  /** Send the shell a Tab of its own: the second press, with the menu open. */
  give(): void {
    this.shells = true;
    this.send();
  }

  /** Forget the held Tab, because a menu is open in place of it. */
  drop(): void {
    clearTimeout(this.limit);
    this.held = null;
  }
}
