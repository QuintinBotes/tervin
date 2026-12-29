# Tervin shell integration — bash
#
# bash has no native preexec hook, so the command boundary is detected with the
# DEBUG trap. The guards below matter: without them the trap fires for every
# command inside PROMPT_COMMAND and for completion, which would produce phantom
# Blocks.
#
# Works on bash 3.2 (still the system bash on macOS) as well as bash 5.
#
# The directory in OSC 7 is percent-encoded: every byte outside A-Za-z0-9/._~- is
# written %XX, so no directory name can end the sequence and write a prompt mark of
# its own. The host is checked rather than encoded: `$HOSTNAME` is written only when
# every byte is in A-Za-z0-9._-, and as `localhost` otherwise, so a remote host named
# outside that set reads as this machine. A path byte that is not part of valid UTF-8
# is written as its %XX and Tervin's percent-decoder records it as U+FFFD; before the
# encoding, such a byte went out raw and the parser recorded no directory at all.
#
# Disable with: export TERVIN_SHELL_INTEGRATION=0

# Take the secret this shell signs its marks with, before anything else can (#161).
#
# Tervin leaves it in a private file and names the file here. It goes into variables that are
# never exported, and the file goes at once, so no program this shell starts is given it. A
# generated startup file has usually done this already, before your own configuration ran.
if [ -n "${TERVIN_MARK_KEY:-}" ]; then
  { IFS=' ' read -r __tervin_k0 __tervin_k1 < "$TERVIN_MARK_KEY"; } 2>/dev/null
  command rm -f "$TERVIN_MARK_KEY"
  unset TERVIN_MARK_KEY
fi

# tmux gives its own name in TERM_PROGRAM, so there the secret is what says Tervin opened this
# shell.
[[ "${TERM_PROGRAM:-}" == "Tervin" || -n "${__tervin_k0:-}" ]] || return 0
[[ "${TERVIN_SHELL_INTEGRATION:-}" == "0" ]] && return 0
[[ -n "${__tervin_loaded:-}" ]] && return 0
__tervin_loaded=1
# Not exported even under `set -a`. bash cannot hide a variable from `set`; Tervin watches for
# the two printed together and then stops believing them.
export -n __tervin_k0 __tervin_k1
__tervin_count=0
__tervin_sig=""
__tervin_prompt_sig=""
__tervin_executing=""
# The last history entry when the prompt was drawn, number and all.
#
# shortcut: a `PROMPT_COMMAND` that rewrites the history after this is read (`history -c; history
# -r`) can still hand a hidden line the entry before it. Read it last if somebody meets that.
__tervin_history=""
# Set while our own prompt hook runs, so the DEBUG trap can ignore it.
__tervin_in_prompt=""

# The `DEBUG` trap somebody else had, and the chain that runs it and then ours.
# Both are worked out by `__tervin_debug_arm`; `__tervin_debug_settled` is what turns
# that off once our handler has been observed installed.
__tervin_debug_prior=""
__tervin_debug_trap=""
__tervin_debug_settled=""

__tervin_osc() { printf '\033]%s\007' "$1"; }

