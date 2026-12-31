//! Command cards for the panes of the person's own tmux on this machine (#991).
//!
//! A window or split pressed for in Tervin is given what an ordinary pane's shell is: the hook,
//! and a secret of its own to sign its marks with. tmux is told the *path* of the secret's file, in
//! that one shell's environment, and the hook deletes the file as it reads it: tmux's message log
//! keeps every command it is sent, so the secret itself is never in one. Nothing goes into the
//! server's or the session's environment, which every other shell inherits.
//!
//! A shell that tmux had already, or that somebody else opened, is never touched. Its pane says it
//! draws no cards and offers the line of #994 ([`crate::far_shell`]).
//!
//! What a pane showed before it was opened is drawn and never read for marks, and tmux keeps none
//! in it. A shell that was given a secret goes on counting its marks while Tervin is not attached,
//! so the count says whether something was missed. `specs/tmux-cards-991/plan.md` has the rest.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use block_engine::{BlockBuilder, BlockEvent, PaneIntegration};
use session_manager::tmux_control::{ControlError, ControlMode};
use shell_integration::{InjectionMode, Shell};
use terminal_core::{marks::MARK_KEY_VAR, ChunkAssembler, PrivateMode, ShellSignal};
use tervin_core::{PaneId, SessionId};

use super::{lock, ByteSink};
use crate::state::AppState;

/// On the next Block of a shell that signed marks nobody here read.
const MISSED: &str = "Tervin was not showing this shell for a while before this command. It drew \
     prompts or ran commands then, and none of that was recorded.";

/// On a Block that was open when its pane went from the window.
const LOST_SIGHT: &str = "Tervin stopped showing this pane while the command ran, so how it ended \
     was not seen.";

/// How long an opened pane has to be painted. As long as one command to tmux may take.
const PAINTED_WITHIN: Duration = Duration::from_secs(10);

/// What a shell started in tmux is given, as an ordinary pane's is.
pub struct Hooks {
    pub mode: InjectionMode,
    /// Where the generated startup files are.
    pub shell_dir: PathBuf,
    /// Where a secret waits for its shell.
    pub key_dir: PathBuf,
}

impl Hooks {
    pub fn of(state: &AppState) -> Self {
        Self {
            mode: state.injection_mode(),
            shell_dir: tervin_core::paths::shell_dir(),
            key_dir: tervin_core::paths::runtime_dir(),
        }
    }
}

/// What reads the marks of one tmux pane whose shell was given a secret.
pub(super) struct Signer {
    batch: ChunkAssembler,
    /// A pane here records with it, so a second one showing the same tmux pane does not.
    taken: bool,
    /// The shell process it was given to, as tmux names it.
    pid: String,
    /// The shell ran a command or drew a prompt that nobody here read.
    missed: bool,
    /// Its secret was printed, so it signs nothing any more.
    printed: bool,
}

/// The shells that were given a secret, by tmux server and tmux's name for the pane. Kept past the
/// connection, so a session attached again is recorded on, and never on disk: a secret there would
/// outlive its shell.
///
// shortcut: one that ends while nothing is attached stays, some 32 KB, until Tervin quits. Ask the
// server which are left when somebody opens thousands.
#[derive(Default)]
pub(super) struct Signers(Mutex<HashMap<Place, Arc<Mutex<Signer>>>>);

/// A tmux server, and its name for a pane.
type Place = (String, String);

impl Signers {
    pub(super) fn keep(&self, server: &str, pane: &str, pid: &str, batch: ChunkAssembler) {
        let signer = Signer {
            batch,
            taken: false,
            pid: pid.to_string(),
            missed: false,
            printed: false,
        };
        let key = (server.to_string(), pane.to_string());
        lock(&self.0).insert(key, Arc::new(Mutex::new(signer)));
    }

    pub(super) fn forget(&self, server: &str, pane: &str) {
        lock(&self.0).remove(&(server.to_string(), pane.to_string()));
    }

    fn get(&self, server: &str, pane: &str) -> Option<Arc<Mutex<Signer>>> {
        lock(&self.0)
            .get(&(server.to_string(), pane.to_string()))
            .cloned()
    }

