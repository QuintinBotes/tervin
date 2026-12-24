//! Cross-Thread diff attribution, against a real database and a real repository.
//!
//! Nothing is stubbed. Every claim below is written into a real SQLite store as a real
//! `patch.applied` or `file.changed` event and read back through the same query Review
//! uses; every repository is one `git init`, and the second worktree is one real
//! `git worktree add` that checked something out.
//!
//! The claims, in the order the slice makes them:
//!
//! - a file two Threads changed names the newest as its author and the other as an
//!   overlap, each with the name its own runtime goes by;
//! - a change made inside a Thread's own worktree is *not* attributed to the same
//!   relative path in the project tree, because that is a different file — and *is*
//!   attributed once that worktree is the tree being reviewed, which is the half that
//!   makes the claim reachable at all now Threads get a worktree by default;
//! - a runtime this build has never heard of is named by its id rather than by a guess;
//! - a relative path is resolved against the directory its event was recorded in, and
//!   dropped when there is none.

use block_engine::Store;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use tervin_app::commands::{attribute_paths, runtime_display_names, PathAttribution};
use tervin_core::events::{DecisionAuthority, FileChange, FileChangeKind};
use tervin_core::{AgentIdentity, EventPayload, TervinEvent, ThreadId, Tier};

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
        repo.commit("src/lib.rs", "fn main() {}\n", "first");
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

    fn commit(&self, name: &str, content: &str, message: &str) {
        let path = self.path().join(name);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("could not create a directory");
        }
        std::fs::write(&path, content).expect("could not write a file");
        self.git(&["add", "."]);
        self.git(&["commit", "-m", message]);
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

/// A `patch.applied` recorded by one Thread, at a chosen age so order is not a race.
fn applied(
    runtime_id: &str,
    thread: &ThreadId,
    path: &Path,
    cwd: &Path,
    minutes_ago: i64,
) -> TervinEvent {
    let mut event = TervinEvent::new(
        AgentIdentity::new(runtime_id, runtime_id, Tier::Structured),
        format!("Changed {}", path.display()),
        EventPayload::PatchApplied {
            files: vec![FileChange {
                path: path.display().to_string(),
                kind: FileChangeKind::Modified,
                added_lines: None,
                removed_lines: None,
            }],
            authority: DecisionAuthority::ProviderNative,
        },
    );
    event.ts = tervin_core::now() - jiff::SignedDuration::from_mins(minutes_ago);
    event.thread_id = Some(thread.clone());
    event.cwd = Some(cwd.display().to_string());
    event
}

fn attributions(
    store: &Store,
    repo: &Path,
    names: &HashMap<String, String>,
) -> Vec<PathAttribution> {
    attribute_paths(
        repo,
        store.file_attributions(2000).unwrap(),
        names,
        &HashMap::new(),
    )
}

/// The names the shipping registry knows, which is what the command resolves with.
fn known_names() -> HashMap<String, String> {
    runtime_display_names(&agent_runtime::RuntimeRegistry::new(None))
}

#[test]
fn a_file_two_threads_changed_names_the_newest_and_the_overlap() {
    let repo = Repo::new();
    let store = Store::open_in_memory().unwrap();
    let claude = ThreadId::new();
    let codex = ThreadId::new();
    let file = repo.path().join("src/lib.rs");

    // Oldest first, so newest-first cannot come from insertion order alone.
    store
        .append_event(&applied("codex", &codex, &file, &repo.path(), 30), None)
        .unwrap();
    store
        .append_event(
            &applied("claude-code", &claude, &file, &repo.path(), 2),
            None,
        )
        .unwrap();

    let rows = attributions(&store, &repo.path(), &known_names());
    assert_eq!(rows.len(), 1, "one file, however many claims: {rows:?}");
    assert_eq!(
        rows[0].path, "src/lib.rs",
        "repository-relative, because that is how `git diff` names a file"
    );
    assert_eq!(rows[0].author.thread_id, claude.as_str());
    assert_eq!(
        rows[0].author.runtime_name, "Claude Code",
        "the runtime's own name, resolved from the registry"
    );
    assert_eq!(rows[0].also.len(), 1, "the overlap is surfaced, not merged");
    assert_eq!(rows[0].also[0].thread_id, codex.as_str());
    assert_eq!(rows[0].also[0].runtime_name, "Codex");
}

