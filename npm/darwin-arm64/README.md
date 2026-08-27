# tervin-darwin-arm64

The `tervin` command-line binary for macOS on Apple silicon.

Nothing installs this on purpose. It is an `optionalDependency` of
[`tervin`](https://www.npmjs.com/package/tervin), which declares one of these per
platform and lets npm pick by `os` and `cpu`; `tervin`'s own `bin` shim resolves this
package and runs the binary inside it.

It carries no `bin` entry of its own. Two packages claiming the same command name is
one `node_modules/.bin/tervin` with two candidates for it, and which one wins is an
install-order detail nobody should have to know.

The binary is the command line and not the application bundle: it answers `tervin
daemon`, `ctl`, `mcp`, `man` and `completions`, and it cannot open the workspace window.
[`tervin`'s README](https://www.npmjs.com/package/tervin) says why, and which routes do.

Source, documentation, and issues: https://github.com/QuintinBotes/tervin
