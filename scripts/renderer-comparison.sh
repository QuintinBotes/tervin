#!/usr/bin/env bash
#
# The competitor half of the renderer comparison in docs/PERFORMANCE.md.
#
# COMPETITIVE-SPEC.md §3.7 asks for "a measured comparison in PERFORMANCE.md including
# the cases where Tervin loses". This script produces the half of that comparison that
# does not involve Tervin: it drives every terminal emulator it can find on this
# machine through one fixed corpus and records what each of them cost. Tervin's own
# half is `tests/e2e/renderer-comparison.e2e.ts`, which types the *same generated
# runner* into a real pane, so both halves are timed by the same instrument.
#
#   ./scripts/renderer-comparison.sh              # corpus, then every terminal found
#   ./scripts/renderer-comparison.sh --corpus     # write the corpus only
#   ./scripts/renderer-comparison.sh --list       # what is here, and what would run
#   ./scripts/renderer-comparison.sh --rounds 5   # rounds of the corpus per terminal
#   ./scripts/renderer-comparison.sh --runner tervin   # write one runner, print its path
#
# ## What is timed, and what is not
#
# The shell *inside* each terminal times its own `cat` and writes the elapsed seconds
# to a file. Nothing here reads the screen, takes a screenshot, or asks the window
# server anything, so this needs no Screen Recording or Accessibility grant and runs
# unattended.
#
# The cost of that is the caveat the published table has to carry: this measures when
# the **writer** finished, not when the terminal **painted**. Every emulator here
# drains its pseudo-terminal on a thread that is not the one drawing, so `cat` returning
# means the bytes were taken, not shown. It is the same instrument for every row, which
# is what makes the rows comparable — but it is not a latency measurement and must never
# be presented as one. See docs/PERFORMANCE.md, "What this method does not measure".
#
# ## Why a terminal that will not run is named rather than skipped
#
# Tervin's honesty rule applies to its own benchmarks: a terminal that is installed and
# could not be driven is reported by name, with the reason, and never given a row. A
# silent skip would publish a comparison that looks complete and is not.
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out_dir="${TERVIN_RENDERER_OUT:-$repo_root/artifacts/renderer-comparison}"

# 200,000 lines of exactly 80 bytes. Two things are being bought with the exact figure:
# 16,000,000 bytes divides cleanly into a MiB/s, and 200,000 lines is well past every
# default scrollback limit in the table, so each terminal ends the run holding as much
# as it is configured to hold rather than holding all of it.
CORPUS_LINES=200000
CORPUS_BYTES=16000000

# The line is 79 characters plus its newline, which is one column short of the 80-column
# default these terminals open at. A line that wrapped would be two rows in one
# terminal and one in another the moment their window sizes differed, and the memory
# column would then be measuring window geometry.
CORPUS_LINE_WIDTH=79

# Five rounds, median reported. Enough that one scheduling stall does not decide the
# number, few enough that a run of the whole table finishes in a couple of minutes.
ROUNDS=5

# Seconds the runner idles before the first round and after the last, so the harness can
# sample resident memory twice: once on a terminal that has drawn nothing, and once with
# its scrollback as full as it allows. Three is enough for a launch to settle and short
# enough that five terminals do not add a minute of pure waiting.
IDLE_HOLD=3
LOADED_HOLD=6

# How long to wait for a terminal to get through its rounds before giving up on it. A
# terminal that has not finished 5 × 16 MB in four minutes is not slow, it is stuck —
# and a stuck terminal must time out into a named absence rather than hang the script.
ROUND_TIMEOUT=240

# ---------------------------------------------------------------- terminals

# One entry per emulator: a name, the path that decides whether it is installed, and the
# name of the function that launches it. Adding one means adding a launcher, because
# every macOS terminal takes its "run this command" argument differently and there is no
# shared flag to guess at.
TERMINALS=(
  "Terminal.app|/System/Applications/Utilities/Terminal.app|launch_terminal_app|Apple, ships with macOS"
  "Ghostty|/Applications/Ghostty.app|launch_ghostty|GPU, Metal"
  "kitty|/Applications/kitty.app|launch_kitty|GPU, OpenGL"
  "Alacritty|/Applications/Alacritty.app|launch_alacritty|GPU, OpenGL"
  "WezTerm|/Applications/WezTerm.app|launch_wezterm|GPU, wgpu"
)

