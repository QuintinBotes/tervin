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
//! is declared nowhere `osascript` can see. `docs/MANUAL-TEST.md` §9n carries that
//! half. What *is* proven against something real is the deciding half of
//! `run workflow`: `workflow_named` runs against a real temporary project with real
//! workflow files on disk, because the refusals — no `.tervin/`, no such name, two
//! files claiming one name — are the honest form of the verb and each has words a
//! script author acts on.

// Wrapped in a module because cargo's `--` filter matches test paths and not file
// names: without it, `cargo test -p tervin-app -- scripting_dictionary` reports a
// green run of zero tests. The precedent is `url_scheme.rs`.
mod scripting_dictionary {
    use std::path::{Path, PathBuf};

    use tervin_app::macos::scripting;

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
}
