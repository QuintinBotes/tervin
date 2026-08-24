//! The onboarding survey reports what it observed, and nothing else.
//!
//! Every fixture here is a real directory on disk: a real `~/.ssh/config` with a real
//! `Include` pulling in a real second file, a real VS Code `settings.json` with real
//! comments in it, real Claude config directories with the session markers
//! `profile.rs` looks for. Nothing is mocked, because there is nothing here to mock —
//! this is a filesystem reader and the filesystem is available.
//!
//! The one thing not built from the machine is a failed agent probe, which needs a
//! login shell that will not answer. That is produced by the real resolver
//! (`tervin_core::binaries::locate_with`) with the real failure it reports, so the
//! sentence the survey reads back is the sentence production writes rather than one
//! typed out here.
//!
//! The model-endpoint tests at the bottom are the same argument over TCP: two real
//! loopback sockets, one closed and one that accepts and stays silent, because the
//! distinction the survey has to draw between them is made by the kernel and cannot
//! be written down in a fixture.

use agent_runtime::{AgentRuntime, Discovery, LocalModelRuntime};
use serde_json::Value;
use std::path::PathBuf;
use tempfile::TempDir;
use tervin_app::onboarding::{self, Presence, SurveyInputs};
use tervin_core::binaries::{locate_with, Located};
use tervin_core::Capabilities;

/// A throwaway home directory, built file by file.
struct Home {
    dir: TempDir,
    /// Where Tervin's own generated hooks would go. Injected so the survey's
    /// integration row describes this fixture rather than the developer's machine.
    shell_dir: TempDir,
}

impl Home {
    fn new() -> Self {
        Self {
            dir: tempfile::tempdir().expect("a temporary home"),
            shell_dir: tempfile::tempdir().expect("a temporary shell directory"),
        }
    }

    /// Write a real file, creating the directories above it.
    fn write(&self, relative: &str, contents: &str) -> PathBuf {
        let path = self.dir.path().join(relative);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("a parent directory");
        }
        std::fs::write(&path, contents).expect("a written file");
        path
    }

    fn mkdir(&self, relative: &str) -> PathBuf {
        let path = self.dir.path().join(relative);
        std::fs::create_dir_all(&path).expect("a created directory");
        path
    }

    /// The survey of this home, with no agent probe behind it.
    fn survey(&self) -> onboarding::Survey {
        self.survey_with(&[])
    }

    fn survey_with(&self, discovered: &[Discovery]) -> onboarding::Survey {
        onboarding::survey(SurveyInputs {
            home: Some(self.dir.path()),
            shell_dir: self.shell_dir.path(),
            discovered,
            index_root: Some(self.dir.path()),
            index_truncated: false,
        })
    }

    fn json(&self) -> Value {
        serde_json::to_value(self.survey()).expect("the survey should serialise")
    }
}

/// A `settings.json` written the way VS Code's own editor leaves one: line comments,
/// a block comment, a trailing comma, and a value that contains what looks like a
/// comment but is not.
const SETTINGS_WITH_COMMENTS: &str = r#"{
  // Editor
  "editor.fontFamily": "Berkeley Mono, Menlo // fallback",
  "editor.fontSize": 13,
  /* Two spaces, because the team says so. */
  "editor.tabSize": 2,
  "workbench.colorTheme": "Default Dark Modern",
}"#;

const KEYBINDINGS_WITH_COMMENTS: &str = r#"// Place your key bindings in this file to override the defaults
[
  { "key": "cmd+k cmd+t", "command": "workbench.action.selectTheme" },
  {
    "key": "ctrl+`",
    "command": "workbench.action.terminal.toggleTerminal",
    "when": "terminalFocus"
  },
]"#;

fn vscode_settings_path() -> &'static str {
    "Library/Application Support/Code/User/settings.json"
}

fn vscode_keybindings_path() -> &'static str {
    "Library/Application Support/Code/User/keybindings.json"
}

