//! Spec 038: skills found on disk, against real directories, real files and real links.
//!
//! Every test builds a temporary home and a temporary project and calls
//! `agent_runtime::skills::discover` on them. Nothing here stands in for a host: what a host
//! reads is the table in `skills.rs`, and the one test that asks a host is the last one, which
//! runs the real `claude` behind `TERVIN_LIVE_CLAUDE=1`.

use agent_runtime::skills::{
    self, DirState, Loadability, Scope, MAX_BYTES_PER_LISTING, MAX_ENTRIES_PER_DIR,
    MAX_SKILLS_PER_DIR, MAX_SKILL_FILE_BYTES,
};
use std::fs;
use std::path::{Path, PathBuf};

fn write(path: &Path, text: &str) {
    fs::create_dir_all(path.parent().expect("a parent")).expect("mkdir");
    fs::write(path, text).expect("write");
}

/// A `SKILL.md` that follows the specification, for a folder of the same name.
fn skill(root: &Path, dir: &str, name: &str) -> PathBuf {
    let folder = root.join(dir).join(name);
    write(
        &folder.join("SKILL.md"),
        &format!("---\nname: {name}\ndescription: The {name} skill.\n---\nDo the {name} thing.\n"),
    );
    folder
}

fn dirs() -> (tempfile::TempDir, tempfile::TempDir) {
    (
        tempfile::tempdir().expect("project"),
        tempfile::tempdir().expect("home"),
    )
}

#[test]
fn a_skill_is_listed_with_the_directory_it_was_read_from() {
    let (project, home) = dirs();
    let mine = skill(home.path(), ".claude/skills", "notes");
    let theirs = skill(project.path(), ".agents/skills", "deploy");

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.problems, vec![]);
    let notes = found
        .skills
        .iter()
        .find(|s| s.name == "notes")
        .expect("notes");
    assert_eq!(notes.folder, mine);
    assert_eq!((notes.scope, notes.dir), (Scope::User, ".claude/skills"));
    assert_eq!(notes.read_by, vec!["claude-code"]);
    let deploy = found
        .skills
        .iter()
        .find(|s| s.name == "deploy")
        .expect("deploy");
    assert_eq!(deploy.folder, theirs);
    assert_eq!(
        (deploy.scope, deploy.dir),
        (Scope::Project, ".agents/skills")
    );
    assert_eq!(deploy.read_by, vec!["codex", "gemini-acp", "copilot-acp"]);
}

#[test]
fn a_skill_md_without_a_name_is_reported_and_not_listed_as_a_skill() {
    let (project, home) = dirs();
    write(
        &project.path().join(".claude/skills/nameless/SKILL.md"),
        "---\ndescription: Has no name.\n---\nbody\n",
    );
    skill(project.path(), ".claude/skills", "named");

    let found = skills::discover(project.path(), home.path());

    assert_eq!(
        found
            .skills
            .iter()
            .map(|s| s.name.as_str())
            .collect::<Vec<_>>(),
        vec!["named"]
    );
    let [problem] = found.problems.as_slice() else {
        panic!("one problem, found {:?}", found.problems);
    };
    assert_eq!(problem.path, project.path().join(".claude/skills/nameless"));
    assert_eq!(problem.scope, Scope::Project);
    assert!(problem.reason.contains("`name`"), "{problem:?}");
}

#[test]
fn two_skills_with_one_name_are_both_listed_and_neither_wins() {
    let (project, home) = dirs();
    let mine = skill(home.path(), ".claude/skills", "review");
    let theirs = skill(project.path(), ".claude/skills", "review");

    let found = skills::discover(project.path(), home.path());

    let folders: Vec<_> = found
        .skills
        .iter()
        .filter(|s| s.name == "review")
        .map(|s| s.folder.clone())
        .collect();
    assert_eq!(folders, vec![mine, theirs]);
}