    /// Output of a pane that is not open here: read for its count, and for whether it ran anything.
    pub(super) fn unseen(&self, server: &str, pane: &str, bytes: &[u8]) {
        let Some(signer) = self.get(server, pane) else {
            return;
        };
        let mut signer = lock(&signer);
        if signer.taken {
            return;
        }
        signer.batch.push(bytes);
        let chunk = signer.batch.take(PaneId::new(), false, false);
        for signal in &chunk.signals {
            signer.missed |= matches!(signal.signal, ShellSignal::CommandExecuted);
            signer.printed |= matches!(signal.signal, ShellSignal::SecretPrinted);
        }
        let skipped = signer.batch.take_skipped();
        signer.missed |= skipped;
    }

    /// For the shell `pid` in `pane`, and not for one that has come in its place.
    pub(super) fn take(&self, server: &str, pane: &str, pid: &str) -> Option<Held> {
        let signer = self.get(server, pane)?;
        if lock(&signer).pid != pid {
            self.forget(server, pane);
            return None;
        }
        {
            let mut signer = lock(&signer);
            if signer.taken || signer.printed {
                return None;
            }
            signer.taken = true;
            // The rest of a mark that began before the pane was painted would open a Block that
            // nothing on the screen belongs to.
            signer.batch.resume();
        }
        Some(Held(signer))
    }
}

/// A [`Signer`] one open pane reads with, let go when that pane is.
pub struct Held(Arc<Mutex<Signer>>);

impl Drop for Held {
    fn drop(&mut self) {
        let mut signer = lock(&self.0);
        signer.taken = false;
        signer.batch.resume();
    }
}

/// How a pane stood in tmux when it was opened here.
pub struct Found {
    /// tmux's name for the program in front.
    pub(super) command: String,
    pub(super) cwd: String,
    /// A line editor had bracketed paste on.
    pub(super) reading: bool,
    pub(super) alternate: bool,
    /// The row its cursor is on.
    pub(super) line: Vec<u8>,
    /// All that was painted, which may show the secret.
    pub(super) painted: Vec<u8>,
    pub(super) signer: Option<Held>,
}

/// Turns how a pane stood into where its bytes go from there, on the connection's reader.
pub type Live = Box<dyn FnOnce(Found) -> ByteSink + Send>;

/// A new shell in tmux: what starts it, each a word already quoted, and what will read its marks.
pub(super) struct Launch {
    env: Vec<String>,
    program: String,
    /// The shell's own words. Empty for one tmux starts as it starts any other.
    argv: Vec<String>,
    pub batch: ChunkAssembler,
}

impl Launch {
    /// What goes after `new-window` or `split-window`.
    pub(super) fn words(&self) -> String {
        let env = self.env.iter().map(|word| format!(" -e {word}"));
        env.chain(self.argv.iter().map(|word| format!(" {word}")))
            .collect()
    }
}

/// How the shell tmux would start for `target` is started with the hook, or `None` where it is one
/// Tervin does not do this for: the person set `default-command`, turned the hook off, or uses a
/// shell other than zsh and bash.
///
/// A hook in the person's own startup files is not relied on, as an ordinary pane does: whatever
/// those files start before it would be handed the path of the secret. That one finds this one
/// loaded and does nothing.
///
// shortcut: fish, nushell and PowerShell load their hooks in other ways, none tried under tmux.
pub(super) fn launch(control: &ControlMode, hooks: &Hooks, target: &str) -> Option<Launch> {
    let program = ask(
        control,
        &format!("display-message -p -t {target} '#{{?default-command,1,0}}#{{default-shell}}'"),
    )?;
    let program = program.strip_prefix('0')?;
    let shell = match Path::new(program).file_name()?.to_str()? {
        "zsh" => Shell::Zsh,
        "bash" => Shell::Bash,
        _ => return None,
    };
    let injection =
        shell_integration::prepare_injection(shell, program, &hooks.shell_dir, hooks.mode);
    if !injection.is_active() {
        return None;
    }

    let (mut env, mut argv) = (Vec::new(), Vec::new());
    if shell == Shell::Zsh {
        env.extend(injection.env.into_iter().filter(|(k, _)| k == "ZDOTDIR"));
        // What a shell of tmux's would have read, which need not be what Tervin's would.
        let theirs = |name: &str| {
            [format!("-t {target}"), "-g".to_string()]
                .iter()
                .find_map(|scope| ask(control, &format!("show-environment {scope} {name}")))
                .and_then(|line| Some(line.strip_prefix(name)?.strip_prefix('=')?.to_string()))
                .filter(|dir| !dir.is_empty())
        };
        env.push((
            "TERVIN_USER_ZDOTDIR".to_string(),
            // Empty where they name none, which is not the same as naming their home (#1045).
            theirs("ZDOTDIR").unwrap_or_default(),
        ));
    } else {
        // tmux starts a login shell.
        argv.push(program.to_string());
        argv.extend(injection.apply_args(&["-l".to_string()]));
    }

    let (batch, key) = match ChunkAssembler::signing(&hooks.key_dir) {
        Ok(made) => made,
        Err(e) => {
            tracing::warn!("no secret for a shell in tmux, so it draws no cards: {e}");
            return None;
        }
    };
    env.push((MARK_KEY_VAR.to_string(), key.display().to_string()));
    let env = env
        .iter()
        .map(|(name, value)| word(&format!("{name}={value}")));
    Some(Launch {
        env: env.collect::<Option<_>>()?,
        program: word(program)?,
        argv: argv.iter().map(|arg| word(arg)).collect::<Option<_>>()?,
        batch,
    })
}

