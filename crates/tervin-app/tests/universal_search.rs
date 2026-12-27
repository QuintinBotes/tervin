//! One query across every store Tervin keeps, against the real stores.
//!
//! Nothing is stubbed. Blocks and agent events are written into a real SQLite database
//! and read back through the same FTS5 query History runs; every repository is one
//! `git init` with real commits, read by running real `git log`; the file source is a
//! real walk of a real directory on disk. The only thing constructed by hand is the
//! request.
//!
//! The claims, in the order the slice makes them:
//!
//! - one query comes back with Blocks, prompts, files and commits, each labelled by
//!   which store it came from;
//! - a reasoning passage is still not searchable — the exclusion `block-engine` makes
//!   at indexing time is re-asserted from the fan-out, because a fan-out is exactly
//!   where somebody widens a query to "find more" and undoes it;
//! - outside a repository the commits source is unavailable **with a sentence**, not
//!   empty, because "this is not a repository" and "no commit says that" are answers a
//!   person acts on differently;
//! - a commit answers to the first characters of its sha as well as to its subject,
//!   which is the half `git log --grep` cannot do;
//! - nothing claims a session source. The schema has no session record, and the report
//!   says so rather than reporting zero matches against a table that is not there;
//! - the least selective query possible still gets an answer out of every source at a
//!   corpus the size of a year's work, and **what that costs is printed** rather than
//!   asserted against a threshold, for the reason written above the constants at the
//!   foot of this file.

use block_engine::{Block, BlockStatus, Store};
use file_index::FileIndex;
use git_service::GitService;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tervin_app::commands::{
    search_everything, SearchFilters, SearchHit, SearchRequest, SearchResults, SearchSource,
};
use tervin_core::{AgentIdentity, EventPayload, PaneId, SessionId, TervinEvent, ThreadId, Tier};

/// A real git repository that deletes itself.
struct Repo {
    dir: tempfile::TempDir,
}

impl Repo {
    fn new() -> Self {
        let repo = Self {
            dir: tempfile::tempdir().expect("no temporary directory"),
        };
        repo.git(&["init", "--initial-branch=main"]);
        // Repository-local, so nothing the contributor owns is read or written.
        repo.git(&["config", "user.email", "test@tervin.local"]);
        repo.git(&["config", "user.name", "Tervin Test"]);
        repo.git(&["config", "commit.gpgsign", "false"]);
        repo
    }

    /// The repository root, canonicalised.
    ///
    /// On macOS a temporary directory is handed out under `/var`, which is a symlink to
    /// `/private/var`. git answers with the resolved form, so a test comparing against
    /// the unresolved one compares two spellings of the same directory.
    fn path(&self) -> PathBuf {
        self.dir
            .path()
            .canonicalize()
            .unwrap_or_else(|_| self.dir.path().to_path_buf())
    }

    /// Write a file and commit it, answering with the full sha.
    fn commit(&self, name: &str, content: &str, message: &str) -> String {
        let path = self.path().join(name);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("could not create a directory");
        }
        std::fs::write(&path, content).expect("could not write a file");
        self.git(&["add", "."]);
        self.git(&["commit", "-m", message]);
        self.git(&["rev-parse", "HEAD"]).trim().to_string()
    }

    /// Build `count` real commits in one `git fast-import`.
    ///
    /// Real objects written by real git, which is what matters: the measurement below
    /// reads them back with the same `git log` the product runs. A loop of `git commit`
    /// would produce the same history and cost a subprocess each — around eight seconds
    /// for five hundred — and the history is the fixture here rather than the thing under
    /// test, so paying for it twice buys nothing.
    fn fast_import(&self, count: usize) {
        let mut stream = String::new();
        for i in 0..count {
            let content = format!("// revision {i}\npub fn step_{i}() {{}}\n");
            let subject = COMMIT_SUBJECTS[i % COMMIT_SUBJECTS.len()];
            let message = format!("{subject} ({i})");
            stream.push_str("commit refs/heads/main\n");
            stream.push_str("committer Tervin Test <test@tervin.local> ");
            // Distinct, increasing, and in the past. A history where every commit shares
            // one second would make the date filter's own tests meaningless if they ever
            // reached for this fixture.
            stream.push_str(&format!("{} +0000\n", 1_700_000_000 + i as u64 * 600));
            stream.push_str(&format!("data {}\n{message}\n", message.len()));
            stream.push_str(&format!(
                "M 100644 inline src/step_{}.rs\ndata {}\n{content}\n",
                i % 200,
                content.len()
            ));
        }

        let path = self.dir.path().join("import.stream");
        std::fs::write(&path, stream).expect("could not write the import stream");
        let file = std::fs::File::open(&path).expect("could not read the import stream back");
        let out = Command::new("git")
            .current_dir(self.dir.path())
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(["fast-import", "--quiet"])
            .stdin(std::process::Stdio::from(file))
            .output()
            .expect("git fast-import did not run");
        assert!(out.status.success(), "git fast-import failed: {out:?}");
        std::fs::remove_file(&path).expect("could not remove the import stream");
    }

    fn git(&self, args: &[&str]) -> String {
        let out = Command::new("git")
            .current_dir(self.dir.path())
            // The contributor's own git configuration is not part of any claim here.
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_CONFIG_SYSTEM", "/dev/null")
            .args(args)
            .output()
            .expect("git did not run");
        assert!(out.status.success(), "git {args:?} failed: {out:?}");
        String::from_utf8_lossy(&out.stdout).into_owned()
    }
}

/// Commit subjects shaped like a repository somebody works in.
///
/// Every one of them contains an `s`, which is the point: the query being measured is
/// the least selective one there is, and a fixture that failed to match it would time a
/// filter rejecting five hundred commits rather than a search finding them.
const COMMIT_SUBJECTS: &[&str] = &[
    "Stop the scanner from splitting a marker across two reads",
    "Teach the parser about trailing commas",
    "Cap the session list so a long day still opens",
    "Rename the widget registry",
    "Keep the prompt hook out of a nested shell",
];