# Work out the next signature into `__tervin_sig`: `;sig=<count>.<a>.<b>`, HalfSipHash-2-4
# over the count and the kind of mark. $1 is the kind's character code: 65 to 68 for A to D,
# 77 for 7373, 55 for the directory. Arithmetic only, so it starts no process at a prompt. A
# shell that was given no secret leaves its marks bare, and Tervin then says the pane's marks
# are not signed. The names are long because a `readonly r` of yours would stop a short one.
__tervin_sign() {
  local __tervin_v0 __tervin_v1 __tervin_v2 __tervin_v3 __tervin_m __tervin_r __tervin_a=0
  __tervin_sig=""
  [[ -n "${__tervin_k0:-}" ]] || return 0
  (( __tervin_count += 1, __tervin_m = __tervin_count * 256 + $1, __tervin_v0 = __tervin_k0,
     __tervin_v1 = __tervin_k1 ^ 0xee, __tervin_v2 = __tervin_k0 ^ 0x6c796765, __tervin_v3 = __tervin_k1 ^ 0x74656462 ^ __tervin_m ))
  for __tervin_r in 1 2 3 4 5 6 7 8 9 10 11 12; do
    (( __tervin_v0 = (__tervin_v0 + __tervin_v1) & 0xffffffff, __tervin_v1 = ((__tervin_v1 << 5 | __tervin_v1 >> 27) & 0xffffffff) ^ __tervin_v0,
       __tervin_v0 = (__tervin_v0 << 16 | __tervin_v0 >> 16) & 0xffffffff,
       __tervin_v2 = (__tervin_v2 + __tervin_v3) & 0xffffffff, __tervin_v3 = ((__tervin_v3 << 8 | __tervin_v3 >> 24) & 0xffffffff) ^ __tervin_v2,
       __tervin_v0 = (__tervin_v0 + __tervin_v3) & 0xffffffff, __tervin_v3 = ((__tervin_v3 << 7 | __tervin_v3 >> 25) & 0xffffffff) ^ __tervin_v0,
       __tervin_v2 = (__tervin_v2 + __tervin_v1) & 0xffffffff, __tervin_v1 = ((__tervin_v1 << 13 | __tervin_v1 >> 19) & 0xffffffff) ^ __tervin_v2,
       __tervin_v2 = (__tervin_v2 << 16 | __tervin_v2 >> 16) & 0xffffffff ))
    case $__tervin_r in
      2) (( __tervin_v0 ^= __tervin_m, __tervin_m = 0x04000000, __tervin_v3 ^= __tervin_m )) ;;
      4) (( __tervin_v0 ^= __tervin_m, __tervin_v2 ^= 0xee )) ;;
      8) (( __tervin_a = __tervin_v1 ^ __tervin_v3, __tervin_v1 ^= 0xdd )) ;;
    esac
  done
  (( __tervin_r = __tervin_v1 ^ __tervin_v3 ))
  __tervin_sig=";sig=$__tervin_count.$__tervin_a.$__tervin_r"
}
__tervin_mark() {
  __tervin_sign "$2"
  __tervin_osc "$1$__tervin_sig"
}
__tervin_b64() { printf '%s' "$1" | base64 | tr -d '\n'; }

# Percent-encode $1 into `__tervin_encoded`, byte by byte.
#
# `LC_ALL=C` is its own `local`, before anything measures, slices or takes an ordinal,
# so a multi-byte character is encoded as its bytes (é is %C3%A9; a character-wise
# encoder writes %E9, which Tervin decodes to U+FFFD). The result comes back in a
# variable and never through `$(...)`, which forks even around builtins, and this runs
# at every prompt: a path with nothing to encode returns at once, and a run of safe
# bytes is copied whole. `printf -v` is bash 3.1's, so 3.2 has it.
__tervin_url_encode() {
  local LC_ALL=C
  local __tervin_rest="$1" __tervin_safe="" __tervin_n=""
  __tervin_encoded=""
  case "$__tervin_rest" in
    *[!A-Za-z0-9/._~-]*) ;;
    *) __tervin_encoded="$__tervin_rest"; return 0 ;;
  esac
  while [[ -n "$__tervin_rest" ]]; do
    __tervin_safe="${__tervin_rest%%[!A-Za-z0-9/._~-]*}"
    __tervin_rest="${__tervin_rest#"$__tervin_safe"}"
    __tervin_encoded="$__tervin_encoded$__tervin_safe"
    [[ -z "$__tervin_rest" ]] && break
    printf -v __tervin_n '%d' "'${__tervin_rest:0:1}"
    # Masked, because bash 3.2 gives a byte above 0x7F sign-extended: %02X of it
    # printed FFFFFFFFFFFFFFC3.
    printf -v __tervin_n '%%%02X' "$(( __tervin_n & 255 ))"
    __tervin_encoded="$__tervin_encoded$__tervin_n"
    __tervin_rest="${__tervin_rest:1}"
  done
}

