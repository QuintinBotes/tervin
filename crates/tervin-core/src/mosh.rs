//! Reading a `mosh` command line (#1012), once, for the two crates that have to: `block-engine`
//! asks which machine a pane went to, and `rules-engine` what is run there.
//!
//! `mosh` is a Perl script over Getopt::Long, so a long option may be shortened, take one dash or
//! two, and stand after the host. What is not read here is said to be, never guessed away: an
//! unknown option may or may not take the word after it, and that word may be the host.

/// Options with a value.
const VALUES: [&str; 8] = [
    "bind-server",
    "client",
    "experimental-remote-ip",
    "family",
    "port",
    "predict",
    "server",
    "ssh",
];

const SWITCHES: [&str; 13] = [
    "fake-proxy",
    "help",
    "init",
    "local",
    "no-init",
    "no-predict-overwrite",
    "no-ssh-pty",
    "noinit",
    "nopredict-overwrite",
    "nossh-pty",
    "predict-overwrite",
    "ssh-pty",
    "version",
];

/// The values that are command lines, which `mosh` starts here or on the host.
const PROGRAMS: [&str; 3] = ["client", "server", "ssh"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Line<'a> {
    /// The destination as typed, `user@` included.
    pub host: Option<&'a str>,
    /// What runs there. Empty is a login shell.
    pub command: &'a [String],
    /// An option names a program to start.
    pub names_a_program: bool,
    /// Every option was one of `mosh`'s own, so `host` is where it goes.
    pub read: bool,
    /// It prints about itself and goes nowhere.
    pub only_prints: bool,
}

/// `args` is what follows `mosh`.
pub fn read(args: &[String]) -> Line<'_> {
    let mut line = Line {
        host: None,
        command: &[],
        // Asked of every word before `--`, since an option may stand after the host.
        names_a_program: args
            .iter()
            .take_while(|word| *word != "--")
            .filter_map(|word| named(word))
            .any(|(name, _)| {
                !name.is_empty() && PROGRAMS.iter().any(|program| program.starts_with(&name))
            }),
        read: true,
        only_prints: false,
    };
    let mut at = 0;
    while let Some(word) = args.get(at) {
        at += 1;
        if word == "--" {
            if line.host.is_none() {
                line.host = args.get(at).map(String::as_str);
                at += 1;
            }
            // `mosh host -- cmd` and `mosh -- host cmd`, and the second may hold a `--` of its own.
            line.command = args.get(at..).unwrap_or_default();
            if line.command.first().is_some_and(|word| word == "--") {
                line.command = &line.command[1..];
            }
            return line;
        }
        let Some((name, inline)) = named(word) else {
            if line.host.is_some() {
                line.command = &args[at - 1..];
                return line;
            }
            line.host = Some(word);
            continue;
        };
        match option(&name) {
            Some("local") => line.read = false,
            Some("help" | "version") => line.only_prints = true,
            Some(known) if VALUES.contains(&known) => at += usize::from(!inline),
            Some(_) => {}
            None => line.read = false,
        }
    }
    line
}

/// An option's name in lower case, and whether its value is in the same word.
fn named(word: &str) -> Option<(String, bool)> {
    let name = word.strip_prefix('-')?;
    let name = name.strip_prefix('-').unwrap_or(name);
    let (name, inline) = match name.split_once('=') {
        Some((name, _)) => (name, true),
        None => (name, false),
    };
    Some((name.to_ascii_lowercase(), inline))
}

/// The option `name` is, whole or shortened. None where it is no option or could be two.
fn option(name: &str) -> Option<&'static str> {
    match name {
        "4" | "6" | "a" | "n" | "o" => return Some("init"),
        "p" => return Some("port"),
        "" => return None,
        _ => {}
    }
    let known = || VALUES.iter().chain(&SWITCHES).copied();
    if let Some(whole) = known().find(|known| *known == name) {
        return Some(whole);
    }
    let mut shortened = known().filter(|known| known.starts_with(name));
    let first = shortened.next()?;
    shortened.next().is_none().then_some(first)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(line: &str) -> Vec<String> {
        line.split_whitespace().map(str::to_string).collect()
    }

    #[test]
    fn the_host_is_found_past_every_option_that_takes_a_value() {
        for line in [
            "prod",
            "-- prod",
            "-p 60001 prod",
            "--port=60001 prod",
            "--ssh=ssh prod",
            "--ssh x prod",
            "--predict always -4 prod",
            "--fam inet prod",
            "--predict-overwrite prod",
            "-a --no-init --family inet --server=/opt/mosh-server prod",
            "prod -p 60001",
        ] {
            let args = words(line);
            let read = read(&args);
            assert_eq!((read.host, read.read), (Some("prod"), true), "{line}");
            assert!(read.command.is_empty(), "{line}: {:?}", read.command);
        }
    }

    #[test]
    fn what_runs_on_the_host_is_everything_after_it() {
        for line in [
            "prod rm -rf x",
            "prod -- rm -rf x",
            "-- prod rm -rf x",
            "-- prod -- rm -rf x",
            "-p 1 prod rm -rf x",
        ] {
            assert_eq!(read(&words(line)).command, words("rm -rf x"), "{line}");
        }
    }

    #[test]
    fn a_line_with_an_option_mosh_does_not_have_is_not_read() {
        for line in [
            "--new prod",
            "--s prod",
            "--pred always prod",
            "-z prod",
            "- prod",
            "--local prod",
        ] {
            assert!(!read(&words(line)).read, "{line}");
        }
        assert!(read(&words("--help")).only_prints);
        for line in [
            "--ssh=x prod",
            "prod --cl x",
            "--SERVER x prod",
            "prod ls -s x",
        ] {
            assert!(read(&words(line)).names_a_program, "{line}");
        }
        // After `--` it is a word of the command there.
        assert!(!read(&words("prod -- ls --ssh=x")).names_a_program);
    }
}
