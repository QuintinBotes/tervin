//! What each host says is installed, read through fixture CLIs named `claude`, `codex` and
//! `muse` (spec 004, US3). The fixtures are real executables on a test PATH, so these are real
//! subprocesses with real exit codes, real standard error and a real hang.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use tervin_app::host_plugins::{self, Host, HostAnswer, HostPlugins, PluginCell};
use tervin_core::binaries::{self, Located};

fn fixtures(variant: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures/host-plugins")
        .join(variant)
}

/// A PATH holding only `dirs`, resolved the way `binaries` resolves any PATH.
fn on_path(dirs: &[PathBuf]) -> impl Fn(Host) -> Located {
    let path: OsString = std::env::join_paths(dirs).expect("a joinable PATH");
    move |host| match binaries::resolve_in(host.binary(), &path) {
        Some(found) => Located::OnPath(found),
        None => Located::NotInstalled,
    }
}

fn read(dirs: &[PathBuf]) -> HostPlugins {
    host_plugins::read_with(&on_path(dirs), Duration::from_secs(10), None)
}

fn answer(read: &HostPlugins, host: Host) -> &HostAnswer {
    &read
        .hosts
        .iter()
        .find(|h| h.host == host)
        .expect("every host is answered for")
        .answer
}

fn cells<'a>(read: &'a HostPlugins, name: &str) -> Vec<&'a PluginCell> {
    read.rows
        .iter()
        .find(|row| row.name == name)
        .unwrap_or_else(|| panic!("no row for {name}"))
        .cells
        .iter()
        .collect()
}

#[test]
fn the_rows_equal_the_union_of_what_each_host_listed_with_the_host_each_cell_came_from() {
    let read = read(&[fixtures("listed")]);
    assert_eq!(answer(&read, Host::Claude), &HostAnswer::Listed);
    assert_eq!(answer(&read, Host::Codex), &HostAnswer::Listed);
    assert_eq!(answer(&read, Host::Muse), &HostAnswer::Listed);

    let names: Vec<&str> = read.rows.iter().map(|row| row.name.as_str()).collect();
    assert_eq!(
        names,
        [
            "cc-plugin-agents-md",
            "gmail",
            "godot",
            "orbit",
            "pdf",
            "probe",
            "probe-two",
            "review-voice",
            "stack",
            "unknot",
            "visualize",
        ],
        "one row per name any host listed, and nothing else"
    );

    let both = cells(&read, "review-voice");
    let hosts: Vec<(Host, &str)> = both.iter().map(|c| (c.host, c.version.as_str())).collect();
    assert_eq!(hosts, [(Host::Claude, "1.30.0"), (Host::Codex, "1.29.0")]);

    let only_codex = cells(&read, "gmail");
    assert_eq!(only_codex.len(), 1);
    assert_eq!(only_codex[0].host, Host::Codex);
}

#[test]
fn a_plugin_from_two_marketplaces_names_the_marketplace_in_each_cell() {
    let read = read(&[fixtures("listed")]);
    let visualize: Vec<(Host, Option<&str>)> = cells(&read, "visualize")
        .iter()
        .map(|c| (c.host, c.marketplace.as_deref()))
        .collect();
    assert_eq!(
        visualize,
        [
            (Host::Codex, Some("openai-bundled")),
            (Host::Codex, Some("openai-curated-remote")),
        ]
    );
}

#[test]
fn a_muse_cell_carries_what_muse_said_and_the_marketplace_its_folder_matches() {
    let read = read(&[fixtures("listed")]);
    let probe = cells(&read, "probe-two")[0].clone();
    assert_eq!(probe.host, Host::Muse);
    assert_eq!(probe.version, "0.0.2");
    assert!(probe.enabled);
    assert_eq!(probe.family.as_deref(), Some("claude-compatible"));
    assert_eq!(probe.marketplace.as_deref(), Some("team"));
    assert_eq!(
        probe.source_url.as_deref(),
        Some("https://example.org/team/plugins.git")
    );
    assert_eq!(probe.skills, ["hello"]);
    assert_eq!(
        probe.install_path, None,
        "the readers of an install path would find a second copy of Claude's plugin"
    );
    assert!(!cells(&read, "probe")[0].enabled);
    let had: Vec<_> = read
        .muse_marketplaces
        .iter()
        .flatten()
        .map(|m| (m.name.as_str(), m.url.as_deref()))
        .collect();
    assert_eq!(
        had,
        [("team", Some("https://example.org/team/plugins.git"))]
    );
}

