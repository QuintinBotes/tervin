//! What zsh 5.9, bash 3.2.57 and `/bin/sh` do with the words spec 054 calls plain and with
//! the builtins it lets stand beside git, observed in the real shells.
//!
//! These call nothing in the crate. They are the premises FR-005, FR-009, FR-035 and FR-037
//! rest on (tasks.md T007, T029 and T032; research R19, R20, R21 and R24), so a shell that
//! starts giving a listed character a meaning, or a kept builtin an effect, fails here
//! first, which is when the spec's list has to shrink. `printf '<%s>'` stands in for git,
//! so each argument a command would receive is printed in its own brackets.
//!
//! Every shell runs from an empty environment, with a fixed PATH and a HOME inside the
//! test's own temporary directory, so nothing of the person's (a `BASH_ENV`, a `.zshenv`,
//! a PATH that finds another `ls`) can change what is observed.

use std::collections::{BTreeMap, BTreeSet};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::Command;

/// A shell as these tests start it.
struct Shell {
    label: &'static str,
    program: &'static str,
    /// Given before `-c`.
    flags: &'static [&'static str],
    /// The text of a `.zshenv` in a temporary ZDOTDIR, which zsh reads before the line.
    /// Options set on the `-c` line itself come too late for words zsh has already
    /// parsed (research R19's note on `rcquotes`).
    zshenv: Option<&'static str>,
}

const ZSH: Shell = Shell {
    label: "zsh -f",
    program: "/bin/zsh",
    flags: &["-f"],
    zshenv: None,
};

/// The seven options FR-005 names, each of which gives some character a meaning.
const FR_005_ZSH_OPTIONS: [&str; 7] = [
    "extendedglob",
    "globsubst",
    "magicequalsubst",
    "rcquotes",
    "kshglob",
    "braceccl",
    "shwordsplit",
];

/// No `-f`, which would skip the startup file the options are in.
const ZSH_OPTIONS: Shell = Shell {
    label: "zsh with FR-005's seven options",
    program: "/bin/zsh",
    flags: &[],
    zshenv: Some(
        "setopt extendedglob globsubst magicequalsubst rcquotes kshglob braceccl shwordsplit\n",
    ),
};

const ZSH_MAGICEQUALSUBST: Shell = Shell {
    label: "zsh with magicequalsubst",
    program: "/bin/zsh",
    flags: &[],
    zshenv: Some("setopt magicequalsubst\n"),
};

const BASH: Shell = Shell {
    label: "bash",
    program: "/bin/bash",
    flags: &[],
    zshenv: None,
};

/// `-O` sets the option before the line is parsed, which is when extglob decides what a
/// parenthesis after `@`, `+` or `!` means.
const BASH_EXTGLOB: Shell = Shell {
    label: "bash -O extglob",
    program: "/bin/bash",
    flags: &["-O", "extglob"],
    zshenv: None,
};

const SH: Shell = Shell {
    label: "sh",
    program: "/bin/sh",
    flags: &[],
    zshenv: None,
};

/// Each test returns early, naming the shell, when one it runs is absent.
fn present(shells: &[&Shell]) -> bool {
    for shell in shells {
        if !Path::new(shell.program).exists() {
            eprintln!("skipped: {} is not on this machine", shell.program);
            return false;
        }
    }
    true
}

/// A temporary directory holding `work`, where every line runs, and `home`. `work` holds
/// empty files named `--discard-changes`, `other`, `HEAD`, `1` and `x`, so a word that
/// globs hands the program an option (research R19). Removed on drop.
struct Bench(PathBuf);

