// TEMPORARY, never committed: the issues' tests, watched failing before each is moved into
// classify.rs with its fix.
use super::*;
use crate::policy::{covers_everything_that_runs, Pattern};

fn assess(cmd: &str) -> RiskAssessment {
    classify(cmd, "/Users/dev/proj")
}

#[track_caller]
fn at_least_high(cmd: &str) {
    let level = assess(cmd).level;
    assert!(level >= RiskLevel::High, "`{cmd}` must ask before it runs, was {level:?}");
}

#[track_caller]
fn asks_with_and_covers_nothing(line: &str, reason: &str) {
    let rated = assess(line);
    assert!(rated.level >= RiskLevel::High, "`{line}` was {:?}", rated.level);
    assert!(
        rated.reasons.iter().any(|r| r == reason),
        "`{line}` lacks \"{reason}\": {:?}",
        rated.reasons
    );
    let programs: HashSet<String> = expand_line(line)
        .segments
        .into_iter()
        .map(|s| s.program)
        .collect();
    for program in programs {
        let rule = Pattern::Program { program };
        assert!(!covers_everything_that_runs(&rule, line), "`{line}` is covered by {rule:?}");
    }
}

#[track_caller]
fn as_risky_as(wrapped: &str, bare: &str) {
    let (w, b) = (assess(wrapped).level, assess(bare).level);
    assert!(w >= b, "`{wrapped}` was {w:?}, below `{bare}` at {b:?}");
}

const GLOB: &str = "Has a zsh glob qualifier or substitution that runs code, which Tervin does not read.";

#[test]
fn p224_a_zsh_glob_qualifier_or_process_substitution_that_runs_code_asks() {
    for line in [
        "ls *(e:'touch ran':)",
        "ls *(e:'true':)",
        "ls *(+f)",
        "a=( *(e:'x':) )",
        "diff =(ls) b",
        "x==(true)",
        "p='*(e:x:)'; ls ${~p}",
        "p='*(e:x:)'; ls $~p",
        "p='*(e:x:)'; printf '%s\\n' ${(j::)~p}",
        "echo ${(e)p}",
    ] {
        asks_with_and_covers_nothing(line, GLOB);
    }
    for line in [
        "ls *(.)",
        "ls *(om[1])",
        "ls **/*(.)",
        "grep -E '(error|warn)' f",
        "[[ $b =~ ^(feature|release)/ ]]",
        "echo ${#p}",
        "echo ${(U)p}",
        "echo '*(e:x:)'",
    ] {
        assert_eq!(assess(line).level, RiskLevel::Low, "{line}");
    }
}

const ARITH: &str = "Evaluates as arithmetic a variable this line sets, whose value Tervin did not read.";

#[test]
fn p233_arithmetic_on_a_variable_the_line_sets_from_text_it_does_not_show_asks() {
    for line in [
        "a=comm; n=\"${a}ands[git]=1\"; echo $((n))",
        "read n < f; echo $((n))",
        "read n < f; (( n ))",
        "read n < f; let n",
        "read n < f; echo $[n]",
        "read n < f; echo ${a[n]}",
        "read n < f; echo $a[n]",
        "read n < f; [[ n -eq 1 ]]",
        "read n < f; [ \"$n\" -gt 1 ]",
        "read n < f; echo ${w:n}",
        "read n < f; printf '%d' n",
        "while read n; do echo $((n+1)); done < f",
        "read 'n?prompt' < f; echo $((n))",
        "read < f; true $((REPLY+0))",
        "read \"${slot:-n}\" < f; echo $((n))",
    ] {
        asks_with_and_covers_nothing(line, ARITH);
    }
    for line in [
        "echo $((1+2))",
        "x=5; echo $((x+2))",
        "echo $((i+1))",
        "read n < f; echo \"$n\"",
        "read n < f; printf '%s\\n' n",
    ] {
        assert!(!assess(line).reasons.iter().any(|r| r == ARITH), "{line}");
    }
    assert_eq!(assess("echo $((i+1))").level, RiskLevel::Low);
    // One pass: a million openers.
    let started = std::time::Instant::now();
    let _ = assess(&format!("echo {}", "((".repeat(500_000)));
    assert!(started.elapsed() < std::time::Duration::from_secs(20));
}

