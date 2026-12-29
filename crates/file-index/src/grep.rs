//! Searching what the project's files say, as they are at this moment.
//!
//! Nothing is stored: each search walks the tree the name index walks ([`crate::walker`])
//! and reads the files it finds, so there is no second copy of a project's text to keep
//! private or to go stale. It leaves out what that walk leaves out, which is what git
//! ignores and every hidden file, `.env` among them.
//!
//! Every bound that was reached is in the [`Report`], because a search that stopped early
//! and one that found nothing more are different answers.

use crate::{has_any_child, store, walker, MAX_DEPTH, WALK_BUDGET};
use regex::{Regex, RegexBuilder};
use serde::Serialize;
use std::io::Read;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// Largest file read: what the file panel opens (`MAX_TEXT_FILE` in `tervin-app`), so no
/// result is one that panel then refuses for its size.
pub const MAX_FILE_BYTES: u64 = 4 * 1024 * 1024;

/// Longest line matched. A stop is looked for between lines, so this bounds how long one can
/// go unanswered; source lines are a thousandth of it, and what is longer is generated.
pub const MAX_LINE_BYTES: usize = 64 * 1024;

/// Most lines one search returns, whatever is asked for: past this a list is not read, it is
/// narrowed.
pub const MAX_HITS: usize = 500;

/// Characters of a line sent to be drawn. A row shows about a hundred.
const EXCERPT_CHARS: usize = 200;

/// Characters kept in front of a match that is further into its line than a row shows.
const EXCERPT_LEAD: usize = 40;

/// Ceiling on a compiled pattern. The crate's 10 MiB is for a pattern in one's own source;
/// this takes anything a person types and refuses `a{1000000}`.
const MAX_PATTERN_PROGRAM_BYTES: usize = 1024 * 1024;

/// How often what was found is handed over: often enough to read as it comes, and seldom
/// enough that a common word does not redraw the window for each file.
const REPORT_EVERY: Duration = Duration::from_millis(100);

/// What to look for.
pub struct Pattern {
    regex: Regex,
    /// Plain text holds no line break, so a whole file can be ruled out in one pass.
    literal: bool,
}

impl Pattern {
    /// The error is the engine's own reason, on one line.
    pub fn new(query: &str, regex: bool, case_sensitive: bool) -> Result<Self, String> {
        let source = if regex {
            query.to_string()
        } else {
            regex::escape(query)
        };
        RegexBuilder::new(&source)
            .case_insensitive(!case_sensitive)
            .size_limit(MAX_PATTERN_PROGRAM_BYTES)
            .build()
            .map(|built| Self {
                regex: built,
                literal: !regex,
            })
            .map_err(|e| match e {
                regex::Error::CompiledTooBig(_) => "the pattern is too large".to_string(),
                // The engine draws the pattern with a caret under it and ends with the reason.
                e => {
                    let said = e.to_string();
                    let last = said.lines().last().unwrap_or_default();
                    last.trim_start_matches("error: ").to_string()
                }
            })
    }
}

/// One line that matched.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Hit {
    /// Relative to the root, as it is spelled on disk.
    pub path: String,
    /// Counted from one.
    pub line: usize,
    /// The line, or the part of it round its first match.
    pub text: String,
}

/// Why a search ended before it had read everything.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Stopped {
    /// Somebody stopped it.
    Asked,
    /// It had as many lines as it was asked for.
    Matches,
    /// It ran out of time.
    Time,
}

/// What a search read, and what it did not.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Report {
    /// Files read to their end, or to where the search stopped.
    pub files: usize,
    pub matches: usize,
    pub stopped: Option<Stopped>,
    /// Files over [`MAX_FILE_BYTES`].
    pub too_large: usize,
    /// Files holding a NUL, or not UTF-8.
    pub not_text: usize,
    /// Files and directories that could not be opened.
    pub unreadable: usize,
    /// Lines over [`MAX_LINE_BYTES`].
    pub long_lines: usize,
    /// Files with more matching lines than one file may give.
    pub cut_files: usize,
    /// Directories at the depth limit, with something in them.
    pub too_deep: usize,
}

