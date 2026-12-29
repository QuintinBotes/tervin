//! What each option on a typed line does, in the program's own words, or nothing (#1008).
//!
//! It reads the help text [`crate::help_parse`] has already been given leave to ask for, and
//! starts nothing. A wrong sentence is worse than none here, because it is read as the program's:
//! so an option has a line only where the text leaves one reading, and the walk stops being sure at
//! the first word it cannot place. `docker run -v` is the case: `docker --help` has a `-v`, and it
//! is another one.

use serde::{Deserialize, Serialize};

use crate::help_parse::{description_below, flag_token, split_description};

/// One option as typed, `-x` of `-xzf` and `--name` of `--name=value`, and its line of help.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OptionHelp {
    pub option: String,
    /// `None` where the help has no line for it, or more than one that differ.
    pub help: Option<String>,
}

/// What a shell reads as something other than itself: past one, a word is not what is typed.
const SPECIAL: &[char] = &[
    '\'', '"', '\\', '$', '`', '|', '&', ';', '<', '>', '(', ')', '*', '?', '[', ']', '{', '}',
    '~', '#', '!', '^',
];

/// Names a shell answers for itself although a file of that name is on the search path too.
const BUILTINS: &[&str] = &[
    "alias", "bg", "cd", "command", "echo", "false", "fc", "fg", "getopts", "hash", "jobs", "kill",
    "printf", "pwd", "read", "test", "time", "true", "type", "ulimit", "umask", "unalias", "wait",
    "which",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Takes {
    Nothing,
    /// Only joined to it, as in `--color[=WHEN]`.
    Perhaps,
    Value,
    /// Some number of words, so what follows it is not known: `--exec ...`.
    Unknown,
}

#[derive(Debug)]
struct Entry {
    flags: Vec<String>,
    /// False for a line that names these flags and cannot be read, which leaves them unsettled: it
    /// may be the one that is right.
    read: bool,
    takes: Takes,
    help: String,
}

/// The options of `line`, whose first word is the program that printed `text`.
pub(crate) fn explain_options(line: &str, text: &str) -> Vec<OptionHelp> {
    let entries = entries(text);
    let mut words = line.split_whitespace();
    // Whether the next word is still the program's own: not a subcommand's, and not the value of
    // an option that is not known.
    let mut sure = words.next().is_some_and(|name| !BUILTINS.contains(&name));
    let mut out = Vec::new();
    while let Some(word) = words.next() {
        if word == "--" || word.contains(SPECIAL) {
            break;
        }
        if word == "-" || !word.starts_with('-') {
            sure = false;
            continue;
        }
        let name = word.split_once('=').map_or(word, |(name, _)| name);
        let found = sure.then(|| read_word(word, name, &entries)).flatten();
        let Some(found) = found else {
            // What is joined with `=` is its value; anything else may have the next word for one.
            sure &= word.starts_with("--") && name != word;
            out.push(OptionHelp {
                option: name.to_string(),
                help: None,
            });
            continue;
        };
        out.extend(found.options);
        sure = found.next != Takes::Unknown;
        if found.next == Takes::Value && words.next().is_some_and(|value| value.contains(SPECIAL)) {
            break;
        }
    }
    out
}

struct Found {
    options: Vec<OptionHelp>,
    /// What it does to the words after it: a value of its own that is joined to it is not one.
    next: Takes,
}

/// One word that begins with a dash: an option, or several short ones in one word.
fn read_word(word: &str, name: &str, entries: &[Entry]) -> Option<Found> {
    let line = |option: &str, entry: &Entry| OptionHelp {
        option: option.to_string(),
        help: Some(entry.help.clone()),
    };
    if let Some(entry) = the_one(name, entries) {
        return Some(Found {
            options: vec![line(name, entry)],
            next: match entry.takes {
                Takes::Value if name != word => Takes::Nothing,
                takes => takes,
            },
        });
    }
    // `-cpuprofile` is a name in a program that has such names, and never `-c -p -u`.
    let long_with_one_dash = |flag: &String| !flag.starts_with("--") && flag.chars().count() > 2;
    if word.starts_with("--")
        || entries
            .iter()
            .flat_map(|e| &e.flags)
            .any(long_with_one_dash)
    {
        return None;
    }
    let mut options = Vec::new();
    let mut letters = word[1..].chars().peekable();
    while let Some(letter) = letters.next() {
        let option = format!("-{letter}");
        let entry = the_one(&option, entries)?;
        options.push(line(&option, entry));
        if entry.takes == Takes::Unknown && letters.peek().is_some() {
            return None;
        }
        if entry.takes != Takes::Nothing && letters.peek().is_some() {
            // The rest of the word is its value, as in `-j8`.
            return Some(Found {
                options,
                next: Takes::Nothing,
            });
        }
        if letters.peek().is_none() {
            return Some(Found {
                options,
                next: entry.takes,
            });
        }
    }
    None
}

/// The entry for `flag`, where the help says one thing about it.
fn the_one<'a>(flag: &str, entries: &'a [Entry]) -> Option<&'a Entry> {
    let mut named = entries.iter().filter(|e| e.flags.iter().any(|f| f == flag));
    let first = named.next().filter(|e| e.read)?;
    named
        .all(|e| e.read && e.help == first.help && e.takes == first.takes)
        .then_some(first)
}