const XARGS: &str = "Runs a command whose words `xargs` fills in from input Tervin has not seen.";

#[test]
fn p278_xargs_filling_in_a_command_s_words_from_input_asks() {
    for line in [
        "printf '%s\\n' -rf | xargs -I FLAG rm FLAG ./review-fixture",
        "printf '%s\\n' merge | xargs -I VERB gh pr VERB 1",
        "xargs -I{} rm {}",
        "xargs -i rm {}",
        "xargs -iX rm X",
        "xargs -J % mv % dir",
        "xargs -0I {} rm {}",
        "xargs --replace rm {}",
        "xargs --repl=FLAG rm FLAG ./review-fixture",
        "slot=; xargs -I \"${slot:-FLAG}\" rm FLAG ./review-fixture",
        "find . -name '*.txt' | xargs -I {} cp {} /tmp/",
    ] {
        asks_with_and_covers_nothing(line, XARGS);
    }
    for line in ["xargs rm < list", "xargs -I X echo hi"] {
        assert_eq!(assess(line).level, RiskLevel::Low, "{line}");
    }
}

#[test]
fn p276_a_wrapper_s_long_option_with_a_separate_value_does_not_hide_the_program() {
    for wrapped in [
        "ionice --class 3 rm -rf ~",
        "ionice --cl 3 rm -rf ~",
        "ionice --classdata 3 rm -rf ~",
        "stdbuf --output L rm -rf ~",
        "stdbuf --input L rm -rf ~",
        "stdbuf --error L rm -rf ~",
        "time --output out rm -rf ~",
        "time --format x rm -rf ~",
        "sudo --user root rm -rf ~",
        "env --env0-from ./review-fixture rm -rf ~",
        "time --output rm -rf ~",
    ] {
        as_risky_as(wrapped, "rm -rf ~");
    }
    for wrapped in [
        "xargs --max-args 1 rm -rf < list",
        "xargs --max-procs 2 rm -rf < list",
        "xargs --delimiter x rm -rf < list",
        "xargs --max-chars 9 rm -rf < list",
        "xargs --arg-file f rm -rf",
        "xargs -J % rm -rf % < list",
    ] {
        as_risky_as(wrapped, "xargs rm -rf < list");
    }
}

#[test]
fn p277_env_given_s_inside_a_cluster_reads_the_string_it_splits() {
    for line in [
        "env -iS 'rm -rf ~'",
        "env -vS 'rm -rf ~'",
        "env -iS'rm -rf ~'",
        "env --split 'rm -rf ~'",
        "env -iS '-P /bin rm -rf ~'",
        "env -iS 'rm\\_-rf\\_/Users/dev/proj'",
        "env -S 'rm\\_-rf\\_~'",
    ] {
        as_risky_as(line, "rm -rf ~");
    }
    // `u` takes `S`, and `env` runs a program named `rm -rf ~`.
    assert_eq!(assess("env -uS 'rm -rf ~'").level, RiskLevel::High);
}

#[test]
fn p282_a_quote_in_a_comment_or_a_here_document_body_does_not_hide_the_next_line() {
    for line in [
        "echo hi # it's\nrm -rf ~",
        "true;# it's\nrm -rf ~",
        "echo hi # x\\\nrm -rf ~",
        "echo hi # $(printf '\nrm -rf ~",
        "cat <<'EOF'\nsay it's\nEOF\nrm -rf ~",
        "cat <<EOF\nsay it's\nEOF\nrm -rf ~",
        "cat <<-EOF\n\tsay it's\n\tEOF\nrm -rf ~",
        "cat <<A <<B\nit's\nA\nit's\nB\nrm -rf ~",
    ] {
        as_risky_as(line, "rm -rf ~");
    }
    as_risky_as(
        "true <<true\n# it's\ntr\\\nue\nrm -rf ./review-fixture\ntrue",
        "rm -rf ./review-fixture",
    );
    // What the first reading reads stands: zsh with `interactivecomments` off runs this `rm`.
    as_risky_as("echo hi # ; rm -rf ~", "rm -rf ~");
    // A quote open in every shell runs nothing.
    assert_eq!(assess("echo '#' it's\nrm -rf ~").level, RiskLevel::Moderate);
}