impl Bench {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "tervin-054-shells-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        let bench = Self(dir);
        std::fs::create_dir_all(bench.work()).expect("could not make a scratch directory");
        std::fs::create_dir_all(bench.home()).expect("could not make a scratch directory");
        for name in ["--discard-changes", "other", "HEAD", "1", "x"] {
            std::fs::write(bench.work().join(name), "").unwrap();
        }
        bench
    }

    fn work(&self) -> PathBuf {
        self.0.join("work")
    }

    fn home(&self) -> PathBuf {
        self.0.join("home")
    }

    fn out(&self, shell: &Shell, line: &str) -> String {
        self.out_with(shell, line, &[])
    }

    /// Runs `line` under `shell -c` and returns what it printed. Two positional
    /// parameters follow it, so a form that resets them shows in `$#`.
    fn out_with(&self, shell: &Shell, line: &str, env: &[(&str, &str)]) -> String {
        let mut command = Command::new(shell.program);
        command
            .args(shell.flags)
            .arg("-c")
            .arg(line)
            .args(["premise", "p1", "p2"])
            .current_dir(self.work())
            .env_clear()
            .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
            .env("HOME", self.home())
            .envs(env.iter().copied());
        if let Some(text) = shell.zshenv {
            let zdotdir = self.home().join(shell.label.replace(' ', "-"));
            std::fs::create_dir_all(&zdotdir).unwrap();
            std::fs::write(zdotdir.join(".zshenv"), text).unwrap();
            command.env("ZDOTDIR", zdotdir);
        }
        let out = command.output().expect("could not run the shell");
        String::from_utf8_lossy(&out.stdout).into_owned()
    }
}

impl Drop for Bench {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).ok();
    }
}

/// The arguments `printf '<%s>'` received, read back from what it printed. Exact as long
/// as no argument holds `><`, which `printf_line` checks of what it expects.
fn args(printed: &str) -> Vec<String> {
    match printed.strip_prefix('<').and_then(|s| s.strip_suffix('>')) {
        Some(inner) => inner.split("><").map(str::to_string).collect(),
        None => vec![printed.to_string()],
    }
}

/// `printf '<%s>'` over each word as it is written, and what each should arrive as.
fn printf_line(words: &[(String, String)]) -> (String, Vec<String>) {
    let written: Vec<&str> = words.iter().map(|(source, _)| source.as_str()).collect();
    let expected: Vec<String> = words.iter().map(|(_, text)| text.clone()).collect();
    assert!(
        expected.iter().all(|text| !text.contains("><")),
        "a word holding `><` would make the read-back ambiguous"
    );
    (format!("printf '<%s>' {}", written.join(" ")), expected)
}

fn owned(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
    pairs
        .iter()
        .map(|(source, text)| (source.to_string(), text.to_string()))
        .collect()
}

/// The words research R19 printed, as written and as they arrive.
const R19_WORDS: [(&str, &str); 14] = [
    ("HEAD", "HEAD"),
    ("main...HEAD", "main...HEAD"),
    ("--format=%h", "--format=%h"),
    ("user.name=x", "user.name=x"),
    ("origin/main:refs/heads/x", "origin/main:refs/heads/x"),
    ("a,b", "a,b"),
    ("-1", "-1"),
    ("@", "@"),
    ("a+b", "a+b"),
    ("src/a.ts", "src/a.ts"),
    ("a%b", "a%b"),
    ("\"fix the gate\"", "fix the gate"),
    ("'HEAD~1'", "HEAD~1"),
    ("''", ""),
];