__tervin_report_cwd() {
  local LC_ALL=C
  # Checked, not encoded: an encoder keeps `/`, and a `/` in the host moves where the
  # path begins. Anything outside a host name's own bytes, a BEL and a mark included,
  # is written as the `localhost` an unset `HOSTNAME` already was.
  local host="${HOSTNAME:-}"
  case "$host" in
    ''|*[!A-Za-z0-9._-]*) host=localhost ;;
  esac
  __tervin_url_encode "$PWD"
  __tervin_mark "7;file://${host}${__tervin_encoded}" 55
}

__tervin_report_git() {
  [[ "${TERVIN_REPORT_GIT:-}" == "1" ]] || return 0
  local branch
  branch=$(command git rev-parse --abbrev-ref HEAD 2>/dev/null) || return 0
  [[ -n "$branch" ]] && __tervin_mark "7373;branch=$(__tervin_b64 "$branch")" 77
}

# Say what this shell's programs run in (#1010): the Python environment, the `node` a line would
# start, and the files `kubectl` would read. Only names and paths, for a label: Tervin looks at the
# files, off the prompt. It starts no process, because it runs at every prompt.
__tervin_kube_asked="" __tervin_kube_is=""
__tervin_report_env() {
  local __tervin_rest="${PATH:-}:" __tervin_dir __tervin_node="" __tervin_kube="" __tervin_all="7373" __tervin_pair
  # A function or an alias of yours comes before any file, and nothing here can say what it starts.
  if declare -F node >/dev/null || alias node >/dev/null 2>&1; then __tervin_rest=""; fi
  while [[ -n "$__tervin_rest" ]]; do
    __tervin_dir="${__tervin_rest%%:*}"
    __tervin_rest="${__tervin_rest#*:}"
    # An empty entry is the current directory. Tervin passes over a path that is not absolute.
    : "${__tervin_dir:=.}"
    if [[ -f "$__tervin_dir/node" && -x "$__tervin_dir/node" ]]; then
      __tervin_node="$__tervin_dir/node"
      break
    fi
  done
  __tervin_kube="${HOME:+$HOME/.kube/config}"
  # Not one you set without `export`, which `kubectl` is not given. bash before 5 says that only from
  # a subshell, so there it is asked once for each value, and one that is not exported gives no answer.
  if [[ -n "${KUBECONFIG:-}" ]]; then
    if [[ ${BASH_VERSINFO[0]} -ge 5 ]]; then
      if [[ "${KUBECONFIG@a}" == *x* ]]; then __tervin_kube="$KUBECONFIG"; fi
    else
      if [[ "$KUBECONFIG" != "$__tervin_kube_asked" ]]; then
        __tervin_kube_asked="$KUBECONFIG"
        __tervin_kube_is="$(declare -p KUBECONFIG 2>/dev/null)"
        __tervin_kube_is="${__tervin_kube_is%%KUBECONFIG=*}"
      fi
      __tervin_kube=""
      if [[ "$__tervin_kube_is" == *x* ]]; then __tervin_kube="$KUBECONFIG"; fi
    fi
  fi
  for __tervin_pair in "venv=${VIRTUAL_ENV:-}" "conda=${CONDA_DEFAULT_ENV:-}" "node=$__tervin_node" "kube=$__tervin_kube"; do
    # Left out rather than cut: the encoder below is slow on a long value, and half a path is
    # another path.
    __tervin_encoded=""
    if [[ ${#__tervin_pair} -le 1024 ]]; then __tervin_url_encode "${__tervin_pair#*=}"; fi
    __tervin_all="$__tervin_all;${__tervin_pair%%=*}=$__tervin_encoded"
  done
  __tervin_mark "$__tervin_all" 77
  # The end of the prompt is drawn after this, and a mark with a lower number than the last is not
  # believed.
  __tervin_sign 66
  __tervin_prompt_sig="$__tervin_sig"
}

# Whether the keys below are still ours: the first empties the line in every keymap, and nothing of
# yours is on one of them or on a longer sequence that begins with one, for which bash would wait.
# Asked in subshells, which a readonly name of yours cannot stop.
__tervin_keys_there() {
  local __tervin_map __tervin_line
  case "$(builtin bind -m emacs -q kill-whole-line; builtin bind -m vi-insert -q kill-whole-line
    builtin bind -m vi-command -q vi-insertion-mode)" in
    *'"\C-x\C-^"'*'"\C-x\C-^"'*'"\C-x\C-^"'*) ;;
    *) return 1 ;;
  esac
  # What `bind -x` bound is not in these two, ours included.
  case "$(for __tervin_map in emacs vi-insert vi-command; do
    builtin bind -m $__tervin_map -p; builtin bind -m $__tervin_map -s
  done 2>/dev/null)" in
    *'"\C-x\C-'[]_@]*|*'"\C-x\C-^'[!\"]*) return 1 ;;
  esac
  # Nothing here before bash 4.3.
  while IFS= builtin read -r __tervin_line; do
    case "$__tervin_line" in
      '"\C-x\C-]"'*__tervin_take*|'"\C-x\C-_"'*__tervin_cleared*) ;;
      '"\C-x\C-'[]_^@]*) return 1 ;;
    esac
  done <<< "$(for __tervin_map in emacs vi-insert vi-command; do
    builtin bind -m $__tervin_map -X
  done 2>/dev/null)"
}