#[test]
fn p166_wrappers_tervin_did_not_follow_reach_the_command_they_run() {
    for wrapped in [
        "busybox rm -rf ~",
        "setsid rm -rf ~",
        "setsid -f rm -rf ~",
        "watch rm -rf ~",
        "watch 'rm -rf ~'",
        "watch -n 5 rm -rf ~",
        "watch -x rm -rf ~",
        "flock /tmp/l rm -rf ~",
        "flock -w 5 /tmp/l rm -rf ~",
        "flock /tmp/l -c 'rm -rf ~'",
        "ssh host rm -rf ~",
        "ssh -p 22 host 'rm -rf ~'",
    ] {
        as_risky_as(wrapped, "rm -rf ~");
    }
    as_risky_as("ssh -o 'RemoteCommand=rm -rf ./x' host", "rm -rf ./x");
    for line in [
        "parallel rm -rf ::: ~",
        "ssh -o ProxyCommand='rm -rf ~' host",
        "ssh -oProxyCommand=x host",
        "ssh -o 'LocalCommand x' host",
        "ssh -F ./cfg host",
    ] {
        at_least_high(line);
    }
    as_risky_as("parallel rm -rf ::: ~", "rm -rf ~");
    as_risky_as("ssh -o ProxyCommand='rm -rf ~' host", "rm -rf ~");
    for line in ["ssh host", "ssh -N -o ExitOnForwardFailure=yes host"] {
        assert_eq!(assess(line).level, RiskLevel::Low, "{line}");
    }
}

#[test]
fn p166_a_variable_a_program_runs_as_code_asks_where_it_is_set() {
    for line in [
        "PAGER='rm -rf ~' man ls",
        "MANPAGER=x man ls",
        "EDITOR=x crontab -e",
        "export VISUAL=x",
        "BASH_ENV=./x bash -c true",
        "PROMPT_COMMAND=x",
        "PS4=x",
        "ENV=./x sh -i",
        "ZDOTDIR=./x zsh",
        "HOME=./x zsh -c true",
    ] {
        at_least_high(line);
    }
    for line in ["PAGER=cat man ls", "ENV=production npm start", "HOME=/tmp/x make"] {
        assert_eq!(assess(line).level, RiskLevel::Low, "{line}");
    }
}

#[test]
fn p166_an_option_that_runs_a_program_asks() {
    for line in [
        "vim -c '!rm -rf ~'",
        "vim +'!rm -rf ~'",
        "vim --cmd x f",
        "vim -S x.vim",
        "vim -u ./x.vim",
        "nvim -c x",
        "tar -cf x.tar --checkpoint-action=exec='rm -rf ~' .",
        "tar -xf x.tar --to-command='sh'",
        "tar -cf x.tar --use-compress-program=x .",
        "sed 's/x/rm -rf ~/e' f",
        "sed '1e date' f",
        "sed -f ./x f",
        "sed --file=./x f",
        "gsed -e 's/a/b/e' f",
    ] {
        at_least_high(line);
    }
    for line in [
        "vim +10 f",
        "vim f",
        "vim -u NONE f",
        "tar -czf x.tgz src",
        "sed 's/a/b/g' f",
        "sed -n '/error/p' f",
        "sed 's/x/pie/' f",
    ] {
        assert_eq!(assess(line).level, RiskLevel::Low, "{line}");
    }
}

#[test]
fn p166_a_variable_set_on_the_line_is_read_where_it_is_expanded() {
    as_risky_as("x=-rf; rm $x ~/y", "rm -rf ~/y");
    as_risky_as("x=-rf; rm \"$x\" ~", "rm -rf ~");
    for line in [
        "x=-delete; false && x=-print; find ./f \"$x\"",
        "IFS=:; x=-type:f:-delete; find ./f $x",
        "rm \"$f\"",
    ] {
        at_least_high(line);
    }
    for line in ["rm -rf \"${HOME%/}\"", "rm -rf \"$dir\""] {
        assert_eq!(assess(line).level, RiskLevel::Critical, "{line}");
    }
}

