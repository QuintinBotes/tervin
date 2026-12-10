//! Notebooks: prose with runnable commands in it, kept as markdown.
//!
//! Warp's notebook is a document interleaving prose and commands, with what each run did
//! kept beside it. This is that, minus the share-as-a-link half Tervin refuses
//! permanently, and with the format decision answered below.
//!
//! ## Why a markdown file rather than a Tervin-shaped container
//!
//! `.tervin/` is committed, so a notebook arrives in a pull request, and what a reviewer
//! can do with it is most of what decides whether the format is any good. A JSON
//! document with an output blob per cell is one long changed line in `git diff` and
//! nothing but Tervin opens it. Markdown with fenced commands is the same document,
//! readable in every editor anyone already has, diffed line by line, and already
//! rendered by the viewer spec 06.4 built.
//!
//! A fence is a cell when its info string carries the token `tervin`:
//!
//! ````text
//! # Getting a database locally
//!
//! Run this before anything else.
//!
//! ```sh tervin
//! docker compose up -d
//! ```
//! ````
//!
//! Opt-in rather than "every `sh` fence is a command", because a repository's markdown is
//! full of fences that are examples — a README showing the command you must *not* run is
//! an ordinary thing to commit — and a format where each of them became a button would
//! turn every document in the tree into a script. The marker is a word rather than
//! punctuation so that it reads as deliberate in a plain editor.
//!
//! ## A prior run is referenced, never embedded
//!
//! The spec says a notebook reopens "with prior output intact" and does not say where the
//! output lives. It has to live in the Blocks store, and the file has to hold a reference:
//!
//! ````text
//! ```tervin-run
//! block blk_0192…
//! at 2026-08-12T09:30:00Z
//! exit 0
//! status succeeded
//! command docker compose up -d
//! ```
//! ````
//!
//! Command output routinely carries a token, an internal hostname, an absolute path with
//! someone's user name in it. `.tervin/` is committed, so embedding output would commit
//! all of that by default — as a side effect of opening a document, which is the worst
//! possible way for it to happen. Referenced, the output stays in the `blocks` table,
//! which keeps a Block for as long as the database exists (the retention window prunes
//! agent transcripts and saved pane output, never a Block), and putting it in a file stays
//! an explicit act with a stated consequence, which is what export is for.
//!
//! The reference carries the command as it was submitted, not only the Block id. A
//! notebook is a document people edit: the cell above a reference can have been rewritten
//! since, and showing a run beside a command that was never the one that ran would be a
//! quiet falsehood. It carries the exit code and the time for the same reason — a Block
//! that is no longer in the store has to read as *recorded and no longer resolvable*
//! rather than as never run, and that distinction is the caller's to draw with these
//! fields. See [`RunRef::block_id`].
//!
//! ## What is preserved, and what is normalised
//!
//! Prose is kept verbatim, line for line, including blank lines: a notebook opened and
//! saved by Tervin must not arrive in review as a reformatting of somebody's paragraphs.
//! [`render`] of a [`parse`] is the same text back, with one exception, which is that run
//! references are written directly under their cell. Reading tolerates blank lines
//! between the two because a person may put them there; writing settles on one form so
//! that two Tervins produce the same file.
//!
//! Anything this module cannot read as a cell or a reference stays in the document as the
//! prose it looks like, and says so in [`Notebook::problems`]. Nothing is dropped: a
//! malformed reference someone hand-edited is still their text, and deleting it while
//! saving would be the product editing a committed file behind them.
//!
//! Nothing here reads or writes a file, and nothing here runs anything. The parser is
//! handed text and gives back values, which `workspace_dir`'s audit test enforces on
//! every build.

use serde::{Deserialize, Serialize};

/// The token in a fence's info string that makes it a command cell.
pub const CELL_MARKER: &str = "tervin";

/// The info string Tervin writes on a cell it creates.
///
/// The language first so that every other editor still highlights the command, and the
/// marker second because it is Tervin's word rather than markdown's.
pub const DEFAULT_CELL_INFO: &str = "sh tervin";

/// The info string on the fenced block holding one run reference.
pub const RUN_MARKER: &str = "tervin-run";

/// Most command cells one notebook may offer.
///
/// A notebook is a document somebody reads, and every cell in it is a command line that
/// consent to `.tervin/` has to cover — a listing nobody can get to the bottom of is not
/// something anyone can consent to. 128 is far past any hand-written notebook and bounds
/// what a generated file can put in front of a reader. Past it, fences are left in the
/// document as the text they are rather than offered.
pub const MAX_CELLS: usize = 128;

/// How many runs one cell keeps a reference to.
///
/// The file is committed, so every recorded run is a line in somebody's diff. Eight is
/// enough to see the shape of a cell's recent history — it failed, then it passed — and
/// small enough that re-running a cell each morning does not turn the notebook into a
/// log. Nothing is lost by the bound: the Blocks themselves stay in the history store,
/// which keeps them for as long as the database exists and is where a full history belongs.
pub const MAX_RUNS_PER_CELL: usize = 8;

/// A notebook, as its file says it.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Notebook {
    /// The document in order: prose and cells, exactly as they appear.
    pub segments: Vec<Segment>,
    /// Parts of the file this module could not read as what they were trying to be.
    ///
    /// Beside the document rather than instead of it, for the reason `workspace_dir`
    /// gives about a broken workflow: a notebook with one malformed reference in it is
    /// still a notebook, and the person who hand-edited that reference is the one who
    /// needs to be told which line and why.
    #[serde(default)]
    pub problems: Vec<Problem>,
}

