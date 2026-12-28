# Tervin shell integration — zsh
#
# Reports prompt boundaries, the submitted command, exit status, and the working
# directory using OSC 133 (semantic prompt), OSC 7 (cwd), and OSC 7373 (Tervin).
#
# Safe to source anywhere: it does nothing unless running inside Tervin, and it
# never replaces an existing hook — it appends to zsh's hook arrays.
#
# The directory in OSC 7 is percent-encoded: every byte outside A-Za-z0-9/._~- is
# written %XX, so no directory name can end the sequence and write a prompt mark of
# its own. The host is checked rather than encoded: `$HOST` is written only when every
# byte is in A-Za-z0-9._-, and as `localhost` otherwise, so a remote host named outside
# that set reads as this machine. A path byte that is not part of valid UTF-8 is
# written as its %XX and Tervin's percent-decoder records it as U+FFFD; before the
# encoding, such a byte went out raw and the parser recorded no directory at all.
#
# Disable at any time with: export TERVIN_SHELL_INTEGRATION=0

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

# Only participate inside Tervin, and only once per shell. tmux gives its own name in
# TERM_PROGRAM, so there the secret is what says Tervin opened this shell.
[[ "${TERM_PROGRAM:-}" == "Tervin" || -n "${__tervin_k0:-}" ]] || return 0
[[ "${TERVIN_SHELL_INTEGRATION:-}" == "0" ]] && return 0
[[ -n "${__tervin_loaded:-}" ]] && return 0
typeset -g __tervin_loaded=1
# Hidden, so listing this shell's variables does not print them, and not exported even under
# `setopt allexport`.
typeset -gH +x __tervin_k0 __tervin_k1
typeset -g __tervin_count=0 __tervin_sig=""
typeset -g __tervin_executing=""

__tervin_osc() { printf '\033]%s\007' "$1"; }

# Work out the next signature into `__tervin_sig`: `;sig=<count>.<a>.<b>`, HalfSipHash-2-4
# over the count and the kind of mark. $1 is the kind's character code: 65 to 68 for A to D,
# 77 for 7373, 55 for the directory. Arithmetic only, so it starts no process at a prompt. A
# shell that was given no secret leaves its marks bare, and Tervin then says the pane's marks
# are not signed. The names are long because a `readonly r` of yours would stop a short one.
__tervin_sign() {
  emulate -L zsh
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

# Values that may contain ';', newlines, or quotes travel base64-encoded.
__tervin_b64() { printf '%s' "$1" | base64 | tr -d '\n'; }

# Percent-encode $1 into `__tervin_encoded`, byte by byte.
#
# `LC_ALL=C` is its own `local`, before anything measures, slices or takes an ordinal,
# so a multi-byte character is encoded as its bytes (é is %C3%A9; a character-wise
# encoder writes %E9, which Tervin decodes to U+FFFD). The result comes back in a
# variable and never through `$(...)`, which forks even around builtins, and this runs
# at every prompt: a path with nothing to encode returns at once, and a run of safe
# bytes is copied whole.
__tervin_url_encode() {
  emulate -L zsh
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
    # Masked, because a byte above 0x7F can come back sign-extended.
    printf -v __tervin_n '%%%02X' "$(( __tervin_n & 255 ))"
    __tervin_encoded="$__tervin_encoded$__tervin_n"
    __tervin_rest="${__tervin_rest:1}"
  done
}

__tervin_report_cwd() {
  emulate -L zsh
  local LC_ALL=C
  # Checked, not encoded: an encoder keeps `/`, and a `/` in the host moves where the
  # path begins. Anything outside a host name's own bytes, a BEL and a mark included,
  # is written as the `localhost` an unset `HOST` already was.
  local host="${HOST:-}"
  case "$host" in
    ''|*[!A-Za-z0-9._-]*) host=localhost ;;
  esac
  __tervin_url_encode "$PWD"
  __tervin_mark "7;file://${host}${__tervin_encoded}" 55
}

# Optional: branch reporting costs a `git` invocation per prompt, so it is
# off by default. Tervin resolves Git state itself, off the prompt path.
#   export TERVIN_REPORT_GIT=1
__tervin_report_git() {
  [[ "${TERVIN_REPORT_GIT:-}" == "1" ]] || return 0
  local branch
  branch=$(command git rev-parse --abbrev-ref HEAD 2>/dev/null) || return 0
  [[ -n "$branch" ]] && __tervin_mark "7373;branch=$(__tervin_b64 "$branch")" 77
}

