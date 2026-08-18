# tervin

**The agent-native terminal workspace.** A terminal that treats coding agents as
first-class inhabitants — and never lies to you about what they are doing.

```sh
npx tervin
```

## Why install this way

macOS applies its `com.apple.quarantine` attribute in the *downloading application* — a
browser sets it, `curl` and Node do not. So a build fetched by `npx` opens normally,
while the identical file downloaded through a browser hits Gatekeeper's "unidentified
developer" wall and needs approving in System Settings.

Checksums are baked into this package rather than fetched at install time: npm is the
channel being trusted, and downloading a checksum from the same host as the artefact
would verify nothing. A version that reached you without one refuses to install rather
than downloading anyway and telling you afterwards — the sentence above is the reason
this route exists, and it is not one an installer gets to make conditional.

This installer never removes a quarantine attribute on your behalf. If one appears, it
says so — silently stripping a security flag is not a thing an installer should do.

## Commands

```sh
npx tervin              # download if needed, then launch
npx tervin daemon …     # run that subcommand in the bundle, and exit with its status
npx tervin --install    # copy into /Applications and launch from there
npx tervin --where      # print the cached bundle's path
npx tervin --clean      # remove the cached download
```

## Where the `tervin` command is

This route does not put `tervin` on your `PATH` and creates no symlink. The command the
documentation uses — `tervin daemon start`, which keeps a pane's shell running past the
window — is the binary inside the bundle it downloaded:

```sh
"$(npx tervin --where)"/Contents/MacOS/tervin daemon start
```

`npx tervin daemon …` reaches that binary rather than the app: it runs there, with your
terminal's output and its own exit status. Everything else is handed to the bundle through
`open --args`, which returns as soon as macOS has started it, so a command sent that way
would run somewhere you cannot see it — no output, and a status that only says whether the
app launched.

**Not on the version this package installs.** `0.1.0` predates the daemon and its binary has
no such subcommand, so `npx tervin daemon start` refuses and says so rather than opening a
window on your terminal. Build from a checkout until a newer release is published.

Only Homebrew's formula route installs a `tervin` your shell can find, and it needs a tap
before the install — the project README's Installing section gives both lines in order.
Nothing here writes to a `bin` directory or edits a shell rc file, so the short form is a
symlink you make rather than one an installer makes for you.

## What it is

A real terminal first — `vim`, `less`, `tmux`, `ssh`, oh-my-zsh, powerlevel10k, Sixel
images, bracketed paste — plus three things a normal terminal cannot do:

- **Blocks.** Every command becomes a searchable unit with its output, exit code,
  duration, diagnostics, and test results.
- **Threads.** Every agent — Claude Code, any ACP agent, local models — normalises into
  one provider-neutral event stream.
- **Tervin Rules.** Risk classification and, where the runtime allows it, a real
  pre-execution gate. Approving `rm -rf build` never approves `rm -rf /`.

macOS only for now. The code is written for Unix generally, but untested is not
supported.

Source, documentation, and issues: https://github.com/QuintinBotes/tervin