/// A finished Block, with output that is searched exactly like its command line.
fn block(command: &str, output: &str) -> Block {
    let mut b = Block::new(PaneId::new(), SessionId::new(), command, "/proj", "local");
    b.status = BlockStatus::Succeeded;
    b.output.inline = output.as_bytes().to_vec();
    b.output.total_bytes = output.len() as u64;
    b
}

/// Something the user typed at an agent.
fn prompted(thread: &ThreadId, text: &str) -> TervinEvent {
    event(
        thread,
        EventPayload::UserPrompted {
            text: text.to_string(),
            attached: None,
        },
    )
}

/// Something an agent said back. `is_reasoning` is the whole point of these tests.
fn replied(thread: &ThreadId, text: &str, is_reasoning: bool) -> TervinEvent {
    event(
        thread,
        EventPayload::AgentMessage {
            text: text.to_string(),
            is_reasoning,
            parent_tool_use_id: None,
        },
    )
}

fn event(thread: &ThreadId, payload: EventPayload) -> TervinEvent {
    let mut e = TervinEvent::new(
        AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
        "said something",
        payload,
    );
    e.thread_id = Some(thread.clone());
    e
}

/// A real walk of a real directory, which is what the command hands the fan-out.
fn indexed(root: &Path) -> Arc<file_index::Snapshot> {
    FileIndex::new().rebuild(root)
}

fn ask(store: &Store, root: &Path, files: &file_index::Snapshot, query: &str) -> SearchResults {
    ask_with(store, root, files, query, SearchFilters::default())
}

/// The same question, narrowed. Every filter arrives here as the interface sends it.
fn ask_with(
    store: &Store,
    root: &Path,
    files: &file_index::Snapshot,
    query: &str,
    filters: SearchFilters,
) -> SearchResults {
    search_everything(
        store,
        &GitService::new(),
        files,
        root,
        &SearchRequest {
            query: query.to_string(),
            limit: 10,
            filters,
        },
    )
}

fn blocks(results: &SearchResults) -> Vec<&block_engine::BlockSummary> {
    results
        .hits
        .iter()
        .filter_map(|h| match h {
            SearchHit::Block { block } => Some(block.as_ref()),
            _ => None,
        })
        .collect()
}

fn prompts(results: &SearchResults) -> Vec<&block_engine::PromptHit> {
    results
        .hits
        .iter()
        .filter_map(|h| match h {
            SearchHit::Prompt { prompt } => Some(prompt),
            _ => None,
        })
        .collect()
}

fn files_found(results: &SearchResults) -> Vec<&file_index::Completion> {
    results
        .hits
        .iter()
        .filter_map(|h| match h {
            SearchHit::File { file } => Some(file),
            _ => None,
        })
        .collect()
}

fn commits(results: &SearchResults) -> Vec<&git_service::Commit> {
    results
        .hits
        .iter()
        .filter_map(|h| match h {
            SearchHit::Commit { commit } => Some(commit),
            _ => None,
        })
        .collect()
}

/// The report for one source, which every source has whether or not it found anything.
fn report(results: &SearchResults, source: SearchSource) -> &tervin_app::commands::SourceReport {
    results
        .source(source)
        .unwrap_or_else(|| panic!("no report for {source:?} in {:?}", results.sources))
}

#[test]
fn one_query_returns_blocks_prompts_files_and_commits_each_labelled_by_kind() {
    let repo = Repo::new();
    repo.commit(
        "src/parser.rs",
        "fn parse() {}\n",
        "Teach the parser about trailing commas",
    );
    let store = Store::open_in_memory().expect("no store");

    // The Block matches through its *output*, not its command line. That is the spec's
    // "commands", "output" and "errors" being three columns of one index rather than
    // three sources: `blocks_fts` holds all of them, and a fan-out arm per column would
    // return this one Block three times and call it three findings.
    store
        .upsert_block(&block(
            "cargo test --lib",
            "test parser::trailing_comma ... FAILED\n",
        ))
        .expect("no block");

    let thread = ThreadId::new();
    store
        .append_event(
            &prompted(&thread, "why does the parser drop a trailing comma"),
            None,
        )
        .expect("no event");

    let files = indexed(&repo.path());
    let results = ask(&store, &repo.path(), &files, "parser");

    let blocks = blocks(&results);
    assert_eq!(blocks.len(), 1, "{results:?}");
    assert_eq!(
        blocks[0].command, "cargo test --lib",
        "found through what it printed, which is the column the command line is not in"
    );

    let prompts = prompts(&results);
    assert_eq!(prompts.len(), 1, "{results:?}");
    assert_eq!(prompts[0].kind, "user.prompted");

    let paths: Vec<&str> = files_found(&results)
        .iter()
        .map(|f| f.path.as_str())
        .collect();
    assert!(
        paths.contains(&"src/parser.rs"),
        "the walked index did not answer: {paths:?}"
    );

    let commits = commits(&results);
    assert_eq!(commits.len(), 1, "{results:?}");
    assert_eq!(commits[0].subject, "Teach the parser about trailing commas");
    assert!(
        commits[0].external,
        "a commit with no Tervin trailer is somebody else's, and the fan-out reads the \
         log the same way Review does"
    );

    // And every source accounted for itself, so a section with nothing in it can say
    // which of the two reasons it is empty for.
    for source in [
        SearchSource::Blocks,
        SearchSource::Prompts,
        SearchSource::Files,
        SearchSource::Commits,
    ] {
        let report = report(&results, source);
        assert_eq!(report.unavailable, None, "{source:?} could not answer");
        assert!(report.matches > 0, "{source:?} contributed nothing");
    }
}