/// As Settings reads: with a project, which is when Muse is asked what waits for review.
fn read_for_settings(dirs: &[PathBuf]) -> HostPlugins {
    let project = tempfile::tempdir().expect("a temporary directory");
    host_plugins::read_with(
        &on_path(dirs),
        Duration::from_secs(10),
        Some(project.path()),
    )
}

#[test]
fn only_what_muse_says_is_waiting_for_review_is_offered_for_it_with_what_it_runs() {
    // probe-two declares a hook, approved, and an MCP server, not. The list alone prints both.
    let settings = read_for_settings(&[fixtures("listed")]);
    let held: Vec<(&str, &str)> = cells(&settings, "probe-two")[0]
        .review
        .iter()
        .map(|c| (c.id.as_str(), c.runs.as_str()))
        .collect();
    assert_eq!(
        held,
        [(
            "plugin:probe-two:mcp_server:srv",
            r#"MCP server: ["node","${CLAUDE_PLUGIN_ROOT}/x.mjs"]"#
        )]
    );
    assert!(
        cells(&settings, "probe")[0].review.is_empty(),
        "Muse asks for no review of a disabled plugin's hook"
    );
    let another_reader = read(&[fixtures("listed")]);
    assert!(
        cells(&another_reader, "probe-two")[0].review.is_empty(),
        "only Settings asks"
    );
}

/// A `muse` that lists what the fixture lists and answers `inspect` with `inspect`.
fn muse_inspecting(inspect: &str) -> tempfile::TempDir {
    let dir = tempfile::tempdir().expect("a temporary directory");
    write_script(
        dir.path(),
        "muse",
        &format!(
            "case \"$*\" in \"plugins list --json\") cat '{}' ;; \"plugins inspect\"*) {inspect} ;; *) exit 1 ;; esac",
            fixtures("listed").join("muse-plugin-list.json").display()
        ),
    );
    dir
}

#[test]
fn a_muse_plugin_whose_review_state_was_not_read_offers_nothing_to_approve() {
    let dir = muse_inspecting("exit 1");
    let read = read_for_settings(&[dir.path().to_path_buf()]);
    assert_eq!(answer(&read, Host::Muse), &HostAnswer::Listed);
    assert!(cells(&read, "probe-two")[0].review.is_empty());
    assert_eq!(
        read.muse_marketplaces, None,
        "a marketplace list that failed is not an empty one"
    );
}

#[test]
fn what_is_approved_and_what_it_runs_come_from_one_answer() {
    // Review finding 1: the plugin changed between the list and `inspect`. The list still says
    // `node x.mjs`; the hash belongs to what `inspect` says.
    let changed = std::fs::read_to_string(fixtures("listed").join("muse-inspect-probe-two.json"))
        .unwrap()
        .replace("x.mjs", "changed.mjs")
        .replace("sha256:09ee", "sha256:aaaa");
    let file = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(file.path(), changed).unwrap();
    let dir = muse_inspecting(&format!("cat '{}'", file.path().display()));
    let read = read_for_settings(&[dir.path().to_path_buf()]);
    let held = &cells(&read, "probe-two")[0].review[0];
    assert!(held.runs.contains("changed.mjs"), "{}", held.runs);
    assert!(held.hash.starts_with("sha256:aaaa"), "{}", held.hash);
}

#[test]
fn a_slow_list_and_a_hanging_inspect_cost_one_bound_and_not_two() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    write_script(
        dir.path(),
        "muse",
        &format!(
            "case \"$*\" in \"plugins list --json\") sleep 2; cat '{}' ;; *) exec sleep 30 ;; esac",
            fixtures("listed").join("muse-plugin-list.json").display()
        ),
    );
    let started = Instant::now();
    let read = host_plugins::read_with(
        &on_path(&[dir.path().to_path_buf()]),
        Duration::from_secs(4),
        Some(dir.path()),
    );
    assert_eq!(answer(&read, Host::Muse), &HostAnswer::Listed);
    assert!(
        started.elapsed() < Duration::from_millis(5500),
        "took {:?}",
        started.elapsed()
    );
}