/// Every character FR-005 allows, unquoted, single-quoted and double-quoted.
fn fr_005_words() -> Vec<(String, String)> {
    let mut words = owned(&[
        ("abcdefghijklmnopqrstuvwxyz", "abcdefghijklmnopqrstuvwxyz"),
        ("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
        ("0123456789", "0123456789"),
        ("-_./:@%+,", "-_./:@%+,"),
        ("a'b c'\"d e\"f", "ab cd ef"),
        ("\"x\"'y'z", "xyz"),
        ("\"\"", ""),
    ]);
    for c in "-_./:@%+,".chars() {
        words.push((c.to_string(), c.to_string()));
    }
    // Inside single quotes any character but `'`; inside double quotes any but `$`, a
    // backtick, `\`, `!` and the closing `"`. A tab, a newline and one character outside
    // ASCII stand for the rest.
    let printable = (' '..='~').chain(['\t', '\n', 'é']);
    let single: String = printable.clone().filter(|c| *c != '\'').collect();
    let double: String = printable.filter(|c| !"$`\\!\"".contains(*c)).collect();
    words.push((format!("'{single}'"), single));
    words.push((format!("\"{double}\""), double));
    words.extend(owned(&R19_WORDS));
    words
}

fn assert_zsh_options(bench: &Bench, shell: &Shell, options: &[&str]) {
    let set = bench.out(shell, "setopt");
    for option in options {
        assert!(
            set.lines().any(|line| line == *option),
            "{}: `{option}` is not on, so the case says nothing: {set}",
            shell.label
        );
    }
}

fn env_holds(printed: &str, entry: &str) -> bool {
    printed.lines().any(|line| line == entry)
}

/// Lines of output between the `echo @@` marks a line prints.
fn segments(printed: &str) -> Vec<&str> {
    printed.split("\n@@\n").collect()
}

/// FR-005's premise, research R19 as a test: a plain word reaches the program as one
/// argument, its text after quote removal, under every option FR-005 names.
#[test]
fn plain_words_reach_the_program_unchanged_in_every_shell() {
    let shells = [&ZSH, &ZSH_OPTIONS, &BASH, &BASH_EXTGLOB, &SH];
    if !present(&shells) {
        return;
    }
    let bench = Bench::new();
    assert_zsh_options(&bench, &ZSH_OPTIONS, &FR_005_ZSH_OPTIONS);
    assert_eq!(
        bench
            .out(&BASH_EXTGLOB, "shopt extglob")
            .split_whitespace()
            .collect::<Vec<_>>(),
        ["extglob", "on"]
    );

    let (line, expected) = printf_line(&fr_005_words());
    for shell in shells {
        assert_eq!(args(&bench.out(shell, &line)), expected, "{}", shell.label);
    }

    // The case can fail: the characters FR-005 refuses do what they are refused for.
    let globbed = args(&bench.out(&ZSH_OPTIONS, "printf '<%s>' ^x"));
    assert_ne!(globbed, ["^x"]);
    assert!(
        globbed.iter().any(|arg| arg == "--discard-changes"),
        "{globbed:?}"
    );
    assert_ne!(args(&bench.out(&ZSH, "printf '<%s>' =ls")), ["=ls"]);
}

/// D28's premise, research R20 as a test: `printf` assigns, so it is off FR-009's list,
/// and the five builtins kept on it beside git assign nothing but the directory.
#[test]
fn printf_assigns_and_the_builtins_beside_git_assign_nothing_but_the_directory() {
    let shells = [&ZSH, &BASH, &SH];
    if !present(&shells) {
        return;
    }
    let bench = Bench::new();
    std::fs::create_dir_all(bench.work().join("d1")).unwrap();
    let exported = [("GIT_CONFIG_COUNT", "0")];

    for shell in shells {
        let before = bench.out_with(shell, "/usr/bin/env", &exported);
        assert!(env_holds(&before, "GIT_CONFIG_COUNT=0"), "{}", shell.label);
        let after = bench.out_with(
            shell,
            "printf x%n GIT_CONFIG_COUNT; echo; /usr/bin/env",
            &exported,
        );
        assert!(
            env_holds(&after, "GIT_CONFIG_COUNT=1"),
            "{}: {after}",
            shell.label
        );
    }
    let after = bench.out_with(
        &ZSH,
        "printf %d GIT_CONFIG_COUNT=1; echo; /usr/bin/env",
        &exported,
    );
    assert!(env_holds(&after, "GIT_CONFIG_COUNT=1"), "zsh: {after}");

    // These change by themselves on every command: the exit status under its four names,
    // the last argument, the line number, the clock and the random number generator.
    let volatile = [
        "?",
        "'?'",
        "status",
        "pipestatus",
        "PIPESTATUS",
        "_",
        "LINENO",
        "SECONDS",
        "RANDOM",
    ];
    let listing = |text: &str| -> BTreeSet<String> { text.lines().map(str::to_string).collect() };
    let cases = [
        ("echo -n", &[][..]),
        ("echo 'a=b' x", &[][..]),
        ("pwd", &[][..]),
        ("pwd -P", &[][..]),
        ("true x=y", &[][..]),
        ("false x=y", &[][..]),
        ("cd d1", &["OLDPWD", "PWD"][..]),
        ("cd -", &["OLDPWD", "PWD"][..]),
    ];
    for shell in shells {
        for (case, expected) in cases {
            // Into a directory and back first, so that OLDPWD is set before the case.
            let line = format!("cd d1; cd ..; set; echo @@; {case}; echo; echo @@; set");
            let printed = bench.out(shell, &line);
            let parts = segments(&printed);
            assert_eq!(parts.len(), 3, "{}: {case}: {printed}", shell.label);
            let (before, after) = (listing(parts[0]), listing(parts[2]));
            let changed: BTreeSet<&str> = before
                .symmetric_difference(&after)
                .map(|line| line.split('=').next().unwrap_or(line))
                .filter(|name| !volatile.contains(name) && !name.starts_with("BASH_"))
                .collect();
            let expected: BTreeSet<&str> = expected.iter().copied().collect();
            assert_eq!(changed, expected, "{}: {case}", shell.label);
        }
    }
}

/// D29's premise, research R20 as a test: an `=` after an option's name, an identifier or
/// a configuration key reaches the program unchanged, and one at a word's start after
/// quote removal does not.
#[test]
fn an_equals_sign_reaches_the_program_unchanged_only_in_its_three_places() {
    let shells = [&ZSH, &ZSH_MAGICEQUALSUBST, &BASH, &SH];
    if !present(&shells) {
        return;
    }
    let bench = Bench::new();
    assert_zsh_options(&bench, &ZSH_MAGICEQUALSUBST, &["magicequalsubst"]);
    let words = [
        "--author=x",
        "-mfoo=bar",
        "core.abbrev=12",
        "-ccore.abbrev=12",
        "--set-upstream-to=origin/main",
    ];
    let (line, expected) = printf_line(&owned(&words.map(|word| (word, word))));
    for shell in shells {
        assert_eq!(args(&bench.out(shell, &line)), expected, "{}", shell.label);
    }

    // The case can fail: zsh reads `=` at the start of a word as it stands after quote
    // removal and puts the path of the command it names there.
    assert_ne!(args(&bench.out(&ZSH, "printf '<%s>' \"\"=git")), ["=git"]);
    assert_ne!(args(&bench.out(&ZSH, "printf '<%s>' ''=ls")), ["=ls"]);
}

/// The premise of FR-009's builtin rule, research R19 as a test: arithmetic evaluates a
/// variable's value as an expression, assignments included, with no `$` on the line.
#[test]
fn arithmetic_evaluates_a_name_s_value_with_no_dollar_sign() {
    let shells = [&ZSH, &BASH, &SH];
    if !present(&shells) {
        return;
    }
    let bench = Bench::new();
    let line = |form: &str| format!("n='GIT_CONFIG_COUNT=1'; set -a; {form}; /usr/bin/env");
    for shell in shells {
        for form in [
            "let n",
            "(( n ))",
            "[[ n -eq 1 ]]",
            "typeset -i x; x=n",
            "a[n]=1",
        ] {
            let printed = bench.out(shell, &line(form));
            assert!(
                env_holds(&printed, "GIT_CONFIG_COUNT=1"),
                "{}: `{form}`: {printed}",
                shell.label
            );
        }
        // The case can fail: with no arithmetic, or `test`, which does not evaluate its
        // operands as expressions (research R19), the variable is never set.
        for form in [":", "test n -eq 1"] {
            let printed = bench.out(shell, &line(form));
            assert!(
                !printed.contains("GIT_CONFIG_COUNT"),
                "{}: `{form}`: {printed}",
                shell.label
            );
        }
    }
}

/// The forms `set_keeps_only_its_control_flow_options_low` keeps, with the options each
/// names. Each turns its options on or each turns them off, never a mix.
const KEPT_SET_FORMS: [(&str, &[&str]); 20] = [
    ("set", &[]),
    ("set -e", &["errexit"]),
    ("set -u", &["nounset"]),
    ("set -eu", &["errexit", "nounset"]),
    ("set -ue", &["errexit", "nounset"]),
    ("set +e", &["errexit"]),
    ("set +x", &["xtrace"]),
    ("set +eux", &["errexit", "nounset", "xtrace"]),
    ("set -o errexit", &["errexit"]),
    ("set +o errexit", &["errexit"]),
    ("set -o nounset", &["nounset"]),
    ("set -o pipefail", &["pipefail"]),
    ("set +o pipefail", &["pipefail"]),
    ("set +o xtrace", &["xtrace"]),
    ("set -e -o pipefail", &["errexit", "pipefail"]),
    ("set -euo pipefail", &["errexit", "nounset", "pipefail"]),
    ("set -ueo pipefail", &["errexit", "nounset", "pipefail"]),
    ("set -eo pipefail", &["errexit", "pipefail"]),
    ("set -uo nounset", &["nounset"]),
    ("set -euo errexit", &["errexit", "nounset"]),
];

/// Every cluster ending in `o` the relief keeps, spelled as separate forms.
const CLUSTERS_APART: [(&str, &str); 5] = [
    ("set -euo pipefail", "set -e; set -u; set -o pipefail"),
    ("set -ueo pipefail", "set -u; set -e; set -o pipefail"),
    ("set -eo pipefail", "set -e; set -o pipefail"),
    ("set -uo nounset", "set -u; set -o nounset"),
    ("set -euo errexit", "set -e; set -u; set -o errexit"),
];

/// Every option a shell lists, with its value. `shopt` is bash's second list, and
/// `/bin/sh` is bash here.
fn options_of(listing: &str) -> BTreeMap<String, String> {
    listing
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            Some((fields.next()?.to_string(), fields.next()?.to_string()))
        })
        .collect()
}

