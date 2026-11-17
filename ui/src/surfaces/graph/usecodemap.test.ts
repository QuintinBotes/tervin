/**
 * @vitest-environment jsdom
 *
 * The Code view's way into a package (spec 053 T011), at the hook: pressing a node lists its
 * directory through `fs_list_dir`, the command the file explorer already uses, one level and
 * no deeper. No command is added for it, and nothing is read before the press.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { resetWorkspace } from "../../app.harness";
import { useWorkspace } from "../../lib/store";
import { useCodeMap } from "./useCodeMap";

const ROOT = "/Users/q/Projects/tervin";

function entry(dir: string, name: string, isDir: boolean): api.DirEntry {
  return { name, path: `${dir}/${name}`, is_dir: isDir, hidden: false, ignored: false, symlink: false };
}

const CRATES: api.CodeMap = {
  source: "cargo",
  root: ROOT,
  read_at: "2026-11-16T10:42:13Z",
  origin: { program: "/usr/local/bin/cargo", file: null, version: null, built_at_commit: null, modified_at: null },
  nodes: [
    { id: "agent-runtime", name: "agent-runtime", dir: "crates/agent-runtime", kind: "crate", external_dependencies: 0, dev_dependencies: [] },
  ],
  edges: [],
  file_pairs: [],
  cannot_tell: "Cargo knows crates, not modules",
  not_drawn: {},
  truncated: null,
  outside: [],
  notes: [],
};

beforeEach(() => {
  resetWorkspace();
  useWorkspace.setState({
    environment: { project_root: ROOT, notices: [] } as unknown as api.ShellEnvironment,
    codeMaps: { cargo: CRATES },
    codeMapShown: "cargo",
  });
});

afterEach(() => vi.restoreAllMocks());

it("opening_a_package_lists_its_directory_one_level_at_a_time_through_the_existing_command", async () => {
  const crate = `${ROOT}/crates/agent-runtime`;
  const listDir = vi.spyOn(api, "fsListDir").mockImplementation(async (path) => {
    if (path === crate) return [entry(crate, "src", true), entry(crate, "Cargo.toml", false)];
    if (path === `${crate}/src`) return [entry(`${crate}/src`, "lib.rs", false)];
    return [entry(ROOT, "Cargo.toml", false)];
  });
  const { result } = renderHook(() => useCodeMap(Infinity));
  await waitFor(() => expect(listDir).toHaveBeenCalledWith(ROOT));
  // The root listing is the one read opening does; the crate's directory is not read yet.
  expect(listDir).toHaveBeenCalledTimes(1);

  act(() => result.current.onNodeClick("agent-runtime"));
  await waitFor(() => expect(result.current.nodes.map((node) => node.name)).toEqual(["src", "Cargo.toml"]));
  expect(listDir).toHaveBeenLastCalledWith(crate);
  // One level: `src` is a node and was not opened.
  expect(listDir).toHaveBeenCalledTimes(2);

  act(() => result.current.onNodeClick(`${crate}/src`));
  await waitFor(() => expect(result.current.nodes.map((node) => node.name)).toEqual(["lib.rs"]));
  expect(listDir).toHaveBeenLastCalledWith(`${crate}/src`);
  expect(listDir).toHaveBeenCalledTimes(3);

  // A file is not a way in: pressing it lists nothing.
  act(() => result.current.onNodeClick(`${crate}/src/lib.rs`));
  expect(listDir).toHaveBeenCalledTimes(3);
});