#[test]
fn a_skills_answer_without_a_list_is_not_read_as_no_skills() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    write_script(
        dir.path(),
        "muse",
        "case \"$*\" in \"plugins list --json\") echo '{\"plugins\":[]}' ;; *) echo '{}' ;; esac",
    );
    let skills = read_for_settings(&[dir.path().to_path_buf()])
        .muse_skills
        .expect("Muse was asked");
    assert_eq!(
        skills.said,
        ["`muse skills list` printed a list Tervin cannot read"]
    );
}

#[test]
fn an_untrusted_workspace_is_muses_own_sentence_and_not_an_empty_list() {
    let project = tempfile::tempdir().expect("a temporary directory");
    let read = |project| {
        host_plugins::read_with(
            &on_path(&[fixtures("listed")]),
            Duration::from_secs(10),
            project,
        )
    };
    let skills = read(Some(project.path()))
        .muse_skills
        .expect("Muse answered");
    assert!(skills.names.is_empty());
    assert_eq!(
        skills.said,
        ["project skills skipped because workspace is untrusted"]
    );
    assert_eq!(read(None).muse_skills, None);
}

#[test]
fn codexs_project_skills_are_the_ones_it_calls_the_projects_and_the_rest_is_said() {
    let skills = read_for_settings(&[fixtures("listed")])
        .codex_skills
        .expect("Codex was asked");
    assert_eq!(skills.names, ["speckit-plan"]);
    assert_eq!(
        skills.said,
        [
            "speckit-tasks is turned off",
            ".agents/skills/broken/SKILL.md: missing YAML frontmatter delimited by ---",
        ]
    );
    assert_eq!(
        read(&[fixtures("listed")]).codex_skills,
        None,
        "only Settings asks"
    );
}

#[test]
fn a_failed_plugin_list_does_not_lose_the_skills_codex_gave() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let listed = fixtures("listed").join("codex");
    write_script(
        dir.path(),
        "codex",
        &format!(
            r#"case "$*" in "plugin list"*) echo locked >&2; exit 1 ;; *) exec '{}' "$@" ;; esac"#,
            listed.display()
        ),
    );
    let read = read_for_settings(&[dir.path().to_path_buf()]);
    assert!(matches!(
        answer(&read, Host::Codex),
        HostAnswer::Failed { .. }
    ));
    let skills = read.codex_skills.expect("Codex was asked");
    assert_eq!(skills.names, ["speckit-plan"]);
}

#[test]
fn a_skill_list_past_the_bound_says_it_is_cut() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    let skill = r#"{"name":"a","scope":"repo","enabled":true}"#;
    let skills = vec![skill; 201].join(",");
    let list = format!(
        r#"{{"id":1,"result":{{"data":[{{"cwd":"{}","skills":[{skills}],"errors":[]}}]}}}}"#,
        dir.path().display()
    );
    std::fs::write(dir.path().join("list.json"), list + "\n").unwrap();
    write_script(
        dir.path(),
        "codex",
        &format!(
            r#"case "$*" in "plugin list"*) echo '{{"installed":[]}}' ;; *) echo '{{"id":0,"result":{{}}}}'; cat '{}'; sleep 30 ;; esac"#,
            dir.path().join("list.json").display()
        ),
    );
    let read = host_plugins::read_with(
        &on_path(&[dir.path().to_path_buf()]),
        Duration::from_secs(10),
        Some(dir.path()),
    );
    let skills = read.codex_skills.expect("Codex was asked");
    assert_eq!(skills.names.len(), 200);
    assert_eq!(skills.said, ["only the first 200 are read"]);
}

