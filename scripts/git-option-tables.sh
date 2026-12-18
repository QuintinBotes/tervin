#!/usr/bin/env bash
#
# Captures git 2.54.0's own option tables for spec 054, the git allowlist, so the tables in
# crates/rules-engine are held against what git itself lists rather than against its manual
# pages (spec.md FR-026, plan.md Design 6, research.md R2 to R8).
#
#   scripts/git-option-tables.sh                     # clones git at v2.54.0 into a temporary directory
#   GIT_SRC=/path/to/git scripts/git-option-tables.sh   # a clone that has the tag v2.54.0
#
# Writes, under crates/rules-engine/tests/fixtures:
#   git-2.54.0/builtins.txt         git --list-cmds=builtins
#   git-2.54.0/<sub>.txt            ## completion, ## usage and ## dry-run for each subcommand
#                                   of FR-019 and FR-020
#   git-2.54.0/<sub>-<mode>.txt     the same for each mode of stash, remote, config, reflog and
#                                   worktree that the subcommand's completion helper names
#   git-2.54.0/provenance.txt       the tag's commit and the blob, at the tag, of every git
#                                   source file spec.md, research.md and the fixtures cite
#   shells/zsh-5.9.txt, shells/bash-3.2.57.txt   the builtins and reserved words FR-009 reads
#
# Leaves as they are, and fails unless every line they cite names what it is cited for, the
# tables written by hand from the source at the tag because no helper prints them (R4):
# git-2.54.0/revision-options.txt, git-2.54.0/named-values.txt, and the "## options" sections
# of git-2.54.0/rev-parse.txt and config.txt, carried over when the sections above are rewritten.
#
# Nothing is written unless git, zsh and bash are the versions the files are named for and
# every check passes: everything is assembled in a temporary directory and copied at the end.

set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd -P)
fixtures=$root/crates/rules-engine/tests/fixtures
out=$fixtures/git-2.54.0
spec=$root/specs/054-git-allowlist

die() { echo "git-option-tables: $*" >&2; exit 1; }
warn() { echo "git-option-tables: $*" >&2; }

# Read before the GIT_ variables are cleared below, and made absolute because the capture
# runs from a temporary repository.
git_src=${GIT_SRC:-}
if [ -n "$git_src" ]; then
  git_src=$(cd "$git_src" && pwd -P) || die "GIT_SRC names no directory."
fi

# The person's configuration and environment must not change what git prints: an alias, a
# pretty.<name> or a GIT_DIR would put their repository into the capture. LC_ALL=C because
# git translates its usage text.
for v in $(compgen -e); do
  case $v in GIT_*) unset "$v" ;; esac
done
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 LC_ALL=C

version=$(git --version)
case $version in
  'git version 2.54.0' | 'git version 2.54.0 '*) ;;
  *) die "found \"$version\"; these tables are git 2.54.0's, so nothing was written." ;;
esac
zsh_version=$(/bin/zsh -f -c 'print -r -- $ZSH_VERSION')
[ "$zsh_version" = 5.9 ] || die "found zsh $zsh_version at /bin/zsh, not 5.9; nothing was written."
bash_version=$(/bin/bash -c 'echo "${BASH_VERSINFO[0]}.${BASH_VERSINFO[1]}.${BASH_VERSINFO[2]}"')
[ "$bash_version" = 3.2.57 ] || die "found bash $bash_version at /bin/bash, not 3.2.57; nothing was written."

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
stage=$tmp/stage
mkdir -p "$stage/git-2.54.0" "$stage/shells"
stamp="# git 2.54.0, captured by scripts/git-option-tables.sh on $(date -u +%Y-%m-%d)"

if [ -n "$git_src" ]; then
  src=$git_src
else
  # git warns here that refs/tags/v2.54.0 is not a commit: it is an annotated tag, which the
  # rev-parse below peels to the commit it names.
  git -c advice.detachedHead=false clone -q --depth 1 --branch v2.54.0 \
    https://github.com/git/git "$tmp/git"
  src=$tmp/git
fi
tag_commit=$(git -C "$src" rev-parse --verify -q 'v2.54.0^{commit}') ||
  die "$src has no tag v2.54.0."

