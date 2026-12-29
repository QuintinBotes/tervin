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
# Needs fish 3.2, whose `math` is the first with `bitxor`. An older one writes unsigned marks,
# and Tervin then says the pane's marks are not signed. Run against fish 4.10.0 (#161); older ones only by reading.
#
# Disable with: set -gx TERVIN_SHELL_INTEGRATION 0

# Take the secret this shell signs its marks with, before anything else can (#161). Tervin
# leaves it in a private file and names the file here. It goes into variables that are never
# exported, and the file goes at once, so no program this shell starts is given it.
if set -q TERVIN_MARK_KEY
    read -gu -d ' ' __tervin_k0 __tervin_k1 <$TERVIN_MARK_KEY 2>/dev/null
    command rm -f $TERVIN_MARK_KEY
    set -e TERVIN_MARK_KEY
end

set -l __tervin_xor (math "bitxor(1, 2)" 2>/dev/null)
test "$__tervin_xor" = 3; or set -e __tervin_k0

status is-interactive; or exit 0
test "$TERM_PROGRAM" = "Tervin"; or exit 0
test "$TERVIN_SHELL_INTEGRATION" = "0"; and exit 0
set -q __tervin_loaded; and exit 0
set -g __tervin_loaded 1
set -g __tervin_count 0

function __tervin_osc
    printf '\033]%s\007' $argv[1]
end

# Write one mark, signed: `;sig=<count>.<a>.<b>`, HalfSipHash-2-4 over the count and the kind
# of mark. $argv[1] is the payload and $argv[2] the kind's character code: 65 to 68 for A to D,
# 77 for 7373, 55 for the directory. `math` is a builtin, so this starts no process, and it
# counts in doubles, which hold every value here exactly. A shell that was given no secret
# writes the mark bare, and Tervin then says the pane's marks are not signed.
function __tervin_mark
    if test -z "$__tervin_k0"
        __tervin_osc $argv[1]
        return
    end
    set -g __tervin_count (math "$__tervin_count + 1")
    set -l m (math "$__tervin_count * 256 + $argv[2]")
    set -l v0 $__tervin_k0
    set -l v1 (math "bitxor($__tervin_k1, 238)")
    set -l v2 (math "bitxor($__tervin_k0, 1819895653)")
    set -l v3 (math "bitxor(bitxor($__tervin_k1, 1952801890), $m)")
    set -l a
    for r in 1 2 3 4 5 6 7 8 9 10 11 12
        set v0 (math "($v0 + $v1) % 4294967296")
        set v1 (math "bitxor(($v1 * 32) % 4294967296 + floor($v1 / 134217728), $v0)")
        set v0 (math "($v0 * 65536) % 4294967296 + floor($v0 / 65536)")
        set v2 (math "($v2 + $v3) % 4294967296")
        set v3 (math "bitxor(($v3 * 256) % 4294967296 + floor($v3 / 16777216), $v2)")
        set v0 (math "($v0 + $v3) % 4294967296")
        set v3 (math "bitxor(($v3 * 128) % 4294967296 + floor($v3 / 33554432), $v0)")
        set v2 (math "($v2 + $v1) % 4294967296")
        set v1 (math "bitxor(($v1 * 8192) % 4294967296 + floor($v1 / 524288), $v2)")
        set v2 (math "($v2 * 65536) % 4294967296 + floor($v2 / 65536)")
        switch $r
            case 2
                set v0 (math "bitxor($v0, $m)")
                set m 67108864
                set v3 (math "bitxor($v3, $m)")
            case 4
                set v0 (math "bitxor($v0, $m)")
                set v2 (math "bitxor($v2, 238)")
            case 8
                set a (math "bitxor($v1, $v3)")
                set v1 (math "bitxor($v1, 221)")
        end
    end
    __tervin_osc "$argv[1];sig=$__tervin_count.$a."(math "bitxor($v1, $v3)")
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
    __tervin_mark "7;file://$host$encoded" 55
end

function __tervin_report_git
    test "$TERVIN_REPORT_GIT" = "1"; or return 0
    set -l branch (command git rev-parse --abbrev-ref HEAD 2>/dev/null)
    test -n "$branch"; and __tervin_mark "7373;branch="(__tervin_b64 "$branch") 77
end

# Say what this shell's programs run in (#1010): the Python environment, the `node` a line would
# start, and the files `kubectl` would read. Only names and paths, for a label: Tervin looks at the
# files, off the prompt. Builtins only, because it runs at every prompt.
function __tervin_report_env
    # Nothing behind a function or an alias of yours, which comes before any file. One that is still
    # to be loaded is looked for by its file, because asking fish for it would run that file.
    set -l node ''
    set -l yours
    for dir in $fish_function_path
        test -e "$dir/node.fish"; and set yours 1
    end
    if test -z "$yours"
        functions -q node; or set node (command -s node)
    end
    # Not one you set without exporting it, which `kubectl` is not given.
    set -l kube "$HOME/.kube/config"
    set -qx KUBECONFIG; and test -n "$KUBECONFIG"; and set kube "$KUBECONFIG"
    set -l all 7373
    for pair in "venv=$VIRTUAL_ENV" "conda=$CONDA_DEFAULT_ENV" "node=$node" "kube=$kube"
        set -l kv (string split -m 1 = -- $pair)
        # Left out rather than cut: half a path is another path.
        test (string length -- $pair) -le 1024; or set kv[2] ''
        set all "$all;$kv[1]="(string escape --style=url -- "$kv[2]")
    end
    __tervin_mark $all 77
end

function __tervin_preexec --on-event fish_preexec
    set -g __tervin_executing 1
    __tervin_mark "7373;cmd="(__tervin_b64 "$argv[1]")";shell=fish" 77
    __tervin_mark "133;C" 67
end

function __tervin_postexec --on-event fish_postexec
    __tervin_mark "133;D;$status" 68
    set -e __tervin_executing
end

# fish has no precmd event, so wrap fish_prompt: emit the prompt-start mark
# before the user's prompt renders and the prompt-end mark after it.
if not functions -q __tervin_original_fish_prompt
    functions -c fish_prompt __tervin_original_fish_prompt

    function fish_prompt
        __tervin_report_cwd
        __tervin_report_git
        __tervin_report_env
        __tervin_mark "133;A" 65
        __tervin_original_fish_prompt
        __tervin_mark "133;B" 66
    end
end

# With "agent teams" on, Tervin names one directory here, holding a `claude` that runs yours with
# Tervin's stand-in for tmux (#1027). In front of your own PATH, so after your startup files, and
# erased, so a shell on another machine or in a container is handed neither.
if test -n "$TERVIN_AGENT_TEAMS"
    set -gx PATH $TERVIN_AGENT_TEAMS $PATH
    set -e TERVIN_AGENT_TEAMS
end

__tervin_report_cwd
__tervin_mark "133;A" 65
