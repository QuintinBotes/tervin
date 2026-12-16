# Tervin shell integration — nushell
#
# This hook is deliberately smaller than the others. nushell draws its own OSC 133
# prompt markers and its own OSC 7 working directory, so the boundaries a Block is
# built from already arrive without help. Emitting them a second time here would
# not be redundant, it would be wrong: the block engine would see two prompt starts
# per prompt and cut every Block in half.
#
# What nushell has no equivalent for is the exact submitted command line. Its
# markers say *that* a command started, never *what* it was, which leaves a Block
# labelled with whatever the prompt happened to render. OSC 7373 is that missing
# signal, and supplying it is all this file does.
#
# The working directory is nushell's own OSC 7, turned on below, and Tervin does not
# encode it: the other four hooks percent-encode the directory and check the host, and
# this one writes neither. What round 1 of spec 037's review read in nushell 0.114.1's
# source: its OSC 7 encodes control bytes and non-ASCII but not a literal `%`, so a
# directory named `%41` is recorded as `A`; and with its OSC 2 title on, nushell writes
# the directory raw into the title, so a directory named with a BEL and a prompt mark
# writes the mark through the title even though its OSC 7 is encoded. That is read,
# not observed: a test in `tests/real_shells.rs` prints the whole stream an installed
# nushell writes after such a `cd`, and the machine it was written on had no nushell.
# The OSC 7 is not taken over here (spec 037, plan.md D7). The title is turned off
# below: nushell 0.117 writes it after its own command-start mark, so that name closed
# every Block run in the directory at its start, with status 0 (#212).
#
# Disable with: $env.TERVIN_SHELL_INTEGRATION = '0'

# Ahead of the load guard, because a nested nushell inherits `TERVIN_NU_LOADED` with the
# vendor directory and still draws its own title. OSC 9;9 writes the directory raw too.
# A user autoload file runs after this one and can turn either back on. An empty title
# at each prompt stands in for nushell's, so a title a finished program set is cleared
# and the tab falls back to the directory Tervin already has from OSC 7.
if (($env.TERM_PROGRAM? | default '') == 'Tervin') and (($env.TERVIN_SHELL_INTEGRATION? | default '1') != '0') {
    $env.config.shell_integration.osc2 = false
    $env.config.shell_integration.osc9_9 = false
    $env.config.hooks.pre_prompt = (
        $env.config.hooks.pre_prompt | append {|| print -n "\u{1b}]2;\u{7}" }
    )
}

if (($env.TERM_PROGRAM? | default '') == 'Tervin') and (($env.TERVIN_SHELL_INTEGRATION? | default '1') != '0') and (($env.TERVIN_NU_LOADED? | default '0') != '1') {
    # Sourcing this file by hand as well as through the autoload directory would
    # append the hook twice and report every command twice.
    $env.TERVIN_NU_LOADED = '1'

    # The markers Tervin reads are nushell's own, so a config that turned them off
    # would leave Blocks with no boundaries at all. Set inside the Tervin guard
    # above, so this changes nothing about how nushell behaves anywhere else.
    $env.config.shell_integration.osc133 = true
    $env.config.shell_integration.osc7 = true

    $env.config.hooks.pre_execution = (
        $env.config.hooks.pre_execution | append {||
            # Appended rather than assigned. nushell runs the user's config.nu
            # before any autoload file, so whatever hooks they installed are
            # already in this list and assigning would discard them.
            #
            # Base64 because a command line may contain `;`, a newline, or a quote,
            # all of which would otherwise end the escape sequence early.
            print -n $"\u{1b}]7373;cmd=((commandline) | encode base64);shell=nu\u{7}"
        }
    )
}