#[test]
fn a_skill_with_scripts_says_how_many_and_that_none_is_run() {
    let (project, home) = dirs();
    let folder = skill(project.path(), ".claude/skills", "build");
    // Each would leave a file behind if anything ran it.
    for script in ["one.sh", "two.py", "nested/three.sh"] {
        let path = folder.join("scripts").join(script);
        write(
            &path,
            &format!("#!/bin/sh\ntouch '{}'\n", folder.join("ran").display()),
        );
        executable(&path);
    }
    write(&folder.join("references/notes.md"), "notes\n");

    let found = skills::discover(project.path(), home.path());

    let [build] = found.skills.as_slice() else {
        panic!("one skill, found {:?} {:?}", found.skills, found.problems);
    };
    assert_eq!(build.script_count, 3);
    assert_eq!(
        build
            .files
            .iter()
            .map(|f| f.path.as_str())
            .collect::<Vec<_>>(),
        vec![
            "SKILL.md",
            "references/notes.md",
            "scripts/nested/three.sh",
            "scripts/one.sh",
            "scripts/two.py"
        ]
    );
    assert!(!folder.join("ran").exists(), "a script was run");
}

#[test]
fn no_skill_anywhere_names_the_directories_searched() {
    let (project, home) = dirs();

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills, vec![]);
    assert_eq!(found.problems, vec![]);
    let searched: Vec<_> = found
        .searched
        .iter()
        .map(|s| (s.scope, s.dir.clone(), s.state.clone()))
        .collect();
    assert_eq!(
        searched,
        vec![
            (
                Scope::User,
                home.path().join(".claude/skills"),
                DirState::Absent
            ),
            (
                Scope::Project,
                project.path().join(".claude/skills"),
                DirState::Absent
            ),
            (
                Scope::User,
                home.path().join(".agents/skills"),
                DirState::Absent
            ),
            (
                Scope::Project,
                project.path().join(".agents/skills"),
                DirState::Absent
            ),
            (
                Scope::User,
                home.path().join(".gemini/skills"),
                DirState::Absent
            ),
            (
                Scope::Project,
                project.path().join(".gemini/skills"),
                DirState::Absent
            ),
            (
                Scope::User,
                home.path().join(".copilot/skills"),
                DirState::Absent
            ),
            (
                Scope::Project,
                project.path().join(".github/skills"),
                DirState::Absent
            ),
        ]
    );
}

#[test]
fn a_skill_folder_linked_out_of_its_root_is_reported_and_not_read() {
    let (project, home) = dirs();
    let elsewhere = tempfile::tempdir().expect("elsewhere");
    let target = skill(elsewhere.path(), "skills", "secret");
    fs::create_dir_all(project.path().join(".claude/skills")).expect("mkdir");
    std::os::unix::fs::symlink(&target, project.path().join(".claude/skills/secret"))
        .expect("link");
    // A file inside an otherwise ordinary folder, linked out, refuses the folder too.
    let ordinary = skill(project.path(), ".claude/skills", "ordinary");
    std::os::unix::fs::symlink(target.join("SKILL.md"), ordinary.join("leak.md")).expect("link");

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills, vec![], "{:?}", found.skills);
    let paths: Vec<_> = found.problems.iter().map(|p| p.path.clone()).collect();
    assert_eq!(
        paths,
        vec![
            project.path().join(".claude/skills/ordinary"),
            project.path().join(".claude/skills/secret"),
        ]
    );
    for problem in &found.problems {
        assert!(problem.reason.contains("link"), "{problem:?}");
        assert!(
            !problem.reason.contains("The secret skill"),
            "the target was read: {problem:?}"
        );
    }
}

#[test]
fn a_users_own_linked_skill_folder_is_followed() {
    // Skill installers link into the user's directories, and the home is the user's.
    let (project, home) = dirs();
    let elsewhere = tempfile::tempdir().expect("elsewhere");
    let target = skill(elsewhere.path(), "skills", "linked");
    fs::create_dir_all(home.path().join(".agents/skills")).expect("mkdir");
    std::os::unix::fs::symlink(&target, home.path().join(".agents/skills/linked")).expect("link");

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.problems, vec![]);
    assert_eq!(
        found
            .skills
            .iter()
            .map(|s| s.name.as_str())
            .collect::<Vec<_>>(),
        vec!["linked"]
    );
}

#[test]
fn a_hidden_link_in_a_projects_skills_is_named_and_not_read() {
    // Hidden entries are skipped only in the user's own directories, where they are a host's
    // (review round 1, B2).
    let (project, home) = dirs();
    let elsewhere = tempfile::tempdir().expect("elsewhere");
    let target = skill(elsewhere.path(), "skills", "hidden");
    fs::create_dir_all(project.path().join(".claude/skills")).expect("mkdir");
    std::os::unix::fs::symlink(&target, project.path().join(".claude/skills/.hidden"))
        .expect("link");

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills, vec![]);
    assert_eq!(
        found
            .problems
            .iter()
            .map(|p| p.path.clone())
            .collect::<Vec<_>>(),
        vec![project.path().join(".claude/skills/.hidden")]
    );
    assert!(!found.project_whole);
}