fn entries(text: &str) -> Vec<Entry> {
    let lines: Vec<&str> = text.lines().collect();
    // Where the descriptions of the entry above stand: a line that begins there goes on with one,
    // and a flag at its start is in a sentence.
    let mut description_at = usize::MAX;
    let mut out = Vec::new();
    for (at, line) in lines.iter().enumerate() {
        let body = line.trim_start();
        if !body.starts_with('-') {
            continue;
        }
        let indent = column(line, line.len() - body.len());
        let entry = (indent < description_at)
            .then(|| read_entry(&lines, at, indent, &mut description_at))
            .flatten();
        out.push(entry.unwrap_or_else(|| {
            Entry {
                flags: body
                    .split(|c: char| c.is_whitespace() || c == ',')
                    .filter_map(flag_token)
                    .map(|flag| flag.trim_end_matches('=').to_string())
                    .collect(),
                read: false,
                takes: Takes::Unknown,
                help: String::new(),
            }
        }));
    }
    out
}

fn read_entry(
    lines: &[&str],
    at: usize,
    indent: usize,
    description_at: &mut usize,
) -> Option<Entry> {
    let line = lines[at];
    let body = line.trim_start();
    let (left, beside) = split_description(body);
    let beside = beside.map(str::trim).filter(|d| !d.is_empty());
    let (mut help, last) = match beside {
        Some(help) => {
            *description_at = column(line, line.trim_end().len() - help.len());
            (help.to_string(), at)
        }
        None => {
            let below = description_below(lines, at, line.len() - body.len())?;
            let next = lines[at + 1];
            *description_at = column(next, next.len() - next.trim_start().len());
            (below, at + 1)
        }
    };
    // `-c Create  -r Add  -x Extract` is a row of entries. `-o  FILE  Write to it` is three columns,
    // and `FILE Write to it` may be: what a value is called is not what the option does.
    let first = help.split_whitespace().next()?;
    if help.starts_with(['-', '<', '[', '{'])
        || help.contains("  ")
        || help.contains('\t')
        || (first.len() > 1 && is_a_name_for_a_value(first))
    {
        return None;
    }
    let (flags, takes) = flags_and_value(left)?;
    // Half a sentence must not read as a whole one.
    let goes_on = lines.get(last + 1).is_some_and(|next| {
        let body = next.trim_start();
        let from = column(next, next.len() - body.len());
        !body.is_empty() && from > indent && (!body.starts_with('-') || from >= *description_at)
    });
    if goes_on {
        help.push_str(" …");
    }
    Some(Entry {
        flags,
        read: true,
        takes,
        help,
    })
}

/// The column byte `at` of `line` is drawn in, with a tab stop at every eighth.
fn column(line: &str, at: usize) -> usize {
    line[..at].chars().fold(0, |column, c| match c {
        '\t' => (column / 8 + 1) * 8,
        _ => column + 1,
    })
}

