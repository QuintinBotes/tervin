//! Where a command is pointed, and what Tervin cannot tell about it.
//!
//! The question a person actually asks before approving something an agent wants to run
//! is not "how risky is this" — [`crate::classify`] already answers that, and a level on
//! its own does not tell you whether to say yes. It is **"is this pointed inside the
//! thing I gave the agent, or somewhere else?"** A `rm -rf node_modules` inside the
//! worktree an agent was handed is a different question from the same command two
//! directories up, and the risk classifier scores them identically because they are the
//! same command.
//!
//! ## What this is not
//!
//! **It is what the command *names*, never what it will touch.** `rm -rf build` names
//! one path and destroys every file beneath it. `find . -delete` names `.`. A glob is
//! expanded by the shell long after Tervin has stopped looking, and `$OUT` is expanded by
//! the shell too. Nothing here is a file count, and nothing here is a prediction — a
//! number like "17 files" would be a claim Tervin cannot support from a string, and
//! putting one under an Approve button is exactly the kind of false precision that makes
//! a person stop reading the rest.
//!
//! So the type has two halves and both are always shown: the paths that were placed, and
//! the [`Widening`]s — the named reasons the real reach is larger than the list. A
//! surface that renders the first without the second is showing a floor as though it
//! were a ceiling.
//!
//! ## Lexical, and it says so
//!
//! Paths are resolved against `cwd` by text: `.` and `..` are folded, and nothing is
//! asked of the filesystem. That is a deliberate limit rather than an unfinished one.
//! Asking the filesystem would mean `canonicalize`, which fails for a path that does not
//! exist yet — most of what a write names — so the answer would be missing for exactly
//! the cases a person most wants placed. It would also put a syscall per argument inside
//! the agent's blocking path.
//!
//! The cost is symlinks: a worktree reached through one is placed by the name it was
//! given rather than by where it lands. [`Widening::Symlinked`] is not offered, because
//! Tervin cannot detect that case without the filesystem it just declined to ask — what
//! covers it is that a path outside the worktree is reported as outside, which is the
//! direction that errs towards showing the person more rather than less.

use serde::{Deserialize, Serialize};

use crate::classify::{split_segments, Segment};

/// Where one named path lands, relative to what the agent was given.
///
/// Ordered least alarming to most, which is not decoration: [`BlastRadius::widest`]
/// reads this order to answer "what is the worst of these", and a surface sorting rows
/// by it puts the reason you would refuse at the top.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Reach {
    /// Inside the worktree this Thread was given. The ordinary case, and the quiet one.
    InsideWorktree,
    /// Inside the project, but outside the worktree the agent is confined to.
    ///
    /// Its own arm rather than folded into [`Reach::Elsewhere`], because a parallel
    /// Thread's worktree and a sibling checkout are the *specific* thing worktrees exist
    /// to keep apart. "Somewhere else" would be true and would lose the reason it
    /// matters.
    InsideProject,
    /// Under the user's home directory, and outside the project.
    InsideHome,
    /// Outside all of those, and not a system root.
    Elsewhere,
    /// `/`, or a directory directly beneath it that belongs to the operating system.
    SystemRoot,
}

impl Reach {
    /// The phrase a surface puts beside the path.
    ///
    /// Here rather than in the interface, for the reason the Deck and the menu bar extra
    /// share their state words: two surfaces naming one thing two ways is how a person
    /// ends up believing they are two things.
    pub fn label(self) -> &'static str {
        match self {
            Self::InsideWorktree => "in this worktree",
            Self::InsideProject => "in the project, outside this worktree",
            Self::InsideHome => "in your home directory",
            Self::Elsewhere => "outside the project",
            Self::SystemRoot => "in a system directory",
        }
    }
}

/// One path a command named, and where it landed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NamedPath {
    /// Exactly as it was written on the command line.
    ///
    /// Kept beside the resolved form rather than replaced by it, because the person is
    /// being asked about the line in front of them: a row showing only
    /// `/Users/x/p/../q` for something written as `../q` is answering a question nobody
    /// asked.
    pub text: String,
    /// The same path folded against `cwd`, lexically. See the module header.
    pub resolved: String,
    pub reach: Reach,
    /// True when the segment that named it also carried a flag that descends.
    ///
    /// `-r`, `-R` or `--recursive`, including inside a cluster like `-rf`. It is a
    /// property of the *path* rather than of the line because a compound line can
    /// recurse in one segment and not in another.
    pub recursive: bool,
}

