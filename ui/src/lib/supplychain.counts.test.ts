/**
 * The one number in the supply-chain lane that is a fact about this repository.
 *
 * `docs/TESTING.md`'s supply-chain section and the comment above the audit steps in
 * `.github/workflows/ci.yml` both describe what the lane covers, and both name the size
 * of the dependency graph to do it: "over the 611 crates in `Cargo.lock`", "is anything
 * in the 611 crates under it now known to be dangerous". Nobody re-derives a number in
 * prose, so both said 596 for as long as it took the graph to grow by fifteen — and the
 * sitting that found it was there for a different reason entirely. RUSTSEC-2026-0258 had
 * turned the lane red, and the two pages that were supposed to explain what the lane
 * reports were describing a graph that had not existed for months.
 *
 * That is the whole case for this file. `Cargo.lock` changes only when somebody in this
 * repository changes it, the count is one `grep -c` away, and the two prose sites are the
 * only readers a person actually has: `cargo audit`'s own output scrolls past in a CI log
 * nobody opens on a green run. A count that drifts is worse than no count, because it
 * reads as a measurement.
 *
 * What it deliberately does not check. The database size (1217 advisories on the day this
 * was written) and the warning totals that follow from it move without any commit here —
 * asserting those would produce a lane that goes red when an advisory is *fixed*, which
 * is the shape of a test people delete. `ci.supplychain.test.ts` next to this one draws
 * the same line for the same reason and states it in its own header: whether the three
 * checks *pass* is decided by running them, not here.
 *
 * Nor does it claim the count matches what `cargo audit` prints. It did on 2026-08-20 —
 * 611 `[[package]]` stanzas, "Scanning Cargo.lock for vulnerabilities (611 crate
 * dependencies)" — but confirming that needs the tool and the network, so the equality is
 * recorded in docs/TESTING.md rather than asserted here.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");
const LOCK = join(REPO, "Cargo.lock");

/**
 * The two pages that state the count, repository-relative so a failure names a path that
 * can be opened without translating it.
 */
const PAGES = ["docs/TESTING.md", ".github/workflows/ci.yml"];

/**
 * Packages in `Cargo.lock`.
 *
 * `[[package]]` anchored at the start of a line is the array-of-tables header cargo
 * writes, one per resolved package, and it cannot appear anywhere else in the file: every
 * other line in a lock entry is `key = value`. The workspace's own crates are included,
 * which is deliberate rather than overlooked — `cargo audit` counts them too, and the two
 * numbers agreeing is what lets the prose say "the 611 crates in `Cargo.lock`" about the
 * thing the auditor scanned.
 */
function lockedPackages(): number {
  return readFileSync(LOCK, "utf8").split("\n").filter((line) => line === "[[package]]").length;
}

/**
 * Every crate count written in `text`, in the order it appears.
 *
 * Digits followed by the word `crates`, which is the form both pages use. Written-out
 * numbers are left alone on purpose: "Ten gtk-rs GTK3 binding crates" and "the ten crates
 * in `crates/`" are counts of a named set rather than of the graph, they do not move when
 * the graph does, and pulling them in would make this test fail for the wrong reason. Two
 * digits minimum, so a "3 crates" in some future sentence about a subset is a false
 * negative rather than a false positive — the graph has been in the hundreds since before
 * either page was written, and a missed sentence is a gap while a wrong failure is noise
 * that gets the test deleted.
 */
function statedCounts(text: string): number[] {
  return [...text.matchAll(/\b(\d{2,5}) crates\b/g)].map((m) => Number(m[1]));
}

/** Which pages disagree with `locked`, and what each of them says instead. */
function stale(locked: number, pages: { file: string; text: string }[]): string[] {
  return pages.flatMap(({ file, text }) => {
    const stated = statedCounts(text);
    if (stated.length === 0) {
      return [
        `${file} states no crate count at all. It described the size of the graph the ` +
          `supply-chain lane covers, and now describes nothing; write "${locked} crates".`,
      ];
    }
    return stated
      .filter((n) => n !== locked)
      .map(
        (n) =>
          `${file} says ${n} crates. Cargo.lock holds ${locked}. Write ${locked} — the ` +
            `number is what the lane was measured over, and a stale one reads as a ` +
            `measurement rather than as a guess.`,
      );
  });
}

describe("the crate count the supply-chain pages state", () => {
  it("the_crate_count_both_supply_chain_pages_state_is_the_one_in_the_lockfile", () => {
    const locked = lockedPackages();
    const pages = PAGES.map((file) => ({ file, text: readFileSync(join(REPO, file), "utf8") }));

    expect(
      stale(locked, pages).join("\n"),
      "A page describing the supply-chain lane names a graph size that Cargo.lock no " +
        "longer has. Re-run the lane, then write what it reported.",
    ).toEqual("");
  });

  it("a_stale_count_is_named_with_the_page_it_is_on_and_the_number_that_replaces_it", () => {
    // The assertion above is satisfied by finding nothing, and would be just as satisfied
    // by a `statedCounts` that stopped matching or a `stale` that stopped comparing. So
    // the checker is run against text that is known wrong, written inline because a
    // committed fixture describing a fake dependency graph is a second thing to keep true.
    const report = stale(611, [
      { file: "docs/FAKE.md", text: "over the 596 crates in `Cargo.lock`, against a database" },
      { file: ".github/workflows/fake.yml", text: "# the 611 crates under it now known to be" },
      { file: "docs/SILENT.md", text: "Ten gtk-rs GTK3 binding crates, all unmaintained." },
    ]);

    // Two findings, not three and not one: the wrong number, and the page that stopped
    // stating one. The correct page contributes nothing, and neither does the written-out
    // "Ten" — which is the specific false positive that would make this test unusable.
    expect(report).toHaveLength(2);
    expect(report[0]).toContain("docs/FAKE.md says 596 crates");
    expect(report[0]).toContain("Cargo.lock holds 611");
    expect(report[1]).toContain("docs/SILENT.md states no crate count at all");
    expect(report[1]).toContain('write "611 crates"');
  });

  it("a_lockfile_the_scan_could_not_read_cannot_report_a_clean_count", () => {
    // `lockedPackages` returning 0 on a wrong path or a renamed file would make the
    // assertion above fail rather than pass, which is the right direction — but it would
    // fail with "says 611, lock holds 0", which sends the reader to the prose instead of
    // to the scan. This is the floor that names the real cause first.
    const locked = lockedPackages();

    // A floor rather than the exact count: adding a dependency is ordinary work and must
    // not fail here. No plausible edit takes this workspace below a hundred packages —
    // tokio and Tauri alone are past it — so a scan that has stopped seeing stanzas is
    // caught long before it reports zero.
    expect(locked, `${LOCK} yielded ${locked} packages, so the scan is reading the wrong file`)
      .toBeGreaterThan(100);

    // And that what was read is this workspace's lock rather than some other one.
    const text = readFileSync(LOCK, "utf8");
    expect(text).toContain('name = "tervin-app"');
    expect(text).toContain('name = "terminal-core"');
  });
});
