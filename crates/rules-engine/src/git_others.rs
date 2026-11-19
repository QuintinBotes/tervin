// Generated from `tests/fixtures/git-2.54.0` by spec 054's T013 and held against those
// fixtures, both ways, by `the_tables_hold_exactly_the_options_git_2_54_0_lists`. Every
// option git 2.54.0 lists for a subcommand that its table above does not name, each not
// read as safe (D25, FR-013): a long spelling as the completion helper prints it, a short
// one as the usage shows it, and `=` after either where it takes a value.

const OTHERS_STATUS: &str = "--ahead-behind --column --find-renames --ignore-submodules --no-renames --null \
    --renames --show-stash --verbose -M";
const OTHERS_LOG: &str = "--abbrev= --after= --all-match --alternate-refs --always --ancestry-path= \
    --anchored= --author-date-order --base --basic-regexp --before= --binary --bisect \
    --boundary --branches= --break-rewrites= --cc --cherry --cherry-mark --cherry-pick \
    --children --clear-decorations --color-moved= --color-moved-ws= --color-words= \
    --combined-all-paths --committer= --compact-summary --count --cumulative \
    --date-order --dd --decorate-refs= --decorate-refs-exclude= --default= \
    --default-prefix --dense --diff-algorithm= --diff-merges= --dirstat= \
    --dirstat-by-file= --do-walk --dst-prefix= --encode-email-headers --encoding= \
    --end-of-options --exclude= --exclude-first-parent-only --exclude-hidden= \
    --exclude-promisor-objects --expand-tabs= --ext-diff --extended-regexp --filter= \
    --find-copies= --find-copies-harder --find-object= --find-renames= --fixed-strings \
    --full-diff --full-history --full-index --function-context --glob= --grep-reflog= \
    --histogram --i-still-use-this --ignore-blank-lines --ignore-cr-at-eol \
    --ignore-matching-lines= --ignore-missing --ignore-space-at-eol \
    --ignore-space-change --ignore-submodules= --in-commit-order --indent-heuristic \
    --indexed-objects --inter-hunk-context= --invert-grep --irreversible-delete \
    --ita-invisible-in-index --ita-visible-in-index --left-only --left-right \
    --line-prefix= --log-size --mailmap --max-age= --max-depth= --max-parents= \
    --maximal-only --merge --merge-base --min-age= --min-parents= --minimal --no-abbrev \
    --no-abbrev-commit --no-color-moved --no-color-moved-ws --no-commit-id \
    --no-compact-summary --no-diff-merges --no-encode-email-headers --no-exit-code \
    --no-expand-tabs --no-ext-diff --no-filter --no-find-copies-harder --no-follow \
    --no-full-index --no-function-context --no-graph --no-ignore-matching-lines \
    --no-indent-heuristic --no-index --no-kept-objects= --no-max-parents \
    --no-min-parents --no-notes --no-prefix --no-quiet --no-relative --no-rename-empty \
    --no-renames --no-show-signature --no-standard-notes --no-text --no-textconv \
    --no-walk= --not --notes= --objects --objects-edge --objects-edge-aggressive --ours \
    --output= --output-indicator-context= --output-indicator-new= \
    --output-indicator-old= --parents --patch-with-raw --patch-with-stat --patience \
    --perl-regexp --pickaxe-all --pickaxe-regex --raw --reflog --regexp-ignore-case \
    --relative= --relative-date --remerge-diff --remotes= --remove-empty --rename-empty \
    --right-only --root --rotate-to= --show-linear-break= --show-notes= \
    --show-notes-by-default --show-pulls --show-signature --simplify-by-decoration \
    --simplify-merges --since-as-filter= --single-worktree --skip= --skip-to= --source \
    --sparse --src-prefix= --standard-notes --stat-count= --stat-graph-width= \
    --stat-name-width= --stat-width= --stdin --submodule= --summary --tags= --text \
    --textconv --theirs --topo-order --unpacked --use-mailmap --verify-objects \
    --walk-reflogs --word-diff-regex= --ws-error-highlight= -B= -C= -D -E -F -I= -L= -M= \
    -O= -P -R -W -X= -a -b -c -g -i -l= -m -q -r -t -u -v -z";
const OTHERS_SHOW: &str = "--abbrev= --after= --all-match --alternate-refs --always --ancestry-path= \
    --anchored= --author-date-order --base --basic-regexp --before= --binary --bisect \
    --boundary --branches= --break-rewrites= --cc --cherry --cherry-mark --cherry-pick \
    --children --clear-decorations --color-moved= --color-moved-ws= --color-words= \
    --combined-all-paths --committer= --compact-summary --count --cumulative \
    --date-order --dd --decorate-refs= --decorate-refs-exclude= --default= \
    --default-prefix --dense --diff-algorithm= --diff-merges= --dirstat= \
    --dirstat-by-file= --do-walk --dst-prefix= --encode-email-headers --encoding= \
    --end-of-options --exclude= --exclude-first-parent-only --exclude-hidden= \
    --exclude-promisor-objects --expand-tabs= --ext-diff --extended-regexp --filter= \
    --find-copies= --find-copies-harder --find-object= --find-renames= --fixed-strings \
    --full-diff --full-history --full-index --function-context --glob= --grep-reflog= \
    --histogram --i-still-use-this --ignore-blank-lines --ignore-cr-at-eol \
    --ignore-matching-lines= --ignore-missing --ignore-space-at-eol \
    --ignore-space-change --ignore-submodules= --in-commit-order --indent-heuristic \
    --indexed-objects --inter-hunk-context= --invert-grep --irreversible-delete \
    --ita-invisible-in-index --ita-visible-in-index --left-only --left-right \
    --line-prefix= --log-size --mailmap --max-age= --max-depth= --max-parents= \
    --maximal-only --merge --merge-base --min-age= --min-parents= --minimal --no-abbrev \
    --no-abbrev-commit --no-color-moved --no-color-moved-ws --no-commit-id \
    --no-compact-summary --no-diff-merges --no-encode-email-headers --no-exit-code \
    --no-expand-tabs --no-ext-diff --no-filter --no-find-copies-harder --no-follow \
    --no-full-index --no-function-context --no-graph --no-ignore-matching-lines \
    --no-indent-heuristic --no-index --no-kept-objects= --no-max-parents \
    --no-min-parents --no-notes --no-prefix --no-quiet --no-relative --no-rename-empty \
    --no-renames --no-show-signature --no-standard-notes --no-text --no-textconv \
    --no-walk= --not --notes= --objects --objects-edge --objects-edge-aggressive --ours \
    --output= --output-indicator-context= --output-indicator-new= \
    --output-indicator-old= --parents --patch-with-raw --patch-with-stat --patience \
    --perl-regexp --pickaxe-all --pickaxe-regex --raw --reflog --regexp-ignore-case \
    --relative= --relative-date --remerge-diff --remotes= --remove-empty --rename-empty \
    --right-only --root --rotate-to= --show-linear-break= --show-notes= \
    --show-notes-by-default --show-pulls --show-signature --simplify-by-decoration \
    --simplify-merges --since-as-filter= --single-worktree --skip= --skip-to= --source \
    --sparse --src-prefix= --standard-notes --stat-count= --stat-graph-width= \
    --stat-name-width= --stat-width= --stdin --submodule= --summary --tags= --text \
    --textconv --theirs --topo-order --unpacked --use-mailmap --verify-objects \
    --walk-reflogs --word-diff-regex= --ws-error-highlight= -B= -C= -D -E -F -I= -L= -M= \
    -O= -P -R -W -X= -a -b -c -g -i -l= -m -q -r -t -u -v -z";