/// A home with something in every source the survey knows how to read.
fn furnished() -> Home {
    let home = Home::new();

    // Two Claude accounts, each a real config directory with a real session marker.
    home.write(".claude-work/history.jsonl", "{}\n");
    home.mkdir(".claude-personal/projects");

    // A real SSH config with a real include, and a real included file.
    home.write(
        ".ssh/config",
        "Include conf.d/*.conf\n\
         \n\
         Host build\n\
         \tHostName build.example.internal\n\
         \tUser deploy\n\
         \tPort 2222\n\
         \n\
         Host *\n\
         \tForwardAgent no\n",
    );
    home.write(
        ".ssh/conf.d/extra.conf",
        "Host bastion\n\tHostName bastion.example.internal\n\tUser jump\n",
    );

    // A prompt setup: a framework, its theme, and the file the theme is named in.
    home.mkdir(".oh-my-zsh/custom/themes/powerlevel10k");
    home.write(
        ".zshrc",
        "# ZSH_THEME=\"agnoster\"\nZSH_THEME=\"powerlevel10k/powerlevel10k\"\n",
    );

    home.write(vscode_settings_path(), SETTINGS_WITH_COMMENTS);
    home.write(vscode_keybindings_path(), KEYBINDINGS_WITH_COMMENTS);

    // A terminal with its sixteen ANSI colours in a file. The same colours the prompt
    // above draws itself out of, which is why the survey carries both.
    home.write(".config/ghostty/config", GHOSTTY_CONFIG);

    home
}

/// A Ghostty configuration with a whole palette in it.
///
/// Ghostty rather than iTerm2 because it is the format a person writes by hand, so a
/// reader can check this fixture against the assertion. The plist path — the one that
/// needs a binary property list and a colour space — is exercised where it belongs, in
/// `session-manager`'s own `palette_import` suite against a real binary plist.
const GHOSTTY_CONFIG: &str = "font-family = \"MesloLGS NF\"\n\
     palette = 0=#1d1f21\npalette = 1=#cc6666\npalette = 2=#b5bd68\n\
     palette = 3=#f0c674\npalette = 4=#81a2be\npalette = 5=#b294bb\n\
     palette = 6=#8abeb7\npalette = 7=#c5c8c6\npalette = 8=#969896\n\
     palette = 9=#d54e53\npalette = 10=#b9ca4a\npalette = 11=#e7c547\n\
     palette = 12=#7aa6da\npalette = 13=#c397d8\npalette = 14=#70c0b1\n\
     palette = 15=#eaeaea\n";

/// A discovery for a binary the resolver has actually looked for.
///
/// `available` and the notes come from the real `Located`, so the note text is the one
/// production writes rather than a paraphrase of it.
fn discovery(id: &str, binary: &str, located: &Located) -> Discovery {
    Discovery {
        runtime_id: id.to_string(),
        display_name: id.to_string(),
        available: located.path().is_some(),
        version: None,
        path: located.path().map(|p| p.display().to_string()),
        notes: located.note(binary).into_iter().collect(),
        capabilities: Capabilities::generic_terminal(),
    }
}

// ------------------------------------------------------------------ absence

#[test]
fn a_machine_without_vscode_offers_no_vscode_path() {
    let home = Home::new();
    // Everything else present, so a missing `vscode` key cannot be a survey that
    // found nothing at all.
    home.write(".zshrc", "ZSH_THEME=\"robbyrussell\"\n");

    let before = home.json();
    let object = before.as_object().expect("the survey is an object");
    assert!(
        !object.contains_key("vscode"),
        "a machine with no VS Code must not carry a vscode key at all, not even an \
         empty one — the interface has to be unable to draw the row. Got: {before:#}"
    );
    assert!(
        object.contains_key("prompt"),
        "the fixture's own prompt file should have been found, or this test proves \
         nothing about absence: {before:#}"
    );

    // The other half, and it is what makes the assertion above mean something: the
    // same reader on the same home, with the file put there, does find it.
    home.write(vscode_settings_path(), SETTINGS_WITH_COMMENTS);
    let after = home.json();
    assert!(
        after["vscode"]["settings_path"]
            .as_str()
            .is_some_and(|p| p.ends_with("settings.json")),
        "with the file present the survey must name it: {after:#}"
    );
}

