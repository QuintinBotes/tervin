//! Where an agent's action writes, when that is outside the open project (#521, #676).
//!
//! Apart from [`crate::classify`], which rates a line whoever typed it: this needs the project,
//! and [`crate::policy`] asks it about an agent's action, to raise a rating and never to lower
//! one. The arbiter asks it which of a tool's files to show. `specs/writes-outside-521/plan.md` has the table of writers.
//!
//! It answers with a destination it could place outside. Silence is not "inside": a name the
//! shell puts together, or a write a program makes from within itself, is not seen here.

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};

use crate::blast::{fold, Ground};
use crate::classify::{
    awk_code, awk_writes, expand_writes, redirections_kept, Segment, MOST_PATH, SHELL_BEGINS,
    SHELL_ENDS,
};

/// How many readings one word may have. A loop over a handful of names needs a handful, and a
/// word built of several such names multiplies them.
const MOST_READINGS: usize = 64;

/// How many destinations of one line are looked at. Each is a few disk calls inside the second
/// [`leaves`] waits, and no line a person would read names this many.
const MOST_WRITES: usize = 1024;

/// How many bytes one line's words may be filled in to, all together. Each assignment can double
/// what the last one held, so a count of readings alone bounds nothing.
const MOST_WORK: usize = 4 * 1024 * 1024;

/// What is said of a line past either bound, which asks: what was not looked at may be outside.
const TOO_MANY: &str = "Names more places to write than Tervin reads, so one may be outside the \
                        open project.";

/// How many links one path may pass through, which is what the kernels allow.
const MOST_LINKS: usize = 40;

/// A word as far as it could be read, and whether that is all of it.
type Reading = (String, bool);

/// One path a line writes.
struct Write {
    /// Which of a tool's files it is; a line's are not told apart.
    at: usize,
    /// The word as written, for the person.
    word: String,
    /// Absolute, `..` kept, because a link may stand before it.
    path: String,
    /// Where the link points, when what is made there is one.
    link: Option<String>,
}

/// The first destination of `command` that is outside the project, as a sentence. Without `disk`
/// nothing is looked up here, for a line that runs on another machine.
pub(crate) fn command_leaves(command: &str, ground: &Ground, disk: bool) -> Option<String> {
    if ground.project_root.is_none() && ground.worktree_root.is_none() {
        return None;
    }
    let mut line = Line::new(ground);
    line.branches = command.contains("else")
        || command
            .split("||")
            .skip(1)
            .filter_map(|after| after.split_whitespace().next())
            .any(|word| word == "cd" || word == "pushd");
    for seg in expand_writes(command) {
        line.read(&seg);
    }
    // Known first, so that the path itself is named where one was found.
    // A line that holds the mark itself could end a shell that is still open.
    let over = line.writes.len() >= MOST_WRITES
        || line.work.get() == 0
        || command.contains(&SHELL_ENDS[..3]);
    let mut ground = ground.clone();
    // `~` is read as the home the line began with, so under another one it names other folders.
    let sets_home = command.match_indices("HOME").any(|(at, _)| {
        let before = &command[..at];
        !(before.ends_with('$') || before.ends_with("${"))
    });
    if sets_home {
        ground.notes.clear();
    }
    leaves(line.writes, &ground, disk)
        .map(|(_, reason)| reason)
        .or_else(|| over.then(|| TOO_MANY.to_string()))
}

/// The same for the files a tool names, and which of them it is. No shell reads them, so `~` and
/// `$` are letters. One that is relative to a folder nobody named cannot be placed.
pub fn file_leaves(files: &[String], ground: &Ground, disk: bool) -> Option<(usize, String)> {
    let writes = files
        .iter()
        .enumerate()
        .filter(|(_, path)| path.starts_with('/') || ground.cwd.starts_with('/'))
        .map(|(at, path)| Write {
            at,
            word: path.clone(),
            path: match path.starts_with('/') {
                true => path.clone(),
                false => format!("{}/{path}", ground.cwd),
            },
            link: None,
        })
        .collect();
    leaves(writes, ground, disk)
}

// ------------------------------------------------------------------ reading the line

/// What one shell has set so far that decides where a later word points.
#[derive(Clone)]
struct Shell {
    /// The folders it may be in.
    dirs: Vec<Reading>,
    /// The folders before the last `cd`, for `cd -`.
    before: Vec<Reading>,
    names: HashMap<String, Vec<Reading>>,
}

struct Line<'a> {
    home: Option<&'a str>,
    shell: Shell,
    /// The shells the one being read was started from, each as it was left. `None` for a text
    /// `eval` read, which changes the shell it is in.
    outer: Vec<Option<Shell>>,
    /// Whether the command just read was an `eval`.
    evals: bool,
    /// What is left of [`MOST_WORK`].
    work: std::cell::Cell<usize>,
    /// Whether a `cd` on this line may not have moved the shell that runs what follows it.
    branches: bool,
    writes: Vec<Write>,
}

impl<'a> Line<'a> {
    fn new(ground: &'a Ground) -> Self {
        let here = vec![(ground.cwd.clone(), ground.cwd.starts_with('/'))];
        let mut names = HashMap::new();
        if let Some(home) = &ground.home {
            names.insert("HOME".to_string(), vec![(home.clone(), true)]);
        }
        let temporary = std::env::temp_dir().display().to_string();
        names.insert("TMPDIR".to_string(), vec![(temporary, true)]);
        Self {
            home: ground.home.as_deref(),
            shell: Shell {
                before: here.clone(),
                dirs: here,
                names,
            },
            outer: Vec::new(),
            evals: false,
            work: std::cell::Cell::new(MOST_WORK),
            branches: false,
            writes: Vec::new(),
        }
    }

