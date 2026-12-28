//! What a `tervin://` link can do, and the much longer list of what it cannot.
//!
//! Slice 18.5a. A link is the one input to Tervin that arrives with no user behind it:
//! macOS hands the url to this process on behalf of whatever produced it — a page in a
//! browser, a message, a document somebody opened — and the click that sent it was on
//! text that need not have said where it went. Spec 18 states the rule in a sentence:
//! *it may navigate; it must not run anything.*
//!
//! So the parser is the unit under test, and the table below is the argument. Every
//! refusal is asserted by the name of the rule that made it rather than by "an error
//! happened", because "refused" and "refused for the reason I thought" are different
//! claims and only the second one survives a rewrite of the parser.
//!
//! Three things here are not the parser:
//!
//! - **Real directories and a real database.** The half of the decision that depends on
//!   the machine — a project has to be a directory that exists, inside roots Tervin
//!   already trusts; a Thread has to be one the workspace holds — runs against a real
//!   `AppState` with a real SQLite database under a redirected `HOME`, and a real
//!   symlink, because a symlink out of the home directory is the case a textual check
//!   would wave through.
//! - **The shape of the code.** `nothing_on_the_link_path_can_run_a_command` reads the
//!   section of `commands.rs` and the handler in `lib.rs` that a link actually reaches,
//!   and fails if either mentions a way to start a process, write to a pane, start an
//!   agent, or answer a permission. That is the claim "it cannot run anything" as
//!   something a test can hold, rather than something a reviewer asserts once.
//! - **The bundle.** `plutil` — Apple's own parser, not a copy of one — reads
//!   `Info.plist` and the scheme it declares is compared against the scheme this code
//!   accepts and the identifier `tauri.conf.json` ships.
//!
//! **What none of it proves.** No `.app` was built and no link was ever opened: nothing
//! here registers a scheme with LaunchServices, and a test binary is not an application
//! bundle, and nobody has opened one by hand. The window is not exercised here
//! either, and deliberately: what it does when it hears
//! `link://opened` — the four refreshes for a project, the Thread loaded out of the event
//! store for a Thread — is `ui/src/app.link.dom.test.tsx`'s, on the side of the IPC
//! boundary where the store lives.

mod throwaway_home;

// Wrapped in a module because cargo's `--` filter matches test paths and not file
// names: without it, `cargo test -p tervin-app -- url_scheme` reports a green run of
// zero tests. The precedent is `completion_notice.rs`.
mod url_scheme {
    use std::path::{Path, PathBuf};
    use std::sync::{Arc, Mutex, MutexGuard};

    use tervin_app::commands::{self, link_for, navigation_for, Navigation, Refusal};
    use tervin_app::state::AppState;
    use tervin_core::thread::{AgentIdentity, Thread};
    use tervin_core::{ThreadId, Tier};

    /// One test at a time.
    ///
    /// `HOME` is process-wide, and it is what points `tervin_core::paths` at a temporary
    /// data directory instead of the developer's own — without which building `AppState`
    /// would open the real workspace database. Same shape, and the same reason, as
    /// `approval_decision_path.rs`.
    fn one_at_a_time() -> MutexGuard<'static, ()> {
        static LOCK: Mutex<()> = Mutex::new(());
        // A poisoned lock only means an earlier test panicked while holding it. The next
        // test sets `HOME` itself before touching anything, so there is no state to have
        // been corrupted.
        LOCK.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// A workspace with a real database and a real project, under a home of its own.
    struct Workspace {
        /// Held for the test's lifetime: dropping it removes the temporary directory,
        /// and `HOME` names it until then.
        home: crate::throwaway_home::ThrowawayHome,
        state: Arc<AppState>,
        /// The open project, which is inside the temporary home.
        project: PathBuf,
        /// A directory that is in neither root, for the refusal that matters most.
        /// Its own temporary directory rather than a name like `/usr`, so the test is
        /// about containment rather than about what this machine happens to have.
        outside: tempfile::TempDir,
    }

    impl Workspace {
        fn open() -> Self {
            let home = crate::throwaway_home::ThrowawayHome::new();
            std::env::set_var("HOME", home.path());
            let state = AppState::new().expect("could not build application state");

            let project = home.path().join("code/thing");
            std::fs::create_dir_all(&project).expect("could not make the project");
            // Through the real call the palette makes, so the root this is measured
            // against is the one a person opening a project would have left behind.
            commands::open_project(&state, &project);

            Self {
                home,
                state,
                project,
                outside: tempfile::tempdir().expect("could not make a directory outside"),
            }
        }

        /// The link that names `path`.
        fn project_link(path: &Path) -> String {
            format!("tervin://project{}", path.display())
        }

        /// Put a Thread on record, the way every other writer does.
        fn record_a_thread(&self) -> ThreadId {
            let thread = Thread::new(
                AgentIdentity::new("claude-code", "Claude Code", Tier::Structured),
                self.project.display().to_string(),
                "a Thread that already happened",
            );
            self.state
                .store
                .upsert_thread(&thread)
                .expect("could not record a Thread");
            thread.id
        }

