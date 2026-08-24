//! Consent: nothing changes until Continue, and what changes says where it went.
//!
//! Everything here is real. A real throwaway home with real Claude config directories in
//! it, a real `agents.toml` written by the real `ProfileConfig::save_to`, a real SQLite
//! workspace database with the real `recent_dirs` table behind it, and — for the alias
//! that carries a key — a real interactive `zsh` reading a real `.zshrc`, because the
//! machinery under test is the one that reads a shell's own aliases and there is no
//! honest way to stand in for a shell.
//!
//! The central claim is deliberately not "no write was attempted". That is the weak
//! version and it is the one a mocked store can be made to pass. The claim asserted here
//! is that the filesystem is byte for byte what it was: every file under the throwaway
//! home is hashed with its path before applying and again afterwards, and the two
//! digests have to be equal.
//!
//! ## Why the environment is taken under a lock
//!
//! Three of these tests set a process-wide variable — `HOME`, so `abbreviate` resolves
//! against the fixture, `CLAUDE_CONFIG_DIR`, so the ambient value the profile scrub
//! exists for is actually present, and `SHELL`/`ZDOTDIR`, so the alias reader has a
//! shell to ask. `set_var` is process-wide and cargo runs a test binary's tests in
//! parallel, so they hold [`ENVIRONMENT`] for the duration rather than racing each
//! other. The lock is not about correctness of the code under test; it is about the
//! fixtures not overwriting one another.

use agent_runtime::profile::{AgentProfile, ImportCandidate, ProfileConfig};
use block_engine::Store;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock};
use tempfile::TempDir;
use tervin_app::onboarding::{self, ApplyInputs, ApplyOutcome, Choices};

/// Held by every test that sets a process-wide variable. See the module note.
fn environment() -> MutexGuard<'static, ()> {
    static ENVIRONMENT: OnceLock<Mutex<()>> = OnceLock::new();
    // A poisoned lock means another test panicked while holding it, which says nothing
    // about this one: the environment is re-set below either way.
    ENVIRONMENT
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

/// A throwaway home with the two places an import writes to inside it.
///
/// Both destinations live *under* the home on purpose: the digest test walks the home,
/// so a write that landed anywhere an import can write is inside what is being compared.
struct Fixture {
    home: TempDir,
    store: Store,
}

impl Fixture {
    fn new() -> Self {
        let home = tempfile::tempdir().expect("a temporary home");
        let data = home.path().join("Library/Application Support/tervin");
        std::fs::create_dir_all(&data).expect("a data directory");
        let store = Store::open(&data.join("workspace.sqlite3")).expect("a workspace database");
        // A read before anything is fingerprinted, so the database's own lazy setup —
        // the write-ahead log, the shared-memory index — has already happened and is
        // part of the "before" rather than showing up as a change nobody made.
        store
            .recent_directories()
            .expect("the recent directory list should be readable");
        Self { home, store }
    }

    fn path(&self) -> &Path {
        self.home.path()
    }

    fn profiles_path(&self) -> PathBuf {
        self.home
            .path()
            .join("Library/Application Support/tervin/agents.toml")
    }

    fn store_path(&self) -> PathBuf {
        self.home
            .path()
            .join("Library/Application Support/tervin/workspace.sqlite3")
    }

    fn write(&self, relative: &str, contents: &str) -> PathBuf {
        let path = self.home.path().join(relative);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("a parent directory");
        }
        std::fs::write(&path, contents).expect("a written file");
        path
    }

    fn mkdir(&self, relative: &str) -> PathBuf {
        let path = self.home.path().join(relative);
        std::fs::create_dir_all(&path).expect("a created directory");
        path
    }

    /// The profile set as it stands at first run: the default profile and nothing else.
    fn profiles(&self) -> ProfileConfig {
        ProfileConfig {
            default_profile: Some("claude".to_string()),
            profiles: vec![AgentProfile::default_claude()],
            endpoints: Vec::new(),
        }
    }

    fn apply(&self, choices: &Choices, profiles: &ProfileConfig) -> onboarding::Applied {
        onboarding::apply(ApplyInputs {
            choices,
            profiles,
            profiles_path: &self.profiles_path(),
            store: &self.store,
            store_path: &self.store_path(),
        })
    }
}