# Say what this shell's programs run in (#1010): the Python environment, the `node` a line would
# start, and the files `kubectl` would read. Only names and paths, for a label: Tervin looks at the
# files, off the prompt. It starts no process and no subshell, because it runs at every prompt.
__tervin_report_env() {
  emulate -L zsh
  local __tervin_rest="${PATH:-}:" __tervin_dir __tervin_node="" __tervin_kube="" __tervin_all="7373" __tervin_pair
  # A function or an alias of yours comes before any file, and nothing here can say what it starts.
  if (( ${+functions[node]} || ${+aliases[node]} )); then __tervin_rest=""; fi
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
  # Not one you set without `export`, which `kubectl` is not given.
  if [[ "${(t)KUBECONFIG}" == *export* ]]; then __tervin_kube="$KUBECONFIG"; fi
  : "${__tervin_kube:=${HOME:+$HOME/.kube/config}}"
  for __tervin_pair in "venv=${VIRTUAL_ENV:-}" "conda=${CONDA_DEFAULT_ENV:-}" "node=$__tervin_node" "kube=$__tervin_kube"; do
    # Left out rather than cut: the encoder below is slow on a long value, and half a path is
    # another path.
    __tervin_encoded=""
    if [[ ${#__tervin_pair} -le 1024 ]]; then __tervin_url_encode "${__tervin_pair#*=}"; fi
    __tervin_all="$__tervin_all;${__tervin_pair%%=*}=$__tervin_encoded"
  done
  __tervin_mark "$__tervin_all" 77
}

# Empty the line whatever keymap or cursor it is in, and say so, for Tervin to put the one line
# that was decided on there (#936). Not in a continuation, whose first half is out of reach.
__tervin_clear() {
  __tervin_aliases_now
  emulate -L zsh
  [[ "$CONTEXT" == start ]] || return 0
  # Not `BUFFER=""`: after a vi operator that waits for its motion (`d`), zsh copies the old line
  # back over the shorter one, and zsh 5.9 was seen to die of it.
  builtin zle .kill-buffer
  REGION_ACTIVE=0
  builtin zle -K main
  [[ -z "$BUFFER" ]] || return 0
  # Its names as they are now, before a line that was read with the last ones is put here (#1043).
  # Every time: a Tervin that started after this shell has not heard them.
  __tervin_name_table
  __tervin_say_names
  __tervin_mark "7373;clear=done" 77
}

# Whether aliases are on, which a widget of yours can have changed since the prompt. Not under
# `emulate`, which turns them on. One that were off then are named without what they stand for.
__tervin_aliases_now() {
  if [[ ! -o aliases ]]; then
    __tervin_aliases_on=""
  elif [[ -z "$__tervin_aliases_on" ]]; then
    __tervin_aliases_on=keys
  fi
}

typeset -gH +x __tervin_line="" __tervin_token="" __tervin_histchars="" __tervin_finishing=""

# Read `<token> <bytes> <command>` from the terminal, where no binding of yours sees it. Not with
# zsh's own `.bracketed-paste`, which was seen to end early when the bytes paused.
__tervin_read_line() {
  emulate -L zsh
  setopt no_multibyte
  local __tervin_text=""
  __tervin_token="" __tervin_line=""
  IFS= builtin read -r -s -d $'\036' __tervin_text < "$TTY" || return 1
  case "${__tervin_text%% *}" in
    ''|*[!0-9a-f]*) return 1 ;;
  esac
  __tervin_token="${__tervin_text%% *}"
  __tervin_text="${__tervin_text#* }"
  __tervin_line="${__tervin_text#* }"
  [[ "$CONTEXT" == start && "${#__tervin_line}" == "${__tervin_text%% *}" ]] || return 1
  # `!!` in it would become another line. zsh has read `banghist` for this line already, so it is
  # the characters that go, for two that no command Tervin sends has in it. Unset, zsh uses `!^#`.
  [[ "${(t)histchars}" != *readonly* ]] || return 1
  __tervin_histchars="${histchars+set}.${histchars-}"
  histchars=$'\1\1'"${${histchars-!^#}[3]}"
}

# Run the one command that was decided on, and say whether it is what was accepted (#942). Typed,
# it would go through your key bindings. No `emulate`, here or below: your own widgets run in it.
__tervin_take() {
  if ! __tervin_read_line; then
    [[ -z "$__tervin_token" ]] || __tervin_mark "7373;clear=refused.$__tervin_token" 77
    __tervin_line="" __tervin_token=""
    return 0
  fi
  BUFFER="$__tervin_line"
  CURSOR=${#BUFFER}
  builtin zle -A zle-line-finish __tervin_your_finish 2>/dev/null || :
  builtin zle -N zle-line-finish __tervin_finish
  __tervin_finishing=1
  # Yours first, which plugins wrap. Then zsh's own, in case yours did not accept it. One of yours
  # that breaks off has not accepted this line, so an empty one goes.
  { builtin zle accept-line || : } always {
    (( TRY_BLOCK_ERROR )) && BUFFER=""
    TRY_BLOCK_ERROR=0 TRY_BLOCK_INTERRUPT=0
  }
  builtin zle .accept-line
}

# The last thing that runs before the line is read, so that nothing of yours can still change it.
__tervin_finish() {
  if __tervin_give_back_finish; then
    { builtin zle zle-line-finish || : } always { TRY_BLOCK_ERROR=0 TRY_BLOCK_INTERRUPT=0 }
  fi
  # The same words under names changed since the line was emptied are another line too (#1043).
  __tervin_aliases_now
  __tervin_name_table
  if [[ "$BUFFER" == "$__tervin_line" && "$__tervin_table;$__tervin_other" == "$__tervin_names_said" ]]; then
    __tervin_mark "7373;clear=ran.$__tervin_token" 77
  else
    BUFFER=""
    __tervin_mark "7373;clear=refused.$__tervin_token" 77
  fi
  __tervin_line="" __tervin_token=""
}

# Whether you had one.
__tervin_give_back_finish() {
  [[ -n "$__tervin_finishing" ]] || return 1
  __tervin_finishing=""
  builtin zle -D zle-line-finish || :
  builtin zle -A __tervin_your_finish zle-line-finish 2>/dev/null || return 1
  builtin zle -D __tervin_your_finish
}
__tervin_give_back_histchars() {
  case "$__tervin_histchars" in
    set.*) histchars="${__tervin_histchars#set.}" ;;
    .) unset histchars ;;
  esac
  __tervin_histchars=""
}

# Put what the line's first word is an alias for in its place, where Tervin showed it and it was
# pressed (#1008). Only what the last report said: a widget of yours can have changed it since, and
# then the line stays and Tervin is told what it is now.
__tervin_expand() {
  emulate -L zsh
  [[ "$CONTEXT" == start ]] || return 0
  __tervin_name_table
  if [[ "$__tervin_table;$__tervin_other" != "$__tervin_names_said" ]]; then
    __tervin_say_names
    return 0
  fi
  local __tervin_lead="${BUFFER%%[^[:blank:]]*}"
  local __tervin_rest="${BUFFER#"$__tervin_lead"}"
  local __tervin_word="${__tervin_rest%%[[:space:]]*}"
  [[ -n "$__tervin_table" && -n "${aliases[$__tervin_word]-}" ]] || return 0
  local __tervin_value="${aliases[$__tervin_word]}"
  local __tervin_at=$(( CURSOR - ${#__tervin_lead} - ${#__tervin_word} ))
  BUFFER="$__tervin_lead$__tervin_value${__tervin_rest#"$__tervin_word"}"
  CURSOR=$(( ${#__tervin_lead} + ${#__tervin_value} + (__tervin_at > 0 ? __tervin_at : 0) ))
}

# Bind it, and whether the key is ours whichever keymap is in use: a binding of yours is left alone,
# in `visual` too, and so is a longer key that begins with this one, for which zsh would wait.
__tervin_bind_expand() {
  emulate -L zsh
  [[ -o zle ]] || return 1
  local __tervin_map __tervin_line __tervin_found
  __tervin_found=$({ for __tervin_map in ${(f)"$(builtin bindkey -l)"}; do
      builtin bindkey -M "$__tervin_map" $'\033[7375~'
      builtin bindkey -M "$__tervin_map" -p $'\033[7375~'
    done } 2>/dev/null)
  for __tervin_line in ${(f)__tervin_found}; do
    case "$__tervin_line" in
      *'" undefined-key'|*'[7375~" __tervin_expand') ;;
      *) return 1 ;;
    esac
  done
  builtin zle -N __tervin_expand
  for __tervin_map in main emacs viins vicmd; do
    builtin bindkey -M $__tervin_map $'\033[7375~' __tervin_expand || return 1
  done
}

# What this shell answers for itself, name and value in turn with a NUL between: its functions with
# no value, less those whose name begins with `_`, and its aliases, with one only where the key can
# type it. The global ones, which stand for any word of a line, and the suffix ones, as `*.txt`, go in
# `__tervin_other`, by name only. Empty where it would not fit in one mark: Tervin reads 64 KB, in
# base64.
__tervin_name_table() {
  emulate -L zsh
  local __tervin_nul=$'\0'
  local -a __tervin_names
  __tervin_names=(${(k)functions[(I)[^_]*]})
  [[ "$__tervin_aliases_on" != keys ]] || __tervin_names+=(${(k)aliases})
  __tervin_names=("${(@)__tervin_names/%/$__tervin_nul$__tervin_nul}")
  __tervin_table="${(j::)__tervin_names}"
  [[ "$__tervin_aliases_on" != yes ]] || __tervin_table+="${(pj:\0:)${(@kv)aliases}}"
  __tervin_names=()
  [[ -z "$__tervin_aliases_on" ]] || __tervin_names=(${(k)galiases} "*."${(k)^saliases})
  __tervin_other="${(pj:\0:)__tervin_names}"
  # A NUL in one of them would make the rest read as other names.
  [[ "${(kj::)functions}${(kvj::)aliases}${(kj::)galiases}${(kj::)saliases}" != *$__tervin_nul* ]] ||
    __tervin_table="" __tervin_other=""
  local LC_ALL=C
  (( ${#__tervin_table} + ${#__tervin_other} <= 45000 )) || __tervin_table="" __tervin_other=""
}

# Tell Tervin those names, when they are not what it was told.
typeset -gH +x __tervin_table="" __tervin_other="" __tervin_names_said="" __tervin_aliases_on=""
__tervin_report_names() {
  if [[ ! -o aliases ]]; then
    __tervin_aliases_on=""
  elif __tervin_bind_expand; then
    __tervin_aliases_on=yes
  else
    __tervin_aliases_on=keys
  fi
  __tervin_name_table
  [[ "$__tervin_table;$__tervin_other" == "$__tervin_names_said" ]] || __tervin_say_names
}
__tervin_say_names() {
  __tervin_names_said="$__tervin_table;$__tervin_other"
  __tervin_mark "7373;aliases=$(__tervin_b64 "$__tervin_table");other=$(__tervin_b64 "$__tervin_other")" 77
}

# Bind the keys for those two, and say at every prompt whether they are in place: a plugin can throw
# them away, or make the vi command keymap `main`. A binding of yours is left alone.
__tervin_report_clear() {
  emulate -L zsh
  local __tervin_map __tervin_line __tervin_found="" __tervin_state=no __tervin_free=""
  if [[ -o zle ]]; then
    __tervin_found=$({ builtin bindkey -lL main
      for __tervin_map in main emacs viins vicmd; do
        builtin bindkey -M $__tervin_map $'\033[7373~'
        builtin bindkey -M $__tervin_map $'\033[7374~'
        # And a longer sequence that begins with one, for which zsh would wait.
        builtin bindkey -M $__tervin_map -p $'\033[7373~'
        builtin bindkey -M $__tervin_map -p $'\033[7374~'
      done } 2>/dev/null)
    [[ -n "$__tervin_found" ]] && __tervin_state=zsh-takes
    for __tervin_line in ${(f)__tervin_found}; do
      case "$__tervin_line" in
        *'" undefined-key') __tervin_free=1 ;;
        *'[7373~" __tervin_clear'|*'[7374~" __tervin_take') ;;
        'bindkey -A vicmd main') __tervin_state=no; break ;;
        bindkey\ *) ;;
        *) __tervin_state=no; break ;;
      esac
    done
    if [[ -n "$__tervin_free" && "$__tervin_state" != no ]]; then
      builtin zle -N __tervin_clear
      builtin zle -N __tervin_take
      for __tervin_map in main emacs viins vicmd; do
        builtin bindkey -M $__tervin_map $'\033[7373~' __tervin_clear || __tervin_state=no
        builtin bindkey -M $__tervin_map $'\033[7374~' __tervin_take || __tervin_state=no
      done
    fi
  fi
  __tervin_mark "7373;clear=$__tervin_state" 77
}

# Runs after a command is accepted, before it executes. $1 is the command line.
__tervin_preexec() {
  __tervin_executing=1
  __tervin_give_back_histchars
  __tervin_mark "7373;cmd=$(__tervin_b64 "$1");shell=zsh" 77
  __tervin_mark "133;C" 67
}

# Runs before each prompt is drawn.
__tervin_precmd() {
  local exit_code=$?
  # Only close a command if one actually ran; a bare Enter must not create a Block.
  if [[ -n "$__tervin_executing" ]]; then
    __tervin_mark "133;D;${exit_code}" 68
    __tervin_executing=""
  fi
  __tervin_give_back_histchars
  # Still ours where the line was broken off before it was accepted.
  __tervin_give_back_finish || :
  __tervin_report_cwd
  __tervin_report_git
  __tervin_report_env
  __tervin_report_clear
  __tervin_report_names
  __tervin_mark "133;A" 65
  # Put the end-of-prompt marker back if the prompt no longer has one.
  #
  # The append at the foot of this file happens once, at load, and a theme that
  # assigns `PROMPT` from its own `precmd` overwrites it before the first prompt is
  # ever drawn — `linuxonly`, `pygmalion-virtualenv` and `trapd00r` are the three
  # stock oh-my-zsh themes that do. `add-zsh-hook` appends, and Tervin's hook loads
  # after the user's rc, so this runs after theirs and the marker survives.
  #
  # One string search per prompt, and it is deliberately not a fix for every case.
  # A framework that forces its own `precmd` to the end of `precmd_functions` on
  # every prompt — powerlevel10k does — always runs after this and always wins, and
  # matching that move would be an ordering fight between two prompt hooks. What
  # covers the rest is the pane saying so: `block-engine` watches for a `133;C`
  # arriving with no `133;B` behind it, which needs no guess about whose prompt it is.
  #
  # Rewritten at every prompt either way, because each one has a signature of its own and
  # `PROMPT_SUBST`, which would let `PS1` hold a variable, is the user's to set. The old mark
  # is found by its shape: a virtualenv puts back a `PS1` it saved some prompts ago.
  __tervin_sign 66
  local mark=$'%{\033]133;B' end=$'\007%}'
  if [[ "$PS1" == *"$mark"*"$end"* ]]; then
    local after="${PS1#*"$mark"}"
    PS1="${PS1%%"$mark"*}$mark$__tervin_sig$end${after#*"$end"}"
  else
    PS1="$PS1$mark$__tervin_sig$end"
  fi
}

autoload -Uz add-zsh-hook 2>/dev/null
if (( $+functions[add-zsh-hook] )); then
  add-zsh-hook preexec __tervin_preexec
  add-zsh-hook precmd  __tervin_precmd
else
  # Very old zsh without add-zsh-hook: fall back to direct arrays.
  typeset -ga preexec_functions precmd_functions
  preexec_functions+=(__tervin_preexec)
  precmd_functions+=(__tervin_precmd)
fi

# Mark where the prompt ends and typing begins. %{ %} tells zsh these bytes
# occupy no columns, which keeps line editing and reflow correct.
# `__tervin_precmd` puts the signature into it.
if [[ "$PS1" != *"133;B"* ]]; then
  PS1="${PS1}"$'%{\033]133;B\007%}'
fi

# With "agent teams" on, Tervin names one directory here, holding a `claude` that runs yours with
# Tervin's stand-in for tmux (#1027). In front of your own PATH, so after your startup files, and
# unset, so a shell on another machine or in a container is handed neither.
if [ -n "${TERVIN_AGENT_TEAMS:-}" ]; then
  PATH="$TERVIN_AGENT_TEAMS:$PATH"
  unset TERVIN_AGENT_TEAMS
fi

# Emit an initial cwd and prompt mark so the first Block is complete even if the
# shell was already at a prompt when integration loaded.
__tervin_report_cwd
__tervin_mark "133;A" 65