#[test]
fn an_ssh_config_that_is_not_there_is_not_an_empty_list_of_hosts() {
    let home = Home::new();
    let json = home.json();
    assert!(
        !json.as_object().expect("an object").contains_key("ssh"),
        "no ~/.ssh/config means no SSH source, not a source with zero hosts: {json:#}"
    );
}

#[test]
fn an_index_that_has_walked_nothing_is_not_a_project_with_an_empty_root() {
    // The real state on a first launch: `AppState::new` spawns the walk and step 2 is
    // reachable before it finishes, so the snapshot the command reads has an empty root
    // and `truncated: false`. `commands::walked_root` is what turns that into `None`;
    // this is the other half — that `None` is absent from the response rather than a
    // row with nothing in it, which is what the interface reads.
    let home = Home::new();
    let unwalked = onboarding::survey(SurveyInputs {
        home: Some(home.dir.path()),
        shell_dir: home.shell_dir.path(),
        discovered: &[],
        index_root: None,
        index_truncated: false,
    });
    let json = serde_json::to_value(&unwalked).expect("the survey should serialise");
    assert!(
        !json.as_object().expect("an object").contains_key("project"),
        "an index with no root must leave the project key out entirely, or the screen \
         draws a heading over an empty line and claims the walk was not truncated: \
         {json:#}"
    );

    // The other half: the same home once the walk has a root does report it.
    let walked = home.json();
    assert_eq!(
        walked["project"]["root"].as_str(),
        Some(tervin_core::paths::abbreviate(home.dir.path()).as_str()),
        "a walk that finished must still be reported: {walked:#}"
    );
}

// ------------------------------------------------------------------ counts

#[test]
fn every_number_the_survey_reports_is_the_length_of_a_list_it_also_returns() {
    let home = furnished();
    let json = home.json();

    let mut scan = Scan::default();
    collect(&json, "survey", &mut scan);

    // Guards first. A walk that saw nothing would make every assertion below pass
    // while checking a document with no content in it.
    assert!(
        scan.arrays.iter().any(|(_, len)| *len > 0),
        "the scan found no non-empty list in the survey, so it is checking nothing: {json:#}"
    );
    assert!(
        scan.keys.len() > 10,
        "the scan found {} keys; it is broken: {json:#}",
        scan.keys.len()
    );

    // A number is allowed when a list beside it has exactly that many items — which is
    // the only form in which "6 added" can be checked by the person reading it — or
    // when it is a measurement the user chose rather than a quantity of anything.
    // Nothing else may be a number, because a number with no list behind it is a claim
    // the interface repeats and no one can verify.
    const MEASURED: [&str; 2] = ["font_size", "tab_size"];
    let unaccounted: Vec<String> = scan
        .numbers
        .iter()
        .filter(|n| !MEASURED.contains(&n.key.as_str()))
        .filter(|n| !n.sibling_lengths.contains(&(n.value as usize)))
        .map(|n| format!("  {} = {}", n.path, n.value))
        .collect();
    assert!(
        unaccounted.is_empty(),
        "These numbers are in the survey with no list beside them of that length:\n{}\n\
         Return the items instead. A count the interface cannot expand into the things \
         it counted is the one shape this response is not allowed to have.",
        unaccounted.join("\n")
    );

    // And the other direction: a field *named* like a count fails here even if its
    // value happens to match a list today, because the next edit would leave the name
    // and drop the list.
    let count_shaped: Vec<&String> = scan
        .keys
        .iter()
        .filter(|k| {
            let k = k.to_ascii_lowercase();
            k.contains("count") || k.contains("total") || k.starts_with("num_") || k == "n"
        })
        .collect();
    assert!(
        count_shaped.is_empty(),
        "The survey carries count-shaped fields: {count_shaped:?}. Return the list."
    );
}