# Every source file is read as it is at the tag, whatever the clone has checked out. Sets
# $at to a copy of <path> at the tag.
at_tag() {
  at=$tmp/at-tag/$1
  [ -f "$at" ] && return 0
  mkdir -p "${at%/*}"
  git -C "$src" show "v2.54.0:$1" >"$at" 2>/dev/null || { rm -f "$at"; return 1; }
}

# line_has <file>:<line> <text>: the cited line holds the text.
line_has() {
  at_tag "${1%:*}" || return 1
  case $(sed -n "${1##*:}p" "$at") in *"$2"*) return 0 ;; esac
  return 1
}

# names_option <file>:<line> <spelling>: the cited line names the option the spelling is
# of, as revision.c, rev-parse.c and the parse_options tables write it ("--all", "-n",
# "glob", 'p', OPT__DRY_RUN). <spelling> is in revision-options.txt's notation.
names_option() {
  local core=${2%%[=< ]*} name text
  at_tag "${1%:*}" || return 1
  text=$(sed -n "${1##*:}p" "$at")
  case $core in
    -) case $text in *isdigit*) return 0 ;; esac; return 1 ;;  # -<number>
  esac
  case $text in *"\"$core"*) return 0 ;; esac
  case $core in
    --?*) name=${core#--} ;;
    -?)
      case $text in *"'${core#-}'"*) return 0 ;; esac
      [ "$core" = -n ] && case $text in *OPT__DRY_RUN*) return 0 ;; esac
      return 1
      ;;
    *) return 1 ;;
  esac
  # --no-<name> is the negation of <name> where the table allows one.
  for name in "$name" "${name#no-}"; do
    case $text in *"\"$name\""* | *"OPT__$(printf %s "$name" | tr 'a-z-' 'A-Z_')"*) return 0 ;; esac
  done
  return 1
}

# check_rows <fixture> <label>: reads <spelling>\t<file>:<line>[\t...] rows on stdin.
check_rows() {
  local spelling cite rest bad=0
  while IFS=$'\t' read -r spelling cite rest; do
    case $spelling in '' | '#'*) continue ;; esac
    names_option "$cite" "$spelling" || { warn "$1: $cite does not name $spelling"; bad=1; }
  done
  return $bad
}

# --- the tables written by hand -----------------------------------------------------------

[ -f "$out/revision-options.txt" ] || die "$out/revision-options.txt is missing; it is written by hand from revision.c."
check_rows revision-options.txt <"$out/revision-options.txt" ||
  die "revision-options.txt cites a line that does not name its option; nothing was written."

# rev-parse compares words by hand, and config's legacy actions (`--get`, `--list`) are
# on no helper's output since its subcommands replaced them in `-h`; both are read from
# the source.
for hand in rev-parse config; do
  [ -f "$out/$hand.txt" ] && grep -q '^## options$' "$out/$hand.txt" ||
    die "$hand.txt has no '## options' section; it is written by hand from builtin/$hand.c."
  sed -n '/^## options$/,$p' "$out/$hand.txt" >"$tmp/$hand-options"
  check_rows "$hand.txt" <"$tmp/$hand-options" ||
    die "$hand.txt cites a line that does not name its option; nothing was written."
done

[ -f "$out/named-values.txt" ] || die "$out/named-values.txt is missing; it is written by hand."
bad=0
while IFS=$'\t' read -r kind name mark cite; do
  case $kind in '' | '#'*) continue ;; esac
  case $mark in on | off) ;; *) warn "named-values.txt: $name is marked \"$mark\""; bad=1 ;; esac
  line_has "$cite" "\"${name%%:*}" || { warn "named-values.txt: $cite does not name $name"; bad=1; }
done <"$out/named-values.txt"
[ $bad = 0 ] || die "named-values.txt does not match the source at the tag; nothing was written."

# --- dry runs -------------------------------------------------------------------------------