fn ask(control: &ControlMode, command: &str) -> Option<String> {
    let reply = control.command(command).ok()?;
    Some(reply.text().trim_end_matches('\n').to_string())
}

/// The first shell of a session started here. `new-session` has no environment for one shell alone,
/// so its first pane starts as a script that waits for a private file to say which shell to become.
/// Nothing is ended to make room for it, and where the file never comes it is the person's shell.
pub(super) struct First(PathBuf);

impl First {
    pub(super) fn new(dir: &Path) -> Self {
        Self(dir.join(format!("first-{}", uuid::Uuid::new_v4().simple())))
    }

    pub(super) fn command(&self) -> Vec<String> {
        const WAITS: &str = "i=0; while [ ! -e \"$1\" ] && [ $i -lt 100 ]; do sleep 0.1; \
             i=$((i+1)); done; if [ -e \"$1\" ]; then shell=$(cat \"$1\"); rm -f \"$1\"; \
             eval \"$shell\"; fi; exec \"$SHELL\" -l";
        let file = self.0.display().to_string();
        ["/bin/sh", "-c", WAITS, "tervin", &file]
            .map(String::from)
            .into()
    }

    /// Whether a pane that tmux says was started with `command` is the one.
    pub(super) fn is_in(&self, command: &str) -> bool {
        let name = self.0.file_name().and_then(|name| name.to_str());
        name.is_some_and(|name| command.contains(name))
    }

    /// The line of `sh` that becomes the shell tmux would have started, with the hook if there is a
    /// `launch`.
    pub(super) fn shell(control: &ControlMode, pane: &str, launch: Option<&Launch>) -> String {
        if let Some(launch) = launch {
            let argv = match &launch.argv[..] {
                [] => format!("{} -l", launch.program),
                argv => argv.join(" "),
            };
            return format!("exec /usr/bin/env {} {argv}", launch.env.join(" "));
        }
        ask(
            control,
            &format!("display-message -p -t {pane} '#{{default-command}}'"),
        )
        .filter(|command| !command.is_empty())
        .and_then(|command| word(&command))
        .map_or(String::new(), |command| {
            format!("exec \"$SHELL\" -c {command}")
        })
    }

    pub(super) fn tell(&self, shell: &str) -> std::io::Result<()> {
        tervin_core::paths::write_private(&self.0, shell)
    }
}

/// One word for tmux's command parser, read as no format. `None` for one it cannot carry.
fn word(text: &str) -> Option<String> {
    let plain = !text.chars().any(char::is_control);
    plain.then(|| format!("'{}'", text.replace('\'', "'\\''")))
}