const OTHERS_DIFF: &str = "--abbrev= --after= --all-match --alternate-refs --always --ancestry-path= \
    --anchored= --author-date-order --base --basic-regexp --before= --binary --bisect \
    --boundary --branches= --break-rewrites= --cc --cherry --cherry-mark --cherry-pick \
    --children --color-moved= --color-moved-ws= --color-words= --combined-all-paths \
    --committer= --compact-summary --count --cumulative --date-order --dd --default= \
    --default-prefix --dense --diff-algorithm= --diff-merges= --dirstat= \
    --dirstat-by-file= --do-walk --dst-prefix= --encode-email-headers --encoding= \
    --end-of-options --exclude= --exclude-first-parent-only --exclude-hidden= \
    --exclude-promisor-objects --expand-tabs= --ext-diff --extended-regexp --filter= \
    --find-copies= --find-copies-harder --find-object= --find-renames= --fixed-strings \
    --full-diff --full-history --full-index --function-context --glob= --grep-reflog= \
    --histogram --ignore-blank-lines --ignore-cr-at-eol --ignore-matching-lines= \
    --ignore-missing --ignore-space-at-eol --ignore-space-change --ignore-submodules= \
    --in-commit-order --indent-heuristic --indexed-objects --inter-hunk-context= \
    --invert-grep --irreversible-delete --ita-invisible-in-index --ita-visible-in-index \
    --left-only --left-right --line-prefix= --log-size --max-age= --max-depth= \
    --max-parents= --maximal-only --merge --merge-base --min-age= --min-parents= \
    --minimal --no-abbrev --no-abbrev-commit --no-color-moved --no-color-moved-ws \
    --no-commit-id --no-compact-summary --no-diff-merges --no-encode-email-headers \
    --no-exit-code --no-expand-tabs --no-ext-diff --no-filter --no-find-copies-harder \
    --no-follow --no-full-index --no-function-context --no-graph \
    --no-ignore-matching-lines --no-indent-heuristic --no-index --no-kept-objects= \
    --no-max-parents --no-min-parents --no-notes --no-prefix --no-quiet --no-relative \
    --no-rename-empty --no-renames --no-show-signature --no-standard-notes --no-text \
    --no-textconv --no-walk= --not --notes= --objects --objects-edge \
    --objects-edge-aggressive --ours --output= --output-indicator-context= \
    --output-indicator-new= --output-indicator-old= --parents --patch-with-raw \
    --patch-with-stat --patience --perl-regexp --pickaxe-all --pickaxe-regex --raw \
    --reflog --regexp-ignore-case --relative= --relative-date --remerge-diff --remotes= \
    --remove-empty --rename-empty --right-only --root --rotate-to= --show-linear-break= \
    --show-notes= --show-notes-by-default --show-pulls --show-signature \
    --simplify-by-decoration --simplify-merges --since-as-filter= --single-worktree \
    --skip= --skip-to= --sparse --src-prefix= --standard-notes --stat-count= \
    --stat-graph-width= --stat-name-width= --stat-width= --stdin --submodule= --summary \
    --tags= --text --textconv --theirs --topo-order --unpacked --verify-objects \
    --walk-reflogs --word-diff-regex= --ws-error-highlight= -B= -C= -D -E -F -I= -M= -O= \
    -P -R -W -X= -a -b -c -g -i -l= -m -q -r -t -u -v -z";