/// One part of a notebook.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Segment {
    /// Markdown, kept exactly as written. Rendered by the 06.4 viewer's parser, which is
    /// the one place in the product that decides what markdown means.
    Prose {
        text: String,
    },
    Cell(Cell),
}

/// One runnable command in a notebook, and what is recorded about running it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Cell {
    /// The fence's info string as the file writes it — `sh tervin`, `tervin`, `bash
    /// tervin`. Carried rather than reduced to a language, so a file that is written and
    /// read back is the same file. A cell whose info string has lost the marker is
    /// written back with it, because a cell that rendered as an ordinary fence would stop
    /// being a cell the next time the file was read.
    #[serde(default)]
    pub info: String,
    /// The command, exactly as the fence holds it. Several lines where the author wrote
    /// several: a heredoc and a `for` body are one command with newlines in them, which
    /// is the same reading `workflow::parse` gives a multi-line Warp `command:`.
    pub command: String,
    /// Runs recorded against this cell, oldest first.
    #[serde(default)]
    pub runs: Vec<RunRef>,
}

impl Cell {
    /// A new cell holding `command`, in the form Tervin writes.
    pub fn new(command: impl Into<String>) -> Self {
        Self {
            info: DEFAULT_CELL_INFO.to_string(),
            command: command.into(),
            runs: Vec::new(),
        }
    }
}

/// A run of one cell, as the file records it.
///
/// Everything here is a *claim the file makes*. The Block is the authority on what
/// happened, and a caller that can resolve `block_id` should show what the Block says
/// rather than these fields. They exist for the case where it cannot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunRef {
    /// The Block this run produced.
    ///
    /// Not resolvable is not the same as never run, and it is not the same as aged out
    /// either, since retention never prunes a Block: the id can be missing because the run
    /// happened on a machine that is not this one and arrived here with a pull, because
    /// this database was replaced, or because the Block's write failed. Tervin cannot tell
    /// those apart, so whatever reports this must not pick one.
    pub block_id: String,
    /// When the run happened, as the file writes it. Not validated: a timestamp this
    /// build cannot parse is still what the file says, and rewriting it would be Tervin
    /// correcting a document it did not author.
    pub at: Option<String>,
    pub exit_code: Option<i32>,
    /// The Block's status word — `succeeded`, `failed`, `interrupted`, `unknown`. Kept as
    /// text rather than as an enum for the reason `steprunner` keeps the host's answer
    /// word as a string: a value this build does not recognise has to be reportable, and
    /// mapping it onto the nearest known one would be a guess presented as a reading.
    pub status: Option<String>,
    /// The command as it was submitted, which is not always the cell's text: the approval
    /// sheet can edit a command on its way to the prompt, and the cell can be rewritten
    /// afterwards.
    pub command: String,
    /// Lines inside the reference this version does not act on, kept verbatim.
    ///
    /// Reported rather than dropped, and written back out unchanged, so a field a later
    /// version adds survives being opened by this one.
    #[serde(default)]
    pub unrecognised: Vec<String>,
}

/// Something in the file that could not be read as what it looked like.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Problem {
    /// Where it starts, 1-based, so the reader can go to that line in their editor.
    pub line: usize,
    /// What is wrong, in the words the person who wrote the line needs.
    pub detail: String,
}

impl Notebook {
    /// What the notebook calls itself: its first markdown heading.
    ///
    /// Only `# ` at the top of the document, and only before anything else that is not
    /// blank. A `#` further down is a section; a document's title is its first line.
    pub fn title(&self) -> Option<String> {
        for segment in &self.segments {
            let Segment::Prose { text } = segment else {
                // A document that opens with a command has no title, rather than one
                // taken from a heading somewhere in the middle of it.
                return None;
            };
            for line in text.lines() {
                let line = line.trim();
                if line.is_empty() {
                    continue;
                }
                let title = line.strip_prefix("# ")?.trim();
                return (!title.is_empty()).then(|| title.to_string());
            }
        }
        None
    }

    /// The cells, in document order.
    pub fn cells(&self) -> impl Iterator<Item = &Cell> {
        self.segments.iter().filter_map(|s| match s {
            Segment::Cell(cell) => Some(cell),
            Segment::Prose { .. } => None,
        })
    }

    /// The cells, in document order, mutably.
    pub fn cells_mut(&mut self) -> impl Iterator<Item = &mut Cell> {
        self.segments.iter_mut().filter_map(|s| match s {
            Segment::Cell(cell) => Some(cell),
            Segment::Prose { .. } => None,
        })
    }

    /// One cell by its position among the cells, which is how a run names it.
    pub fn cell(&self, index: usize) -> Option<&Cell> {
        self.cells().nth(index)
    }

    /// How many commands this notebook holds — what a consent prompt has to be able to
    /// say about it, in the same units [`crate::workspace_dir::Workspace::command_count`]
    /// counts a workflow's steps.
    pub fn cell_count(&self) -> usize {
        self.cells().count()
    }