#[derive(Default)]
struct Scan {
    numbers: Vec<Number>,
    arrays: Vec<(String, usize)>,
    keys: Vec<String>,
}

struct Number {
    path: String,
    key: String,
    value: f64,
    /// The lengths of every list declared alongside this number, which is where its
    /// justification would have to come from.
    sibling_lengths: Vec<usize>,
}

fn collect(value: &Value, path: &str, out: &mut Scan) {
    match value {
        Value::Object(map) => {
            let sibling_lengths: Vec<usize> = map
                .values()
                .filter_map(|v| v.as_array().map(Vec::len))
                .collect();
            for (key, child) in map {
                let child_path = format!("{path}.{key}");
                out.keys.push(key.clone());
                if let Some(number) = child.as_f64() {
                    out.numbers.push(Number {
                        path: child_path.clone(),
                        key: key.clone(),
                        value: number,
                        sibling_lengths: sibling_lengths.clone(),
                    });
                }
                collect(child, &child_path, out);
            }
        }
        Value::Array(items) => {
            out.arrays.push((path.to_string(), items.len()));
            for (index, item) in items.iter().enumerate() {
                collect(item, &format!("{path}[{index}]"), out);
            }
        }
        _ => {}
    }
}

// ------------------------------------------------------------------ vs code

#[test]
fn a_vscode_settings_file_with_comments_in_it_is_still_read() {
    let home = furnished();
    let survey = home.survey();
    let vscode = survey
        .vscode
        .expect("the fixture writes both VS Code files");

    assert_eq!(
        vscode.font_family.as_deref(),
        Some("Berkeley Mono, Menlo // fallback"),
        "the `//` inside the value is part of the font list, not a comment"
    );
    assert_eq!(vscode.font_size, Some(13.0));
    assert_eq!(
        vscode.tab_size,
        Some(2),
        "a block comment above a setting must not take the setting with it"
    );

    // The trailing comma after the last setting is what `serde_json` refuses outright,
    // so reaching any of the above at all is the proof it was handled.
    assert!(
        vscode.notes.is_empty(),
        "nothing here should have failed to parse: {:?}",
        vscode.notes
    );

    // The keybindings file is read the same way and reported as a path, never as a list
    // of chords: the screen says it was read and that nothing was mapped, and the notes
    // above being empty is what makes the first half of that true. A file that opens with
    // a comment and ends with a trailing comma is one `serde_json` alone refuses.
    assert!(
        vscode
            .keybindings_path
            .as_deref()
            .is_some_and(|p| p.ends_with("keybindings.json")),
        "the keybindings file is on the machine and must be named: {vscode:?}"
    );
}

#[test]
fn a_vscode_settings_file_that_will_not_parse_is_said_out_loud_rather_than_dropped() {
    let home = Home::new();
    home.write(vscode_settings_path(), "{ \"editor.fontSize\": }");

    let survey = home.survey();
    let vscode = survey
        .vscode
        .expect("a file that exists is a VS Code install, whatever is in it");
    assert!(vscode.font_size.is_none());
    assert!(
        vscode.notes.iter().any(|n| n.contains("settings.json")),
        "a file that could not be read is named: {:?}",
        vscode.notes
    );
}

// ------------------------------------------------------------------- agents

