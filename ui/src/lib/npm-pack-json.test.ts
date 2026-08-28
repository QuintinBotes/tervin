/**
 * What `npm pack --json` prints, and the two shapes it prints it in.
 *
 * **This exists because the v1.1.0 release failed on it.** `scripts/build-npm-packages.mjs`
 * read the output with `raw.indexOf("[")` and destructured an array. That is one of the two
 * shapes npm uses: packing a single package, some versions emit an array holding one result
 * and others emit the bare object. The machine this was written on prints the array; the
 * runner that cut v1.1.0 printed the object, so the scan found the bracket of the inner
 * `files` list, parsed that array happily, and died on the comma after it —
 * `SyntaxError: Unexpected non-whitespace character after JSON at position 362`, pointing at
 * a line of npm's output rather than at the assumption underneath it.
 *
 * Nothing exercised the parse. `ci.supplychain.test.ts` checks that the release workflow
 * runs this script and that the packages it writes carry no install hooks, which is why the
 * defect reached a tag: the script was known to be wired in and unknown to be right.
 */
import { describe, expect, it } from "vitest";

// The module guards its own `main()` behind an argv check so importing it does not run the
// build; see the bottom of the script.
import { packResult } from "../../../scripts/build-npm-packages.mjs";

/** The fields the caller reads, in the nesting npm actually produces. */
const RESULT = {
  id: "tervin-darwin-arm64@1.1.0",
  name: "tervin-darwin-arm64",
  version: "1.1.0",
  filename: "tervin-darwin-arm64-1.1.0.tgz",
  files: [{ path: "bin/tervin", size: 16194224, mode: 493 }],
};

describe("reading npm pack --json", () => {
  it("an_array_of_one_result_is_read_which_is_what_this_machine_prints", () => {
    expect(packResult(JSON.stringify([RESULT]))?.filename).toBe(RESULT.filename);
  });

  it("a_bare_object_is_read", () => {
    expect(packResult(JSON.stringify(RESULT))?.filename).toBe(RESULT.filename);
  });

  it("a_map_keyed_by_package_name_is_read_which_is_what_the_release_runner_prints", () => {
    // **The shape that failed two releases**, copied from the v1.1.1 job's own output:
    //
    //     { "tervin-darwin-arm64": { "id": …, "filename": …, "files": [ … ] } }
    //
    // The outer object carries no `filename`, so a reader that checks the document itself
    // and gives up finds nothing; and slicing from the inner `{` leaves a trailing brace
    // that will not parse. Both earlier versions failed on one of those two.
    const keyed = { [RESULT.name]: RESULT };
    expect(packResult(JSON.stringify(keyed))?.filename).toBe(RESULT.filename);
    expect(packResult(JSON.stringify(keyed, null, 2))?.filename).toBe(RESULT.filename);
  });

  it("a_map_carrying_no_result_is_not_mistaken_for_one", () => {
    // A keyed object whose value is not a pack result. Reading `Object.values` and taking
    // the first would answer with whatever was there.
    expect(packResult(JSON.stringify({ warning: { code: "ENOENT" } }))).toBeNull();
  });

  it("the_inner_files_array_is_never_mistaken_for_the_document", () => {
    // The exact failure, stated as a claim rather than as a regression note: the first
    // bracket in an object-shaped document opens `files`, and reading that as the result
    // yields an entry with a `path` and no `filename`.
    const parsed = packResult(JSON.stringify(RESULT, null, 2));
    expect(parsed?.filename).toBe(RESULT.filename);
    expect(parsed).not.toHaveProperty("path");
  });

  it("a_notice_printed_beside_the_json_does_not_stop_it_being_found", () => {
    // npm writes its file listing to stderr and this script leaves that on the terminal,
    // so stdout is normally clean. A version that puts a notice on stdout should not break
    // a release, and the brackets in one should not be mistaken for the document.
    for (const noise of ["npm warn using [legacy] peer resolution\n", "npm notice [tervin]\n"]) {
      expect(packResult(noise + JSON.stringify([RESULT]))?.filename).toBe(RESULT.filename);
      expect(packResult(noise + JSON.stringify(RESULT))?.filename).toBe(RESULT.filename);
    }
  });

  it("output_carrying_no_result_is_null_rather_than_a_confident_wrong_answer", () => {
    // The caller dies with npm's own words on null. Returning something shaped like a
    // result would publish under a filename nobody produced.
    expect(packResult("npm error code ENOENT\nnpm error nothing to pack")).toBeNull();
    expect(packResult("")).toBeNull();
    // Valid JSON, no filename: a shape that parses is not a result.
    expect(packResult('{"id":"a@1"}')).toBeNull();
    expect(packResult("[]")).toBeNull();
  });
});
