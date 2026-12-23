//! Where an agent's action writes, when that is outside the open project (#521, #676).
//!
//! Apart from [`crate::classify`], which rates a line whoever typed it: this needs the project,
//! and only [`crate::policy`] asks it, about an agent's action, to raise a rating and never to
//! lower one. `specs/writes-outside-521/plan.md` has the table of writers.
//!
//! It answers with a destination it could place outside. Silence is not "inside": a name the
//! shell puts together, or a write a program makes from within itself, is not seen here.

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};

use crate::blast::{fold, Ground};
use crate::classify::{awk_code, awk_writes, expand_line, redirections_kept, Segment};

/// How many readings one word may have. A loop over a handful of names needs a handful, and a
/// word built of several such names multiplies them.
const MOST_READINGS: usize = 64;

/// How many destinations of one line are looked at. Each is a few disk calls inside the second
/// [`leaves`] waits, and no line a person would read names this many.
const MOST_WRITES: usize = 1024;

/// How many links one path may pass through, which is what the kernels allow.
const MOST_LINKS: usize = 40;

/// A word as far as it could be read, and whether that is all of it.
type Reading = (String, bool);

/// One path a line writes.
struct Write {
    /// The word as written, for the person.
    word: String,
    /// Absolute, `..` kept, because a link may stand before it.
    path: String,
    /// Where the link points, when what is made there is one.
    link: Option<String>,
}

/// The first destination of `command` that is outside the project, as a sentence.
pub(crate) fn command_leaves(command: &str, ground: &Ground) -> Option<String> {
    let mut line = Line::new(ground);
    let (text, _) = redirections_kept(command);
    line.branches = text.contains(['(', '`']) || text.contains("||") || text.contains("else");
    for seg in expand_line(&text).segments {
        line.read(&seg);
    }
    leaves(line.writes, ground)
}

/// The same for the file a tool names. No shell reads it, so `~` and `$` in it are letters.
pub fn file_leaves(path: &str, ground: &Ground) -> Option<String> {
    let absolute = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("{}/{path}", ground.cwd)
    };
    let write = Write {
        word: path.to_string(),
        path: absolute,
        link: None,
    };
    leaves(vec![write], ground)
}

// ------------------------------------------------------------------ reading the line