# Say that the key has emptied the line (#936). bash 4 and later show the line here, and then it is
# looked at. 3.2 does not, so there the key is looked at again: a `PROMPT_COMMAND` that runs after
# ours can have taken it.
__tervin_cleared() {
  local __tervin_code=$?
  if [[ -z "${READLINE_LINE:-}" ]] && __tervin_keys_there; then
    __tervin_mark "7373;clear=done" 77
  fi
  return $__tervin_code
}

# Take the one command that was decided on, `<token> <bytes> <command>`, and have the key Tervin
# presses next run it (#942). It is read from the terminal, where no key binding of yours sees it.
#
# bash 4 lets a bound command write the line. 3.2 does not, so there it becomes the text that
# `insert-comment` puts on the empty line and accepts. That drops blanks at the front, so a line
# your settings may hide from the history for one is hidden here.
__tervin_take() {
  local __tervin_code=$? __tervin_text="" __tervin_token __tervin_line __tervin_rest __tervin_map
  local __tervin_act=accept-line __tervin_state=ran
  IFS= builtin read -r -s -t 10 -d $'\036' __tervin_text || __tervin_text=""
  __tervin_token="${__tervin_text%% *}"
  case "$__tervin_token" in ''|*[!0-9a-f]*) return $__tervin_code ;; esac
  __tervin_text="${__tervin_text#* }"
  __tervin_line="${__tervin_text#* }"
  if [[ -n "${READLINE_LINE:-}" ]] || ! __tervin_is_long "${__tervin_text%% *}" "$__tervin_line"; then
    __tervin_state=refused
  elif [[ -n "$__tervin_line" ]] && ((BASH_VERSINFO[0] < 4)); then
    case "${__tervin_line:0:1},${HISTCONTROL:-},${HISTIGNORE:+ignorespace}" in
      ' ,'*ignorespace*|' ,'*ignoreboth*)
        # Not `set +o history`, which bash puts back when this function ends. Tried in a subshell
        # first, because a readonly one of yours would end this function.
        if (HISTIGNORE='*') 2>/dev/null; then
          __tervin_histignore="${HISTIGNORE-}" __tervin_history_was="${HISTIGNORE+set}."
          HISTIGNORE='*'
        else
          __tervin_state=refused
        fi ;;
    esac
    if [[ "$__tervin_state" == ran ]]; then
      __tervin_rest="$__tervin_line"
      while [[ "${__tervin_rest:0:1}" == ' ' ]]; do __tervin_rest="${__tervin_rest:1}"; done
      __tervin_comment="$(builtin bind -v)"
      __tervin_comment="${__tervin_comment#*set comment-begin }"
      __tervin_comment="${__tervin_comment%%$'\n'*}"
      builtin bind "set comment-begin $__tervin_rest"
      case "$(builtin bind -v)" in
        *"set comment-begin $__tervin_rest"$'\n'*) __tervin_act=insert-comment ;;
        *) __tervin_state=refused ;;
      esac
    fi
  fi
  if [[ "$__tervin_state" == refused ]]; then __tervin_line=""; fi
  # An ordinary variable before bash 4, which would then be read back as the line.
  if ((BASH_VERSINFO[0] >= 4)); then READLINE_LINE="$__tervin_line"; fi
  # `!!` in it would become another line.
  case $- in *H*) set +H; __tervin_bang_off=1 ;; esac
  __tervin_accepts=1
  for __tervin_map in emacs vi-insert vi-command; do
    builtin bind -m $__tervin_map "\"\\C-x\\C-@\": $__tervin_act"
  done
  __tervin_mark "7373;clear=$__tervin_state.$__tervin_token" 77
  return $__tervin_code
}
__tervin_is_long() {
  local LC_ALL=C
  [[ "${#2}" == "$1" ]]
}

