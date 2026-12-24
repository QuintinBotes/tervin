import { useEffect, useRef, useState } from "react";
import { describeError } from "../../lib/store";

/** A button, and what it says before it acts where it asks first. */
export interface Press {
  label: string;
  onPress: () => void;
  confirm: { text: string; onConfirm: () => void; onCancel: () => void } | null;
}

/**
 * The presses of one git section or view: one at a time, the ones that can lose something
 * asking in place first, and each answered in the host's words. `after` runs whether the
 * press was done or refused, since a refusal means what is drawn is out of date.
 */
export function usePresses(after: () => void) {
  const [confirming, setConfirming] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const acting = useRef(false);
  // The person can choose another Task while a press runs, and what is read again is that one's.
  const latest = useRef(after);
  useEffect(() => { latest.current = after; });

  async function act(run: () => Promise<string>) {
    if (acting.current) return;
    acting.current = true;
    setBusy(true);
    setConfirming(null);
    setDone(null);
    setProblem(null);
    try {
      setDone(await run());
    } catch (e) {
      setProblem(describeError(e));
    }
    acting.current = false;
    setBusy(false);
    latest.current();
  }

  function asks(key: string, label: string, text: string, run: () => Promise<string>): Press {
    return {
      label,
      onPress: () => setConfirming(key),
      confirm: confirming !== key ? null
        : { text, onConfirm: () => { void act(run); }, onCancel: () => setConfirming(null) },
    };
  }

  return { busy, done, problem, act, asks };
}