/// Search the files below `root`, handing over what is found, with the number of files read
/// so far, as it goes. Blocking.
pub fn search(
    root: &Path,
    pattern: &Pattern,
    limit: usize,
    stop: &AtomicBool,
    found: impl FnMut(usize, Vec<Hit>),
) -> Report {
    search_within(root, pattern, limit, WALK_BUDGET, stop, found)
}

/// [`search`], with its time as an argument so that a test can run out of it.
fn search_within(
    root: &Path,
    pattern: &Pattern,
    limit: usize,
    budget: Duration,
    stop: &AtomicBool,
    mut found: impl FnMut(usize, Vec<Hit>),
) -> Report {
    let limit = limit.clamp(1, MAX_HITS);
    // One lock file full of the word must not be the whole answer.
    let per_file = (limit / 10).max(5);
    let started = Instant::now();
    let ended = || {
        if stop.load(Ordering::Relaxed) {
            Some(Stopped::Asked)
        } else if started.elapsed() > budget {
            Some(Stopped::Time)
        } else {
            None
        }
    };

    let mut report = Report::default();
    let mut waiting: Vec<Hit> = Vec::new();
    let mut told: Option<Instant> = None;

    'files: for entry in walker(root, MAX_DEPTH) {
        report.stopped = ended();
        if report.stopped.is_some() {
            break;
        }
        if told.is_none_or(|at| at.elapsed() >= REPORT_EVERY) {
            found(report.files, std::mem::take(&mut waiting));
            told = Some(Instant::now());
        }

        let Ok(entry) = entry else {
            report.unreadable += 1;
            continue;
        };
        // The walk lets a hidden file in where an ignore file names it: `!.env`. That is right
        // for a list of names, and not for what the file says.
        let below = entry.path().strip_prefix(root).unwrap_or(entry.path());
        if below
            .components()
            .any(|part| part.as_os_str().as_encoded_bytes().starts_with(b"."))
        {
            continue;
        }
        let Some(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() {
            if entry.depth() >= MAX_DEPTH && has_any_child(entry.path()) {
                report.too_deep += 1;
            }
            continue;
        }
        // A link is not followed, so what it names is not part of this project's text.
        if !kind.is_file() {
            continue;
        }
        // A name that is not UTF-8 could be shown and never opened.
        let Some(path) = below.to_str() else {
            report.unreadable += 1;
            continue;
        };
        let bytes = match read(root, path, MAX_FILE_BYTES) {
            Ok(bytes) => bytes,
            Err(Unread::TooLarge) => {
                report.too_large += 1;
                continue;
            }
            Err(Unread::Failed) => {
                report.unreadable += 1;
                continue;
            }
        };
        let text = match std::str::from_utf8(&bytes) {
            Ok(text) if !bytes.contains(&0) => text,
            _ => {
                report.not_text += 1;
                continue;
            }
        };
        report.files += 1;
        if pattern.literal && !pattern.regex.is_match(text) {
            continue;
        }

        let mut here = 0;
        // A byte order mark is not a character of the first line.
        let text = text.strip_prefix('\u{feff}').unwrap_or(text);
        for (at, line) in lines(text).enumerate() {
            report.stopped = ended();
            if report.stopped.is_some() {
                break 'files;
            }
            if line.len() > MAX_LINE_BYTES {
                report.long_lines += 1;
                continue;
            }
            let Some(m) = pattern.regex.find(line) else {
                continue;
            };
            // Both are asked only once there is one more, so a bound that was met exactly is
            // not reported as one that cut something off.
            if here == per_file {
                report.cut_files += 1;
                break;
            }
            if report.matches == limit {
                report.stopped = Some(Stopped::Matches);
                break 'files;
            }
            here += 1;
            report.matches += 1;
            waiting.push(Hit {
                path: path.to_string(),
                line: at + 1,
                text: excerpt(line, m.start()),
            });
        }
    }
    found(report.files, waiting);
    report
}