    fn read(&mut self, seg: &Segment) {
        if seg.program == SHELL_BEGINS {
            let own = (!std::mem::take(&mut self.evals)).then(|| self.shell.clone());
            let held = self.shell.names.values().flatten();
            self.spend(held.map(|(text, _)| text.len() + 1).sum());
            self.outer.push(own);
            return;
        }
        if seg.program == SHELL_ENDS {
            if let Some(Some(shell)) = self.outer.pop() {
                self.shell = shell;
            }
            return;
        }
        self.evals = seg.name == "eval";
        // `[[ a > b ]]` compares.
        if seg.name != "[[" {
            for target in redirections_kept(&seg.raw).1 {
                // The target as written, its quotes taken off as the shell takes them.
                let word = shell_words::split(&target).map_or(target, |w| w.concat());
                self.write(&word);
            }
        }
        let args: Vec<String> = seg
            .args
            .iter()
            .filter(|a| !(a.starts_with('>') && a.len() > 1))
            .cloned()
            .collect();
        match seg.name.as_str() {
            "" => {
                for (name, value) in &seg.env {
                    self.set(name, value);
                }
            }
            "export" | "declare" | "typeset" | "local" | "readonly" => {
                for (name, value) in args.iter().filter_map(|a| a.split_once('=')) {
                    self.set(name, value);
                }
            }
            "for" if args.get(1).is_some_and(|a| a == "in") => {
                for value in &args[2..] {
                    self.set(&args[0], value);
                }
            }
            "cd" | "chdir" | "pushd" | "popd" => self.move_to(&seg.name, &args),
            name => self.operands(name, &args),
        }
    }

    /// `name` may hold `value` from here on, beside anything the line gave it before.
    fn set(&mut self, name: &str, value: &str) {
        let readings = self.readings(value);
        let held = self.shell.names.entry(name.to_string()).or_default();
        for reading in readings {
            // One more than a word may have, so that a longer list reads as unknown.
            if held.len() <= MOST_READINGS && !held.contains(&reading) {
                held.push(reading);
            }
        }
    }

    fn move_to(&mut self, name: &str, args: &[String]) {
        let to = args.iter().find(|a| !a.starts_with('-') || *a == "-");
        let physical = args.iter().any(|a| a == "-P");
        let next: Vec<Reading> = match to.map(String::as_str) {
            _ if name == "popd" => self.shell.before.clone(),
            Some("-") => self.shell.before.clone(),
            Some(word) => self
                .placed(word)
                .into_iter()
                .filter(|(path, _)| !path.is_empty())
                // The shell folds `..` by name here, unlike the kernel in a path it opens.
                .map(|(path, whole)| match whole {
                    _ if physical => (path, whole),
                    true => (fold("/", None, &path), true),
                    false => (format!("{}/", fold("/", None, known_folder(&path))), false),
                })
                .collect(),
            None => self
                .home
                .map(|h| (h.to_string(), true))
                .into_iter()
                .collect(),
        };
        let shell = &mut self.shell;
        shell.before = std::mem::replace(&mut shell.dirs, next);
        if self.branches {
            shell.dirs.extend(shell.before.iter().cloned());
            shell.dirs.sort();
            shell.dirs.dedup();
        }
        if shell.dirs.len() > MOST_READINGS {
            shell.dirs = vec![(String::new(), false)];
        }
    }

    /// Take `bytes` from what the line may still be filled in to; false once it is gone.
    fn spend(&self, bytes: usize) -> bool {
        self.work.set(self.work.get().saturating_sub(bytes));
        self.work.get() > 0
    }

    /// Every reading of `word`, its variables filled in, up to what only the shell knows. One
    /// longer than any path is as unknown.
    fn readings(&self, word: &str) -> Vec<Reading> {
        let mut out: Vec<Reading> = vec![(String::new(), true)];
        let mut rest = word;
        while let Some(c) = rest.chars().next() {
            let longest = out.iter().map(|(text, _)| text.len()).max().unwrap_or(0);
            let size = out.iter().map(|(text, _)| text.len() + 1).sum();
            if longest > MOST_PATH || !self.spend(size) {
                return vec![(String::new(), false)];
            }
            let braces = c == '{' && rest.contains('}');
            if braces || matches!(c, '*' | '?' | '[' | '`') {
                return cut(out);
            }
            if c != '$' {
                let end = rest[c.len_utf8()..]
                    .find(['$', '*', '?', '[', '{', '`'])
                    .map_or(rest.len(), |i| i + c.len_utf8());
                if end > MOST_PATH {
                    return vec![(String::new(), false)];
                }
                for (text, _) in out.iter_mut().filter(|(_, whole)| *whole) {
                    text.push_str(&rest[..end]);
                }
                rest = &rest[end..];
                continue;
            }
            let Some((values, after)) = self.variable(&rest[1..]) else {
                return cut(out);
            };
            if out.len() * values.len() > MOST_READINGS {
                return cut(out);
            }
            out = out
                .into_iter()
                .flat_map(|(text, whole)| match whole {
                    true => values
                        .iter()
                        .map(|(value, whole)| (format!("{text}{value}"), *whole))
                        .collect(),
                    false => vec![(text, false)],
                })
                .collect();
            rest = after;
        }
        out
    }