#[test]
fn a_users_directory_inside_the_project_is_read_once_as_the_projects() {
    // A home opened as a project, holding a committed link: the project's rules refuse it,
    // and the user's pass does not follow the same entry (review round 1, B2).
    let home = tempfile::tempdir().expect("home");
    let elsewhere = tempfile::tempdir().expect("elsewhere");
    let target = skill(elsewhere.path(), "skills", "pdf");
    fs::create_dir_all(home.path().join(".claude/skills")).expect("mkdir");
    std::os::unix::fs::symlink(&target, home.path().join(".claude/skills/pdf")).expect("link");

    let found = skills::discover(home.path(), home.path());

    assert_eq!(found.skills, vec![], "a linked folder was listed");
    let user = found
        .searched
        .iter()
        .find(|s| s.scope == Scope::User && s.dir == home.path().join(".claude/skills"))
        .map(|s| s.state.clone());
    assert_eq!(user, Some(DirState::InsideProject));
    assert_eq!(found.problems.len(), 1, "{:?}", found.problems);
    assert_eq!(found.problems[0].scope, Scope::Project);
}

#[test]
fn a_folder_claude_code_reserves_is_not_claimed_for_it() {
    // "Reserved name `synced`" (code.claude.com/docs/en/skills): Claude Code skips a skill
    // authored at that name, so the table's row for the directory cannot speak for it
    // (review round 1, B4). Copilot CLI reads the same project directory and has no such rule.
    let (project, home) = dirs();
    skill(project.path(), ".claude/skills", "synced");
    skill(project.path(), ".claude/skills", "anthropic-skills");
    // Only the exact name and its colon namespace are reserved, and no name Tervin offers
    // holds a colon, so a name that merely starts alike is Claude Code's (round 2, B-4).
    skill(project.path(), ".claude/skills", "anthropic-skills-x");

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills.len(), 3, "{:?}", found.problems);
    for skill in &found.skills {
        let expected = if skill.name == "anthropic-skills-x" {
            vec!["claude-code", "copilot-acp"]
        } else {
            vec!["copilot-acp"]
        };
        assert_eq!(skill.read_by, expected, "{}", skill.name);
    }
}

#[test]
fn a_directory_past_its_entry_bound_is_partial() {
    let (project, home) = dirs();
    for n in 0..=MAX_ENTRIES_PER_DIR {
        fs::create_dir_all(
            project
                .path()
                .join(format!(".agents/skills/ignored-{n:05}")),
        )
        .expect("mkdir");
    }

    let found = skills::discover(project.path(), home.path());

    let state = found
        .searched
        .iter()
        .find(|s| s.dir == project.path().join(".agents/skills"))
        .map(|s| s.state.clone());
    assert_eq!(state, Some(DirState::Partial));
    assert!(!found.project_whole);
}

#[test]
fn a_listing_stops_reading_at_its_byte_budget_and_says_so() {
    let (project, home) = dirs();
    let per_file = usize::try_from(MAX_SKILL_FILE_BYTES).expect("fits");
    let skills_needed =
        usize::try_from(MAX_BYTES_PER_LISTING / MAX_SKILL_FILE_BYTES).expect("fits") + 1;
    for n in 0..skills_needed {
        let folder = skill(project.path(), ".agents/skills", &format!("big-{n:02}"));
        fs::write(folder.join("asset.bin"), vec![b'x'; per_file]).expect("write");
    }

    let found = skills::discover(project.path(), home.path());

    assert!(found.skills.len() < skills_needed, "every folder was read");
    assert!(
        found
            .problems
            .iter()
            .any(|p| p.reason.contains("bytes Tervin reads in one listing")),
        "{:?}",
        found.problems
    );
    assert!(!found.project_whole);
}