const OTHERS_SHORTLOG: &str = "--abbrev= --abbrev-commit --after= --all --all-match --alternate-refs --always \
    --ancestry-path= --anchored= --author= --author-date-order --base --basic-regexp \
    --before= --binary --bisect --boundary --branches= --break-rewrites= --cached --cc \
    --check --cherry --cherry-mark --cherry-pick --children --color= --color-moved= \
    --color-moved-ws= --color-words= --combined-all-paths --committer= --compact-summary \
    --count --cumulative --date= --date-order --dd --default= --default-prefix --dense \
    --diff-algorithm= --diff-filter= --diff-merges= --dirstat= --dirstat-by-file= \
    --do-walk --dst-prefix= --encode-email-headers --encoding= --end-of-options \
    --exclude= --exclude-first-parent-only --exclude-hidden= --exclude-promisor-objects \
    --exit-code --expand-tabs= --ext-diff --extended-regexp --filter= --find-copies= \
    --find-copies-harder --find-object= --find-renames= --first-parent --fixed-strings \
    --follow --format= --full-diff --full-history --full-index --function-context \
    --glob= --graph --grep= --grep-reflog= --group= --histogram --ignore-all-space \
    --ignore-blank-lines --ignore-cr-at-eol --ignore-matching-lines= --ignore-missing \
    --ignore-space-at-eol --ignore-space-change --ignore-submodules= --in-commit-order \
    --indent-heuristic --indexed-objects --inter-hunk-context= --invert-grep \
    --irreversible-delete --ita-invisible-in-index --ita-visible-in-index --left-only \
    --left-right --line-prefix= --log-size --max-age= --max-count= --max-depth= \
    --max-parents= --maximal-only --merge --merge-base --merges --min-age= \
    --min-parents= --minimal --name-only --name-status --no-abbrev --no-abbrev-commit \
    --no-color --no-color-moved --no-color-moved-ws --no-commit-id --no-committer \
    --no-compact-summary --no-diff-merges --no-encode-email-headers --no-exit-code \
    --no-expand-tabs --no-ext-diff --no-filter --no-find-copies-harder --no-follow \
    --no-full-index --no-function-context --no-graph --no-ignore-matching-lines \
    --no-indent-heuristic --no-index --no-kept-objects= --no-max-parents --no-merges \
    --no-min-parents --no-notes --no-patch --no-prefix --no-quiet --no-relative \
    --no-rename-empty --no-renames --no-show-signature --no-standard-notes --no-text \
    --no-textconv --no-walk= --not --notes= --numstat --objects --objects-edge \
    --objects-edge-aggressive --oneline --ours --output= --output-indicator-context= \
    --output-indicator-new= --output-indicator-old= --parents --patch --patch-with-raw \
    --patch-with-stat --patience --perl-regexp --pickaxe-all --pickaxe-regex --pretty= \
    --quiet --raw --reflog --regexp-ignore-case --relative= --relative-date \
    --remerge-diff --remotes= --remove-empty --rename-empty --reverse --right-only \
    --root --rotate-to= --shortstat --show-linear-break= --show-notes= \
    --show-notes-by-default --show-pulls --show-signature --simplify-by-decoration \
    --simplify-merges --since= --since-as-filter= --single-worktree --skip= --skip-to= \
    --sparse --src-prefix= --staged --standard-notes --stat= --stat-count= \
    --stat-graph-width= --stat-name-width= --stat-width= --stdin --submodule= --tags= \
    --text --textconv --theirs --topo-order --unified= --unpacked --until= \
    --verify-objects --walk-reflogs --word-diff= --word-diff-regex= \
    --ws-error-highlight= -B= -C= -D -E -F -G= -I= -M= -O= -P -R -S= -U= -W -X= -a -b -c \
    -g -i -l= -m -p -q -r -t -u -v -w -z";
const OTHERS_GREP: &str = "--after-context= --all-match --and --basic-regexp --before-context= --break --color \
    --column --context= --count --exclude-standard --ext-grep --extended-regexp \
    --files-with-matches --files-without-match --fixed-strings --full-name \
    --function-context --heading --ignore-case --index --invert-match --line-number \
    --max-count= --max-depth= --name-only --no-index --not --null --only-matching \
    --open-files-in-pager --or --perl-regexp --quiet --recurse-submodules --recursive \
    --show-function --text --textconv --threads= --untracked --word-regexp -A= -B= -C= \
    -G -H -L -O -P -W -a -f= -h -m= -o -p -q -r -v -z";
const OTHERS_BLAME: &str = "--abbrev --color-by-age --color-lines --contents= --diff-algorithm= --ignore-rev= \
    --ignore-revs-file= --incremental --line-porcelain --minimal --no-incremental \
    --porcelain --progress --root --score-debug --show-email --show-name --show-number \
    --show-stats -C -M -S= -b -c -f -l -n -p -t";
const OTHERS_REV_PARSE: &str = "-- --after= --all --before= --bisect --branches= --default= --disambiguate= \
    --end-of-options --exclude= --exclude-hidden= --flags --git-completion-helper-all \
    --git-path= --glob= --help-all --is-inside-git-dir --is-shallow-repository \
    --local-env-vars --no-flags --no-revs --not --output-object-format= --parseopt \
    --path-format= --prefix= --remotes= --resolve-git-dir= --revs-only \
    --shared-index-path --show-cdup --show-object-format= --show-ref-format \
    --show-superproject-working-tree --since= --sq --sq-quote --symbolic --tags= \
    --until= -h -n=";
const OTHERS_REV_LIST: &str = "--abbrev= --abbrev-commit --after= --all-match --alternate-refs --always \
    --ancestry-path= --anchored= --author= --author-date-order --base --basic-regexp \
    --before= --binary --bisect --boundary --branches= --break-rewrites= --cached --cc \
    --check --cherry --cherry-mark --cherry-pick --children --color= --color-moved= \
    --color-moved-ws= --color-words= --combined-all-paths --committer= --compact-summary \
    --cumulative --date= --date-order --dd --default= --default-prefix --dense \
    --diff-algorithm= --diff-filter= --diff-merges= --dirstat= --dirstat-by-file= \
    --do-walk --dst-prefix= --encode-email-headers --encoding= --end-of-options \
    --exclude= --exclude-first-parent-only --exclude-hidden= --exclude-promisor-objects \
    --exit-code --expand-tabs= --ext-diff --extended-regexp --filter= --find-copies= \
    --find-copies-harder --find-object= --find-renames= --fixed-strings --follow \
    --format= --full-diff --full-history --full-index --function-context --glob= --graph \
    --grep= --grep-reflog= --histogram --ignore-all-space --ignore-blank-lines \
    --ignore-cr-at-eol --ignore-matching-lines= --ignore-missing --ignore-space-at-eol \
    --ignore-space-change --ignore-submodules= --in-commit-order --indent-heuristic \
    --indexed-objects --inter-hunk-context= --invert-grep --irreversible-delete \
    --ita-invisible-in-index --ita-visible-in-index --left-only --line-prefix= \
    --log-size --max-age= --max-depth= --max-parents= --maximal-only --merge \
    --merge-base --merges --min-age= --min-parents= --minimal --name-only --name-status \
    --no-abbrev --no-abbrev-commit --no-color --no-color-moved --no-color-moved-ws \
    --no-commit-id --no-compact-summary --no-diff-merges --no-encode-email-headers \
    --no-exit-code --no-expand-tabs --no-ext-diff --no-filter --no-find-copies-harder \
    --no-follow --no-full-index --no-function-context --no-graph \
    --no-ignore-matching-lines --no-indent-heuristic --no-index --no-kept-objects= \
    --no-max-parents --no-min-parents --no-notes --no-patch --no-prefix --no-quiet \
    --no-relative --no-rename-empty --no-renames --no-show-signature --no-standard-notes \
    --no-text --no-textconv --no-walk= --not --notes= --numstat --objects --objects-edge \
    --objects-edge-aggressive --oneline --ours --output= --output-indicator-context= \
    --output-indicator-new= --output-indicator-old= --parents --patch --patch-with-raw \
    --patch-with-stat --patience --perl-regexp --pickaxe-all --pickaxe-regex --pretty= \
    --quiet --raw --reflog --regexp-ignore-case --relative= --relative-date \
    --remerge-diff --remotes= --remove-empty --rename-empty --right-only --root \
    --rotate-to= --shortstat --show-linear-break= --show-notes= --show-notes-by-default \
    --show-pulls --show-signature --simplify-by-decoration --simplify-merges --since= \
    --since-as-filter= --single-worktree --skip= --skip-to= --sparse --src-prefix= \
    --staged --standard-notes --stat= --stat-count= --stat-graph-width= \
    --stat-name-width= --stat-width= --stdin --submodule= --summary --tags= --text \
    --textconv --theirs --topo-order --unified= --unpacked --until= --verify-objects \
    --walk-reflogs --word-diff= --word-diff-regex= --ws-error-highlight= -B= -C= -D -E \
    -F -G= -I= -M= -O= -P -R -S= -U= -W -X= -a -b -c -g -i -l= -m -p -q -r -s -t -u -v \
    -w -z";