        /// Nothing in this workspace is running, and nothing here started anything.
        fn holds_nothing_running(&self, after: &str) {
            assert!(
                self.state.panes.read().is_empty(),
                "a pane exists after {after}. A link may say what to look at and may not \
                 open anything that runs."
            );
            assert!(
                self.state.threads.read().is_empty(),
                "a Thread session exists after {after}. A link can name a Thread that \
                 already happened; it cannot start one."
            );
        }
    }

    /// Links that must be refused, with the name of the rule that has to refuse each.
    ///
    /// The first four are the exit criterion's own: a verb that asks for a command, a
    /// parameter smuggled onto a verb that is accepted, a traversal, and a traversal
    /// spelled in percent-escapes so that a check on the raw text alone would miss it.
    const REFUSED: &[(&str, &str)] = &[
        ("tervin://run?cmd=rm%20-rf", "unknown_verb"),
        ("tervin://exec/id", "unknown_verb"),
        ("tervin://pty/write", "unknown_verb"),
        ("tervin://settings/set", "no_such_page"),
        ("tervin://settings", "nothing_named"),
        ("tervin://settings/keys?chord=x", "carries_a_query"),
        ("tervin://settings/keys/x", "no_such_page"),
        ("tervin://tab", "nothing_named"),
        ("tervin://tab/tmp?command=id", "carries_a_query"),
        ("tervin://tab/tmp#id", "carries_a_fragment"),
        ("tervin://tab/tmp/%2e%2e/etc", "traversal"),
        ("tervin://tab/tmp%0aid", "control_character"),
        ("tervin://layout/", "nothing_named"),
        ("tervin://layout/Work?run=1", "carries_a_query"),
        ("tervin://layout/Work%0a", "control_character"),
        ("tervin://approve/req_1", "unknown_verb"),
        // The allowlist is not the only thing standing between a page and a parameter:
        // a query on a verb that *is* accepted is refused too, rather than opening the
        // project and quietly dropping the rest of the link.
        ("tervin://project/tmp?cmd=id", "carries_a_query"),
        ("tervin://thread/thr_1?cmd=id", "carries_a_query"),
        ("tervin://project/tmp?", "carries_a_query"),
        ("tervin://project/tmp#cmd=id", "carries_a_fragment"),
        ("tervin://thread/../..", "traversal"),
        ("tervin://project/Users/me/../../../etc", "traversal"),
        ("tervin://project/%2e%2e/%2e%2e/etc", "traversal"),
        ("tervin://project/tmp/%zz", "malformed_escape"),
        ("tervin://project/tmp/%", "malformed_escape"),
        ("tervin://project/%00etc", "control_character"),
        ("tervin://project/%1b[2Jetc", "control_character"),
        ("https://example.com/", "not_our_scheme"),
        ("file:///etc/passwd", "not_our_scheme"),
        ("tervin:project/x", "no_verb"),
        ("tervin://project", "nothing_named"),
        ("tervin://project/", "nothing_named"),
        ("tervin://thread", "nothing_named"),
        ("tervin://thread/", "nothing_named"),
        ("tervin://thread/thr_one/thr_two", "not_one_identifier"),
        ("not a url at all", "not_a_url"),
    ];

    #[test]
    fn a_link_that_asks_for_anything_but_the_verbs_is_refused_by_name() {
        for (url, expected) in REFUSED {
            let refusal = link_for(url)
                .err()
                .unwrap_or_else(|| panic!("{url} was accepted. It must not be."));
            assert_eq!(
                &refusal.code, expected,
                "{url} was refused as {} rather than {expected}: {}",
                refusal.code, refusal.reason
            );
            says_why(url, &refusal);
        }
    }

    /// Every refusal owes the log a sentence, and owes it in one line.
    ///
    /// The reason is written to `TERVIN_LOG` and read in a terminal, and the text in it
    /// came from whoever sent the link. A newline would let that text forge a second log
    /// line; the parser's own `quoted` is what stops it, and this is what notices if it
    /// ever stops being called.
    fn says_why(url: &str, refusal: &Refusal) {
        assert!(
            !refusal.code.is_empty(),
            "{url} was refused with no rule named"
        );
        assert!(
            refusal.reason.trim().ends_with('.'),
            "the refusal for {url} is not a sentence: {:?}",
            refusal.reason
        );
        assert!(
            !refusal.reason.contains('\n') && !refusal.reason.contains('\r'),
            "the refusal for {url} spans more than one line, so what was sent can forge \
             a log line: {:?}",
            refusal.reason
        );
        assert!(
            !refusal.reason.chars().any(|c| c.is_control()),
            "the refusal for {url} carries a control character into the log: {:?}",
            refusal.reason
        );
    }