/// One open pane's Blocks.
///
/// Beside [`AppState::panes`] and not in it. Everything that reads those panes to write into one,
/// to run a step or a trigger, to answer `ctl` or to close one goes on finding no tmux pane there.
pub struct Recording {
    pane: PaneId,
    pub(crate) builder: BlockBuilder,
    held: Option<Held>,
    /// For a shell that was given no secret, so that none of its marks count.
    plain: ChunkAssembler,
    alternate: bool,
    heard: bool,
    /// A prompt mark was read since this pane was opened, so what was missed is known.
    settled: bool,
}

/// What a pane's bytes come to, in the order they are used: the window is told which marks in
/// the bytes count before it is given them.
#[derive(Default)]
pub struct Heard {
    pub marks: Vec<String>,
    pub bytes: Vec<u8>,
    pub events: Vec<BlockEvent>,
}

impl Recording {
    fn new(pane: PaneId, found: Found, spill_dir: PathBuf) -> Self {
        let mut builder =
            BlockBuilder::new(pane.clone(), SessionId::new(), found.cwd.clone(), spill_dir);
        let project = Path::new(&found.cwd).file_name();
        builder.set_project(project.and_then(|name| name.to_str()).map(String::from));
        let mut heard = false;
        match &found.signer {
            Some(held) => {
                let mut signer = lock(&held.0);
                heard = signer.batch.heard();
                signer.batch.watch(&found.painted);
                if std::mem::take(&mut signer.missed) {
                    builder.note_next(MISSED);
                }
                builder.set_expand(crate::commands::aliases_in_a_line());
                // Its startup files can `ssh`, and it ran on unseen.
                builder.set_place_unseen();
            }
            None => builder.set_found_inside(
                "tmux",
                Some(found.command).filter(|name| is_offered(name)),
                &found.line,
                found.reading,
            ),
        }
        Self {
            pane,
            builder,
            held: found.signer,
            plain: ChunkAssembler::new(),
            alternate: found.alternate,
            heard,
            settled: false,
        }
    }

    /// Whether the shell was given a secret, so Tervin knows what it is.
    pub(crate) fn is_ours(&self) -> bool {
        self.held.is_some()
    }

    /// What is known of the shell now. `None` for one that has the hook and has not spoken.
    fn integration(&self) -> Option<PaneIntegration> {
        (self.held.is_none() || self.heard).then(|| self.builder.integration().clone())
    }

    fn take_in(&mut self, bytes: &[u8]) -> (Vec<String>, Vec<BlockEvent>) {
        let mut signer = self.held.as_ref().map(|held| lock(&held.0));
        let batch = match &mut signer {
            Some(signer) => &mut signer.batch,
            None => &mut self.plain,
        };
        for change in batch.push(bytes) {
            if change.mode == PrivateMode::AlternateScreen {
                self.alternate = change.enabled;
            }
        }
        let chunk = batch.take(self.pane.clone(), false, self.alternate);
        let first = !self.heard && batch.heard();
        self.heard |= first;
        if !self.settled {
            if batch.take_skipped() {
                self.builder.note_next(MISSED);
            }
            self.settled = !chunk.signed_marks.is_empty();
        }
        if let Some(signer) = &mut signer {
            signer.printed |= chunk
                .signals
                .iter()
                .any(|s| matches!(s.signal, ShellSignal::SecretPrinted));
        }

        let (far, events) = self.builder.consume_with_marks(&chunk);
        let mut marks = chunk.signed_marks;
        marks.extend(far);
        let mut events: Vec<BlockEvent> = events
            .into_iter()
            .filter_map(|event| self.kept(event))
            .collect();
        if first {
            // The builder tells only a change, and starts out as one that reports.
            events.push(BlockEvent::IntegrationChanged {
                pane_id: self.pane.clone(),
                state: self.builder.integration().clone(),
            });
        }
        (marks, events)
    }

    /// What is done with an event of a tmux pane: its Blocks are drawn and stored, as a set-up
    /// shell's are, and no Run, checkpoint, banner or `ctl` hears of them. What a tmux pane never
    /// did here, asking for the clipboard, a notice, an agent's own words, it does not start to do.
    fn kept(&self, event: BlockEvent) -> Option<BlockEvent> {
        match event {
            BlockEvent::Started(block) | BlockEvent::FarStarted(block) => {
                Some(BlockEvent::FarStarted(block))
            }
            BlockEvent::Finished(block) | BlockEvent::FarFinished(block) => {
                Some(BlockEvent::FarFinished(block))
            }
            BlockEvent::Progress { .. } | BlockEvent::IntegrationChanged { .. } => Some(event),
            // Signed, or it is anybody's.
            BlockEvent::CwdChanged { .. } => self.held.is_some().then_some(event),
            _ => None,
        }
    }

