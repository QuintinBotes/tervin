# Plan: catalogues, added by address, signed and revocable (#957)

Slice 6 of `specs/058-extensions/spec.md`. It adds IPC commands and a second use of the one outbound place #954 made,
both protected, so this is written before the code and the review is of the diff.

## What a catalogue is

A public Git repository with `index.json` and `index.json.sig` at its top, on its default branch. Anything else in it is
fetched with the commit and not read. Tervin ships no address, suggests none, and reads one only on a press.

```json
{
  "format": 0,
  "number": 12,
  "entries": [{
    "id": "example-dev.cluster-status", "name": "Cluster status", "description": "…", "version": "0.3.0",
    "repository": "https://example.com/dev/cluster-status.git", "commit": "<40 hex>", "sha256": "<64 hex>",
    "licence": "MIT"
  }],
  "revoked": [{ "sha256": "<64 hex>", "reason": "…" }]
}
```

- **`format` is 0 and may change.** It is read first and alone: another number is refused by name.
- **Every field above is required, and one Tervin does not know is ignored.** A signed list must be able to say more to a
  later Tervin (`repository_id` and `asks` for #961 are already such fields) without stopping the revocations an older
  one reads. So a field that must not be ignored needs a new `format`. `revoked` is required, even empty, so a misspelt
  one is a refusal and not a silence.
- A list with one unusable entry is refused whole and names it. An id is listed once.
- Bounds: 1 MiB of index, 4 KiB of signature, 1000 entries and 1000 revocations, 64 characters of name and licence, 300 of description and
  reason, 8 catalogues; and #954's own on the fetch (8 MiB, one minute). Control and direction characters are taken
  out, as from an author's reason today; what else draws nothing is drawn by its code point.

## The signature

`ssh-keygen -Y sign -n tervin-catalogue`, checked with macOS's own `/usr/bin/ssh-keygen -Y check-novalidate`.

| Option | Why not, or why |
|---|---|
| **OpenSSH signature** | Every Mac has the tool and so does nearly every maintainer. It signs offline, writes `index.json.sig` beside the file, and prints a key as the `SHA256:…` people already compare. The namespace means a signature made for a Git commit or a mail is not one of a catalogue. No dependency. |
| minisign, signify | On no Mac. Checking one here needs Ed25519 and BLAKE2b: a new direct dependency. |
| `ring`, already in `Cargo.lock` | A new direct dependency, and a raw Ed25519 signature is one no common tool makes: macOS's own `openssl` cannot. |
| Git's signed commits | The check needs the same `ssh-keygen`, and what is signed is the commit and not the list. |

`check-novalidate` checks the signature over these bytes, in this namespace, with the key that is inside the signature
file, and prints that key's SHA-256. It does not decide whose key that is: the comparison with the pinned fingerprint
is Tervin's. So the key needs no file of its own, and none of its bytes are put in an allowed-signers file. The manual
says little about what it checks, so the tests hold it against the real tool: other bytes, another namespace. ED25519
only: it is what a person makes by default, and one kind is one thing to have tested.

The tool is started by its whole path, with an empty environment, from a folder only this person can enter.

## Adding, and reading again

1. `catalogue_look` fetches, checks the signature and the list, holds the result in memory, and answers with the
   fingerprint, the number and how many entries there are.
2. `catalogue_add` sends back the address, the fingerprint and the commit that were drawn, and keeps what is held if it
   is the same. It does not connect. The fingerprint is pinned from then.
3. `catalogue_read` fetches again. It stops at another key, a bad signature, a list it cannot read, a lower number, and
   the same number on another list. What was read before stays as it was, and the row says when and why the last
   read stopped. A failed connection is said the same way.
4. `catalogue_remove` forgets it. A person who believes a new key removes the catalogue and adds it again, which shows
   the new fingerprint. That also forgets the number.

The list is written only over the record it was compared with (`kv_swap`), so two reads at once, in one Tervin or two,
cannot put an older list back.

Kept in the workspace database under `extension.catalogue:<address>`: the signed text, the fingerprint, the number, the
commit, the time. `settings_set` refuses the prefix.

## The SHA-256 of an entry

It is the digest that exists: `extension::read`'s, which the sheet shows, consent is recorded for and every read
compares. It is over the files and not over an archive, whose bytes differ between hosts and versions of Git. Its
definition goes in `docs/EXTENSIBILITY.md` with a short program that computes it, which a test runs against Tervin's.

Install on an entry sends its id and hash. Tervin takes the address and commit from the list it keeps, fetches that
commit as #954 does, and refuses before anything is held or written if the digest, id or version is not the
entry's. Then it is #954's sheet and #954's install, with the sentence of the spec about a match.

## Revocation

- It names a digest, so it is about exact files wherever they came from, and a catalogue cannot turn off
  something by claiming its id. A version is revoked by one row.
- At a read, each revoked digest gets a record under `extension.revoked:<digest>`, installed or not: the catalogue, its
  reason, the time. While it stands nothing of an extension with those files is offered and its
  program cannot start; one that runs is stopped before the read answers. (Built first under the extension's id; the
  review found three ways past that, and by digest there are none of them.)
- The record is Tervin's own and outlives the catalogue and the extension. Removing either, or a later list without
  the row, turns nothing on.
- **Turned on again** by the person's press, over the reasons that were drawn: it stays on for that digest, those catalogues and those
  reasons, and the row keeps saying who revoked it and why. A later read with the same reason changes nothing. A new reason, or
  another catalogue, turns it off again. Its program is not started by that press, and the consent is recorded anew,
  so a start pressed or approved before it ends.

## The page

Under Extensions: add by address, one row for each catalogue, one search over names and descriptions, in each
catalogue's order and the order the catalogues were added. No match on anything else, no ranking, no count of installs. "Listed" is said, with that nobody reviewed the code.

## IPC

`catalogue_list`, `catalogue_look`, `catalogue_add`, `catalogue_read`, `catalogue_remove`, `catalogue_fetch`,
`extension_turn_on` (`extension_switch` since #953). None takes a project or a path.

## Not here

Updates of an installed extension (#958), the public catalogue (#961), a private catalogue, a branch other than the
default, archives. A server that keeps answering with an old signed list is not told apart from one with no news:
the page says when the list was read and its number.
