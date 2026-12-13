//! Whether a command line only reads, for a Role's permission level (#100).
//!
//! Not the classifier: that one rates risk and lets ordinary writes through. This one answers
//! yes only for a line it read completely, so its wrong answers hold a read for a person and
//! never let a change past. Anything a shell would expand, redirect, group or substitute is
//! unread, and so is any program or option not written down here.
//!
//! What the person's own configuration adds to a command that reads, such as Git's
//! `diff.external` or `core.fsmonitor`, is theirs and not read here.

/// Whether every command on `line` only reads.
pub fn only_reads(line: &str) -> bool {
    commands(line)
        .is_some_and(|commands| !commands.is_empty() && commands.iter().all(|words| reads(words)))
}

/// The words of each command on `line`, or `None` for a line whose meaning needs a shell.
fn commands(line: &str) -> Option<Vec<Vec<String>>> {
    let mut commands = Vec::new();
    let mut words: Vec<String> = Vec::new();
    let mut word: Option<String> = None;
    let mut rest = line.trim_matches([' ', '\t', '\n']);
    while let Some(c) = rest.chars().next() {
        rest = &rest[c.len_utf8()..];
        match c {
            ' ' | '\t' => words.extend(word.take()),
            ';' | '|' | '&' => {
                let doubled = rest.strip_prefix(c);
                // `&` alone runs its command in the background, beside whatever follows.
                if c == '&' && doubled.is_none() {
                    return None;
                }
                rest = doubled.unwrap_or(rest);
                words.extend(word.take());
                if words.is_empty() {
                    return None;
                }
                commands.push(std::mem::take(&mut words));
            }
            '\'' | '"' => {
                let (inside, after) = rest.split_once(c)?;
                if c == '"' && inside.contains(['$', '`', '\\', '!']) {
                    return None;
                }
                word.get_or_insert_default().push_str(inside);
                rest = after;
            }
            // The two redirections every agent writes, which keep nothing.
            '>' if word.as_deref() == Some("2") => {
                rest = rest
                    .strip_prefix("&1")
                    .or_else(|| rest.strip_prefix("/dev/null"))
                    .filter(|after| after.is_empty() || after.starts_with([' ', '\t', ';', '|']))?;
                word = None;
            }
            // A word beginning with one, or an option with one in it, can become another
            // option: a file may be named `-o`.
            '*' | '?' | '['
                if word
                    .as_deref()
                    .is_none_or(|w| w.is_empty() || w.starts_with('-')) =>
            {
                return None
            }
            '$' | '`' | '\\' | '<' | '>' | '(' | ')' | '{' | '}' | '!' | '#' | '\n' | '\r' => {
                return None
            }
            plain => word.get_or_insert_default().push(plain),
        }
    }
    words.extend(word);
    if !words.is_empty() {
        commands.push(words);
    }
    Some(commands)
}

/// Whether one command, as the words its shell hands it, only reads.
fn reads(words: &[String]) -> bool {
    let Some((program, args)) = words.split_first() else {
        return false;
    };
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let none_start_with = |refused: &[&str]| {
        !args
            .iter()
            .any(|a| refused.iter().any(|r| a.starts_with(r)))
    };
    // Wherever it stands among short options, and never mind if it is only another's value.
    let has_flag = |flag: char| {
        args.iter()
            .any(|a| a.starts_with('-') && !a.starts_with("--") && a.contains(flag))
    };
    match program.as_str() {
        "cat" | "head" | "tail" | "wc" | "ls" | "pwd" | "cd" | "stat" | "du" | "df" | "grep"
        | "egrep" | "fgrep" | "cmp" | "cut" | "tr" | "nl" | "basename" | "dirname" | "realpath"
        | "readlink" | "which" | "echo" | "true" | "false" | "jq" => true,
        // `-l` and `--paginate` run `pr`.
        "diff" => !has_flag('l') && none_start_with(&["--pag"]),
        // `--pre` runs a program on every file, and `-z` one on a compressed file.
        "rg" => !has_flag('z') && none_start_with(&["--pre", "--hostname-bin", "--search-zip"]),
        // `-o` writes; `--compress-program` runs one.
        "sort" => !has_flag('o') && none_start_with(&["--o", "--co"]),
        "find" => none_start_with(&["-exec", "-ok", "-delete", "-fprint", "-fls"]),
        // A range to print and nothing else: sed's own scripts can write and run.
        "sed" => match args.as_slice() {
            ["-n", range, files @ ..] => {
                prints_a_range(range) && !files.iter().any(|f| f.starts_with('-'))
            }
            _ => false,
        },
        "git" => reads_git(&args),
        _ => false,
    }
}