# Give back what the line above was run with: when its command starts, so that what the command sets
# stays, or at the next prompt where none did.
__tervin_accepts="" __tervin_comment="" __tervin_bang_off="" __tervin_history_was="" __tervin_histignore=""
__tervin_give_back() {
  local __tervin_map
  if [[ -n "$__tervin_bang_off" ]]; then set -H; fi
  if [[ -n "$__tervin_comment" ]]; then builtin bind "set comment-begin $__tervin_comment" || :; fi
  if [[ -n "$__tervin_accepts" ]]; then
    for __tervin_map in emacs vi-insert vi-command; do
      builtin bind -m $__tervin_map -r '\C-x\C-@' || :
    done
  fi
  case "$__tervin_history_was" in
    set.) HISTIGNORE="$__tervin_histignore" ;;
    .) unset HISTIGNORE ;;
  esac
  __tervin_bang_off="" __tervin_comment="" __tervin_accepts="" __tervin_history_was=""
}

# Bind the keys for that, and say at every prompt whether they are in place. `^X^^` empties the
# line, or leaves vi command mode, so that pressed again it empties it; `^X^_` answers; `^X^]` takes
# the command, and `^X^@` runs it, bound only once that has it. Two bytes, because bash 3.2 cannot run
# a command from a longer sequence.
#
# A binding of yours on them, or in vi on `^X` alone, is left alone. bash before 4.3 cannot list what
# `bind -x` bound, so that kind is not seen there.
__tervin_clear_bound=""
__tervin_report_clear() {
  local __tervin_map __tervin_state=no
  case ":${SHELLOPTS:-}:" in
    *:emacs:*|*:vi:*)
      if [[ -z "$__tervin_clear_bound" ]]; then
        __tervin_clear_bound=1
        if [[ -z "$(for __tervin_map in emacs vi-insert vi-command; do
          builtin bind -m $__tervin_map -p; builtin bind -m $__tervin_map -s; builtin bind -m $__tervin_map -X
        done 2>/dev/null | command grep '^"\\C-x\(\\C-[]_^@].*\)\{0,1\}"' | command grep -v '^"\\C-x": self-insert$')" ]]; then
          builtin bind -m emacs '"\C-x\C-^": kill-whole-line'
          builtin bind -m vi-insert '"\C-x\C-^": kill-whole-line'
          builtin bind -m vi-command '"\C-x\C-^": vi-insertion-mode'
          for __tervin_map in emacs vi-insert vi-command; do
            builtin bind -m $__tervin_map -x '"\C-x\C-_": __tervin_cleared'
            builtin bind -m $__tervin_map -x '"\C-x\C-]": __tervin_take'
          done
        fi
      fi
      if __tervin_keys_there; then __tervin_state=bash-takes; fi ;;
  esac
  __tervin_mark "7373;clear=$__tervin_state" 77
}

