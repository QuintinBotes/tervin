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
# Disable with: $env.TERVIN_SHELL_INTEGRATION = '0'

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