/// A named reason the real reach is wider than the list of paths.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Widening {
    /// A segment could not be tokenised — unbalanced quotes, most often.
    ///
    /// First in the enum because it is the one that invalidates the rest: paths from the
    /// segments that *did* parse are still true, and the line as a whole is not
    /// something Tervin read.
    Unparsed,
    /// An argument contains a wildcard, which the shell expands after Tervin has looked.
    Glob { text: String },
    /// An argument contains a variable or a command substitution.
    ///
    /// `$HOME/x`, `${OUT}`, `$(cat list)` and backticks. What it expands to is the
    /// shell's business and may be anything at all, so a path built from one is reported
    /// here instead of being placed — placing it would mean placing the literal text,
    /// which is a location nothing will ever touch.
    Substitution { text: String },
    /// A path was named with a flag that descends into it, so the reach is the tree.
    Recursive { program: String },
}

impl Widening {
    /// The sentence a surface shows. One per variant, and never assembled from parts.
    pub fn sentence(&self) -> String {
        match self {
            Self::Unparsed => "Part of this line could not be read: quotes do not \
                               balance, so any path in it is not in the list below."
                .to_string(),
            Self::Glob { text } => format!(
                "`{text}` is expanded by the shell, so what it names is decided after \
                 Tervin has looked."
            ),
            Self::Substitution { text } => format!(
                "`{text}` is a substitution, so what it names is decided by the shell and \
                 could be anywhere."
            ),
            Self::Recursive { program } => format!(
                "`{program}` was given a recursive flag, so it reaches everything beneath \
                 the paths below, not only the paths themselves."
            ),
        }
    }
}

/// Where the action is standing, so a path can be placed against it.
///
/// Every field but `cwd` is optional, and each absence is a real state rather than a
/// gap to be filled in with a guess: a pane outside any repository has no project root,
/// a Thread that was not given a worktree of its own has no worktree root, and a process
/// with no `HOME` has no home directory. An absent field means the corresponding
/// [`Reach`] simply cannot be reported, which is the honest outcome — never that
/// everything falls into it.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Ground {
    pub cwd: String,
    /// The worktree this Thread is confined to, when it has one of its own.
    pub worktree_root: Option<String>,
    /// The repository or project root the action sits in.
    pub project_root: Option<String>,
    /// The user's home directory.
    pub home: Option<String>,
    /// The repository a Thread's own worktree was cut from, which a project's rules speak for
    /// (spec 006 US3): the worktree is that project's work, wherever it is checked out.
    pub repository: Option<String>,
    /// Another place whose denies and asks this action meets as well as its own, canonical where it
    /// exists. Its allows do not speak here, and no path is placed against it, so naming one can
    /// only hold more back (#922). Host state, not read from a stored or sent ground.
    #[serde(skip)]
    pub held_to: Option<std::path::PathBuf>,
    /// Where the asking agent keeps notes of its own, which [`crate::writes`] lets it write (#521):
    /// a folder, whose links are followed, and the path under it, whose links are not. Only the
    /// arbiter sets it, so it is not read from a stored or sent ground.
    #[serde(skip)]
    pub notes: Vec<(String, String)>,
}

/// What a command names, and what it does not say.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct BlastRadius {
    /// The paths the line named, in the order they were written.
    pub named: Vec<NamedPath>,
    /// Why the reach is wider than `named`. Empty is a real answer.
    pub widenings: Vec<Widening>,
}

impl BlastRadius {
    /// True when there is nothing to show.
    ///
    /// Both halves, because a line with no paths and no widenings is one Tervin has
    /// nothing to add about — `git status`, `npm test` — and a surface drawing an empty
    /// section for it is drawing furniture around a fact it does not have.
    pub fn is_empty(&self) -> bool {
        self.named.is_empty() && self.widenings.is_empty()
    }

    /// The furthest-out place this line named, if it named anywhere.
    ///
    /// `None` when nothing was placed, which is **not** the same as "nothing is at
    /// risk": a line made entirely of substitutions places nothing and may name the
    /// whole disk. A caller that reads this as a level must read [`Self::widenings`]
    /// beside it.
    pub fn widest(&self) -> Option<Reach> {
        self.named.iter().map(|p| p.reach).max()
    }

    /// Whether anything named landed outside the worktree the agent was given.
    ///
    /// The single question the approval sheet leads with. False when nothing was placed,
    /// for the reason [`Self::widest`] gives.
    pub fn leaves_the_worktree(&self) -> bool {
        self.named.iter().any(|p| p.reach > Reach::InsideWorktree)
    }
}

