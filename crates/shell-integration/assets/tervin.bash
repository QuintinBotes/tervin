# Tervin shell integration — bash
#
# bash has no native preexec hook, so the command boundary is detected with the
# DEBUG trap. The guards below matter: without them the trap fires for every
# command inside PROMPT_COMMAND and for completion, which would produce phantom
# Blocks.
#
# Works on bash 3.2 (still the system bash on macOS) as well as bash 5.
# Disable with: export TERVIN_SHELL_INTEGRATION=0

[[ "$TERM_PROGRAM" == "Tervin" ]] || return 0
[[ "$TERVIN_SHELL_INTEGRATION" == "0" ]] && return 0
[[ -n "$__tervin_loaded" ]] && return 0
__tervin_loaded=1
__tervin_executing=""
# Set while our own prompt hook runs, so the DEBUG trap can ignore it.
__tervin_in_prompt=""

__tervin_osc() { printf '\033]%s\007' "$1"; }
__tervin_b64() { printf '%s' "$1" | base64 | tr -d '\n'; }

__tervin_report_cwd() {
  __tervin_osc "7;file://${HOSTNAME:-localhost}${PWD}"
}

__tervin_report_git() {
  [[ "$TERVIN_REPORT_GIT" == "1" ]] || return 0
  local branch
  branch=$(command git rev-parse --abbrev-ref HEAD 2>/dev/null) || return 0
  [[ -n "$branch" ]] && __tervin_osc "7373;branch=$(__tervin_b64 "$branch")"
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
  local entry
  if [[ "$(declare -p PROMPT_COMMAND 2>/dev/null)" == "declare -a"* ]]; then
    for entry in "${PROMPT_COMMAND[@]}"; do
      [[ -n "$entry" && "$1" == "$entry" ]] && return 0
    done
  else
    local IFS=';'
    for entry in $PROMPT_COMMAND; do
      entry="${entry#"${entry%%[![:space:]]*}"}"
      entry="${entry%"${entry##*[![:space:]]}"}"
      [[ -n "$entry" && "$1" == "$entry" ]] && return 0
    done
  fi
  return 1
}

__tervin_preexec() {
  # Ignore everything that is not a real, interactive submission.
  [[ -n "$COMP_LINE" ]] && return 0        # tab completion
  [[ -n "$__tervin_in_prompt" ]] && return 0  # our own prompt hook
  [[ -n "$__tervin_executing" ]] && return 0  # already inside this command
  case "$BASH_COMMAND" in
    __tervin_*) return 0 ;;                # our own functions
  esac
  __tervin_is_prompt_entry "$BASH_COMMAND" && return 0  # somebody else's prompt hook

  __tervin_executing=1
  # Prefer the history entry: BASH_COMMAND is only the current simple command,
  # so a pipeline would otherwise be reported as just its first stage.
  local line
  line=$(HISTTIMEFORMAT= builtin history 1 2>/dev/null | sed 's/^ *[0-9]* *//')
  [[ -z "$line" ]] && line="$BASH_COMMAND"
  __tervin_osc "7373;cmd=$(__tervin_b64 "$line");shell=bash"
  __tervin_osc "133;C"
}

__tervin_precmd() {
  local exit_code=$?
  __tervin_in_prompt=1
  if [[ -n "$__tervin_executing" ]]; then
    __tervin_osc "133;D;${exit_code}"
    __tervin_executing=""
  fi
  __tervin_report_cwd
  __tervin_report_git
  __tervin_osc "133;A"
  __tervin_in_prompt=""
  return $exit_code
}

# Chain onto any existing PROMPT_COMMAND rather than replacing it.
case ";${PROMPT_COMMAND};" in
  *";__tervin_precmd;"*) ;;
  *)
    if [[ -z "$PROMPT_COMMAND" ]]; then
      PROMPT_COMMAND="__tervin_precmd"
    else
      PROMPT_COMMAND="__tervin_precmd;${PROMPT_COMMAND}"
    fi
    ;;
esac

# \[ \] marks these bytes as zero-width so readline's cursor maths stays right.
if [[ "$PS1" != *"133;B"* ]]; then
  PS1="${PS1}\[\033]133;B\007\]"
fi

# The trap goes on last, once this file has nothing left to run.
#
# Installed above the `case` it used to sit above, the trap fired for that `case`
# itself and reported `case ";${PROMPT_COMMAND};" in` as the submitted command —
# one OSC 7373 and one 133;C/133;D pair at the start of every bash pane, naming a
# line the user never typed. The block engine happened to discard it because the
# next prompt start arrived before the finish mark, so nothing was ever visible;
# it was still Tervin reporting a command that did not exist.
trap '__tervin_preexec' DEBUG

__tervin_report_cwd
__tervin_osc "133;A"