/// Every file under a directory, by path, with its contents reduced to one number.
///
/// FNV-1a rather than the bytes themselves so a failure prints the paths that differ
/// instead of a megabyte of SQLite, and rather than a length so that a file rewritten to
/// the same size still fails.
fn digest(root: &Path) -> BTreeMap<String, u64> {
    fn walk(dir: &Path, root: &Path, out: &mut BTreeMap<String, u64>) {
        let Ok(entries) = std::fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            // `symlink_metadata`, so a symlink is hashed as the link it is rather than
            // followed — a link planted at a name is a change to this tree.
            let Ok(meta) = std::fs::symlink_metadata(&path) else {
                continue;
            };
            let relative = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .display()
                .to_string();
            if meta.is_dir() {
                out.insert(format!("{relative}/"), 0);
                walk(&path, root, out);
            } else {
                let bytes = std::fs::read(&path).unwrap_or_default();
                out.insert(relative, fnv1a(&bytes));
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(root, root, &mut out);
    out
}

fn fnv1a(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

/// The candidates `profile.rs` produces for this home, which is the same call the survey
/// makes. Nothing here builds a profile by hand: what apply receives has to be what
/// detection offered, or the test would be proving something about a fixture.
fn candidates(home: &Path) -> Vec<ImportCandidate> {
    agent_runtime::profile::import_candidates_in(Some(home))
}

fn candidate(home: &Path, id: &str) -> ImportCandidate {
    candidates(home)
        .into_iter()
        .find(|c| c.profile.id == id)
        .unwrap_or_else(|| panic!("{id} was not offered by import_candidates_in"))
}

fn wrote(item: &onboarding::AppliedItem) -> &str {
    match &item.outcome {
        ApplyOutcome::Wrote { path } => path,
        ApplyOutcome::Failed { reason } => {
            panic!("{} was not applied: {reason}", item.label)
        }
    }
}

#[test]
fn declining_every_item_changes_nothing_on_disk() {
    let fixture = Fixture::new();
    // A home with something to import in it, so the declining is a decision rather than
    // an empty machine: two Claude accounts and a folder one of them has been run in.
    fixture.write(".claude-work/history.jsonl", "");
    fixture.write(".claude-personal/history.jsonl", "");
    fixture.mkdir("code/widget-service");

    let before = digest(fixture.path());
    assert!(
        before.len() > 3,
        "the fixture has nothing in it, so this test compares nothing: {before:?}"
    );

    // Everything unticked. Not "an empty machine" — the caller had two profiles and a
    // folder on the screen and said no to all of them.
    let applied = fixture.apply(&Choices::default(), &fixture.profiles());

    assert!(
        applied.items.is_empty(),
        "declining everything must report nothing applied: {:?}",
        applied.items
    );
    assert!(
        applied.profiles.is_none(),
        "nothing was accepted, so nothing may be put in force"
    );
    assert!(
        !fixture.profiles_path().exists(),
        "an import that was declined must not create an agents.toml at all"
    );

    let after = digest(fixture.path());
    let changed: Vec<String> = before
        .iter()
        .filter(|(path, hash)| after.get(*path) != Some(hash))
        .map(|(path, _)| path.clone())
        .chain(
            after
                .keys()
                .filter(|path| !before.contains_key(*path))
                .map(|path| format!("{path} (new)")),
        )
        .collect();
    assert!(
        changed.is_empty(),
        "declining every item changed these files:\n  {}",
        changed.join("\n  ")
    );
}

#[test]
fn two_claude_installs_become_two_profiles_that_do_not_share_an_account() {
    let _env = environment();
    let fixture = Fixture::new();
    // Two accounts as they are actually spelled on a machine that has two: a config
    // directory each, each carrying the session store `profile.rs` looks for.
    fixture.write(".claude-work/history.jsonl", "");
    fixture.write(".claude-personal/history.jsonl", "");

    let work = candidate(fixture.path(), "claude-work");
    let personal = candidate(fixture.path(), "claude-personal");

    let choices = Choices {
        profiles: vec![work.profile.clone(), personal.profile.clone()],
        folders: Vec::new(),
    };
    let applied = fixture.apply(&choices, &fixture.profiles());
    assert_eq!(applied.items.len(), 2, "one row per install: {applied:?}");

    // Read back from the file rather than from the value in memory: what decides which
    // account runs is what `ProfileConfig::read` finds on the next launch.
    let written = ProfileConfig::read(&fixture.profiles_path()).expect("the file should parse");
    assert_eq!(
        written.default_profile.as_deref(),
        Some("claude"),
        "adopting a work account must not silently become running as it"
    );

    // The variable that decides the account, ambient in the parent — which is the
    // situation `ACCOUNT_SELECTING_VARS` exists for: Tervin launched from a shell where
    // one account is already selected.
    std::env::set_var("CLAUDE_CONFIG_DIR", "/tmp/tervin-ambient-account");

    for (id, expected) in [
        ("claude-work", fixture.path().join(".claude-work")),
        ("claude-personal", fixture.path().join(".claude-personal")),
    ] {
        let profile = written
            .get(id)
            .unwrap_or_else(|| panic!("{id} is not in the written profile set"));
        let env = profile.resolved_env();
        let selected: Vec<&(String, String)> = env
            .iter()
            .filter(|(k, _)| k == "CLAUDE_CONFIG_DIR")
            .collect();
        assert_eq!(
            selected.len(),
            1,
            "{id} must decide its account exactly once, or the order of application \
             decides it instead: {env:?}"
        );
        assert_eq!(
            Path::new(&selected[0].1),
            expected,
            "{id} must run under its own configuration directory"
        );
        assert!(
            !selected[0].1.contains("tervin-ambient-account"),
            "{id} inherited the ambient account: {:?}",
            selected[0]
        );
    }

    std::env::remove_var("CLAUDE_CONFIG_DIR");
}

#[test]
fn an_imported_alias_carrying_a_key_stores_the_name_and_not_the_value() {
    let _env = environment();
    // A real interactive zsh reading a real rc file. `candidates_from_aliases` runs
    // `$SHELL -ic alias`, and an alias is a shell feature — there is nothing here that
    // could be stood in for without testing something other than the thing that reads a
    // user's actual setup.
    if !Path::new("/bin/zsh").is_file() {
        eprintln!("skipped: /bin/zsh is not on this machine, and the alias reader needs one");
        return;
    }

    let fixture = Fixture::new();
    let zdotdir = fixture.mkdir("zdotdir");
    // The shape people actually have, key and all. The value is the thing that must not
    // reach disk, so it is written here in full and searched for below.
    const KEY: &str = "sk-ant-not-a-real-key-tervin-test";
    fixture.write(
        "zdotdir/.zshrc",
        &format!(
            "alias claude-tervintest='ANTHROPIC_API_KEY={KEY} \
             CLAUDE_CONFIG_DIR=~/.claude-tervintest claude'\n"
        ),
    );

    std::env::set_var("SHELL", "/bin/zsh");
    std::env::set_var("ZDOTDIR", &zdotdir);
    let found = candidates(fixture.path())
        .into_iter()
        .find(|c| c.profile.id == "claude-tervintest");
    std::env::remove_var("ZDOTDIR");

    let candidate = found.expect(
        "the alias reader found no `claude-tervintest` in an interactive zsh that was \
         given a .zshrc containing it",
    );
    // The property that has to survive being carried across, asserted before applying so
    // a failure says which half broke.
    assert_eq!(
        candidate.profile.secrets_from_env,
        vec!["ANTHROPIC_API_KEY".to_string()],
        "the key must arrive as a name to read from the environment"
    );

    let choices = Choices {
        profiles: vec![candidate.profile.clone()],
        folders: Vec::new(),
    };
    let applied = fixture.apply(&choices, &fixture.profiles());
    assert_eq!(applied.items.len(), 1);
    wrote(&applied.items[0]);

    let text = std::fs::read_to_string(fixture.profiles_path()).expect("the file should be there");
    assert!(
        !text.contains(KEY),
        "the value reached disk, which is the failure this whole path exists to \
         prevent:\n{text}"
    );
    assert!(
        text.contains("ANTHROPIC_API_KEY"),
        "the name has to be kept, or the profile cannot say where its value comes \
         from:\n{text}"
    );
    assert!(
        text.contains(".claude-tervintest"),
        "the setting that distinguishes the account must survive:\n{text}"
    );

    // And the summary line the user reads is not a place the value leaks either.
    let detail = applied.items[0].detail.clone().unwrap_or_default();
    assert!(
        !detail.contains(KEY) && !format!("{:?}", applied.items[0].outcome).contains(KEY),
        "the value must not reach the summary: {detail}"
    );
}

#[test]
fn applying_reports_the_abbreviated_path_of_every_file_it_wrote() {
    let _env = environment();
    let fixture = Fixture::new();
    fixture.write(".claude-work/history.jsonl", "");
    let folder = fixture.mkdir("code/widget-service");

    // The home the abbreviation resolves against. `paths::abbreviate` reads it through
    // `dirs::home_dir`, which is what makes this the only way to assert the `~` — and
    // asserting the `~` is the point: `paths.rs` refuses to let a location be written
    // down anywhere, because it differs by platform.
    let real_home = std::env::var("HOME").ok();
    std::env::set_var("HOME", fixture.path());

    let profile = candidate(fixture.path(), "claude-work").profile;
    let choices = Choices {
        profiles: vec![profile.clone()],
        folders: vec![folder.display().to_string()],
    };
    let applied = fixture.apply(&choices, &fixture.profiles());

    assert_eq!(applied.items.len(), 2, "one row each: {applied:?}");
    let profile_row = &applied.items[0];
    let folder_row = &applied.items[1];

    assert_eq!(
        wrote(profile_row),
        tervin_core::paths::abbreviate(&fixture.profiles_path()),
        "the profile row must name the file the profile set went into"
    );
    assert_eq!(
        wrote(folder_row),
        tervin_core::paths::abbreviate(&fixture.store_path()),
        "the folder row must name the database the recent list lives in"
    );

    for item in &applied.items {
        let reported = wrote(item);
        assert!(
            reported.starts_with("~/"),
            "{} reported {reported}, which is the absolute path rather than the \
             abbreviated one",
            item.label
        );
        // The strong half: the path it printed is the file it wrote, so a reader can
        // open it. A `~` is display-only, so it is expanded here rather than opened.
        let on_disk = fixture.path().join(reported.trim_start_matches("~/"));
        assert!(
            on_disk.is_file(),
            "{} reported {reported}, which is not a file: {}",
            item.label,
            on_disk.display()
        );
    }

    match real_home {
        Some(home) => std::env::set_var("HOME", home),
        None => std::env::remove_var("HOME"),
    }

    // And the writes are real, not merely reported. The profile is in the file the row
    // named, and the folder is in the list the jump surface reads.
    let written = ProfileConfig::read(&fixture.profiles_path()).expect("the file should parse");
    assert!(written.get("claude-work").is_some());
    let recent: Vec<String> = fixture
        .store
        .recent_directories()
        .expect("the recent list should be readable")
        .into_iter()
        .map(|d| d.path)
        .collect();
    assert_eq!(recent, vec![folder.display().to_string()]);
}

#[test]
fn a_profile_crosses_back_from_the_screen_as_the_profile_that_was_offered() {
    // The round trip the flow actually makes: the survey serialises a candidate, the
    // screen holds it and sends back the ones left ticked, and this is where they are
    // read. A field that survives only one direction would be lost in silence, and
    // `secrets_from_env` is the one that matters — it is the whole of what keeps a key
    // out of `agents.toml`, and a profile that arrived here without it would simply
    // stop naming the variable to read at launch.
    let fixture = Fixture::new();
    fixture.write(".claude-work/history.jsonl", "");

    let mut offered = candidate(fixture.path(), "claude-work").profile;
    offered.secrets_from_env = vec!["ANTHROPIC_API_KEY".to_string()];

    let sent = serde_json::json!({
        "profiles": [serde_json::to_value(&offered).expect("the survey must serialise it")],
        "folders": [],
    });
    let choices: Choices = serde_json::from_value(sent).expect("the screen's answer must parse");

    assert_eq!(
        choices.profiles,
        vec![offered],
        "what comes back has to be the profile that went out, field for field"
    );
}

#[test]
fn a_folder_that_moved_since_the_survey_is_reported_rather_than_remembered() {
    let fixture = Fixture::new();
    let gone = fixture.path().join("code/moved-away");

    let choices = Choices {
        profiles: Vec::new(),
        folders: vec![gone.display().to_string()],
    };
    let applied = fixture.apply(&choices, &fixture.profiles());

    match &applied.items[0].outcome {
        ApplyOutcome::Failed { reason } => assert!(
            reason.contains("not a directory"),
            "the row has to say why: {reason}"
        ),
        other => panic!("a folder that is not there must not be remembered: {other:?}"),
    }
    assert!(
        fixture
            .store
            .recent_directories()
            .expect("readable")
            .is_empty(),
        "a jump-list row that opens nothing is worse than one that was never offered"
    );
}

#[test]
fn a_project_name_decodes_to_the_folder_that_is_actually_there() {
    let fixture = Fixture::new();
    // A folder whose name carries a dash, under a temporary directory whose own name
    // carries a dot. Both are spelled `-` in a project entry, so this is the case a
    // rule cannot decide and the filesystem has to.
    let real = fixture.mkdir("code/widget-service");
    fixture.mkdir(&format!(
        ".claude/projects/{}",
        real.display().to_string().replace(['/', '.'], "-")
    ));
    // A folder that was worked in and has since been deleted. It is not offered at all:
    // what this list is for is opening things.
    fixture.mkdir(".claude/projects/-Users-nobody-gone");

    let survey = onboarding::survey(onboarding::SurveyInputs {
        home: Some(fixture.path()),
        shell_dir: fixture.path(),
        discovered: &[],
        index_root: None,
        index_truncated: false,
    });

    let folders = survey.folders.expect("the folder list should be there");
    let paths: Vec<&str> = folders.iter().map(|f| f.path.as_str()).collect();
    assert_eq!(
        paths,
        vec![real.display().to_string().as_str()],
        "only folders that exist may be offered"
    );
    assert!(
        folders[0].source.ends_with(".claude/projects"),
        "each folder has to name where Tervin learned about it: {}",
        folders[0].source
    );
}

/// The decoder asks about paths; it does not list directories.
///
/// Not a style point. It listed every directory along the way, so resolving one entry
/// under the home directory listed the whole of it and an entry beginning `-Volumes-`
/// listed every mounted share — which on macOS is a burst of permission prompts for
/// Downloads, Documents and network volumes, raised by a survey the user cannot connect
/// to anything they just did.
///
/// A directory with mode `0o111` is that situation in miniature and a real one rather
/// than a stand-in: the kernel permits traversal and `stat` of a name you already know,
/// and refuses `read_dir`. An implementation that lists cannot find what is inside; one
/// that asks can. So this fails against the code it replaced, which is the only way a
/// test of this claim is worth having.
#[test]
#[cfg(unix)]
fn a_folder_is_found_without_listing_the_directory_that_holds_it() {
    use std::os::unix::fs::PermissionsExt;

    let fixture = Fixture::new();
    let real = fixture.mkdir("code/unlistable/widget");
    let closed = fixture.path().join("code").join("unlistable");
    fixture.mkdir(&format!(
        ".claude/projects/{}",
        real.display().to_string().replace(['/', '.'], "-")
    ));

    // Searchable, not readable. Restored before any assertion runs, so a failure here
    // does not leave a directory the fixture's own cleanup cannot remove.
    std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o111))
        .expect("the fixture directory should be chmod-able");
    let listable = std::fs::read_dir(&closed).is_ok();
    let survey = onboarding::survey(onboarding::SurveyInputs {
        home: Some(fixture.path()),
        shell_dir: fixture.path(),
        discovered: &[],
        index_root: None,
        index_truncated: false,
    });
    std::fs::set_permissions(&closed, std::fs::Permissions::from_mode(0o755))
        .expect("the fixture directory should be chmod-able back");

    // Root ignores the mode bits, so under `sudo cargo test` the directory is listable
    // and this proves nothing. Said rather than silently passing.
    if listable {
        eprintln!("skipped: this process can list a 0o111 directory, so it is likely root");
        return;
    }

    let paths: Vec<String> = survey
        .folders
        .unwrap_or_default()
        .iter()
        .map(|f| f.path.clone())
        .collect();
    assert_eq!(
        paths,
        vec![real.display().to_string()],
        "the folder is reachable by name, so it must be offered without the holding \
         directory ever being listed"
    );
}