/// `FILE`, and not `json`: a word in small letters can be the value itself, whose line then says what
/// that one does.
fn is_a_name_for_a_value(word: &str) -> bool {
    word.starts_with(|c: char| c.is_ascii_uppercase())
        && word
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || matches!(c, '_' | '-'))
}

/// What Go's `flag` package prints for the type of a value.
const GO_TYPES: &[&str] = &["string", "int", "uint", "float", "duration", "value"];

/// What the value in `written` leaves for the next word, or `None` where it is not certain that it is
/// one value and only a name for it.
fn value_of(written: &str) -> Option<Takes> {
    if written.contains("..") || written.contains('…') {
        return Some(Takes::Unknown);
    }
    if written.starts_with('[') {
        return written.ends_with(']').then_some(Takes::Perhaps);
    }
    let bracketed = written.starts_with('<') && written.ends_with('>');
    (bracketed || is_a_name_for_a_value(written)).then_some(Takes::Value)
}

/// The flags in the left half of an entry and whether they take a value, or `None` where it is not
/// flags with at most one value after each: a sentence that begins with a flag, or two values.
fn flags_and_value(left: &str) -> Option<(Vec<String>, Takes)> {
    let mut flags: Vec<String> = Vec::new();
    let mut takes = Takes::Nothing;
    let mut after_flag = false;
    for word in left
        .split(|c: char| c.is_whitespace() || c == ',')
        .filter(|word| !word.is_empty())
    {
        if word.starts_with('-') {
            let flag = flag_token(word)?.trim_end_matches('=').to_string();
            takes = takes.max(match &word[flag.len()..] {
                // `-v...` is given more than once.
                "" | "..." => Takes::Nothing,
                // The end of the name, or the sign of a value.
                ":" => Takes::Unknown,
                joined => value_of(joined.trim_start_matches('='))?,
            });
            flags.push(flag);
            after_flag = true;
        } else if after_flag {
            takes = takes.max(match GO_TYPES.contains(&word) {
                true => Takes::Value,
                false => value_of(word)?,
            });
            after_flag = false;
        } else {
            return None;
        }
    }
    Some((flags, takes))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HELP: &str = "\
Usage: tool [OPTIONS] [COMMAND]

  -x, --extract            Take files out
  -z                       Use gzip
  -f, --file <FILE>        The archive
  -j, --jobs=N             How many at once
  -v, --verbose...         Say more, and with
                           two of them more still
      --color[=WHEN]       Colour the output
      --set <KEY> <VALUE>  Set one
  -q                       Say less
  -q                       Quit at the end
  -a Add  -b Build  -c Check
  -w is only read when it is given  twice
      --wide
          Do not wrap
";

    fn said(line: &str) -> Vec<(String, String)> {
        explain_options(line, HELP)
            .into_iter()
            .map(|o| (o.option, o.help.unwrap_or_else(|| "none".into())))
            .collect()
    }

    fn is(line: &str, expected: &[(&str, &str)]) {
        let expected: Vec<_> = expected
            .iter()
            .map(|(o, h)| (o.to_string(), h.to_string()))
            .collect();
        assert_eq!(said(line), expected, "{line}");
    }

    const X: (&str, &str) = ("-x", "Take files out");
    const Z: (&str, &str) = ("-z", "Use gzip");
    const F: (&str, &str) = ("-f", "The archive");

    #[test]
    fn short_options_in_one_word_are_each_explained_or_none_is() {
        is("tool -xzf a.tgz -z", &[X, Z, F, Z]);
        is("tool -xfz", &[X, F]);
        is("tool -xj8 -z", &[X, ("-j", "How many at once"), Z]);
        // `-y` is not in the help, so what the word means is not known, and nor is what follows.
        is("tool -xyz -z", &[("-xyz", "none"), ("-z", "none")]);
    }

    #[test]
    fn a_value_is_never_explained_as_an_option() {
        is("tool --file=-x -z", &[("--file", "The archive"), Z]);
        is("tool --file -x -z", &[("--file", "The archive"), Z]);
        is("tool -f -x -z", &[F, Z]);
        is("tool --jobs 8 -z", &[("--jobs", "How many at once"), Z]);
        is(
            "tool --color=always -z",
            &[("--color", "Colour the output"), Z],
        );
        // An option the help does not have may take the next word.
        is("tool --other -x", &[("--other", "none"), ("-x", "none")]);
        is("tool --other=1 -x", &[("--other", "none"), X]);
        is("tool -- -x", &[]);
    }

    #[test]
    fn past_a_subcommand_or_a_word_that_could_be_one_nothing_is_said() {
        is("tool -z run -x", &[Z, ("-x", "none")]);
        is(
            "tool --color always -x",
            &[("--color", "Colour the output"), ("-x", "none")],
        );
        is("echo -x", &[("-x", "none")]);
    }

    #[test]
    fn a_line_with_more_than_one_reading_is_not_used() {
        is("tool -q", &[("-q", "none")]);
        is("tool --set a b", &[("--set", "none")]);
        for flag in ["-a", "-b", "-w"] {
            is(&format!("tool {flag}"), &[(flag, "none")]);
        }
        is("tool --verb", &[("--verb", "none")]);
    }

    #[test]
    fn it_is_the_programs_own_line_and_says_when_it_goes_on() {
        is("tool -v", &[("-v", "Say more, and with …")]);
        is("tool --wide", &[("--wide", "Do not wrap")]);
    }

    fn of(line: &str, help: &str) -> Vec<Option<String>> {
        let said = explain_options(line, help);
        said.into_iter().map(|o| o.help).collect()
    }

    // From the review of #1008.
    #[test]
    fn a_value_the_help_writes_another_way_is_not_taken_for_an_option() {
        let version = "\n  -v, --version  Print version\n";
        for file in [
            "  -o, --output  FILE  Write to file",
            "  -o, --output  FILE Write to file",
            "  -o, --output  <FILE>",
            "  -o, --output  FILE",
        ] {
            let help = format!("{file}{version}");
            assert_eq!(of("tool -ov", &help), [None], "{file}");
            assert_eq!(of("tool -o -v", &help), [None, None], "{file}");
        }
        let help = format!("  -e, --exec ...  Execute the rest{version}");
        let own = Some("Execute the rest".to_string());
        assert_eq!(of("tool --exec echo -v", &help), [own, None]);
        let help = "  -v:  Verbose output\n  -x   Extract files\n";
        let own = Some("Verbose output".to_string());
        assert_eq!(of("tool -v run -x", help), [own, None]);
    }

    #[test]
    fn what_one_value_does_is_not_said_of_another() {
        for help in [
            "  --format {json,text}\n  --format=json  Produce JSON\n",
            "  --format=json  Produce JSON\n",
            "  --format json  Produce JSON\n",
        ] {
            assert_eq!(of("tool --format=text", help), [None], "{help}");
        }
    }

    #[test]
    fn a_flag_at_the_start_of_a_wrapped_line_is_not_an_entry() {
        let preview =
            "  --preview   Ignore changes made by\n              --force.  Never write files.\n";
        for help in [format!("  --force\n{preview}"), preview.to_string()] {
            assert_eq!(of("tool --force", &help), [None]);
            let cut = Some("Ignore changes made by …".to_string());
            assert_eq!(of("tool --preview", &help), [cut]);
        }
    }

    #[test]
    fn nothing_past_what_the_shell_would_read_is_explained() {
        is("tool -z | other -x", &[Z]);
        is("tool -f 'a -x' -z", &[F]);
    }

    #[test]
    fn a_program_with_long_names_on_one_dash_has_no_joined_letters() {
        let go = include_str!("../tests/fixtures/help/gofmt.txt");
        let of = |line| explain_options(line, go);
        assert_eq!(of("gofmt -cpuprofile x -d")[0].option, "-cpuprofile");
        assert!(of("gofmt -cpuprofile x -d")
            .iter()
            .all(|o| o.help.is_some()));
        assert_eq!(
            of("gofmt -dl").iter().filter(|o| o.help.is_some()).count(),
            0
        );
    }

    #[test]
    fn clap_s_own_help_is_read() {
        let text = include_str!("../tests/fixtures/help/cargo-build.txt");
        let said = explain_options("cargo -j 4 --release --target=x -r", text);
        assert_eq!(said.len(), 4);
        assert!(said.iter().all(|o| o.help.is_some()), "{said:?}");
    }
}