#[test]
fn a_codex_that_gives_no_skill_list_is_never_read_as_one_without_skills() {
    let said = |app_server: &str| {
        let dir = tempfile::tempdir().expect("a temporary directory");
        let app_server = &app_server.replace("HERE", &dir.path().to_string_lossy());
        write_script(
            dir.path(),
            "codex",
            &format!(
                r#"case "$*" in "plugin list"*) echo '{{"installed":[]}}' ;; *) {app_server} ;; esac"#
            ),
        );
        let started = Instant::now();
        let read = host_plugins::read_with(
            &on_path(&[dir.path().to_path_buf()]),
            Duration::from_secs(2),
            Some(dir.path()),
        );
        assert!(started.elapsed() < Duration::from_secs(5), "{app_server}");
        assert_eq!(answer(&read, Host::Codex), &HostAnswer::NoPlugins);
        let skills = read.codex_skills.expect("Codex was asked");
        assert!(skills.names.is_empty(), "{app_server}");
        skills.said
    };
    let unread = ["`codex app-server` gave no skill list Tervin can read"];
    let refused = r#"echo '{"id":0,"error":{"message":"not this one"}}'; sleep 30"#;
    // One that goes on announcing things and never answers.
    let chatter = r#"while :; do echo '{"method":"x"}'; sleep 0.05; done"#;
    let list = |data: &str| {
        format!(
            r#"echo '{{"id":0,"result":{{}}}}'; echo '{{"id":1,"result":{{"data":[{data}]}}}}'; sleep 30"#
        )
    };
    // Nothing for this project, another project's, and three answers with a part missing.
    for data in [
        "",
        r#"{"cwd":"/elsewhere","skills":[{"name":"a","scope":"repo","enabled":true}],"errors":[]}"#,
        r#"{"cwd":"HERE","skills":[{"name":"a","enabled":true}],"errors":[]}"#,
        r#"{"cwd":"HERE","skills":[],"errors":"permission denied"}"#,
        r#"{"cwd":"HERE","errors":[]}"#,
    ] {
        assert_eq!(said(&list(data)), unread, "{data}");
    }
    assert_eq!(said(chatter), ["`codex app-server` did not answer in 2 s"]);
    let shapeless = r#"echo '{"id":0,"result":{}}'; echo '{"id":1,"result":{}}'; sleep 30"#;
    assert_eq!(
        said("exec sleep 30"),
        ["`codex app-server` did not answer in 2 s"]
    );
    assert_eq!(said(refused), ["`codex app-server` failed: not this one"]);
    assert_eq!(said("exit 2"), unread);
    assert_eq!(said(shapeless), unread);
}

/// Spec 001 T030: Claude has no verb that lists skills, so its rows are the folders Tervin finds
/// where it is documented to look; Codex's are its own answer.
#[test]
fn the_spec_kit_skills_are_listed_for_the_host_whose_directory_holds_them() {
    let project = tempfile::tempdir().expect("a temporary directory");
    let skill = |dir: &str, name: &str| {
        let folder = project.path().join(dir).join(name);
        std::fs::create_dir_all(&folder).unwrap();
        let text = format!("---\nname: {name}\ndescription: d\n---\n");
        std::fs::write(folder.join("SKILL.md"), text).unwrap();
    };
    skill(".claude/skills", "speckit-github-taskstoissues");
    skill(".claude/skills", "speckit-plan");
    skill(".agents/skills", "speckit-plan");
    let home = tempfile::tempdir().expect("a temporary directory");
    let found = agent_runtime::skills::discover(project.path(), home.path());
    let for_host = |id: &str| -> Vec<&str> {
        let read = found.skills.iter().filter(|s| s.read_by.contains(&id));
        let mut names: Vec<&str> = read.map(|s| s.name.as_str()).collect();
        names.sort_unstable();
        names
    };
    assert_eq!(
        for_host("claude-code"),
        ["speckit-github-taskstoissues", "speckit-plan"]
    );
    assert_eq!(for_host("codex"), ["speckit-plan"]);

    if std::env::var("TERVIN_LIVE_HOSTS").as_deref() != Ok("1") {
        eprintln!("skipped: set TERVIN_LIVE_HOSTS=1 to ask the installed Codex too");
        return;
    }
    let read = host_plugins::read_with(
        &|h: Host| binaries::locate(h.binary()),
        host_plugins::HOST_LIST_TIMEOUT,
        Some(project.path()),
    );
    if answer(&read, Host::Codex) == &HostAnswer::NotInstalled {
        return;
    }
    let skills = read.codex_skills.expect("Codex gave its lists");
    assert_eq!(skills.names, ["speckit-plan"]);
    assert!(skills.said.is_empty(), "{:?}", skills.said);
}

#[test]
fn muse_is_never_started_with_its_update_check_on() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    write_script(
        dir.path(),
        "muse",
        "[ \"$MUSE_NO_AUTO_UPDATE\" = 1 ] || { echo updating >&2; exit 7; }; echo '{\"plugins\":[]}'",
    );
    let read = read(&[dir.path().to_path_buf()]);
    assert_eq!(answer(&read, Host::Muse), &HostAnswer::NoPlugins);
}