const OTHERS_LS_FILES: &str = "--abbrev --debug --deduplicate --empty-directory --eol --exclude= --exclude-from= \
    --exclude-per-directory= --format= --killed --no-cached --recurse-submodules \
    --resolve-undo --sparse --with-tree= -X= -f -k -t -v -x=";
const OTHERS_LS_TREE: &str = "--abbrev --format= --full-name --long --name-status --no-full-name --object-only";
const OTHERS_CAT_FILE: &str = "--allow-unknown-type --batch --batch-all-objects --batch-check --batch-command \
    --buffer --filter= --filters --follow-symlinks --mailmap --no-allow-unknown-type \
    --path= --textconv --unordered --use-mailmap -Z";
const OTHERS_SHOW_REF: &str = "--abbrev --dereference --exclude-existing --exists --hash --head --no-tags -d -s";
const OTHERS_FOR_EACH_REF: &str = "--color --contains --exclude= --format= --ignore-case --include-root-refs --merged \
    --no-contains --no-merged --omit-empty --perl --points-at= --python --shell \
    --start-after= --stdin --tcl -p -s";
const OTHERS_MERGE_BASE: &str = "--fork-point --independent --no-all --octopus -a";
const OTHERS_DESCRIBE: &str = "--all --broken --candidates= --contains --debug --exclude= --first-parent --match= \
    --no-contains";
const OTHERS_DIFF_TREE: &str = "--abbrev= --abbrev-commit --after= --all --all-match --alternate-refs --always \
    --ancestry-path= --anchored= --author= --author-date-order --base --basic-regexp \
    --before= --binary --bisect --boundary --branches= --break-rewrites= --cached --cc \
    --check --cherry --cherry-mark --cherry-pick --children --color= --color-moved= \
    --color-moved-ws= --color-words= --combined-all-paths --committer= --compact-summary \
    --count --cumulative --date= --date-order --dd --default= --default-prefix --dense \
    --diff-algorithm= --diff-filter= --diff-merges= --dirstat= --dirstat-by-file= \
    --do-walk --dst-prefix= --encode-email-headers --encoding= --end-of-options \
    --exclude= --exclude-first-parent-only --exclude-hidden= --exclude-promisor-objects \
    --exit-code --expand-tabs= --ext-diff --extended-regexp --filter= --find-copies= \
    --find-copies-harder --find-object= --find-renames= --first-parent --fixed-strings \
    --follow --format= --full-diff --full-history --full-index --function-context \
    --glob= --graph --grep= --grep-reflog= --histogram --ignore-all-space \
    --ignore-blank-lines --ignore-cr-at-eol --ignore-matching-lines= --ignore-missing \
    --ignore-space-at-eol --ignore-space-change --ignore-submodules= --in-commit-order \
    --indent-heuristic --indexed-objects --inter-hunk-context= --invert-grep \
    --irreversible-delete --ita-invisible-in-index --ita-visible-in-index --left-only \
    --left-right --line-prefix= --log-size --max-age= --max-count= --max-depth= \
    --max-parents= --maximal-only --merge --merge-base --merges --min-age= \
    --min-parents= --minimal --no-abbrev --no-abbrev-commit --no-color --no-color-moved \
    --no-color-moved-ws --no-compact-summary --no-diff-merges --no-encode-email-headers \
    --no-exit-code --no-expand-tabs --no-ext-diff --no-filter --no-find-copies-harder \
    --no-follow --no-full-index --no-function-context --no-graph \
    --no-ignore-matching-lines --no-indent-heuristic --no-index --no-kept-objects= \
    --no-max-parents --no-merges --no-min-parents --no-notes --no-patch --no-prefix \
    --no-quiet --no-relative --no-rename-empty --no-renames --no-show-signature \
    --no-standard-notes --no-text --no-textconv --no-walk= --not --notes= --numstat \
    --objects --objects-edge --objects-edge-aggressive --oneline --ours --output= \
    --output-indicator-context= --output-indicator-new= --output-indicator-old= \
    --parents --patch --patch-with-raw --patch-with-stat --patience --perl-regexp \
    --pickaxe-all --pickaxe-regex --pretty= --quiet --raw --reflog --regexp-ignore-case \
    --relative= --relative-date --remerge-diff --remotes= --remove-empty --rename-empty \
    --reverse --right-only --root --rotate-to= --shortstat --show-linear-break= \
    --show-notes= --show-notes-by-default --show-pulls --show-signature \
    --simplify-by-decoration --simplify-merges --since= --since-as-filter= \
    --single-worktree --skip= --skip-to= --sparse --src-prefix= --staged \
    --standard-notes --stat-count= --stat-graph-width= --stat-name-width= --stat-width= \
    --stdin --submodule= --summary --tags= --text --textconv --theirs --topo-order \
    --unified= --unpacked --until= --verify-objects --walk-reflogs --word-diff= \
    --word-diff-regex= --ws-error-highlight= -B= -C= -D -E -F -G= -I= -M= -O= -P -R -S= \
    -U= -W -X= -a -b -c -g -i -l= -m -n= -p -q -s -t -u -v -w -z";
