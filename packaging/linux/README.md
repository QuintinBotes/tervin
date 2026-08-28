# Linux packaging

Four formats: an AppImage, a `.deb`, an `.rpm`, and a PKGBUILD for the AUR. This
directory holds the parts of that which are not `tauri.conf.json`.

**Read this first: nobody has run Tervin on Linux.** Not the application, not one of these
packages. `Platform::exercised` is false for Linux, every row in the capability table says
so, and building a package changes none of that — a `.deb` that installs is a `.deb` that
installs, and it is not a claim that the thing inside it works. What CI observes is in
`.github/workflows/ci.yml`, and the `linux` job's last step exists to say what its green
tick does and does not mean. Do not upgrade a claim from a package.

## The four, and why each one

| Format | Who it is for | Built by |
| --- | --- | --- |
| AppImage | Anyone, on any distribution, without root | `build.sh`, or the `linux-bundle` CI job |
| `.deb` | Debian, Ubuntu, and their derivatives | the same |
| `.rpm` | Fedora, RHEL, openSUSE | the same |
| `PKGBUILD` | Arch, through the AUR, as `tervin-bin` | `aur.sh`, from a built `.deb` |

The AppImage is the one that has to be built somewhere old. A binary linked against glibc
2.39 will not start on a machine with 2.35 — glibc's symbol versioning is
backward-compatible and not forward-compatible — so an AppImage built on the newest
runner available reaches only the newest distributions, which is the opposite of what an
AppImage is for. `linux-bundle` runs on `ubuntu-22.04` for that reason, and 2.35 is the
floor it produces: Ubuntu 22.04, Debian 12, Fedora 36 and later. Building it anywhere
newer silently narrows that, and nothing would fail.

`.deb` and `.rpm` name their dependencies rather than carrying them, so they are built on
whatever runner is current and rely on the distribution to supply `libwebkit2gtk-4.1` and
GTK 3. The dependency lists are in `crates/tervin-app/tauri.conf.json` under
`bundle.linux`, because that is where Tauri's bundler reads them.

## Flatpak and Snap are refused

Both were considered and neither is coming, and the reason is the product rather than the
effort. A terminal workspace exists to spawn host processes and read the filesystem it was
opened on: your shell, your `cargo`, your agent CLI, your repository, your `~/.ssh/config`,
your `~/.claude`. Flatpak and Snap are sandboxes, and the way a terminal ships inside one
is `--filesystem=host`, `flatpak-spawn --host`, or a `classic` confinement that has to be
granted by the store. Each of those is a sandbox with the sandbox turned off — a security
claim in the packaging metadata that the application immediately contradicts, which is the
one thing this codebase will not ship. A user who wants Tervin from a store is better
served by being told there isn't one.

## Nothing here is published

There is no `tervin-bin` on the AUR, no apt repository and no dnf repository. `PKGBUILD`
is a template with placeholders, exactly as `packaging/homebrew/tervin.rb` is; nothing
fills it in yet, because no release has ever produced a Linux artefact for it to point at.
A PKGBUILD carrying a real `pkgver` and a real `sha256sums` for a file that does not exist
would be a fabricated record, and this repository does not write those.

When the first Linux artefacts are published, `aur.sh` is what turns them into a PKGBUILD:
it takes the version and the built `.deb`, computes the checksum from the file on disk
rather than from a guess, and writes the result. Submitting that to the AUR is a person's
job and involves an account, an SSH key and a `.SRCINFO`.

## The one thing a Linux build does differently

`crates/tervin-app/src/linux.rs` sets `WEBKIT_DISABLE_DMABUF_RENDERER=1` when it finds
NVIDIA's proprietary driver loaded, because WebKitGTK's DMA-BUF renderer draws a blank
window on those machines. It is in the binary and not in a launcher script, so no format
here carries a copy of it and every one of them — including `cargo run` — gets the same
behaviour. See `docs/ARCHITECTURE.md`.