    /// How many runs are recorded across the whole document.
    pub fn run_count(&self) -> usize {
        self.cells().map(|c| c.runs.len()).sum()
    }

    /// Drop the oldest runs from any cell holding more than [`MAX_RUNS_PER_CELL`],
    /// returning how many references went.
    ///
    /// Applied where a notebook is written rather than where one is read: dropping on
    /// read would mean opening a file and saving it silently deleted lines of it, and
    /// what the bound is actually about is how much one more run may add to a committed
    /// document.
    pub fn bound_runs(&mut self) -> usize {
        let mut dropped = 0;
        for cell in self.cells_mut() {
            if cell.runs.len() > MAX_RUNS_PER_CELL {
                let excess = cell.runs.len() - MAX_RUNS_PER_CELL;
                cell.runs.drain(..excess);
                dropped += excess;
            }
        }
        dropped
    }
}

/// Read a notebook out of markdown.
///
/// Never fails. Every file is a notebook, possibly one with no cells in it: a document
/// that is only prose is a document, and refusing to open it would be refusing to open a
/// README. What could not be read is in [`Notebook::problems`] and still in the document.
pub fn parse(text: &str) -> Notebook {
    // A file edited on Windows is a file, not a different format.
    let normalised = text.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalised.split('\n').collect();

    let mut notebook = Notebook::default();
    // Lines that have not yet been claimed by a cell or a reference. Held rather than
    // pushed immediately because a run reference is allowed to sit a blank line below its
    // cell, and those blanks belong to the reference rather than to the prose.
    let mut pending: Vec<&str> = Vec::new();
    let mut cells = 0usize;
    let mut i = 0;

    while i < lines.len() {
        let Some(line) = lines.get(i) else { break };
        let Some(fence) = open_fence(line) else {
            pending.push(line);
            i += 1;
            continue;
        };

        let is_cell = fence.info.split_whitespace().any(|t| t == CELL_MARKER);
        let is_run = fence.info.split_whitespace().next() == Some(RUN_MARKER);
        if !is_cell && !is_run {
            // An ordinary fenced block: prose, and skipped over as a unit so that a
            // command shown *inside* an example fence is not read as a cell. An unclosed
            // one is not reported — that is the markdown parser's business, and it draws
            // it as code to the end of the document.
            let (body_end, _) = scan_fence(&lines, i, &fence);
            for line in lines.iter().take(body_end).skip(i) {
                pending.push(line);
            }
            i = body_end;
            continue;
        }

        let (body_end, closed) = scan_fence(&lines, i, &fence);
        if !closed {
            notebook.problems.push(Problem {
                line: i + 1,
                detail: format!(
                    "this fence opens a {} and never closes, so it is left as text.",
                    if is_cell {
                        "command cell"
                    } else {
                        "run reference"
                    }
                ),
            });
            for line in lines.iter().take(body_end).skip(i) {
                pending.push(line);
            }
            i = body_end;
            continue;
        }

        // The body is everything between the two fence lines.
        let body: Vec<&str> = lines
            .iter()
            .take(body_end - 1)
            .skip(i + 1)
            .copied()
            .collect();

        if is_cell {
            if cells >= MAX_CELLS {
                notebook.problems.push(Problem {
                    line: i + 1,
                    detail: format!(
                        "this notebook already has {MAX_CELLS} command cells, which is as \
                         many as Tervin offers; this fence is left as text."
                    ),
                });
                for line in lines.iter().take(body_end).skip(i) {
                    pending.push(line);
                }
                i = body_end;
                continue;
            }
            flush(&mut notebook, &mut pending);
            notebook.segments.push(Segment::Cell(Cell {
                info: fence.info.clone(),
                command: body.join("\n"),
                runs: Vec::new(),
            }));
            cells += 1;
            i = body_end;
            continue;
        }

        // A run reference. It belongs to the cell above it, and only to a cell: one
        // sitting under prose is a reference to nothing, and reading it as belonging to
        // whichever cell came earlier would attach a run to a command it did not run.
        let attachable = pending.iter().all(|l| l.trim().is_empty())
            && matches!(notebook.segments.last(), Some(Segment::Cell(_)));
        if !attachable {
            notebook.problems.push(Problem {
                line: i + 1,
                detail: "a tervin-run block records a run of the cell directly above it, \
                         and there is no cell above this one. It is left as text."
                    .to_string(),
            });
            for line in lines.iter().take(body_end).skip(i) {
                pending.push(line);
            }
            i = body_end;
            continue;
        }

        match read_run(&body, i + 2) {
            Ok(run) => {
                // The blanks that separated the reference from its cell are dropped here:
                // they were the gap, and the gap is written back in one form.
                pending.clear();
                if let Some(Segment::Cell(cell)) = notebook.segments.last_mut() {
                    cell.runs.push(run);
                }
            }
            Err(problem) => {
                notebook.problems.push(problem);
                for line in lines.iter().take(body_end).skip(i) {
                    pending.push(line);
                }
            }
        }
        i = body_end;
    }

    flush(&mut notebook, &mut pending);
    notebook
}

