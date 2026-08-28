# The npm channel

The three packages `npx tervin` and `npm install -g tervin` resolve to, and the one-time
setup on npmjs.com that has to happen before any of it publishes.

Nothing in here is generated, and nothing generated is committed:
`scripts/build-npm-packages.mjs` assembles these sources plus two built binaries into
`target/npm/`, which `.gitignore` already excludes.

## The shape

| Package | What is in it |
| --- | --- |
| `tervin` | `bin/tervin.js`, and `optionalDependencies` on the two below |
| `tervin-darwin-arm64` | one thin Mach-O, `"os": ["darwin"]`, `"cpu": ["arm64"]` |
| `tervin-darwin-x64` | one thin Mach-O, `"os": ["darwin"]`, `"cpu": ["x64"]` |

npm installs the platform package a machine can run and skips the other; the parent's
shim resolves whichever arrived and runs it. esbuild, Biome and swc all ship this way.

The alternative is a `postinstall` that downloads the binary, and it is refused for three
separate reasons rather than as a preference:

- it does nothing under `--ignore-scripts`, which more and more installs use;
- it needs the network from wherever the install happens, which is not the machine npm's
  own proxy configuration was written for;
- what it writes is outside the lockfile, so no integrity hash covers the thing that
  actually runs.

The price is that the release has to build the binaries before it can build the packages,
which `.github/workflows/release.yml` does: `The CLI binaries the npm packages carry`
builds one per target and publishes them as release assets too, so the binary inside a
published package has a digest on the release page to be checked against.

## What the packages are, and are not

The command line. Not the window.

There is no `.app` bundle on this route, and everything Tervin asks of macOS is keyed to a
bundle's identity: the `Info.plist` naming `dev.tervin.app` is what a remembered
notification permission is attached to, what registers the `tervin://` scheme, and what
`LAContext` needs before it will draw a Touch ID prompt. So `bin/tervin.js` answers
`daemon`, `ctl`, `mcp`, `man` and `completions` — the five words
`crates/tervin-app/src/main.rs` dispatches before any window exists — and refuses
everything else by name, pointing at the Homebrew formula and the `curl` installer.

An allowlist rather than a list of exceptions, because the binary opens the workspace for
every word it does not recognise, `--version` included.

## Building them

```sh
cargo build --release --bin tervin -p tervin-app --target aarch64-apple-darwin
cargo build --release --bin tervin -p tervin-app --target x86_64-apple-darwin
node scripts/build-npm-packages.mjs
```

The script takes `--version` (default: `Cargo.toml`'s), `--out` (default: `target/npm`),
`--binary <platform>=<path>` when the binaries are somewhere else, and `--scope @owner`
for the GitHub Packages mirror. It refuses to assemble a package it cannot vouch for:

- **the Mach-O header says which architecture each binary is for.** `os` and `cpu` are
  metadata, so an arm64 binary in the x64 package installs perfectly and dies with "Bad
  CPU type in executable" on somebody else's machine;
- **the tarball is unpacked again and the executable bit read back.** npm restores the
  mode it finds, so a file packed `0644` installs `0644` and fails with `EACCES`;
- **each package is packed twice and the digests compared**, so "assembled
  deterministically" is a measurement.

## The one-time setup, which is the only step left

Everything else is built. These three cannot be done from CI, and the order is forced by
npm: a trusted publisher can only be added to a package that already exists.

1. **Publish each of the three packages by hand, once.** Run the release workflow — the
   `npm` job assembles and verifies the packages on every run, tag or not — and download
   its `npm-packages` artifact, so the first published version is the same bytes as every
   version after it. Then, with an account that can publish (`npm login`, or a granular
   token for the moment it takes):

   ```sh
   npm publish ./npm-packages/darwin-arm64 --access public
   npm publish ./npm-packages/darwin-x64 --access public
   npm publish ./npm-packages/tervin --access public
   ```

   Platform packages before the parent. The parent pins them exactly, so a parent
   published first names two versions the registry does not have, and every install in
   that window resolves no binary and reports success.

2. **Add the trusted publisher to each of the three.** On npmjs.com: the package →
   Settings → Trusted publisher → GitHub Actions, with

   - repository: `QuintinBotes/tervin`
   - workflow file: `release.yml`
   - environment: blank — the `npm` job declares none, and naming one here would make
     every publish fail a claim check nobody can see.

3. **Delete the `NPM_TOKEN` secret from the repository.**

   ```sh
   gh secret delete NPM_TOKEN --repo QuintinBotes/tervin
   ```

   Nothing reads it any more. The `npm` job refuses to run with `NODE_AUTH_TOKEN` defined
   in its environment at all, because an empty string is a value npm will send instead of
   falling back to OIDC — but a secret that exists is a secret that can be used, and this
   is the step that removes the reason it exists.

After that a tag publishes on its own, with provenance, and no credential is stored
anywhere.

## The mirror

`npm-mirror` publishes the same three packages to GitHub Packages under
`@quintinbotes`, which is the only scope that registry accepts from this repository. It
is a mirror and never an install route this project documents: reading a *public* package
from GitHub Packages still requires a classic personal access token with `read:packages`,
and a route that opens with "first create a token" is not one to offer anybody.

It runs after the npmjs.com publish and authenticates with the run's own `GITHUB_TOKEN`,
scoped to that one step. Two jobs rather than two steps, so that no edit can put a
registry token into the environment of the job that publishes over OIDC.

## The older shape, still in the tree

`packaging/npm/` is the previous channel: one package whose `bin` script downloaded the
`.app` tarball from the release on first run and verified it against a checksum baked into
the package. `release.yml` no longer publishes it.

It is still here, and still green, because several things read it —
`ui/src/design/docs-consistency.test.ts` holds its two manifests to the released version,
`packaging/publish-npm.sh` is the runbook `CONTRIBUTING.md` § Releasing walks through, and
both `SECURITY.md` and `README.md` describe the checksum-in-the-package argument it makes.
Retiring it means moving all of those in one commit, which is a separate change from
building this one.