const OTHERS_DIFF_INDEX: &str = "--abbrev= --abbrev-commit --after= --all --all-match --alternate-refs --always \
    --ancestry-path= --anchored= --author= --author-date-order --base --basic-regexp \
    --before= --binary --bisect --boundary --branches= --break-rewrites= --cc --check \
    --cherry --cherry-mark --cherry-pick --children --color= --color-moved= \
    --color-moved-ws= --color-words= --combined-all-paths --committer= --compact-summary \
    --count --cumulative --date= --date-order --dd --default= --default-prefix --dense \
    --diff-algorithm= --diff-filter= --diff-merges= --dirstat= --dirstat-by-file= \
    --do-walk --dst-prefix= --encode-email-headers --encoding= --end-of-options \
    --exclude= --exclude-first-parent-only --exclude-hidden= --exclude-promisor-objects \
    --exit-code --expand-tabs= --ext-diff --extended-regexp --filter= --find-copies= \
    --find-copies-harder --find-object= --find-renames= --first-parent --fixed-strings \
    --follow --format= --full-diff --full-history --full-index --function-context \
    --glob= --graph --grep= --grep-reflog= --histogram --ignore-all-space \
    --ignore-blank-lines --ignore-cr-at-eol --ignore-matching-lines= --ignore-missing \
    --ignore-space-at-eol --ignore-space-change --ignore-submodules= --in-commit-order \
    --indent-heuristic --indexed-objects --inter-hunk-context= --invert-grep \
    --irreversible-delete --ita-invisible-in-index --ita-visible-in-index --left-only \
    --left-right --line-prefix= --log-size --max-age= --max-count= --max-depth= \
    --max-parents= --maximal-only --merge --merge-base --merges --min-age= \
    --min-parents= --minimal --no-abbrev --no-abbrev-commit --no-color --no-color-moved \
    --no-color-moved-ws --no-commit-id --no-compact-summary --no-diff-merges \
    --no-encode-email-headers --no-exit-code --no-expand-tabs --no-ext-diff --no-filter \
    --no-find-copies-harder --no-follow --no-full-index --no-function-context --no-graph \
    --no-ignore-matching-lines --no-indent-heuristic --no-index --no-kept-objects= \
    --no-max-parents --no-merges --no-min-parents --no-notes --no-patch --no-prefix \
    --no-quiet --no-relative --no-rename-empty --no-renames --no-show-signature \
    --no-standard-notes --no-text --no-textconv --no-walk= --not --notes= --numstat \
    --objects --objects-edge --objects-edge-aggressive --oneline --ours --output= \
    --output-indicator-context= --output-indicator-new= --output-indicator-old= \
    --parents --patch --patch-with-raw --patch-with-stat --patience --perl-regexp \
    --pickaxe-all --pickaxe-regex --pretty= --raw --reflog --regexp-ignore-case \
    --relative= --relative-date --remerge-diff --remotes= --remove-empty --rename-empty \
    --reverse --right-only --root --rotate-to= --shortstat --show-linear-break= \
    --show-notes= --show-notes-by-default --show-pulls --show-signature \
    --simplify-by-decoration --simplify-merges --since= --since-as-filter= \
    --single-worktree --skip= --skip-to= --sparse --src-prefix= --staged \
    --standard-notes --stat= --stat-count= --stat-graph-width= --stat-name-width= \
    --stat-width= --stdin --submodule= --summary --tags= --text --textconv --theirs \
    --topo-order --unified= --unpacked --until= --verify-objects --walk-reflogs \
    --word-diff= --word-diff-regex= --ws-error-highlight= -B= -C= -D -E -F -G= -I= -M= \
    -O= -P -R -S= -U= -W -X= -a -b -c -g -i -l= -m -n= -p -q -r -s -t -u -v -w -z";
const OTHERS_CHECK_IGNORE: &str = "--index --no-index --non-matching --quiet --stdin --verbose -n -z";
const OTHERS_LS_REMOTE: &str = "--exit-code --get-url --no-quiet --quiet --server-option= --sort= --symref -b -o= -q \
    -t";
const OTHERS_VERSION: &str = "--build-options --no-build-options";
const OTHERS_ADD: &str = "--auto-advance --chmod= --dry-run --edit --force --ignore-errors --ignore-missing \
    --ignore-removal --inter-hunk-context= --interactive --no-dry-run --patch \
    --pathspec-file-nul --pathspec-from-file= --refresh --renormalize --sparse \
    --unified= --warn-embedded-repo -U= -e -f -i -n -p";
const OTHERS_COMMIT: &str = "--ahead-behind --allow-empty-message --branch --cleanup= --date= --dry-run --edit \
    --fixup= --gpg-sign --include --inter-hunk-context= --interactive --long \
    --no-post-rewrite --null --only --patch --pathspec-file-nul --pathspec-from-file= \
    --porcelain --post-rewrite --reedit-message= --reset-author --reuse-message= --short \
    --squash= --status --template= --trailer= --unified= --untracked-files --verbose \
    --verify -C= -S -U= -c= -e -i -o -p -t= -u -v -z";
const OTHERS_PUSH: &str = "--all --atomic --branches --dry-run --follow-tags --ipv4 --ipv6 --porcelain \
    --progress --push-option= --quiet --recurse-submodules= --repo= --set-upstream \
    --signed --tags --thin --verbose --verify -4 -6 -n -o= -q -u -v";
const OTHERS_FETCH: &str = "--append --atomic --auto-gc --auto-maintenance --deepen= --depth= --dry-run \
    --filter= --ipv4 --ipv6 --jobs= --keep --multiple --negotiate-only \
    --negotiation-tip= --no-verbose --porcelain --prefetch --progress \
    --recurse-submodules --recurse-submodules-default= --refetch --refmap= \
    --server-option= --set-upstream --shallow-exclude= --shallow-since= \
    --show-forced-updates --stdin --submodule-prefix= --unshallow --update-shallow \
    --write-commit-graph --write-fetch-head -4 -6 -a -j= -k -m -n -o= -t";
