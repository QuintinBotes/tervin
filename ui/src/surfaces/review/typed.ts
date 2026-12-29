/**
 * What a person typed in Review and has neither sent nor let go (#1016), for as long as the window
 * lives. Outside the views, which unmount on a look at another file, branch or surface, and each
 * under what it is about, so it is never drawn as being about something else.
 */

import { create } from "zustand";
import type { Run } from "./lineedit";

type About = "lines" | "pulls";

interface Typed {
  /** By project, checkout and file. `blob` is the file it was typed for. */
  lines: Record<string, Run & { blob: string }>;
  /** By repository and branch; an absent part is still the host's own start. */
  pulls: Record<string, { title?: string; body?: string }>;
}

export const useTyped = create<Typed>(() => ({ lines: {}, pulls: {} }));

export function keep<K extends About>(about: K, at: string, what: Typed[K][string]) {
  useTyped.setState((s) => ({ [about]: { ...s[about], [at]: what } }));
}

export function letGo(about: About, at: string) {
  useTyped.setState((s) => ({ [about]: Object.fromEntries(Object.entries(s[about]).filter(([key]) => key !== at)) }));
}
