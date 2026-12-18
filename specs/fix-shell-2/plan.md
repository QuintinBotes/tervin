# fix-shell-2: four shell and socket defects

Protected surfaces touched: the shell-integration hooks (`tervin.bash`, `tervin.nu`). The
socket-directory change (#407) is in `tervin-core::paths`, `ctl.rs` and `daemon.rs`, which are
not on the protected list, and is reviewed with the rest because it decides who may bind.
One review of the built diff, per the owner's rule of 2026-12-10.

## #399 bash: `PROMPT_COMMAND` entries were glob-expanded

`__tervin_is_prompt_entry` split the string form unquoted, so each entry was also expanded
against the working directory: every command paid a directory scan, and a file name could
stand in for an entry. The string is now cut on `;` with parameter expansion, held in the
positional parameters (no caller can make those readonly, so no assignment can abort the
DEBUG trap), after a substring check that answers every command that is no part of the
string at once. The array branch is unchanged. No option is changed, and nothing forks beyond the `$(declare -p ...)` the helper already ran.
Test: `a_bash_prompt_entry_a_file_name_would_match_is_still_told_from_a_typed_command`
(#354's, with a globbing typed command), failed on the old hook on bash 3.2.57.

## #212 nushell: the OSC 2 title carries the directory raw

Observed on nushell 0.117.0: after its own `133;C`, nushell writes `OSC 2` with the directory
raw, so a name holding BEL + `133;D;0` closes the Block at its start. `tervin.nu` sets
`shell_integration.osc2` and `osc9_9` off, ahead of the `TERVIN_NU_LOADED` guard so a nested
nushell does too. A user autoload file runs later and can turn them back on; nushell's stock
prompt still prints the directory (pre-existing, #161's class).
Test: `nushell_s_title_writes_no_mark_out_of_a_directory_name` starts nushell in the directory
(its `cd` refuses a control byte), with stand-in config and data homes and a fixed prompt.

## #407 the temp socket directory

`ensure_dirs` made `$TMPDIR/tervin-<hash>` on every start under a deep home, bound or not, and
nothing removed it. It now makes it at startup only where the temp directory is shared (owner
or mode bits say another account could add a name), and checks one already there as before.
Each binder (`CtlServer::start`, `tervin daemon start`) makes it, with the symlink check, just
before binding. Nothing is removed, so no name a client relies on is ever given up.
Test: `startup_makes_no_temp_socket_directory_that_nothing_binds_in`.

## #161

Raw `$PWD`: fixed earlier (7a2073f). Exit-status forgery from the stream needs signed marks,
a design of its own (see the issue); not attempted here.