const OTHERS_PULL: &str = "--all --allow-unrelated-histories --append --autostash --cleanup= --commit \
    --compact-summary --deepen= --depth= --dry-run --edit --ff --gpg-sign --ipv4 --ipv6 \
    --jobs --keep --log --negotiation-tip= --no-verbose --progress --recurse-submodules \
    --refmap= --server-option= --set-upstream --shallow-exclude= --shallow-since= \
    --show-forced-updates --signoff --squash --stat --strategy= --strategy-option= \
    --summary --tags --unshallow --update-shallow --verify --verify-signatures -4 -6 -S \
    -X= -a -j -k -n -o= -s= -t";
const OTHERS_SWITCH: &str = "--conflict= --guess --ignore-other-worktrees --merge --no-create --orphan= \
    --overwrite-ignore --progress --recurse-submodules -m";
const OTHERS_CHECKOUT: &str = "--auto-advance --conflict= --detach --guess --ignore-other-worktrees \
    --ignore-skip-worktree-bits --inter-hunk-context= --merge --no-guess --orphan= \
    --ours --overlay --overwrite-ignore --patch --pathspec-file-nul \
    --pathspec-from-file= --progress --recurse-submodules --theirs --unified= -2 -3 -U= \
    -d -l -m -p";
const OTHERS_BRANCH: &str = "--abbrev --color --column --copy --create-reflog --edit-description --format= \
    --ignore-case --no-contains --omit-empty --points-at= --quiet --recurse-submodules \
    --set-upstream --unset-upstream --with --without -c -i -q";
const OTHERS_TAG: &str = "--cleanup= --color --column --create-reflog --edit --file= --format= --ignore-case \
    --local-user= --merged --no-contains --no-merged --omit-empty --points-at --sign \
    --trailer= --verify --with --without -F= -e -i -n -s -u= -v";
const OTHERS_STASH: &str = "";
const OTHERS_STASH_LIST: &str = "";
const OTHERS_STASH_SHOW: &str = "--abbrev= --abbrev-commit --after= --all --all-match --alternate-refs --always \
    --ancestry-path= --anchored= --author= --author-date-order --base --basic-regexp \
    --before= --binary --bisect --boundary --branches= --break-rewrites= --cached --cc \
    --check --cherry --cherry-mark --cherry-pick --children --color= --color-moved= \
    --color-moved-ws= --color-words= --combined-all-paths --committer= --compact-summary \
    --count --cumulative --date= --date-order --dd --default= --default-prefix --dense \
    --diff-algorithm= --diff-filter= --diff-merges= --dirstat= --dirstat-by-file= \
    --do-walk --dst-prefix= --encode-email-headers --encoding= --end-of-options \
    --exclude= --exclude-first-parent-only --exclude-hidden= --exclude-promisor-objects \
    --exit-code --expand-tabs= --ext-diff --extended-regexp --filter= --find-copies= \
    --find-copies-harder --find-object= --find-renames= --first-parent --fixed-strings \
    --follow --format= --full-diff --full-history --full-index --function-context \
    --glob= --graph --grep= --grep-reflog= --histogram --ignore-all-space \
    --ignore-blank-lines --ignore-cr-at-eol --ignore-matching-lines= --ignore-missing \
    --ignore-space-at-eol --ignore-space-change --ignore-submodules= --in-commit-order \
    --include-untracked --indent-heuristic --indexed-objects --inter-hunk-context= \
    --invert-grep --irreversible-delete --ita-invisible-in-index --ita-visible-in-index \
    --left-only --left-right --line-prefix= --log-size --max-age= --max-count= \
    --max-depth= --max-parents= --maximal-only --merge --merge-base --merges --min-age= \
    --min-parents= --minimal --name-only --name-status --no-abbrev --no-abbrev-commit \
    --no-color --no-color-moved --no-color-moved-ws --no-commit-id --no-compact-summary \
    --no-diff-merges --no-encode-email-headers --no-exit-code --no-expand-tabs \
    --no-ext-diff --no-filter --no-find-copies-harder --no-follow --no-full-index \
    --no-function-context --no-graph --no-ignore-matching-lines --no-include-untracked \
    --no-indent-heuristic --no-index --no-kept-objects= --no-max-parents --no-merges \
    --no-min-parents --no-notes --no-patch --no-prefix --no-quiet --no-relative \
    --no-rename-empty --no-renames --no-show-signature --no-standard-notes --no-text \
    --no-textconv --no-walk= --not --notes= --numstat --objects --objects-edge \
    --objects-edge-aggressive --oneline --only-untracked --ours --output= \
    --output-indicator-context= --output-indicator-new= --output-indicator-old= \
    --parents --patch-with-raw --patch-with-stat --patience --perl-regexp --pickaxe-all \
    --pickaxe-regex --pretty= --quiet --raw --reflog --regexp-ignore-case --relative= \
    --relative-date --remerge-diff --remotes= --remove-empty --rename-empty --reverse \
    --right-only --root --rotate-to= --shortstat --show-linear-break= --show-notes= \
    --show-notes-by-default --show-pulls --show-signature --simplify-by-decoration \
    --simplify-merges --since= --since-as-filter= --single-worktree --skip= --skip-to= \
    --sparse --src-prefix= --staged --standard-notes --stat-count= --stat-graph-width= \
    --stat-name-width= --stat-width= --stdin --submodule= --summary --tags= --text \
    --textconv --theirs --topo-order --unified= --unpacked --until= --verify-objects \
    --walk-reflogs --word-diff= --word-diff-regex= --ws-error-highlight= -B= -C= -D -E \
    -F -G= -I= -M= -O= -P -R -S= -U= -W -X= -a -b -c -g -i -l= -m -n= -q -r -s -t -u -v \
    -w -z";
const OTHERS_STASH_APPLY: &str = "--no-quiet";
const OTHERS_STASH_POP: &str = "--no-quiet";
const OTHERS_RESTORE: &str = "--conflict= --ignore-skip-worktree-bits --ignore-unmerged --inter-hunk-context= \
    --merge --no-source --ours --overlay --patch --pathspec-file-nul \
    --pathspec-from-file= --progress --quiet --recurse-submodules --source= --theirs \
    --unified= --worktree -2 -3 -U= -W -m -p -q -s=";