# Which options are a subcommand's dry run cannot be captured; this is read from the source
# at the tag. <file stem>\t<option>\t<file>:<line>. Every captured completion line that holds
# --dry-run must have rows here and every file with rows must hold it, which the capture
# below checks, so a dry run git adds or drops is not missed.
dry_runs='add	-n	builtin/add.c:254
add	--dry-run	builtin/add.c:254
commit	--dry-run	builtin/commit.c:1751
commit	--short	builtin/commit.c:1752
commit	--porcelain	builtin/commit.c:1757
commit	--long	builtin/commit.c:1759
commit	-z	builtin/commit.c:1762
commit	--null	builtin/commit.c:1762
push	-n	builtin/push.c:571
push	--dry-run	builtin/push.c:571
fetch	--dry-run	builtin/fetch.c:2526
pull	--dry-run	builtin/pull.c:963
mv	-n	builtin/mv.c:217
mv	--dry-run	builtin/mv.c:217
rm	-n	builtin/rm.c:252
rm	--dry-run	builtin/rm.c:252
clean	-n	builtin/clean.c:938
clean	--dry-run	builtin/clean.c:938
remote-prune	-n	builtin/remote.c:1674
remote-prune	--dry-run	builtin/remote.c:1674
worktree-prune	-n	builtin/worktree.c:252
worktree-prune	--dry-run	builtin/worktree.c:252
reflog-expire	-n	builtin/reflog.c:191
reflog-expire	--dry-run	builtin/reflog.c:191
reflog-delete	-n	builtin/reflog.c:311
reflog-delete	--dry-run	builtin/reflog.c:311'

printf '%s\n' "$dry_runs" | cut -f2,3 | check_rows dry-runs ||
  die "a dry-run row cites a line that does not name its option; nothing was written."

# The notes below cite lines too, and each is held to the text it relies on.
for pair in \
  'builtin/commit.c:1256|finalize_deferred_config' \
  'builtin/commit.c:1262|s->null_termination' \
  'builtin/commit.c:1265|STATUS_FORMAT_PORCELAIN' \
  'builtin/commit.c:1266|STATUS_FORMAT_LONG' \
  'builtin/commit.c:1309|parse_and_validate_options' \
  'builtin/commit.c:1317|finalize_deferred_config' \
  'builtin/commit.c:1422|status_format != STATUS_FORMAT_NONE' \
  'builtin/commit.c:1423|dry_run = 1' \
  'builtin/commit.c:1810|status_format = STATUS_FORMAT_NONE' \
  "builtin/commit.c:1725|'s', \"signoff\"" \
  "builtin/fetch.c:2513|'n', NULL, &tags" \
  'builtin/pull.c:428|"--dry-run"' \
  'builtin/pull.c:1086|opt_dry_run' \
  'builtin/pull.c:1087|return 0' \
  'builtin/shortlog.c:431|parse_options_step' \
  'builtin/shortlog.c:444|parse_revision_opt' \
  'builtin/shortlog.c:455|setup_revisions'; do
  line_has "${pair%%|*}" "${pair#*|}" || die "${pair%%|*} no longer reads \"${pair#*|}\"; nothing was written."
done

notes_for() {
  case $1 in
    commit)
      echo '# git derives commit'"'"'s dry run rather than reading one option: --dry-run sets it'
      echo '# (builtin/commit.c:1751), and so does any final status format. parse_and_validate_options'
      echo '# (:1309) calls finalize_deferred_config (:1317, defined at :1256), which turns -z/--null'
      echo '# with no format chosen into porcelain (:1262-1265) and refuses it beside --long'
      echo '# (:1266-1267); a final format other than STATUS_FORMAT_NONE then sets dry_run'
      echo '# (:1422-1423). cmd_commit sets the format to NONE before parsing (:1810), so status.short'
      echo '# in configuration cannot. --short is long-only here: -s is --signoff (:1725).'
      ;;
    pull)
      echo '# pull passes --dry-run to its fetch (builtin/pull.c:427-428) and returns after it'
      echo '# (:1086-1087), so nothing is merged.'
      ;;
    fetch)
      echo '# fetch has no -n dry run: its -n does what --no-tags does (builtin/fetch.c:2513).'
      ;;
  esac
}

# --- the capture ----------------------------------------------------------------------------

repo=$tmp/repo
git init -q "$repo"
git -C "$repo" -c user.name=capture -c user.email=capture@example.invalid \
  commit -q --allow-empty -m capture
cd "$repo"