fn prints_a_range(script: &str) -> bool {
    script.strip_suffix('p').is_some_and(|range| {
        let digits = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit());
        match range.split_once(',') {
            Some((from, to)) => digits(from) && (digits(to) || to == "$"),
            None => digits(range),
        }
    })
}

/// The subcommand has to come first, so `-c` and `--git-dir` cannot change what it runs.
fn reads_git(args: &[&str]) -> bool {
    let Some((sub, rest)) = args.split_first() else {
        return false;
    };
    match *sub {
        "status" | "log" | "diff" | "show" | "blame" | "ls-files" | "ls-tree" | "rev-parse"
        | "describe" | "shortlog" | "cat-file" | "grep" | "merge-base" | "rev-list" => {
            // `--output` writes, `--open-files-in-pager` and `-O` run; the rest run what the
            // repository's config names. Git takes a shortened option, so prefixes, and
            // short ones run together.
            !rest.iter().any(|a| {
                (a.starts_with("--o") && *a != "--oneline")
                    || (a.starts_with('-') && !a.starts_with("--") && a.contains('O'))
                    || ["--ext", "--te", "--fi"]
                        .iter()
                        .any(|refused| a.starts_with(refused))
            })
        }
        "branch" => rest
            .iter()
            .all(|a| ["-a", "-r", "-v", "-vv", "--all", "--list", "--show-current"].contains(a)),
        "remote" => rest.iter().all(|a| *a == "-v"),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::only_reads;

    #[test]
    fn a_line_of_commands_that_read_is_a_read() {
        for line in [
            "cat src/main.rs",
            "cd crates && rg -n 'fn main(' src/*.rs | head -20",
            "grep -rn \"a b\" .",
            "sed -n '10,$p' a.txt",
            "diff -u a b",
            "git log --oneline -5; git diff HEAD~1 -- src",
            "git status",
            "find . -name '*.rs'",
            "ls -la | sort -rn || true",
            "grep -rn x src 2>/dev/null | head; ls a 2>&1",
        ] {
            assert!(only_reads(line), "{line}");
        }
    }

    #[test]
    fn a_line_that_could_change_anything_is_not_a_read() {
        for line in [
            "",
            "rm a",
            "cat a > b",
            "cat a >> b",
            "cat a 2>b",
            "cat a 2>/dev/null/../x",
            "cat a >/dev/null2",
            "cat $(rm a)",
            "cat `rm a`",
            "echo \"$(rm a)\"",
            "cat a & rm b",
            "cat a\nrm b",
            "cat a |& tee b",
            "ls; rm a",
            "ls && rm a",
            "ls | tee b",
            "ls | xargs rm",
            "FOO=x ls",
            "env ls",
            "./cat a",
            "/tmp/cat a",
            "find . -delete",
            "find . -exec rm {} +",
            "sort -uo b a",
            "sort --compress-program=./x a",
            "find . -f[o]o",
            "sort -[o]b a",
            "diff -l a b",
            "diff --paginate a b",
            "rg -nz x",
            "git grep -nOvim a",
            "sort --output=b a",
            "sort *",
            "sed -i s/a/b/ f",
            "sed -n '1w b' a",
            "sed 10q a",
            "rg --pre ./x a",
            "git commit -m x",
            "git -c core.pager=x log",
            "git diff --output=b",
            "git diff --outp=b",
            "git grep -Ovim a",
            "git branch -D main",
            "git branch new",
            "git remote add a b",
            "curl https://example.com",
            "cat 'unfinished",
            "bash -c 'ls'",
            "cat <(rm a)",
            "{ rm a; }",
            "cat a\\\nrm",
        ] {
            assert!(!only_reads(line), "{line:?}");
        }
    }
}