struct Around {
    options_before: BTreeMap<String, String>,
    options_after: BTreeMap<String, String>,
    env_before: String,
    env_after: String,
    count_before: String,
    count_after: String,
    words_after: Vec<String>,
}

/// Runs `form` between two readings of the options, the exported environment and `$#`,
/// then prints R19's plain words.
fn around(bench: &Bench, shell: &Shell, form: &str) -> Around {
    let list = if shell.program == "/bin/zsh" {
        "set -o"
    } else {
        "set -o; shopt"
    };
    let (printf, _) = printf_line(&owned(&R19_WORDS));
    let line = format!(
        "{list}; echo @@; /usr/bin/env; echo @@; echo $#; echo @@; {form}; echo; echo @@; \
         {list}; echo @@; /usr/bin/env; echo @@; echo $#; echo @@; {printf}"
    );
    let printed = bench.out(shell, &line);
    let parts = segments(&printed);
    assert_eq!(parts.len(), 8, "{}: `{form}`: {printed}", shell.label);
    Around {
        options_before: options_of(parts[0]),
        options_after: options_of(parts[4]),
        env_before: parts[1].to_string(),
        env_after: parts[5].to_string(),
        count_before: parts[2].to_string(),
        count_after: parts[6].to_string(),
        words_after: args(parts[7]),
    }
}