/// Directories directly beneath `/` that belong to the operating system.
///
/// Not an exhaustive list of everything that matters, and it does not need to be: `/`
/// itself is caught by the depth check in [`place`], and anything here that is missing
/// falls through to [`Reach::Elsewhere`], which is already outside the project and
/// already shown. A name wrongly on this list would be the costly direction — it would
/// call an ordinary directory a system one — which is why it holds only names that are
/// the operating system's on every Unix Tervin runs on.
const SYSTEM_ROOTS: [&str; 12] = [
    "bin", "sbin", "usr", "etc", "var", "lib", "opt", "boot", "dev", "proc", "sys", "System",
];

/// Characters that make an argument the shell's to expand rather than Tervin's to place.
const GLOB_CHARS: [char; 3] = ['*', '?', '['];

/// What `command` names, from where [`Ground`] says it is standing.
///
/// The one entry point. Segments come from [`split_segments`], which is the same
/// splitter the classifier uses — a second one here would let the risk level and the
/// blast radius disagree about how many commands are on the line.
pub fn blast_radius(command: &str, ground: &Ground) -> BlastRadius {
    let mut named: Vec<NamedPath> = Vec::new();
    let mut widenings: Vec<Widening> = Vec::new();

    for segment in split_segments(command) {
        if segment.unparsed {
            // Once, however many segments failed. The reader needs to know the line was
            // not fully read; a count of how often would be a number about Tervin's
            // parser rather than about their command.
            if !widenings.contains(&Widening::Unparsed) {
                widenings.push(Widening::Unparsed);
            }
            continue;
        }

        let recursive = descends(&segment);
        // Whether the segment named anything at all for that flag to descend into.
        // Tracked rather than inferred from `named`, because an operand Tervin could not
        // place — a glob, a substitution — is still something `-r` will descend into,
        // and a line whose only operand is `./out/*.log` is exactly as recursive as one
        // whose operand is `./out`.
        let mut has_operand = false;

        for arg in &segment.args {
            // Flags are not paths. `-rf` is not a file, and `--output=x` is deliberately
            // left alone too: splitting on `=` to find the `x` would be a second parser
            // for option syntax that differs per program, and getting it wrong means
            // naming a path the command never had.
            if arg.starts_with('-') {
                continue;
            }
            if let Some(widening) = unplaceable(arg) {
                has_operand = true;
                push_once(&mut widenings, widening);
                continue;
            }
            let Some(path) = path_shaped(arg) else {
                continue;
            };
            has_operand = true;
            let resolved = fold(&ground.cwd, ground.home.as_deref(), path);
            let reach = place(&resolved, ground);
            named.push(NamedPath {
                text: arg.clone(),
                resolved,
                reach,
                recursive,
            });
        }

        // After the arguments, so it is said once per segment however many paths that
        // segment named — and said at all for a segment whose only operand could not be
        // placed. A recursive flag with nothing to descend into is not worth a sentence.
        if recursive && has_operand {
            push_once(
                &mut widenings,
                Widening::Recursive {
                    program: segment.program.clone(),
                },
            );
        }
    }

    BlastRadius { named, widenings }
}

/// Add a widening unless the same one is already there.
///
/// Two globs on one line are two facts; two identical ones are one fact written twice.
fn push_once(widenings: &mut Vec<Widening>, widening: Widening) {
    if !widenings.contains(&widening) {
        widenings.push(widening);
    }
}

/// Whether this segment carries a flag that descends into a directory.
///
/// Clustered short options included, so `-rf`, `-fr` and `-r -f` all count. A long
/// `--recursive` is matched exactly rather than by prefix: `--recursive-submodules` is a
/// different flag on a different program and matching it here would be a guess.
fn descends(segment: &Segment) -> bool {
    segment.args.iter().any(|arg| {
        if arg == "--recursive" {
            return true;
        }
        if !arg.starts_with('-') || arg.starts_with("--") {
            return false;
        }
        arg.chars().skip(1).any(|c| c == 'r' || c == 'R')
    })
}

/// Why this argument cannot be placed, if it cannot be.
fn unplaceable(arg: &str) -> Option<Widening> {
    // A substitution first. `$(ls *.txt)` is both, and what makes it unplaceable is the
    // substitution — reporting the glob would point at the smaller of the two unknowns.
    if arg.contains('$') || arg.contains('`') {
        return Some(Widening::Substitution {
            text: arg.to_string(),
        });
    }
    if arg.contains(GLOB_CHARS) {
        return Some(Widening::Glob {
            text: arg.to_string(),
        });
    }
    None
}