# Terminal.app is asked to run a script the way the Finder does: `open -a Terminal
# <file>` opens a window and runs it. No AppleScript, so no Automation grant is needed
# and nothing about the user's own Terminal settings is read or written.
launch_terminal_app() { open -a "/System/Applications/Utilities/Terminal.app" "$1"; }

# Ghostty refuses to start the emulator from a CLI on macOS — `ghostty --help` says so
# and points at `open -na`, so that is what this uses.
launch_ghostty() { open -na /Applications/Ghostty.app --args -e /bin/bash "$1"; }

launch_kitty() { open -na /Applications/kitty.app --args --config NONE /bin/bash "$1"; }

launch_alacritty() { open -na /Applications/Alacritty.app --args -e /bin/bash "$1"; }

launch_wezterm() { open -na /Applications/WezTerm.app --args start -- /bin/bash "$1"; }

# ---------------------------------------------------------------- the corpus

write_corpus() {
  mkdir -p "$out_dir"
  local corpus="$out_dir/corpus.txt"
  if [[ -f "$corpus" ]] && [[ "$(wc -c < "$corpus" | tr -d ' ')" == "$CORPUS_BYTES" ]]; then
    echo "corpus: $corpus (already written, $CORPUS_BYTES bytes)"
    return
  fi
  # Plain build output — no colour and no OSC — because the shape being compared is the
  # one every terminal is fastest at. Colour-heavy output would fold each emulator's SGR
  # handling into the same number and there would be no way to tell the two apart
  # afterwards. Deterministic, so a run on another machine compares like with like.
  awk -v n="$CORPUS_LINES" -v w="$CORPUS_LINE_WIDTH" 'BEGIN {
    for (i = 1; i <= n; i++) {
      line = sprintf("   Compiling widget-core v0.%02d.%d (/src/widget/%06d) [fresh]",
                     i % 100, i % 7, i % 1000000)
      printf("%-*s\n", w, line)
    }
  }' > "$corpus"

  local size
  size="$(wc -c < "$corpus" | tr -d ' ')"
  if [[ "$size" != "$CORPUS_BYTES" ]]; then
    echo "corpus is $size bytes, expected $CORPUS_BYTES — refusing to measure against it" >&2
    exit 1
  fi
  echo "corpus: $corpus ($size bytes, $CORPUS_LINES lines of $CORPUS_LINE_WIDTH columns)"
}

# Write the script a terminal is asked to run, and answer with its path.
#
# Regenerated per terminal rather than shared, because the paths it writes to are baked
# in: it is launched by `open`, which forwards no arguments of its own, and Tervin's own
# half runs it with a `-l` appended by the pane's login-shell launch. A runner that read
# its output paths from arguments would work in one of those and not the other.
write_runner() {
  local slug="$1" dir="$2"
  local runner="$dir/runner-$slug.sh"
  cat > "$runner" <<EOF
#!/bin/bash
# Generated by scripts/renderer-comparison.sh. Editing it here has no effect.
#
# The shell inside the terminal times itself and writes the elapsed wall clock to a
# file. \`%R\` is bash's own real-time format, so what is recorded is when \`cat\`
# returned — when this terminal took the last byte, not when it drew it.
TIMEFORMAT=%R
d='$dir'
s='$slug'
printf 'ready\n' > "\$d/\$s.ready"
sleep $IDLE_HOLD
for round in \$(seq 1 $ROUNDS); do
  { time cat "$out_dir/corpus.txt" ; } 2>> "\$d/\$s.elapsed"
done
printf 'done\n' > "\$d/\$s.done"
sleep $LOADED_HOLD
EOF
  chmod +x "$runner"
  echo "$runner"
}

# ---------------------------------------------------------------- sampling

# The resident set of every process that appeared when this terminal launched, in KiB.
#
# Summed rather than reported per process, and the published table says so: a modern
# terminal is more than one process — Tervin is the app plus three WebKit XPC services —
# and quoting whichever one flatters the total is the dishonest half of a two-process
# measurement.
rss_of() {
  local pids="$1" total=0 rss
  for pid in $pids; do
    rss="$(ps -o rss= -p "$pid" 2>/dev/null | tr -d ' ')"
    [[ -n "$rss" ]] && total=$((total + rss))
  done
  echo "$total"
}