/// FR-035's kept list, research R21 as a test: each kept `set` form changes the options
/// it names and nothing else a later git could see.
#[test]
fn the_set_forms_kept_low_change_only_the_options_they_name() {
    let shells = [&ZSH, &BASH, &SH];
    if !present(&shells) {
        return;
    }
    let bench = Bench::new();
    let r19: Vec<String> = R19_WORDS.iter().map(|(_, text)| text.to_string()).collect();
    for shell in shells {
        for (form, named) in KEPT_SET_FORMS {
            let seen = around(&bench, shell, form);
            let changed: BTreeSet<&str> = seen
                .options_after
                .iter()
                .filter(|(name, value)| seen.options_before.get(*name) != Some(*value))
                .map(|(name, _)| name.as_str())
                .chain(
                    seen.options_before
                        .keys()
                        .filter(|name| !seen.options_after.contains_key(*name))
                        .map(String::as_str),
                )
                .collect();
            // Every option named is off in a fresh shell, so a form that turns its options
            // on changes exactly those, and one that turns them off changes none.
            let expected: BTreeSet<&str> = if form.contains(" +") {
                BTreeSet::new()
            } else {
                named.iter().copied().collect()
            };
            assert_eq!(changed, expected, "{}: `{form}`", shell.label);
            assert_eq!(seen.env_after, seen.env_before, "{}: `{form}`", shell.label);
            assert_eq!(seen.count_before, "2", "{}: `{form}`", shell.label);
            assert_eq!(seen.count_after, "2", "{}: `{form}`", shell.label);
            assert_eq!(seen.words_after, r19, "{}: `{form}`", shell.label);
        }
        // R21 ran only `-euo pipefail`; each cluster must do what its separate forms do.
        for (cluster, apart) in CLUSTERS_APART {
            assert_eq!(
                around(&bench, shell, cluster).options_after,
                around(&bench, shell, apart).options_after,
                "{}: `{cluster}` against `{apart}`",
                shell.label
            );
        }
        // The case can fail: `-a` exports every later assignment.
        let seen = around(&bench, shell, "set -a; y=1");
        assert_ne!(seen.env_after, seen.env_before, "{}", shell.label);
        assert!(env_holds(&seen.env_after, "y=1"), "{}", shell.label);
    }
}

