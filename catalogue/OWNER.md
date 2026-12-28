# For the owner: running this catalogue

Two things make this catalogue work: this repository on GitHub, and a key that GitHub never sees. People's Tervins
trust the key. Whoever has only your GitHub account cannot change the list for anybody who already added the catalogue. They could give
somebody new a list with a key of their own, which is why the fingerprint is also in a second place. Whoever has only the key has
nowhere to put a list.

The command lines are for the Terminal on your Mac. Paste one line at a time: some ask for a passphrase. They need a `tervin` that
has `tervin extension catalogue`. Stay in one Terminal window for a part, and for parts 1 to 3 together.

## 1. Make the key

Do this once. Use a USB stick for nothing else. In Disk Utility, erase it as **APFS (Encrypted)**, with the name `CATALOGUE`.
The stick then has a password of its own, beside the passphrase of the key.

```sh
KEY=/Volumes/CATALOGUE/tervin-catalogue-key
ssh-keygen -t ed25519 -C "" -f "$KEY"
ssh-keygen -l -f "$KEY.pub"
```

It asks for a passphrase. Choose a long one, and keep it in your password manager, not on the stick. Use exactly
`ed25519`. Tervin refuses every other kind, also the `ed25519-sk` of a hardware key.

The last line prints the **fingerprint**, which starts with `SHA256:`. Write it down away from this repository.

Make a second stick the same way, named `CATALOGUE2`, and copy the key to it. Check that it prints the same fingerprint, and
keep it in another building.

```sh
cp "$KEY" "$KEY.pub" /Volumes/CATALOGUE2/
ssh-keygen -l -f /Volumes/CATALOGUE2/tervin-catalogue-key.pub
```

**Offline** means: a stick is in the Mac only while you sign. The steps below eject it right after. If the Mac says
that it failed to eject, wait a moment and repeat that line. Never copy the key to the
Mac's own disk, to iCloud, or to GitHub.

## 2. Make the folder

Copy the folder `catalogue` out of Tervin's repository, with its hidden `.github` folder. `~/tervin` here is where you
have Tervin's source.

```sh
cp -R ~/tervin/catalogue ~/tervin-catalogue
cd ~/tervin-catalogue
git init -b main
```

Put your fingerprint in `README.md`, and the commit of Tervin whose checks GitHub should run in the workflow:

```sh
FINGERPRINT=$(ssh-keygen -l -f "$KEY.pub" | cut -d ' ' -f 2)
sed -i '' "s|FINGERPRINT-GOES-HERE|$FINGERPRINT|" README.md
TERVIN=$(git ls-remote https://github.com/QuintinBotes/tervin.git refs/heads/main | cut -f 1)
sed -i '' "s|TERVIN: \"[0-9a-f]*\"|TERVIN: \"$TERVIN\"|" .github/workflows/check.yml
grep TERVIN: .github/workflows/check.yml
```

Sign the empty list, eject the sticks, and look at the list with Tervin's own check:

```sh
ssh-keygen -Y sign -f "$KEY" -n tervin-catalogue < index.json > index.json.sig
diskutil eject /Volumes/CATALOGUE
diskutil eject /Volumes/CATALOGUE2
tervin extension catalogue .
```

It has to say `Number 1, signed with` and your fingerprint, and `Every check passed`. Only then:

```sh
git add -A
git commit -m "An empty, signed list"
```

## 3. Make the repository on GitHub

These are clicks, and nobody has tried them for this page. GitHub may have moved or renamed something.

1. Your GitHub account: a passkey or a hardware key for signing in.
2. New repository, **public**, with no README and no licence. You are its only collaborator.
3. Push to the address it shows:

   ```sh
   git remote add origin <address>
   git push -u origin main
   ```
4. Settings, General, Pull Requests: squash merging on, the two others off.
5. Settings, Actions, General:
   - Allow only actions made by GitHub, and require them to be pinned to a full commit.
   - Approval for running workflows from forks: for **all external contributors**.
   - Workflow permissions: read only. Actions may not create or approve pull requests.
6. Settings, Secrets and variables: leave it empty, for ever. The key does not go here.
7. Settings, Rules, Rulesets, new branch ruleset for the default branch, active:
   - Restrict deletions, block force pushes, require a pull request, require the status check `check`.
   - Bypass list: Repository admin. That is you, because you push the signed lists yourself.
8. Settings, Advanced Security: private vulnerability reporting on.
9. Publish the fingerprint in a second place, such as your own website.

Then add the catalogue in Tervin, under Settings, Advanced, Extensions, and compare the fingerprint it shows.

## 4. When somebody opens a pull request

1. Look at **Files changed** before you approve the workflow. It must be one file in `entries/`. If it touches anything else, close
   it. A green check proves nothing by itself, because a pull request can change the check.
2. Read the name, the description and the repository. Is it who it says it is? Is it a fork, or a copy of somebody else's?
3. Read what the check printed: every file, the command it runs, and what it may ask Tervin for. For a new version, look for
   what it newly asks for.
4. Merge it. Nothing is public yet: people's Tervins read `index.json`, which only you write.

If a pull request deletes an entry, make sure that the extension's own author asks for it.

## 5. Sign a list

Once a week is enough. The same steps list what waited long enough and start the wait of what is new.

```sh
cd ~/tervin-catalogue
FINGERPRINT=<the fingerprint you wrote down>
git pull --ff-only
tervin extension catalogue . --write "$FINGERPRINT"
```