    fn lose_sight(mut self) -> Vec<BlockEvent> {
        let events = self.builder.lose_sight(LOST_SIGHT);
        events
            .into_iter()
            .filter_map(|event| self.kept(event))
            .collect()
    }
}

/// Why a line typed into a tmux pane might not go to its shell alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotAlone {
    /// Another client is attached, where something may be typed that is not seen here.
    Shared,
    /// `synchronize-panes`: tmux types the same into the window's other panes.
    Synchronized,
    /// Copy mode or another of tmux's own has the keys.
    InMode,
    /// tmux did not answer.
    Unknown,
}

/// How a pane stands, as far as it decides who reads a line typed into it. In order: the clients of
/// its session, whether another session has its window, what tmux would do with keys, and the cursor,
/// which moves when anybody types.
const STANDS: &str = "#{session_attached}.#{session_grouped}.#{window_linked}.\
    #{pane_synchronized}.#{pane_in_mode}.#{cursor_x}.#{cursor_y}";

/// A pane that nothing but this window is attached to, and what is in front in it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Front {
    pub command: String,
    stands: String,
    /// The shell's process, when a client last attached and the folder, for a pane on a host.
    there: Option<String>,
}

/// Where a shell on a host stands, for [`Front::there`]. A client that attached, typed and went
/// again leaves its time.
const THERE: &str = "#{pane_pid} #{session_last_attached} #{pane_current_path}";

/// [`super::TmuxCc::front`].
pub(super) fn front(control: &ControlMode, pane: &str) -> Result<Front, NotAlone> {
    let ask = format!("display-message -p -t {pane} '{STANDS} #{{pane_current_command}}'");
    let reply = control.command(&ask).map_err(|_| NotAlone::Unknown)?;
    let text = reply.text();
    let (stands, command) =
        (text.trim_end_matches('\n').split_once(' ')).ok_or(NotAlone::Unknown)?;
    let mut fields = stands.split('.');
    let mut is = |wanted: &str, or: NotAlone| match fields.next() {
        Some(field) if field == wanted => Ok(()),
        None | Some("") => Err(NotAlone::Unknown),
        Some(_) => Err(or),
    };
    is("1", NotAlone::Shared)?;
    is("0", NotAlone::Shared)?;
    is("0", NotAlone::Shared)?;
    is("0", NotAlone::Synchronized)?;
    is("0", NotAlone::InMode)?;
    Ok(Front {
        command: command.to_string(),
        stands: stands.to_string(),
        there: None,
    })
}

/// [`super::TmuxCc::stands_in`]. `None` where tmux names no folder: it is empty for one it cannot
/// read, and one that is not text or holds a line break could not be named again. `front` is held to
/// it from then on.
///
/// shortcut: a folder with one of `#,{}'` in its name is `None` too, as tmux could not compare it;
/// escape them when somebody has one.
pub(super) fn stands_in(
    control: &ControlMode,
    pane: &str,
    front: &mut Front,
) -> Option<(u32, String)> {
    let ask = format!("display-message -p -t {pane} '{THERE}'");
    let reply = control.command(&ask).ok()?;
    let text = reply.text();
    let there = text.trim_end_matches('\n');
    let (pid, rest) = there.split_once(' ')?;
    let (_, folder) = rest.split_once(' ')?;
    let named = folder.starts_with('/')
        && !folder.contains(|c: char| {
            c.is_control() || "#,{}'".contains(c) || c == char::REPLACEMENT_CHARACTER
        });
    named.then_some(())?;
    front.there = Some(there.to_string());
    Some((pid.parse().ok()?, folder.to_string()))
}