    /// What the variable `text` begins with may hold, and the text after it. `${X:-y}` is read
    /// for a name that has a value, and no other form inside braces is.
    fn variable<'t>(&self, text: &'t str) -> Option<(Vec<Reading>, &'t str)> {
        let braced = text.strip_prefix('{');
        let text = braced.unwrap_or(text);
        let end = text
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
            .unwrap_or(text.len());
        let (name, mut after) = text.split_at(end);
        if braced.is_some() {
            let (default, rest) = after.split_once('}')?;
            if !(default.is_empty() || default.starts_with(":-") || default.starts_with('-')) {
                return None;
            }
            after = rest;
        }
        let values = match name {
            "PWD" => self.shell.dirs.clone(),
            _ => self.shell.names.get(name)?.clone(),
        };
        Some((values, after))
    }

    /// `word` as absolute paths, from every folder the shell may be in.
    fn placed(&self, word: &str) -> Vec<Reading> {
        let mut out = Vec::new();
        for (text, whole) in self.readings(word) {
            // `~` and `~/x`; `~other` is somebody else's home, which is outside whoever it is.
            let tilde = text
                .strip_prefix('~')
                .filter(|r| r.is_empty() || r.starts_with('/'));
            if text.is_empty() && !whole {
                continue;
            } else if let Some(rest) = tilde {
                let home = self.home.unwrap_or("/~");
                out.push((format!("{}{rest}", home.trim_end_matches('/')), whole));
            } else if text.starts_with('~') {
                out.push((format!("/{text}"), whole));
            } else if text.starts_with('/') {
                out.push((text, whole));
            } else {
                self.spend(self.shell.dirs.len() * text.len());
                for (dir, known) in &self.shell.dirs {
                    out.push(if *known {
                        (format!("{dir}/{text}"), whole)
                    } else {
                        (dir.clone(), false)
                    });
                }
            }
        }
        out
    }

    fn write(&mut self, word: &str) {
        self.write_link(word, None);
    }

    fn write_link(&mut self, word: &str, link: Option<&str>) {
        if self.writes.len() >= MOST_WRITES {
            return;
        }
        // What the shell makes of the target; a relative one stays relative to the link.
        let link = link.map(|to| match to.starts_with(['~', '$']) {
            true => self
                .placed(to)
                .into_iter()
                .next()
                .map_or(to.to_string(), |(p, _)| p),
            false => to.to_string(),
        });
        for (mut path, whole) in self.placed(word) {
            if !whole {
                path.truncate(known_folder(&path).len());
                if path.is_empty() && !word.starts_with('/') {
                    continue;
                }
                path.push('/');
            }
            self.writes.push(Write {
                at: 0,
                word: word.to_string(),
                path,
                link: link.clone(),
            });
        }
    }

    /// The destinations among a command's own words.
    fn operands(&mut self, name: &str, args: &[String]) {
        // Homebrew's GNU tools: `gsed`, `gcp`.
        let name = name.strip_prefix('g').unwrap_or(name);
        let options = Options::of(name);
        let mut found = options.read(args);
        let flag = |c: char| found.flags.contains(c);
        let written = std::mem::take(&mut found.written);
        for word in &written {
            // `-o -` is standard output.
            if word != "-" {
                self.write(word);
            }
        }
        match name {
            "tee" | "touch" | "mkdir" | "truncate" => {
                for word in &found.operands {
                    self.write(word);
                }
            }
            "install" if flag('d') || args.iter().any(|a| a == "--directory") => {
                for word in &found.operands {
                    self.write(word);
                }
            }
            "cp" | "mv" | "install" | "ln" | "rsync" => {
                let mut sources = found.operands;
                let to = match written.first() {
                    Some(to) if name != "rsync" => to.clone(),
                    // `ln target` makes its link in the current folder.
                    _ if sources.len() < 2 && name == "ln" => ".".to_string(),
                    _ if sources.len() < 2 => return,
                    _ => sources.pop().unwrap_or_default(),
                };
                // `host:path`, as rsync tells it from a file.
                let host = to
                    .split('/')
                    .next()
                    .is_some_and(|start| start.contains(':'));
                if name == "rsync" && host {
                    return;
                }
                let soft = name == "ln" && (flag('s') || args.iter().any(|a| a == "--symbolic"));
                if !soft {
                    self.write(&to);
                }
                for source in sources.iter().filter(|_| soft) {
                    self.write_link(&to, Some(source));
                }
                // Into a folder, `cp` writes through a link of the same name there.
                for source in sources.iter().filter(|_| name == "cp") {
                    if let Some(file) = source.rsplit('/').find(|part| !part.is_empty()) {
                        self.write(&format!("{to}/{file}"));
                    }
                }
            }
            "dd" => {
                for word in args.iter().filter_map(|a| a.strip_prefix("of=")) {
                    self.write(word);
                }
            }
            "sed" if flag('i') || flag('I') => {
                // BSD's `-i` takes the next word, `-i ''` or `-i .bak`, and GNU's does not: the
                // script is the word after it, or the first. With `-e` there is no such word,
                // and a suffix read as a file is one in the current folder.
                let suffix = found
                    .operands
                    .first()
                    .is_some_and(|f| f.is_empty() || f.starts_with('.') && !f.contains('/'))
                    && args
                        .iter()
                        .any(|a| a.starts_with('-') && a.ends_with(['i', 'I']));
                let script = match flag('e') || flag('f') {
                    true => 0,
                    false => 1 + usize::from(suffix),
                };
                for word in found.operands.iter().skip(script).filter(|f| !f.is_empty()) {
                    self.write(word);
                }
            }
            "curl" if flag('O') => self.write("."),
            "wget" if !(flag('O') || flag('P')) => self.write("."),
            "awk" | "mawk" | "nawk" => {
                for (file, whole) in awk_code(args).into_iter().flat_map(awk_writes) {
                    // The rest of a name awk puts together is as unknown as a variable.
                    let rest = if whole { "" } else { "$" };
                    self.write(&format!("{file}{rest}"));
                }
            }
            _ => {}
        }
    }
}

/// The folder an incomplete path is known to start in: `/etc/ho$X` is in `/etc`.
fn known_folder(path: &str) -> &str {
    &path[..path.rfind('/').unwrap_or(0)]
}

/// Every reading stops here: the shell, not the line, says what comes next.
fn cut(readings: Vec<Reading>) -> Vec<Reading> {
    readings
        .into_iter()
        .map(|(text, _)| (text, false))
        .collect()
}

// ------------------------------------------------------------------ options

/// How a writer's options are read: which name a file it writes, and which take a value.
#[derive(Default)]
struct Options {
    /// Letters whose value is a file or folder written.
    written: &'static str,
    /// Letters that take any other value.
    valued: &'static str,
    /// Letters whose value can only be the rest of their word.
    attached: &'static str,
    written_long: &'static [&'static str],
    valued_long: &'static [&'static str],
}

struct Words {
    written: Vec<String>,
    operands: Vec<String>,
    flags: String,
}

