//! The one line that sets up a shell Tervin did not start: inside `ssh`, `docker exec` or
//! another shell (#994).
//!
//! It is shown whole and sent only on a press, so it is one line of printable ASCII and as short
//! as it can be. It changes the running shell and writes no file. Every mark it makes the shell
//! print ends in `;far=<token>`, which says which offer the mark answers and never that it is true:
//! `block-engine/src/far.rs` says what such a mark may do.
//!
//! The first test makes every other shell pass over it, or stop at it, and the quotes keep them
//! from reading what is inside. The second leaves a shell under `set -a` as it is, where all of
//! this would be handed to every program it starts. bash needs 5.1, the first whose line editor
//! says when it is waiting, and `promptvars`, without which it does not run what `PS0` holds.

/// `TOKEN` is replaced. No `'` inside the quotes, and no `!`, which bash would expand.
///
/// The space in front is what `ignorespace` and `HIST_IGNORE_SPACE` leave out of the history.
/// bash is told to drop the line where it kept it; zsh has no way to.
///
/// In a shell that was set up before, as one in a tmux attached again is, the functions are made
/// again with the new token and are not hooked in twice.
const LINE: &str = concat!(
    r#" [ -n "${BASH_VERSION-}${ZSH_VERSION-}" ] && [ -n "${-##*a*}" ] && eval '"#,
    r#"__tervin_far() { printf "\033]%s;far=TOKEN\007" "$1"; }; "#,
    r#"__tervin_far_text() { printf %s "$1" | base64 | tr -d "\n"; }; "#,
    r#"__tervin_far_prompt() { local s=$?; "#,
    r#"[ -z "${BASH_VERSION-}" ] || { __tervin_far_last="$(HISTTIMEFORMAT= history 1)"; export -n __tervin_far_last; }; "#,
    r#"__tervin_far "133;D;$s"; __tervin_far "133;A"; "#,
    r#"[[ "$PS1" == *far=TOKEN* ]] || PS1="$PS1$__tervin_far_open$(__tervin_far "133;B")$__tervin_far_close"; "#,
    r#"return $s; }; "#,
    r#"if [ -n "${__tervin_far_open-}" ]; then :; "#,
    r#"elif [ -n "${ZSH_VERSION-}" ]; then __tervin_far_open="%{" __tervin_far_close="%}"; "#,
    r#"__tervin_far_ran() { __tervin_far "7373;cmd=$(__tervin_far_text "$1")"; __tervin_far "133;C"; }; "#,
    r#"precmd_functions+=(__tervin_far_prompt); preexec_functions+=(__tervin_far_ran); "#,
    r#"elif [ "${BASH_VERSINFO[0]}${BASH_VERSINFO[1]}" -ge 51 ] && shopt -q promptvars; then __tervin_far_open="\[" __tervin_far_close="\]"; "#,
    r#"__tervin_far_ran() { local e="$(HISTTIMEFORMAT= history 1)" k=entry; "#,
    r#"[[ "$e" == "$__tervin_far_last" ]] && k=again; "#,
    r#"__tervin_far "7373;$k=$(__tervin_far_text "$e")"; __tervin_far "133;C"; }; "#,
    r#"PROMPT_COMMAND="__tervin_far_prompt${PROMPT_COMMAND:+;$PROMPT_COMMAND}"; "#,
    r#"PS0="${PS0-}\$(__tervin_far_ran)"; export -n PROMPT_COMMAND PS0; fi; "#,
    r#"[ -z "${BASH_VERSION-}" ] || case "$(history 1)" in *far=TOKEN*) history -d -1;; esac'"#,
);

/// The line for one offer. `token` is hexadecimal, so it needs no quoting.
pub fn line(token: &str) -> String {
    debug_assert!(token.bytes().all(|b| b.is_ascii_hexdigit()));
    LINE.replace("TOKEN", token)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_line_is_one_visible_line_that_other_shells_pass_over() {
        let line = line("0123abcd");
        assert!(line.bytes().all(|b| (0x20..0x7f).contains(&b)), "{line}");
        assert!(!line.contains("TOKEN") && !line.contains('!'), "{line}");
        assert_eq!(line.matches('\'').count(), 2, "{line}");

        for shell in ["/bin/sh", "dash", "fish"] {
            // macOS's `sh` is a bash 3.2, which is older than the line sets up.
            let Ok(run) = std::process::Command::new(shell)
                .arg("-c")
                .arg(&line)
                .output()
            else {
                continue;
            };
            // fish says it cannot read the first test, and runs none of the line.
            assert!(
                run.stdout.is_empty() && (shell == "fish" || run.stderr.is_empty()),
                "{shell} did something with the line: {run:?}"
            );
        }
    }
}
