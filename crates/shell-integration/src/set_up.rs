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

/// `TOKEN` is replaced. No `'` inside the quotes, and no `!` but in `$!`: a shell that expands one
/// does not inside them.
///
/// The space in front is what `ignorespace` and `HIST_IGNORE_SPACE` leave out of the history.
/// bash is told to drop the line where it kept it; zsh has no way to.
///
/// In a shell that was set up before, as one in a tmux attached again is, the functions are made
/// again with the new token and are not hooked in twice.
///
/// **The key runs the completions that shell has, in a process of its own**, so nothing they set is
/// left in the shell, and what is typed meanwhile waits. That process is ended with everything it
/// started once three seconds are over, also after a Control-C. It reads and prints nothing at the
/// prompt; what it found is printed as one mark, with the line it was found for. In zsh `compadd`
/// is stood in for there, which is how what compsys would list is had without it being listed, and
/// compsys is loaded there where that shell has not, without its dump file. bash has no way to ask
/// for what Tab would, so what `complete` registered is called as bash calls it, with the line cut
/// at blanks only.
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
    // The key that asks for completions (#1033): `far::ASK_KEY`. A line that holds a substitution or
    // more than one row, a cursor inside a word, and vi's command mode are answered with `-s`; one
    // that took too long with `-`. zsh would expand a `!!` before it completes, and gives a child a
    // group of its own only under `monitor`, so both are set while it is asked. The last
    // `eval` is for bash 3.2 as `sh`, which cannot read `<(` and has to pass over all of this.
    r#"[ -z "${__tervin_far_open-}" ] || { "#,
    r#"__tf_work() { local x w p="${BASHPID-${sysparams[pid]-}}"; "#,
    r#"{ sleep 3; [ -z "$p" ] || kill -9 -$p; } >/dev/null 2>&1 & w=$!; "#,
    r#"x="$(__tf_offers "$1" 2>/dev/null </dev/null | head -n 201 | head -c 9001; echo .)"; "#,
    r#"kill -9 $w 2>/dev/null; __tervin_far_text "$x"; echo; }; "#,
    r#"__tf_answer() { local x=-s; case "${2:0:1}:$3:$1$2" in [^[:blank:]]:*|*:vicmd:*|*:vi-command:*|*[\`\([:cntrl:]]*|*\$\{*) ;; "#,
    r#"*) eval "IFS= read -r -t 4 x < <(__tf_start \"\$1\") || x=-";; esac; "#,
    r#"__tervin_far "7373;offers=$(__tervin_far_text "$1"):$x"; }; "#,
    r#"if [ -n "${ZSH_VERSION-}" ]; then zmodload zsh/system 2>/dev/null; __tf_start() { __tf_work "$1"; }; "#,
    r#"__tf_offers() { compadd() { "#,
    r#"case "${@[1,(i)(-|--)]}" in *-[OAD]\ *) builtin compadd "$@"; return;; esac; "#,
    r#"local -a h; local -A p; builtin compadd -A h "$@"; zparseopts -E P:=p p:=p; "#,
    r#"(( ${#h} )) && print -rlu 3 -- "$IPREFIX${p[-P]-}${p[-p]-}"$^h; }; "#,
    r#"[ -n "${functions[_main_complete]-}" ] || { autoload -Uz compinit; compinit -D -i; }; _main_complete 3>&1 >/dev/null; }; "#,
    r#"__tf_in() { __tf_answer "$l" "$RBUFFER" "$KEYMAP"; compstate[insert]= compstate[list]=; }; "#,
    r#"__tf_ask() { setopt localoptions nobanghist monitor; local l="$PREBUFFER$LBUFFER"; zle __tf_in; return 0; }; "#,
    r#"zle -C __tf_in complete-word __tf_in; zle -N __tf_ask; "#,
    r#"for __tf in emacs viins vicmd main; do bindkey -M $__tf "\e[7376~" __tf_ask; done; "#,
    r#"else __tf_start() { set -m; __tf_work "$1" & }; __tf_offers() { local o i c w p f g d x; local -a r; set -f; unset IFS; COMP_WORDS=($1); set +f; "#,
    r#"[[ "$1" == *[[:blank:]] ]] && COMP_WORDS+=(""); COMP_CWORD=$((${#COMP_WORDS[@]}-1)); "#,
    r#"c="${COMP_WORDS[0]}" w="${COMP_WORDS[COMP_CWORD]}"; [ $COMP_CWORD -gt 0 ] || { compgen -c -- "$w"; return; }; "#,
    r#"p="${COMP_WORDS[COMP_CWORD-1]}" COMPREPLY=(); export COMP_LINE="$1" COMP_POINT=${#1} COMP_TYPE=9 COMP_KEY=9; "#,
    r#"for i in 1 2; do o="$(complete -p -- "$c" || complete -p -D)"; f= g= d= r=(); eval "set -- ${o:-x -o default x}"; shift; "#,
    r#"while [ $# -gt 1 ]; do case "$1" in -F) f="$2"; shift;; -C) g="$2"; shift;; "#,
    r#"-o) [[ "$2" == *default ]] && d=1; shift;; *) r+=("$1");; esac; shift; done; "#,
    r#"[ -z "$f" ] || { "$f" "$c" "$w" "$p" >/dev/null; [ $? = 124 ] && continue; }; break; done; "#,
    r#"x="$([ ${#COMPREPLY[@]} = 0 ] || printf "%s\n" "${COMPREPLY[@]}"; [ -z "$g" ] || eval "$g \"\$c\" \"\$w\" \"\$p\""; "#,
    r#"[ ${#r[@]} = 0 ] || compgen "${r[@]}" -- "$w")"; "#,
    r#"if [ -n "$x" ]; then printf "%s\n" "$x"; elif [ -n "$d" ]; then compgen -f -- "$w"; fi; }; "#,
    r#"for __tf in emacs vi-insert vi-command; do "#,
    r#"bind -m $__tf -x "\"\e[7376~\":__tf_answer \"\${READLINE_LINE:0:READLINE_POINT}\" \"\${READLINE_LINE:READLINE_POINT}\" $__tf"; done; fi && "#,
    r#"__tervin_far "7373;asks="; }; "#,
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
        let line = line(&"0123abcd".repeat(4));
        assert!(line.bytes().all(|b| (0x20..0x7f).contains(&b)), "{line}");
        assert!(!line.contains("TOKEN"), "{line}");
        assert!(!line.replace("$!;", "").contains('!'), "{line}");
        // It is read before it is sent, and tmux is given three characters for each of these.
        assert!(line.len() < 4096, "{}", line.len());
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
