import type { VariableSet } from "./api";
import { defaultPaneFields, newPaneCwd, useWorkspace } from "./store";

/**
 * A new tab whose shell is started with `set`, where New terminal would have opened it.
 *
 * The pane is given the set's id and never a value: the host reads those as it starts the shell.
 */
export function openWithVariables(set: Pick<VariableSet, "id" | "name">): void {
  const state = useWorkspace.getState();
  const profile = defaultPaneFields(state);
  // Before the tab, which would be the focused one with no pane to take a directory from.
  const cwd = newPaneCwd(state, "tab");
  state.addTab();
  state.addPane({
    ...profile,
    id: crypto.randomUUID(),
    title: set.name,
    cwd,
    fallbackCwd: profile.cwd === cwd ? undefined : state.environment?.project_root,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    variableSet: set.id,
  });
  state.setSurface("terminal");
}