/// The lines of a file, numbered as the editor that opens it numbers them: a carriage return
/// alone ends one too, which `str::lines` does not say. A last break begins no other line.
fn lines(text: &str) -> impl Iterator<Item = &str> {
    let mut rest = text;
    std::iter::from_fn(move || {
        if rest.is_empty() {
            return None;
        }
        let end = rest.find(['\n', '\r']).unwrap_or(rest.len());
        let line = &rest[..end];
        let after = &rest[end..];
        rest = after
            .strip_prefix("\r\n")
            .or_else(|| after.get(1..))
            .unwrap_or_default();
        Some(line)
    })
}

pub(crate) enum Unread {
    TooLarge,
    Failed,
}

/// A regular file below `root` of at most `most` bytes, reached through no link.
pub(crate) fn read(root: &Path, path: &str, most: u64) -> Result<Vec<u8>, Unread> {
    let (file, size, _) = store::open(root, path).ok_or(Unread::Failed)?;
    if size as u64 > most {
        return Err(Unread::TooLarge);
    }
    let mut bytes = Vec::with_capacity(size as usize);
    // It may have grown since it was measured.
    file.take(most + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| Unread::Failed)?;
    if bytes.len() as u64 > most {
        return Err(Unread::TooLarge);
    }
    Ok(bytes)
}