# Process ids matching a pattern, one per line, sorted. Used before and after a launch
# so that only what this script started is sampled and only what this script started is
# stopped — a user's own already-running window is neither measured nor killed.
pids_matching() { pgrep -f "$1" 2>/dev/null | sort -n || true; }

median() { tr ' ' '\n' | grep -v '^$' | sort -n | awk '{v[NR]=$1} END {if (NR==0) exit 1; print (NR%2) ? v[(NR+1)/2] : (v[NR/2]+v[NR/2+1])/2}'; }

# ---------------------------------------------------------------- one terminal

# Drive one terminal end to end, or say why it could not be driven.
#
# Every failure path here ends in `unmeasured` with a reason rather than in a number,
# and the reason is the observation, not a guess: "no window" is what it means when the
# runner never wrote its ready file even though the process is alive.
measure_terminal() {
  local name="$1" app="$2" launcher="$3" note="$4"
  local slug; slug="$(echo "$name" | tr 'A-Z.' 'a-z-')"
  local dir="$out_dir/$slug"
  rm -rf "$dir"; mkdir -p "$dir"

  local pattern="$app/Contents/MacOS/"
  local before after new_pids
  before="$(pids_matching "$pattern")"
  if [[ -n "$before" ]]; then
    record "$name" "$note" unmeasured "already running: this script will not measure or stop a window you opened"
    return
  fi

  local runner; runner="$(write_runner "$slug" "$dir")"
  "$launcher" "$runner" >/dev/null 2>&1 || {
    record "$name" "$note" unmeasured "the launch command failed"
    return
  }

  # Ready first, then done. Splitting the wait is what separates "it never opened a
  # window" from "it opened one and could not keep up": both look like a missing result
  # file, and they are different findings.
  local waited=0
  while [[ ! -f "$dir/$slug.ready" ]] && (( waited < 20 )); do sleep 1; waited=$((waited + 1)); done
  if [[ ! -f "$dir/$slug.ready" ]]; then
    stop_pids "$(comm -13 <(echo "$before") <(pids_matching "$pattern"))"
    record "$name" "$note" unmeasured "launched but never ran the command; it opened no terminal surface here"
    return
  fi

  after="$(pids_matching "$pattern")"
  new_pids="$(comm -13 <(echo "$before") <(echo "$after") | tr '\n' ' ')"
  local idle_rss; idle_rss="$(rss_of "$new_pids")"

  waited=0
  while [[ ! -f "$dir/$slug.done" ]] && (( waited < ROUND_TIMEOUT )); do sleep 1; waited=$((waited + 1)); done
  if [[ ! -f "$dir/$slug.done" ]]; then
    stop_pids "$new_pids"
    record "$name" "$note" unmeasured "did not finish $ROUNDS rounds within ${ROUND_TIMEOUT}s"
    return
  fi

  # Sampled after the rounds and before the runner exits, so the scrollback is as full
  # as this terminal lets it get. The GPU-backed emulators are sampled here too, and
  # their texture atlases are not in RSS — stated in the table rather than corrected
  # for, because correcting for it would mean inventing a number.
  local loaded_rss; loaded_rss="$(rss_of "$new_pids")"
  local elapsed; elapsed="$(tr '\n' ' ' < "$dir/$slug.elapsed")"
  local med; med="$(echo "$elapsed" | median)" || {
    stop_pids "$new_pids"
    record "$name" "$note" unmeasured "wrote no elapsed time"
    return
  }

  stop_pids "$new_pids"
  local mib; mib="$(awk -v b="$CORPUS_BYTES" -v s="$med" 'BEGIN {printf "%.1f", b / s / 1048576}')"
  record "$name" "$note" measured "$med" "$mib" "$idle_rss" "$loaded_rss" "$elapsed" "$new_pids"
}

stop_pids() {
  for pid in $1; do kill "$pid" 2>/dev/null || true; done
  sleep 1
  for pid in $1; do kill -9 "$pid" 2>/dev/null || true; done
}

