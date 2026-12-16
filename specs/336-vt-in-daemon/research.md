# #336: a terminal model in the daemon, so a reattached pane gets its screen back

Written 2026-12-16 on branch `research-336`, cut from `v3-p4-models` at `81eb5ae2`. Research only:
nothing under `crates/` or `ui/` changes. The spike is in `spike/` beside this note. It is a separate
Cargo package with its own `[workspace]`, so nothing in Tervin's workspace builds or depends on it.

Upstream claims cite the file at the tag that was read. Numbers come from runs on this machine (Apple
M5 Max, 18 cores, macOS). The machine was shared with other builds at a load average of 12 to 15, so
treat the timings as indicative and not as a benchmark. Anything marked "not verified" was not checked.

## The answer in one paragraph

**Go, with libghostty-vt 1.1.0, statically linked from the signed prebuilt release, and behind a
protocol version bump.** In the spike, a pane fed 1 MiB of history ends inside a vim-like editor
whose last full redraw is 600 KiB old. libghostty-vt rebuilt that pane in a headless xterm.js 6.0.0
(the window's own version) with no differences: the screen on display, the cursor, and, after the
editor quits, all 4,520 rows of primary screen and scrollback. The one exception is how a colour is
written, covered below. A raw 256 KiB suffix of the same stream gets 31 of the 40 visible rows wrong
and leaves xterm on the wrong screen. Tervin today sends nothing at all in this case. Parsing costs
about 1 ns per byte of build output and 2.6 ns per byte of escape-heavy output, between 1.5 and 11 times faster than the Rust alternatives. A pane keeping 1,000 lines of history at 120 columns costs
about 1.2 MiB. That is about five times today's 256 KiB byte cap, and three times less than
`vt100` or `alacritty_terminal` would cost. The Rust crates are weaker on the question itself: none
of them re-emits scrollback, and only `vt100` re-emits a screen at all.

## What Tervin does today (read from the code)

- `crates/terminal-core/src/daemon/server.rs:130`: `MAX_REPLAY_BYTES = 256 * 1024`, kept per pane in
  `Backlog` as whole `PtyChunk`s, evicted from the front (`Backlog::record`, around line 966).
- A chunk that changes the alternate screen clears the backlog. While the alternate screen is held,
  nothing is kept (`Backlog::record`), and an attach replays nothing and says so with
  `ALTERNATE_SCREEN_REPLAY`: "a full-screen program is drawing this pane, and the daemon keeps its
  bytes rather than its screen; nothing was replayed". So the issue's vim case is not a partial
  redraw today. The pane comes back **blank**, with a sentence.
- `docs/ARCHITECTURE.md`, "The replay is bytes, and there is no screen model behind it" and "What the
  daemon still does not do", describe the same design. "The OSC scanner is hand-rolled, and
  non-destructive" rules out a VT parser *in the stream path*. The proposal keeps that rule. The model
  is a side tap in the daemon: the scanner still produces every `PtyChunk` signal, and live bytes
  still reach xterm.js unchanged. Only the replay at attach changes.
- Frames are capped at `MAX_FRAME_BYTES = 4 MiB` (`protocol.rs:102`). `SpawnConfig` carries `cols` and
  `rows` (`protocol.rs:292`), and `Resize` reaches the supervisor (`server.rs:414`). So the model can be
  created and resized at the right size without any new message.

## 1. Licence and how it would ship

| What | Licence | Source |
|---|---|---|
| libghostty-vt | MIT ("Copyright (c) 2024 Mitchell Hashimoto, Ghostty contributors") | `LICENSE` at tag `vt-1.1.0` |
| highway 1.2.0 (linked) | Apache-2.0 OR BSD-3-Clause | `deps/libghostty-vt-third-party.json` at `vt-1.1.0` |
| simdutf 9.0.0 (linked, vendored) | Apache-2.0 OR MIT | same |
| uucode 0.2.0 (linked) | MIT AND Unicode-3.0 | same |
| wuffs 0.4.0-alpha.10 (linked) | Apache-2.0 OR MIT | same |
| translate_c 2.0.0 (listed as linked) | MIT | same |
| aro (build only, ships nothing) | MIT AND Unicode-3.0 | same |

Tervin is MIT (`LICENSE`, `Cargo.toml` `license = "MIT"`). Every linked licence is already on
`deny.toml`'s `allow` list (MIT, Apache-2.0, BSD-3-Clause, Unicode-3.0). `cargo deny` does not see C
libraries, though, so the licence texts have to go into the third-party notice by hand.
`PACKAGING-LIBGHOSTTY.md` says where each text lives.

Two corrections to the issue's facts:

- **Versions.** `vt-1.1.0` was tagged on 2026-12-10 (commit `62d5ea83`), after `vt-1.0.2` on
  2026-11-24. The spike uses 1.1.0. Both need Zig 0.17 (`minimum_zig_version = "0.17.0"` in
  `build.zig.zon` at both tags).
- **Crate licences.** The Rust binding `ghostty-vt` / `ghostty-vt-sys` 0.9.0+ghostty-vt.1.0.1 is
  **Apache-2.0**, not MIT. Its repository is `prabirshrestha/gpui-cn`. `libghostty-vt` /
  `libghostty-vt-sys` 0.2.2 are "MIT OR Apache-2.0" (from the crates.io API). Both are acceptable
  licences.

**ABI promise.** "libghostty-vt follows semantic versioning. A release that breaks compatibility gets
a new major version and a new SONAME". Upstream CI compares every change against ABI goldens
(`zig build test-lib-vt-abi`, `PACKAGING-LIBGHOSTTY.md`, "Versioning and ABI"). The **snapshot** byte
format is explicitly outside that promise (`snapshot.h`: "versioned separately from the library and
isn't covered by the ABI promise"). The plan below uses snapshots only in memory inside one process,
so that does not matter.

**Static, not dynamic.** Tervin ships one executable. The daemon, the hook client and the preview are
the same binary (`specs/046-distribution/spec.md`, "One binary ... one Mach-O to sign"). Static
linking keeps it that way. Nothing new goes into `Contents/Frameworks`, nothing else needs signing,
and hardened runtime's library validation (`tauri.conf.json` `hardenedRuntime: true`) has no second
signature to check. The release static library is self-contained: `libghostty-vt-static.pc` has empty
`Libs.private`, and the spike binary links only `libiconv` and `libSystem` (`otool -L`). Notarisation
scans the code that is linked in like any other. I found nothing that would make a static C archive
a notarisation problem, but no signed build exists yet to try it on (spec 046), so this is **not
verified**. A dynamic build would put `@rpath/libghostty-vt.1.dylib` into the bundle, where it would
need signing with the app's own team ID. That is possible, and it is the worse choice.

**Where the library comes from.** `release.files.ghostty.org/libghostty-vt/1.1.0/` publishes a
source tarball, a deps tarball, `ghostty-vt-1.1.0.xcframework.zip` (a prebuilt static universal macOS
library, `macos-arm64_x86_64/libghostty-vt.a`, 27.5 MB, x86_64 and arm64), Windows zips and wasm.
Each file has a minisign signature, and `SHA256SUMS` is signed too. Every file I downloaded matched
`SHA256SUMS`. I did **not** check the minisign signatures, because `minisign` is not installed here.
So the checksums only prove that the files match a list fetched over HTTPS from the same host.

## 2. Build

- **Toolchain.** Zig **0.17.x** exactly (major and minor must match). Zig 0.17.1 for aarch64-macos was
  downloaded into `target/vt-spike/` (the sha256 from `ziglang.org/download/index.json` matched).
  Nothing was installed system-wide. The Zig cache was a new directory under the same scratch
  directory, as `PACKAGING-LIBGHOSTTY.md` requires.
- **Command**, from the unpacked source tarball, offline:
  `ZIG_GLOBAL_CACHE_DIR=<scratch>/zcache zig build --prefix /usr --system ../libghostty-vt-1.1.0-deps -Doptimize=ReleaseFast -Dcpu=baseline`.
- **It builds here.** Exit 0 in **91 s wall-clock** (`results/zig-build.txt`) (91 s user, 7 s sys) with a peak RSS of 0.9 GB,
  on a machine at load average 12.
- **Output.** `libghostty-vt.1.1.0.dylib` is 2.28 MB (1.93 MB after `strip -x`).
  `libghostty-vt.a` is 12.8 MB (arm64 with debug info, almost none of which reaches the final binary).
- **Size it adds to Tervin's binary.** The same spike binary is 890,064 bytes when linked dynamically
  and 2,486,128 bytes when linked statically. So **about 1.5 MiB per architecture** (arm64, release,
  dead-stripped). The XCFramework's prebuilt library gave a byte-identical size, and the round trip
  passed with it too.
- **Tervin's build need not run Zig.** Linking the pinned XCFramework, with its sha256 checked into
  the repository, needs no Zig on a developer's machine or in CI (`ci.yml` builds Rust on `macos-15`).
  Zig is only needed to build from source, for example to patch upstream.

The community `ghostty-vt-sys` build script downloads the XCFramework from inside `build.rs` when no
override is set (step 4 of its lookup order, read from the published crate). Network access inside a
build script is something Tervin's build does nowhere else. That is one reason the plan writes its
own declarations instead.

## 3. The C surface Tervin needs

Fourteen functions, fifteen with compression, all in the 1.x ABI (`include/ghostty/vt/*.h` at `vt-1.1.0`).
`spike/src/ghostty.rs` declares them by hand.

| Need | Call | Notes |
|---|---|---|
| Create, per pane | `ghostty_terminal_new(alloc, &t, cols, rows)` | from `SpawnConfig.cols/rows` |
| Bound memory | `ghostty_terminal_set(t, OPT_SCROLLBACK_MAX_LINES / _MAX_BYTES, &n)` | the default is **10,000 bytes**, which rounds up to one ~400 KB page. Pruning happens in whole pages (`terminal.h`, option 28) |
| Feed bytes | `ghostty_terminal_vt_write(t, ptr, len)` | "never fails", malformed input is logged. Queries are ignored unless `OPT_WRITE_PTY` is set. That is what the daemon wants: the window's xterm answers DSR and DA, and the model must not answer too |
| Resize | `ghostty_terminal_resize(t, cols, rows, cw_px, ch_px)` | reflows the primary screen and not the alternate one. Turns synchronized output off |
| Serialise | `ghostty_formatter_terminal_new` / `_set(EMIT=VT, TRIM=false, EXTRAS=…)` / `ghostty_formatter_format(writer)` / `_free` | **active screen only**, from the top of the scrollback (`TerminalFormatter` in `src/terminal/formatter.zig`) |
| Primary screen under vim | `ghostty_snapshot_encode` then `ghostty_snapshot_decoder_new_buf` / `_decode`, then write `CSI ?1049l` into the copy and format it | the C formatter cannot reach the inactive screen ("This will always only emit data related to the currently active screen") |
| A sequence cut at the attach | `OPT_CONTINUATION_MAX_BYTES` with `ghostty_terminal_continuation_buf` | gives the unfinished sequence's bytes to append after the replay. Not used in the spike |
| Memory | `ghostty_terminal_get(t, DATA_MEMORY_USAGE, &m)` | resident and virtual bytes per screen |
| Idle shrink | `ghostty_terminal_compress(t, INCREMENTAL/FULL, &r)` | see the memory section for what it did and did not save |

**What xterm.js takes back: VT re-emission.** `GHOSTTY_FORMATTER_FORMAT_VT` writes the scrollback and
screen as text with SGR and OSC 8. The "extras" add the cursor (CUP), its pen (SGR), its hyperlink,
the modes that differ from the defaults (including `?1049h`, `?1h`, mouse and bracketed paste), the
scroll region, tab stops, OSC 7, keyboard modes (modifyOtherKeys and kitty) and charsets. One frame
of plain bytes goes down the existing `Chunk` path, so the window needs no new decoder. The spike
asserts that the alternate screen's own output contains `?1049h`. Sending the primary screen first
and then the alternate one restores both.

Problems found that a real implementation has to handle:

1. **The palette extra would override Tervin's theme.** With every extra on, the output starts with
   OSC 4 for all 256 colours (seen in `ghostty-attach.bin`). Tervin themes xterm.js, so these must
   be left out: use `EXTRAS_ALL & ~EXTRA_PALETTE`.
2. **The 16-colour form is lost.** libghostty stores a palette index, so `ESC[1;34m` comes back as
   `ESC[1m ESC[38;5;4m`. xterm.js keeps these apart (`getFgColorMode`: 16-colour mode against
   256-colour mode). They paint the same colour, **except** under `drawBoldTextInBrightColors`. That
   option defaults to true, and Tervin does not set it (`grep` over `ui/src` finds nothing). So bold
   text in a low colour comes back as the normal colour instead of the bright one. In the spike this
   is the only difference between the reattached pane and the one that never detached (8 visible rows
   and the shell prompt rows in history, strict comparison). Fixes, in order of preference: an
   upstream formatter option to emit `30–37`/`90–97` for indices under 16; rewriting `38;5;N` (N < 16)
   in the daemon, which brightens a program's own bold `38;5;4` that should not be brightened (rare);
   or turning `drawBoldTextInBrightColors` off in Tervin. The last one changes how every pane looks.
3. **Images are not re-emitted.** The formatter writes text. Sixel or kitty images on screen at the
   attach are lost, as they are today. Not tested.
4. **Character widths.** libghostty uses its own Unicode tables (uucode), and Tervin's xterm.js uses
   `@xterm/addon-unicode-graphemes`. CJK, a precomposed `é` and a combining `é` round-tripped without
   differences against xterm.js's default width tables. Emoji with modifiers, and the graphemes addon
   specifically, were **not verified**.

## 4. The spike

Under `spike/`, outside the workspace:

- `src/main.rs`, `roundtrip`. Pane A takes 400 KiB of `cargo build`-style output, one line of CJK,
  combining characters and an OSC 8 link, `vim src/main.rs`, and then a 600 KiB vim-like session. The
  session is `?1049h`, a full draw of 40 rows, then partial keystroke repaints, whole-line repaints
  kept near the top, rare scroll-region scrolls and status-line updates. The last full draw is about
  600 KiB old. Pane B is fed 1 MiB of unrelated output meanwhile, the issue's "another pane". A model
  per pane makes B irrelevant, which is the point. All of it goes in as 32 KiB chunks, like the pump's
  flushes. Then:
  - inside libghostty: a fresh terminal fed the reattach bytes equals pane A in plain text, styled
    VT, cursor and screen. After `?1049l` has gone to both, the primary screen and scrollback are
    equal too. All of this is asserted.
  - it writes `stream.bin` (the whole history), `ghostty-attach.bin`, `vt100-attach.bin`, and
    `suffix-attach.bin` (the last 256 KiB cut at a 32 KiB chunk edge, which is what a byte ring
    replays).
- `xterm/compare.mjs`. Headless xterm.js 6.0.0 (`@xterm/headless`, installed only into the scratch
  directory) is fed `stream.bin` as the truth and each payload into its own terminal. It compares every
  cell (characters, width, foreground and background colour and mode, bold, italic, dim, underline,
  inverse) and the cursor. It does this on the visible screen, and then again after `?1049l` over the
  whole primary buffer including scrollback.

Results (`results/compare.txt`; "loose" treats 16-colour mode and 256-colour mode for the same index under 16
as one, as explained in item 2 above):

| Payload | Bytes | Screen after attach | Visible rows wrong (strict / loose) | Cursor | After `:q`: rows kept / rows wrong (loose) |
|---|---|---|---|---|---|
| Tervin today | 0 | blank, with `ALTERNATE_SCREEN_REPLAY` | 40 / 40 (nothing drawn) | — | 0 of 4,520 |
| Last 256 KiB of bytes | 237,799 | **normal** (the `?1049h` was evicted) | 31 / 31 | right | 43 of 4,520 / 43 |
| `vt100` `state_formatted()` | 19,255 | **normal** | 0 / 0 | right | 40 of 4,520 / 40 |
| **libghostty-vt**, primary and then alternate | 491,692 | alternate | 8 / **0** | right | **4,520 of 4,520 / 0** |

Formatting at the attach took 3–4 ms for this pane (`results/roundtrip.txt`). A full 10,000-line scrollback formatted to
969 KiB in 1.6 ms (`results/bench.txt`).

The spike does **not** run real `vim` through Tervin's daemon and window. That end-to-end
demonstration, the issue's "Done when", is step 5 of the plan, and needs the daemon change it
describes. The workload above is synthetic and was written so the byte ring fails the same way a
real editor makes it fail.

Reproduce: see "Reproducing" at the end.

## 5. The alternatives, on the same questions

| | libghostty-vt 1.1.0 | `vt100` 0.18.1 | `alacritty_terminal` 0.26.0 | `wezterm-term` |
|---|---|---|---|---|
| Licence | MIT, linked dependencies MIT/Apache/BSD | MIT | Apache-2.0 | MIT (in-tree `term/Cargo.toml`) |
| Published | release tarballs and a signed XCFramework, semver C ABI | crates.io, 2026-10-19 | crates.io, 2026-04-06 | **not on crates.io**, version 0.1.0 inside the wezterm monorepo. It would be a git dependency, which `cargo deny`'s `sources` check exists to catch |
| Build | Zig 0.17, or the prebuilt static library. +1.5 MiB | pure Rust | pure Rust | pure Rust, pulls termwiz and the wezterm-* crates |
| Throughput, build log (ns/byte, two runs) | **0.94–1.10** (867–1,018 MiB/s) | 10.6–11.3 (84–90 MiB/s) | 4.0–4.1 (234–239 MiB/s) | not measured |
| Throughput, vim edits (ns/byte, two runs) | **2.5–2.6** (371–387 MiB/s) | 6.4–6.5 (148–150 MiB/s) | 3.7–3.9 (248–257 MiB/s) | not measured |
| RSS per pane, 1,000 lines, 120×40 | **1.2 MiB** | 4.1 MiB | 3.4 MiB | not measured |
| RSS per pane, 10,000 lines | 10.2 MiB | 35.7 MiB | 32.0 MiB | not measured |
| Re-emits the screen as VT | yes, with modes, cursor, OSC 8, OSC 7, charsets | visible screen only (`state_formatted`). Does not emit `?1049h` | **no serialiser**. Tervin would write one over `Grid` | not verified (termwiz has surface diffing. Whether it covers a whole `Terminal` with scrollback was not checked) |
| Re-emits scrollback | yes | no | no | not verified |
| Both screens at an attach | yes, through an in-memory snapshot copy | no | n/a | not verified |
| Resize | reflows the primary screen | no reflow | reflows | reflows (from wezterm's behaviour; not read) |

## 6. Recommendation, smallest plan, and cost

**Recommendation: go, with libghostty-vt.** It is the only candidate that hands back what the window
needs without Tervin writing a serialiser. It is also the cheapest of the three in both CPU and memory
in the measurements here. The remaining risks are the colour-form difference (item 2 in section 3),
which is known and can be fixed, and a C dependency in the release build, which static linking from
the signed prebuilt library keeps small.

**Smallest plan** (each step can be reviewed on its own. The protocol is a protected surface under
CLAUDE.md, so step 3 needs the Codex review):

1. **Link.** Add `crates/terminal-core/src/daemon/vt.rs` (or a tiny `-sys` crate) with the fourteen
   declarations above, written by hand rather than with bindgen. Add a `build.rs` that links
   `libghostty-vt.a` from `GHOSTTY_VT_LIB_DIR`, plus `scripts/libghostty-vt.sh`, which downloads the
   pinned 1.1.0 XCFramework into `target/`, checks the sha256 pinned in the script, and prints the
   directory. CI runs the script. Add the licence texts to the third-party notice.
2. **Model.** `Backlog` gains a `Screen` holding one libghostty terminal per pane. It is fed in
   `Backlog::record`, under the lock `on_event` already holds across the broadcast, so the ordering
   argument in `attach` carries over unchanged. It is created from `SpawnConfig.cols/rows`, resized in
   the `Resize` handler, and freed when the pane is forgotten. History is limited to **1,000 lines**.
   That limit is the memory decision. 10,000 lines, xterm's own setting, costs 10 MiB a pane.
3. **Attach.** `replay` sends the model's VT (extras every one but the palette; the primary screen
   first through a snapshot copy when the alternate screen is up) as one or more chunks carrying no
   signals. Then `Replayed { bytes, missing }` as today. `missing` now names only what the model did
   not keep, such as history beyond 1,000 lines or images. The raw byte ring stays as the fallback
   when the formatter returns an error, so `ALTERNATE_SCREEN_REPLAY` is only reached then. Bump
   `PROTOCOL_VERSION` to 7. An app on version 6 would show the first full-screen replay as if it were
   a byte suffix, and the version-skew refusal tests already in `crates/terminal-core/tests/daemon_server.rs` show the pattern to follow.
4. **Colour form.** Ask upstream for the 16-colour form. Until then, rewrite `38;5;N`/`48;5;N` with
   N < 16 back to the short form in the daemon's output, with a test that names the trade it makes.
5. **Prove it.** A `terminal-core` test feeds the spike's workload through a real `Supervisor`,
   attaches, and compares the bytes against a model fed the whole stream. Then the issue's own e2e
   check: `vim` in a daemon pane, close the window, write 1 MiB to another pane, reattach, and the
   screen is intact with no keypress. Show today's blank pane first. Record the go in
   `docs/ARCHITECTURE.md`, replacing "The replay is bytes, and there is no screen model behind it", in
   the same commit as the change. "Blocks resume from the reattach" is not changed by any of this.

**Cost in the daemon:**

- **Memory per pane** (`results/rss.txt`), by RSS delta over 50 panes, 120×40, each fed 4 MiB of build output:
  **1.2 MiB** at 1,000 lines, 2.4 MiB at 2,000, 10.2 MiB at 10,000. libghostty's own counts are 0.8,
  2.0 and 10.0 MiB. Its pages are about 400 KB, so memory grows in steps of that size. A pane that has
  printed 16 KiB costs about 0.2 MiB of process RSS (libghostty counts 0.4 MiB). An alternate screen adds about
  400 KiB while it is up. For comparison, today's backlog costs at most 256 KiB a pane. At the
  proposed 1,000 lines, 50 panes cost about **60 MiB** instead of 12.5 MiB.
  `ghostty_terminal_compress(FULL)` lowered libghostty's own count to 415 KiB (1,000 lines) and
  779 KiB (10,000 lines). The process's RSS **did not fall** in the same run, presumably because freed
  pages stay resident until the OS needs them. Whether compression gives memory back under real
  pressure is **not verified**, so the budget should not rely on it.
- **CPU per byte**, fed in 32 KiB chunks on the pump thread: **1.0 ns/byte** for build output and
  **2.6 ns/byte** for escape-heavy full-screen output. That is about 33–85 µs per 32 KiB flush, against
  a pump that already coalesces for 6 ms. At a sustained 100 MiB/s, which is above anything a shell
  prints, it is about 10–26 % of one core.
- **At an attach**: 3–4 ms to format one pane, payload ≈ size of the kept history with SGR (0.5 MiB
  here for 4,520 rows; under `MAX_FRAME_BYTES` = 4 MiB, but sent as several chunks to keep frames
  small).
- **Binary**: +1.5 MiB per architecture. **Build**: no Zig with the prebuilt library, 91 s with it.

## Reproducing

From the worktree root. Everything stays under `target/vt-spike/`:

```sh
S=$PWD/target/vt-spike; mkdir -p $S/dl && cd $S/dl
for f in SHA256SUMS libghostty-vt-1.1.0.tar.gz libghostty-vt-1.1.0-deps.tar.gz ghostty-vt-1.1.0.xcframework.zip; do
  curl -fsSLO https://release.files.ghostty.org/libghostty-vt/1.1.0/$f; done
curl -fsSLO https://ziglang.org/download/0.17.1/zig-aarch64-macos-0.17.1.tar.xz
shasum -a 256 -c SHA256SUMS --ignore-missing
cd $S && tar -xJf dl/zig-aarch64-macos-0.17.1.tar.xz && tar -xzf dl/libghostty-vt-1.1.0.tar.gz && tar -xzf dl/libghostty-vt-1.1.0-deps.tar.gz
cd libghostty-vt-1.1.0 && mkdir -p $S/zcache && DESTDIR=$S/pkg ZIG_GLOBAL_CACHE_DIR=$S/zcache \
  $S/zig-aarch64-macos-0.17.1/zig build --prefix /usr --system ../libghostty-vt-1.1.0-deps -Doptimize=ReleaseFast -Dcpu=baseline
mkdir -p $S/static && cp $S/pkg/usr/lib/libghostty-vt.a $S/static/   # or the XCFramework's macos-arm64_x86_64/
cd <worktree>/specs/336-vt-in-daemon/spike
GHOSTTY_VT_LIB_DIR=$S/static CARGO_TARGET_DIR=$S/cargo cargo build --release
$S/cargo/release/vt-spike-336 roundtrip $S/out
(mkdir -p $S/js && cd $S/js && npm init -y >/dev/null && npm install @xterm/headless@6.0.0)
XTERM_HEADLESS=$S/js/package.json node xterm/compare.mjs $S/out
$S/cargo/release/vt-spike-336 bench
SPIKE_SCROLLBACK=1000 $S/cargo/release/vt-spike-336 rss ghostty 50 4096   # also vt100, alacritty; SPIKE_COMPRESS=1
```

The directory holding the static library must not also contain the dylib, or the linker picks the
dylib.
