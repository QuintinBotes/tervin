//! A password typed at an unechoed prompt reaches nothing this crate persists.
//!
//! Spec 18.4's exit criterion is one sentence — *"a `sudo` password does not appear in
//! the database. A test asserts it."* — and this is that test. Everything below the
//! window is here and nothing is stubbed: a real `PtySession` on a real pty, the real
//! `BlockBuilder` a pane is given at spawn, the real `block_engine::Store` on a real
//! SQLite file under a redirected `HOME`, and `commands::save_scrollback`, which is the
//! body the `scrollback_save` IPC command calls.
//!
//! **The control test is the point of the file.** With echo off the kernel does not put
//! the typed characters into the pty's output at all, so "the string is in no row" would
//! be true of a test looking in entirely the wrong place. So the same string is typed
//! again into a `read` that *does* echo, and asserted to arrive in the Block's output.
//! One of these two failing means the pair still says something; both passing is what
//! makes the first a claim.
//!
//! **What this does not prove.** It does not press a key: input is written to the pty
//! rather than through the window's keyboard path, so nothing here exercises xterm, the
//! keymap or broadcast — `terminal-secureinput.dom.test.tsx` holds that end. It does not
//! run `sudo`, which would need a password belonging to whoever is running the suite;
//! `crates/terminal-core/tests/secure_input.rs` records the four real implementations
//! whose `tcsetattr` this `stty -echo` reproduces. And it does not go through
//! `pane_sink` itself, because that closure needs a Tauri `AppHandle` and a webview
//! `Channel`: what it does instead is make the same three calls `pane_sink` makes, in
//! the same order, which leaves the `app.emit` beside them unexercised here.

mod throwaway_home;

mod secure_input_capture {
    use block_engine::{Block, BlockBuilder, BlockEvent};
    use std::sync::mpsc;
    use std::sync::{Arc, Mutex, MutexGuard};
    use std::time::{Duration, Instant};
    use terminal_core::{PtyConfig, PtyEvent, PtySession};
    use tervin_app::commands::save_scrollback;
    use tervin_app::state::AppState;
    use tervin_core::{PaneId, SessionId};

    /// Generous, because this waits on a real shell on a real machine. Only reached
    /// when something is actually wrong.
    const TIMEOUT: Duration = Duration::from_secs(30);

    /// The string typed at the prompt.
    ///
    /// Unmistakable on purpose: nothing a shell, a `stty` error or a prompt could
    /// produce by itself, so finding it means finding this test's own input and not a
    /// substring that happened to appear.
    const SECRET: &str = "TERVIN-SUDO-CANARY-4f2ac81b";

    /// One test at a time.
    ///
    /// `HOME` is process-wide and is what points `tervin_core::paths` at a temporary
    /// data directory instead of the developer's own — without which building
    /// `AppState` would open the real workspace database and write real rows into it.
    /// Same shape, same reason, as `approval_decision_path.rs`.
    fn one_at_a_time() -> MutexGuard<'static, ()> {
        static LOCK: Mutex<()> = Mutex::new(());
        // A poisoned lock only means an earlier test panicked while holding it. The
        // next test sets `HOME` itself before touching anything.
        LOCK.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// A workspace with a real database in it, under a home of its own.
    struct Workspace {
        /// Held for the test's lifetime: dropping it removes the temporary data
        /// directory, and `HOME` names it until then.
        _home: crate::throwaway_home::ThrowawayHome,
        state: Arc<AppState>,
    }

    impl Workspace {
        fn open() -> Self {
            let home = crate::throwaway_home::ThrowawayHome::new();
            std::env::set_var("HOME", home.path());
            let state = AppState::new().expect("could not build application state");
            Self { _home: home, state }
        }
    }

    /// A live pane, assembled the way `commands::pty_spawn` assembles one.
    struct Pane {
        session: PtySession,
        rx: mpsc::Receiver<PtyEvent>,
        state: Arc<AppState>,
        pane_id: PaneId,
        builder: BlockBuilder,
        /// Reads the script's marks as signed: it writes a shell's marks by hand and holds
        /// no secret to sign them with.
        marks: terminal_core::ChunkAssembler,
        /// Every byte the renderer would have been sent.
        text: String,
        /// Blocks that reached the database, in the order they were written.
        stored: Vec<Block>,
    }

