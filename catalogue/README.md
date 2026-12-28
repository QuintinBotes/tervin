# A catalogue of Tervin extensions

A signed list of extensions for [Tervin](https://github.com/QuintinBotes/tervin). Tervin comes with no catalogue. To
use this one, add this repository's address, with `.git` at its end, under Settings, Advanced, Extensions. Tervin then shows the
fingerprint of the key it is signed with. It has to be this one:

```text
FINGERPRINT-GOES-HERE
```

Compare it with a second place too, because whoever could change this file could change that line.

## Listed is not reviewed

**Nobody has read the code of an extension for you.** An entry says who published some files and exactly which files they
are. Checks compare the files with the entry, and a person reads the name, the purpose and what the extension asks Tervin for.
None of that says what the code does. Before an install Tervin shows you every file, and what a program may ask for.

## Add an extension, or a new version

Its files are in a public repository on github.com, at the top, with `extension.toml` among them.

1. Fork this repository. Add or change one file, `entries/<id>.json`, named after the extension's id:

   ```json
   {
     "id": "example-dev.cluster-status",
     "name": "Cluster status",
     "description": "Shows the cluster in the pane's header",
     "version": "0.3.0",
     "repository": "https://github.com/example-dev/cluster-status.git",
     "repository_id": 123456789,
     "commit": "1111111111111111111111111111111111111111",
     "sha256": "2222222222222222222222222222222222222222222222222222222222222222",
     "licence": "MIT"
   }
   ```

   - `repository_id` is `id` in the answer of `https://api.github.com/repos/<account>/<name>`.
   - `commit` is all forty characters. A branch or a tag is refused.
   - `sha256` is the line of 64 characters that `tervin extension check <folder>` prints under "SHA-256 over every name", in a
     folder with exactly the files of that commit and no `.git`.
2. In your fork, run `tervin extension catalogue .`. It fetches the commit and says what is wrong, if anything is.
3. Open a pull request with that one file in it.

`index.json` is written from these files by the owner. Do not change it.

## The rules

- **One pull request changes one entry.**
- **An id belongs to its first repository for good.** GitHub's numbers for the repository and for the account it is under
  are kept in the signed list. Another repository cannot have the id, also not after the extension is removed, and neither can
  the same repository under another account. Renaming either is no problem. If you move to another repository, take a new id.
- **A publisher is one GitHub account.** The publisher is the part of the id before the dot. The first account listed with
  it keeps it.
- **No look-alikes.** An id or a name that differs from another publisher's by capitals, punctuation, 0 for o, 1 or i for
  l is refused. So is one that differs by a single letter, where both have five or more: "Git" and "Gist" are two words.
  A name is in the letters A to Z, digits and plain punctuation.
- **Other files need a higher version** than the last one that was listed, also after that one was removed or revoked.
- **A new version waits seven days**, and so does a new extension. The first list that is written after it was merged names
  it under `waiting`, with the time. The first list that is written at least seven days later lists it, after its files are fetched and checked
  again. Any change starts the seven days again. The command that writes the list enforces this, from times inside the signed
  list. The owner signs and publishes a list when it is written, and writes it again if that has to wait. The owner can
  list one at once, for a security fix, and says why in the commit that signs it.
- **A version that harms people is revoked.** Its SHA-256 goes into the list with a reason, and Tervin turns those exact files off for
  everybody who then reads the catalogue. It does not reach people who do not read it. A revocation does not wait.
- **Removing is not revoking.** An entry that is removed is not offered any more. Who has it installed keeps it.

To report a harmful extension, open an issue. If the report itself would put people at risk, write to the owner privately first: Security, Report a vulnerability.

## What the checks do

`tervin extension catalogue` compares `entries/` with the last signed list. For every entry that is new or changed it
checks the shape, the id and name against the rules above, then fetches the commit without running anything in it, and checks every path (no links, no
submodules, nothing outside the folder), the number of files and their size, the SHA-256, the manifest against the entry, and
the repository's number with GitHub.

The same command runs on a pull request, in a job with no secrets. That run is help for you. What decides is the run on the
owner's Mac, before signing.