const OTHERS_RM: &str = "--dry-run --ignore-unmatch --no-dry-run --pathspec-file-nul --pathspec-from-file= \
    --sparse -n";
const OTHERS_MV: &str = "--dry-run --no-verbose --sparse --verbose -k -n -v";
const OTHERS_RESET: &str = "--auto-advance --intent-to-add --inter-hunk-context= --keep --merge --no-refresh \
    --patch --pathspec-file-nul --pathspec-from-file= --recurse-submodules --refresh \
    --unified= -N -U= -p";
const OTHERS_MERGE: &str = "--allow-unrelated-histories --autostash --cleanup= --commit --compact-summary --edit \
    --ff --file --gpg-sign --into-name= --log --message= --overwrite-ignore --progress \
    --quiet --quit --rerere-autoupdate --signoff --squash --stat --strategy= \
    --strategy-option= --summary --verbose --verify --verify-signatures -F= -S -X= -e -n \
    -q -s= -v";
const OTHERS_REBASE: &str = "--allow-empty-message --apply --autosquash --autostash \
    --committer-date-is-author-date --edit-todo --empty= --exec= --ff --force-rebase \
    --fork-point --gpg-sign --ignore-date --ignore-whitespace --interactive --keep-base \
    --keep-empty --merge --no-ff --no-stat --no-verify --onto= --preserve-merges --quiet \
    --quit --reapply-cherry-picks --rebase-merges --rerere-autoupdate \
    --reschedule-failed-exec --reset-author-date --root --show-current-patch --signoff \
    --stat --strategy= --strategy-option= --trailer= --update-refs --verbose --verify \
    --whitespace= -C= -S -X= -f -i -m -n -q -r -s= -v -x=";
const OTHERS_CHERRY_PICK: &str = "--allow-empty --allow-empty-message --cleanup= --commit --edit --empty= --ff \
    --gpg-sign --keep-redundant-commits --mainline= --no-commit --quit \
    --rerere-autoupdate --signoff --strategy= --strategy-option= -S -X= -e -m= -n -s";
const OTHERS_REVERT: &str = "--cleanup= --commit --edit --gpg-sign --mainline= --no-commit --quit --reference \
    --rerere-autoupdate --signoff --strategy= --strategy-option= -S -X= -e -m= -n -s";
const OTHERS_INIT: &str = "--bare --no-template --object-format= --ref-format= --separate-git-dir= --shared";
const OTHERS_CLONE: &str = "--also-filter-submodules --bare --bundle-uri= --checkout --config= --dissociate \
    --filter= --hardlinks --ipv4 --ipv6 --jobs= --local --naked --no-checkout \
    --no-hardlinks --origin= --progress --recurse-submodules --recursive --ref-format= \
    --reference= --reference-if-able= --reject-shallow --remote-submodules --revision= \
    --separate-git-dir= --server-option= --shallow-exclude= --shallow-since= \
    --shallow-submodules --shared --sparse --tags --verbose -4 -6 -c= -j= -l -n -o= -s \
    -v";
const OTHERS_REMOTE: &str = "--no-verbose --verbose";
const OTHERS_REMOTE_ADD: &str = "--fetch --master= --no-fetch --tags --track= -f -m= -t=";
const OTHERS_REMOTE_SHOW: &str = "-n";
const OTHERS_REMOTE_GET_URL: &str = "--all --no-push --push";
const OTHERS_REMOTE_PRUNE: &str = "--dry-run --no-dry-run -n";
const OTHERS_CONFIG: &str = "--blob= --bool --bool-or-int --bool-or-str --comment= --default= --expiry-date \
    --file= --fixed-value --get-color --get-colorbool --get-urlmatch --includes --int \
    --name-only --null --path --show-names --show-scope --system --type= --worktree -f= \
    -t= -z";
const OTHERS_REFLOG: &str = "--abbrev= --abbrev-commit --after= --all --all-match --alternate-refs --always \
    --ancestry-path= --anchored= --author= --author-date-order --base --basic-regexp \
    --before= --binary --bisect --boundary --branches= --break-rewrites= --cached --cc \
    --check --cherry --cherry-mark --cherry-pick --children --color= --color-moved= \
    --color-moved-ws= --color-words= --combined-all-paths --committer= --compact-summary \
    --count --cumulative --date= --date-order --dd --default= --default-prefix --dense \
    --diff-algorithm= --diff-filter= --diff-merges= --dirstat= --dirstat-by-file= \
    --do-walk --dst-prefix= --encode-email-headers --encoding= --end-of-options \
    --exclude= --exclude-first-parent-only --exclude-hidden= --exclude-promisor-objects \
    --exit-code --expand-tabs= --ext-diff --extended-regexp --filter= --find-copies= \
    --find-copies-harder --find-object= --find-renames= --first-parent --fixed-strings \
    --follow --format= --full-diff --full-history --full-index --function-context \
    --glob= --graph --grep= --grep-reflog= --histogram --ignore-all-space \
    --ignore-blank-lines --ignore-cr-at-eol --ignore-matching-lines= --ignore-missing \
    --ignore-space-at-eol --ignore-space-change --ignore-submodules= --in-commit-order \
    --indent-heuristic --indexed-objects --inter-hunk-context= --invert-grep \
    --irreversible-delete --ita-invisible-in-index --ita-visible-in-index --left-only \
    --left-right --line-prefix= --log-size --max-age= --max-count= --max-depth= \
    --max-parents= --maximal-only --merge --merge-base --merges --min-age= \
    --min-parents= --minimal --name-only --name-status --no-abbrev --no-abbrev-commit \
    --no-color --no-color-moved --no-color-moved-ws --no-commit-id --no-compact-summary \
    --no-diff-merges --no-encode-email-headers --no-exit-code --no-expand-tabs \
    --no-ext-diff --no-filter --no-find-copies-harder --no-follow --no-full-index \
    --no-function-context --no-graph --no-ignore-matching-lines --no-indent-heuristic \
    --no-index --no-kept-objects= --no-max-parents --no-merges --no-min-parents \
    --no-notes --no-patch --no-prefix --no-quiet --no-relative --no-rename-empty \
    --no-renames --no-show-signature --no-standard-notes --no-text --no-textconv \
    --no-walk= --not --notes= --numstat --objects --objects-edge \
    --objects-edge-aggressive --oneline --ours --output= --output-indicator-context= \
    --output-indicator-new= --output-indicator-old= --parents --patch --patch-with-raw \
    --patch-with-stat --patience --perl-regexp --pickaxe-all --pickaxe-regex --pretty= \
    --quiet --raw --reflog --regexp-ignore-case --relative= --relative-date \
    --remerge-diff --remotes= --remove-empty --rename-empty --reverse --right-only \
    --root --rotate-to= --shortstat --show-linear-break= --show-notes= \
    --show-notes-by-default --show-pulls --show-signature --simplify-by-decoration \
    --simplify-merges --since= --since-as-filter= --single-worktree --skip= --skip-to= \
    --sparse --src-prefix= --staged --standard-notes --stat= --stat-count= \
    --stat-graph-width= --stat-name-width= --stat-width= --stdin --submodule= --summary \
    --tags= --text --textconv --theirs --topo-order --unified= --unpacked --until= \
    --verify-objects --walk-reflogs --word-diff= --word-diff-regex= \
    --ws-error-highlight= -B= -C= -D -E -F -G= -I= -M= -O= -P -R -S= -U= -W -X= -a -b -c \
    -g -i -l= -m -p -q -r -s -t -u -v -w -z";