/// Why a word naming zsh's `options` asks in `read`'s segment with no `[` (FR-035's closed
/// list, research R25): an array read into it sets the options it names, in a shell that
/// loaded no module by hand, because zsh autoloads zsh/parameter when the name is used.
#[test]
fn reading_an_array_into_zsh_s_options_turns_an_option_on() {
    if !present(&[&ZSH]) {
        return;
    }
    let bench = Bench::new();
    let on = |form: &str| {
        bench
            .out(&ZSH, &format!("{form}; setopt"))
            .lines()
            .any(|line| line == "globsubst")
    };
    assert!(on("echo 'globsubst on' | read -A options"));
    // The case can fail: the same read into any other name leaves the option off.
    assert!(!on("echo 'globsubst on' | read -A arr"));
}

/// Why a word naming zsh's `commands` asks in `zstyle`'s segment (FR-035; code review round
/// 2 finding 3): `zstyle -a` assigns the array it names, and into `commands` that replaces
/// the command hash, so a later plain `git` runs another program. `zstyle` is none of the
/// twelve builtins the rule read before, which is why it now reads every builtin's words.
#[test]
fn zstyle_given_commands_replaces_the_command_hash() {
    if !present(&[&ZSH]) {
        return;
    }
    let bench = Bench::new();
    let then_git = |form: &str| {
        bench.out(
            &ZSH,
            &format!("zstyle :x y git /usr/bin/printf; {form}; git status"),
        )
    };
    // `printf status` printed its one argument, where git would have printed nothing on
    // standard output outside a repository.
    assert_eq!(then_git("zstyle -a :x y commands"), "status");
    // The case can fail: the same into any other name leaves `git` as it was.
    assert_ne!(then_git("zstyle -a :x y arr"), "status");
}

