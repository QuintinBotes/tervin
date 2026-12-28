# Tervin shell integration — nushell
#
# nushell draws OSC 133 prompt marks and an OSC 7 directory of its own, and neither carries
# this pane's signature, so Tervin counts none of them (#161). Where this shell was given the
# pane's secret, the hook turns nushell's own off and writes signed ones in their place, with
# the submitted command line, which nushell never states. Where it was not, in a second
# nushell for one, nushell's own marks are left alone and Tervin says they are not signed.
#
# The secret stays in the closures below. Nothing that is in `$env` could hold it: `$env` is
# the environment, and every program nushell starts is given it.
#
# The directory is percent-encoded: every byte outside A-Za-z0-9/ is written %XX, so no
# directory name can end the sequence and write a mark of its own. The host is written only
# when every byte is in A-Za-z0-9._-, and as `localhost` otherwise.
#
# Disable with: $env.TERVIN_SHELL_INTEGRATION = '0'

# Ahead of the load guard, because a nested nushell inherits `TERVIN_NU_LOADED` with the
# vendor directory and still draws its own title. The title and OSC 9;9 carry the directory
# raw: a directory named with a BEL and a prompt mark writes the mark through either (#212).
# A user autoload file runs after this one and can turn them back on. An empty title at each
# prompt stands in for nushell's, so a title a finished program set is cleared and the tab
# falls back to the directory Tervin already has.
if (($env.TERM_PROGRAM? | default '') == 'Tervin') and (($env.TERVIN_SHELL_INTEGRATION? | default '1') != '0') {
    $env.config.shell_integration.osc2 = false
    $env.config.shell_integration.osc9_9 = false
    $env.config.hooks.pre_prompt = (
        $env.config.hooks.pre_prompt | append {|| print -n "\u{1b}]2;\u{7}" }
    )
}