#[test]
fn a_disabled_plugin_carries_enabled_false_from_the_hosts_own_answer() {
    let read = read(&[fixtures("listed")]);
    let unknot = cells(&read, "unknot");
    assert_eq!(unknot.len(), 1);
    assert!(!unknot[0].enabled);
    assert!(cells(&read, "orbit")[0].enabled);
}

#[test]
fn a_marketplace_from_github_is_named_by_its_git_url() {
    let read = read(&[fixtures("listed")]);
    let orbit = cells(&read, "orbit");
    assert_eq!(
        orbit[0].source_url.as_deref(),
        Some("https://github.com/QuintinBotes/claude-plugins.git")
    );
    // A directory marketplace has no URL to offer anybody.
    assert_eq!(cells(&read, "stack")[0].source_url, None);
    // Codex's own word for where a marketplace came from, when it is a URL.
    let codex = cells(&read, "review-voice")
        .into_iter()
        .find(|c| c.host == Host::Codex)
        .expect("codex lists review-voice");
    assert_eq!(
        codex.source_url.as_deref(),
        Some("https://github.com/QuintinBotes/claude-plugins.git")
    );
    assert_eq!(
        cells(&read, "pdf")[0].source_url,
        None,
        "a local path is not a URL"
    );
}

#[test]
fn a_codex_source_that_codex_does_not_call_git_names_no_url() {
    // Review finding 4: an https address is not a git marketplace because it looks like one.
    let dir = tempfile::tempdir().expect("a temporary directory");
    let listed = serde_json::json!({ "installed": [{
        "name": "orbit",
        "marketplaceName": "team",
        "version": "1.0.0",
        "enabled": true,
        "marketplaceSource": { "sourceType": "local", "source": "https://example.org/catalog.json" },
    }]});
    std::fs::write(dir.path().join("list.json"), listed.to_string()).unwrap();
    write_script(
        dir.path(),
        "codex",
        &format!("cat '{}'", dir.path().join("list.json").display()),
    );
    let read = read(&[dir.path().to_path_buf()]);
    assert_eq!(cells(&read, "orbit")[0].source_url, None);
}

#[test]
fn a_host_that_exits_non_zero_gives_its_first_stderr_line_and_no_row_says_none_installed() {
    let read = read(&[fixtures("failing")]);
    for host in Host::ALL {
        assert_eq!(
            answer(&read, host),
            &HostAnswer::Failed {
                reason: "Error: could not read the plugin registry".to_string()
            }
        );
    }
    assert!(read.rows.is_empty());
}

#[test]
fn a_host_missing_from_the_path_gives_the_located_sentence() {
    let nowhere = tempfile::tempdir().expect("a temporary directory");
    let read = read(&[nowhere.path().to_path_buf()]);
    assert_eq!(answer(&read, Host::Claude), &HostAnswer::NotInstalled);
    assert_eq!(answer(&read, Host::Codex), &HostAnswer::NotInstalled);
    assert_eq!(answer(&read, Host::Muse), &HostAnswer::NotInstalled);
}

#[test]
fn an_unproven_host_is_never_reported_not_installed() {
    let unproven = |_: Host| Located::Unproven {
        reason: "the login shell did not answer".to_string(),
    };
    let read = host_plugins::read_with(&unproven, Duration::from_secs(10), None);
    for host in Host::ALL {
        assert_eq!(
            answer(&read, host),
            &HostAnswer::Unproven {
                reason: "the login shell did not answer".to_string()
            }
        );
    }
}

#[test]
fn a_list_that_hangs_reads_did_not_answer_in_10_s() {
    assert_eq!(host_plugins::HOST_LIST_TIMEOUT, Duration::from_secs(10));
    let started = Instant::now();
    let read = host_plugins::read_with(
        &on_path(&[fixtures("hanging")]),
        Duration::from_secs(1),
        None,
    );
    assert_eq!(answer(&read, Host::Claude), &HostAnswer::TimedOut);
    assert_eq!(answer(&read, Host::Codex), &HostAnswer::TimedOut);
    assert_eq!(answer(&read, Host::Muse), &HostAnswer::TimedOut);
    // The hosts are read side by side, so three hangs cost one bound and not three.
    assert!(
        started.elapsed() < Duration::from_secs(4),
        "took {:?}",
        started.elapsed()
    );
}