#[test]
fn a_reasoning_passage_is_never_returned_by_universal_search() {
    // The exclusion lives in `block_engine::store::searchable_text` and is tested there.
    // It is asserted again from this layer because this is the layer that would undo it:
    // a fan-out is where "search everything" gets taken literally and a query is widened
    // to the `events` table, at which point a predecessor's thinking starts coming back
    // as though it were something somebody wrote down on purpose.
    let repo = Repo::new();
    repo.commit("src/lib.rs", "fn main() {}\n", "first");
    let store = Store::open_in_memory().expect("no store");
    let thread = ThreadId::new();

    store
        .append_event(
            &replied(
                &thread,
                "My hypothesis is that the tokeniser eats the trailing comma.",
                true,
            ),
            None,
        )
        .expect("no event");
    store
        .append_event(
            &replied(
                &thread,
                "I checked the tokeniser and it handles a trailing comma.",
                false,
            ),
            None,
        )
        .expect("no event");

    let files = indexed(&repo.path());

    // The word that appears only in the reasoning passage.
    let hidden = ask(&store, &repo.path(), &files, "hypothesis");
    assert!(
        hidden.hits.is_empty(),
        "a reasoning passage came back: {:?}",
        hidden.hits
    );
    // And the source was asked and answered — "excluded" is not the same fact as "the
    // store could not be read", and an assertion that accepted either would pass on a
    // database that had failed to open.
    let prompts_report = report(&hidden, SearchSource::Prompts);
    assert_eq!(prompts_report.unavailable, None);
    assert_eq!(prompts_report.matches, 0);

    // The word both messages share: exactly one of them is searchable.
    let found = ask(&store, &repo.path(), &files, "tokeniser");
    let hits = prompts(&found);
    assert_eq!(hits.len(), 1, "{hits:?}");
    assert_eq!(
        hits[0].text,
        "I checked the tokeniser and it handles a trailing comma."
    );
    assert_eq!(hits[0].kind, "agent.message");
}

#[test]
fn a_project_index_that_was_cut_short_says_so_beside_its_matches() {
    // The distinction `partial` exists for. A limit on *results* is not a limit on what
    // was looked at: FTS5 and the fuzzy matcher consider every row and hand back the best
    // few. A walk that hit `MAX_ENTRIES` or the time budget genuinely never saw some of
    // the tree, so "no match" from it is not evidence the file is absent.
    //
    // The snapshot is built here rather than walked, because the alternative is putting
    // 200,000 files on disk to set one boolean. What the walk does with a tree that large
    // is `file-index`'s own claim and tested there; what is asserted here is that the
    // fan-out carries the fact out instead of dropping it.
    let repo = Repo::new();
    repo.commit("src/lib.rs", "fn main() {}\n", "first");
    let store = Store::open_in_memory().expect("no store");
    let cut_short = file_index::Snapshot {
        root: repo.path(),
        entries: vec![file_index::Entry {
            path: "src/parser.rs".to_string(),
            is_dir: false,
            spelled_as_on_disk: true,
        }],
        truncated: true,
        duration_ms: 0,
    };

    let results = ask(&store, &repo.path(), &cut_short, "parser");

    let files_report = report(&results, SearchSource::Files);
    assert_eq!(files_report.matches, 1, "the index still answered");
    assert_eq!(files_report.unavailable, None, "it was readable");
    let partial = files_report
        .partial
        .as_deref()
        .unwrap_or_else(|| panic!("a truncated index reported no limit: {files_report:?}"));
    assert!(
        partial.contains("not searched"),
        "the note does not say what is missing: {partial}"
    );

    // And a complete walk of the same repository carries no such note, so the field
    // means something rather than being present on every answer.
    let whole = ask(&store, &repo.path(), &indexed(&repo.path()), "lib");
    assert_eq!(report(&whole, SearchSource::Files).partial, None);
}

#[test]
fn outside_a_git_repository_commits_are_unavailable_with_a_reason_rather_than_empty() {
    let plain = tempfile::tempdir().expect("no temporary directory");
    let root = plain
        .path()
        .canonicalize()
        .unwrap_or_else(|_| plain.path().to_path_buf());
    // The claim only means anything if the directory really is outside a repository;
    // a temporary directory inside a checkout would make the assertion below vacuous.
    assert!(
        GitService::new().repo_root(&root).is_none(),
        "{} is inside a git repository, so this test proves nothing",
        root.display()
    );

    let store = Store::open_in_memory().expect("no store");
    store
        .upsert_block(&block("cargo build", "Compiling parser v0.1.0\n"))
        .expect("no block");
    let files = indexed(&root);

    let results = ask(&store, &root, &files, "parser");

    let commits_report = report(&results, SearchSource::Commits);
    let why = commits_report
        .unavailable
        .as_deref()
        .unwrap_or_else(|| panic!("commits reported no reason: {commits_report:?}"));
    assert!(
        why.contains("not a git repository"),
        "the reason does not say what is wrong: {why}"
    );
    assert!(
        why.contains(&root.display().to_string()),
        "the reason does not name the directory it is about: {why}"
    );
    assert_eq!(commits_report.matches, 0);
    assert!(
        commits(&results).is_empty(),
        "a source that could not answer contributed hits"
    );

    // The rest of the fan-out is unaffected: one source having nothing to say is not an
    // outage of the search.
    assert_eq!(blocks(&results).len(), 1, "{results:?}");
    assert_eq!(report(&results, SearchSource::Blocks).unavailable, None);
}

#[test]
fn a_commit_is_found_by_a_short_sha_prefix_as_well_as_by_its_subject() {
    // This is why the commit source filters in Rust rather than calling `git log
    // --grep`: `--grep` searches the message, so it can find "widget" and can never
    // find `a1b2c3d`. Typing the first characters of a sha is how somebody finds the
    // commit already printed in front of them.
    let repo = Repo::new();
    repo.commit("src/lib.rs", "fn main() {}\n", "first");
    let sha = repo.commit(
        "src/widget.rs",
        "struct Widget;\n",
        "Rename the widget registry",
    );
    let store = Store::open_in_memory().expect("no store");
    let files = indexed(&repo.path());

    let by_subject = commits(&ask(&store, &repo.path(), &files, "widget"))
        .iter()
        .map(|c| c.sha.clone())
        .collect::<Vec<_>>();
    assert_eq!(by_subject, vec![sha.clone()], "found by subject");

    // Seven characters, which is what `git log --oneline` prints and therefore what a
    // person has to hand. Four is the shortest the fan-out treats as a sha at all.
    let prefix = &sha[..7];
    let by_prefix = commits(&ask(&store, &repo.path(), &files, prefix))
        .iter()
        .map(|c| c.sha.clone())
        .collect::<Vec<_>>();
    assert_eq!(by_prefix, vec![sha.clone()], "found by sha prefix {prefix}");

    // Upper case is the same commit: a sha pasted out of a tool that shouts it is still
    // that sha.
    let shouted = prefix.to_uppercase();
    let by_shouted = commits(&ask(&store, &repo.path(), &files, &shouted))
        .iter()
        .map(|c| c.sha.clone())
        .collect::<Vec<_>>();
    assert_eq!(by_shouted, vec![sha], "found by sha prefix {shouted}");
}