# The completion section: git's helper line as git printed it, or what git did instead.
completion() {
  local st=0
  git "$@" --git-completion-helper-all >"$tmp/out" 2>&1 </dev/null || st=$?
  if [ "$st" -ne 0 ]; then
    echo "(none: exit status $st, git printed: $(tr '\n' ' ' <"$tmp/out"))"
  elif [ ! -s "$tmp/out" ]; then
    echo "(none: git printed nothing and exited 0)"
  elif [ "$(cat "$tmp/out")" = --git-completion-helper-all ]; then
    echo "(none: git printed --git-completion-helper-all back and exited 0)"
  else
    cat "$tmp/out"
  fi
}

# The usage section: git <words> -h, which exits 129 where git has a usage to print.
usage_of() {
  local st=0
  git "$@" -h >"$tmp/out" 2>&1 </dev/null || st=$?
  if [ "$st" -ne 129 ] && [ ! -s "$tmp/out" ]; then
    echo "(none: git printed nothing and exited $st)"
    return
  fi
  [ "$st" -eq 129 ] || warn "git $* -h exited $st"
  cat "$tmp/out"
  [ -z "$(tail -c 1 "$tmp/out")" ] || echo
}

capture() {  # <file stem> <git words>...
  local stem=$1 file=$stage/git-2.54.0/$1.txt rows
  shift
  rows=$(printf '%s\n' "$dry_runs" | awk -F'\t' -v s="$stem" '$1 == s { print $2 "\t" $3 }')
  {
    echo "$stamp"
    if [ "$stem" = shortlog ]; then
      echo '# shortlog reads its own options and the revision options (revision-options.txt) as one'
      echo '# table: parse_options_step (builtin/shortlog.c:431) hands each option it does not know'
      echo '# to parse_revision_opt (:444), and the words left after both go to setup_revisions'
      echo '# (:455), which reads them as revisions and paths.'
    fi
    echo '## completion'
    completion "$@"
    echo '## usage'
    usage_of "$@"
    echo '## dry-run'
    notes_for "$stem"
    if [ -n "$rows" ]; then printf '%s\n' "$rows"; else echo '(none)'; fi
  } >"$file"
  case $(sed -n '/^## completion$/{n;p;}' "$file") in
    *' --dry-run '* | *' --dry-run' | '--dry-run '*)
      [ -n "$rows" ] || die "git $* lists --dry-run and the script records no dry run for $stem." ;;
    *)
      [ -z "$rows" ] || die "the script records a dry run for $stem, and git $* does not list --dry-run." ;;
  esac
}

git --list-cmds=builtins >"$tmp/builtins"
{ echo "$stamp"; cat "$tmp/builtins"; } >"$stage/git-2.54.0/builtins.txt"

# FR-019 and FR-020, in spec.md's order.
for sub in status log show diff shortlog grep blame rev-parse rev-list ls-files ls-tree \
  cat-file show-ref for-each-ref merge-base describe diff-tree diff-index check-ignore \
  ls-remote version branch tag remote config reflog worktree stash symbolic-ref add commit \
  push fetch pull switch checkout restore rm mv reset merge rebase cherry-pick revert init \
  clone clean; do
  grep -qx -- "$sub" "$tmp/builtins" || die "$sub is not among git's builtins."
  capture "$sub" "$sub"
done
for sub in stash remote config reflog worktree; do
  # The modes are the words of the subcommand's completion line that are not options.
  for mode in $(sed -n '/^## completion$/{n;p;}' "$stage/git-2.54.0/$sub.txt"); do
    case $mode in -*) continue ;; esac
    capture "$sub-$mode" "$sub" "$mode"
  done
done

# rev-parse.txt and config.txt keep the section written by hand below what was captured.
for hand in rev-parse config; do
  cat "$tmp/$hand-options" >>"$stage/git-2.54.0/$hand.txt"
done

# --- provenance -----------------------------------------------------------------------------

# A citation is a path ending .c, .h or .adoc, or Makefile, that does not follow an @ (so
# a@b.c in an example address is not one); one level of braces, builtin/{rm,mv}.c, expands.
LC_ALL=C grep -ohE '(^|[^@A-Za-z0-9_./{},-])([A-Za-z0-9_./-]*(\{[A-Za-z0-9_,-]+\}[A-Za-z0-9_./-]*)?\.(c|h|adoc)|Makefile)([^A-Za-z0-9_]|$)' \
  "$spec/spec.md" "$spec/research.md" |
  sed -E 's/^[^A-Za-z0-9_.{]//; s/[^A-Za-z0-9_]$//' | LC_ALL=C sort -u >"$tmp/cited"

