//! What each host says is installed, read through fixture CLIs named `claude` and `codex`
//! (spec 004, US3). The fixtures are real executables on a test PATH, so these are real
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
    host_plugins::read_with(&on_path(dirs), Duration::from_secs(10))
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

    let names: Vec<&str> = read.rows.iter().map(|row| row.name.as_str()).collect();
    assert_eq!(
        names,
        [
            "cc-plugin-agents-md",
            "gmail",
            "godot",
            "orbit",
            "pdf",
            "review-voice",
            "stack",
            "unknot",
            "visualize",
        ],
        "one row per name either host listed, and nothing else"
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
    for host in [Host::Claude, Host::Codex] {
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
}

#[test]
fn an_unproven_host_is_never_reported_not_installed() {
    let unproven = |_: Host| Located::Unproven {
        reason: "the login shell did not answer".to_string(),
    };
    let read = host_plugins::read_with(&unproven, Duration::from_secs(10));
    for host in [Host::Claude, Host::Codex] {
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
    let read = host_plugins::read_with(&on_path(&[fixtures("hanging")]), Duration::from_secs(1));
    assert_eq!(answer(&read, Host::Claude), &HostAnswer::TimedOut);
    assert_eq!(answer(&read, Host::Codex), &HostAnswer::TimedOut);
    // The hosts are read side by side, so two hangs cost one bound and not four.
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
    );
    for host in [Host::Claude, Host::Codex] {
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
            .args(["plugin", "list", "--json"])
            .output()
            .expect("the host ran");
        let doc: serde_json::Value = serde_json::from_slice(&out.stdout).expect("JSON");
        let listed = match host {
            Host::Claude => doc.as_array().cloned().unwrap_or_default(),
            Host::Codex => doc["installed"].as_array().cloned().unwrap_or_default(),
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