#[test]
fn an_agent_probe_that_failed_is_reported_as_unknown_rather_than_missing() {
    // Three real resolutions of three real names. The short PATH is the one a macOS
    // `.app` launched from Finder inherits, and `Err` is a login shell that would not
    // say what is on its own PATH — which is the case where absence is not established.
    let short = std::ffi::OsString::from("/usr/bin:/bin:/usr/sbin:/sbin");
    let silent_shell = Err("$SHELL is not set");

    let unproven = locate_with("tervin-absent-agent", Some(&short), silent_shell);
    assert!(
        matches!(unproven, Located::Unproven { .. }),
        "the fixture must be the unproven case, or this test proves nothing"
    );
    let absent = locate_with(
        "tervin-absent-agent",
        Some(&short),
        Ok(std::ffi::OsStr::new("/usr/bin:/bin")),
    );
    assert_eq!(absent, Located::NotInstalled);
    let present = locate_with("sh", Some(&short), silent_shell);
    assert!(present.path().is_some());

    // Through the whole survey rather than the classifier alone: a classifier that
    // answers correctly and is not wired into the response is the same defect as one
    // that answers wrongly, and only this path catches it.
    let home = Home::new();
    let survey = home.survey_with(&[
        discovery("unproven", "tervin-absent-agent", &unproven),
        discovery("absent", "tervin-absent-agent", &absent),
        discovery("present", "sh", &present),
    ]);
    let found = survey
        .agents
        .expect("two of the three are still open questions");

    let ids: Vec<&str> = found.iter().map(|a| a.runtime_id.as_str()).collect();
    assert_eq!(
        ids,
        ["unproven", "present"],
        "an agent whose absence was established is left out entirely; one whose probe \
         failed is not, because it was never observed to be missing"
    );

    match &found[0].presence {
        Presence::Unknown { reason } => {
            assert!(
                reason.contains("$SHELL is not set"),
                "the reason must be the probe's own, so the user can act on it: {reason}"
            );
            assert!(
                !reason.contains("is not installed"),
                "a probe that failed must not be worded as an absence: {reason}"
            );
        }
        other => panic!("a failed probe must read as unknown, got {other:?}"),
    }
    assert!(matches!(
        found[1].presence,
        Presence::Installed { path: Some(_), .. }
    ));
}

#[test]
fn an_agent_that_is_installed_carries_the_tier_its_own_adapter_declares() {
    // The badge next to an agent's name is a promise about what Tervin can get out of
    // it, so it is read from the capabilities rather than inferred from the id.
    let present = locate_with("sh", std::env::var_os("PATH").as_deref(), Err("unused"));
    let found = onboarding::agents_from_discovery(&[discovery("shell", "sh", &present)]);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].tier, Capabilities::generic_terminal().tier);
}

// -------------------------------------------------------- the rest of a home

#[test]
fn two_claude_config_directories_arrive_as_two_profiles_that_do_not_share_an_account() {
    let home = furnished();
    let survey = home.survey();
    let profiles = survey
        .profiles
        .expect("two config directories are two profiles");

    let work = profiles
        .iter()
        .find(|c| c.profile.id == "claude-work")
        .expect("~/.claude-work should have been found");
    let personal = profiles
        .iter()
        .find(|c| c.profile.id == "claude-personal")
        .expect("~/.claude-personal should have been found");

    // The whole point of keeping them apart: each names its own config directory, and
    // neither can end up running as the other because the survey merged them.
    let work_dir = work
        .profile
        .env
        .get("CLAUDE_CONFIG_DIR")
        .expect("a config dir");
    let personal_dir = personal
        .profile
        .env
        .get("CLAUDE_CONFIG_DIR")
        .expect("a config dir");
    assert_ne!(work_dir, personal_dir);
    assert!(work_dir.ends_with(".claude-work"), "{work_dir}");
    assert!(personal_dir.ends_with(".claude-personal"), "{personal_dir}");
}

#[test]
fn an_ssh_host_from_an_included_file_names_the_file_it_came_from() {
    let home = furnished();
    let survey = home.survey();
    let ssh = survey.ssh.expect("the fixture writes an ~/.ssh/config");

    let aliases: Vec<&str> = ssh.hosts.iter().map(|h| h.alias.as_str()).collect();
    assert!(
        aliases.contains(&"bastion"),
        "a host declared in an included file is still a host: {aliases:?}"
    );
    assert!(
        !aliases.contains(&"*"),
        "`Host *` sets defaults and is not a machine anyone can open: {aliases:?}"
    );

    let bastion = ssh
        .hosts
        .iter()
        .find(|h| h.alias == "bastion")
        .expect("bastion");
    assert!(
        bastion
            .source_file
            .as_deref()
            .is_some_and(|f| f.ends_with("extra.conf")),
        "the row has to say where it came from: {:?}",
        bastion.source_file
    );

    let build = ssh
        .hosts
        .iter()
        .find(|h| h.alias == "build")
        .expect("build");
    assert_eq!(
        build.target, "deploy@build.example.internal:2222",
        "the target is what `ssh build` would connect to, resolved by the config"
    );
}