#[test]
fn nothing_claims_a_session_source() {
    // `spec_file.md` lists sessions among the things universal search covers, and the
    // history schema has no session record to cover: `blocks.session_id` is a column
    // with no table behind it. Answering "0 matches" would be a claim about data Tervin
    // does not keep, which reads as "you have no sessions like that".
    let repo = Repo::new();
    repo.commit("src/lib.rs", "fn main() {}\n", "first");
    let store = Store::open_in_memory().expect("no store");
    let files = indexed(&repo.path());

    let results = ask(&store, &repo.path(), &files, "session");

    let sessions = report(&results, SearchSource::Sessions);
    let why = sessions
        .unavailable
        .as_deref()
        .unwrap_or_else(|| panic!("the sessions source claimed to have answered: {sessions:?}"));
    assert!(
        why.contains("session"),
        "the declared absence does not say what is absent: {why}"
    );
    assert!(
        why.len() > 20,
        "the reason is a label rather than a sentence: {why}"
    );
    assert_eq!(sessions.matches, 0);

    // And nothing anywhere in the answer is tagged as a session, whatever was searched
    // for. Read off the wire shape the UI receives, because that is where a variant
    // added later would appear.
    let wire = serde_json::to_string(&results).expect("the answer does not serialise");
    assert!(
        !wire.contains("\"kind\":\"session\""),
        "a hit came back labelled as a session: {wire}"
    );

    // The declaration is unconditional: it is here on a query that matched nothing
    // anywhere, which is exactly when a UI decides what to say about an empty list.
    let empty = ask(&store, &repo.path(), &files, "kkzzqq");
    assert!(empty.hits.is_empty(), "{:?}", empty.hits);
    assert!(report(&empty, SearchSource::Sessions).unavailable.is_some());
}

#[test]
fn a_branch_filter_narrows_blocks_and_stands_the_sources_that_have_no_branch_down() {
    // The decision the whole filter surface turns on. Three of the four sources have no
    // notion of a branch, and there are three things the fan-out could do about that:
    // search them anyway and list the results under a filter that did not apply to them,
    // drop their sections so the answer looks complete, or say which filter stood each
    // one down. Only the third is true, and this asserts it is what happens.
    let repo = Repo::new();
    repo.commit("src/parser.rs", "fn parse() {}\n", "Rewrite the parser");
    let store = Store::open_in_memory().expect("no store");

    let mut on_v1 = block("cargo test --lib", "parser tests pass\n");
    on_v1.git.branch = Some("v1".to_string());
    store.upsert_block(&on_v1).expect("no block");
    let mut on_main = block("cargo build", "Compiling parser v0.1.0\n");
    on_main.git.branch = Some("main".to_string());
    store.upsert_block(&on_main).expect("no block");

    let thread = ThreadId::new();
    store
        .append_event(&prompted(&thread, "why is the parser slow"), None)
        .expect("no event");

    let files = indexed(&repo.path());
    let unfiltered = ask(&store, &repo.path(), &files, "parser");
    assert_eq!(blocks(&unfiltered).len(), 2, "the fixture is wrong");
    assert_eq!(prompts(&unfiltered).len(), 1, "the fixture is wrong");
    assert!(!commits(&unfiltered).is_empty(), "the fixture is wrong");

    let narrowed = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            branch: Some("v1".to_string()),
            ..SearchFilters::default()
        },
    );

    // The one source that has the column answers, and answers with less.
    let found = blocks(&narrowed);
    assert_eq!(found.len(), 1, "{narrowed:?}");
    assert_eq!(found[0].command, "cargo test --lib");

    // The three that do not are not searched, and each says which filter did it.
    for source in [
        SearchSource::Prompts,
        SearchSource::Files,
        SearchSource::Commits,
    ] {
        let report = report(&narrowed, source);
        let why = report.unavailable.as_deref().unwrap_or_else(|| {
            panic!("{source:?} answered a question it cannot answer: {report:?}")
        });
        assert!(
            why.contains("branch"),
            "{source:?} did not name the filter that stood it down: {why}"
        );
        assert_eq!(report.matches, 0);
    }
    // Not searched is not the same as dropped: every source is still accounted for.
    assert_eq!(narrowed.sources.len(), unfiltered.sources.len());
    assert!(
        prompts(&narrowed).is_empty() && commits(&narrowed).is_empty(),
        "a source that was stood down still contributed hits"
    );
}