    impl Pane {
        /// Run `script` under `/bin/sh` in a pane of this workspace.
        fn run(workspace: &Workspace, script: &str) -> Self {
            let pane_id = PaneId::new();
            let cwd = std::env::temp_dir().display().to_string();
            let config = PtyConfig::command(
                pane_id.clone(),
                "/bin/sh",
                vec!["-c".to_string(), script.to_string()],
                Some(cwd.clone()),
            );

            let (tx, rx) = mpsc::channel::<PtyEvent>();
            let session = PtySession::spawn(
                config,
                Arc::new(move |event| {
                    let _ = tx.send(event);
                }),
            )
            .expect("could not open a pty");

            let builder = BlockBuilder::new(
                pane_id.clone(),
                SessionId::new(),
                cwd,
                workspace.state.spill_dir.clone(),
            );

            Self {
                session,
                rx,
                state: Arc::clone(&workspace.state),
                pane_id,
                builder,
                marks: terminal_core::ChunkAssembler::believing_every_mark(),
                text: String::new(),
                stored: Vec::new(),
            }
        }

        /// Pump events until `done` is satisfied or the deadline passes.
        ///
        /// The three calls in here are `pane_sink`'s, in `pane_sink`'s order: the bytes
        /// are collected as the renderer's, the chunk goes to the pane's builder, and a
        /// secure-input transition is recorded on the shared state before anything else
        /// can read it. A finished Block is written to the store, which is what
        /// `handle_block_events` does on its own thread.
        fn wait_for(&mut self, done: impl Fn(&Pane) -> bool) -> bool {
            let deadline = Instant::now() + TIMEOUT;
            while Instant::now() < deadline {
                if done(self) {
                    return true;
                }
                match self.rx.recv_timeout(Duration::from_millis(100)) {
                    Ok(PtyEvent::Chunk(chunk)) => {
                        self.text.push_str(&String::from_utf8_lossy(&chunk.bytes));
                        self.marks.push(&chunk.bytes);
                        let chunk = self.marks.take(
                            chunk.pane_id,
                            chunk.color_scheme_updates,
                            chunk.alternate_screen,
                        );
                        let events = self.builder.consume(&chunk);
                        self.persist(events);
                    }
                    Ok(PtyEvent::SecureInput { pane_id, active }) => {
                        self.state.set_secure_input(&pane_id, active);
                    }
                    Ok(PtyEvent::Exited { exit_code, .. }) => {
                        let events = self.builder.on_session_end(exit_code);
                        self.persist(events);
                        return done(self);
                    }
                    Err(mpsc::RecvTimeoutError::Timeout) => continue,
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
            done(self)
        }

        fn persist(&mut self, events: Vec<BlockEvent>) {
            for event in events {
                if let BlockEvent::Finished(block) = event {
                    self.state
                        .store
                        .upsert_block(&block)
                        .expect("could not write a block");
                    self.stored.push(block);
                }
            }
        }

        fn send(&self, bytes: &[u8]) {
            self.session
                .write(bytes)
                .expect("could not write to the pty");
        }

        fn holds_secure_input(&self) -> bool {
            self.state.is_secure_input(&self.pane_id)
        }

        /// Everything the Block engine kept about this pane, read back out of SQLite.
        ///
        /// Read back rather than taken from the in-memory `Block`, because the claim is
        /// about the database: a Block whose output was written and then read is the
        /// only version of it that outlives the process.
        fn rows(&self) -> Vec<(String, String)> {
            self.stored
                .iter()
                .map(|block| {
                    let stored = self
                        .state
                        .store
                        .get_block(&block.id)
                        .expect("could not read a block back")
                        .expect("a block that was written was not there to read");
                    // `read_full_output` rather than the inline head, because it is
                    // what "the raw terminal output is always available" is backed by
                    // — and a Block that spilled would hide the string from a test
                    // reading only the row.
                    let output = self
                        .state
                        .store
                        .read_full_output(&block.id)
                        .expect("could not read a block's output back");
                    (
                        stored.command,
                        String::from_utf8_lossy(&output).into_owned(),
                    )
                })
                .collect()
        }
    }

    /// What the shell runs: a command whose output span holds an unechoed read.
    ///
    /// The OSC marks are what a shell with Tervin's hook emits, written by hand so this
    /// file does not need a configured zsh to make a Block — `blocks_end_to_end.rs`
    /// owns the claim that a real shell emits them. `7373;cmd=` carries the command
    /// text base64-encoded, which is the one field OSC 133 has no room for.
    ///
    /// `read` rather than `sudo`, for the reason the module header gives. Everything
    /// between `133;C` and `133;D` is what the Block captures as output, and the
    /// unechoed read sits squarely inside it — which is the arrangement that makes a
    /// leak into a Block possible at all.
    ///
    /// The trailing `read _done` is what keeps the shell alive after echo comes back,
    /// and it is there instead of a sleep. The watcher polls the master and a shell
    /// that exited a millisecond after `stty echo` can be gone before the restore is
    /// observed — `PtyEvent::Exited` ends every claim a pane made, so a test asserting
    /// the window *closed* has to hold the pane open long enough to be told. Canonical
    /// and echoing, so it reads as no prompt at all.
    fn script(echo_off: bool) -> String {
        // `sudo -v` is the command the Block will be *about*; nothing runs it.
        let cmd = base64_of("sudo -v");
        let (off, on) = if echo_off {
            ("stty -echo; ", "stty echo; ")
        } else {
            ("", "")
        };
        format!(
            "printf '\\033]133;A\\a'; \
             printf '\\033]7373;cmd={cmd}\\a'; \
             printf '\\033]133;C\\a'; \
             printf 'Password: '; \
             {off}read secret; {on}\
             printf '\\nSorry, try again.\\n'; \
             printf '\\033]133;D;1\\a'; \
             printf '\\033]133;A\\a'; \
             printf 'DONE-SCRIPT\\n'; \
             read _done"
        )
    }

    /// Standard base64, written out rather than pulled in as a dependency for one call.
    fn base64_of(text: &str) -> String {
        const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let bytes = text.as_bytes();
        let mut out = String::new();
        for group in bytes.chunks(3) {
            let b = [
                group[0],
                *group.get(1).unwrap_or(&0),
                *group.get(2).unwrap_or(&0),
            ];
            let n = (u32::from(b[0]) << 16) | (u32::from(b[1]) << 8) | u32::from(b[2]);
            for i in 0..4 {
                if i <= group.len() {
                    out.push(ALPHABET[((n >> (18 - 6 * i)) & 0x3F) as usize] as char);
                } else {
                    out.push('=');
                }
            }
        }
        out
    }

    #[test]
    fn a_password_typed_at_an_unechoed_prompt_is_in_no_block_command_and_no_block_output() {
        let _guard = one_at_a_time();
        let workspace = Workspace::open();
        let mut pane = Pane::run(&workspace, &script(true));

        assert!(
            pane.wait_for(|pane| pane.holds_secure_input()),
            "the pane never reported the unechoed read; output was {:?}",
            pane.text
        );
        pane.send(format!("{SECRET}\n").as_bytes());
        assert!(
            pane.wait_for(|pane| pane.text.contains("DONE-SCRIPT")),
            "the script never finished; output was {:?}",
            pane.text
        );
        assert!(
            pane.wait_for(|pane| !pane.stored.is_empty()),
            "no Block was written, so this test has nothing to look in"
        );

        let rows = pane.rows();
        assert_eq!(rows.len(), 1, "expected one Block, got {rows:?}");
        let (command, output) = &rows[0];
        assert_eq!(command, "sudo -v", "the Block is about the wrong command");
        assert!(
            !command.contains(SECRET),
            "the password reached the Block's command line"
        );
        assert!(
            !output.contains(SECRET),
            "the password reached the Block's stored output: {output:?}"
        );
        assert!(
            output.contains("Password: "),
            "the prompt itself is missing from the Block, so capture stopped \
             altogether rather than the password never arriving: {output:?}"
        );
    }

    /// The control, and the reason the assertion above is a claim.
    ///
    /// Identical except that echo is left on. If the Block engine could not see the
    /// string here, "the string is in no Block" would be a fact about this test rather
    /// than about Tervin.
    #[test]
    fn the_same_string_typed_with_echo_on_does_reach_the_stored_block_output() {
        let _guard = one_at_a_time();
        let workspace = Workspace::open();
        let mut pane = Pane::run(&workspace, &script(false));

        assert!(
            pane.wait_for(|pane| pane.text.contains("Password: ")),
            "the script never got as far as its prompt; output was {:?}",
            pane.text
        );
        pane.send(format!("{SECRET}\n").as_bytes());
        assert!(
            pane.wait_for(|pane| !pane.stored.is_empty()),
            "no Block was written; output was {:?}",
            pane.text
        );

        let rows = pane.rows();
        assert_eq!(rows.len(), 1, "expected one Block, got {rows:?}");
        assert!(
            rows[0].1.contains(SECRET),
            "a `read` with echo on did not echo — this file can no longer tell a \
             suppressed string from one it failed to look for: {:?}",
            rows[0].1
        );
        assert!(
            !pane.holds_secure_input(),
            "a pane echoing everything typed into it was reported as reading a password"
        );
    }

    #[test]
    fn a_pane_reading_a_password_has_its_screen_refused_by_the_scrollback_write() {
        let _guard = one_at_a_time();
        let workspace = Workspace::open();
        let mut pane = Pane::run(&workspace, &script(true));

        assert!(
            pane.wait_for(|pane| pane.holds_secure_input()),
            "the pane never reported the unechoed read; output was {:?}",
            pane.text
        );

        // What the window would hand over: this pane's screen, serialised, with a
        // password on it. The one call the honesty rule has to refuse.
        let screen = format!("Password: {SECRET}\n");
        let refused = save_scrollback(
            &workspace.state,
            "restore-key",
            Some(pane.pane_id.as_str()),
            None,
            None,
            &screen,
        );
        let reason = refused
            .expect_err("the screen of a pane reading a password was written to the database")
            .message;
        assert!(
            reason.contains("does not echo") && reason.contains("not saved"),
            "the refusal has to say what happened and why: {reason}"
        );
        assert_eq!(
            workspace
                .state
                .store
                .load_scrollback("restore-key", None)
                .expect("could not read scrollback back"),
            None,
            "a refused save left a row behind anyway"
        );

        // And the gate opens again. A capture that stops permanently is a capability
        // claim in reverse: session restore would be silently dead from the first
        // password prompt of the session onwards.
        pane.send(format!("{SECRET}\n").as_bytes());
        assert!(
            pane.wait_for(|pane| !pane.holds_secure_input()),
            "the pane went on reporting a password prompt after it was answered"
        );
        save_scrollback(
            &workspace.state,
            "restore-key",
            Some(pane.pane_id.as_str()),
            None,
            None,
            "ordinary screen\n",
        )
        .expect("a pane that is no longer reading a password must be saveable again");
        assert_eq!(
            workspace
                .state
                .store
                .load_scrollback("restore-key", None)
                .expect("could not read scrollback back")
                .as_deref(),
            Some("ordinary screen\n")
        );
    }

    /// A pane that is not the one holding a prompt is not gated by it.
    ///
    /// The failure this rules out is a gate keyed on "any pane anywhere", which would
    /// stop every pane's session restore for as long as one `sudo` was waiting — and
    /// would do it silently, which is how a gate stops being noticed and starts being
    /// removed.
    #[test]
    fn another_panes_screen_is_still_saved_while_this_one_reads_a_password() {
        let _guard = one_at_a_time();
        let workspace = Workspace::open();
        let mut pane = Pane::run(&workspace, &script(true));

        assert!(
            pane.wait_for(|pane| pane.holds_secure_input()),
            "the pane never reported the unechoed read; output was {:?}",
            pane.text
        );

        let elsewhere = PaneId::new();
        save_scrollback(
            &workspace.state,
            "other-key",
            Some(elsewhere.as_str()),
            None,
            None,
            "a different pane's screen\n",
        )
        .expect("a pane with no password prompt must still be saved");
        assert_eq!(
            workspace
                .state
                .store
                .load_scrollback("other-key", None)
                .expect("could not read scrollback back")
                .as_deref(),
            Some("a different pane's screen\n")
        );
    }
}