#[test]
fn an_empty_list_reads_reports_no_plugins() {
    let read = read(&[fixtures("empty")]);
    assert_eq!(answer(&read, Host::Claude), &HostAnswer::NoPlugins);
    assert_eq!(answer(&read, Host::Codex), &HostAnswer::NoPlugins);
    assert_eq!(answer(&read, Host::Muse), &HostAnswer::NoPlugins);
    assert!(read.rows.is_empty());
}

#[test]
fn a_host_that_prints_something_else_is_failed_and_not_empty() {
    let dir = tempfile::tempdir().expect("a temporary directory");
    write_script(dir.path(), "claude", "echo 'Welcome to Claude'");
    let read = read(&[dir.path().to_path_buf()]);
    assert!(
        matches!(answer(&read, Host::Claude), HostAnswer::Failed { .. }),
        "{:?}",
        answer(&read, Host::Claude)
    );
}

#[test]
fn skills_are_directory_names_and_no_file_under_an_install_path_is_opened() {
    use std::os::unix::fs::PermissionsExt;
    let dir = tempfile::tempdir().expect("a temporary directory");
    let install = dir.path().join("install");
    for skill in ["review", "draft-review"] {
        let at = install.join("skills").join(skill);
        std::fs::create_dir_all(&at).unwrap();
        let file = at.join("SKILL.md");
        std::fs::write(&file, "---\nname: x\n---\n").unwrap();
        // Unreadable, so a reader that opened it would fail or drop the skill.
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o000)).unwrap();
    }
    // A file beside the skill directories is not a skill.
    std::fs::write(install.join("skills").join("README.md"), "x").unwrap();
    let listed = serde_json::json!([{
        "id": "review-voice@quintinbotes",
        "version": "1.30.0",
        "scope": "user",
        "enabled": true,
        "installPath": install,
    }]);
    std::fs::write(dir.path().join("list.json"), listed.to_string()).unwrap();
    write_script(
        dir.path(),
        "claude",
        &format!(
            "case \"$*\" in \"plugin list --json\") cat '{}' ;; *) echo '[]' ;; esac",
            dir.path().join("list.json").display()
        ),
    );

    let read = read(&[dir.path().to_path_buf()]);
    let cell = cells(&read, "review-voice")[0].clone();
    assert_eq!(cell.skills, ["draft-review", "review"]);
}

fn write_script(dir: &Path, name: &str, body: &str) {
    use std::os::unix::fs::PermissionsExt;
    let path = dir.join(name);
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

/// The real hosts, on the machine this runs on. Off unless `TERVIN_LIVE_HOSTS=1`, because it
/// reads the person's own plugin configuration (it writes nothing); a host `binaries` does
/// not resolve returns early with the reason.
#[test]
fn the_rows_equal_what_the_installed_hosts_say() {
    if std::env::var("TERVIN_LIVE_HOSTS").as_deref() != Ok("1") {
        eprintln!("skipped: set TERVIN_LIVE_HOSTS=1 to read the installed hosts");
        return;
    }
    let read = host_plugins::read_with(
        &|h: Host| binaries::locate(h.binary()),
        host_plugins::HOST_LIST_TIMEOUT,
        None,
    );
    for host in Host::ALL {
        let Some(path) = binaries::locate(host.binary())
            .path()
            .map(Path::to_path_buf)
        else {
            eprintln!(
                "{} is not resolved here; its half returns early",
                host.binary()
            );
            continue;
        };
        let out = std::process::Command::new(path)
            .args(host.list_args())
            .env("MUSE_NO_AUTO_UPDATE", "1")
            .output()
            .expect("the host ran");
        let doc: serde_json::Value = serde_json::from_slice(&out.stdout).expect("JSON");
        let listed = match host {
            Host::Claude => doc.as_array().cloned().unwrap_or_default(),
            Host::Codex => doc["installed"].as_array().cloned().unwrap_or_default(),
            Host::Muse => doc["plugins"].as_array().cloned().unwrap_or_default(),
        };
        let cells = read
            .rows
            .iter()
            .flat_map(|row| row.cells.iter())
            .filter(|c| c.host == host)
            .count();
        assert_eq!(cells, listed.len(), "{} cells", host.binary());
    }
}