#[test]
fn a_project_filter_naming_the_open_project_leaves_the_local_sources_searchable() {
    // The refinement that keeps the commonest filter from emptying the screen. "This
    // project" is the filter people reach for first, and the index and the repository
    // *are* the open project — so a filter naming it is a question they answer, while a
    // filter naming another project is one they cannot see and must say so about.
    let repo = Repo::new();
    repo.commit("src/parser.rs", "fn parse() {}\n", "Rewrite the parser");
    let here = repo
        .path()
        .file_name()
        .and_then(|s| s.to_str())
        .expect("the temporary directory has no name")
        .to_string();
    let store = Store::open_in_memory().expect("no store");
    let files = indexed(&repo.path());

    let mine = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            project: Some(here),
            ..SearchFilters::default()
        },
    );
    for source in [SearchSource::Files, SearchSource::Commits] {
        assert_eq!(
            report(&mine, source).unavailable,
            None,
            "{source:?} stood down over the project it is"
        );
    }
    assert!(!files_found(&mine).is_empty(), "{mine:?}");
    assert!(!commits(&mine).is_empty(), "{mine:?}");

    let elsewhere = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            project: Some("some-other-checkout".to_string()),
            ..SearchFilters::default()
        },
    );
    for source in [SearchSource::Files, SearchSource::Commits] {
        let why = report(&elsewhere, source)
            .unavailable
            .as_deref()
            .unwrap_or_else(|| panic!("{source:?} answered for a project it cannot see"));
        assert!(
            why.contains("project"),
            "{source:?} did not name the filter that stood it down: {why}"
        );
    }
}

#[test]
fn a_content_type_filter_asks_only_the_sources_it_names() {
    // The spec's "content type", and the one absence that needs no sentence: the user is
    // the one who said not to search it. So a source left out is left out of the report
    // as well, rather than reported as unavailable for a reason they already know.
    let repo = Repo::new();
    repo.commit("src/parser.rs", "fn parse() {}\n", "Rewrite the parser");
    let store = Store::open_in_memory().expect("no store");
    store
        .upsert_block(&block("cargo test --lib", "parser tests pass\n"))
        .expect("no block");
    let files = indexed(&repo.path());

    let only_blocks = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            kinds: vec![SearchSource::Blocks],
            ..SearchFilters::default()
        },
    );

    assert_eq!(
        only_blocks
            .sources
            .iter()
            .map(|r| r.source)
            .collect::<Vec<_>>(),
        vec![SearchSource::Blocks]
    );
    assert_eq!(blocks(&only_blocks).len(), 1);
    assert!(
        files_found(&only_blocks).is_empty() && commits(&only_blocks).is_empty(),
        "a source nobody asked for answered anyway"
    );
}

#[test]
fn an_agent_filter_narrows_prompts_and_blocks_to_the_runtime_that_produced_them() {
    // Two sources, two mechanisms, one filter: a prompt carries its runtime on the event
    // row, and a Block carries only its Thread — so the Blocks half reaches the runtime
    // through the Threads it ran. Both are asserted here because the two could drift.
    let repo = Repo::new();
    repo.commit("src/lib.rs", "fn main() {}\n", "first");
    let store = Store::open_in_memory().expect("no store");

    let claude = ThreadId::new();
    store
        .append_event(&prompted(&claude, "why is the parser slow"), None)
        .expect("no event");
    let mut theirs = block("cargo test --lib", "parser tests pass\n");
    theirs.thread_id = Some(claude.clone());
    store.upsert_block(&theirs).expect("no block");
    // Typed by hand in a plain pane: no Thread, and therefore no agent.
    store
        .upsert_block(&block("cargo build", "Compiling parser v0.1.0\n"))
        .expect("no block");

    let files = indexed(&repo.path());
    let narrowed = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            agent: Some("claude-code".to_string()),
            ..SearchFilters::default()
        },
    );

    let found = blocks(&narrowed);
    assert_eq!(found.len(), 1, "{narrowed:?}");
    assert_eq!(
        found[0].command, "cargo test --lib",
        "the Block nobody's agent ran was folded into an agent's results"
    );
    assert_eq!(prompts(&narrowed).len(), 1);

    // A runtime that has never run is not a runtime that ran everything.
    let nobody = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            agent: Some("gemini".to_string()),
            ..SearchFilters::default()
        },
    );
    assert!(
        blocks(&nobody).is_empty() && prompts(&nobody).is_empty(),
        "{nobody:?}"
    );
    // And the sources were asked rather than stood down: both carry a runtime.
    assert_eq!(report(&nobody, SearchSource::Blocks).unavailable, None);
    assert_eq!(report(&nobody, SearchSource::Prompts).unavailable, None);
}

#[test]
fn a_date_filter_narrows_commits_by_the_date_they_were_made() {
    // The one filter besides content type that commits can answer, and the reason the
    // answerability table is per filter rather than per source: standing the commit log
    // down over a date it plainly records would be as wrong as searching it for a branch
    // it cannot know about.
    let repo = Repo::new();
    repo.commit("src/parser.rs", "fn parse() {}\n", "Rewrite the parser");
    let store = Store::open_in_memory().expect("no store");
    let files = indexed(&repo.path());

    let future = tervin_core::now() + jiff::SignedDuration::from_hours(24);
    let past = tervin_core::now() - jiff::SignedDuration::from_hours(24);

    let recent = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            since: Some(past),
            ..SearchFilters::default()
        },
    );
    assert_eq!(report(&recent, SearchSource::Commits).unavailable, None);
    assert!(!commits(&recent).is_empty(), "{recent:?}");

    let ancient = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            until: Some(past),
            ..SearchFilters::default()
        },
    );
    assert_eq!(report(&ancient, SearchSource::Commits).unavailable, None);
    assert!(
        commits(&ancient).is_empty(),
        "a commit made minutes ago answered a filter ending yesterday: {ancient:?}"
    );

    // The file index has no date on a path at all, so it says so rather than answering.
    let files_report = report(&ancient, SearchSource::Files);
    let why = files_report
        .unavailable
        .as_deref()
        .unwrap_or_else(|| panic!("the file index answered a date filter: {files_report:?}"));
    assert!(why.contains("date"), "{why}");

    // A window that contains the commit still finds it, so neither bound is ignored.
    let window = ask_with(
        &store,
        &repo.path(),
        &files,
        "parser",
        SearchFilters {
            since: Some(past),
            until: Some(future),
            ..SearchFilters::default()
        },
    );
    assert!(!commits(&window).is_empty(), "{window:?}");
}