# Is this command one of `PROMPT_COMMAND`'s own entries?
#
# **`__tervin_in_prompt` only covers our entry, and it is not the only one.** It is set
# and cleared inside `__tervin_precmd`, which is one element of an array bash runs in
# order — so every other prompt hook runs with the guard already cleared, and the DEBUG
# trap fires for it.
#
# systemd 259 is what found this. Its `/etc/profile.d/80-systemd-osc-context.sh` appends
# `__systemd_osc_context_precmdline` to `PROMPT_COMMAND` for every interactive bash, and a
# login shell on Ubuntu 26.04 then loses the *next real command entirely*: the trap fires
# for systemd's function, sets `__tervin_executing`, and the command the user actually
# typed hits that guard and returns before it is reported. A missing Block rather than a
# spurious one, which is the worse of the two — it reads as Tervin having seen nothing.
#
# Matched against the array rather than by name, because the name is not the point. Any
# prompt framework that chains onto `PROMPT_COMMAND` — starship, direnv, oh-my-bash — puts
# a function there, and filtering `__systemd_*` would fix one distribution and leave the
# rest. `PROMPT_COMMAND` is an array on bash 5.1 and a string before it, so both are read:
# the string form is split on `;` the way bash itself runs it.
__tervin_is_prompt_entry() {
  if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == "declare -a"* ]]; then
    local entry
    for entry in "${PROMPT_COMMAND[@]}"; do
      [[ -n "$entry" && "$1" == "$entry" ]] && return 0
    done
  else
    # Cut by hand rather than split unquoted: that split was also expanded as file names,
    # which read the working directory on every command (seconds in a large one) and let a
    # file name stand in for an entry (#399). Held in the positional parameters, which no
    # caller can make readonly: a failed assignment in a DEBUG trap ends the handler.
    # Each cut copies the rest, so a command that is no part of the string, which is
    # nearly every command, is answered before the first.
    [[ "${PROMPT_COMMAND-}" == *"$1"* ]] || return 1
    builtin set -- "$1" "${PROMPT_COMMAND-};"
    while [[ -n "$2" ]]; do
      builtin set -- "$1" "$2" "${2/;*/}"
      # By length, not `${2#*;}`, which bash 3.2 matches in the square of the entry's.
      builtin set -- "$1" "${2:${#3}+1}" "$3"
      builtin set -- "$1" "$2" "${3#"${3%%[![:space:]]*}"}"
      builtin set -- "$1" "$2" "${3%"${3##*[![:space:]]}"}"
      [[ -n "$3" && "$1" == "$3" ]] && return 0
    done
  fi
  return 1
}

__tervin_preexec() {
  # Ignore everything that is not a real, interactive submission.
  [[ -n "${COMP_LINE:-}" ]] && return 0        # tab completion
  # What was typed is seen at the top level first. Inside a function this fires only under
  # `set -T`, for the body of ours or of another prompt hook.
  [[ -n "${FUNCNAME[1]:-}" ]] && return 0
  [[ -n "$__tervin_in_prompt" ]] && return 0  # our own prompt hook
  [[ -n "$__tervin_executing" ]] && return 0  # already inside this command
  case "$BASH_COMMAND" in
    __tervin_*) return 0 ;;                # our own functions
    # The two `PROMPT_COMMAND` statements that keep the DEBUG trap armed. Both start
    # with `[` rather than with a name, so the pattern above does not reach them, and
    # reporting either would file a Block per prompt against a line nobody typed.
    *__tervin_debug*) return 0 ;;
  esac
  __tervin_is_prompt_entry "$BASH_COMMAND" && return 0  # somebody else's prompt hook

  __tervin_executing=1
  # Prefer the history entry: BASH_COMMAND is only the current simple command,
  # so a pipeline would otherwise be reported as just its first stage.
  local __tervin_line __tervin_entry __tervin_rest
  __tervin_entry=$(HISTTIMEFORMAT= builtin history 1 2>/dev/null)
  __tervin_line=$(printf '%s\n' "$__tervin_entry" | sed '1s/^ *[0-9]* *//')
  # The same entry as at the prompt means this line was not added: a repeat `ignoredups`
  # dropped, which the entry still names, or a line `ignorespace` or `HISTIGNORE` hid, which it
  # does not (#909). A repeat is the command that is starting, whole or up to an operator.
  if [[ "$__tervin_entry" == "$__tervin_history" ]]; then
    __tervin_rest="${__tervin_line#"$BASH_COMMAND"}"
    [[ "$__tervin_rest" == "$__tervin_line" ]] && __tervin_line=""
    __tervin_rest="${__tervin_rest#"${__tervin_rest%%[![:space:]]*}"}"
    case "$__tervin_rest" in
      ''|[\;\|\&]*) ;;
      *) __tervin_line="" ;;
    esac
  fi
  [[ -z "$__tervin_line" ]] && __tervin_line="$BASH_COMMAND"
  __tervin_give_back
  __tervin_mark "7373;cmd=$(__tervin_b64 "$__tervin_line");shell=bash" 77
  __tervin_mark "133;C" 67
}