# `;sig=<count>.<a>.<b>`: HalfSipHash-2-4 over the count and the kind of mark, which is 65 to
# 68 for A to D, 77 for 7373 and 55 for the directory.
def __tervin_sig [key: list<int>, count: int, kind: int] {
    let f = 0xffffffff
    mut m = $count * 256 + $kind
    mut v0 = $key.0
    mut v1 = $key.1 | bits xor 0xee
    mut v2 = $key.0 | bits xor 0x6c796765
    mut v3 = $key.1 | bits xor 0x74656462 | bits xor $m
    mut a = 0
    for r in 1..12 {
        $v0 = ($v0 + $v1) | bits and $f
        $v1 = ($v1 * 32 + $v1 // 134217728) | bits and $f | bits xor $v0
        $v0 = ($v0 * 65536 + $v0 // 65536) | bits and $f
        $v2 = ($v2 + $v3) | bits and $f
        $v3 = ($v3 * 256 + $v3 // 16777216) | bits and $f | bits xor $v2
        $v0 = ($v0 + $v3) | bits and $f
        $v3 = ($v3 * 128 + $v3 // 33554432) | bits and $f | bits xor $v0
        $v2 = ($v2 + $v1) | bits and $f
        $v1 = ($v1 * 8192 + $v1 // 524288) | bits and $f | bits xor $v2
        $v2 = ($v2 * 65536 + $v2 // 65536) | bits and $f
        if $r == 2 { $v0 = $v0 | bits xor $m; $m = 0x04000000; $v3 = $v3 | bits xor $m }
        if $r == 4 { $v0 = $v0 | bits xor $m; $v2 = $v2 | bits xor 0xee }
        if $r == 8 { $a = $v1 | bits xor $v3; $v1 = $v1 | bits xor 0xdd }
    }
    $";sig=($count).($a).($v1 | bits xor $v3)"
}

# The count is in `$env` because a hook can change nothing else, and it is not a secret.
def --env __tervin_mark [key: list<int>, payload: string, kind: int] {
    $env.TERVIN_NU_COUNT = ($env.TERVIN_NU_COUNT | into int) + 1
    print -n $"\u{1b}]($payload)(__tervin_sig $key $env.TERVIN_NU_COUNT $kind)\u{7}"
}

# Tervin leaves the secret in a private file and names the file here. Read and removed before
# the switch is looked at, so that no later program finds it.
let __tervin_file = ($env.TERVIN_MARK_KEY? | default '')
hide-env --ignore-errors TERVIN_MARK_KEY

if $__tervin_file != '' and ($__tervin_file | path exists) {
    let key = (open --raw $__tervin_file | str trim | split row ' ' | into int)
    rm --force --permanent $__tervin_file

    if (($env.TERM_PROGRAM? | default '') == 'Tervin') and (($env.TERVIN_SHELL_INTEGRATION? | default '1') != '0') {
        # Sourcing this file by hand as well as through the autoload directory finds no file
        # the second time, so the hooks are appended once.
        $env.TERVIN_NU_LOADED = '1'
        $env.TERVIN_NU_COUNT = 0
        $env.TERVIN_NU_RUNNING = '0'
        $env.config.shell_integration.osc133 = false
        $env.config.shell_integration.osc7 = false

        let named = (sys host | get hostname? | default '')
        let host = if $named =~ '\A[A-Za-z0-9._-]+\z' { $named } else { 'localhost' }

        # Appended rather than assigned. nushell runs the user's config.nu before any autoload
        # file, so whatever hooks they installed are already in this list.
        $env.config.hooks.pre_prompt = (
            $env.config.hooks.pre_prompt | append {||
                let status = $env.LAST_EXIT_CODE
                if $env.TERVIN_NU_RUNNING == '1' {
                    __tervin_mark $key $"133;D;($status)" 68
                    $env.TERVIN_NU_RUNNING = '0'
                }
                let path = ($env.PWD | split row '/' | each {|part| $part | url encode --all } | str join '/')
                __tervin_mark $key $"7;file://($host)($path)" 55
                # What this shell's programs run in (#1010): names and paths, for a label. `which` is
                # nushell's own, and says when a definition or an alias comes before any file. In a
                # `try`, so that a value nobody thought of costs the label and not the prompt.
                let runs_in = try {
                    let node = (which node | where type == 'external' | get --optional 0.path | default '')
                    let kube = ($env.KUBECONFIG? | default '')
                    let kube = if $kube == '' { $"($env.HOME? | default '')/.kube/config" } else { $kube }
                    [
                        [name value];
                        [venv ($env.VIRTUAL_ENV? | default '')] [conda ($env.CONDA_DEFAULT_ENV? | default '')]
                        [node $node] [kube $kube]
                    ] | each {|pair|
                        # Your `ENV_CONVERSIONS` can have made a list of the files.
                        let value = ([$pair.value] | flatten | str join ':')
                        # Left out rather than cut: half a path is another path.
                        let value = if ($value | str length) > 1024 { '' } else { $value | url encode --all }
                        $";($pair.name)=($value)"
                    } | str join
                } catch { '' }
                if $runs_in != '' { __tervin_mark $key $"7373($runs_in)" 77 }
                __tervin_mark $key '133;A' 65

                # The end of the prompt goes on whichever indicator nushell draws last.
                let sig = (__tervin_sig $key (($env.TERVIN_NU_COUNT | into int) + 1) 66)
                $env.TERVIN_NU_COUNT = ($env.TERVIN_NU_COUNT | into int) + 1
                let end = $"\u{1b}]133;B($sig)\u{7}"
                # What was there first is kept and asked at each drawing, because it can be a
                # closure, or be unset for `$env.config.prompt` to decide.
                # A variable each: nushell 0.118 gives a closure kept in one record a code of 0.
                for row in [
                    [name kept setting];
                    [PROMPT_INDICATOR TERVIN_NU_INDICATOR indicator]
                    [PROMPT_INDICATOR_VI_INSERT TERVIN_NU_VI_INSERT vi_insert]
                    [PROMPT_INDICATOR_VI_NORMAL TERVIN_NU_VI_NORMAL vi_normal]
                ] {
                    let now = ($env | get --optional $row.name)
                    let ours = ($now | describe) == 'closure' and (view source $now | str contains '__tervin_drawn')
                    if not $ours {
                        load-env {$row.kept: $now}
                    }
                    let own = ($env | get --optional $row.kept)
                    let own = if $own == null { $env.config | get --optional prompt | get --optional $row.setting } else { $own }
                    let __tervin_drawn = if ($own | describe) == 'closure' { $own } else { {|| $own | default '> ' } }
                    load-env {$row.name: {|| (do $__tervin_drawn) + $end }}
                }
            }
        )

        $env.config.hooks.pre_execution = (
            $env.config.hooks.pre_execution | append {||
                # Base64 because a command line may contain `;`, a newline, or a quote, all of
                # which would otherwise end the escape sequence early.
                __tervin_mark $key $"7373;cmd=((commandline) | encode base64);shell=nu" 77
                __tervin_mark $key '133;C' 67
                $env.TERVIN_NU_RUNNING = '1'
            }
        )
    }
}