// ============================================ the number spec 17.5 asks to be published
//
// `docs/v1/specs/17-universal-search.md` §17.5 asks for "a measured number for a
// one-character query across all sources", and its verification line offers
// `cargo bench -p file-index` for it. That bench measures the fuzzy matcher and nothing
// else — it cannot see FTS5, a `git log` subprocess, or a walk of a pane's scrollback —
// so the number it produces answers a smaller question than the one asked. This is the
// larger one, and it lives beside the correctness tests above because it needs exactly
// the same fixtures: a real database, a real repository, the real fan-out.
//
// **It prints and does not gate, deliberately.** A threshold on a wall-clock time is a
// flaky test on somebody else's laptop, and a loose enough threshold to be stable is one
// that would not notice the regression it exists for. What is asserted is the part that
// does not vary: that the least selective query there is still gets an answer out of
// every source at this corpus size, which is what makes the printed timings describe four
// sources doing work rather than three standing down. The published figures are in
// `docs/PERFORMANCE.md`; re-measure with
//
//     cargo test -p tervin-app --release --test universal_search -- --nocapture reports_what_it_cost
//
// and read `--release` as part of the command rather than an optimisation of it: every
// other figure in `PERFORMANCE.md` comes from `cargo bench`, and a debug-profile number
// printed next to those would be compared with them by the next reader. The report says
// which profile produced it for that reason.

/// Blocks in the measured corpus.
///
/// The low thousands is a person's own history rather than a synthetic ceiling: a busy
/// day is a few hundred commands, so this is a season of them. It is also where the FTS5
/// cost becomes visible — a hundred Blocks answer a prefix query out of one page.
const CORPUS_BLOCKS: usize = 3_000;

/// Agent events in the measured corpus, prompts and replies together.
///
/// Fewer than the Blocks and deliberately so: a prompt is a turn of a conversation and a
/// Block is a command, and nobody types six hundred prompts in the time they run three
/// thousand commands.
const CORPUS_EVENTS: usize = 600;

/// Paths in the measured project index.
///
/// Twenty thousand, which is the right-hand column of `PERFORMANCE.md`'s fuzzy-matching
/// table. Matching that number is the whole point of choosing it: the file source's share
/// of the total is then a corpus `fuzzy_match` has a figure for, so running the bench on
/// the same machine says how much of this source is the scoring loop and how much is what
/// `rank` does around it. Only on the same machine, though — the published table came
/// from a faster one, and `PERFORMANCE.md` carries both readings for that reason.
const CORPUS_FILES: usize = 20_000;

/// Commits in the measured repository.
///
/// The bound `search_everything` reads to, so the commit source is measured at its worst
/// rather than at whatever a scratch repository happens to hold. A repository with fewer
/// commits than this costs less; one with more costs the same, because the rest are never
/// read.
const CORPUS_COMMITS: usize = 500;

/// Branches in the measured repository.
///
/// Thirty is a working set after a year — a handful in flight and the rest left behind —
/// and the palette reads every one of them when it opens.
const CORPUS_BRANCHES: usize = 30;

/// The query being measured.
///
/// `PERFORMANCE.md` already names a single character as the worst case for the fuzzy
/// matcher, and it is the worst case for the two FTS5 indexes as well: `fts_query` turns
/// it into the prefix term `"s"*`, whose posting list is every row holding a token that
/// starts with an `s`. `s` in particular because it starts more English and more shell
/// than any other letter.
const WORST_QUERY: &str = "s";

/// Timed passes per figure.
///
/// Odd, so the median is a measurement rather than an average of two. Nine is enough for
/// the median to survive one scheduler hiccup and few enough that a `git log` subprocess
/// per round does not turn the suite into a benchmark run.
const ROUNDS: usize = 9;

/// What one source may contribute, which is what the overlay asks for.
///
/// `UniversalSearch.tsx`'s `PER_SOURCE_LIMIT`. Measuring at some other limit would
/// measure a request the product never sends.
const MEASURED_LIMIT: usize = 20;

/// Output shaped like something that actually printed.
///
/// Diagnostics, test lines and progress, because that is what a Block holds and because
/// FTS5 is being asked to index it: a thousand copies of one word would build a posting
/// list nothing like a real one.
fn realistic_output(i: usize) -> String {
    let mut out = String::with_capacity(2_048);
    out.push_str("   Compiling block-engine v0.1.0 (/Users/dev/src/tervin/crates/block-engine)\n");
    for line in 0..24 {
        match (i + line) % 6 {
            0 => out.push_str(&format!(
                "warning: unused variable `session` at src/store.rs:{}:9\n",
                100 + line
            )),
            1 => out.push_str(&format!(
                "test store::search_finds_a_block_by_its_output ... ok ({line} ms)\n"
            )),
            2 => out.push_str(&format!(
                "  --> crates/session-manager/src/ssh.rs:{}:14\n",
                200 + line
            )),
            3 => out.push_str("     Running unittests src/lib.rs (target/debug/deps/store)\n"),
            4 => out.push_str(&format!(
                "  Downloaded serde_json v1.0.{} (registry `crates-io`)\n",
                line
            )),
            _ => out.push_str(&format!(
                "[{line:>3}/240] Building CXX object shell/CMakeFiles/scan.dir/lex.cc.o\n"
            )),
        }
    }
    out.push_str("test result: 23 passed; 1 failed; 0 ignored\n");
    out
}

/// Command lines shaped like a shell history.
const CORPUS_COMMANDS: &[&str] = &[
    "cargo test --workspace --no-fail-fast",
    "git status --short",
    "npm run build",
    "rg --hidden --glob '!target' searchable",
    "ssh build-server 'systemctl status tervin'",
    "cargo clippy --all-targets -- -D warnings",
    "sqlite3 history.db '.schema blocks'",
];