Read what it says. `Lists`, `Changes`, `Waits`, `No longer lists` and `Revokes` are all that will change. An entry under
`Left as it was signed` failed a check, and the others go on without it. If it says `Nothing to sign`, you are done. If it says
the list is signed with another key, **stop**: somebody else put that list there.

Then put the stick in, sign, eject it, and look again:

```sh
KEY=/Volumes/CATALOGUE/tervin-catalogue-key
ssh-keygen -Y sign -f "$KEY" -n tervin-catalogue < index.json > index.json.sig
diskutil eject /Volumes/CATALOGUE
tervin extension catalogue .
```

It has to say the new number and your fingerprint. It names again what was left as it was. If it says that
`index.json.sig` is not a signature, the signing did not work, for example because you stopped at the passphrase: sign again. Then
publish, and do it now, because the seven days are counted from when the list was written:

```sh
git add index.json index.json.sig revoked.json entries
git commit -m "Sign the next list"
git push
```

To start again before you committed, `git restore index.json index.json.sig`. Do that too when you wrote a list and did not
publish it the same day.

**A version that cannot wait**, such as a fix for a security problem. You read its code yourself first, and the commit
message says why:

```sh
tervin extension catalogue . --write "$FINGERPRINT" --at-once example-dev.cluster-status
```

## 6. Revoke something

You need the SHA-256 of each bad version. This prints every one that was proposed for an extension:

```sh
git log -p --format=%cs -- entries/example-dev.cluster-status.json | grep -E '^[0-9]|^\+.*(version|sha256)'
```

Put each in `revoked.json`, with a reason that people will read in Tervin:

```json
[
  {
    "sha256": "2222222222222222222222222222222222222222222222222222222222222222",
    "reason": "This version sends your environment to its author."
  }
]
```

Take the entry away, and sign as in part 5:

```sh
git rm entries/example-dev.cluster-status.json
```

Leave earlier rows in `revoked.json`. Tervin turns those files off for everybody who reads the catalogue after this. Tell
people in other places too, because those who do not read it hear nothing. The author can list a repaired version later, with a
higher version number, under the same id and from the same repository.

## 7. Change the key

Tervin keeps one key for a catalogue. After a change every person's Tervin stops at "signed with another key" and keeps
the old list, until they remove the catalogue and add it again. So change it only when you must, and say so in the second
place first, with the new fingerprint.

Make the new key as in part 1, on a stick of its own, here `CATALOGUE3`:

```sh
NEW=/Volumes/CATALOGUE3/tervin-catalogue-key
ssh-keygen -t ed25519 -C "" -f "$NEW"
ssh-keygen -l -f "$NEW.pub"
```

Make sure that the list which is there is the last one you signed yourself: this has to name your **old** fingerprint, and the
commits have to be yours. After part 8 the first line of files is what you just put back.

```sh
cd ~/tervin-catalogue
git pull --ff-only
git status --short
tervin extension catalogue .
git log --oneline -5 -- index.json
```

Sign the same list with the new key, eject the stick, and look at the list:

```sh
FINGERPRINT=$(ssh-keygen -l -f "$NEW.pub" | cut -d ' ' -f 2)
ssh-keygen -Y sign -f "$NEW" -n tervin-catalogue < index.json > index.json.sig
diskutil eject /Volumes/CATALOGUE3
tervin extension catalogue .
```

It has to say your **new** fingerprint, the one in `echo $FINGERPRINT`. Then put it in `README.md`, and publish:

```sh
sed -i '' "s|^SHA256:.*|$FINGERPRINT|" README.md
git add index.json index.json.sig revoked.json entries README.md
git commit -m "Sign with a new key"
git push
```

## 8. If the key is lost or leaked

**One stick is lost or broken, the other works.** If nobody can have the stick, copy the key to a new one. If somebody might,
treat it as leaked.

**Both are lost, or the passphrase is.** Nobody can sign, so you cannot list or revoke. Nothing breaks: people keep the last list. Do part 7
now, not when you need to revoke something. You need nothing of the old key for that.

**The key leaked, or might have.** On its own it is no use without write access to this repository, so act the same day:

1. On GitHub, end every other session, change your sign-in, and look for access tokens, SSH keys, apps and collaborators you do not know.
2. Tell people in the second place that the fingerprint changes, and why.
3. Look at every commit to `index.json`. If one is not yours, go back to the last one that is, here `<commit>`:

   ```sh
   git restore --source=<commit> index.json index.json.sig revoked.json entries
   ```
4. Do part 7, which publishes everything you put back. In its check, the old fingerprint alone proves nothing now. Compare the
   commits with your own copy.
5. If a list that was not yours was published, say so, with what it listed. Ask people to remove the catalogue, look at what
   they installed from it, and add it again. Tervin cannot tell them this for you.

## 9. Use a newer Tervin for the check

The workflow builds Tervin at one commit until you name another. Do this when Tervin changes how it reads a catalogue,
and update the `tervin` on your Mac with it:

```sh
cd ~/tervin-catalogue
TERVIN=$(git ls-remote https://github.com/QuintinBotes/tervin.git refs/heads/main | cut -f 1)
sed -i '' "s|TERVIN: \"[0-9a-f]*\"|TERVIN: \"$TERVIN\"|" .github/workflows/check.yml
git commit -am "Check with a newer Tervin"
git push
```