/// What the line has set so far that decides where a later word points.
struct Line<'a> {
    home: Option<&'a str>,
    /// The folders the shell may be in.
    dirs: Vec<Reading>,
    /// The folders before the last `cd`, for `cd -`.
    before: Vec<Reading>,
    names: HashMap<String, Vec<Reading>>,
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
            before: here.clone(),
            dirs: here,
            names,
            branches: false,
            writes: Vec::new(),
        }
    }

    fn read(&mut self, seg: &Segment) {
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
        let held = self.names.entry(name.to_string()).or_default();
        for reading in readings {
            // One more than a word may have, so that a longer list reads as unknown.
            if held.len() <= MOST_READINGS && !held.contains(&reading) {
                held.push(reading);
            }
        }
    }

    fn move_to(&mut self, name: &str, args: &[String]) {
        let to = args.iter().find(|a| !a.starts_with('-') || *a == "-");
        let next: Vec<Reading> = match to.map(String::as_str) {
            _ if name == "popd" => self.before.clone(),
            Some("-") => self.before.clone(),
            Some(word) => self
                .placed(word)
                .into_iter()
                .filter(|(path, _)| !path.is_empty())
                // The shell folds `..` by name here, unlike the kernel in a path it opens.
                .map(|(path, whole)| match whole {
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
        self.before = std::mem::replace(&mut self.dirs, next);
        if self.branches {
            let before = self.before.clone();
            self.dirs.extend(before);
            self.dirs.sort();
            self.dirs.dedup();
        }
        if self.dirs.len() > MOST_READINGS {
            self.dirs = vec![(String::new(), false)];
        }
    }

    /// Every reading of `word`, its variables filled in, up to what only the shell knows.
    fn readings(&self, word: &str) -> Vec<Reading> {
        let mut out: Vec<Reading> = vec![(String::new(), true)];
        let mut rest = word;
        while let Some(c) = rest.chars().next() {
            let braces = c == '{' && rest.contains('}');
            if braces || matches!(c, '*' | '?' | '[' | '`') {
                return cut(out);
            }
            if c != '$' {
                let end = rest[c.len_utf8()..]
                    .find(['$', '*', '?', '[', '{', '`'])
                    .map_or(rest.len(), |i| i + c.len_utf8());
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
            "PWD" => self.dirs.clone(),
            _ => self.names.get(name)?.clone(),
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
                for (dir, known) in &self.dirs {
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
        let into = !written.is_empty();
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
                self.write_link(&to, sources.first().map(String::as_str).filter(|_| soft));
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
                let mut files = found.operands;
                // BSD's `-i` takes the next word: `-i ''`, `-i .bak`.
                if files
                    .first()
                    .is_some_and(|f| f.is_empty() || f.starts_with('.'))
                    && args
                        .iter()
                        .any(|a| a.starts_with('-') && a.ends_with(['i', 'I']))
                {
                    files.remove(0);
                }
                let script = usize::from(!(flag('e') || flag('f')));
                for word in files.iter().skip(script) {
                    self.write(word);
                }
            }
            "curl" if flag('O') => self.write("."),
            "wget" if !into => self.write("."),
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
                    "--remote-name" | "--remote-name-all" => "O",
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
/// answering must not hold an agent's hook past its deadline. Past it, the text decides.
fn leaves(writes: Vec<Write>, ground: &Ground) -> Option<String> {
    if writes.is_empty() || ground.project_root.is_none() && ground.worktree_root.is_none() {
        return None;
    }
    let writes = std::sync::Arc::new(writes);
    let (tx, rx) = std::sync::mpsc::channel();
    let (on_disk, there) = (std::sync::Arc::clone(&writes), ground.clone());
    let asked = std::thread::Builder::new()
        .name("tervin-writes".into())
        .spawn(move || {
            let _ = tx.send(first_outside(&on_disk, &there, |path, links| {
                resolve(Path::new(path), links, 0)
            }));
        });
    asked
        .ok()
        .and_then(|_| rx.recv_timeout(std::time::Duration::from_secs(1)).ok())
        .unwrap_or_else(|| first_outside(&writes, ground, |_, _| None))
}

/// `real` says where a path is on disk, given the links the line has made, or `None` where it
/// cannot, when the path's own text stands.
fn first_outside(
    writes: &[Write],
    ground: &Ground,
    real: impl Fn(&str, &HashMap<PathBuf, PathBuf>) -> Option<PathBuf>,
) -> Option<String> {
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
    for write in writes {
        let named = by_text(&write.path);
        if is_a_stream(&named) {
            continue;
        }
        let place = real(&write.path, &links).unwrap_or_else(|| named.clone());
        if !open.iter().any(|root| place.starts_with(root)) {
            let word = &write.word;
            let leads = if place == named {
                String::new()
            } else {
                format!(" (it leads to `{}`)", place.display())
            };
            return Some(format!(
                "Writes to `{word}`{leads}, which is outside the open project."
            ));
        }
        if let Some(target) = &write.link {
            let target = Path::new(target);
            // Named by what it points to when it is made inside a folder.
            let at = match target.file_name() {
                Some(name) if place.is_dir() => place.join(name),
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
            repository: None,
        }
    }

    fn asks(line: &str) -> bool {
        command_leaves(line, &ground()).is_some()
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
            "awk '{print; if ($1 > \"/a\") n++}' f",
            "awk 'BEGIN{while ((getline l < \"/etc/x\") > 0) print l}'",
            "awk '{print > \"out.txt\"}' f",
            "awk '{print > \"/dev/stderr\"}' f",
            "awk '{print \"a > /etc/x\"}' f",
        ] {
            assert!(
                !asks(line),
                "`{line}`: {:?}",
                command_leaves(line, &ground())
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
        assert_eq!(command_leaves("touch /etc/x", &nowhere), None);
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
            assert_eq!(command_leaves(line, &ground), None, "{line}");
        }
        for line in ["touch ../t2/a", "echo x > ~/repo/src/a"] {
            assert!(command_leaves(line, &ground).is_some(), "{line}");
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
            "echo x > /tmp/../etc/passwd",
            "echo x > out/../x",
        ] {
            let said = command_leaves(line, &ground);
            assert!(said.is_some(), "`{line}` does not ask");
        }
        let said = file_leaves("out/passwd", &ground).unwrap_or_default();
        assert!(said.contains("`out/passwd` (it leads to `"), "{said}");
        for line in [
            "echo x > in/a",
            "echo x > in/../a",
            "touch src/new/a",
            "touch loop",
        ] {
            assert_eq!(command_leaves(line, &ground), None, "{line}");
        }
    }

    /// Every line of the everyday corpus, as an agent's.
    #[test]
    fn no_everyday_line_begins_to_ask() {
        for row in include_str!("../tests/fixtures/282/everyday.tsv").lines() {
            let line = row.split_once('\t').expect("a level and a line").1;
            let line = line.replace("\\\\", "\u{1}").replace("\\n", "\n");
            let line = line.replace('\u{1}', "\\");
            assert_eq!(command_leaves(&line, &ground()), None, "{line}");
        }
    }

    #[test]
    fn a_hostile_line_is_read_in_bounded_time() {
        let started = std::time::Instant::now();
        for line in [
            format!("({}) ; touch x", "cd a; ".repeat(200)),
            format!("A=a; A=b; touch {}", "$A".repeat(5_000)),
            format!("touch {}", "~/x ".repeat(20_000)),
            format!("awk '{}'", "print > ".repeat(20_000)),
        ] {
            command_leaves(&line, &ground());
        }
        // Unoptimised and beside other builds: a bound on growth, not a measurement.
        assert!(started.elapsed() < std::time::Duration::from_secs(20));
    }
}