/// A real database on disk, holding a corpus the size stated above.
///
/// On disk rather than in memory, which is where the product's is. An in-memory database
/// answers an FTS5 prefix query out of pages that were never written, and reading the
/// number off that would describe a store nobody has.
fn seeded_store(dir: &Path) -> Store {
    let store = Store::open(&dir.join("history.db")).expect("no store");
    for i in 0..CORPUS_BLOCKS {
        let mut b = block(
            CORPUS_COMMANDS[i % CORPUS_COMMANDS.len()],
            &realistic_output(i),
        );
        b.project = Some("tervin".to_string());
        b.git.branch = Some(if i % 5 == 0 { "main" } else { "v1" }.to_string());
        store.upsert_block(&b).expect("no block");
    }

    let thread = ThreadId::new();
    for i in 0..CORPUS_EVENTS {
        // Half prompts, half replies, which is the shape a transcript has. Reasoning is
        // deliberately absent from the corpus rather than filtered out of it: what a
        // reasoning passage costs is nothing, because it is never indexed.
        let event = if i % 2 == 0 {
            prompted(
                &thread,
                &format!("why does the scanner split a marker across reads, run {i}"),
            )
        } else {
            replied(
                &thread,
                &format!("I checked src/store.rs and the session id survives the split, run {i}"),
                false,
            )
        };
        store.append_event(&event, None).expect("no event");
    }
    store
}

/// A project index the size of a large monorepo.
///
/// Built rather than walked, and the difference matters twice. The fan-out reads
/// `Snapshot::entries` and nothing else, so `file_index::rank` — the thing being measured
/// — runs on exactly what it would run on; and putting twenty thousand real files on disk
/// would measure the walk, which is a background rebuild and not on this path at all.
///
/// The shape is `crates/file-index/benches/fuzzy_match.rs`'s own corpus, deliberately
/// duplicated: a bench is not a library and cannot be imported, and the reason to have the
/// same paths is that the file source's share of the figure below is then the same
/// measurement as the one already published beside it.
fn wide_index(root: &Path, count: usize) -> Arc<file_index::Snapshot> {
    let dirs = [
        "crates/agent-runtime/src",
        "crates/terminal-core/src",
        "crates/block-engine/src",
        "ui/src/components",
        "ui/src/lib",
        "docs",
        "node_modules/@types/react",
    ];
    let names = [
        "mod",
        "lib",
        "normalize",
        "protocol",
        "session",
        "index",
        "store",
    ];
    let entries = (0..count)
        .map(|i| file_index::Entry {
            path: format!(
                "{}/{}{}.{}",
                dirs[i % dirs.len()],
                names[i % names.len()],
                i,
                if i % 3 == 0 { "rs" } else { "tsx" }
            ),
            is_dir: false,
            spelled_as_on_disk: true,
        })
        .collect();
    Arc::new(file_index::Snapshot {
        root: root.to_path_buf(),
        entries,
        truncated: false,
        duration_ms: 0,
    })
}

/// The middle of `ROUNDS` timed passes.
///
/// Median rather than mean: one pass descheduled behind a compiler moves a mean and
/// cannot move a median past its neighbours.
fn median(mut times: Vec<Duration>) -> Duration {
    times.sort();
    times[times.len() / 2]
}

/// Time one fan-out, `ROUNDS` times, after a warm pass that is thrown away.
///
/// The discarded pass is the SQLite page cache and the first `git` process; a person
/// typing a second character is not paying for either, so including them would describe
/// the first keystroke of a session and be read as every one.
fn timed(
    store: &Store,
    root: &Path,
    files: &file_index::Snapshot,
    kinds: Vec<SearchSource>,
) -> Duration {
    let request = SearchRequest {
        query: WORST_QUERY.to_string(),
        limit: MEASURED_LIMIT,
        filters: SearchFilters {
            kinds,
            ..SearchFilters::default()
        },
    };
    let git = GitService::new();
    let _ = search_everything(store, &git, files, root, &request);

    let times = (0..ROUNDS)
        .map(|_| {
            let started = Instant::now();
            let results = search_everything(store, &git, files, root, &request);
            let elapsed = started.elapsed();
            // Read the answer so nothing about it can be optimised away, and so a pass
            // that silently stopped finding anything cannot be timed as a fast one.
            std::hint::black_box(results.hits.len());
            elapsed
        })
        .collect();
    median(times)
}

/// Time one `git` call the same way, after a warm pass that is thrown away.
///
/// `f` answers with how much it read, so a call that started returning nothing cannot be
/// timed as a fast one.
fn timed_git(mut f: impl FnMut() -> usize) -> Duration {
    let _ = f();
    median(
        (0..ROUNDS)
            .map(|_| {
                let started = Instant::now();
                let read = f();
                let elapsed = started.elapsed();
                std::hint::black_box(read);
                elapsed
            })
            .collect(),
    )
}

/// Milliseconds to two places, which is the resolution `PERFORMANCE.md` publishes.
fn ms(d: Duration) -> String {
    format!("{:.2} ms", d.as_secs_f64() * 1_000.0)
}

