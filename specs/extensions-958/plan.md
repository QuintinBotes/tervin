# Plan: an update is a diff you take or leave (#958)

Slice 7 of `specs/058-extensions/spec.md`, for extensions from a Git address and from a folder. It adds two IPC
commands, changes one argument of two others and adds one outbound request, all protected, so this is written before
the code and the review is of the diff.

## Does the outbound rule allow the id read?

Yes, as SECURITY.md writes it. The rule is that nothing leaves this machine that the person did not attach, and that
each place that connects is a row of the table with what it reaches and carries. The read sends the owner and the name
out of an address the person typed or installed from, on their press, to the company that address already names. It
sends nothing of a project, no sign-in and no name of Tervin's. The row of `extension_git.rs` is extended and the page
says that a github.com address is also asked about at api.github.com. No rule is widened.

## Asking

- Nothing looks for an update by itself. `extension_check` is called by one press and by nothing else.
- What was installed keeps its source under `extension.origin:<id>`: the address, the commit, **the branch or tag that
  was typed**, GitHub's number for the repository, or the folder. An install made before this slice has no branch in
  it, so the row has a field for one.
- A press names the install its row showed, so another window's newer address is never read for it.
- `check(source)` reads a source again, once, and answers with the same sheet an install has. A catalogue can later
  hand it a source of its own. Another id than the one installed is refused.
- The sheet of any install over a copy in use carries `update`, so a second install by hand is the same diff.

## What the sheet says, in order

1. Whose it is, when that changed: GitHub's number for the repository is another one, or the files come from another
   address or folder than the installed ones. Then the whole install sheet comes first and the comparison after it.
   Where a number is missing on either side it is "not known".
2. What it newly asks for, a program where there was only data, a command that changed; then the asks it no longer has.
3. The changed files, manifest and program first. Text through Git's own diff, `parse_unified_diff` and `DiffView`,
   with each character that draws nothing named. Bytes that are not text are said to be, with both SHA-256s. A changed
   executable bit is said.
4. The whole install sheet.

An ask switched off stays off, whether the update has it or not, and the sheet says so beside a new one.

## Bounds

At most 1 MiB of both sides is handed to Git, and at most 4,000 lines and 20,000 named characters are drawn. A file that does not fit is named
with both hashes and "not drawn". If Git cannot be run, every changed file is still named and nothing says there is
no difference. The diff is made by the scrubbed Git of `extension_git.rs`: no configuration of the person's, so no
setting can hide a line ending.

## Taking it

- A fetched update is what was held when the sheet was drawn: commit, digest, address and number go back, and nothing
  connects. A repository that moved in between changes nothing about what is installed. A folder that changed is refused.
- `replaces` was a yes or no. It is now the digest of the installed copy the sheet was drawn against and when
  that was agreed to, so a sheet compared with an install that is no longer there is refused.
- The old program is stopped by `replacing()` once only the disk or the database can still refuse. Nothing is started.
- A replacement that fails puts back the consent as well as the source, so the old copy stays in use.

## Going back

- What was replaced is written, out of the bytes that were agreed to and before the program is stopped, to a folder
  only its record names. One for each extension, with its version, digest and source under
  `extension.previous:<id>`, which `settings_set` refuses. A copy that was not in use is not kept.
- `extension_go_back` takes the digest the row showed, reads the kept copy, refuses if it is not that digest, and
  installs it through the one installer. The two change places. It starts nothing.
- Removing the extension deletes it.

## The repository's number

`GET https://api.github.com/repos/<owner>/<name>` for an `https://github.com/<owner>/<name>` address, after the fetch,
through the one request function `newer_version.rs` has: no proxy, redirect, retry, cookie or token, 10 seconds,
1 MiB. Only the number is kept. Anything but a number is "not known". A number once known is kept when a later read
fails, so a limit on requests does not make the next change invisible.

## Not here

Catalogues (#957), confinement (#964), a notice that an update exists, more than one kept version, a comparison with
a copy that was changed after it was agreed to.
