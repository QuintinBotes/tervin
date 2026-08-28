# tervin

**The command line of Tervin, the agent-native terminal workspace.**

```sh
npm install -g tervin
tervin daemon start
```

## What this package installs, and what it does not

A single executable, and no application bundle. That is the whole of the difference
between this route and the others, and it decides what the command can do:

| | This package | `brew install --formula tervin`, `curl … install.sh` |
| --- | --- | --- |
| `tervin daemon`, `ctl`, `mcp`, `man`, `completions` | Yes | Yes |
| The workspace window | **No** | Yes |
| Notification permission macOS remembers | **No** | Yes |
| `tervin://` links | **No** | Yes |
| Touch ID for an approval | **No** | Yes |

The four refusals are one fact written four ways. Everything Tervin asks of macOS is
keyed to an application bundle's identity — the `Info.plist` naming `dev.tervin.app` is
what a remembered permission is attached to, what registers the `tervin://` scheme, and
what `LAContext` needs before it will draw a Touch ID prompt. A bare executable has no
bundle and therefore none of them, so this command refuses to open a window rather than
opening one that quietly forgets every permission it is given. To install the bundle:

```sh
brew tap quintinbotes/tervin https://github.com/QuintinBotes/tervin
brew trust quintinbotes/tervin
brew install --formula tervin
```

## Why there is no download step

The binary is in the package. `tervin` depends on `tervin-darwin-arm64` and
`tervin-darwin-x64` as `optionalDependencies`, each declaring the `os` and `cpu` it is
for, and npm installs the one your machine can run and skips the other. There is no
`postinstall` script, so nothing here breaks under `--ignore-scripts`, nothing has to
reach a release host through your proxy, and the bytes on disk are the bytes your
lockfile has an integrity hash for.

If npm installed no binary — `--no-optional`, or a lockfile written before these
packages existed — the command says so and names the reinstall, rather than fetching
anything to cover for it.

## Commands

```sh
tervin daemon start|status|stop   the pane supervisor that outlives the window
tervin ctl <verb>                 ask a running Tervin a question
tervin mcp                        serve the ledger to an agent over stdin and stdout
tervin man                        the tervin(1) page
tervin completions <shell>        zsh, bash, fish or pwsh
```

Any other word is refused. The binary answers the five above before any window exists
and opens the workspace for everything else, so passing an unrecognised word through
would start the window this package has no bundle for.

## What Tervin is

A real terminal first — `vim`, `less`, `tmux`, `ssh`, oh-my-zsh, powerlevel10k, Sixel
images, bracketed paste — plus three things a normal terminal cannot do:

- **Blocks.** Every command becomes a searchable unit with its output, exit code,
  duration, diagnostics, and test results.
- **Threads.** Every agent — Claude Code, any ACP agent, local models — normalises into
  one provider-neutral event stream.
- **Tervin Rules.** Risk classification and, where the runtime allows it, a real
  pre-execution gate. Approving `rm -rf build` never approves `rm -rf /`.

macOS only. The code is written for Unix generally, and untested is not supported.

Source, documentation, and issues: https://github.com/QuintinBotes/tervin