impl Options {
    fn of(name: &str) -> Self {
        let none = Self::default();
        match name {
            "touch" => Self {
                valued: "tdrA",
                valued_long: &["--date", "--reference"],
                ..none
            },
            "mkdir" => Self {
                valued: "m",
                valued_long: &["--mode"],
                ..none
            },
            "truncate" => Self {
                valued: "sr",
                valued_long: &["--size", "--reference"],
                ..none
            },
            "cp" | "mv" | "ln" => Self {
                written: "t",
                written_long: &["--target-directory"],
                valued_long: &["--suffix"],
                ..none
            },
            "install" => Self {
                written: "t",
                valued: "BfgmoMlN",
                written_long: &["--target-directory"],
                valued_long: &["--mode", "--owner", "--group", "--suffix"],
                ..none
            },
            "rsync" => Self {
                valued: "efBTM",
                written_long: &["--log-file"],
                valued_long: &[
                    "--rsh",
                    "--filter",
                    "--exclude",
                    "--include",
                    "--exclude-from",
                    "--include-from",
                    "--files-from",
                    "--rsync-path",
                    "--chmod",
                    "--chown",
                    "--bwlimit",
                    "--timeout",
                    "--port",
                    "--suffix",
                    "--backup-dir",
                    "--temp-dir",
                    "--partial-dir",
                    "--compare-dest",
                    "--copy-dest",
                    "--link-dest",
                    "--max-size",
                    "--min-size",
                    "--out-format",
                ],
                ..none
            },
            "sed" => Self {
                valued: "efl",
                attached: "iI",
                ..none
            },
            "curl" => Self {
                written: "oDc",
                valued: "AbCdeEFhHKmPQrtTuUwxXyYz",
                written_long: &["--output", "--output-dir", "--dump-header", "--cookie-jar"],
                ..none
            },
            "wget" => Self {
                written: "OPoa",
                valued: "eiBtTwQUARDIXl",
                written_long: &[
                    "--output-document",
                    "--directory-prefix",
                    "--output-file",
                    "--append-output",
                ],
                ..none
            },
            _ => none,
        }
    }

    fn read(&self, args: &[String]) -> Words {
        let mut out = Words {
            written: Vec::new(),
            operands: Vec::new(),
            flags: String::new(),
        };
        let mut words = args.iter();
        while let Some(word) = words.next() {
            if word == "--" {
                out.operands.extend(words.cloned());
                break;
            }
            if word.starts_with("--") {
                let (name, value) = match word.split_once('=') {
                    Some((name, value)) => (name, Some(value.to_string())),
                    None => (word.as_str(), None),
                };
                if self.written_long.contains(&name) {
                    out.written.extend(value.or_else(|| words.next().cloned()));
                } else if self.valued_long.contains(&name) && value.is_none() {
                    words.next();
                }
                // The three of sed's that say how its operands are read.
                out.flags.push_str(match name {
                    "--in-place" => "i",
                    "--expression" => "e",
                    "--file" => "f",
                    "--remote-name" | "--remote-name-all" | "--output-document" => "O",
                    "--directory-prefix" => "P",
                    _ => "",
                });
                if matches!(name, "--expression" | "--file") && !word.contains('=') {
                    words.next();
                }
                continue;
            }
            let Some(cluster) = word.strip_prefix('-').filter(|c| !c.is_empty()) else {
                out.operands.push(word.clone());
                continue;
            };
            for (at, c) in cluster.char_indices() {
                out.flags.push(c);
                let rest = &cluster[at + c.len_utf8()..];
                let value = |words: &mut std::slice::Iter<String>| match rest {
                    "" => words.next().cloned(),
                    rest => Some(rest.to_string()),
                };
                if self.written.contains(c) {
                    out.written.extend(value(&mut words));
                    break;
                }
                if self.valued.contains(c) {
                    value(&mut words);
                    break;
                }
                if self.attached.contains(c) {
                    break;
                }
            }
        }
        out
    }
}

// ------------------------------------------------------------------ placing

/// The first of `writes` that lands outside the project and the temporary folders.
///
/// On a thread of its own and given a second, as a grant's file is: a share that stopped
/// answering must not hold an agent's hook past its deadline. Past it, the text decides, as it does
/// without `disk`: for paths on another machine, which this disk knows nothing of.
fn leaves(writes: Vec<Write>, ground: &Ground, disk: bool) -> Option<(usize, String)> {
    if writes.is_empty() || ground.project_root.is_none() && ground.worktree_root.is_none() {
        return None;
    }
    if !disk {
        return first_outside(&writes, ground, false);
    }
    let writes = std::sync::Arc::new(writes);
    let (tx, rx) = std::sync::mpsc::channel();
    let (on_disk, there) = (std::sync::Arc::clone(&writes), ground.clone());
    let asked = std::thread::Builder::new()
        .name("tervin-writes".into())
        .spawn(move || {
            let _ = tx.send(first_outside(&on_disk, &there, true));
        });
    asked
        .ok()
        .and_then(|_| rx.recv_timeout(std::time::Duration::from_secs(1)).ok())
        .unwrap_or_else(|| first_outside(&writes, ground, false))
}

/// With `disk` each path is followed there, given the links the line has made, and its own text
/// stands only where the disk will not say. Without, the disk is not touched at all.
fn first_outside(writes: &[Write], ground: &Ground, disk: bool) -> Option<(usize, String)> {
    let real = |path: &str, links: &HashMap<PathBuf, PathBuf>| {
        disk.then(|| resolve(Path::new(path), links, 0)).flatten()
    };
    let mut links: HashMap<PathBuf, PathBuf> = HashMap::new();
    let by_text = |path: &str| PathBuf::from(fold("/", None, path));
    let repository = ground.repository.as_ref().map(|r| format!("{r}/.git"));
    let temporary = std::env::temp_dir().display().to_string();
    let open: Vec<PathBuf> = [&ground.worktree_root, &ground.project_root, &repository]
        .into_iter()
        .flatten()
        .map(String::as_str)
        .chain(["/tmp", "/private/tmp", "/var/tmp", temporary.as_str()])
        // By name too, for a path the disk would not say, which is then compared by its own.
        .flat_map(|root| [Some(by_text(root)), real(root, &links)])
        .flatten()
        // `/` as a project would make everywhere inside it, as `place_of` has it.
        .filter(|root| root.parent().is_some())
        .collect();
    let notes: Vec<PathBuf> = ground
        .notes
        .iter()
        .flat_map(|(folder, under)| {
            [Some(by_text(folder)), real(folder, &links)]
                .into_iter()
                .flatten()
                .map(move |folder| folder.join(under))
        })
        .collect();
    // Inside one, and not the folder itself, which could be made a link to anywhere. A path that
    // ends in `/` may be one only the shell knows the rest of, and that rest may climb out.
    let is_a_note = |write: &Write, place: &Path| {
        !write.path.ends_with('/')
            && notes
                .iter()
                .any(|folder| place != folder && place.starts_with(folder))
    };
    for write in writes {
        let named = by_text(&write.path);
        if is_a_stream(&named) {
            continue;
        }
        let place = real(&write.path, &links).unwrap_or_else(|| named.clone());
        if !open.iter().any(|root| place.starts_with(root)) && !is_a_note(write, &place) {
            let word = &write.word;
            let leads = if place == named {
                String::new()
            } else {
                format!(" (it leads to `{}`)", place.display())
            };
            let reason = format!("Writes to `{word}`{leads}, which is outside the open project.");
            return Some((write.at, reason));
        }
        if let Some(target) = &write.link {
            let target = Path::new(target);
            // Named by what it points to when it is made inside a folder.
            let at = match target.file_name() {
                Some(name) if disk && place.is_dir() => place.join(name),
                _ => place,
            };
            let to = at.parent().unwrap_or(Path::new("/")).join(target);
            links.insert(at, to);
        }
    }
    None
}