/// Turn a notebook back into the file it came from.
///
/// The inverse of [`parse`] for everything a person writes. See the module note on the
/// one thing that is normalised.
pub fn render(notebook: &Notebook) -> String {
    let mut lines: Vec<String> = Vec::new();
    for segment in &notebook.segments {
        match segment {
            Segment::Prose { text } => lines.extend(text.split('\n').map(str::to_string)),
            Segment::Cell(cell) => {
                let info = cell_info(&cell.info);
                let fence = "`".repeat(fence_width(&cell.command));
                lines.push(format!("{fence}{info}"));
                lines.extend(cell.command.split('\n').map(str::to_string));
                lines.push(fence);
                for run in &cell.runs {
                    render_run(run, &mut lines);
                }
            }
        }
    }
    lines.join("\n")
}

/// The info string a cell is written with.
///
/// A cell whose info string has lost the marker — hand-edited, or built by a caller that
/// only had a command — gets it back. Writing it without would produce a file in which
/// the cell is an ordinary fenced block, so saving a notebook would delete its cells.
fn cell_info(info: &str) -> String {
    let info = info.trim();
    if info.split_whitespace().any(|t| t == CELL_MARKER) {
        return info.to_string();
    }
    if info.is_empty() {
        return DEFAULT_CELL_INFO.to_string();
    }
    format!("{info} {CELL_MARKER}")
}

fn render_run(run: &RunRef, out: &mut Vec<String>) {
    let mut body: Vec<String> = Vec::new();
    body.push(format!("block {}", run.block_id));
    if let Some(at) = &run.at {
        body.push(format!("at {at}"));
    }
    if let Some(exit) = run.exit_code {
        body.push(format!("exit {exit}"));
    }
    if let Some(status) = &run.status {
        body.push(format!("status {status}"));
    }
    body.extend(run.unrecognised.iter().cloned());
    // Last, because a command can be several lines and everything after this key belongs
    // to it. Any other order would need an escape for a command containing a line that
    // looks like a key, and an escape nobody can see in a diff is worse than an ordering.
    let mut command = run.command.split('\n');
    let first = command.next().unwrap_or_default();
    // The key alone where there is nothing after it, rather than a line with a trailing
    // space on it that every editor in the world would strip on the next save.
    body.push(if first.is_empty() {
        "command".to_string()
    } else {
        format!("command {first}")
    });
    body.extend(command.map(str::to_string));

    let fence = "`".repeat(fence_width(&body.join("\n")));
    out.push(format!("{fence}{RUN_MARKER}"));
    out.extend(body);
    out.push(fence);
}

/// Read the body of a `tervin-run` block.
///
/// `first_line` is where the body starts in the file, so a problem points at a line the
/// reader can open their editor to.
fn read_run(body: &[&str], first_line: usize) -> Result<RunRef, Problem> {
    let mut run = RunRef {
        block_id: String::new(),
        at: None,
        exit_code: None,
        status: None,
        command: String::new(),
        unrecognised: Vec::new(),
    };

    let mut i = 0;
    while let Some(line) = body.get(i) {
        i += 1;
        if line.trim().is_empty() {
            continue;
        }
        let (key, value) = match line.split_once(char::is_whitespace) {
            Some((key, rest)) => (key, rest.trim_start()),
            None => (*line, ""),
        };
        match key {
            "block" => run.block_id = value.trim().to_string(),
            "at" => run.at = non_empty(value),
            "status" => run.status = non_empty(value),
            "exit" => match value.trim().parse::<i32>() {
                Ok(code) => run.exit_code = Some(code),
                // Kept rather than corrected: a value that is not an exit code is
                // somebody's text, and the alternative is inventing a number.
                Err(_) => run.unrecognised.push((*line).to_string()),
            },
            "command" => {
                let mut command = vec![value.to_string()];
                command.extend(body.iter().skip(i).map(|l| (*l).to_string()));
                run.command = command.join("\n");
                i = body.len();
            }
            _ => run.unrecognised.push((*line).to_string()),
        }
    }

    if run.block_id.is_empty() {
        return Err(Problem {
            line: first_line,
            detail: "a tervin-run block records which Block a run produced, and this one \
                     has no `block` line. It is left as text."
                .to_string(),
        });
    }
    Ok(run)
}

/// Push whatever prose has accumulated, if any.
fn flush(notebook: &mut Notebook, pending: &mut Vec<&str>) {
    if pending.is_empty() {
        return;
    }
    notebook.segments.push(Segment::Prose {
        text: pending.join("\n"),
    });
    pending.clear();
}

fn non_empty(value: &str) -> Option<String> {
    let value = value.trim();
    (!value.is_empty()).then(|| value.to_string())
}

/// An opening fence line.
pub(crate) struct Fence {
    marker: char,
    width: usize,
    info: String,
}

/// Read a line as an opening fence, if it is one.
///
/// The same rules `ui/src/lib/markdown.ts` applies, deliberately: the notebook is read
/// here and rendered there, and two readings of what a fence is would eventually disagree
/// about which lines are a command.
pub(crate) fn open_fence(line: &str) -> Option<Fence> {
    let indent = line.len() - line.trim_start_matches(' ').len();
    if indent > 3 {
        return None;
    }
    let rest = line.get(indent..)?;
    let marker = rest.chars().next()?;
    if marker != '`' && marker != '~' {
        return None;
    }
    let width = rest.chars().take_while(|c| *c == marker).count();
    if width < 3 {
        return None;
    }
    let info = rest.get(width..)?.trim();
    // CommonMark: a backtick fence's info string may not contain a backtick, because
    // `` `a` `` at the start of a line is a code span rather than a fence.
    if marker == '`' && info.contains('`') {
        return None;
    }
    Some(Fence {
        marker,
        width,
        info: info.to_string(),
    })
}

