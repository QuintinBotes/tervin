# Plan: the first catalogue's repository, and its checks (#961)

Slice 10 of `specs/058-extensions/spec.md`. The owner runs the catalogue and holds its key offline (27 December). This
prepares the folder `catalogue/`, which the owner copies into a new public repository. Nothing here makes that
repository, makes a key anybody would use, or publishes anything.

## Who could do what

| Somebody who | could try to | and is stopped by |
|---|---|---|
| opens a pull request | run their code on a runner beside a secret | `pull_request`, no secrets, a read-only token, nothing submitted in a shell line, and a check that reads files and starts none |
| opens a pull request | change the workflow, so that their own check is green | nothing in the check. **A green check is help for the author and not the gate.** The gate is the same command on the owner's Mac before signing, from the owner's own Tervin |
| opens a pull request | take over an id, a publisher's name or a look-alike of one | the record `given`, inside the signed list |
| takes over an author's account | publish a new version | seven days between the first signing that names it and the one that lists it; both times are in a signed list |
| takes over the catalogue's GitHub account | publish a list | the key, which GitHub never has |

## One command, and why there has to be one

`tervin extension catalogue <folder>` checks. With `--write <fingerprint>` it also writes the next `index.json`.

The digest, the fetch that starts nothing, the path and size rules, the manifest, the list's own shape and the
signature are Rust already, about 1500 lines that were reviewed for the reader. A second spelling of them in a script
would be the one that disagrees with what people's Tervins accept. What is new is the policy: about 300 lines beside
those checks. It is one verb of `tervin extension`, not an IPC command. It opens no database, needs no running Tervin and
never touches a private key: `ssh-keygen` signs, typed by the owner.

It connects as Install from a catalogue does, through `extension_git::fetch`, to the address an entry names, and to
GitHub's API for the repository's number. `SECURITY.md`'s row says so.

## What is in the repository

```text
index.json  index.json.sig     what Tervin reads; written by the command, signed by the owner
entries/<id>.json              one file for each extension; a pull request changes one
revoked.json                   what is revoked, and why; written by the owner by hand
README.md  OWNER.md            the rules; the owner's steps
.github/                       the check and the pull request's form
```

**Why entries are files and `index.json` is written from them.** The signature is over `index.json`. If a pull request
changed it, every merge would leave people with a list whose signature does not hold until the owner signs again, and
two pull requests would conflict. With one file each, `main` always has a signed list that works.

`index.json` has two fields the shipped reader ignores, which #957 left room for:

- `waiting`: entries that were checked, each with the time the list that first named it was written.
- `given`: every id that ever was in `waiting` or `entries`, with GitHub's numbers for the account and the repository, and
  the version and digest that were last listed.
  Rows are only added. So an id that was removed belongs to its first repository for good, and nobody else gets it.

Both are inside what is signed, so no pull request, no commit date and no GitHub setting can move them.

## The checks, for each entry that is not as it was signed

1. Shape: `Entry::check`, the reader's own, plus the file's name, a repository number, and a name in plain ASCII.
2. The id: the same account and repository number as `given` has for it; one GitHub account for each publisher. By number,
   because a name can be given up and taken by somebody else.
3. Not close to another publisher's id or name: capitals, punctuation, 0/o, 1/i/l, and one letter more, less, other or swapped.
4. Not revoked, and a higher version than the last one listed where the files changed, also after a removal.
5. The files at the commit: `extension_git::fetch` (paths, links, submodules, number of files, size, manifest and every
   file Tervin parses) and `listed` (digest, id and version).
6. GitHub's number for the repository is the one in the entry. Not known is a refusal.

Then the whole list goes through the reader's own `parse` and its size limit. If it is too much, nothing new is taken and
the removals and revocations are still written. An entry that fails is left as it was signed,
and the rest is written, so nobody's broken entry can hold up a revocation.

## Seven days

A version whose files are not the listed ones goes to `waiting` at one signing and to `entries` at the first signing at least
seven days later, when it is fetched and checked again. Any change to the entry starts the seven days again.
`--at-once <id>` is the owner's exception. A revocation and a removal never wait.

## Not done

No repository, no key, no published list. The workflow cannot be run here. An entry has no `asks`: the shipped reader has no
such field, so the command prints what the manifest asks for, read from the files. Repositories are on github.com only,
because only GitHub gives them a number Tervin can ask for.