/// The part of a line worth drawing: from its first character that is not a space, or from a
/// little before the match where that is too far in to be seen.
fn excerpt(line: &str, match_at: usize) -> String {
    let line_start = line.len() - line.trim_start().len();
    let lead = line[..match_at]
        .char_indices()
        .rev()
        .nth(EXCERPT_LEAD - 1)
        .map_or(0, |(at, _)| at);
    let far = line[line_start.min(match_at)..match_at].chars().count() > EXCERPT_LEAD * 2;
    let from = if far { lead } else { line_start.min(match_at) };
    let mut out = String::new();
    if far {
        out.push('…');
    }
    let mut rest = line[from..].trim_end().chars();
    out.extend(rest.by_ref().take(EXCERPT_CHARS));
    if rest.next().is_some() {
        out.push('…');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tree(files: &[(&str, &[u8])]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (path, bytes) in files {
            let full = dir.path().join(path);
            std::fs::create_dir_all(full.parent().unwrap()).unwrap();
            std::fs::write(full, bytes).unwrap();
        }
        dir
    }

    fn run(root: &Path, pattern: &Pattern, limit: usize) -> (Vec<Hit>, Report) {
        let mut hits = Vec::new();
        let report = search(root, pattern, limit, &AtomicBool::new(false), |_, some| {
            hits.extend(some)
        });
        hits.sort_by(|a, b| (&a.path, a.line).cmp(&(&b.path, b.line)));
        (hits, report)
    }

    fn places(hits: &[Hit]) -> Vec<(&str, usize)> {
        hits.iter().map(|h| (h.path.as_str(), h.line)).collect()
    }

    fn plain(query: &str) -> Pattern {
        Pattern::new(query, false, false).unwrap()
    }

    #[test]
    fn text_is_found_in_every_file_git_does_not_ignore_and_in_no_hidden_one() {
        let dir = tree(&[
            (".gitignore", b"target/\n*.log\n"),
            ("a.txt", b"one\ntwo quokka\n"),
            ("src/deep/b.rs", b"\tlet quokka = 1;\r\nquokka\r\n"),
            ("target/out.txt", b"quokka\n"),
            ("run.log", b"quokka\n"),
            (".env", b"SECRET=quokka\n"),
            (".git/config", b"quokka\n"),
        ]);
        let (hits, report) = run(dir.path(), &plain("quokka"), 100);
        assert_eq!(
            places(&hits),
            [("a.txt", 2), ("src/deep/b.rs", 1), ("src/deep/b.rs", 2)]
        );
        assert_eq!(hits[1].text, "let quokka = 1;");
        assert_eq!(
            report,
            Report {
                files: 2,
                matches: 3,
                ..Report::default()
            }
        );
    }

    #[test]
    fn a_hidden_file_an_ignore_file_lets_in_is_still_not_read() {
        let dir = tree(&[
            (".gitignore", b"!.env\n!.private/\n"),
            (".env", b"SECRET=quokka\n"),
            (".private/a.txt", b"quokka\n"),
            ("src/.env", b"quokka\n"),
            ("a.txt", b"quokka\n"),
        ]);
        // The walk does yield it, so what leaves it out is this search.
        assert!(walker(dir.path(), MAX_DEPTH).any(|e| e.unwrap().path().ends_with(".env")));
        let (hits, report) = run(dir.path(), &plain("quokka"), 100);
        assert_eq!(places(&hits), [("a.txt", 1)]);
        assert_eq!(report.files, 1);
    }

    #[test]
    fn lines_are_numbered_as_the_editor_numbers_them() {
        let all = |text| lines(text).collect::<Vec<_>>();
        assert_eq!(all("a\rb\r\nc\n\nd\n"), ["a", "b", "c", "", "d"]);
        assert_eq!(all("é"), ["é"]);
        assert!(all("").is_empty());
        let dir = tree(&[("a.txt", b"first\rsecond\nquokka\n")]);
        assert_eq!(
            places(&run(dir.path(), &plain("quokka"), 9).0),
            [("a.txt", 3)]
        );
    }

    #[test]
    fn a_file_is_read_as_it_is_now() {
        let dir = tree(&[("a.txt", b"nothing\n")]);
        assert_eq!(run(dir.path(), &plain("quokka"), 100).1.matches, 0);
        std::fs::write(dir.path().join("a.txt"), "a quokka\n").unwrap();
        assert_eq!(run(dir.path(), &plain("quokka"), 100).1.matches, 1);
    }

    #[test]
    fn plain_text_is_not_a_pattern_and_case_counts_only_when_asked() {
        let dir = tree(&[("a.txt", "a.b\naxb\nA.B\nÉté\n".as_bytes())]);
        let lines = |query: &str, regex, case| {
            let pattern = Pattern::new(query, regex, case).unwrap();
            let (hits, _) = run(dir.path(), &pattern, 100);
            hits.iter().map(|h| h.line).collect::<Vec<_>>()
        };
        assert_eq!(lines("a.b", false, false), [1, 3]);
        assert_eq!(lines("a.b", false, true), [1]);
        assert_eq!(lines("a.b", true, false), [1, 2, 3]);
        assert_eq!(lines("^a.b$", true, true), [1, 2]);
        assert_eq!(lines("éTÉ", false, false), [4]);
    }

    #[test]
    fn a_pattern_that_does_not_parse_says_why_on_one_line() {
        let why = |p: &str| Pattern::new(p, true, false).err().unwrap();
        assert_eq!(why("a("), "unclosed group");
        assert_eq!(why("(a{1000}){1000}"), "the pattern is too large");
        assert!(Pattern::new("a(", false, false).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_is_never_followed_out_of_the_project() {
        let outside = tree(&[("secret.txt", b"quokka\n"), ("d/other.txt", b"quokka\n")]);
        let dir = tree(&[("a.txt", b"quokka\n")]);
        let link = |to: &str, name: &str| {
            std::os::unix::fs::symlink(outside.path().join(to), dir.path().join(name)).unwrap()
        };
        link("secret.txt", "linked.txt");
        link("d", "linked");
        let (hits, _) = run(dir.path(), &plain("quokka"), 100);
        assert_eq!(places(&hits), [("a.txt", 1)]);
        // Swapped for a link between the walk and the read.
        assert!(matches!(
            read(dir.path(), "linked.txt", MAX_FILE_BYTES),
            Err(Unread::Failed)
        ));
        assert!(matches!(
            read(dir.path(), "linked/other.txt", MAX_FILE_BYTES),
            Err(Unread::Failed)
        ));
    }

    #[test]
    fn what_was_left_out_is_counted() {
        let mut large = b"quokka\n".to_vec();
        large.resize(MAX_FILE_BYTES as usize + 1, b'x');
        let mut long = vec![b'x'; MAX_LINE_BYTES + 1];
        long.extend_from_slice(b"quokka\nquokka\n");
        let dir = tree(&[
            ("large.txt", &large),
            ("long.txt", &long),
            ("binary.bin", b"quokka\0"),
            ("latin1.txt", b"quokka \xe9\n"),
        ]);
        let (hits, report) = run(dir.path(), &plain("quokka"), 100);
        assert_eq!(places(&hits), [("long.txt", 2)]);
        assert_eq!(
            report,
            Report {
                files: 1,
                matches: 1,
                too_large: 1,
                not_text: 2,
                long_lines: 1,
                ..Report::default()
            }
        );
    }

    #[test]
    fn one_file_does_not_take_the_whole_answer_and_a_full_answer_says_so() {
        let many = "quokka\n".repeat(50);
        let dir = tree(&[("a.txt", many.as_bytes()), ("b.txt", b"quokka\n")]);
        let (hits, report) = run(dir.path(), &plain("quokka"), 20);
        assert_eq!(hits.iter().filter(|h| h.path == "a.txt").count(), 5);
        assert_eq!(hits.iter().filter(|h| h.path == "b.txt").count(), 1);
        assert_eq!((report.cut_files, report.stopped), (1, None));

        let dir = tree(&[("a.txt", b"quokka\n"), ("b.txt", b"quokka\n")]);
        // Two of two is all there is, and not a bound.
        assert_eq!(run(dir.path(), &plain("quokka"), 2).1.stopped, None);
        let (hits, report) = run(dir.path(), &plain("quokka"), 1);
        assert_eq!(hits.len(), 1);
        assert_eq!(report.stopped, Some(Stopped::Matches));

        // One file reaching both bounds at once is said as both.
        let dir = tree(&[("a.txt", many.as_bytes()), ("b.txt", many.as_bytes())]);
        let (_, report) = run(dir.path(), &plain("quokka"), 5);
        assert_eq!(
            (report.cut_files, report.stopped),
            (1, Some(Stopped::Matches))
        );
    }

    #[test]
    fn results_come_as_they_are_found_and_a_stop_ends_the_search() {
        let files: Vec<(String, &[u8])> = (0..50)
            .map(|n| (format!("{n}.txt"), &b"quokka\n"[..]))
            .collect();
        let files: Vec<(&str, &[u8])> = files.iter().map(|(p, b)| (p.as_str(), *b)).collect();
        let dir = tree(&files);

        let stop = AtomicBool::new(false);
        let mut calls = 0;
        let report = search(dir.path(), &plain("quokka"), 100, &stop, |_, _| {
            calls += 1;
            // Stopped from the first batch, which comes before any file was read.
            stop.store(true, Ordering::Relaxed);
        });
        assert_eq!(calls, 2, "a first batch, and one with what was left");
        assert_eq!(report.stopped, Some(Stopped::Asked));
        assert!(report.files <= 1);

        let report = search_within(
            dir.path(),
            &plain("quokka"),
            100,
            Duration::ZERO,
            &AtomicBool::new(false),
            |_, _| {},
        );
        assert_eq!((report.stopped, report.files), (Some(Stopped::Time), 0));
    }

    #[test]
    fn a_match_far_into_a_line_is_in_what_is_drawn() {
        let line = format!("{}quokka{}", "é".repeat(500), "x".repeat(500));
        let text = excerpt(&line, 1000);
        assert_eq!(text.chars().count(), EXCERPT_CHARS + 2);
        assert!(text.starts_with('…') && text.ends_with('…'));
        assert!(text.contains(&format!("{}quokka", "é".repeat(EXCERPT_LEAD))));
        assert_eq!(excerpt("    ", 0), "");
        assert_eq!(excerpt("  a b  ", 4), "a b");
    }
}