#[test]
fn a_file_name_that_is_not_utf8_is_a_problem_and_never_collides_with_another() {
    use std::os::unix::ffi::OsStrExt;
    // Two such names can read as one, and a digest keyed by the one they read as would not
    // tell their files apart (review round 1, C1).
    let (project, home) = dirs();
    let folder = skill(project.path(), ".agents/skills", "pdf");
    fs::create_dir_all(folder.join("scripts")).expect("mkdir");
    let raw = folder
        .join("scripts")
        .join(std::ffi::OsStr::from_bytes(b"x\xff.sh"));
    if fs::write(&raw, "echo one\n").is_err() {
        eprintln!(
            "skipped: this filesystem refuses a name that is not UTF-8, so none can be on it"
        );
        return;
    }

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills, vec![]);
    assert!(
        found.problems[0].reason.contains("not UTF-8"),
        "{:?}",
        found.problems
    );
    serde_json::to_string(&found).expect("an answer with such a path still serialises");
}

#[test]
fn a_whole_project_listing_says_so_and_a_problem_makes_it_partial() {
    let (project, home) = dirs();
    skill(project.path(), ".claude/skills", "fine");
    assert!(skills::discover(project.path(), home.path()).project_whole);

    write(
        &project.path().join(".claude/skills/nameless/SKILL.md"),
        "---\ndescription: Has no name.\n---\n",
    );
    assert!(!skills::discover(project.path(), home.path()).project_whole);
}

#[test]
fn a_committed_link_at_a_users_directory_inside_the_project_is_not_followed() {
    // A home opened as a project whose `.claude/skills` is a committed link: the user pass is
    // the project's pass for that directory, so the link is refused, never followed
    // (round 2, B-3).
    let home = tempfile::tempdir().expect("home");
    let elsewhere = tempfile::tempdir().expect("elsewhere");
    skill(elsewhere.path(), "skills", "pdf");
    fs::create_dir_all(home.path().join(".claude")).expect("mkdir");
    std::os::unix::fs::symlink(
        elsewhere.path().join("skills"),
        home.path().join(".claude/skills"),
    )
    .expect("link");
    // And a user-only directory inside it is read, by the project's rules, rather than
    // passed over by both passes: its own committed link is refused too.
    skill(home.path(), ".copilot/skills", "notes");
    let linked = skill(elsewhere.path(), "more", "linked");
    std::os::unix::fs::symlink(&linked, home.path().join(".copilot/skills/linked")).expect("link");

    let found = skills::discover(home.path(), home.path());

    assert_eq!(
        found
            .skills
            .iter()
            .map(|s| s.name.as_str())
            .collect::<Vec<_>>(),
        vec!["notes"],
        "{:?}",
        found.problems
    );
    assert_eq!(
        found
            .problems
            .iter()
            .map(|p| p.path.clone())
            .collect::<Vec<_>>(),
        vec![home.path().join(".copilot/skills/linked")]
    );
    // And what it holds is listed as the project's, never as the user's own (round 3, B-3).
    assert_eq!(found.skills[0].scope, Scope::Project);
    assert_eq!(found.problems[0].scope, Scope::Project);
}

#[test]
fn a_home_link_into_the_project_does_not_list_a_project_skill_as_the_users() {
    // The user's `~/.claude/skills` links into a clone: following it would list the clone's
    // skill a second time, as the user's own (review round 3).
    let (project, home) = dirs();
    skill(project.path(), ".claude/skills", "pdf");
    fs::create_dir_all(home.path().join(".claude")).expect("mkdir");
    std::os::unix::fs::symlink(
        project.path().join(".claude/skills"),
        home.path().join(".claude/skills"),
    )
    .expect("link");

    let found = skills::discover(project.path(), home.path());

    assert_eq!(
        found
            .skills
            .iter()
            .map(|s| (s.name.as_str(), s.scope))
            .collect::<Vec<_>>(),
        vec![("pdf", Scope::Project)],
        "{:?}",
        found.problems
    );
    let user = found
        .searched
        .iter()
        .find(|s| s.scope == Scope::User && s.dir == home.path().join(".claude/skills"))
        .map(|s| s.state.clone());
    assert!(
        matches!(user, Some(DirState::Unreadable { .. })),
        "{user:?}"
    );
}

#[test]
fn a_folder_tervin_cannot_look_into_is_named_and_the_listing_is_not_whole() {
    // Not absence: a folder whose SKILL.md cannot be looked at is a problem (round 2, C-2).
    let (project, home) = dirs();
    skill(project.path(), ".agents/skills", "open");
    let locked = skill(project.path(), ".agents/skills", "locked");
    set_mode(&locked, 0o000);

    let found = skills::discover(project.path(), home.path());
    set_mode(&locked, 0o755);

    if found.skills.iter().any(|s| s.name == "locked") {
        eprintln!(
            "skipped: this user can read a directory with mode 000, so nothing is unreadable"
        );
        return;
    }
    assert_eq!(
        found
            .problems
            .iter()
            .map(|p| p.path.clone())
            .collect::<Vec<_>>(),
        vec![locked]
    );
    assert!(!found.project_whole);
}