# ---------------------------------------------------------------- reporting

results_json="$out_dir/competitors.json"

record() {
  local name="$1" note="$2" status="$3"
  if [[ "$status" == "unmeasured" ]]; then
    printf '%-14s unmeasured — %s\n' "$name" "$4"
    printf '  {"terminal": "%s", "kind": "%s", "status": "unmeasured", "reason": "%s"},\n' \
      "$name" "$note" "$4" >> "$results_json.parts"
    return
  fi
  local med="$4" mib="$5" idle="$6" loaded="$7" all="$8" pids="$9"
  printf '%-14s %8s s   %8s MiB/s   idle %6s MiB   loaded %6s MiB\n' \
    "$name" "$med" "$mib" \
    "$(awk -v k="$idle" 'BEGIN {printf "%.0f", k/1024}')" \
    "$(awk -v k="$loaded" 'BEGIN {printf "%.0f", k/1024}')"
  printf '  {"terminal": "%s", "kind": "%s", "status": "measured", "median_seconds": %s, "mib_per_second": %s, "idle_rss_kib": %s, "loaded_rss_kib": %s, "rounds": "%s", "processes": %s},\n' \
    "$name" "$note" "$med" "$mib" "$idle" "$loaded" "${all% }" \
    "$(echo "$pids" | wc -w | tr -d ' ')" >> "$results_json.parts"
}

finish_json() {
  {
    echo "{"
    printf '  "measured_at": "%s",\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf '  "machine": "%s",\n' "$(uname -srm)"
    printf '  "macos": "%s",\n' "$(sw_vers -productVersion 2>/dev/null || echo unknown)"
    printf '  "corpus_bytes": %s,\n' "$CORPUS_BYTES"
    printf '  "corpus_lines": %s,\n' "$CORPUS_LINES"
    printf '  "rounds": %s,\n' "$ROUNDS"
    echo '  "terminals": ['
    sed '$ s/,$//' "$results_json.parts" 2>/dev/null || true
    echo "  ]"
    echo "}"
  } > "$results_json"
  rm -f "$results_json.parts"
  echo
  echo "written: $results_json"
}

# ---------------------------------------------------------------- entry

list_terminals() {
  for entry in "${TERMINALS[@]}"; do
    IFS='|' read -r name app _ note <<< "$entry"
    if [[ -d "$app" ]]; then
      printf '%-14s installed   %s\n' "$name" "$note"
    else
      printf '%-14s absent      not at %s\n' "$name" "$app"
    fi
  done
}

# A loop rather than a single `case`, so `--rounds` can be set *before* the mode that
# uses it: `--rounds 2 --runner tervin` writes a two-round runner, which is how the
# flag is exercised by a test instead of being a control nobody has run.
while [[ $# -gt 0 ]]; do
  case "$1" in
    --rounds)
      ROUNDS="${2:?--rounds needs a number}"
      shift 2
      ;;
    --corpus)
      write_corpus
      exit 0
      ;;
    --list)
      list_terminals
      exit 0
      ;;
    --runner)
      # Tervin's half cannot be launched with a command the way these can — there is no
      # `tervin -e` — so `tests/e2e/renderer-comparison.e2e.ts` types this runner into a
      # real pane instead. It asks for it here rather than writing its own so that the two
      # halves of the published table are timed by the same generated script.
      slug="${2:?--runner needs a name}"
      write_corpus > /dev/null
      dir="$out_dir/$slug"
      rm -rf "$dir"; mkdir -p "$dir"
      write_runner "$slug" "$dir"
      exit 0
      ;;
    *)
      echo "usage: $0 [--rounds N] [--corpus | --list | --runner NAME]" >&2
      exit 2
      ;;
  esac
done

write_corpus
rm -f "$results_json.parts"
echo
echo "machine: $(uname -srm), macOS $(sw_vers -productVersion 2>/dev/null || echo unknown)"
echo "$ROUNDS rounds of $CORPUS_BYTES bytes per terminal; the median is reported"
echo

for entry in "${TERMINALS[@]}"; do
  IFS='|' read -r name app launcher note <<< "$entry"
  [[ -d "$app" ]] || continue
  measure_terminal "$name" "$app" "$launcher" "$note"
done

finish_json