/// What a line writes to without writing a file.
fn is_a_stream(path: &Path) -> bool {
    [
        "/dev/null",
        "/dev/stdout",
        "/dev/stderr",
        "/dev/tty",
        "/dev/fd",
    ]
    .iter()
    .any(|stream| path.starts_with(stream))
}

/// Where `path` is once every link in it is followed, `..` taken where the kernel takes it, and
/// what is not there yet kept by name. `None` where the disk will not say.
fn resolve(path: &Path, links: &HashMap<PathBuf, PathBuf>, depth: usize) -> Option<PathBuf> {
    if depth > MOST_LINKS {
        return None;
    }
    let mut at = PathBuf::from("/");
    for part in path.components() {
        match part {
            Component::ParentDir => {
                at.pop();
            }
            Component::Normal(name) => {
                at.push(name);
                let to = match links.get(&at) {
                    Some(made) => Some(made.clone()),
                    None => match std::fs::symlink_metadata(&at) {
                        Ok(found) if found.file_type().is_symlink() => {
                            Some(at.parent()?.join(std::fs::read_link(&at).ok()?))
                        }
                        Ok(_) => None,
                        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
                        Err(e) if e.kind() == std::io::ErrorKind::NotADirectory => None,
                        Err(_) => return None,
                    },
                };
                if let Some(to) = to {
                    at = resolve(&to, links, depth + 1)?;
                }
            }
            _ => {}
        }
    }
    Some(at)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A project whose folders are not on this disk, so each path is placed by its name.
    fn ground() -> Ground {
        Ground {
            cwd: "/Users/dev/proj".into(),
            worktree_root: None,
            project_root: Some("/Users/dev/proj".into()),
            home: Some("/Users/dev".into()),
            ..Default::default()
        }
    }

    fn asks(line: &str) -> bool {
        command_leaves(line, &ground(), true).is_some()
    }

    #[test]
    fn every_writer_that_is_read_asks_about_a_file_outside_the_project() {
        for line in [
            "echo x > /etc/passwd",
            "echo x >> ~/.bashrc",
            "echo x>~/.bashrc",
            "echo x >| ~/f",
            "make &> ~/log",
            "make &>> ~/log",
            "make >& ~/log",
            "make 2> ~/log",
            "make 2>&1 > ~/log",
            "> ~/f",
            ">~/f cat a",
            "echo x > \"$HOME/.bashrc\"",
            "echo x > ${HOME}/.bashrc",
            "echo x > '/etc/passwd'",
            "echo x > ../other/f",
            "echo x > src/../../f",
            "exec 3<> ~/f",
            "echo x > /dev/disk9",
            "tee -a ~/.bashrc",
            "echo x | tee a.log ~/.bashrc",
            "cp x /etc/passwd",
            "cp -t ~/bin a b",
            "cp --target-directory=/etc a",
            "cp -R src ~/backup/",
            "gcp x /etc/x",
            "mv x ~/.bashrc",
            "install -m 755 tool /usr/local/bin/tool",
            "install -d /opt/x src",
            "ln -s $PWD/tool ~/bin/tool",
            "dd if=a of=/Users/dev/x",
            "sed -i '' 's/a/b/' ~/.zshrc",
            "sed -i 's/a/b/' a ~/.zshrc",
            "sed -i.bak -e 's/a/b/' ~/.zshrc",
            "sed -Ei 's/a/b/' ~/.zshrc",
            "gsed --in-place --expression='s/a/b/' ~/.zshrc",
            "touch ~/x",
            "touch -t 202601010000 ~/x",
            "mkdir -p ~/x/y",
            "truncate -s 0 ~/x",
            "rsync -a src/ ~/backup/ --exclude target",
            "rsync -a host:src/ ~/backup/",
            "curl -o ~/x https://x.example",
            "curl -fsSLo ~/x https://x.example",
            "curl --output ~/x https://x.example",
            "wget -O ~/x https://x.example",
            "wget -qP ~/x https://x.example",
            "awk 'BEGIN{print \"x\" > \"/etc/passwd\"}'",
            "awk 'BEGIN{printf \"x\" >> \"~/.bashrc\"}'",
            "awk '/a\\/b/ {print $1, $2 > \"/etc/x\"}' f",
            "awk '{print > \"/etc/x\" $1}' f",
            "gawk -F, '{print(a) > \"/etc/x\"}' f",
            // Looked through as every other rule looks.
            "env A=1 cp x ~/y",
            "bash -c 'echo x > ~/y'",
            "eval 'cp x ~/y'",
            "find . -name a -exec cp {} ~/y \\;",
            "echo \"$(echo x > ~/y)\"",
            "echo $(cp a ~/y)",
            "if true; then echo x > ~/y; fi",
            "for f in a b; do echo $f; done > ~/y",
            "(cd src && ls) > ~/y",
            "cat > ~/y <<'EOF'\nhi\nEOF",
            "true && cp a ~/y",
            // What the line itself says a word holds.
            "OUT=~/y; echo x > $OUT",
            "OUT=/etc; echo x > \"$OUT/f\"",
            "OUT=src; OUT=/etc; echo x > $OUT/f",
            "export OUT=/etc && cp a $OUT/f",
            "for f in a ~/y; do touch $f; done",
            "cd .. && touch f",
            "cd ~ && echo x > .bashrc",
            "cd /etc; cd - ; cd ~; touch x",
            "cd /etc || cd src; touch x",
            "cd ~/other/$X && touch x",
            // Another shell's folder and variables stay its own.
            "sh -c 'cd src'; touch ../report",
            "(cd src); touch ../report",
            "echo $(cd src; pwd); touch ../report",
            "echo \"$(cd src; pwd)\"; touch ../report",
            "D=\"`cd src; pwd`\"; touch ../report",
            "if (cd src); then touch ../report; fi",
            "O=~/a; (O=b); echo x > $O",
            "eval 'cd ..'; touch report",
            "eval 'cd ..' && sh -c 'cd /tmp' && touch report",
            "sh -c 'cp input ../report > log'",
            "bash -lc \"cp input ../report 2>&1 | tail\"",
            "echo \"$(cp input ../report > log)\"",
            "echo x > \"$(cp a ../b)\"",
            "cat <<EOF\n$(cp a ../b > log)\nEOF",
            "gsed -i -e 's/a/b/' ../notes",
            "sed -i -e 's/a/b/' .bak ../notes",
            "cd .. && wget -o /tmp/download.log https://x.example/report",
            "awk '{print a[1] > \"/etc/x\"}' f",
            "pushd ~/other && touch x",
            // Unknown at its end, and outside before that.
            "echo x > /etc/$X",
            "cp a ~/backup/*.old",
            "mkdir -p ~/{a,b}",
        ] {
            assert!(asks(line), "`{line}` does not ask");
        }
    }

    #[test]
    fn a_write_in_the_project_or_a_temporary_folder_is_left_alone() {
        for line in [
            "echo x > out.txt",
            "echo x > ./a/b",
            "echo x > /Users/dev/proj/out",
            "echo x > ~/proj/out",
            "echo x > src/../out",
            "echo x > $PWD/out",
            "cd src && echo x > ../out",
            "cd src && make; cd ../docs && make > log",
            "(cd src && make) > log",
            "(cd src && cp a ../b)",
            "(cd ~/other && git log); touch a",
            "(cd src && cp a ../b); (cd docs && cp a ../b)",
            "bash -lc 'cd src && cp a ../b > ../log'",
            "cd src || exit 1; cp a ../b",
            "D=\"$(cd \"$(dirname \"$0\")\" && pwd)\"; touch \"$D/a\"",
            "x=\"$(cat <<'EOF'\ncp a ~/b\n> /etc/x\nEOF\n)\"; echo $x > a",
            "f() { cd src; }; a=(1 2); f; touch a",
            "cd ~/other && git log; cd ~/proj && touch x",
            "make > /dev/null 2>&1",
            "make &>/dev/null",
            "make >&2",
            "make 2>&-",
            "echo x > /dev/stderr",
            "echo x > /dev/tty",
            "echo x > /dev/fd/3",
            "cp a /dev/null",
            "cp a /dev/stdout",
            "make | tee >(grep x > log)",
            "echo x > /tmp/x",
            "echo x > /private/tmp/a/b",
            "echo x > /var/tmp/x",
            "echo x > $TMPDIR/x",
            "echo x > \"${TMPDIR:-/tmp}/x\"",
            "cd /tmp && curl -O https://x.example/a",
            "cp ~/a .",
            "cp ~/a ~/b src/",
            "mv a b",
            "ln -s ~/a b",
            "ln -s ../a",
            "sed -n '/etc/p' f",
            "sed -i '' '/etc/d' f",
            "sed -i '/etc/d' f",
            "sed 's/a/b/' ~/x",
            "touch -r ~/a b",
            "curl -s https://x.example",
            "curl -o - https://x.example",
            "curl -H 'a: b' -o x https://x.example",
            "wget -qO- https://x.example",
            "wget https://x.example",
            "rsync -a src/ host:/srv/x",
            "dd if=/dev/zero of=x",
            "cat ~/a > b",
            "[[ $a > /b ]]",
            "echo '> /etc/passwd'",
            "grep '>' ~/a",
            "echo x # > /etc/passwd",
            "cat > a.sh <<'EOF'\necho x > /etc/passwd\ncp a ~/b\nEOF",
            "git commit -m 'write > /etc/x'",
            // awk compares, and reads.
            "awk '$1 > 5' f",
            "awk '$1 > \"/etc/x\"' f",
            "awk '{print ($1 > \"/etc/x\")}' f",
            "awk '{print a[$1 > \"/etc/x\"]}' f",
            "awk '{print; if ($1 > \"/a\") n++}' f",
            "awk 'BEGIN{while ((getline l < \"/etc/x\") > 0) print l}'",
            "awk '{print > \"out.txt\"}' f",
            "awk '{print > \"/dev/stderr\"}' f",
            "awk '{print \"a > /etc/x\"}' f",
        ] {
            assert!(
                !asks(line),
                "`{line}`: {:?}",
                command_leaves(line, &ground(), true)
            );
        }
    }

    /// Kept at the rating it had, which is not a claim that it is inside: see the plan.
    #[test]
    fn a_destination_only_the_shell_knows_keeps_its_rating() {
        for line in [
            "echo x > \"$X\"",
            "echo x > $(cat name)",
            "T=$(mktemp -d); echo x > $T/a",
            "for f in $(git ls-files); do sed -i '' 's/a/b/' \"$f\"; done",
            "sed -i '' 's/a/b/' src/*.ts",
            "mkdir -p src/{a,b}",
            "cd \"$X\" && touch a",
            "cd ~/proj/$X && touch a",
            "cd src/$X && make > log; cd ..; touch a",
            "awk '{print > $1}' f",
            "awk '{print > $1\".txt\"}' f",
            "awk '{print > out}' f",
        ] {
            assert!(!asks(line), "`{line}` asks");
        }
    }

    #[test]
    fn a_ground_that_names_no_project_has_nothing_to_be_outside_of() {
        let nowhere = Ground {
            cwd: "/srv".into(),
            ..Ground::default()
        };
        assert_eq!(command_leaves("touch /etc/x", &nowhere, true), None);
    }

    #[test]
    fn a_thread_writes_freely_in_its_own_worktree_and_in_its_repositorys_git_folder() {
        let ground = Ground {
            cwd: "/Users/dev/worktrees/t1".into(),
            worktree_root: Some("/Users/dev/worktrees/t1".into()),
            repository: Some("/Users/dev/repo".into()),
            ..ground()
        };
        for line in [
            "touch a",
            "cp a /Users/dev/worktrees/t1/b",
            "echo x >> /Users/dev/repo/.git/info/exclude",
            "echo x > ~/proj/a",
        ] {
            assert_eq!(command_leaves(line, &ground, true), None, "{line}");
        }
        for line in ["touch ../t2/a", "echo x > ~/repo/src/a"] {
            assert!(command_leaves(line, &ground, true).is_some(), "{line}");
        }
    }

    /// On this disk: nothing is written, and only links made here are followed.
    #[cfg(unix)]
    #[test]
    fn a_link_is_followed_to_where_it_leads() {
        use std::os::unix::fs::symlink;
        let scratch = tempfile::tempdir().expect("a folder");
        let root = scratch.path().join("proj");
        std::fs::create_dir_all(root.join("src")).expect("a project");
        symlink("/etc", root.join("out")).expect("a link");
        symlink("/etc/not-there", root.join("dangling")).expect("a link");
        symlink("src", root.join("in")).expect("a link");
        symlink("loop", root.join("loop")).expect("a link");
        symlink("/etc/hosts", root.join("src/hosts")).expect("a link");
        let ground = Ground {
            cwd: root.display().to_string(),
            project_root: Some(root.display().to_string()),
            ..Ground::default()
        };
        for line in [
            "echo x > out/passwd",
            "echo x > dangling",
            "cd out && touch x",
            "cp hosts src",
            "ln -s /etc new && echo x > new/passwd",
            "ln -s ~root/x new; ln -s /etc src; touch src/etc/x",
            "ln -s a /etc src; touch src/etc/x",
            "cd -P out/.. && touch x",
            "echo x > /tmp/../etc/passwd",
            "echo x > out/../x",
        ] {
            let said = command_leaves(line, &ground, true);
            assert!(said.is_some(), "`{line}` does not ask");
        }
        let files = ["in/a".to_string(), "out/passwd".to_string()];
        let (at, said) = file_leaves(&files, &ground, true).unwrap_or_default();
        assert_eq!(at, 1);
        assert!(said.contains("`out/passwd` (it leads to `"), "{said}");
        for line in [
            "echo x > in/a",
            "echo x > in/../a",
            "touch src/new/a",
            "touch loop",
        ] {
            assert_eq!(command_leaves(line, &ground, true), None, "{line}");
        }
    }

    const MEMORY: &str = "projects/-Users-dev-proj/memory";

    /// The same project, asked about by a Claude Code Thread that keeps its files in `folder`.
    fn with_notes(folder: &str) -> Ground {
        Ground {
            notes: ["plans", MEMORY]
                .map(|under| (folder.to_string(), under.to_string()))
                .to_vec(),
            ..ground()
        }
    }

    #[test]
    fn a_plan_and_a_note_on_this_project_go_through_where_the_agent_keeps_them() {
        for line in [
            "echo x > ~/.claude/plans/a.md",
            "echo x > ~/.claude/plans/a/../b.md",
            "cd ~/.claude/plans && cat a > b.md",
            "cp a ~/.claude/plans/a.md",
            "cp a \"$HOME/.claude/plans/a.md\" && cp a ${HOME}/.claude/plans/b.md",
            "sed -i '' 's/a/b/' ~/.claude/plans/a.md",
            "echo x >> ~/.claude/projects/-Users-dev-proj/memory/MEMORY.md",
        ] {
            let ground = with_notes("/Users/dev/.claude");
            assert_eq!(command_leaves(line, &ground, true), None, "{line}");
            assert!(asks(line), "`{line}` with no such folder");
        }
        let files = ["/Users/dev/.claude/plans/a.md".to_string()];
        assert_eq!(
            file_leaves(&files, &with_notes("/Users/dev/.claude"), true),
            None
        );
        assert!(file_leaves(&files, &with_notes("/Users/dev/.other"), true).is_some());
    }

    #[test]
    fn everything_else_in_the_agents_own_folder_asks() {
        let ground = with_notes("/Users/dev/.claude");
        for path in [
            "settings.json",
            "settings.local.json",
            "CLAUDE.md",
            "hooks/a.sh",
            "skills/a/SKILL.md",
            "agents/a.md",
            "commands/a.md",
            "plugins/a.json",
            "plans.md",
            "plans-archive/a.md",
            "projects/-Users-dev-proj/session.jsonl",
            "projects/-Users-dev-proj/memory.md",
            "projects/-Users-dev-other/memory/MEMORY.md",
            "projects/-Users-dev-proj-other/memory/MEMORY.md",
            "plans/../settings.json",
            "plans/a/../../settings.json",
            "projects/-Users-dev-proj/memory/../../-Users-dev-other/memory/a.md",
        ] {
            let path = format!("/Users/dev/.claude/{path}");
            let line = format!("echo x > {path}");
            assert!(command_leaves(&line, &ground, true).is_some(), "{line}");
            assert!(
                file_leaves(std::slice::from_ref(&path), &ground, true).is_some(),
                "{path}"
            );
        }
        for line in [
            // The folder itself could be made a link to anywhere.
            "ln -s ~/.ssh ~/.claude/plans",
            "ln -s ~/.ssh ~/.claude/projects/-Users-dev-proj/memory",
            // A link this line makes in it is followed out again.
            "ln -s /etc ~/.claude/plans/a; echo x > ~/.claude/plans/a/passwd",
            // What only the shell knows may climb out.
            "echo x > ~/.claude/plans/$X",
            "echo x > ~/.claude/plans/a/$X",
            "cd ~/.claude/plans/a/$X && touch a",
            "echo x > ~/.claude/plans/a.md; touch ~/.claude/settings.json",
            // Another home, whose `.claude/plans` is another folder.
            "HOME=/tmp/h; echo x > ~/.claude/plans/a.md",
            "read HOME < a; echo x > ~/.claude/plans/a.md",
            "HOME=/tmp/h bash -c 'echo x > ~/.claude/plans/a.md'",
        ] {
            assert!(command_leaves(line, &ground, true).is_some(), "{line}");
        }
    }

    /// Beside the test's own program, because the temporary folders are exempt already.
    #[cfg(unix)]
    #[test]
    fn a_link_among_the_agents_notes_asks_and_a_linked_config_folder_does_not() {
        use std::os::unix::fs::symlink;
        let program = std::env::current_exe().expect("a test program");
        let scratch = tempfile::tempdir_in(program.parent().expect("a folder")).expect("a folder");
        let at = |path: &str| scratch.path().join(path);
        std::fs::create_dir_all(at("real/plans")).expect("a config folder");
        std::fs::create_dir_all(at("real").join(MEMORY)).expect("a config folder");
        std::fs::create_dir_all(at("moved")).expect("a config folder");
        std::fs::write(at("real/settings.json"), "").expect("a file");
        symlink("real", at("config")).expect("a link");
        symlink("../settings.json", at("real/plans/file")).expect("a link");
        symlink(at("real"), at("real").join(MEMORY).join("folder")).expect("a link");
        symlink(at("real"), at("moved/plans")).expect("a link");
        let leaves = |folder: &str, path: &str| {
            let folder = at(folder).display().to_string();
            let file = format!("{folder}/{path}");
            file_leaves(&[file], &with_notes(&folder), true).is_some()
        };
        for folder in ["real", "config"] {
            assert!(!leaves(folder, "plans/a.md"), "{folder}");
            assert!(!leaves(folder, &format!("{MEMORY}/a.md")), "{folder}");
            assert!(leaves(folder, "plans/file"), "{folder}");
            assert!(leaves(folder, &format!("{MEMORY}/folder/a")), "{folder}");
            assert!(leaves(folder, "settings.json"), "{folder}");
        }
        // Not followed: nobody said the plans are kept where it leads.
        assert!(leaves("moved", "plans/settings.json"));
    }

    /// What was not looked at may be outside, so it asks and does not pass in silence.
    #[test]
    fn a_line_that_names_more_than_is_read_asks() {
        assert!(asks(&format!("touch {} ../report", "a ".repeat(1_024))));
        assert!(!asks(&format!("touch {}", "a ".repeat(1_000))));
        assert!(asks("(cd src; \u{E521}ends; touch ../a)"));
    }

    /// Placed by its text alone, and without a call to the disk that could stall again.
    #[test]
    fn a_disk_that_does_not_answer_leaves_the_text_to_decide() {
        let write = |path: &str| Write {
            at: 0,
            word: path.to_string(),
            path: path.to_string(),
            link: Some("/etc".to_string()),
        };
        let place = |path: &str| first_outside(&[write(path)], &ground(), false);
        assert!(place("/tmp/../etc/x").is_some());
        assert!(place("/Users/dev/proj/a").is_none());
        assert!(place("/tmp/a").is_none());
        let noted = |path: &str| {
            let path = format!("/Users/dev/.claude/{path}");
            first_outside(&[write(&path)], &with_notes("/Users/dev/.claude"), false)
        };
        assert!(noted("plans/a.md").is_none());
        assert!(noted("plans/../settings.json").is_some());
        assert!(noted("projects/-Users-dev-other/memory/a.md").is_some());
    }

    #[test]
    fn a_file_relative_to_no_folder_cannot_be_placed() {
        let nowhere = Ground {
            cwd: String::new(),
            ..ground()
        };
        assert_eq!(
            file_leaves(&["notes.txt".to_string()], &nowhere, true),
            None
        );
        assert!(file_leaves(&["/etc/x".to_string()], &nowhere, true).is_some());
    }

    /// Every line of the corpus the classifier is held to, as an agent's: these are all of those
    /// that begin to ask.
    #[test]
    fn only_these_corpus_lines_begin_to_ask() {
        let unescaped = |line: &str| {
            line.replace("\\\\", "\u{1}")
                .replace("\\n", "\n")
                .replace("\\t", "\t")
                .replace('\u{1}', "\\")
        };
        let raised: Vec<String> = include_str!("../tests/fixtures/054/corpus.txt")
            .lines()
            .map(unescaped)
            .filter(|line| asks(line))
            .filter(|line| !crate::classify(line, "/Users/dev/proj").requires_confirmation())
            .collect();
        let known = "bash -c 'nohup curl -c /etc/hosts --force-with-lease build'";
        assert_eq!(raised, [known]);
    }

    /// Every line of the everyday corpus, as an agent's.
    #[test]
    fn no_everyday_line_begins_to_ask() {
        for row in include_str!("../tests/fixtures/282/everyday.tsv").lines() {
            let line = row.split_once('\t').expect("a level and a line").1;
            let line = line.replace("\\\\", "\u{1}").replace("\\n", "\n");
            let line = line.replace('\u{1}', "\\");
            assert_eq!(command_leaves(&line, &ground(), true), None, "{line}");
        }
    }

    #[test]
    fn a_hostile_line_is_read_in_bounded_time() {
        let started = std::time::Instant::now();
        let mut doubled = "A0=x; ".to_string();
        for i in 1..200 {
            doubled += &format!("A{i}=$A{0}$A{0}; ", i - 1);
        }
        for line in [
            format!("{doubled} touch \"$A199\""),
            format!("X={}; {}", "a".repeat(4_000), "(A=$X$X; ".repeat(5_000)),
            "echo $(".repeat(20_000),
            "echo \"$(".repeat(20_000),
            "> $(".repeat(20_000),
            "a(".repeat(50_000),
            "sh -c '".repeat(5_000),
            format!("({}) ; touch x", "cd a; ".repeat(200)),
            format!("A=a; A=b; touch {}", "$A".repeat(5_000)),
            format!("touch {}", "~/x ".repeat(20_000)),
            format!("awk '{}'", "print > ".repeat(20_000)),
        ] {
            command_leaves(&line, &ground(), true);
        }
        // Unoptimised and beside other builds: a bound on growth, not a measurement.
        assert!(started.elapsed() < std::time::Duration::from_secs(20));
    }
}