    #[test]
    fn the_allowlist_is_five_verbs_and_none_of_them_is_a_thing_to_do() {
        // As slices, so that another verb fails this assertion and reads the sentence
        // below. Compared as arrays it would be a type error instead, which is a
        // failure that says nothing about why the list is this long.
        assert_eq!(
            commands::VERBS.as_slice(),
            ["project", "thread", "tab", "layout", "settings"].as_slice(),
            "the verb list changed. Each of these names something to look at; another \
             entry is a decision about what a web page can cause, not a feature."
        );

        for verb in [
            "run", "exec", "open", "write", "eval", "command", "shell", "sudo", "install",
            "approve", "agent", "start", "send", "trigger", "workflow",
        ] {
            let url = format!("tervin://{verb}/anything");
            let refusal = link_for(&url)
                .err()
                .unwrap_or_else(|| panic!("{url} was accepted. It is not a verb."));
            assert_eq!(refusal.code, "unknown_verb", "{url}: {}", refusal.reason);
            assert!(
                refusal.reason.contains(verb),
                "the refusal for {url} does not say what was asked for: {}",
                refusal.reason
            );
        }
    }

    #[test]
    fn a_link_longer_than_any_path_is_refused_unread() {
        let url = format!("tervin://project/{}", "a".repeat(5000));
        let refusal = link_for(&url).expect_err("a 5 KiB link was accepted");
        assert_eq!(refusal.code, "too_long");
        // The refusal names the size and not the link: a log line holding five kilobytes
        // of somebody else's text is the failure this bound exists to prevent.
        assert!(
            !refusal.reason.contains("aaaa"),
            "the refusal quoted the link back into the log: {}",
            refusal.reason
        );
    }