/// The argument as a path, or `None` when it does not look like one.
///
/// **Deliberately narrow, and the narrowness is the honesty.** `origin` in `git push
/// origin` is not a path, `main` is not a path, and `install` in `npm install` is not a
/// path — a rule that treated every bare operand as a relative filename would put three
/// invented locations under an Approve button for the most ordinary commands there are,
/// and a person who sees one invented row stops believing the rest.
///
/// So a path is something written like one: rooted at `/` or `~`, or containing a
/// separator, or one of the two directory names that are always directories. The cost is
/// that `rm build` is not placed. That cost is paid knowingly: what makes a blast radius
/// worth reading is that a path *outside* the worktree is always shown, and every form
/// that reaches outside — `/`, `~`, `..`, or any nested path at all — is written with one
/// of these.
fn path_shaped(arg: &str) -> Option<&str> {
    if arg.is_empty() {
        return None;
    }
    if arg == "." || arg == ".." {
        return Some(arg);
    }
    if arg.starts_with('/') || arg.starts_with('~') || arg.contains('/') {
        return Some(arg);
    }
    None
}

/// `path` folded against `cwd`, by text alone. See the module header on why not by disk.
///
/// `home` expands a leading `~`, and its absence leaves the `~` in place rather than
/// guessing — a process with no `HOME` genuinely does not know where that points, and a
/// path that stays unresolved is placed as [`Reach::Elsewhere`], which shows the reader
/// more rather than less.
pub(crate) fn fold(cwd: &str, home: Option<&str>, path: &str) -> String {
    // `~` on its own and `~/…`, but never `~other`: that is another user's home, and
    // resolving it would mean asking the system who they are.
    let joined = if path == "~" || path.starts_with("~/") {
        match home {
            Some(home) => format!("{}{}", home.trim_end_matches('/'), &path[1..]),
            None => path.to_string(),
        }
    } else if path.starts_with('/') {
        path.to_string()
    } else {
        format!("{}/{path}", cwd.trim_end_matches('/'))
    };

    if !joined.starts_with('/') {
        return joined;
    }

    let mut parts: Vec<&str> = Vec::new();
    for part in joined.split('/') {
        match part {
            "" | "." => {}
            ".." => {
                // Popping past the root leaves the root, which is what a kernel does
                // too: `/..` is `/`.
                parts.pop();
            }
            other => parts.push(other),
        }
    }
    format!("/{}", parts.join("/"))
}

/// Where a resolved path lands.
///
/// Order matters and is not alphabetical: worktree before project before home, because
/// each is normally inside the next and the first match is the most specific true thing
/// to say.
pub(crate) fn place(resolved: &str, ground: &Ground) -> Reach {
    if let Some(worktree) = &ground.worktree_root {
        if under(resolved, worktree) {
            return Reach::InsideWorktree;
        }
    }
    if let Some(project) = &ground.project_root {
        if under(resolved, project) {
            return Reach::InsideProject;
        }
    }
    if is_system_root(resolved) {
        return Reach::SystemRoot;
    }
    if let Some(home) = &ground.home {
        if under(resolved, home) {
            return Reach::InsideHome;
        }
    }
    Reach::Elsewhere
}

/// Whether `path` is `root` or sits beneath it.
///
/// The separator check is the whole of this function's care: `/a/bc` is not under `/a/b`,
/// and a bare `starts_with` says it is — which would place a sibling worktree inside the
/// one the agent was given and hide the exact crossing this module exists to show.
fn under(path: &str, root: &str) -> bool {
    let root = root.trim_end_matches('/');
    if root.is_empty() {
        // `/` as a root would make everything "inside" it, which is true and useless.
        return false;
    }
    path == root || path.starts_with(&format!("{root}/"))
}