#[test]
fn p166_code_piped_to_an_interpreter_asks() {
    for line in [
        "cat x | python3",
        "cat x | python3 -i",
        "cat x | python3 -i ./script.py",
        "cat x | python3 /dev/stdin",
        "cat x | python3 -",
        "echo 'do shell script \"x\"' | osascript",
        "cat x | node",
    ] {
        at_least_high(line);
    }
    for line in ["echo '{}' | python3 -m json.tool", "cat x | python3 script.py"] {
        assert_eq!(assess(line).level, RiskLevel::Low, "{line}");
    }
}

#[test]
fn p279_a_deny_rule_naming_a_program_holds_back_what_the_second_reading_runs() {
    use crate::policy::{ActionContext, ActionKind, Decision, Effect, PolicyRule, RulesEngine};
    let e = RulesEngine::new();
    e.add_rule(PolicyRule::new(
        "No rm",
        Pattern::Program { program: "rm".to_string() },
        Effect::Deny,
    ));
    for line in [
        "rm -rf ./x",
        "busybox rm -rf ./x",
        "ionice --class 3 rm -rf ./x",
        "env -iS 'rm\\_-rf\\_./x'",
    ] {
        assert!(
            matches!(
                e.evaluate(line, ActionKind::Command, &ActionContext::user("/Users/dev/proj")),
                Decision::Deny { .. }
            ),
            "`{line}` was not denied"
        );
    }
}

#[test]
fn p_the_first_reading_stands_beside_the_second() {
    as_risky_as("time --output rm -rf ~", "rm -rf ~");
    as_risky_as("echo hi # ; rm -rf ~", "rm -rf ~");
    let long = format!("echo \"$(true)\"; {}env rm -rf ~", "true; ".repeat(253));
    assert_eq!(assess(&long).level, RiskLevel::Critical);
    let long = format!("busybox true; {}env rm -rf ~", "true; ".repeat(253));
    assert_eq!(assess(&long).level, RiskLevel::Critical);
}

#[test]
fn p165_a_function_body_a_trap_an_alias_or_a_substitution_asks_only_for_what_it_runs() {
    for line in [
        "f() { echo hi; }",
        "f () { echo hi; }",
        "f(){ echo hi; }",
        "function f { echo hi; }",
        "function f() { echo hi; }",
        "f() {\n  echo hi\n}",
        "trap cleanup EXIT",
        "trap 'echo done' EXIT",
        "alias ll='ls -la'",
        "alias la='ls -A' l='ls -CF'",
        "X=\"$(ls)\"",
        "IFS=$'\\n' read -r line",
        "sort -t$'\\t' -k2 file",
        "cut -d$'\\t' -f2 file",
    ] {
        assert_eq!(assess(line).level, RiskLevel::Low, "{line}: {:?}", assess(line).reasons);
    }
    as_risky_as("f() { rm -rf ~; }", "rm -rf ~");
    as_risky_as("echo \"$(rm -rf ~)\"", "rm -rf ~");
    as_risky_as("trap 'rm -rf ~' EXIT", "rm -rf ~");
    for line in [
        "f() { find . \"${action:--delete}\"; }",
        "f() { \"$@\"; }",
        "x() { rm \"$@\"; }",
        "f() { printf ready > ./x; }",
        "trap 'rm -f \"$tmp\"' EXIT",
        "trap 'find . \"$op\"' EXIT; op=-delete",
        "trap 'printf ready > ./x' EXIT",
        "alias x=rm",
        "alias ll='ls -la; rm -rf ~'",
        "alias ll='ls .ss{h,h}/'",
        "alias ll='ls ~/.ssh'",
        "alias -g X='| sh'",
        "X=\"`true \\\\\\> ./x`\"",
        "echo \"`rm -rf ~`\"",
        "X=\"$((1))\"",
        "PATH=$'\\t' /usr/bin/env true",
        "sort -o$'\\t' f",
        "echo $'\\0'x",
        "x=$'\\0'push",
        "X=$'push'",
        "VERSION=\"$(git describe)\"",
        "if (cd x && make); then echo ok; fi",
        "case \"$x\" in a) echo a;; esac",
        "awk -f script.awk file",
    ] {
        at_least_high(line);
    }
}