/// Whether a line closes `fence`: the same character, at least as long, nothing after it.
pub(crate) fn closes(line: &str, fence: &Fence) -> bool {
    let indent = line.len() - line.trim_start_matches(' ').len();
    if indent > 3 {
        return false;
    }
    let Some(rest) = line.get(indent..) else {
        return false;
    };
    let width = rest.chars().take_while(|c| *c == fence.marker).count();
    width >= fence.width && rest.get(width..).is_some_and(|tail| tail.trim().is_empty())
}

/// Find where a fence that opened at `start` ends.
///
/// Returns the index one past the closing line, and whether there was one. An unclosed
/// fence runs to the end of the document, which is what markdown does with it.
fn scan_fence(lines: &[&str], start: usize, fence: &Fence) -> (usize, bool) {
    let mut i = start + 1;
    while let Some(line) = lines.get(i) {
        if closes(line, fence) {
            return (i + 1, true);
        }
        i += 1;
    }
    (lines.len(), false)
}

/// How many backticks a fence around `body` needs.
///
/// One more than the longest run of backticks that starts a line inside it, because that
/// is the only place a run of backticks can close a fence early. Without this, a cell
/// holding a markdown example would be written into a file that reads back as two
/// different things, and the command would be cut in half.
///
/// Public because the export in `tervin-app` fences command output, which arrives from a
/// shell and can hold anything at all. That document is not this format and must not
/// become it, but the rule about how wide a fence has to be is one rule, and a second
/// copy of it would eventually disagree in the case it exists for.
pub fn fence_width(body: &str) -> usize {
    let longest = body
        .lines()
        .map(|line| {
            line.trim_start_matches(' ')
                .chars()
                .take_while(|c| *c == '`')
                .count()
        })
        .max()
        .unwrap_or(0);
    longest.max(2) + 1
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A notebook with the three things a notebook has: prose, cells, and a record of
    /// having been run. Written the way a person would write it.
    const ONBOARDING: &str = "# Getting a database locally\n\
        \n\
        Everything here runs against the compose file in the repository root.\n\
        \n\
        ```sh tervin\n\
        docker compose up -d\n\
        ```\n\
        ```tervin-run\n\
        block blk_0192a\n\
        at 2026-08-12T09:30:00Z\n\
        exit 0\n\
        status succeeded\n\
        command docker compose up -d\n\
        ```\n\
        \n\
        Then load the schema. This one takes a minute.\n\
        \n\
        ```sh tervin\n\
        psql -f db/schema.sql\n\
        ```\n\
        ```tervin-run\n\
        block blk_0192b\n\
        at 2026-08-12T09:31:00Z\n\
        exit 1\n\
        status failed\n\
        command psql -f db/schema.sql\n\
        ```\n\
        \n\
        If that failed, the database was not up yet. Wait and try:\n\
        \n\
        ```sh tervin\n\
        psql -c 'select 1'\n\
        ```\n";

    #[test]
    fn prose_three_cells_and_two_run_references_survive_a_write_and_a_re_read() {
        // The claim the format exists to make. Everything a notebook holds has to come
        // back the same, or "reopened with prior output intact" is not implementable.
        let first = parse(ONBOARDING);
        assert!(first.problems.is_empty(), "{:?}", first.problems);
        assert_eq!(first.title().as_deref(), Some("Getting a database locally"));
        assert_eq!(first.cell_count(), 3);
        assert_eq!(first.run_count(), 2);

        let written = render(&first);
        assert_eq!(
            written, ONBOARDING,
            "a notebook read and written back is not the same file"
        );

        let second = parse(&written);
        assert_eq!(second, first, "the second reading differs from the first");

        // And the parts, named rather than asserted only as a whole: an equality check
        // between two wrong values passes.
        let commands: Vec<&str> = second.cells().map(|c| c.command.as_str()).collect();
        assert_eq!(
            commands,
            vec![
                "docker compose up -d",
                "psql -f db/schema.sql",
                "psql -c 'select 1'"
            ]
        );
        let first_cell = second.cell(0).expect("the first cell");
        assert_eq!(first_cell.runs.len(), 1);
        assert_eq!(first_cell.runs[0].block_id, "blk_0192a");
        assert_eq!(first_cell.runs[0].exit_code, Some(0));
        assert_eq!(first_cell.runs[0].status.as_deref(), Some("succeeded"));
        assert_eq!(
            first_cell.runs[0].at.as_deref(),
            Some("2026-08-12T09:30:00Z")
        );
        assert_eq!(first_cell.runs[0].command, "docker compose up -d");
        assert_eq!(
            second.cell(1).expect("the second cell").runs[0].exit_code,
            Some(1)
        );
        // The third cell has never been run, which is a different thing from a run whose
        // Block is gone and has to stay distinguishable.
        assert!(second.cell(2).expect("the third cell").runs.is_empty());
    }

    #[test]
    fn a_notebook_written_to_a_real_file_is_the_notebook_that_comes_back_out_of_it() {
        // The same claim as above, made where it has to hold: through the filesystem and
        // through `workspace_dir::discover`, which is how the product ever sees one. A
        // format that round-trips in memory and loses a cell to a byte cap, a file name
        // or a trailing newline has not round-tripped.
        let dir = tempfile::TempDir::new().expect("a temporary directory");
        let notebooks = dir.path().join(".tervin/notebooks");
        std::fs::create_dir_all(&notebooks).expect("create .tervin/notebooks");

        let authored = parse(ONBOARDING);
        std::fs::write(notebooks.join("onboarding.md"), render(&authored)).expect("write it");

        let found = crate::workspace_dir::discover(dir.path());
        let entry = found
            .of(crate::workspace_dir::Member::Notebook)
            .next()
            .expect("the notebook was not discovered");
        assert_eq!(entry.name, "Getting a database locally");
        let crate::workspace_dir::Document::Notebook(read) = &entry.document else {
            panic!("expected a notebook, got {:?}", entry.document);
        };
        assert_eq!(
            read, &authored,
            "the file is not the notebook that was written"
        );
        assert_eq!(read.cell_count(), 3);
        assert_eq!(read.run_count(), 2);
        // And the run references point at Blocks rather than carrying what they printed.
        assert_eq!(
            read.cell(1).expect("the second cell").runs[0].block_id,
            "blk_0192b"
        );
        assert_eq!(found.command_count(), 3);
    }

    #[test]
    fn prose_comes_back_exactly_as_it_was_typed() {
        // A notebook is committed. Opening one and saving it must not arrive in review as
        // a reformatting of somebody's paragraphs — trailing spaces, blank runs, an
        // indented list and a fenced example all included.
        let source = "Title\n=====\n\nA paragraph with two spaces at the end.  \n\n\n\
                      - a list\n  - nested\n\n> a quote\n\n    an indented code block\n\n\
                      ```js\nconsole.log('not a cell');\n```\n\nlast line, no newline";
        let notebook = parse(source);
        assert_eq!(render(&notebook), source);
        assert_eq!(notebook.cell_count(), 0, "nothing here is a command cell");
    }

    #[test]
    fn an_ordinary_fence_is_not_a_command_even_when_it_is_a_shell_one() {
        // The reason the marker exists. A repository's markdown is full of fences that
        // are examples, and a format where each of them was a button would turn every
        // README in the tree into a script.
        let notebook = parse("Never run this:\n\n```sh\nrm -rf /\n```\n");
        assert_eq!(notebook.cell_count(), 0);
        assert!(notebook.problems.is_empty());
        assert_eq!(
            render(&notebook),
            "Never run this:\n\n```sh\nrm -rf /\n```\n"
        );
    }

    #[test]
    fn a_cell_marker_anywhere_in_the_info_string_makes_a_cell() {
        for info in ["tervin", "sh tervin", "bash  tervin", "tervin sh"] {
            let notebook = parse(&format!("```{info}\necho hi\n```\n"));
            assert_eq!(notebook.cell_count(), 1, "`{info}` was not read as a cell");
            assert_eq!(notebook.cell(0).expect("the cell").command, "echo hi");
        }
        // And a word that merely starts with it is not the marker.
        assert_eq!(parse("```tervinesque\necho hi\n```\n").cell_count(), 0);
    }

    #[test]
    fn a_command_with_newlines_in_it_stays_one_cell() {
        // The same reading `workflow::parse` gives a multi-line Warp `command:`. A
        // splitter would turn a heredoc into two commands, neither of which is what the
        // author wrote.
        let source = "```sh tervin\nfor f in *.sql; do\n  psql -f \"$f\"\ndone\n```\n";
        let notebook = parse(source);
        assert_eq!(notebook.cell_count(), 1);
        assert_eq!(
            notebook.cell(0).expect("the cell").command,
            "for f in *.sql; do\n  psql -f \"$f\"\ndone"
        );
        assert_eq!(render(&notebook), source);
    }

    #[test]
    fn a_cell_whose_command_contains_a_fence_is_written_with_a_longer_one() {
        // `docs/RENDERING.md` in the testbed exists because this class of thing cannot be
        // seen against a document where it does not appear. A cell that printed a
        // markdown example would otherwise be written into a file that reads back cut in
        // half at the first line of backticks.
        let cell = Cell::new("cat <<'EOF'\n```sh\necho inside\n```\nEOF");
        let notebook = Notebook {
            segments: vec![Segment::Cell(cell.clone())],
            problems: Vec::new(),
        };
        let written = render(&notebook);
        assert!(written.starts_with("````sh tervin\n"), "{written}");

        let read = parse(&written);
        assert_eq!(read.cell_count(), 1);
        assert_eq!(read.cell(0).expect("the cell").command, cell.command);
    }

    #[test]
    fn a_run_reference_separated_by_a_blank_line_still_belongs_to_its_cell() {
        // Read tolerantly because a person may put the gap there; written in one form so
        // that two Tervins produce the same file. The normalisation is the only thing
        // this module changes about a document, and it is asserted rather than assumed.
        let spaced = "```sh tervin\nmake test\n```\n\n```tervin-run\nblock blk_1\nexit 0\ncommand make test\n```\n";
        let notebook = parse(spaced);
        assert!(notebook.problems.is_empty(), "{:?}", notebook.problems);
        assert_eq!(notebook.cell(0).expect("the cell").runs.len(), 1);
        assert_eq!(
            render(&notebook),
            "```sh tervin\nmake test\n```\n```tervin-run\nblock blk_1\nexit 0\ncommand make test\n```\n"
        );
    }

    #[test]
    fn a_run_reference_with_no_cell_above_it_is_left_as_text_and_reported() {
        // Attaching it to whichever cell came earlier would record a run against a
        // command that did not produce it, and dropping it would delete somebody's text
        // while saving their file.
        let source = "Some prose.\n\n```tervin-run\nblock blk_1\nexit 0\ncommand make test\n```\n";
        let notebook = parse(source);
        assert_eq!(notebook.run_count(), 0);
        assert_eq!(notebook.problems.len(), 1);
        assert_eq!(notebook.problems[0].line, 3);
        assert!(
            notebook.problems[0].detail.contains("directly above"),
            "{}",
            notebook.problems[0].detail
        );
        assert_eq!(render(&notebook), source, "the text was rewritten");
    }

    #[test]
    fn a_reference_with_no_block_line_is_left_as_text_rather_than_read_as_a_run() {
        // A reference whose whole purpose is an id it does not carry is not a reference.
        // Kept, because it is still what the file says.
        let source =
            "```sh tervin\nmake test\n```\n```tervin-run\nexit 0\ncommand make test\n```\n";
        let notebook = parse(source);
        assert_eq!(notebook.run_count(), 0);
        assert_eq!(notebook.problems.len(), 1);
        assert!(
            notebook.problems[0].detail.contains("`block` line"),
            "{}",
            notebook.problems[0].detail
        );
        assert_eq!(render(&notebook), source);
    }

    #[test]
    fn a_field_this_version_does_not_know_survives_being_opened_and_saved() {
        // A later version adding `duration_ms` must not have its files quietly stripped
        // by this one, which is the same argument `workflow::parse` makes about a
        // top-level key it does not act on.
        let source = "```sh tervin\nmake test\n```\n```tervin-run\nblock blk_1\nexit 0\nduration_ms 4210\ncommand make test\n```\n";
        let notebook = parse(source);
        let run = &notebook.cell(0).expect("the cell").runs[0];
        assert_eq!(run.unrecognised, vec!["duration_ms 4210".to_string()]);
        assert_eq!(render(&notebook), source);
    }

    #[test]
    fn an_exit_code_that_is_not_a_number_is_kept_rather_than_invented() {
        let notebook = parse(
            "```sh tervin\nmake test\n```\n```tervin-run\nblock blk_1\nexit maybe\ncommand make test\n```\n",
        );
        let run = &notebook.cell(0).expect("the cell").runs[0];
        assert_eq!(run.exit_code, None, "a number was made up");
        assert_eq!(run.unrecognised, vec!["exit maybe".to_string()]);
    }

    #[test]
    fn a_recorded_command_of_several_lines_comes_back_whole() {
        // `command` is the last key for exactly this: everything after it belongs to it,
        // so a multi-line command needs no escape and a diff still reads line by line.
        let source = "```sh tervin\nmake test\n```\n```tervin-run\nblock blk_1\nexit 0\ncommand git push -d origin spike\ngit branch -d spike\n```\n";
        let notebook = parse(source);
        let run = &notebook.cell(0).expect("the cell").runs[0];
        assert_eq!(run.command, "git push -d origin spike\ngit branch -d spike");
        assert_eq!(render(&notebook), source);
    }

    #[test]
    fn a_run_records_the_command_that_ran_rather_than_the_cell_as_it_reads_now() {
        // The cell has been edited since the run. A surface that showed the run beside
        // the cell's current text would be saying that text ran, which it did not — so
        // the reference carries its own command and the two can be compared.
        let notebook = parse(
            "```sh tervin\ncargo nextest run\n```\n```tervin-run\nblock blk_1\nexit 0\ncommand cargo test --workspace\n```\n",
        );
        let cell = notebook.cell(0).expect("the cell");
        assert_eq!(cell.command, "cargo nextest run");
        assert_eq!(cell.runs[0].command, "cargo test --workspace");
    }

    #[test]
    fn a_cell_always_renders_as_a_cell_whatever_its_info_string_says() {
        // A cell written without the marker would be an ordinary fenced block the next
        // time the file was read, so saving a notebook would silently delete its cells.
        for info in ["", "sh", "  ", "python"] {
            let notebook = Notebook {
                segments: vec![Segment::Cell(Cell {
                    info: info.to_string(),
                    command: "echo hi".to_string(),
                    runs: Vec::new(),
                })],
                problems: Vec::new(),
            };
            let written = render(&notebook);
            assert_eq!(
                parse(&written).cell_count(),
                1,
                "info {info:?} rendered as {written:?}, which is not a cell"
            );
        }
    }

    #[test]
    fn an_unclosed_cell_fence_is_left_as_text_and_says_which_line() {
        // Closing it for them would put a line in a committed file that its author did
        // not write, and offering the rest of the document as one command would be worse.
        let source = "Prose.\n\n```sh tervin\nmake test\nmore text that is not a command\n";
        let notebook = parse(source);
        assert_eq!(notebook.cell_count(), 0);
        assert_eq!(notebook.problems.len(), 1);
        assert_eq!(notebook.problems[0].line, 3);
        assert_eq!(render(&notebook), source);
    }

    #[test]
    fn a_document_whose_first_line_is_not_a_heading_has_no_title() {
        assert_eq!(parse("Just prose.\n").title(), None);
        assert_eq!(parse("## Second level\n").title(), None);
        // A heading below other prose is a section, not the document's name.
        assert_eq!(parse("Preamble.\n\n# Later\n").title(), None);
        // Leading blank lines are not "anything else".
        assert_eq!(parse("\n\n# Title\n").title().as_deref(), Some("Title"));
        // A document that opens with a command has no title rather than borrowing one
        // from a heading further down.
        assert_eq!(parse("```sh tervin\nls\n```\n\n# Later\n").title(), None);
    }

    #[test]
    fn recording_a_ninth_run_drops_the_oldest_rather_than_growing_the_file() {
        // The bound is about how much one more run may add to a committed document. What
        // it drops is a reference: the Blocks themselves stay in the history store.
        let mut cell = Cell::new("make test");
        for i in 0..(MAX_RUNS_PER_CELL + 3) {
            cell.runs.push(RunRef {
                block_id: format!("blk_{i}"),
                at: None,
                exit_code: Some(0),
                status: None,
                command: "make test".to_string(),
                unrecognised: Vec::new(),
            });
        }
        let mut notebook = Notebook {
            segments: vec![Segment::Cell(cell)],
            problems: Vec::new(),
        };
        assert_eq!(notebook.bound_runs(), 3);
        let kept: Vec<&str> = notebook
            .cell(0)
            .expect("the cell")
            .runs
            .iter()
            .map(|r| r.block_id.as_str())
            .collect();
        assert_eq!(kept.len(), MAX_RUNS_PER_CELL);
        assert_eq!(kept.first().copied(), Some("blk_3"), "the newest went");
        assert_eq!(kept.last().copied(), Some("blk_10"));
        // And reading a file that already holds more than the cap keeps all of them:
        // opening a document must not delete lines of it.
        let written = render(&notebook);
        assert_eq!(parse(&written).run_count(), MAX_RUNS_PER_CELL);
    }

    #[test]
    fn past_the_cell_cap_a_fence_is_left_as_text_rather_than_offered() {
        // Every cell is a command line consent to `.tervin/` has to cover, and a listing
        // nobody can reach the bottom of is not something anyone can consent to.
        let mut source = String::new();
        for i in 0..(MAX_CELLS + 2) {
            source.push_str(&format!("```sh tervin\necho {i}\n```\n"));
        }
        let notebook = parse(&source);
        assert_eq!(notebook.cell_count(), MAX_CELLS);
        assert_eq!(notebook.problems.len(), 2);
        assert!(
            notebook.problems[0].detail.contains(&MAX_CELLS.to_string()),
            "{}",
            notebook.problems[0].detail
        );
        // Left in the document rather than deleted from it.
        assert_eq!(render(&notebook), source);
    }

    #[test]
    fn a_notebook_holds_no_output_however_it_is_written() {
        // The decision this format is built around, asserted as a property of the file
        // rather than left in a comment: what a run wrote is in the Blocks store, and a
        // committed file gets an id instead. Output
        // routinely carries a token, an internal hostname and somebody's home directory.
        let mut notebook = parse(ONBOARDING);
        for cell in notebook.cells_mut() {
            for run in &mut cell.runs {
                run.status = Some("failed".to_string());
            }
        }
        let written = render(&notebook);
        for line in written.lines() {
            assert!(
                !line.starts_with("output"),
                "a field called output appeared: {line}"
            );
        }
        // Every line of a reference is one of the five things a reference is.
        let reference_lines: Vec<&str> = written
            .lines()
            .skip_while(|l| !l.starts_with("block "))
            .take(4)
            .collect();
        assert_eq!(
            reference_lines,
            vec![
                "block blk_0192a",
                "at 2026-08-12T09:30:00Z",
                "exit 0",
                "status failed",
            ]
        );
    }

    #[test]
    fn an_empty_document_is_a_notebook_with_nothing_in_it() {
        // A new notebook starts here, and refusing to read one would mean the first save
        // could never be read back.
        let notebook = parse("");
        assert_eq!(notebook.cell_count(), 0);
        assert!(notebook.problems.is_empty());
        assert_eq!(notebook.title(), None);
        assert_eq!(render(&notebook), "");
    }

    #[test]
    fn a_notebook_built_from_values_writes_the_file_a_person_would_have_typed() {
        // The authoring direction: a caller has prose and commands, not text. What it
        // gets back has to be a document somebody can read in a pull request.
        let notebook = Notebook {
            segments: vec![
                Segment::Prose {
                    text: "# Release checks\n\nRun these before tagging.\n".to_string(),
                },
                Segment::Cell(Cell::new("cargo fmt --check")),
                Segment::Cell(Cell::new("cargo test --workspace")),
            ],
            problems: Vec::new(),
        };
        assert_eq!(
            render(&notebook),
            "# Release checks\n\nRun these before tagging.\n\n\
             ```sh tervin\ncargo fmt --check\n```\n\
             ```sh tervin\ncargo test --workspace\n```"
        );
        let read = parse(&render(&notebook));
        assert_eq!(read.title().as_deref(), Some("Release checks"));
        assert_eq!(read.cell_count(), 2);
    }
}