#[test]
fn a_running_threads_edit_is_named_as_the_agent_it_started_as() {
    // #133: "Helper" and "HELPER" are both `helper-acp`, and the registry names the second.
    let repo = Repo::new();
    let store = Store::open_in_memory().unwrap();
    let helper = ThreadId::new();
    let file = repo.path().join("src/main.rs");
    let edit = applied("helper-acp", &helper, &file, &repo.path(), 1);
    store.append_event(&edit, None).unwrap();
    let names = HashMap::from([("helper-acp".to_string(), "HELPER".to_string())]);
    let running = HashMap::from([(helper.clone(), "Helper".to_string())]);
    let rows = attribute_paths(
        &repo.path(),
        store.file_attributions(2000).unwrap(),
        &names,
        &running,
    );
    assert_eq!(rows[0].author.runtime_name, "Helper");
    // Once it has stopped, the registry is all there is to name it by.
    let rows = attributions(&store, &repo.path(), &names);
    assert_eq!(rows[0].author.runtime_name, "HELPER");
}

#[test]
fn one_thread_editing_a_file_repeatedly_is_still_one_claim() {
    // Forty edits by one agent is not forty authors, and a list that said so would
    // read as an overlap where there is none.
    let repo = Repo::new();
    let store = Store::open_in_memory().unwrap();
    let thread = ThreadId::new();
    let file = repo.path().join("src/lib.rs");
    for age in [30, 20, 10] {
        store
            .append_event(
                &applied("claude-code", &thread, &file, &repo.path(), age),
                None,
            )
            .unwrap();
    }

    let rows = attributions(&store, &repo.path(), &known_names());
    assert_eq!(rows.len(), 1);
    assert!(
        rows[0].also.is_empty(),
        "one Thread cannot overlap with itself: {:?}",
        rows[0].also
    );
}

#[test]
fn a_change_inside_a_threads_own_worktree_is_not_a_change_to_the_project_tree() {
    // The default arrangement since 16.2b: a Thread edits `src/lib.rs` in a checkout of
    // its own. Review is showing the project tree, whose `src/lib.rs` that Thread never
    // touched — so naming it as the author would be exactly the false claim the
    // attribution exists to avoid.
    let repo = Repo::new();
    let elsewhere = tempfile::tempdir().expect("no temporary directory");
    let worktree = elsewhere.path().join("thread-a");
    repo.git(&[
        "worktree",
        "add",
        "-b",
        "tervin/aaaa1111",
        worktree.to_str().unwrap(),
    ]);
    let worktree = worktree
        .canonicalize()
        .expect("the worktree was not created");

    let store = Store::open_in_memory().unwrap();
    let thread = ThreadId::new();
    store
        .append_event(
            &applied(
                "claude-code",
                &thread,
                &worktree.join("src/lib.rs"),
                &worktree,
                5,
            ),
            None,
        )
        .unwrap();

    assert!(
        attributions(&store, &repo.path(), &known_names()).is_empty(),
        "a file in another checkout is another file"
    );

    // And the store still holds the claim: it was declined for this tree, not lost.
    assert_eq!(store.file_attributions(100).unwrap().len(), 1);

    // The other half, and the reason the first one is not the whole answer. Pointed at
    // the checkout the Thread actually edited, the same claim resolves and names it.
    // Without this, "a changed file names the Thread that changed it" was unobservable
    // in the arrangement Tervin ships: every Thread edits a worktree, and Review only
    // ever asked about the project tree, so every file read "no Thread reported
    // changing this file".
    let rows = attributions(&store, &worktree, &known_names());
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(
        rows[0].path, "src/lib.rs",
        "relative to the worktree, which is how `git diff` names it there"
    );
    assert_eq!(rows[0].author.thread_id, thread.as_str());
    assert_eq!(rows[0].author.runtime_name, "Claude Code");
}

#[test]
fn a_runtime_this_build_does_not_know_is_named_by_its_id() {
    // A user-registered ACP agent or a build newer than this one. Printing "in thread
    // 3f2a" beside an invented product name would be a lie about a fact Tervin has.
    let repo = Repo::new();
    let store = Store::open_in_memory().unwrap();
    let thread = ThreadId::new();
    store
        .append_event(
            &applied(
                "some-agent-acp",
                &thread,
                &repo.path().join("src/lib.rs"),
                &repo.path(),
                1,
            ),
            None,
        )
        .unwrap();

    let rows = attributions(&store, &repo.path(), &known_names());
    assert_eq!(rows[0].author.runtime_name, "some-agent-acp");
}