/// [`super::TmuxCc::write_if`].
pub(super) fn type_if(
    control: &ControlMode,
    pane: &str,
    front: &Front,
    data: &[u8],
) -> Result<mpsc::Receiver<bool>, ControlError> {
    // A shell Tervin gave the hook says itself what runs in it, and another's name is not known to
    // be a word tmux reads as one.
    let as_it_stood = match (&front.there, is_offered(&front.command)) {
        (Some(there), true) => format!(
            "#{{==:{STANDS}.#{{pane_current_command}}.{THERE},{}.{}.{there}}}",
            front.stands, front.command
        ),
        (_, true) => format!(
            "#{{==:{STANDS}.#{{pane_current_command}},{}.{}}}",
            front.stands, front.command
        ),
        (_, false) => format!("#{{==:{STANDS},{}}}", front.stands),
    };
    let mut keys = format!("send-keys -H -t {pane}");
    for byte in data {
        keys.push_str(&format!(" {byte:02x}"));
    }
    let (tell, told) = mpsc::sync_channel(1);
    control.command_if_with(
        pane,
        &as_it_stood,
        &keys,
        "display-message -p no",
        move |reply| {
            if let Ok(reply) = reply {
                let _ = tell.send(reply.body.is_empty());
            }
        },
    )?;
    Ok(told)
}

/// Whether the line of #994 was tried in this shell.
pub(crate) fn is_offered(name: &str) -> bool {
    matches!(name, "bash" | "zsh")
}

/// Open a pane: paint it, and record what its shell runs from then on. Gives back what is known of
/// that shell, or nothing for a pane that is not recorded, as one on a host is not. Blocking.
pub fn open(
    state: &Arc<AppState>,
    id: &PaneId,
    out: Arc<dyn Fn(Heard) + Send + Sync>,
) -> Result<Option<PaneIntegration>, ControlError> {
    let paint: ByteSink = {
        let out = Arc::clone(&out);
        Arc::new(move |bytes| {
            out(Heard {
                bytes: bytes.to_vec(),
                ..Heard::default()
            });
        })
    };
    // Opened again, as a pane drawn elsewhere is: one recording at a time, or the shell's marks
    // would go on being read for the first.
    let before = state.tmux_panes.write().remove(id);
    if let Some(before) = before {
        out(Heard {
            events: before.lose_sight(),
            ..Heard::default()
        });
    }
    let (tell, told) = mpsc::sync_channel(1);
    let live: Live = {
        let (state, id) = (Arc::clone(state), id.clone());
        Box::new(move |found| {
            let recording = Recording::new(id.clone(), found, state.spill_dir.clone());
            let _ = tell.send(recording.integration());
            state.tmux_panes.write().insert(id.clone(), recording);
            Arc::new(move |bytes| {
                let mut panes = state.tmux_panes.write();
                let (marks, events) = match panes.get_mut(&id) {
                    Some(recording) => recording.take_in(bytes),
                    None => Default::default(),
                };
                drop(panes);
                out(Heard {
                    marks,
                    bytes: bytes.to_vec(),
                    events,
                });
            })
        })
    };
    if !state
        .tmux_cc
        .open_pane_with(id.as_str(), paint, Some(live))?
    {
        return Err(ControlError::Ended(
            "this pane is not part of a live control-mode connection".to_string(),
        ));
    }
    Ok(told.recv_timeout(PAINTED_WITHIN).ok().flatten())
}

/// Close the recordings of panes that are no longer in the window, for whatever reason: a closed
/// tab, a detach, a lost tmux, a pane that ended. None of them says how a command ended.
pub fn let_go(state: &AppState) -> Vec<BlockEvent> {
    let open: Vec<PaneId> = state.tmux_panes.read().keys().cloned().collect();
    let gone: Vec<Recording> = {
        // Asked without the lock, which the connection's own thread takes under one of tmux's.
        let gone: Vec<PaneId> = open
            .into_iter()
            .filter(|id| !state.tmux_cc.holds(id.as_str()))
            .collect();
        let mut panes = state.tmux_panes.write();
        gone.iter().filter_map(|id| panes.remove(id)).collect()
    };
    gone.into_iter().flat_map(Recording::lose_sight).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_word_is_one_word_to_tmux_and_one_it_cannot_carry_is_refused() {
        assert_eq!(word("A=it's #{x}").unwrap(), r"'A=it'\''s #{x}'");
        assert_eq!(word("a\nb"), None);
    }
}