#[test]
fn a_prompt_framework_is_reported_with_the_file_that_says_so() {
    let home = furnished();
    let survey = home.survey();
    let prompt = survey.prompt.expect("the fixture has a prompt setup");

    let named: Vec<(&str, &str)> = prompt
        .iter()
        .map(|f| (f.name.as_str(), f.source.as_str()))
        .collect();

    let oh_my_zsh = named
        .iter()
        .find(|(name, _)| *name == "Oh My Zsh")
        .expect("~/.oh-my-zsh is there");
    assert!(oh_my_zsh.1.ends_with(".oh-my-zsh"), "{:?}", oh_my_zsh);

    let theme = named
        .iter()
        .find(|(name, _)| *name == "powerlevel10k/powerlevel10k")
        .expect("the theme the rc file assigns");
    assert!(
        theme.1.ends_with(".zshrc"),
        "a theme is a line in a file, and the row names the file: {:?}",
        theme
    );
}

#[test]
fn a_terminal_palette_arrives_with_the_file_it_was_read_from() {
    let home = furnished();
    let survey = home.survey();
    let palettes = survey
        .palettes
        .expect("the fixture writes a Ghostty config");

    assert_eq!(palettes.len(), 1, "{palettes:?}");
    assert_eq!(palettes[0].source, session_manager::PaletteSource::Ghostty);
    assert!(
        palettes[0].path.ends_with("ghostty/config"),
        "sixteen colours claiming to be the user's own have to name the file they came \
         from: {}",
        palettes[0].path
    );

    match &palettes[0].outcome {
        session_manager::PaletteOutcome::Read { colors, notes } => {
            assert_eq!(colors[0], "#1d1f21");
            assert_eq!(colors[15], "#eaeaea");
            assert!(notes.is_empty(), "{notes:?}");
        }
        session_manager::PaletteOutcome::Refused { reason } => {
            panic!("the fixture's palette is complete and in sRGB: {reason}")
        }
    }
}

#[test]
fn a_machine_with_no_terminal_configuration_offers_no_palette() {
    let home = Home::new();
    // Everything else present, so a missing `palettes` key cannot be a survey that
    // found nothing at all.
    home.write(".zshrc", "ZSH_THEME=\"robbyrussell\"\n");

    let json = home.json();
    assert!(
        !json
            .as_object()
            .expect("an object")
            .contains_key("palettes"),
        "no terminal configuration means no palette source, not a source with an empty \
         palette in it: {json:#}"
    );
    assert!(
        json.as_object().expect("an object").contains_key("prompt"),
        "the fixture's own prompt file should have been found, or this test proves \
         nothing about absence: {json:#}"
    );
}

// ------------------------------------------- endpoints nobody is running

// A local model endpoint is discovered by asking it, not by reading the address out of
// the configuration it was written in. These two drive real loopback sockets for that
// reason: the difference the survey has to draw is between a port that answered the
// connection attempt with a refusal and one that accepted and then said nothing, and
// no fixture can produce that difference — only a socket can.