#[test]
fn a_relative_path_is_resolved_against_the_directory_its_event_recorded() {
    let repo = Repo::new();
    let store = Store::open_in_memory().unwrap();
    let thread = ThreadId::new();
    let mut event = applied(
        "claude-code",
        &thread,
        Path::new("src/lib.rs"),
        &repo.path(),
        1,
    );
    // Same event with no directory recorded: there is nothing to resolve against, and
    // resolving against the project root would be a guess that lands on a real file.
    let mut orphan = event.clone();
    orphan.cwd = None;
    orphan.thread_id = Some(ThreadId::new());
    // A clone carries the original's id, and `append_event` is an upsert on it.
    orphan.id = tervin_core::EventId::new();
    event.cwd = Some(repo.path().display().to_string());

    store.append_event(&event, None).unwrap();
    store.append_event(&orphan, None).unwrap();

    let rows = attributions(&store, &repo.path(), &known_names());
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0].path, "src/lib.rs");
    assert!(
        rows[0].also.is_empty(),
        "the claim with no directory was dropped, not resolved by assumption"
    );
}

/// Spec 013 FR-003: the Task a claim's Thread belongs to, and the Role that Task holds,
/// are resolved here from the board, so the window never guesses either.
#[test]
fn a_claim_names_the_task_key_the_role_and_the_runtime_resolved_host_side() {
    use tervin_app::work::{self, RoleDraft, TaskDraft};
    use tervin_work::{ExecutionMode, RoleGlyph};

    let repo = Repo::new();
    let store = Store::open_in_memory().unwrap();
    let launched = ThreadId::new();
    let unowned = ThreadId::new();
    let file = repo.path().join("src/lib.rs");
    store
        .append_event(&applied("codex", &unowned, &file, &repo.path(), 30), None)
        .unwrap();
    store
        .append_event(
            &applied("claude-code", &launched, &file, &repo.path(), 2),
            None,
        )
        .unwrap();

    let dir = tempfile::tempdir().unwrap();
    let board = tervin_work::Store::open(&dir.path().join("board.sqlite3")).unwrap();
    let project = repo.path().display().to_string();
    let role = work::save_role(
        &board,
        &project,
        &RoleDraft {
            opened: None,
            id: None,
            name: "Reviewer".into(),
            colour: "#3CC9A7".into(),
            glyph: Some(RoleGlyph::Tester),
            default_mode: ExecutionMode::SingleAgent,
            instructions: String::new(),
            handoff_rules: Vec::new(),
            subagent_policy: String::new(),
            tools: vec!["read".into()],
            permission: tervin_core::PermissionLevel::AsRules,
            skills: Vec::new(),
        },
        tervin_core::now(),
    )
    .unwrap();
    let mut task = work::create_task(
        &board,
        &project,
        &TaskDraft {
            spec_id: None,
            title: "Fix the parser".into(),
            body: String::new(),
            role_id: Some(role.role.id.to_string()),
            execution_mode: None,
            isolation: None,
        },
    )
    .unwrap()
    .task;
    task.thread_id = Some(launched.clone());
    board.update_task(&task).unwrap();

    let mut rows = attributions(&store, &repo.path(), &known_names());
    let tasks = board
        .tasks(&tervin_work::TaskFilter {
            include_archived: true,
            ..Default::default()
        })
        .unwrap();
    let roles = board.roles(&tasks[0].project_root).unwrap();
    tervin_app::commands::name_claims_by_task(&mut rows, &tasks, &roles);

    let author = &rows[0].author;
    assert_eq!(author.thread_id, launched.as_str());
    assert_eq!(author.task_key.as_deref(), Some(task.key.as_str()));
    assert_eq!(author.role_name.as_deref(), Some("Reviewer"));
    assert_eq!(author.role_colour.as_deref(), Some("#3CC9A7"));
    assert_eq!(author.runtime_name, "Claude Code");
    let other = &rows[0].also[0];
    assert_eq!(other.thread_id, unowned.as_str());
    assert_eq!(
        (other.task_key.as_deref(), other.role_name.as_deref()),
        (None, None),
        "a Thread no Task launched is named by its runtime alone"
    );
}