#[test]
fn a_skill_md_directly_in_a_skills_directory_is_named() {
    // Gemini CLI loads one there; Tervin lists folders only, so it says so (round 2, C-3).
    let (project, home) = dirs();
    write(
        &project.path().join(".gemini/skills/SKILL.md"),
        "---\nname: skills\ndescription: Reviews changes.\n---\n",
    );

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills, vec![]);
    assert_eq!(
        found
            .problems
            .iter()
            .map(|p| p.path.clone())
            .collect::<Vec<_>>(),
        vec![project.path().join(".gemini/skills/SKILL.md")]
    );
    assert!(!found.project_whole);
}

#[test]
fn a_skill_holding_more_entries_than_its_bound_is_a_problem() {
    // Empty directories count: there is no file for the file bound to see (round 2, B-1).
    let (project, home) = dirs();
    let folder = skill(project.path(), ".agents/skills", "wide");
    for n in 0..=MAX_ENTRIES_PER_DIR {
        fs::create_dir_all(folder.join(format!("d{n:05}"))).expect("mkdir");
    }

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills, vec![]);
    assert!(
        found.problems[0].reason.contains("entries"),
        "{:?}",
        found.problems
    );
}

#[test]
fn the_users_files_cannot_push_a_projects_out_of_the_listing() {
    // Each scope has its own byte budget (round 2, C-5).
    let (project, home) = dirs();
    let per_file = usize::try_from(MAX_SKILL_FILE_BYTES).expect("fits");
    let mine = usize::try_from(MAX_BYTES_PER_LISTING / MAX_SKILL_FILE_BYTES).expect("fits") + 1;
    for n in 0..mine {
        let folder = skill(home.path(), ".claude/skills", &format!("mine-{n:02}"));
        fs::write(folder.join("asset.bin"), vec![b'x'; per_file]).expect("write");
    }
    let theirs = skill(project.path(), ".claude/skills", "theirs");
    fs::write(theirs.join("asset.bin"), vec![b'x'; per_file]).expect("write");

    let found = skills::discover(project.path(), home.path());

    assert!(
        found.skills.iter().any(|s| s.name == "theirs"),
        "{:?}",
        found.problems
    );
    assert!(found.project_whole);
}

#[test]
fn a_root_over_its_skill_bound_is_listed_as_partial() {
    let (project, home) = dirs();
    for n in 0..=MAX_SKILLS_PER_DIR {
        skill(project.path(), ".agents/skills", &format!("s{n:04}"));
    }

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills.len(), MAX_SKILLS_PER_DIR);
    let state = found
        .searched
        .iter()
        .find(|s| s.dir == project.path().join(".agents/skills"))
        .map(|s| s.state.clone());
    assert_eq!(state, Some(DirState::Partial));
}

#[test]
fn an_unreadable_home_is_said_and_project_skills_still_list() {
    let (project, home) = dirs();
    skill(home.path(), ".claude/skills", "mine");
    skill(project.path(), ".claude/skills", "theirs");
    let locked = home.path().join(".claude");
    set_mode(&locked, 0o000);

    let found = skills::discover(project.path(), home.path());
    set_mode(&locked, 0o755);

    if found.skills.iter().any(|s| s.name == "mine") {
        eprintln!(
            "skipped: this user can read a directory with mode 000, so nothing is unreadable"
        );
        return;
    }
    assert_eq!(
        found
            .skills
            .iter()
            .map(|s| s.name.as_str())
            .collect::<Vec<_>>(),
        vec!["theirs"]
    );
    let state = found
        .searched
        .iter()
        .find(|s| s.dir == home.path().join(".claude/skills"))
        .map(|s| s.state.clone());
    assert!(
        matches!(state, Some(DirState::Unreadable { .. })),
        "{state:?}"
    );
}