/// Whether a resolved path is the filesystem root or an operating system directory.
fn is_system_root(resolved: &str) -> bool {
    if resolved == "/" {
        return true;
    }
    let Some(rest) = resolved.strip_prefix('/') else {
        // Unresolved — a `~` that stayed a `~`. Not a system root, and `place` will
        // report it as elsewhere, which is the direction that shows the person more.
        return false;
    };
    let mut parts = rest.split('/');
    let Some(first) = parts.next() else {
        return false;
    };
    SYSTEM_ROOTS.contains(&first)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A Thread given its own worktree inside a project, with a home above both.
    fn ground() -> Ground {
        Ground {
            cwd: "/Users/dev/proj/.tervin-worktrees/thr1".to_string(),
            worktree_root: Some("/Users/dev/proj/.tervin-worktrees/thr1".to_string()),
            project_root: Some("/Users/dev/proj".to_string()),
            home: Some("/Users/dev".to_string()),
            ..Default::default()
        }
    }

    fn reaches(command: &str) -> Vec<Reach> {
        blast_radius(command, &ground())
            .named
            .iter()
            .map(|p| p.reach)
            .collect()
    }

    #[test]
    fn a_path_inside_the_worktree_the_agent_was_given_is_the_quiet_case() {
        assert_eq!(reaches("rm -rf ./build/out"), vec![Reach::InsideWorktree]);
    }

    #[test]
    fn a_path_that_climbs_out_of_the_worktree_is_reported_as_out_of_it() {
        // The bug this whole module exists for. `../thr2/src` is one character different
        // from a path inside the worktree, classifies identically, and is another
        // agent's checkout.
        assert_eq!(reaches("rm -rf ../thr2/src"), vec![Reach::InsideProject]);
    }

    #[test]
    fn a_sibling_directory_sharing_a_prefix_is_not_inside_the_worktree() {
        // `/…/thr1` and `/…/thr10` share every character of the shorter one. A
        // `starts_with` with no separator check places the second inside the first,
        // which hides the exact crossing this module reports.
        let ground = Ground {
            worktree_root: Some("/Users/dev/proj/wt/thr1".to_string()),
            cwd: "/Users/dev/proj/wt/thr1".to_string(),
            ..ground()
        };
        let radius = blast_radius("rm -rf /Users/dev/proj/wt/thr10", &ground);
        assert_eq!(radius.named[0].reach, Reach::InsideProject);
    }

    #[test]
    fn the_project_root_itself_is_inside_the_project_and_not_beyond_it() {
        assert_eq!(
            reaches("rm -rf /Users/dev/proj"),
            vec![Reach::InsideProject]
        );
    }

    #[test]
    fn a_path_in_the_home_directory_outside_the_project_says_so() {
        assert_eq!(reaches("rm -rf ~/../dev/notes"), vec![Reach::InsideHome]);
    }

    #[test]
    fn a_system_directory_is_named_as_one_rather_than_as_somewhere_else() {
        assert_eq!(reaches("rm -rf /usr/local/lib"), vec![Reach::SystemRoot]);
        assert_eq!(reaches("rm -rf /"), vec![Reach::SystemRoot]);
    }

    #[test]
    fn climbing_above_the_root_stops_at_the_root_rather_than_going_negative() {
        // `/..` is `/` to a kernel. A fold that popped an empty stack and then joined
        // would produce something that places nowhere.
        let radius = blast_radius("rm -rf /../../..", &ground());
        assert_eq!(radius.named[0].resolved, "/");
        assert_eq!(radius.named[0].reach, Reach::SystemRoot);
    }

    #[test]
    fn a_flag_is_never_read_as_a_path() {
        // `-rf` under a rule that treats every operand as a filename becomes a file
        // called `-rf`, and the person is shown a path their command never had.
        let radius = blast_radius("rm -rf --force ./x", &ground());
        assert_eq!(radius.named.len(), 1);
        assert_eq!(radius.named[0].text, "./x");
    }

    #[test]
    fn an_ordinary_command_with_no_paths_in_it_says_nothing_at_all() {
        // The most common line there is. A module that invented a row for `origin` and
        // `main` would put two locations that do not exist under every Approve button,
        // and one invented row costs the reader their belief in the rest.
        let radius = blast_radius("git push origin main", &ground());
        assert!(radius.is_empty(), "{radius:?}");
    }

    #[test]
    fn a_glob_is_reported_as_the_shells_to_expand_rather_than_placed() {
        let radius = blast_radius("rm -rf ./out/*.log", &ground());
        assert!(radius.named.is_empty(), "a glob must not be placed");
        assert!(matches!(
            radius.widenings.as_slice(),
            [Widening::Recursive { .. }, Widening::Glob { .. }]
                | [Widening::Glob { .. }, Widening::Recursive { .. }]
        ));
    }

    #[test]
    fn a_substitution_is_reported_as_a_substitution_and_not_as_the_glob_inside_it() {
        // `$(ls *.txt)` is both. What makes it unplaceable is the substitution, and
        // naming the glob would point the reader at the smaller of the two unknowns.
        let radius = blast_radius("rm -rf $HOME/cache", &ground());
        assert!(radius.named.is_empty());
        assert!(
            radius
                .widenings
                .iter()
                .any(|w| matches!(w, Widening::Substitution { .. })),
            "{:?}",
            radius.widenings
        );
    }

    #[test]
    fn a_recursive_flag_is_stated_because_the_paths_alone_understate_the_reach() {
        // `rm -rf build` names one path and destroys every file under it. A list of one
        // row with nothing beside it reads as one file.
        let radius = blast_radius("rm -rf ./build", &ground());
        assert!(radius.named[0].recursive);
        assert!(radius
            .widenings
            .iter()
            .any(|w| matches!(w, Widening::Recursive { program } if program == "rm")));
    }

    #[test]
    fn a_recursive_flag_in_one_segment_does_not_follow_into_the_next() {
        // Each segment is its own command. `cp -r a b && rm c` must not report `c` as
        // recursive, which would overstate what the second command does.
        let radius = blast_radius("cp -r ./a ./b && rm ./c", &ground());
        let c = radius
            .named
            .iter()
            .find(|p| p.text == "./c")
            .expect("the second segment's path");
        assert!(!c.recursive);
    }

    #[test]
    fn a_line_that_could_not_be_read_says_so_once_and_keeps_what_it_did_read() {
        // Both halves. Dropping the paths that parsed would hide real crossings; not
        // saying the line was unreadable would present a floor as a ceiling.
        let radius = blast_radius("rm -rf /etc/x && echo \"unbalanced", &ground());
        assert!(radius.widenings.contains(&Widening::Unparsed));
        assert_eq!(
            radius
                .widenings
                .iter()
                .filter(|w| **w == Widening::Unparsed)
                .count(),
            1
        );
        assert!(radius.named.iter().any(|p| p.reach == Reach::SystemRoot));
    }

    #[test]
    fn every_reach_has_a_phrase_and_none_of_them_is_a_verdict() {
        // The label goes next to a path in a sentence a person reads while deciding. A
        // word like "dangerous" there would be the risk level's job done twice, and
        // worse.
        for reach in [
            Reach::InsideWorktree,
            Reach::InsideProject,
            Reach::InsideHome,
            Reach::Elsewhere,
            Reach::SystemRoot,
        ] {
            let label = reach.label();
            assert!(!label.is_empty());
            for verdict in ["danger", "unsafe", "risky", "bad", "warning", "critical"] {
                assert!(
                    !label.to_ascii_lowercase().contains(verdict),
                    "a reach says where something is, not what to think of it: {label}"
                );
            }
        }
    }

    #[test]
    fn the_widest_reach_is_the_worst_one_named_and_nothing_when_none_was() {
        let radius = blast_radius("rm ./a /etc/b ../c", &ground());
        assert_eq!(radius.widest(), Some(Reach::SystemRoot));
        assert!(radius.leaves_the_worktree());

        let quiet = blast_radius("cat ./README.md", &ground());
        assert_eq!(quiet.widest(), Some(Reach::InsideWorktree));
        assert!(!quiet.leaves_the_worktree());

        // Nothing placed is not "nothing at risk" — see the doc on `widest`.
        let unknown = blast_radius("rm -rf $TARGET", &ground());
        assert_eq!(unknown.widest(), None);
        assert!(!unknown.leaves_the_worktree());
        assert!(
            !unknown.is_empty(),
            "the substitution is still worth saying"
        );
    }

    #[test]
    fn without_a_worktree_nothing_is_reported_as_inside_one() {
        // A Thread that was not given a worktree of its own. The absence must not make
        // everything land in the quiet arm, and it must not make everything land in the
        // loud one either.
        let ground = Ground {
            worktree_root: None,
            ..ground()
        };
        let radius = blast_radius("rm -rf /Users/dev/proj/src", &ground);
        assert_eq!(radius.named[0].reach, Reach::InsideProject);
        assert!(radius.leaves_the_worktree());
    }

    #[test]
    fn with_no_ground_at_all_a_path_still_places_somewhere_truthful() {
        // Every optional field absent — a pane outside any repository, in a process with
        // no HOME. Nothing may claim to be inside a worktree, a project or a home that
        // was never named.
        let radius = blast_radius("rm -rf /tmp/x", &Ground::default());
        assert_eq!(radius.named[0].reach, Reach::Elsewhere);
    }
}
