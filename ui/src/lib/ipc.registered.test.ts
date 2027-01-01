/**
 * Every IPC command the UI invokes must exist on the Rust side.
 *
 * This is the test for the class of bug rather than an instance of it. `commands.rs` carried
 * `#[tauri::command]` on seventy-three functions and `generate_handler![...]` in `lib.rs`
 * listed sixty-three. The ten left out — saved commands, command history, directory jump, SSH
 * reachability and key status, and the DEC 2031 colour-scheme reply — compiled, type-checked,
 * and failed at runtime with a command-not-found error the moment anyone opened the surface.
 * `store.ts` swallowed the colour-scheme one with `.catch(() => {})`, so that one failed in
 * silence.
 *
 * The reason it was invisible is worth stating: `components/surfaces.dom.test.tsx` spies on the
 * `api` module, which is the right thing for a component test to do and also means every one of
 * those surfaces had a green test while its backend command did not exist. No test in the tree
 * crossed the boundary, so nothing noticed the boundary had a hole in it.
 *
 * Deliberately a static check. Registration is a fact about two source files, and reading them
 * catches the omission at the moment the wiring is forgotten rather than whenever someone
 * happens to open Saved Commands.
 *
 * It only sees command names written as string literals at the `invoke` call. A name assembled
 * at runtime would pass unexamined; there are none today, and adding one would be worth an
 * argument.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const LIB = new URL("./", import.meta.url).pathname;
const UI_SRC = join(LIB, "..");
const HOST_LIB_RS = join(LIB, "..", "..", "..", "crates", "tervin-app", "src", "lib.rs");

/**
 * `invoke("name")`, with or without a type argument.
 *
 * The type argument is skipped non-greedily so nested generics — `invoke<Record<string,
 * unknown>>(...)`, `invoke<[string, KeyStatus][]>(...)` — close on the right `>`.
 */
const INVOCATION = /\binvoke\s*(?:<[\s\S]*?>)?\s*\(\s*["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]/g;

/**
 * `commands::name`, `work::name`, `knowledge::name`, `connect::name` or `scf::name` inside
 * `generate_handler![ ... ]`.
 *
 * Five module names and not a general `<mod>::<name>`, because the alternation is the
 * question worth asking out loud: a sixth module of commands is a decision somebody
 * makes, and a pattern that matched any path would let one arrive unnoticed.
 * `crates/tervin-app/src/work.rs` is the second, and it holds the work model's own
 * commands for the reason its header gives; `knowledge.rs` is the third, for the same one, and
 * `connect.rs` the fourth (spec 015's connectors), and `scf.rs` the fifth (spec 042's SCF reads
 * and follows, which hold the token's one use beside the code that sends it). `work::arena`,
 * `work::judge` and `work::merge_queue` are `work`'s own children (specs 031 and 013), named before it so the longer
 * path wins. `routines.rs` holds spec 030's two, beside the refusals a save and a fire share, and
 * `lane_findings.rs` spec 026's check, beside the prompt it sends and the reader of its answer.
 * `grill.rs` holds spec 018's two, beside the reading of the message both of them draw from, and
 * `clarify.rs` spec 032's two, beside the prompt one shows and the other sends. `scf_runner.rs`
 * holds #328's eight, beside the one lease they act on, and `newer_version.rs` #928's three, beside
 * the one request the switch lets out. `secret_address.rs` holds #916's four, beside the one place
 * the value is kept, and `text_search.rs` #983's two, beside the flag one of them raises to stop the
 * other. `review_commit.rs` holds #988's six, beside what a commit and a push go past, and
 * `pull_request::branch` #1016's two, beside a Task's. #984 adds three:
 * `variable_sets.rs`, beside the one read of a secret, `saved_prompts.rs`, beside the file it keeps,
 * and `argument_choices.rs`, beside the one command it runs. `thread_export.rs` holds #987's one, beside
 * the rendering it writes. #985's are `editor.rs`, `login_item.rs`, `dock_icon.rs` and `command_file.rs`, each
 * beside the one decision it takes. `hand_over.rs` holds #979's three, beside where a pane's picture goes,
 * and `tab_templates.rs` #982's three, beside what an answer may be. `pane_move.rs` holds #980's eight, beside
 * the one table that decides whose a moving pane is. `web_links.rs` and `opened_links.rs` hold #1003's four,
 * `past_notices.rs` #1011's six, beside the list and the mutes they read, and `notice_sound.rs` its four.
 * `project_extras.rs` holds #1070's three, beside the one answer to whose switches a folder has.
 * `web_page.rs` holds #1017's one, beside what it refuses to fetch.
 * `runs_in.rs` holds #1010's one, beside what it reads and what it will not run.
 * `mcp_servers.rs` holds #1018's eleven, beside the one writer of `mcp.json`.
 * `hosts.rs` holds #1012's, and `dictation.rs` #1037's five, beside the one microphone.
 * `window_files.rs` holds #1029's one, beside what quitting and `ctl` read of it, and
 * `page_pane.rs` its four, beside the look that says a page has gone.
 * `clipboard_read.rs` holds #1025's one, beside what it hands over, and `ctl/command_line.rs` #1032's one,
 * beside the hand-over a submit uses. `browser_profile.rs` holds #1038's three, beside the
 * deleting of what they open. `remote::moving` holds #1035's three, beside the one record that
 * says where a moved agent runs, and `remote::board` #931's seven, beside the id they are scoped by.
 * `agent_questions.rs` holds #828's one, beside the answer its digest is given back to, and
 * `output_flow.rs` #1073's one, beside the count it is for.
 */
const REGISTRATION = /(?:commands|agent_questions|work::arena|work::judge|work::merge_queue|work|knowledge|connect|scf|scf_runner|review_voice|review_voice_run|reviewers|lane_findings|routines|grill|clarify|clipboard_read|dictation|newer_version|phone|secret_address|text_search|far_shell|pull_request::branch|pull_request|review_commit|variable_sets|saved_prompts|argument_choices|thread_export|editor|login_item|dock_icon|command_file|hand_over|tab_templates|pane_move|web_links|opened_links|past_notices|project_extras|notice_sound|web_page|runs_in|mcp_servers|hosts|window_files|browser_profile|page_pane|letters|assistant|remote::moving|remote::board|ctl::command_line|output_flow)::([a-z_0-9]+)/g;

/** Every shipping source file, excluding tests: a test may name a command that never ships. */
function shippingSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...shippingSources(path));
    } else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) {
      out.push(path);
    }
  }
  return out;
}