    #[test]
    fn a_project_outside_the_open_project_and_the_home_directory_is_refused() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        let url = Workspace::project_link(w.outside.path());
        let refusal = navigation_for(&w.state, &url)
            .err()
            .unwrap_or_else(|| panic!("{url} was accepted, and it is in neither root"));
        assert_eq!(refusal.code, "outside_the_roots", "{}", refusal.reason);
        // Not a confirmation sheet, which is what `open_path` offers for the same two
        // roots. There is nobody to ask: the link arrived from whatever produced it.
        assert!(
            refusal.reason.contains("palette"),
            "the refusal does not say what to do instead: {}",
            refusal.reason
        );
        assert_eq!(
            w.state.project_root(),
            w.project,
            "a refused link moved the open project"
        );
    }

    #[test]
    fn a_link_to_the_home_directory_itself_does_not_make_it_the_project() {
        // Inside "the open project or the home directory" by containment, and the one
        // directory in it that is no project: rooted at `~`, every file the user owns is
        // in scope for a Thread. Every other route to a project root refuses it, and a
        // link is the route with nobody behind the choice.
        let _guard = one_at_a_time();
        let w = Workspace::open();

        let url = Workspace::project_link(w.home.path());
        let refusal = navigation_for(&w.state, &url)
            .err()
            .unwrap_or_else(|| panic!("{url} was accepted, and it names the home directory"));
        assert_eq!(refusal.code, "home_directory", "{}", refusal.reason);
        assert!(
            refusal.reason.contains("palette"),
            "the refusal does not say what to do instead: {}",
            refusal.reason
        );
        assert_eq!(
            w.state.project_root(),
            w.project,
            "a refused link moved the open project"
        );
    }

    #[cfg(unix)]
    #[test]
    fn the_home_directory_is_refused_under_every_spelling_that_reaches_it() {
        // The reviewer's case: the open project is the directory above home, so
        // containment passes, and the link names home in a spelling that is not the one
        // `HOME` holds. Which directory it is decides, and its name does not.
        let _guard = one_at_a_time();
        let w = Workspace::open();
        let users = w.home.path().join("Users");
        let home = users.join("alice");
        std::fs::create_dir_all(&home).expect("could not make the home");
        std::env::set_var("HOME", &home);
        commands::open_project(&w.state, &users);

        let link = users.join("link-to-alice");
        std::os::unix::fs::symlink(&home, &link).expect("could not plant the link");
        let mut spellings = vec![
            ("a trailing slash", format!("{}/", home.display())),
            ("a symlink", link.display().to_string()),
        ];
        // One directory under two names only where the volume folds case, which APFS
        // does by default and need not. On a case-sensitive volume `ALICE` names
        // nothing, the link is refused as missing, and there is no claim to make.
        let shouted = users.join("ALICE");
        if shouted.exists() {
            spellings.push(("another case", shouted.display().to_string()));
        }

        for (what, path) in spellings {
            let url = format!("tervin://project{path}");
            let refusal = navigation_for(&w.state, &url)
                .err()
                .unwrap_or_else(|| panic!("{what}: {url} was accepted, and it is home"));
            assert_eq!(refusal.code, "home_directory", "{what}: {}", refusal.reason);
        }
    }

    #[test]
    fn a_symlink_that_leaves_the_home_directory_is_refused_where_it_points() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        // Inside the home directory by every textual measure, and outside it in fact.
        let link = w.project.join("elsewhere");
        std::os::unix::fs::symlink(w.outside.path(), &link).expect("could not make a symlink");

        // Named through the *resolved* project directory, so that the string in the link
        // is a prefix match for the home directory on its own. Without that, a temporary
        // directory on macOS is reached through `/var` — a symlink to `/private/var` —
        // and this would be refused for that reason rather than for the symlink under
        // test, which would leave the claim true and unasserted.
        let named = w
            .project
            .canonicalize()
            .expect("the project is not there")
            .join("elsewhere");
        let url = Workspace::project_link(&named);
        let refusal = navigation_for(&w.state, &url)
            .err()
            .unwrap_or_else(|| panic!("{url} was accepted; it resolves outside both roots"));
        assert_eq!(
            refusal.code, "outside_the_roots",
            "a symlink out of the home directory was accepted on the strength of where \
             it sits rather than where it points: {}",
            refusal.reason
        );
    }

    #[test]
    fn a_project_link_names_a_directory_that_is_there_and_nothing_else() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        let elsewhere = w.home.path().join("code/other");
        std::fs::create_dir_all(&elsewhere).expect("could not make a second project");
        let expected = elsewhere
            .canonicalize()
            .expect("the second project is not there");

        let url = Workspace::project_link(&elsewhere);
        let navigation = navigation_for(&w.state, &url)
            .unwrap_or_else(|e| panic!("{url} was refused: {} — {}", e.code, e.reason));

        // Deciding moved nothing on its own. Opening the project is a separate call, and
        // the host makes it only on this branch.
        assert_eq!(w.state.project_root(), w.project);

        match navigation {
            Navigation::Project { path } => {
                assert_eq!(path, expected);
                commands::open_project(&w.state, &path);
            }
            other => panic!("a project link produced {other:?}"),
        }

        assert_eq!(
            w.state.project_root(),
            expected,
            "the project link did not open the project"
        );
        w.holds_nothing_running("a project link");
    }

    #[test]
    fn a_project_link_naming_a_file_or_a_path_that_is_gone_is_refused() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        let file = w.project.join("README.md");
        std::fs::write(&file, "not a project").expect("could not write a file");
        let refusal = navigation_for(&w.state, &Workspace::project_link(&file))
            .expect_err("a file was accepted as a project");
        assert_eq!(refusal.code, "not_a_dir", "{}", refusal.reason);

        let missing = w.project.join("never-existed");
        let refusal = navigation_for(&w.state, &Workspace::project_link(&missing))
            .expect_err("a path that is not there was accepted");
        assert_eq!(refusal.code, "no_such_path", "{}", refusal.reason);
    }

    #[test]
    fn a_thread_link_names_one_that_is_already_on_record() {
        let _guard = one_at_a_time();
        let w = Workspace::open();
        let recorded = w.record_a_thread();

        let url = format!("tervin://thread/{}", recorded.as_str());
        let navigation = navigation_for(&w.state, &url)
            .unwrap_or_else(|e| panic!("{url} was refused: {} — {}", e.code, e.reason));
        match navigation {
            Navigation::Thread { id } => assert_eq!(id, recorded),
            other => panic!("a thread link produced {other:?}"),
        }

        // A Thread the workspace does not hold is refused rather than created. This is
        // the whole of the grant: a link can point at a conversation that happened.
        let refusal = navigation_for(&w.state, "tervin://thread/thr_invented")
            .expect_err("a Thread that was never recorded was accepted");
        assert_eq!(refusal.code, "no_such_thread", "{}", refusal.reason);
        w.holds_nothing_running("a thread link");
    }

    /// What each link may cause, exhaustively: another `Navigation` variant fails to compile here,
    /// which is where somebody adding one has to argue that a link may cause it.
    fn only_names_something(navigation: &Navigation) {
        match navigation {
            Navigation::Project { path } | Navigation::Tab { path } => assert!(path.is_dir()),
            Navigation::Thread { id: _ } => {}
            Navigation::Layout { id } => assert!(id.starts_with("layout:")),
            Navigation::Settings { page } => assert!(commands::SETTINGS_PAGES.contains(page)),
        }
    }

    #[test]
    fn a_tab_link_names_a_folder_a_project_link_could_reach_and_the_home_folder() {
        let _guard = one_at_a_time();
        let w = Workspace::open();
        let link = |path: &Path| format!("tervin://tab{}", path.display());

        for folder in [w.project.as_path(), w.home.path()] {
            let navigation = navigation_for(&w.state, &link(folder)).expect("refused");
            only_names_something(&navigation);
            assert_eq!(
                navigation,
                Navigation::Tab {
                    path: folder.canonicalize().unwrap()
                }
            );
        }
        let file = w.project.join("README.md");
        std::fs::write(&file, "").unwrap();
        let out = w.project.join("out");
        std::os::unix::fs::symlink(w.outside.path(), &out).unwrap();
        // Through the resolved home, so that only the link itself leads outside.
        let out = w.project.canonicalize().unwrap().join("out");
        for (path, code) in [
            (w.project.join("never-existed"), "no_such_path"),
            (file, "not_a_dir"),
            (w.outside.path().to_path_buf(), "outside_the_roots"),
            (out, "outside_the_roots"),
        ] {
            let refusal = navigation_for(&w.state, &link(&path)).expect_err("accepted");
            assert_eq!(refusal.code, code, "{}", path.display());
        }
        assert_eq!(w.state.project_root(), w.project);
        w.holds_nothing_running("a tab link");
    }

    #[test]
    fn a_layout_link_names_exactly_one_layout_the_person_saved() {
        let _guard = one_at_a_time();
        let w = Workspace::open();
        let save = |id: &str, name: &str| w.state.store.save_workspace(id, name, "{}").unwrap();
        save("layout:1", "Work day");
        save("layout:2", "Twice");
        save("layout:3", "Twice");
        save("session", "Session");

        let navigation = navigation_for(&w.state, "tervin://layout/Work%20day").expect("refused");
        only_names_something(&navigation);
        assert_eq!(
            navigation,
            Navigation::Layout {
                id: "layout:1".into()
            }
        );
        for (name, code) in [
            ("Twice", "two_layouts"),
            ("Session", "no_such_layout"),
            ("layout:1", "no_such_layout"),
            ("work%20day", "no_such_layout"),
        ] {
            let refusal =
                navigation_for(&w.state, &format!("tervin://layout/{name}")).expect_err("accepted");
            assert_eq!(refusal.code, code, "{name}");
        }
        w.holds_nothing_running("a layout link");
    }

    #[test]
    fn a_settings_link_names_a_page_and_carries_no_value() {
        let _guard = one_at_a_time();
        let w = Workspace::open();
        let navigation =
            navigation_for(&w.state, "tervin://settings/boardrules/").expect("refused");
        only_names_something(&navigation);
        assert_eq!(navigation, Navigation::Settings { page: "boardRules" });
    }

    #[test]
    fn a_refused_link_leaves_the_workspace_exactly_as_it_was() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        for (url, _) in REFUSED {
            assert!(
                navigation_for(&w.state, url).is_err(),
                "{url} was accepted by the half of the parse that knows about this \
                 machine, although the half that does not refused it"
            );
        }

        assert_eq!(
            w.state.project_root(),
            w.project,
            "one of the refused links moved the open project"
        );
        w.holds_nothing_running("a table of refused links");
    }

    // ---------------------------------------------------------------------------
    // The shape of the code, which is where "it cannot run anything" is decided.
    // ---------------------------------------------------------------------------

    /// Calls a link must not be able to reach, and what each one would let it cause.
    ///
    /// The list is the audit. A parser that refuses everything is worth nothing if the
    /// code on the far side of it grows a second thing to do with what it accepted, and
    /// that growth is one line that reviews well.
    const CANNOT_REACH: &[(&str, &str)] = &[
        ("Command::new", "start a process"),
        ("std::process", "start or replace a process"),
        ("pty_spawn", "open a pane running a program the link named"),
        ("pty_write", "type into a pane"),
        ("PtyConfig", "build a pane's launch configuration"),
        ("thread_start", "start an agent"),
        ("thread_send", "put a prompt to an agent that is running"),
        ("resolve_request", "answer a permission that is waiting"),
        ("settings_set", "change a setting"),
        ("settings_merge", "change part of a setting"),
        (
            "triggers_save",
            "save a trigger, which is a command that runs on a line of output",
        ),
        (
            "tauri_plugin_opener",
            "hand a path or a url to another application",
        ),
        (".eval(", "run script in the webview"),
    ];

    fn source(relative: &str) -> String {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(relative);
        std::fs::read_to_string(&path)
            .unwrap_or_else(|e| panic!("{} could not be read: {e}", path.display()))
    }

    /// `text` with whole-line comments removed.
    ///
    /// The scan is about calls and not about prose: this section's own documentation
    /// explains what a link may not do, and a check that failed on the sentence saying
    /// so would be unusable. A trailing comment on a line of code stays, which is the
    /// conservative direction.
    fn code_only(text: &str) -> String {
        text.lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n")
    }

    /// The `tervin://` section of `commands.rs`, from its banner to the next one.
    ///
    /// The end is found by the start of the next banner rather than by a full one,
    /// because the banners in that file are not all the same width and a scan that
    /// depended on the count of `=` would break on a rename that changed nothing.
    fn link_section() -> String {
        let text = source("src/commands.rs");
        let start = text
            .find("tervin:// links")
            .expect("the tervin:// section of commands.rs is not there under that name");
        let rest = &text[start..];
        let end = rest
            .find("\n// =")
            .expect("the tervin:// section has no end banner");
        rest[..end].to_string()
    }

    /// The body of `open_link` in `lib.rs`, which is everything a link reaches outside
    /// the parser.
    fn link_handler() -> String {
        let text = source("src/lib.rs");
        let start = text
            .find("fn open_link(")
            .expect("lib.rs has no open_link, so nothing acts on a link at all");
        let rest = &text[start..];
        let end = rest
            .find("\n}\n")
            .expect("open_link does not end where a top-level function ends");
        rest[..end].to_string()
    }

    #[test]
    fn nothing_on_the_link_path_can_run_a_command() {
        let section = link_section();
        let handler = link_handler();

        // Guards first: a renamed banner or a renamed function would make every
        // assertion below vacuously true and report success while reading nothing.
        for (what, text, must_contain) in [
            ("the tervin:// section", &section, "fn navigation_for"),
            ("open_link", &handler, "navigation_for"),
        ] {
            assert!(
                text.contains(must_contain),
                "the scan of {what} found {} characters and none of them were \
                 {must_contain} — the scan is broken",
                text.len()
            );
        }

        let held = source("src/opened_links.rs");
        for (source_name, text) in [
            ("commands.rs", section),
            ("lib.rs", handler),
            ("opened_links.rs", held),
        ] {
            let code = code_only(&text);
            for (needle, what_it_would_do) in CANNOT_REACH {
                assert!(
                    !code.contains(needle),
                    "the link path in {source_name} mentions {needle}, which would let a \
                     `tervin://` link {what_it_would_do}. A link may say what to look at \
                     and may not say what to do."
                );
            }
        }
    }

    // ---------------------------------------------------------------------------
    // The bundle, which is how macOS knows to hand a link over at all.
    // ---------------------------------------------------------------------------

    fn crate_file(relative: &str) -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join(relative)
    }

    /// A property list as JSON, read by Apple's own parser.
    ///
    /// `plutil` rather than a plist crate, for the reason the rest of this suite drives
    /// real things: the claim is about the file the bundler will merge and macOS will
    /// read, and a second parser agreeing with a first one is not that claim. `None`
    /// when the tool is absent, which is how a contributor without it gets a green suite
    /// rather than a red one.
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
    fn the_bundle_claims_exactly_the_scheme_this_code_accepts() {
        let plist = crate_file("Info.plist");
        let Some(parsed) = plist_as_json(&plist) else {
            // No plutil: not a Mac, and nothing here is claimed about one.
            return;
        };

        let types = parsed["CFBundleURLTypes"]
            .as_array()
            .expect("Info.plist declares no CFBundleURLTypes, so macOS hands Tervin nothing");
        assert_eq!(
            types.len(),
            1,
            "Info.plist claims more than one url type. Each is a way into this process."
        );

        let schemes: Vec<&str> = types[0]["CFBundleURLSchemes"]
            .as_array()
            .expect("the url type declares no schemes")
            .iter()
            .map(|s| s.as_str().expect("a scheme is not a string"))
            .collect();
        assert_eq!(
            schemes,
            [commands::URL_SCHEME],
            "the bundle and the parser disagree about which scheme Tervin answers to. A \
             scheme claimed here and refused there puts Tervin in the Open With list for \
             links it does nothing about."
        );

        // The identifier is what LaunchServices uses to tell two claims on one scheme
        // apart, so a bundle naming somebody else's is a bundle claiming their links.
        let config: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(crate_file("tauri.conf.json")).unwrap())
                .expect("tauri.conf.json is not valid JSON");
        assert_eq!(
            types[0]["CFBundleURLName"].as_str(),
            config["identifier"].as_str(),
            "Info.plist names a bundle identifier that is not the one tauri.conf.json \
             ships."
        );
    }

    /// #985: under Open With, and never the application a `.command` file opens in by itself.
    #[test]
    fn a_command_file_can_be_opened_with_tervin_and_does_not_belong_to_it() {
        let Some(parsed) = plist_as_json(&crate_file("Info.plist")) else {
            return;
        };
        let types = parsed["CFBundleDocumentTypes"]
            .as_array()
            .expect("no document types");
        assert_eq!(types.len(), 1, "each type is a way into this process");
        assert_eq!(types[0]["LSHandlerRank"], "Alternate");
        assert_eq!(types[0]["CFBundleTypeRole"], "Viewer");
        assert_eq!(
            types[0]["LSItemContentTypes"],
            serde_json::json!(["com.apple.terminal.shell-script"])
        );
    }

    // ---------------------------------------------------------------------------
    // "Open in Tervin", which is the same grant reached with the mouse.
    // ---------------------------------------------------------------------------
    //
    // Slice 18.5b. A Service is the one route into Tervin that is *not* untrusted — the
    // folder came from a Finder selection and the menu item was chosen by the person
    // sitting there — and it is deliberately given no more than a link gets anyway. That
    // is not a claim about the handler's intentions: `macos::services::requested` returns
    // a `tervin://project/…` link and `install_services_menu` hands it to the same
    // `open_link` a real link reaches, so every refusal above applies to a Service
    // without being written a second time. What is left to test is the joint — that a
    // path Finder can produce survives being spelled as a link, and that the entry the
    // bundle offers is the one this code answers.

    use tervin_app::macos::services::{self, Requested};

    /// The link a Service would open `path` with, or a failure naming what it said
    /// instead.
    fn service_link(path: &Path) -> String {
        match services::requested(std::slice::from_ref(&path.to_path_buf())) {
            Requested::Open { link } => link,
            Requested::Nothing(why) => {
                panic!("a Service would not open {}: {why}", path.display())
            }
        }
    }

    #[test]
    fn a_folder_chosen_in_the_services_menu_opens_the_project_a_link_would() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        let elsewhere = w.home.path().join("code/from-finder");
        std::fs::create_dir_all(&elsewhere).expect("could not make a second project");
        let expected = elsewhere.canonicalize().expect("it is not there");

        // The two routes spell the same request, and the Service's spelling is the one
        // that has to survive a path Finder hands over rather than a person types.
        let link = service_link(&elsewhere);
        assert_eq!(
            link,
            Workspace::project_link(&elsewhere),
            "a folder with nothing unusual in its name produced a link that is not the \
             one the scheme's own tests use"
        );

        let navigation = navigation_for(&w.state, &link)
            .unwrap_or_else(|e| panic!("{link} was refused: {} — {}", e.code, e.reason));
        match navigation {
            Navigation::Project { path } => {
                assert_eq!(path, expected);
                commands::open_project(&w.state, &path);
            }
            other => panic!("a folder produced {other:?}"),
        }
        assert_eq!(
            w.state.project_root(),
            expected,
            "\"{}\" did not open the folder as the project root",
            services::MENU_ITEM
        );
        w.holds_nothing_running("a Services invocation");
    }

    #[test]
    fn a_folder_outside_the_permitted_roots_is_refused_from_the_services_menu_too() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        // The exit criterion's second half, and the reason the Service is built out of
        // the link rather than beside it: this refusal is not written anywhere in
        // `services`, and it holds because there is only one place that decides.
        let link = service_link(w.outside.path());
        let refusal = navigation_for(&w.state, &link).err().unwrap_or_else(|| {
            panic!(
                "{} was opened from the Services menu, and it is in neither root",
                w.outside.path().display()
            )
        });
        assert_eq!(refusal.code, "outside_the_roots", "{}", refusal.reason);
        assert_eq!(
            w.state.project_root(),
            w.project,
            "a refused Services invocation moved the open project"
        );
    }

    #[test]
    fn a_folder_named_with_a_query_a_fragment_or_an_escape_still_opens() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        // Every one of these is a legal directory name on macOS, and every one of them
        // means something to a url parser. A name left unencoded would be read as a
        // query, a fragment, an escape or a separator — and `%2e%2e` is the one that
        // would be read as a traversal, which is why it is in the list.
        for name in [
            "with a space",
            "asks?something",
            "hash#tag",
            "one%2e%2etwo",
            "a&b",
            "a+b",
            "quote'and\"quote",
            "café",
            "100%",
            "back\\slash",
        ] {
            let folder = w.project.join(name);
            std::fs::create_dir_all(&folder)
                .unwrap_or_else(|e| panic!("could not make {name}: {e}"));
            let expected = folder
                .canonicalize()
                .unwrap_or_else(|e| panic!("{name} is not there: {e}"));

            let link = service_link(&folder);
            let navigation = navigation_for(&w.state, &link).unwrap_or_else(|e| {
                panic!(
                    "a folder named {name} was refused as {}: {}",
                    e.code, e.reason
                )
            });
            match navigation {
                Navigation::Project { path } => assert_eq!(
                    path, expected,
                    "a folder named {name} opened somewhere else"
                ),
                other => panic!("a folder named {name} produced {other:?}"),
            }
        }
    }

    #[test]
    fn a_folder_whose_name_carries_a_control_character_is_refused_by_name() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        // A newline is legal in a macOS directory name and is refused here, exactly as
        // it is in a link: a path holding an escape sequence is not the path it looks
        // like, and the refusal is written to a log somebody reads in a terminal. It is
        // asserted rather than left to be discovered, because it is the one folder a
        // person could select in Finder and get nothing for.
        let folder = w.project.join("two\nlines");
        std::fs::create_dir_all(&folder).expect("could not make a folder with a newline");

        let link = service_link(&folder);
        let refusal = navigation_for(&w.state, &link)
            .expect_err("a folder with a newline in its name was accepted");
        assert_eq!(refusal.code, "control_character", "{}", refusal.reason);
    }

    #[test]
    fn a_file_is_not_a_project_and_the_bundle_offers_no_entry_beside_one() {
        let _guard = one_at_a_time();
        let w = Workspace::open();

        // Two halves of one decision. macOS is told to offer the entry for folders
        // only, so a file never gets a menu item that would do nothing…
        assert_eq!(
            services::SEND_FILE_TYPE,
            "public.folder",
            "the send type stopped being the UTI for a browsable directory, so the entry \
             is now offered for things Tervin cannot open"
        );
        // …and if one arrived anyway — a Service can be invoked by any application, not
        // only Finder — it is refused by the check the scheme already had.
        let file = w.project.join("notes.md");
        std::fs::write(&file, "not a project").expect("could not write a file");
        let refusal = navigation_for(&w.state, &service_link(&file))
            .expect_err("a file was opened as a project from the Services menu");
        assert_eq!(refusal.code, "not_a_dir", "{}", refusal.reason);
    }

    #[test]
    fn more_than_one_folder_is_refused_rather_than_chosen_between() {
        let one = PathBuf::from("/tmp/first");
        let two = PathBuf::from("/tmp/second");
        match services::requested(&[one, two]) {
            Requested::Nothing(why) => assert!(
                why.contains('2'),
                "the refusal does not say how many were selected: {why}"
            ),
            // Opening one of two is Tervin deciding which project the user meant, on the
            // strength of pasteboard order.
            Requested::Open { link } => panic!("two folders opened {link}"),
        }

        match services::requested(&[]) {
            Requested::Nothing(why) => assert!(!why.is_empty()),
            Requested::Open { link } => panic!("an empty selection opened {link}"),
        }
    }

    #[test]
    fn a_relative_path_never_becomes_a_link() {
        // Not a case Finder produces — a file url is absolute — but the one that decides
        // whether the path can be pasted onto the front of the verb. `code/thing` would
        // spell `tervin://projectcode/thing`, whose verb is `projectcode`.
        match services::requested(&[PathBuf::from("code/thing")]) {
            Requested::Nothing(why) => assert!(
                why.contains("absolute"),
                "the refusal does not say what was wrong with it: {why}"
            ),
            Requested::Open { link } => panic!("a relative path opened {link}"),
        }
    }

    /// The body of `install_services_menu` in `lib.rs`, which is everything a Service
    /// reaches outside the parser.
    fn services_handler() -> String {
        let text = source("src/lib.rs");
        let start = text.find("fn install_services_menu(").expect(
            "lib.rs has no install_services_menu, so the Services entry reaches nothing at \
             all",
        );
        let rest = &text[start..];
        let end = rest
            .find("\n}\n")
            .expect("install_services_menu does not end where a top-level function ends");
        rest[..end].to_string()
    }

    #[test]
    fn the_services_handler_can_reach_nothing_a_link_cannot() {
        let handler = services_handler();
        // The guard first, for `nothing_on_the_link_path_can_run_a_command`'s reason: a
        // renamed function would make everything below vacuously true.
        assert!(
            handler.contains("open_link"),
            "the Services handler does not go through `open_link`, so it is a second \
             route into the workspace with refusals of its own"
        );

        let code = code_only(&handler);
        for (needle, what_it_would_do) in CANNOT_REACH {
            assert!(
                !code.contains(needle),
                "the Services handler mentions {needle}, which would let \"{}\" {}. It \
                 opens a project and nothing else.",
                services::MENU_ITEM,
                what_it_would_do
            );
        }
    }

    #[test]
    fn the_bundle_offers_the_entry_this_code_answers() {
        let Some(parsed) = plist_as_json(&crate_file("Info.plist")) else {
            // No plutil: not a Mac, and nothing here is claimed about one.
            return;
        };

        let entries = parsed["NSServices"]
            .as_array()
            .expect("Info.plist declares no NSServices, so no Services entry appears at all");
        assert_eq!(
            entries.len(),
            1,
            "Info.plist declares more than one service. Each is an entry somebody can \
             invoke, and this code answers one selector."
        );
        let entry = &entries[0];

        // The selector is the joint. A disagreement here is a menu item that raises
        // `doesNotRecognizeSelector` rather than opening anything, and it fails at the
        // click rather than at the build.
        assert_eq!(
            entry["NSMessage"].as_str(),
            Some(services::MESSAGE),
            "the bundle names a selector `macos::services` does not implement"
        );
        assert_eq!(
            entry["NSMenuItem"]["default"].as_str(),
            Some(services::MENU_ITEM),
            "the words on the menu entry and the words this code logs and states in \
             Settings have drifted apart"
        );
        assert_eq!(
            entry["NSSendFileTypes"]
                .as_array()
                .expect("the service declares no send type, so it is offered for nothing")
                .iter()
                .map(|t| t.as_str().expect("a send type is not a string"))
                .collect::<Vec<_>>(),
            [services::SEND_FILE_TYPE],
            "the service is offered for something other than a folder. A `Navigation` \
             names a directory or a Thread; there is nothing else for an entry to open."
        );

        // NSPortName is how the Services machinery finds — or launches — the process,
        // and it is the application's name rather than its identifier.
        let config: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(crate_file("tauri.conf.json")).unwrap())
                .expect("tauri.conf.json is not valid JSON");
        assert_eq!(
            entry["NSPortName"].as_str(),
            config["productName"].as_str(),
            "the service names a port that is not this application's name, so choosing \
             the entry reaches nothing"
        );
    }

    #[test]
    fn the_scheme_lives_where_the_bundler_looks_for_it() {
        // Beside tauri.conf.json, which is the only place Tauri 2.11 merges a plist from
        // without being told: there is no configuration key for a url scheme, so a file
        // moved anywhere else is a scheme that is silently never registered.
        assert!(
            crate_file("Info.plist").is_file(),
            "crates/tervin-app/Info.plist is gone, so the built app claims no scheme and \
             a tervin:// link reaches nothing."
        );
        assert!(crate_file("tauri.conf.json").is_file());
    }
}