/// A loopback port a connection to which has been *observed* to be refused.
///
/// Binding a port to learn a free number and then releasing it is not the same as
/// holding one. Between the release and the probe, anything on this machine may take
/// it — and under `cargo test --workspace` that is not hypothetical: several test
/// binaries bind `127.0.0.1:0` at the same moment, and some of them hold the listener
/// open and never answer on it. A probe of *that* times out, which `probe` reports as
/// undecided — the right answer to the question it was asked, and the wrong one for
/// the question here. It is how this test failed once on a full run and never on its
/// own.
///
/// So the refusal is observed before the port is handed over, and specifically:
/// `ConnectionRefused` and nothing else, because a machine out of file descriptors
/// also fails to connect and that is not an absence.
fn closed_loopback_port() -> u16 {
    // Ten attempts. Each costs a bind and one refused connect over loopback, so this
    // is microseconds; needing a second one already means something took the port in
    // the instant after it was released, and needing ten means the answer this helper
    // exists to give cannot be got on this machine right now.
    for _ in 0..10 {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a loopback port");
        let port = listener.local_addr().expect("the bound address").port();
        drop(listener);
        // A socket somebody is holding without accepting still completes the
        // handshake into its backlog, so a connection that *succeeds* is exactly the
        // case being screened out.
        match std::net::TcpStream::connect(("127.0.0.1", port)) {
            Err(e) if e.kind() == std::io::ErrorKind::ConnectionRefused => return port,
            _ => continue,
        }
    }
    panic!("no loopback port could be observed refusing a connection");
}

/// A real socket that accepts a connection and then says nothing on it.
///
/// The thread holds every accepted stream, because dropping one would close the
/// connection and turn the silence into an answer.
fn silent_loopback_port() -> u16 {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a loopback port");
    let port = listener.local_addr().expect("the bound address").port();
    std::thread::spawn(move || {
        let mut held = Vec::new();
        while let Ok((stream, _)) = listener.accept() {
            held.push(stream);
        }
    });
    port
}

#[tokio::test]
async fn an_endpoint_refusing_a_connection_is_reported_as_absent_rather_than_as_broken() {
    let port = closed_loopback_port();
    let runtime = LocalModelRuntime::custom(
        "closed",
        "Closed endpoint",
        format!("http://127.0.0.1:{port}"),
    );

    let discovered = runtime.discover().await;
    assert!(!discovered.available, "{discovered:?}");
    assert_eq!(
        discovered.path, None,
        "a base URL Tervin has written down is not a path it found — filling this in \
         from the configuration is what made the survey report a broken server on every \
         port nobody runs: {discovered:?}"
    );

    let found = onboarding::agents_from_discovery(std::slice::from_ref(&discovered));
    assert!(
        found.is_empty(),
        "the port refused the connection, which establishes that nothing holds it, so \
         the survey has no row to draw: {found:?}"
    );

    // Through the whole survey as well as the classifier: a classifier that decides
    // correctly and is not wired into the response is the same defect as one that
    // decides wrongly.
    let home = Home::new();
    let json =
        serde_json::to_value(home.survey_with(&[discovered])).expect("the survey should serialise");
    assert!(
        !json.as_object().expect("an object").contains_key("agents"),
        "an endpoint established absent must leave no agents key behind at all: {json:#}"
    );
}

#[tokio::test]
async fn an_endpoint_that_accepts_and_never_answers_stays_an_open_question() {
    let port = silent_loopback_port();
    let runtime = LocalModelRuntime::custom(
        "silent",
        "Silent endpoint",
        format!("http://127.0.0.1:{port}"),
    );

    let discovered = runtime.discover().await;
    assert!(!discovered.available, "{discovered:?}");
    assert_eq!(
        discovered.path.as_deref(),
        Some(format!("http://127.0.0.1:{port}/v1").as_str()),
        "the handshake succeeded, so the address is something Tervin reached and the \
         row has to keep it: {discovered:?}"
    );

    let found = onboarding::agents_from_discovery(&[discovered]);
    assert_eq!(
        found.len(),
        1,
        "nothing was established about this port, and dropping the row would report an \
         absence Tervin never observed: {found:?}"
    );
    match &found[0].presence {
        Presence::Unknown { reason } => {
            assert!(
                reason.contains("Could not establish what is at")
                    && reason.contains(&format!("127.0.0.1:{port}")),
                "the reason must be the probe's own sentence, naming the address it \
                 could not decide about: {reason}"
            );
            assert!(
                !reason.contains("Nothing is answering"),
                "a probe that decided nothing must not be worded as an absence: {reason}"
            );
        }
        other => panic!("a socket that never answers decides nothing, got {other:?}"),
    }
}