/** Command names the UI asks the host for, mapped to the files that ask. */
function invoked(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const file of shippingSources(UI_SRC)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(INVOCATION)) {
      const name = m[1]!;
      found.set(name, [...(found.get(name) ?? []), file]);
    }
  }
  return found;
}

/** Command names `generate_handler!` actually hands to Tauri. */
function registered(): Set<string> {
  const rust = readFileSync(HOST_LIB_RS, "utf8");
  const macro = rust.match(/generate_handler!\[([\s\S]*?)\]/);
  if (!macro) return new Set();
  // Group headings inside the macro are comments, not entries, and none of them happen to
  // contain `commands::` today — stripping them keeps that from becoming load-bearing.
  const body = macro[1]!.replace(/\/\/[^\n]*/g, "");
  return new Set([...body.matchAll(REGISTRATION)].map((m) => m[1]!));
}

describe("the IPC surface", () => {
  it("every_command_the_ui_invokes_is_registered", () => {
    const asked = invoked();
    const handled = registered();

    // Guards first: a regex that matches nothing would otherwise make the subset assertion
    // below trivially true and report success while checking nothing at all.
    expect(
      asked.size,
      `no invoke() calls found under ${UI_SRC} — the scan is broken`,
    ).toBeGreaterThan(0);
    expect(
      handled.size,
      `no commands:: entries found in ${HOST_LIB_RS} — the scan is broken`,
    ).toBeGreaterThan(0);

    const missing = [...asked.keys()]
      .filter((name) => !handled.has(name))
      .sort()
      .map((name) => `  ${name}  (invoked from ${[...new Set(asked.get(name))].join(", ")})`);

    expect(
      missing,
      `The UI invokes ${missing.length} command(s) that generate_handler! does not register:\n` +
        `${missing.join("\n")}\n` +
        `Each one fails at runtime with a command-not-found error. Add it to the list in ` +
        `crates/tervin-app/src/lib.rs, or stop invoking it.`,
    ).toEqual([]);
  });

  it("every_registered_command_has_something_that_calls_it", () => {
    // The other direction, and it is the one that hides. A command that is written,
    // documented, registered and never invoked compiles, passes every test in the tree,
    // and ships as a feature nobody can reach — which is exactly what happened to
    // `thread_stop` and `thread_worktrees`: the end of life for a Thread's worktree was
    // implemented, tested against real git, described in a doc comment as making
    // accumulation "visible rather than left to be discovered", and had no caller, so
    // every Thread ever started leaked a checkout and a `tervin/` branch.
    //
    // The list below is the set that is unwired *today*, verified by this scan: no
    // `invoke` in any shipping file under `ui/src` names any of them. It is written down
    // rather than tolerated so the next one fails here instead of being discovered by a
    // user, and wiring one is an edit to this list — which is the point, because the
    // question "should this be reachable?" is worth asking out loud each time.
    const UNWIRED = [
      "alias_expand",
      // `block_get` was here and is not any more: the diagnostics dock asks for it,
      // because a `BlockSummary` carries `error_count` and `warning_count` and none of
      // the diagnostics they count. Every one of those bodies was parsed, stored and
      // reachable only through this command, which nothing called.
      "block_set_tags",
      // `path_index_rebuild` was here and is not any more: the Tasks surface asks for
      // it, which is what the command's own note ("a rebuild started from Settings
      // appears in the rail exactly as the startup walk does") had been describing for a
      // control that did not exist.
      //
      // `path_index_status` left for the same kind of reason: the explorer's search reads
      // it to say how many files it searched and whether the walk was capped. A count the
      // command could always answer was the difference between "no matches" and "no
      // matches in what was reached", and only the second is true of a bounded walk.
      // `rules_add` and `rules_remove` left with spec 006: Settings adds a deny rule and
      // removes one you added, which is what their bodies now validate and record.
      "threads_list",
    ];

    const asked = invoked();
    const unreachable = [...registered()].filter((name) => !asked.has(name)).sort();

    expect(
      unreachable,
      `These registered commands have no caller in ui/src. Either wire one up, or add it ` +
        `to UNWIRED in this file with the reason it ships without a way to reach it:\n` +
        `${unreachable.filter((n) => !UNWIRED.includes(n)).join("\n")}`,
    ).toEqual(UNWIRED);
  });

  it("a_broken_scan_cannot_report_success", () => {
    // A pattern change that still matched one call would satisfy the non-empty guard above and
    // check almost nothing. These floors are well under the counts at the time of writing
    // (73 invoked, 73 registered) and are here to catch a scan that collapsed, not to freeze
    // the surface.
    expect(invoked().size).toBeGreaterThan(50);
    expect(registered().size).toBeGreaterThan(50);
  });
});