/// Why an expansion that can assign asks whatever command holds it (FR-035, after code review
/// round 2): the shell assigns while it expands the word, before `ls` runs, and `ls` is no
/// builtin whose words a rule reads. In bash 3.2.57 that sets `BASH_ENV`, the file bash
/// sources before a later `#!/bin/bash` script.
#[test]
fn an_assigning_expansion_in_ls_s_words_sets_bash_env() {
    if !present(&[&BASH]) {
        return;
    }
    let bench = Bench::new();
    let after = |word: &str| {
        bench.out(
            &BASH,
            &format!("ls {word} >/dev/null 2>&1; echo \"[$BASH_ENV]\""),
        )
    };
    assert_eq!(after("${BASH_ENV:=/tmp/x}"), "[/tmp/x]\n");
    // The case can fail: an expansion that only reads a default leaves the name unset.
    assert_eq!(after("${BASH_ENV:-/tmp/x}"), "[]\n");
}

/// Why `-x` asks, research R21 as a test: with xtrace on, the shell expands PS4 before
/// each command, and that expansion runs command substitutions and arithmetic.
#[test]
fn xtrace_runs_what_ps4_holds_before_each_command() {
    let shells = [&ZSH, &BASH, &SH];
    if !present(&shells) {
        return;
    }
    let bench = Bench::new();
    let marker = bench.work().join("m");
    let exported = [("GIT_CONFIG_COUNT", "0")];
    // zsh expands PS4's `$(…)` and `$((…))` only under promptsubst, which is off by default.
    for (shell, prefix, xtrace_expands) in [
        (&BASH, "", true),
        (&SH, "", true),
        (&ZSH, "", false),
        (&ZSH, "setopt promptsubst; ", true),
    ] {
        for (set_x, expands) in [("set -x; ", xtrace_expands), ("", false)] {
            let case = format!("{} `{prefix}{set_x}`", shell.label);
            std::fs::remove_file(&marker).ok();
            bench.out(shell, &format!("{prefix}PS4='$(touch m)+ '; {set_x}true"));
            assert_eq!(marker.exists(), expands, "{case}: `touch m`");

            let printed = bench.out_with(
                shell,
                &format!("{prefix}PS4='$((GIT_CONFIG_COUNT=1))+ '; {set_x}/usr/bin/env"),
                &exported,
            );
            let count = if expands { "1" } else { "0" };
            assert!(
                env_holds(&printed, &format!("GIT_CONFIG_COUNT={count}")),
                "{case}: {printed}"
            );
        }
    }
}

/// The premise of FR-037's second form and its case, research R24 as a test: quote
/// removal joins a command name split by quotes or a backslash before the shell looks it
/// up, and on a volume that ignores case a name in capitals finds the same program.
#[test]
fn quote_removal_and_case_reach_the_program_in_every_shell() {
    let shells = [&ZSH, &BASH, &SH];
    if !present(&shells) {
        return;
    }
    let bench = Bench::new();
    for shell in shells {
        for (line, arg) in [
            ("p''rintf '<%s>' quote-split", "quote-split"),
            (r"pr\intf '<%s>' backslash-split", "backslash-split"),
        ] {
            assert_eq!(
                args(&bench.out(shell, line)),
                [arg],
                "{}: {line}",
                shell.label
            );
        }
    }

    // Lookup by PATH finds `PRINTF` exactly when the volume holding /usr/bin answers for
    // `printf` under that name, which is the same file, not a second one.
    let same_file = match (
        std::fs::metadata("/usr/bin/printf"),
        std::fs::metadata("/usr/bin/PRINTF"),
    ) {
        (Ok(lower), Ok(upper)) => lower.ino() == upper.ino() && lower.dev() == upper.dev(),
        _ => false,
    };
    if !same_file {
        eprintln!(
            "skipped the case half: the volume holding /usr/bin tells `PRINTF` from \
             `printf`, so no shell here can reach one by the other"
        );
        return;
    }
    for shell in shells {
        let line = "PRINTF '<%s>' case";
        assert_eq!(
            args(&bench.out(shell, line)),
            ["case"],
            "{}: {line}",
            shell.label
        );
    }
}
