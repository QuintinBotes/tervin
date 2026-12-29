# Plan: an extension from a Git address, pinned to a commit (#954)

Slice 3 of `specs/058-extensions/spec.md`. It adds two IPC commands and one outbound place, both
protected, so this is written before the code and the review.

## The press

- Settings, Extensions: an address and a commit, branch or tag. `extension_fetch` is the one thing that connects,
  and it connects only on that press. No check, no update, no timer.
- It answers with the sheet slice 1 has, plus the address and the full commit. The files read are held in memory;
  the temporary folder is gone before the sheet is drawn.
- The last four read are held, so a fetch that ends late does not take the files of a sheet in use.
- `extension_install_fetched` sends back the digest, the address and the commit of the sheet. It installs what is held
  if they are the same, through the one installer in `extensions.rs`. It does not connect.

## The address

- `https`, a public name (`preview::on_the_internet`), no user name, no port, no query or fragment.
- Every address the name has must be public, by the browser's own check (`preview_guard::public_addresses`).
- Git is held to those addresses with `http.curloptResolve`, so it looks nothing up again. That key is Git 2.37's;
  an older Git ignores it, so it is refused. Redirects are off, and with them Git's alternates over HTTP.

## Git

- The person's own, by `binaries::locate`. The environment is cleared: no proxy, no `GIT_*`, `HOME` an empty folder
  (`.netrc`, `.gitconfig`), system and global configuration off, no template, no credential helper, no prompt, `https`
  the only transport.
- A bare repository in a private temporary folder. `ls-remote` turns a branch or tag into a commit, `fetch --depth=1`
  takes that commit by its id, `ls-tree` lists it, `cat-file` prints the files. There is never a checkout, so no hook,
  filter, LFS or submodule has a moment to run in.
- Submodules, links and names that leave the folder are refused by name from the listing, before a file is written.

## Bounds

- One minute for all of it, and a stall ends sooner.
- A file Git writes may not pass 8 MiB (`RLIMIT_FSIZE`, kept by the kernel while it is written). Sizes and the number of files are read
  from the listing before any content, then `extension::read` applies slice 1's bounds again.

## Kept

- `extension.origin:<id>`: address, commit, time and the digest they are about. A row says it only while that digest is
  the one agreed to and the copy still has it. A folder install deletes it. `settings_set` refuses the prefix.

## The tests' way in

- `Way` says how names are looked up. The field that points Git at this machine, with the test's certificate, exists only
  under `cfg(test)`: no built Tervin has it, so no setting, variable or file can reach it.

## Not here

Private repositories, a subfolder of a repository, SHA-256 repositories, a network that needs a proxy, updates (slice 7).