# Work out the `DEBUG` trap to install, given what `trap -p DEBUG` currently says.
#
# Two defects, in opposite directions, and one mechanism for both.
#
# **bash 3.2 — `/bin/bash` on macOS — throws ours away.** Entering a function or a
# sourced file saves the active `DEBUG` trap and *clears* it, and bash before 4.4 puts it
# back on the way out. So a `trap ... DEBUG` at the foot of this file is discarded the
# moment the file finishes, whenever anything had already claimed `DEBUG` — which is what
# a prompt framework does on a bash this old, because `PS0` does not exist to do it with.
# The pane then had no preexec hook at all: no `133;C`, no `133;D`, not one Block.
# Measured on 3.2.57, and 5.3.15 keeps the new trap instead.
#
# **bash 4.4 and later keep ours — over the top of theirs.** The same line silently broke
# anything else using `DEBUG`, a preexec framework or a profiler or the user's own
# tooling, and said nothing about it.
#
# The fix for both is to run whatever was there first and ours after it, and the reason
# it lives out here rather than at the foot of this file is the *clearing* half of the
# rule above: inside a function or a sourced file `trap -p DEBUG` answers **nothing**,
# on every version. This file cannot see what it would be replacing. The only place that
# can is the top level of the prompt loop, so `PROMPT_COMMAND` is where the reading, the
# composing and the installing all happen, and nothing is trapped at load.
#
# `$1` is that reading, taken by the caller because this function could not take it
# itself. `trap -p` prints `trap -- '<command>' DEBUG`, and the `eval` is what undoes
# that quoting correctly — including the `'\''` that a command containing a quote
# arrives as. The prior command goes into the trap *string* rather than being called
# from inside `__tervin_preexec`, so that it still sees the `$_` and the `$?` bash set
# for it; a function deeper it would see ours.
#
# It settles the first time it finds our own handler installed, and what it costs until
# then is one `trap -p` in a subshell per prompt — two over the life of a pane, because
# the entry that calls this installs the chain and the next prompt finds it there.
# Reading rather than re-installing blindly is the whole of the second fix: a `DEBUG`
# trap somebody installs after us is folded in rather than overwritten.
__tervin_debug_arm() {
  local spec="$1"
  case "$spec" in
    *__tervin_preexec*)
      # Ours is installed, and nothing here has to keep putting it back.
      __tervin_debug_settled=1
      __tervin_debug_trap=""
      return 0
      ;;
  esac

  if [[ -n "$spec" ]]; then
    # `%` takes the shortest suffix, so a trap command that itself ends in the word
    # DEBUG keeps it.
    spec="${spec% DEBUG}"
    __tervin_debug_prior=""
    eval "__tervin_debug_prior=${spec#trap -- }"
  else
    # Nothing is trapped. Cleared rather than kept, so `trap - DEBUG` typed at the
    # prompt removes what it removed instead of having it put back a prompt later.
    __tervin_debug_prior=""
  fi

  if [[ -n "$__tervin_debug_prior" ]]; then
    # A newline rather than `;`, so a prior command ending in a comment or a `&` still
    # parses as a statement of its own.
    __tervin_debug_trap="$__tervin_debug_prior
__tervin_preexec"
  else
    __tervin_debug_trap="__tervin_preexec"
  fi
}

__tervin_precmd() {
  local exit_code=$?
  __tervin_in_prompt=1
  if [[ -n "$__tervin_executing" ]]; then
    __tervin_mark "133;D;${exit_code}" 68
    __tervin_executing=""
  fi
  __tervin_give_back
  __tervin_report_cwd
  __tervin_report_git
  __tervin_report_clear
  __tervin_mark "133;A" 65
  __tervin_sign 66
  __tervin_prompt_sig="$__tervin_sig"
  __tervin_history=$(HISTTIMEFORMAT= builtin history 1 2>/dev/null)
  # Under `set -a` the assignment exports it, and no program is owed the last command.
  export -n __tervin_history
  __tervin_in_prompt=""
  return $exit_code
}