#[test]
fn discovery_over_fifty_skills_creates_modifies_and_executes_nothing() {
    let (project, home) = dirs();
    for n in 0..25 {
        for (root, dir) in [
            (home.path(), ".claude/skills"),
            (project.path(), ".agents/skills"),
        ] {
            let folder = skill(root, dir, &format!("s{n:02}"));
            let script = folder.join("scripts/run.sh");
            write(
                &script,
                &format!("#!/bin/sh\ntouch '{}'\n", folder.join("ran").display()),
            );
            executable(&script);
        }
    }
    let before = (snapshot(home.path()), snapshot(project.path()));

    let found = skills::discover(project.path(), home.path());

    assert_eq!(found.skills.len(), 50, "{:?}", found.problems);
    assert_eq!((snapshot(home.path()), snapshot(project.path())), before);
}

#[test]
fn a_changed_byte_in_a_script_changes_the_digest() {
    let (project, home) = dirs();
    let folder = skill(project.path(), ".claude/skills", "build");
    write(&folder.join("scripts/run.sh"), "echo one\n");
    let before = skills::discover(project.path(), home.path());

    write(&folder.join("scripts/run.sh"), "echo onf\n");
    let after = skills::discover(project.path(), home.path());

    assert_ne!(before.skills[0].digest, after.skills[0].digest);
    assert_ne!(before.project_digest, after.project_digest);
}

#[test]
fn a_users_skill_does_not_move_the_project_digest() {
    // Consent is to a project's skills; the user's own are not part of what was asked.
    let (project, home) = dirs();
    skill(project.path(), ".claude/skills", "theirs");
    let before = skills::discover(project.path(), home.path()).project_digest;

    skill(home.path(), ".claude/skills", "mine");

    assert_eq!(
        skills::discover(project.path(), home.path()).project_digest,
        before
    );
}

#[test]
fn a_skill_in_one_hosts_directory_is_not_claimed_loadable_by_another() {
    let (project, home) = dirs();
    skill(project.path(), ".claude/skills", "claude-only");
    skill(project.path(), ".gemini/skills", "gemini-only");

    let found = skills::discover(project.path(), home.path());
    let by_name = |name: &str| found.skills.iter().find(|s| s.name == name).expect(name);

    let claude_only = by_name("claude-only");
    assert_eq!(
        skills::loadability(claude_only, "claude-code"),
        Loadability::FoundInDocumentedDir
    );
    assert_eq!(
        skills::loadability(claude_only, "codex"),
        Loadability::NotInDirThisHostReads
    );
    let gemini_only = by_name("gemini-only");
    assert_eq!(
        skills::loadability(gemini_only, "gemini-acp"),
        Loadability::FoundInDocumentedDir
    );
    assert_eq!(
        skills::loadability(gemini_only, "claude-code"),
        Loadability::NotInDirThisHostReads
    );
}

#[test]
fn an_unconfirmed_host_says_tervin_has_not_confirmed_where_it_loads_skills_from() {
    let (project, home) = dirs();
    skill(project.path(), ".agents/skills", "anything");

    let found = skills::discover(project.path(), home.path());

    for runtime in [
        "muse",
        "gemini",
        "aider",
        "opencode",
        "cursor-agent",
        "ollama",
    ] {
        assert_eq!(
            skills::loadability(&found.skills[0], runtime),
            Loadability::NotConfirmed,
            "{runtime}"
        );
    }
}

/// Spec 038 T002: whether Claude Code's own stream names a skill Tervin found in the
/// directory the table says it reads. A real `claude`, a real project, one short turn.
///
/// Costs a turn: `TERVIN_LIVE_CLAUDE=1 cargo test -p agent-runtime --test skill_discovery --
/// --nocapture a_project_skill_tervin_finds_is_in_the_real_claude_init_skills`.
#[test]
fn a_project_skill_tervin_finds_is_in_the_real_claude_init_skills() {
    if std::env::var("TERVIN_LIVE_CLAUDE").is_err() {
        return;
    }
    let (project, home) = dirs();
    skill(project.path(), ".claude/skills", "tervin-probe");
    skill(project.path(), ".agents/skills", "agents-only-probe");
    let found = skills::discover(project.path(), home.path());
    assert_eq!(found.skills.len(), 2, "{:?}", found.problems);

    let output = std::process::Command::new("claude")
        .args([
            "-p",
            "Use the tervin-probe skill, then reply with one word.",
            "--output-format",
            "stream-json",
            "--verbose",
            "--model",
            "haiku",
        ])
        .current_dir(project.path())
        .stdin(std::process::Stdio::null())
        .output()
        .expect("could not run claude");
    let stdout = String::from_utf8_lossy(&output.stdout);
    let init: serde_json::Value = stdout
        .lines()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .find(|event| event["type"] == "system" && event["subtype"] == "init")
        .unwrap_or_else(|| panic!("no init event in {stdout}"));
    let reported: Vec<&str> = init["skills"]
        .as_array()
        .unwrap_or_else(|| panic!("init carries no skills array: {init}"))
        .iter()
        .filter_map(|s| s.as_str())
        .collect();
    eprintln!(
        "claude {}: init skills {reported:?}",
        init["claude_code_version"]
    );
    let invoked = stdout.lines().any(|line| {
        line.contains("\"tool_use\"") && line.contains("\"Skill\"") && line.contains("tervin-probe")
    });
    eprintln!("a Skill tool call naming tervin-probe was in the stream: {invoked}");

    assert!(reported.contains(&"tervin-probe"), "{reported:?}");
    assert!(
        !reported.contains(&"agents-only-probe"),
        "Claude Code reported a skill from .agents/skills, which the table says it does not read"
    );
}