# The files T003 names (tasks.md, from research R20), refs/reftable-backend.c among them,
# which neither document cites with its path.
required='abspath.c branch.c builtin/branch.c builtin/commit.c builtin/fetch.c
builtin/receive-pack.c builtin/reset.c column.c commit-reach.c editor.c pager.c pretty.c
ref-filter.c refs/files-backend.c refs/reftable-backend.c remote.c sequencer.c
Documentation/git-push.adoc Documentation/config/pretty.adoc'

: >"$tmp/paths"
: >"$tmp/missing"
while IFS= read -r cited; do
  case $cited in
    *'{'*'}'*)
      pre=${cited%%\{*} rest=${cited#*\{}
      inner=${rest%%\}*} post=${rest#*\}}
      for part in ${inner//,/ }; do printf '%s\n' "$pre$part$post"; done
      ;;
    *) printf '%s\n' "$cited" ;;
  esac
done <"$tmp/cited" >"$tmp/expanded"
for p in $required; do echo "$p"; done >>"$tmp/expanded"
# And every file a citation in the fixtures or in this script names, which at_tag has read.
(cd "$tmp/at-tag" && find . -type f | sed 's|^\./||') >>"$tmp/expanded"

while IFS= read -r p; do
  if git -C "$src" cat-file -e "v2.54.0:$p" 2>/dev/null; then
    echo "$p" >>"$tmp/paths"
    continue
  fi
  # A file cited without its directory, as git-push.adoc or rev-parse.c.
  found=
  for d in builtin Documentation; do
    if git -C "$src" cat-file -e "v2.54.0:$d/$p" 2>/dev/null; then found=$d/$p; break; fi
  done
  if [ -n "$found" ]; then
    warn "$p is cited without its directory; recorded as $found."
    echo "$found" >>"$tmp/paths"
  else
    warn "$p is cited but is not a file at v2.54.0."
    echo "$p" >>"$tmp/missing"
  fi
done < <(LC_ALL=C sort -u "$tmp/expanded")

{
  echo "$stamp"
  echo '# The commit the tag v2.54.0 names, then <blob> <path> for every git source file spec.md'
  echo '# and research.md cite, every file tasks.md T003 names and every file the fixtures in'
  echo '# this directory cite, as git rev-parse v2.54.0:<path>.'
  echo "$tag_commit v2.54.0^{commit}"
  LC_ALL=C sort -u "$tmp/paths" | while IFS= read -r p; do
    echo "$(git -C "$src" rev-parse "v2.54.0:$p") $p"
  done
  LC_ALL=C sort -u "$tmp/missing" | while IFS= read -r p; do
    echo "# cited, and not a file at v2.54.0: $p"
  done
} >"$stage/git-2.54.0/provenance.txt"

# --- shells ---------------------------------------------------------------------------------

/bin/zsh -f -c 'print -l ${(k)builtins} ${(k)reswords}' | LC_ALL=C sort -u >"$stage/shells/zsh-5.9.txt"
# enable -a prints "enable <name>", or "enable -n <name>" for one that is turned off.
/bin/bash -c 'enable -a; compgen -k' | sed -e 's/^enable -n //' -e 's/^enable //' |
  LC_ALL=C sort -u >"$stage/shells/bash-3.2.57.txt"

# --- write ----------------------------------------------------------------------------------

for f in "$stage"/git-2.54.0/* "$stage"/shells/*; do
  [ -s "$f" ] || die "${f#"$stage"/} came out empty; nothing was written."
  LC_ALL=C grep -qI '' "$f" || die "${f#"$stage"/} is not text; nothing was written."
done
mkdir -p "$out" "$fixtures/shells"
cp "$stage"/git-2.54.0/* "$out"/
cp "$stage"/shells/* "$fixtures/shells"/
echo "git-option-tables: wrote $(ls "$stage/git-2.54.0" | wc -l | tr -d ' ') files to ${out#"$root"/} and 2 to crates/rules-engine/tests/fixtures/shells (tag commit $tag_commit)."
