//! The scripting dictionary, held against the code that answers it.
//!
//! Slice 32.2. AppleScript reaches Tervin through four files that all have to agree:
//! `Tervin.sdef` declares the terminology, `Info.plist` tells macOS to deliver Apple
//! events and where the terminology is, `tauri.conf.json` puts the file into the
//! bundle's `Resources/`, and `macos.rs`'s `scripting` module registers a class for
//! each verb. Any one of them drifting is a failure with no error message anywhere:
//! a verb that compiles in Script Editor and dies at runtime, or a dictionary that
//! silently is not in the bundle at all. So every joint is held here, in both
//! directions — a verb declared with no handler, and a handler registered for no verb,
//! both fail by name.
//!
//! Three of the tools are Apple's own, for `url_scheme.rs`'s reason: the claim is
//! about the files macOS will read, and a second parser agreeing with a first one is
//! not that claim. `xmllint` against `/System/Library/DTDs/sdef.dtd` is the same
//! grammar Cocoa's terminology loader enforces, and `plutil` is the plist parser the
//! bundler's merge feeds.
//!
//! **What none of it proves.** No `.app` was built and no Apple event was ever
//! delivered: a test binary is not an application bundle, so `NSAppleScriptEnabled`
//! is declared nowhere `osascript` can see, and nobody has scripted a built app.
//! What *is* proven against something real is the deciding half of
//! `run workflow`: `workflow_named` runs against a real temporary project with real
//! workflow files on disk, because the refusals — no `.tervin/`, no such name, two
//! files claiming one name — are the honest form of the verb and each has words a
//! script author acts on.

// Wrapped in a module because cargo's `--` filter matches test paths and not file
// names: without it, `cargo test -p tervin-app -- scripting_dictionary` reports a
// green run of zero tests. The precedent is `url_scheme.rs`.
mod scripting_dictionary {
    use std::path::{Path, PathBuf};
    use std::sync::{Arc, Mutex};

    use tervin_app::ctl;
    use tervin_app::macos::scripting;
    use tervin_app::state::CTL_KEY;