const OTHERS_REFLOG_SHOW: &str = "--abbrev= --abbrev-commit --after= --all --all-match --alternate-refs --always \
    --ancestry-path= --anchored= --author= --author-date-order --base --basic-regexp \
    --before= --binary --bisect --boundary --branches= --break-rewrites= --cached --cc \
    --check --cherry --cherry-mark --cherry-pick --children --color= --color-moved= \
    --color-moved-ws= --color-words= --combined-all-paths --committer= --compact-summary \
    --count --cumulative --date= --date-order --dd --default= --default-prefix --dense \
    --diff-algorithm= --diff-filter= --diff-merges= --dirstat= --dirstat-by-file= \
    --do-walk --dst-prefix= --encode-email-headers --encoding= --end-of-options \
    --exclude= --exclude-first-parent-only --exclude-hidden= --exclude-promisor-objects \
    --exit-code --expand-tabs= --ext-diff --extended-regexp --filter= --find-copies= \
    --find-copies-harder --find-object= --find-renames= --first-parent --fixed-strings \
    --follow --format= --full-diff --full-history --full-index --function-context \
    --glob= --graph --grep= --grep-reflog= --histogram --ignore-all-space \
    --ignore-blank-lines --ignore-cr-at-eol --ignore-matching-lines= --ignore-missing \
    --ignore-space-at-eol --ignore-space-change --ignore-submodules= --in-commit-order \
    --indent-heuristic --indexed-objects --inter-hunk-context= --invert-grep \
    --irreversible-delete --ita-invisible-in-index --ita-visible-in-index --left-only \
    --left-right --line-prefix= --log-size --max-age= --max-count= --max-depth= \
    --max-parents= --maximal-only --merge --merge-base --merges --min-age= \
    --min-parents= --minimal --name-only --name-status --no-abbrev --no-abbrev-commit \
    --no-color --no-color-moved --no-color-moved-ws --no-commit-id --no-compact-summary \
    --no-diff-merges --no-encode-email-headers --no-exit-code --no-expand-tabs \
    --no-ext-diff --no-filter --no-find-copies-harder --no-follow --no-full-index \
    --no-function-context --no-graph --no-ignore-matching-lines --no-indent-heuristic \
    --no-index --no-kept-objects= --no-max-parents --no-merges --no-min-parents \
    --no-notes --no-patch --no-prefix --no-quiet --no-relative --no-rename-empty \
    --no-renames --no-show-signature --no-standard-notes --no-text --no-textconv \
    --no-walk= --not --notes= --numstat --objects --objects-edge \
    --objects-edge-aggressive --oneline --ours --output= --output-indicator-context= \
    --output-indicator-new= --output-indicator-old= --parents --patch --patch-with-raw \
    --patch-with-stat --patience --perl-regexp --pickaxe-all --pickaxe-regex --pretty= \
    --quiet --raw --reflog --regexp-ignore-case --relative= --relative-date \
    --remerge-diff --remotes= --remove-empty --rename-empty --reverse --right-only \
    --root --rotate-to= --shortstat --show-linear-break= --show-notes= \
    --show-notes-by-default --show-pulls --show-signature --simplify-by-decoration \
    --simplify-merges --since= --since-as-filter= --single-worktree --skip= --skip-to= \
    --sparse --src-prefix= --staged --standard-notes --stat= --stat-count= \
    --stat-graph-width= --stat-name-width= --stat-width= --stdin --submodule= --summary \
    --tags= --text --textconv --theirs --topo-order --unified= --unpacked --until= \
    --verify-objects --walk-reflogs --word-diff= --word-diff-regex= \
    --ws-error-highlight= -B= -C= -D -E -F -G= -I= -M= -O= -P -R -S= -U= -W -X= -a -b -c \
    -g -i -l= -m -p -q -r -s -t -u -v -w -z";
const OTHERS_REFLOG_EXPIRE: &str = "--all --dry-run --no-dry-run --rewrite --single-worktree --stale-fix --updateref \
    --verbose -n";
const OTHERS_REFLOG_DELETE: &str = "--dry-run --no-dry-run --rewrite --updateref --verbose -n";
const OTHERS_REFLOG_DROP: &str = "--all --no-all --single-worktree";
const OTHERS_WORKTREE: &str = "";
const OTHERS_WORKTREE_LIST: &str = "--expire= --no-porcelain --porcelain --verbose -v -z";
const OTHERS_WORKTREE_ADD: &str = "--checkout --detach --force --guess-remote --lock --no-force --orphan --quiet \
    --reason= --relative-paths --track -d -f -q";
const OTHERS_WORKTREE_REMOVE: &str = "--force --no-force -f";
const OTHERS_WORKTREE_PRUNE: &str = "--dry-run --expire= --no-dry-run --verbose -n -v";
const OTHERS_CLEAN: &str = "--exclude= --interactive --no-quiet --quiet -X -e= -i -q";
const OTHERS_SYMBOLIC_REF: &str = "--no-quiet --recurse -m=";