#[test]
fn a_one_character_query_reaches_every_source_at_a_year_of_history_and_reports_what_it_cost() {
    let repo = Repo::new();
    repo.fast_import(CORPUS_COMMITS);
    for i in 0..CORPUS_BRANCHES {
        repo.git(&["branch", &format!("topic/{i}"), "main"]);
    }
    let root = repo.path();
    let store = seeded_store(&root);
    let files = wide_index(&root, CORPUS_FILES);
    let git = GitService::new();

    // Every source answered, which is what the timings below are timings *of*. Asserted
    // rather than printed: a `unavailable` report costs nothing to produce, so a fan-out
    // that had quietly stood three sources down would print the fastest figure in this
    // file and mean nothing by it.
    let all = search_everything(
        &store,
        &git,
        &files,
        &root,
        &SearchRequest {
            query: WORST_QUERY.to_string(),
            limit: MEASURED_LIMIT,
            filters: SearchFilters::default(),
        },
    );
    for source in [
        SearchSource::Blocks,
        SearchSource::Prompts,
        SearchSource::Files,
        SearchSource::Commits,
    ] {
        let report = report(&all, source);
        assert_eq!(report.unavailable, None, "{source:?} could not answer");
        assert_eq!(
            report.matches, MEASURED_LIMIT,
            "{source:?} did not fill the limit on the least selective query there is, so \
             the corpus is not the one this measurement claims: {report:?}"
        );
    }

    // Labels built from the constants rather than written out beside them, so a corpus
    // that is changed cannot leave a report describing the one it used to be.
    let each: Vec<(String, Duration)> = [
        (
            format!("blocks   FTS5 prefix over {CORPUS_BLOCKS} Blocks"),
            SearchSource::Blocks,
        ),
        (
            format!("prompts  FTS5 prefix over {CORPUS_EVENTS} events"),
            SearchSource::Prompts,
        ),
        (
            format!("files    fuzzy rank over {CORPUS_FILES} paths"),
            SearchSource::Files,
        ),
        (
            format!("commits  git log over {CORPUS_COMMITS} commits"),
            SearchSource::Commits,
        ),
    ]
    .into_iter()
    .map(|(label, source)| (label, timed(&store, &root, &files, vec![source])))
    .collect();
    let together = timed(&store, &root, &files, Vec::new());

    // The file source again at the index's own ceiling, measured rather than extrapolated.
    // `PERFORMANCE.md` has carried an extrapolation to this size since the matcher was
    // optimised, and an extrapolation of the scoring loop understates it twice over: the
    // loop is linear, but `rank` sorts everything it scored, and the sort is not.
    let at_cap = timed(
        &store,
        &root,
        &wide_index(&root, file_index::MAX_ENTRIES),
        vec![SearchSource::Files],
    );

    // What a `git` process costs before it has read anything, so the commit figure above
    // can be read as spawn plus history rather than as one number nothing can act on.
    // `repo_root` is the first of the two the commit arm runs: `matching_commits` asks
    // whether there is a repository here before it looks at the query at all.
    let repo_check = timed_git(|| git.repo_root(&root).is_some() as usize);
    // The same trailer `git_log` passes, so deciding `Commit::external` costs what it
    // costs in the product rather than being skipped here.
    let marker = Some("Tervin-Session:");
    let one_commit = timed_git(|| git.log(&root, 1, marker).expect("no log").len());

    // Attribution for those two, and it is what decides which fix is available: a `git`
    // process spending its time reading history is fixed by reading less of it, and one
    // spending its time starting up is not. `--version` opens no repository, and the
    // trivial binary beside it is what a process costs on this machine before any part of
    // git is involved.
    let git_startup = timed_git(|| {
        Command::new("git")
            .arg("--version")
            .output()
            .expect("git did not run")
            .stdout
            .len()
    });
    let bare = ["/usr/bin/true", "/bin/true"]
        .into_iter()
        .find(|p| Path::new(p).exists());
    let bare_spawn = bare.map(|path| {
        timed_git(|| {
            Command::new(path)
                .status()
                .expect("true did not run")
                .success() as usize
        })
    });

    // Off the per-query path, and measured separately for exactly that reason. The
    // palette reads branches and commits once when it opens and never on `[query]`
    // (`CommandPalette.tsx`), so folding these into the figure above would describe a
    // subprocess per character that nothing runs.
    //
    // Both closures open with `repo_root` because both commands do: `git_branches` and
    // `git_log` each ask whether there is a repository here before they read anything,
    // exactly as `matching_commits` does above. Timing `branches()` on its own left a
    // whole `git rev-parse` out of the published cost of opening the palette — once for
    // each of the two calls, which is most of what an opening actually pays.
    let branches = timed_git(|| {
        let repo = git
            .repo_root(&root)
            .expect("the corpus is not a repository");
        git.branches(&repo).expect("no branches").len()
    });
    // 200, which is `CommandPalette.tsx`'s `RECENT_COMMITS`.
    let palette_log = timed_git(|| {
        let repo = git
            .repo_root(&root)
            .expect("the corpus is not a repository");
        git.log(&repo, 200, marker).expect("no log").len()
    });

    let profile = if cfg!(debug_assertions) {
        "debug (cargo test) — NOT the profile PERFORMANCE.md publishes"
    } else {
        "release (cargo test --release) — the profile PERFORMANCE.md publishes"
    };
    println!("\nuniversal search, query {WORST_QUERY:?}, median of {ROUNDS}");
    println!("profile: {profile}");
    println!(
        "corpus:  {CORPUS_BLOCKS} Blocks, {CORPUS_EVENTS} agent events, {CORPUS_FILES} paths, \
         {CORPUS_COMMITS} commits, {CORPUS_BRANCHES} branches"
    );
    println!("  on the per-query path, one source at a time:");
    for (label, time) in &each {
        println!("    {label:<40}{}", ms(*time));
    }
    println!("    {:<40}{}", "all four in one pass", ms(together));
    println!(
        "    {:<40}{}",
        format!("files alone at the {} cap", file_index::MAX_ENTRIES),
        ms(at_cap)
    );
    println!("  what the commit source pays before it matches anything:");
    println!(
        "    {:<40}{}",
        "git rev-parse --show-toplevel",
        ms(repo_check)
    );
    println!("    {:<40}{}", "git log, 1 commit", ms(one_commit));
    println!("  what starting a process costs here, before anything is read:");
    println!(
        "    {:<40}{}",
        "git --version, no repository",
        ms(git_startup)
    );
    match (bare, bare_spawn) {
        (Some(path), Some(time)) => println!("    {path:<40}{}", ms(time)),
        // Named rather than left out: without it the line above is a number with nothing
        // to attribute it to.
        _ => println!("    {:<40}", "no trivial binary to compare against"),
    }
    println!("  off the per-query path, once when the palette opens:");
    println!(
        "    {:<40}{}",
        format!("rev-parse + for-each-ref, {CORPUS_BRANCHES} branches"),
        ms(branches)
    );
    println!(
        "    {:<40}{}",
        "rev-parse + git log, 200 commits",
        ms(palette_log)
    );
    // The two together, because that is what one opening costs and neither number on
    // its own is that. Four `git` processes, not two.
    println!(
        "    {:<40}{}",
        "one palette opening, both calls",
        ms(branches + palette_log)
    );
    println!();
}