# What goes in front of the user's PROMPT_COMMAND, as one string.
#
# Three statements, and the last two are written out here rather than called as a
# function because neither could do its job from inside one: a function cannot read the
# `DEBUG` trap and cannot install one that survives its own return. `PROMPT_COMMAND` runs
# at the top level of the prompt loop, which is the only place both work. See
# `__tervin_debug_arm`.
#
# Both are guarded, and after the first prompt or two both are one `[` and nothing else:
# `__tervin_debug_settled` stops the reading, which is the part that forks, and an empty
# `__tervin_debug_trap` stops the writing.
__tervin_prompt_entry='__tervin_precmd;[ -n "$__tervin_debug_settled" ] || __tervin_debug_arm "$(trap -p DEBUG 2>/dev/null)";[ -z "$__tervin_debug_trap" ] || trap "$__tervin_debug_trap" DEBUG'

# Chain onto any existing PROMPT_COMMAND rather than replacing it.
case ";${PROMPT_COMMAND:-};" in
  *";__tervin_precmd;"*) ;;
  *)
    # What the shell runs in is said after yours, because direnv and others like it set that there.
    if [[ -z "${PROMPT_COMMAND:-}" ]]; then
      PROMPT_COMMAND="$__tervin_prompt_entry;__tervin_report_env"
    elif [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == "declare -a"* ]]; then
      PROMPT_COMMAND="${__tervin_prompt_entry};${PROMPT_COMMAND}"
      PROMPT_COMMAND+=(__tervin_report_env)
    else
      # After a line break, a `;` or a `&` another `;` would be an error in yours.
      PROMPT_COMMAND="${PROMPT_COMMAND%"${PROMPT_COMMAND##*[![:space:]]}"}"
      case "$PROMPT_COMMAND" in
        *[\;\&]) PROMPT_COMMAND="$PROMPT_COMMAND"$'\n'__tervin_report_env ;;
        *) PROMPT_COMMAND="$PROMPT_COMMAND;__tervin_report_env" ;;
      esac
      PROMPT_COMMAND="${__tervin_prompt_entry};${PROMPT_COMMAND}"
    fi
    ;;
esac

# \[ \] marks these bytes as zero-width so readline's cursor maths stays right.
#
# The signature is a variable bash expands each time it draws the prompt. With `promptvars` off
# it stays as text, the mark is unsigned, and the pane says its prompt end is missing.
if [[ "$PS1" != *"133;B"* ]]; then
  PS1="${PS1}\[\033]133;B\${__tervin_prompt_sig}\007\]"
fi

# No `trap ... DEBUG` here, and its absence is the fix rather than an omission.
#
# This file used to end with one. On bash 3.2 it was discarded before it could fire, and
# on bash 4.4 and later it replaced whatever else was using `DEBUG` without saying so —
# and from in here neither could be seen, because a sourced file is not shown the trap it
# would be replacing. `__tervin_debug_arm` and the `PROMPT_COMMAND` entry above do it
# from the one place that can see, and they do it before the first prompt is drawn, so
# nothing the user types is unwatched.
#
# What was here before that is worth keeping in view: the `trap` once sat *above* the
# `case` that edits `PROMPT_COMMAND`, fired for that `case` itself, and reported
# `case ";${PROMPT_COMMAND};" in` as a submitted command — one OSC 7373 and one
# `133;C`/`133;D` pair at the start of every bash pane, naming a line the user never
# typed. Anything armed from this file arms itself against the rest of this file.

# With "agent teams" on, Tervin names one directory here, holding a `claude` that runs yours with
# Tervin's stand-in for tmux (#1027). In front of your own PATH, so after your startup files, and
# unset, so a shell on another machine or in a container is handed neither.
if [ -n "${TERVIN_AGENT_TEAMS:-}" ]; then
  PATH="$TERVIN_AGENT_TEAMS:$PATH"
  unset TERVIN_AGENT_TEAMS
fi

__tervin_report_cwd
__tervin_mark "133;A" 65
