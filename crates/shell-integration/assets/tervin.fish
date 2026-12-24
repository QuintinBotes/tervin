# Tervin shell integration — fish
#
# fish provides real events, so this is the simplest of the four: no traps, no
# prompt-string surgery beyond wrapping fish_prompt.
#
# The directory in OSC 7 is percent-encoded with fish's own `string escape
# --style=url`, which leaves A-Za-z0-9/._~- as they are and writes every other byte
# as %XX, so no directory name can end the sequence and write a prompt mark of its
# own. The host is fish's `$hostname`, not the `hostname` command this used to run at
# every prompt, and it is written only when every byte is in A-Za-z0-9._-, as
# `localhost` otherwise, so a remote host named outside that set reads as this
# machine. A path byte that is not part of valid UTF-8 is written as its %XX and
# Tervin's percent-decoder records it as U+FFFD; before the encoding, such a byte
# went out raw and the parser recorded no directory at all.
#
# Needs fish 3.0: fish's CHANGELOG.rst puts `string escape --style=url` in 2.7b1 and
# `$hostname` in 3.0b1. Checked by reading fish (its changelog, and round 1 of spec
# 037's review read the encoder in 4.0.2's source); no fish has run this file's
# encoding, because the machine its tests ran on had none.
#
# Disable with: set -gx TERVIN_SHELL_INTEGRATION 0

status is-interactive; or exit 0
test "$TERM_PROGRAM" = "Tervin"; or exit 0
test "$TERVIN_SHELL_INTEGRATION" = "0"; and exit 0
set -q __tervin_loaded; and exit 0
set -g __tervin_loaded 1

function __tervin_osc
    printf '\033]%s\007' $argv[1]
end

function __tervin_b64
    printf '%s' $argv[1] | base64 | tr -d '\n'
end

function __tervin_report_cwd
    # Quoted, so an unset `$hostname` is one empty argument rather than none, which
    # would leave `string` reading the terminal. `\z` rather than `$`, which also
    # matches before a final newline.
    set -l host localhost
    string match -qr '^[A-Za-z0-9._-]+\z' -- "$hostname"; and set host $hostname
    set -l encoded (string escape --style=url -- "$PWD")
    __tervin_osc "7;file://$host$encoded"
end

function __tervin_report_git
    test "$TERVIN_REPORT_GIT" = "1"; or return 0
    set -l branch (command git rev-parse --abbrev-ref HEAD 2>/dev/null)
    test -n "$branch"; and __tervin_osc "7373;branch="(__tervin_b64 "$branch")
end

function __tervin_preexec --on-event fish_preexec
    set -g __tervin_executing 1
    __tervin_osc "7373;cmd="(__tervin_b64 "$argv[1]")";shell=fish"
    __tervin_osc "133;C"
end

function __tervin_postexec --on-event fish_postexec
    __tervin_osc "133;D;$status"
    set -e __tervin_executing
end

# fish has no precmd event, so wrap fish_prompt: emit the prompt-start mark
# before the user's prompt renders and the prompt-end mark after it.
if not functions -q __tervin_original_fish_prompt
    functions -c fish_prompt __tervin_original_fish_prompt

    function fish_prompt
        __tervin_report_cwd
        __tervin_report_git
        __tervin_osc "133;A"
        __tervin_original_fish_prompt
        __tervin_osc "133;B"
    end
end

__tervin_report_cwd
__tervin_osc "133;A"