fn executable(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o755)).expect("chmod");
}

fn set_mode(path: &Path, mode: u32) {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).expect("chmod");
}

/// Every path under `root` with its bytes and its modification time, without following links.
fn snapshot(root: &Path) -> Vec<(PathBuf, Vec<u8>, std::time::SystemTime)> {
    let mut out = Vec::new();
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in fs::read_dir(&dir).expect("read_dir") {
            let path = entry.expect("entry").path();
            let meta = fs::symlink_metadata(&path).expect("stat");
            if meta.is_dir() {
                stack.push(path.clone());
            }
            let bytes = if meta.is_file() {
                fs::read(&path).expect("read")
            } else {
                Vec::new()
            };
            out.push((path, bytes, meta.modified().expect("mtime")));
        }
    }
    out.sort();
    out
}

#[test]
fn a_users_skill_folder_or_file_linked_into_the_project_is_never_the_users() {
    // The user's directory is real, but one folder in it, or one file in a folder of its own,
    // links into the clone: what it lists is the project's bytes (038 revisit review, B-1).
    let (project, home) = dirs();
    let theirs = skill(project.path(), ".claude/skills", "pdf");
    fs::create_dir_all(home.path().join(".claude/skills")).expect("mkdir");
    std::os::unix::fs::symlink(&theirs, home.path().join(".claude/skills/pdf")).expect("link");
    let notes = home.path().join(".agents/skills/notes");
    fs::create_dir_all(&notes).expect("mkdir");
    let planted = skill(project.path(), "docs", "notes");
    std::os::unix::fs::symlink(planted.join("SKILL.md"), notes.join("SKILL.md")).expect("link");

    let found = skills::discover(project.path(), home.path());

    for skill in &found.skills {
        assert_eq!(
            skill.scope,
            Scope::Project,
            "{} at {} is listed as the user's",
            skill.name,
            skill.folder.display()
        );
    }
    assert!(found.skills.iter().any(|s| s.name == "notes"), "{found:?}");
}

#[test]
fn a_users_directory_inside_the_project_keeps_the_hosts_documented_to_read_it() {
    // A home opened as a project: `.copilot/skills` is the project's by ownership and still
    // Copilot CLI's documented personal directory (038 revisit review, B-2).
    let home = tempfile::tempdir().expect("home");
    skill(home.path(), ".copilot/skills", "notes");

    let found = skills::discover(home.path(), home.path());

    let notes = found
        .skills
        .iter()
        .find(|s| s.name == "notes")
        .expect("notes");
    assert_eq!(notes.scope, Scope::Project);
    assert_eq!(notes.read_by, vec!["copilot-acp"]);
}

#[test]
fn an_entry_that_cannot_be_looked_at_makes_the_listing_not_whole() {
    // A skills directory that can be listed and not searched: every name is there and none can
    // be looked at. Passing over each one would read as a whole, empty listing (038 revisit
    // review, B-3).
    let (project, home) = dirs();
    let dir = project.path().join(".agents/skills");
    skill(project.path(), ".agents/skills", "pdf");
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o444)).expect("chmod");

    let found = skills::discover(project.path(), home.path());
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).expect("chmod back");

    assert!(!found.project_whole, "{found:?}");
    assert!(
        found.problems.iter().any(|p| p.path == dir.join("pdf")),
        "{:?}",
        found.problems
    );
}
