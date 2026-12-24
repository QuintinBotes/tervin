# Review round 1

One read-only Codex review (`gpt-6.3-astra`) of `015fc991..af043c9d`. Its verdict was **NO-GO**. It
was a static review: it ran no test. Every finding and what was done with it is below. There was no
second round, so nobody but the author has read the fixes.

Each fixed finding has its input in a test. Run against `af043c9d`, those inputs failed, except where
the table says otherwise.

## P1

| Finding | Answer |
|---|---|
| 1. Filled-in text has no bound: `B=$A$A; C=$B$B; …` doubles each time | Fixed. A line may be filled in to 4 MiB in all (`MOST_WORK`) and a word to 4 KiB. Past the first the line asks; a longer word is unknown. `a_hostile_line_is_read_in_bounded_time` has 199 doublings. Not run on the old code, which would have used up the machine's memory. |
| 2a. After the one-second wait, the fallback still calls `is_dir()` | Fixed. The fallback touches no disk. `a_disk_that_does_not_answer_leaves_the_text_to_decide` checks what it decides, not that a stalled disk is survived: no stalled disk was made. |
| 2b. `place_of` canonicalizes the folder and roots with no limit, and is now reached by lines that were allowed | Not changed. It is what every line that asks already goes through, and it is about how an approval's place is recorded, which this work was told not to touch. More lines reach it now. |
| 3. `sh -c 'cd src'; touch ../report` keeps the child's folder | Fixed. Each `( … )`, `$( … )` and `-c` script has its own folder and variables, and `eval` does not. This also ended false asks after `(cd src && cp a ../b)`. |
| 4. `sh -c 'cp input ../report > log'` is read as writing `log` | Fixed. Every text read as shell has its redirections taken out the same way, at every depth. |

## P2

| Finding | Answer |
|---|---|
| `gsed -i -e 's/a/b/' ../notes` loses the file | Fixed. |
| `cd -P out/..` is folded before the link is followed | Fixed. |
| `ln -s a /outside/other links` records only the first link | Fixed. |
| The 1,025th destination is dropped in silence | Fixed. Such a line asks and says why. |
| `touch '$HOME'` is read as the home folder | Not changed. The words reach this code with their quotes off, and it would take a second reader of quoting. It asks where it need not and never the reverse. In the plan. |
| A relative file with no folder is placed under `/` | Fixed. It keeps its rating. |
| `wget -o log URL` hides the download's own destination | Fixed. |
| `a[$1 > "/x"]` in awk is read as a write; so is any `>` when the scan gives up | Fixed, both. The fallback reads `print` and `printf` statements only. The second has no test that failed before. |
| 5. Each of several files gets its own second | Fixed. The arbiter asks once for all of them; the policy then asks once for the one shown. No test times it. |
| 6. One approval says a file is both in the project and outside it | Fixed. `a_file_a_link_takes_out_of_the_project_is_not_also_said_to_be_in_it` fails when the fix is taken out. |

## P3

| Finding | Answer |
|---|---|
| 1. The plan promises a corpus comparison the tests do not make | Fixed. `only_these_corpus_lines_begin_to_ask` reads 054's whole corpus and holds the one line that changed. It compares an agent's rating with `classify`'s, not whole policy decisions for each kind of asker. |
| 2. SECURITY.md leaves out the limit, the timeout and the outside prefix | Fixed. |
| 3. ARCHITECTURE.md says an agent is told what the person is | Fixed. |
| 4. Comments in `lib.rs`, `policy.rs` and `writes.rs` are out of date | Fixed. |