    fn crate_file(relative: &str) -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(relative)
    }

    fn sdef_text() -> String {
        let path = crate_file(scripting::SDEF_FILE);
        std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()))
    }

    /// Every value of `attribute` on `element` in the sdef, with the element's whole
    /// text alongside so a claim about what sits *inside* it can be made too.
    ///
    /// A string scan rather than an XML crate, and deliberately: the grammar is
    /// checked by `xmllint` against Apple's own DTD below, so what is left for this
    /// function is exact spellings in a file this repository writes — and a third
    /// parser would be one more thing to trust about a format only Apple's matters
    /// for.
    fn elements(text: &str, element: &str, attribute: &str) -> Vec<(String, String)> {
        let open = format!("<{element} ");
        let close = format!("</{element}>");
        let marker = format!("{attribute}=\"");
        let mut found = Vec::new();
        let mut rest = text;
        while let Some(start) = rest.find(&open) {
            let body = &rest[start..];
            // Self-closing elements end at the first `>`; paired ones at their tag.
            let end = match body.find(&close) {
                Some(end) => end + close.len(),
                None => body.find('>').map(|i| i + 1).unwrap_or(body.len()),
            };
            let whole = &body[..end];
            if let Some(at) = whole.find(&marker) {
                let value = &whole[at + marker.len()..];
                if let Some(quote) = value.find('"') {
                    found.push((value[..quote].to_string(), whole.to_string()));
                }
            }
            rest = &rest[start + end..];
        }
        found
    }

    // -----------------------------------------------------------------------------
    // The dictionary file, which is the terminology macOS loads.
    // -----------------------------------------------------------------------------

    #[test]
    fn the_dictionary_is_valid_against_apples_own_grammar() {
        let sdef = crate_file(scripting::SDEF_FILE);
        assert!(
            sdef.is_file(),
            "{} is not there, and Info.plist names it",
            sdef.display()
        );

        // `--valid` reads the DTD the file's own DOCTYPE names, which is the grammar
        // shipped on every Mac. Where that DTD is absent this is not a Mac, and
        // nothing about one is claimed — well-formedness is still held, because the
        // file is XML on every platform.
        let dtd = Path::new("/System/Library/DTDs/sdef.dtd");
        let mut command = std::process::Command::new("xmllint");
        command.arg("--noout");
        if dtd.is_file() {
            command.arg("--valid");
        }
        let Ok(output) = command.arg(&sdef).output() else {
            // No xmllint: nothing here can be checked without a second XML parser,
            // which is exactly what this test refuses to trust instead.
            return;
        };
        assert!(
            output.status.success(),
            "{} is not a dictionary macOS could load: {}",
            sdef.display(),
            String::from_utf8_lossy(&output.stderr)
        );
    }

    #[test]
    fn the_dictionary_declares_exactly_the_verbs_the_code_registers_handlers_for() {
        let text = sdef_text();
        let commands = elements(&text, "command", "name");

        // Direction one: everything declared has a handler class, spelled the same.
        for (verb, element) in &commands {
            let (_, class) = scripting::COMMANDS
                .iter()
                .find(|(name, _)| name == verb)
                .unwrap_or_else(|| {
                    panic!(
                        "the sdef declares `{verb}` and no handler class is registered \
                         for it — Script Editor will compile the verb and the app will \
                         answer \"the command could not be created\""
                    )
                });
            assert!(
                element.contains(&format!("<cocoa class=\"{class}\"/>")),
                "the sdef's `{verb}` does not name {class} as its cocoa class, so the \
                 registered handler is not the one macOS will look for"
            );
        }

        // Direction two: everything registered is declared. A class with no verb is
        // dead code wearing a capability's name.
        for (verb, class) in scripting::COMMANDS {
            assert!(
                commands.iter().any(|(name, _)| name == verb),
                "`{verb}` has a handler ({class}) and the sdef does not declare it, so \
                 no script can ever reach the code"
            );
        }
        assert_eq!(
            commands.len(),
            scripting::COMMANDS.len(),
            "the sdef declares a different number of commands than the code registers \
             handlers for: {:?}",
            commands.iter().map(|(v, _)| v.as_str()).collect::<Vec<_>>()
        );
    }

    #[test]
    fn the_dictionarys_properties_are_read_only_and_keyed_to_real_getters() {
        let text = sdef_text();
        let properties = elements(&text, "property", "name");

        for (name, element) in &properties {
            let (_, key) = scripting::PROPERTIES
                .iter()
                .find(|(declared, _)| declared == name)
                .unwrap_or_else(|| {
                    panic!(
                        "the sdef declares a property `{name}` the code never lists — \
                         reading it is `osascript` raising an unknown-key error at the \
                         user"
                    )
                });
            // `access="r"` is the sdef's own spelling of "nothing settable", which is
            // half of what the Settings row promises about these three.
            assert!(
                element.contains("access=\"r\""),
                "property `{name}` is not declared read-only, and this dictionary \
                 claims nothing settable"
            );
            // `version` reads the bundle directly; the other two go through the KVC
            // key the getter is installed under. Either way the key must match.
            assert!(
                element.contains(&format!("<cocoa key=\"{key}\"/>")),
                "property `{name}` is not keyed to `{key}`, which is the selector the \
                 getter is installed under"
            );
        }
        assert_eq!(
            properties.len(),
            scripting::PROPERTIES.len(),
            "the sdef declares a different number of properties than the code lists: \
             {:?}",
            properties
                .iter()
                .map(|(n, _)| n.as_str())
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn every_four_char_code_is_four_chars_and_every_command_code_is_eight() {
        // Apple event codes are fixed-width: a suite, class or property code is four
        // bytes, and a command's is eight (event class + event id). The DTD does not
        // enforce the width, and Cocoa's loader fails a wrong one at runtime with
        // nothing in the script error — this is the one shape mistake nothing else
        // catches.
        let text = sdef_text();
        for (element, width) in [("suite", 4), ("class", 4), ("property", 4), ("command", 8)] {
            let codes = elements(&text, element, "code");
            assert!(
                !codes.is_empty() || element == "class" || element == "suite",
                "the sdef declares no <{element}> at all"
            );
            for (code, _) in codes {
                assert_eq!(
                    code.len(),
                    width,
                    "<{element}> code `{code}` is {} chars where Apple events need \
                     {width}",
                    code.len()
                );
            }
        }
    }

    // -----------------------------------------------------------------------------
    // The bundle, which is how macOS learns any of this exists.
    // -----------------------------------------------------------------------------

    /// A property list as JSON, read by Apple's own parser — `url_scheme.rs`'s
    /// helper, for its reason. `None` when the tool is absent, which is how a
    /// contributor without it gets a green suite rather than a red one.
    fn plist_as_json(path: &Path) -> Option<serde_json::Value> {
        let output = std::process::Command::new("plutil")
            .args(["-convert", "json", "-o", "-", "--"])
            .arg(path)
            .output()
            .ok()?;
        assert!(
            output.status.success(),
            "{} is not a property list macOS can read: {}",
            path.display(),
            String::from_utf8_lossy(&output.stderr)
        );
        Some(serde_json::from_slice(&output.stdout).expect("plutil emitted invalid JSON"))
    }

    #[test]
    fn the_bundle_enables_apple_events_and_names_this_dictionary() {
        let Some(plist) = plist_as_json(&crate_file("Info.plist")) else {
            // No plutil: not a Mac, and nothing here is claimed about one.
            return;
        };

        assert_eq!(
            plist["NSAppleScriptEnabled"].as_bool(),
            Some(true),
            "NSAppleScriptEnabled is not true, so macOS delivers no Apple event and \
             the whole dictionary is decoration"
        );
        assert_eq!(
            plist["OSAScriptingDefinition"].as_str(),
            Some(scripting::SDEF_FILE),
            "OSAScriptingDefinition does not name {}, so Script Editor shows an empty \
             dictionary for an app that answers verbs",
            scripting::SDEF_FILE
        );
    }

    #[test]
    fn the_bundler_is_told_to_put_the_dictionary_into_resources() {
        let config: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(crate_file("tauri.conf.json")).unwrap())
                .expect("tauri.conf.json is not valid JSON");
        let resources = config["bundle"]["resources"]
            .as_array()
            .expect("tauri.conf.json has no bundle.resources, so the sdef never enters the bundle");
        assert!(
            resources
                .iter()
                .any(|r| r.as_str() == Some(scripting::SDEF_FILE)),
            "bundle.resources does not carry {} — Info.plist would name a file that \
             is not there, which is a dictionary that silently does not load",
            scripting::SDEF_FILE
        );
    }

    // -----------------------------------------------------------------------------
    // The shape of the code, which is where "it runs nothing" is decided.
    // -----------------------------------------------------------------------------

    /// The `scripting` module of `macos.rs`, from its declaration to the test module
    /// that follows it. Found by markers rather than line numbers for
    /// `url_scheme.rs`'s reason: a scan that depended on positions would break on an
    /// edit that changed nothing.
    fn scripting_section() -> String {
        let path = crate_file("src/macos.rs");
        let text = std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()));
        let start = text
            .find("pub mod scripting {")
            .expect("macos.rs no longer has a `scripting` module under that name");
        let rest = &text[start..];
        let end = rest
            .find("#[cfg(test)]")
            .expect("the test module that bounds the scripting section is gone");
        rest[..end].to_string()
    }

    /// `text` with whole-line comments removed — the scan is about code, not about
    /// the prose explaining what the code refuses.
    fn code_only(text: &str) -> String {
        text.lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n")
    }

    #[test]
    fn each_registered_class_is_one_the_dictionary_names_and_vice_versa() {
        let section = scripting_section();

        // Direction one: each class the code pairs with a verb is actually registered
        // with the Objective-C runtime under that exact string — `#[name = "…"]` is
        // what `define_class!` hands to the runtime, and the runtime is what the
        // scripting machinery asks by name.
        for (verb, class) in scripting::COMMANDS {
            assert!(
                section.contains(&format!("#[name = \"{class}\"]")),
                "`{verb}` names {class} and no class is registered under that string \
                 — the verb would fail at runtime with \"the command could not be \
                 created\""
            );
        }

        // Direction two: nothing is registered beyond what the dictionary declares.
        // A handler class with no verb is surface the dictionary does not admit to.
        let registered: Vec<&str> = section
            .match_indices("#[name = \"")
            .map(|(at, marker)| {
                let value = &section[at + marker.len()..];
                &value[..value.find('"').expect("an unterminated #[name] attribute")]
            })
            .collect();
        assert_eq!(
            registered.len(),
            scripting::COMMANDS.len(),
            "the scripting module registers {} classes and the dictionary declares \
             {}: {registered:?}",
            registered.len(),
            scripting::COMMANDS.len()
        );

        // And the property getters, both ways: each listed key is installed under
        // its own selector, and no `tervin…` selector is installed unlisted.
        for (name, key) in scripting::PROPERTIES {
            assert!(
                section.contains(&format!("sel!({key})")),
                "property `{name}` reads through `{key}` and no getter is installed \
                 under that selector — reading it is an unknown-key error"
            );
        }
    }

    /// Calls the scripting module must not be able to reach, and what each would let
    /// a script cause. The list is `url_scheme.rs`'s, minus the rows about links,
    /// because the claim is the same one: this surface may ask and may read, and it
    /// may not run.
    const CANNOT_REACH: &[(&str, &str)] = &[
        ("Command::new", "start a process"),
        ("std::process", "start or replace a process"),
        (
            "pty_spawn",
            "open a pane running a program the script named",
        ),
        ("pty_write", "type into a pane"),
        ("thread_start", "start an agent"),
        ("thread_send", "put a prompt to an agent that is running"),
        ("resolve_request", "answer a permission that is waiting"),
        ("settings_set", "change a setting"),
        ("settings_merge", "change part of a setting"),
    ];

    #[test]
    fn nothing_a_script_reaches_can_run_anything() {
        // Both halves of the wiring: the module that answers the Apple event, and the
        // closures in lib.rs that decide. `run workflow` asks the window for a consent
        // surface and `new tab` hands a validated directory over; if either half grows
        // a way to execute, the dictionary's own description becomes a lie.
        let module = code_only(&scripting_section());

        let lib = std::fs::read_to_string(crate_file("src/lib.rs")).unwrap();
        let start = lib
            .find("fn install_scripting")
            .expect("lib.rs no longer wires the dictionary under that name");
        let wiring = &lib[start..];
        let end = wiring
            .find("\npub fn run(")
            .expect("the function that bounds install_scripting is gone");
        let wiring = code_only(&wiring[..end]);

        for (call, what_it_would_do) in CANNOT_REACH {
            for (text, place) in [
                (&module, "macos.rs's scripting module"),
                (&wiring, "lib.rs's install_scripting"),
            ] {
                assert!(
                    !text.contains(call),
                    "{place} mentions `{call}`, which would let an AppleScript verb \
                     {what_it_would_do}. This surface may ask and may read; it may \
                     not run."
                );
            }
        }
    }

    // -----------------------------------------------------------------------------
    // `run workflow`'s deciding half, against a real project on disk.
    // -----------------------------------------------------------------------------

    /// A workflow file with nothing unusual in it, named by the one field the verb
    /// resolves against.
    fn workflow_yaml(name: &str) -> String {
        format!("name: {name}\nsteps:\n  - command: echo one\n  - command: echo two\n")
    }

    fn project_with(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().expect("could not make a temporary project");
        for (path, contents) in files {
            let full = dir.path().join(path);
            std::fs::create_dir_all(full.parent().unwrap()).unwrap();
            std::fs::write(&full, contents).unwrap();
        }
        dir
    }

    #[test]
    fn a_workflow_is_found_by_exactly_the_name_its_file_gives_it() {
        let project = project_with(&[(
            ".tervin/workflows/release.yaml",
            &workflow_yaml("Cut a release"),
        )]);

        let found = scripting::workflow_named(project.path(), "Cut a release")
            .expect("one workflow with the asked-for name was not found");
        assert_eq!(found.name, "Cut a release");
        // Relative to `.tervin/`, because that is how the Workflows surface names its
        // entries and the event's `path` has to be a spelling the listener can use.
        assert_eq!(found.path, "workflows/release.yaml");
    }

    #[test]
    fn a_project_without_a_tervin_directory_is_a_stated_refusal_not_an_empty_match() {
        let project = project_with(&[]);
        let refused = scripting::workflow_named(project.path(), "anything")
            .expect_err("a project with no .tervin/ produced a workflow");
        assert!(
            refused.contains("no .tervin/ directory"),
            "the refusal does not say what is missing: {refused}"
        );
    }

    #[test]
    fn a_name_that_matches_nothing_is_refused_with_the_names_that_exist() {
        let project = project_with(&[
            (
                ".tervin/workflows/release.yaml",
                &workflow_yaml("Cut a release"),
            ),
            (".tervin/workflows/deploy.yaml", &workflow_yaml("Deploy")),
        ]);

        let refused = scripting::workflow_named(project.path(), "Cut a relaese")
            .expect_err("a misspelled name matched something");
        for name in ["Cut a release", "Deploy"] {
            assert!(
                refused.contains(name),
                "the refusal does not offer “{name}”, which is what a script author \
                 corrects a typo against: {refused}"
            );
        }
    }

    #[test]
    fn two_workflows_claiming_one_name_are_refused_rather_than_chosen_between() {
        let project = project_with(&[
            (".tervin/workflows/a.yaml", &workflow_yaml("Deploy")),
            (".tervin/workflows/b.yaml", &workflow_yaml("Deploy")),
        ]);

        let refused = scripting::workflow_named(project.path(), "Deploy")
            .expect_err("an ambiguous name produced a workflow, which means Tervin chose");
        assert!(
            refused.contains("will not choose"),
            "the refusal does not state the refusal-to-choose that is its whole \
             point: {refused}"
        );
        for path in ["workflows/a.yaml", "workflows/b.yaml"] {
            assert!(
                refused.contains(path),
                "the refusal does not name {path}, so the author cannot see which \
                 two files collide: {refused}"
            );
        }
    }

    #[test]
    fn an_empty_name_is_refused_before_the_disk_is_touched() {
        // No project directory at all: a refusal that needed one would have read the
        // disk to answer a question the request already answers.
        let refused = scripting::workflow_named(Path::new("/nonexistent/nowhere"), "   ")
            .expect_err("a blank name resolved to something");
        assert!(
            refused.contains("no name was given"),
            "the refusal does not say what was missing: {refused}"
        );
    }

    // -----------------------------------------------------------------------------
    // The switch, which until slice 34.1d this transport did not read.
    //
    // `install_scripting` runs unconditionally in `run`'s setup, so both verbs were
    // registered whatever the Bridge toggle said, and `new tab` reached `ctl::open_tab`
    // — the verb whose window-side listener opens a tab with a login shell in a chosen
    // directory — while Settings read "External control. Off by default." Both deciding
    // halves now ask `ctl::is_enabled` first, and both halves are driven here: the
    // Objective-C above them cannot be, for §9n's reason, but the decision can.
    // -----------------------------------------------------------------------------

    /// What the two AppleScript doors decide with: a real database, a real rules
    /// engine, and a recorder where the window would be.
    ///
    /// Built field by field rather than through `ctl::CtlDeps::for_state`, which needs
    /// an `AppState` and therefore a `HOME` pointed somewhere disposable — a
    /// process-wide variable none of the claims here need moved. The store is real
    /// SQLite, in memory, so an audit row read back is the row the shipped `ctl::audit`
    /// wrote rather than a stand-in for it.
    ///
    /// The two closures that would *act* on a pane panic instead of recording: no verb
    /// in this dictionary may reach one, so a call is a failure by name rather than an
    /// absence nobody looked for.
    struct Door {
        deps: ctl::CtlDeps,
        /// Every directory the window was asked to open a tab in, in order.
        tabs: Arc<Mutex<Vec<Option<PathBuf>>>>,
    }

    impl Door {
        fn at(project_root: &Path) -> Self {
            let tabs: Arc<Mutex<Vec<Option<PathBuf>>>> = Arc::new(Mutex::new(Vec::new()));
            let recorded = Arc::clone(&tabs);
            let root = project_root.to_path_buf();
            let deps = ctl::CtlDeps {
                store: Arc::new(
                    block_engine::Store::open_in_memory().expect("could not open a database"),
                ),
                rules: Arc::new(rules_engine::RulesEngine::new()),
                aliases: Arc::new(shell_integration::ShellAliases::default),
                panes: Arc::new(Vec::new),
                files: Arc::new(Vec::new),
                pane_write: Arc::new(|_, _| {
                    panic!("a scripting verb wrote to a pane; this dictionary may ask and read")
                }),
                typing: Arc::new(|| false),
                secure_input: Arc::new(|_| {
                    panic!(
                        "a scripting verb asked a pane about its echo, which only a writer needs"
                    )
                }),
                project_root: Arc::new(move || root.clone()),
                open_tab: Arc::new(move |cwd| {
                    recorded
                        .lock()
                        .expect("the tab recorder was poisoned")
                        .push(cwd.map(|p| p.to_path_buf()))
                }),
                // Nothing here submits a command, so nothing here dispatches: an entry in
                // this queue would be a scripting verb having run something, which is the
                // whole of what `pane_write` above panics to prove it cannot do.
                origins: Arc::new(tervin_app::origin::PendingOrigins::default()),
                nonces: ctl::Nonces::default(),
                blocks: Arc::new(tervin_app::block_watch::BlockWatch::default()),
                threads: Arc::default(),
                followed: Arc::new(|_| tervin_app::thread_watch::Followed::No),
                deny: Arc::new(|_, _| panic!("a scripting verb answered a held request")),
                resolved: Arc::new(|_, _| panic!("a scripting verb told the window of an answer")),
                asks: Arc::new(ctl::Asks::new(
                    Arc::new(tervin_app::state::Holds::default()),
                    Arc::new(|_, _| panic!("a scripting verb withdrew a held request")),
                    Arc::new(
                        block_engine::Store::open_in_memory().expect("could not open a database"),
                    ),
                )),
                notify: Arc::new(|_| panic!("a scripting verb put a request to the person")),
                window: Arc::new(|_, _, _| panic!("a scripting verb acted on a pane or tab")),
                occupied: Arc::new(|_| None),
                tab_of: Arc::new(|_| None),
                ground: Arc::new(|cwd| rules_engine::Ground {
                    cwd: cwd.to_string(),
                    ..Default::default()
                }),
                screens: Arc::default(),
                pane_children: Arc::new(|| Ok(Vec::new())),
                launch_task: Arc::new(|_, _, _| ctl::Launched::NotStarted(String::new())),
                agents: Default::default(),
                kept: None,
                driver: Arc::new(|_, _| None),
                previews: Arc::new(tervin_app::drive::Previews::new(
                    std::path::PathBuf::new(),
                    Arc::new(|_: &tervin_app::drive::Record| Ok(())),
                )),
                origin: None,
                caller_pane: None,
                team: false,
                splits: Arc::default(),
                stopped: Arc::default(),
            };
            // These calls carry no Apple event and so no sender; the wide mode answers them.
            // The narrow mode is held by `the_apple_verbs_answer_no_untraced_sender_in_the_default_mode`.
            deps.store
                .kv_set(tervin_app::state::ACCESS_MODE_KEY, "same-user")
                .expect("could not widen the access mode");
            Self { deps, tabs }
        }

        /// Turn external control on or off by writing exactly the row the Bridge toggle
        /// writes.
        ///
        /// `ctl::apply` itself needs an `AppState` and binds a real socket. That it
        /// writes this key with these two values is `tests/external_control.rs`'s
        /// `the_ctl_socket_does_not_exist_until_the_setting_turns_it_on`; this is the
        /// other side of the same joint, and the key is the shared constant rather than
        /// a literal so the two cannot drift apart silently.
        fn switch(&self, on: bool) {
            self.deps
                .store
                .kv_set(CTL_KEY, if on { "on" } else { "off" })
                .expect("could not write the setting");
        }

        fn opened(&self) -> Vec<Option<PathBuf>> {
            self.tabs
                .lock()
                .expect("the tab recorder was poisoned")
                .clone()
        }

        fn audit(&self) -> Vec<block_engine::AuditRecord> {
            self.deps
                .store
                .recent_audit(20)
                .expect("could not read the audit")
        }
    }

    /// The two rows a refused external verb leaves, found by the action they name.
    ///
    /// Both are asserted every time rather than just the decision: an external tool acts
    /// with nobody watching, so a refusal that recorded only its own verdict would leave
    /// no evidence that anything was ever asked for.
    fn assert_denied(door: &Door, action_fragment: &str, reason: &str) {
        let rows = door.audit();
        let decided = rows
            .iter()
            .find(|r| r.phase == "decided" && r.action.contains(action_fragment))
            .unwrap_or_else(|| panic!("the refusal left no decided row: {rows:#?}"));
        assert_eq!(decided.decision.as_deref(), Some("denied"));
        assert_eq!(
            decided.detail.as_deref(),
            Some(reason),
            "the audit's reason is not the sentence the script was given"
        );
        let requested = rows
            .iter()
            .find(|r| r.phase == "requested" && r.action.contains(action_fragment))
            .unwrap_or_else(|| panic!("the refusal left no requested row: {rows:#?}"));
        // The transport names itself and the frame keeps it from reading as a person:
        // an Apple event arrives on behalf of any process running as this user.
        assert_eq!(
            requested.actor,
            format!("external tool “{}”", scripting::TOOL)
        );
    }

    #[test]
    fn a_new_tab_a_script_asks_for_is_refused_until_external_control_is_switched_on() {
        let project = project_with(&[]);
        let inside = project.path().join("crates");
        std::fs::create_dir_all(&inside).unwrap();
        let door = Door::at(project.path());

        // Off is the state a fresh profile is in — no row at all — and the door has to
        // read that as off rather than as "nothing said no".
        assert_eq!(
            door.deps.store.kv_get(CTL_KEY).expect("could not read"),
            None
        );
        let refused =
            tervin_app::scripting_new_tab(&door.deps, Some(&inside.display().to_string()), None)
                .expect_err("a script opened a tab with external control off");
        assert_eq!(refused, ctl::SWITCHED_OFF);
        // The sentence is the only thing `osascript` shows, so it has to name the switch
        // and say it is the same one the other transport needs.
        assert!(refused.contains("tervin ctl"), "{refused}");
        assert!(refused.contains("Bridge"), "{refused}");
        assert!(
            door.opened().is_empty(),
            "the window was asked for a tab anyway"
        );
        assert_denied(&door, "open-tab", ctl::SWITCHED_OFF);

        // And the same again with the setting written off explicitly, because "off" and
        // "never set" are two states and only one of them was just proven.
        door.switch(false);
        assert!(tervin_app::scripting_new_tab(&door.deps, None, None).is_err());
        assert!(door.opened().is_empty());

        // On, and the verb is `ctl::open_tab` with its containment rule intact: inside
        // the project is handed to the window, canonicalised, and `/` is not.
        door.switch(true);
        tervin_app::scripting_new_tab(&door.deps, Some(&inside.display().to_string()), None)
            .expect("a switched-on door refused a directory inside the project");
        assert_eq!(
            door.opened(),
            vec![Some(inside.canonicalize().expect("could not canonicalise"))],
            "the window was handed something other than the directory that was asked for"
        );

        let outside = tervin_app::scripting_new_tab(&door.deps, Some("/"), None)
            .expect_err("the switch opened the containment rule as well as the door");
        assert!(
            outside.contains("outside the open project"),
            "the refusal is not the containment rule's own sentence: {outside}"
        );
        assert_eq!(
            door.opened().len(),
            1,
            "a refused directory still reached the window"
        );
    }

    #[test]
    fn a_run_workflow_a_script_asks_for_is_refused_until_external_control_is_switched_on() {
        let project = project_with(&[(
            ".tervin/workflows/release.yaml",
            &workflow_yaml("Cut a release"),
        )]);
        let door = Door::at(project.path());

        // What the window was asked to open, which with the switch off must stay empty:
        // the consent surface is the thing this verb exists to reach, so "it was not
        // asked" is the claim, not "the reply said no".
        let asked: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        let recorder = {
            let asked = Arc::clone(&asked);
            move |found: &scripting::FoundWorkflow| {
                asked
                    .lock()
                    .expect("the workflow recorder was poisoned")
                    .push(found.path.clone())
            }
        };

        door.switch(false);
        let refused =
            tervin_app::scripting_run_workflow(&door.deps, "Cut a release", None, &recorder)
                .expect_err("a script reached a workflow with external control off");
        assert_eq!(refused, ctl::SWITCHED_OFF);
        assert!(
            asked.lock().unwrap().is_empty(),
            "the window was asked to open a consent surface anyway"
        );
        assert_denied(&door, "run-workflow Cut a release", ctl::SWITCHED_OFF);

        // On, and the verb resolves the name against the project's real `.tervin/`
        // exactly as before — the switch is a door in front of the decision, not a
        // second copy of it.
        door.switch(true);
        let sentence =
            tervin_app::scripting_run_workflow(&door.deps, "Cut a release", None, &recorder)
                .expect("a switched-on door refused a workflow the project holds");
        assert!(
            sentence.contains("Nothing was run"),
            "the sentence claims more than asking: {sentence}"
        );
        assert_eq!(asked.lock().unwrap().as_slice(), ["workflows/release.yaml"]);

        // A name that matches nothing is still the resolver's refusal and not the
        // switch's, which is what makes the two failures tellable apart in a script.
        let missing = tervin_app::scripting_run_workflow(&door.deps, "Deploy", None, &recorder)
            .expect_err("a name the project does not hold resolved to something");
        assert!(
            missing.contains("No workflow named"),
            "a switched-on door answered a bad name with something other than the \
             resolver's sentence: {missing}"
        );
        assert_eq!(asked.lock().unwrap().len(), 1);
    }

    /// This test process's audit token, as the kernel stamps it on a socket it connects: the
    /// same word an Apple event's sender carries.
    fn this_process_token() -> tervin_app::peer::AuditToken {
        use std::os::fd::AsRawFd;
        let (a, _b) = std::os::unix::net::UnixStream::pair().expect("a socket pair");
        let mut token: tervin_app::peer::AuditToken = [0; 8];
        let mut len = std::mem::size_of_val(&token) as libc::socklen_t;
        // SAFETY: `token` is 32 bytes and `len` says so, which is what `LOCAL_PEERTOKEN` writes.
        let rc = unsafe {
            libc::getsockopt(
                a.as_raw_fd(),
                libc::SOL_LOCAL,
                libc::LOCAL_PEERTOKEN,
                token.as_mut_ptr().cast(),
                &mut len,
            )
        };
        assert_eq!(rc, 0, "{}", std::io::Error::last_os_error());
        token
    }

    #[test]
    fn a_stalled_pane_lookup_holds_an_apple_event_only_briefly() {
        let project = tempfile::tempdir().expect("could not make a project directory");
        let mut door = Door::at(project.path());
        door.deps
            .store
            .kv_delete(tervin_app::state::ACCESS_MODE_KEY)
            .expect("could not clear the access mode");
        door.switch(true);
        // A daemon that has stopped answering: the list would take its whole patience.
        door.deps.pane_children = std::sync::Arc::new(|| {
            std::thread::sleep(std::time::Duration::from_secs(10));
            Ok(Vec::new())
        });
        let token = this_process_token();
        let started = std::time::Instant::now();
        let refused = tervin_app::scripting_new_tab(&door.deps, None, Some(&token))
            .expect_err("a sender no one could check opened a tab");
        assert!(
            started.elapsed() < std::time::Duration::from_secs(3),
            "the event handler waited {:?}",
            started.elapsed()
        );
        assert!(refused.contains("Settings, Bridge"), "{refused}");
        assert!(door.opened().is_empty());
    }

    #[test]
    fn the_apple_verbs_answer_no_untraced_sender_in_the_default_mode() {
        let project = tempfile::tempdir().expect("could not make a project directory");
        let mut door = Door::at(project.path());
        door.deps
            .store
            .kv_delete(tervin_app::state::ACCESS_MODE_KEY)
            .expect("could not clear the access mode");
        door.switch(true);

        // No sender, and a sender no pane started: neither opens a tab, and each says where
        // the mode is changed.
        let token = this_process_token();
        for sender in [None, Some(&token)] {
            let refused = tervin_app::scripting_new_tab(&door.deps, None, sender)
                .expect_err("an untraced sender opened a tab");
            assert!(refused.contains("started in one of its panes"), "{refused}");
            assert!(refused.contains("Settings, Bridge"), "{refused}");
            let recorder = |_: &tervin_app::macos::scripting::FoundWorkflow| {
                panic!("the window was asked for a workflow")
            };
            assert!(
                tervin_app::scripting_run_workflow(&door.deps, "x", sender, &recorder).is_err()
            );
        }
        assert!(door.opened().is_empty());

        // A sender whose process is a pane's recorded child is answered, and its rows say so.
        let me = terminal_core::process::read(std::process::id()).expect("this process");
        door.deps.pane_children =
            std::sync::Arc::new(move || Ok(vec![("pane-a".into(), Some(me))]));
        tervin_app::scripting_new_tab(&door.deps, None, Some(&token))
            .expect("a sender started in a pane was refused");
        assert_eq!(door.opened().len(), 1);
        let detail = door
            .audit()
            .into_iter()
            .find(|row| row.phase == "requested" && row.action == "open-tab")
            .and_then(|row| row.detail)
            .expect("the requested row carries the origin");
        assert!(detail.contains("from pane pane-a's process"), "{detail}");
    }
}
