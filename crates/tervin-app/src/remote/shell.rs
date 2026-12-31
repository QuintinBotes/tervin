//! A shell on a host that is still there (spec 057, slice 1).
//!
//! The host's own `tmux` keeps the shell, so it outlives the connection, a closed lid and
//! Tervin. Nothing is installed there: Open makes one tmux session and nothing else, after a
//! sheet that shows every byte it sends. It is reached as a Task on a host is, through the
//! person's own `ssh`, with the difference that its connection is its own and forwards nothing
//! ([`session_manager::tmux_control::OWN_CONNECTION`]).
//!
//! What is kept here is a `kv` row per shell: which host, which folder, which session, which host
//! key, and when it was last heard. No output, no input and no file of the host's is stored.
//! Nothing connects at launch, on wake or on a timer: every connection is a press.

use std::sync::{mpsc, Arc};

use block_engine::Store;
use session_manager::tmux_control::Attach;
use tervin_core::Timestamp;

use super::*;
use crate::tmux_cc::{CcEvent, CcEventSink, HeardAt, TmuxCc};

/// Everything Open will do, shown before anything is sent. The window hands back what it showed,
/// and [`open`] composes it again and refuses where the two differ.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sheet {
    pub alias: String,
    pub folder: String,
    pub session: String,
    /// What `ssh` resolves the alias to.
    pub resolved: String,
    /// The fingerprints this machine holds for the host, one line each.
    pub host_keys: Vec<String>,
    /// The line `ssh` hands the host's login shell, and the script its `sh` then reads.
    pub command_line: String,
    pub script: String,
    /// The line that connects to the shell, at Open and at every Reconnect.
    pub attach_line: String,
    /// The options that keep the connection from forwarding anything.
    pub options: String,
    /// What crosses, a sentence each.
    pub crosses: Vec<String>,
}

/// One kept shell, as its row holds it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    pub alias: String,
    pub folder: String,
    pub session: String,
    /// The keys held for the host when the shell was opened, as [`host_key`] writes them.
    pub host_key: String,
    pub opened_at: Timestamp,
    /// This machine's clock when the host last said anything. `None` where Tervin could not
    /// confirm that the shell was made.
    pub last_heard_at: Option<Timestamp>,
    /// When tmux there last said it has no such session.
    #[serde(default)]
    pub missing_at: Option<Timestamp>,
}

/// Owned here: `settings_set` refuses it, because a row says which host and session End acts on.
pub const KEPT_KEY: &str = "remote.shell:";

/// Held over a read and a write of a row, so an end does not come back with a time written late.
/// shortcut: this process's alone, and two Tervins on one store can still cross; worth a store
/// update when a row holds more than times.
static ROWS: parking_lot::Mutex<()> = parking_lot::Mutex::new(());

/// The shells being opened, reached, ended or forgotten now. Each of those reads a row, asks a
/// host and then writes the row, so two at once could lose the name of a shell just made.
static BUSY: parking_lot::Mutex<std::collections::BTreeSet<String>> =
    parking_lot::Mutex::new(std::collections::BTreeSet::new());

pub(super) struct Busy(String);

impl Busy {
    pub(super) fn with(session: &str) -> Result<Self> {
        match BUSY.lock().insert(session.to_string()) {
            true => Ok(Self(session.to_string())),
            false => Err(CommandError::new(
                "shell_busy",
                "Tervin is still opening, reaching or ending that shell. Try again once it has \
                 its answer.",
            )),
        }
    }
}

impl Drop for Busy {
    fn drop(&mut self) {
        BUSY.lock().remove(&self.0);
    }
}

/// How long the host has to answer the script. It makes one tmux session or ends one, so this is
/// for the sign-in: a security key waits for a touch.
const ANSWER: Duration = Duration::from_secs(60);

/// How often the time a connected shell was last heard is written, so that after a crash the list
/// is wrong by a minute at most.
const NOTE_EVERY: Duration = Duration::from_secs(60);

/// How much of what a host said is quoted in a refusal.
const QUOTED: usize = 500;

/// `ssh` as every connection to a kept shell runs it: the person's own config, on a connection
/// of its own.
pub fn ssh() -> Ssh {
    Ssh {
        config: None,
        own: true,
        wait: None,
    }
}

fn key(session: &str) -> String {
    format!("{KEPT_KEY}{session}")
}

/// A session name this module gave: 12 hexadecimal digits, enough that no two shells meet, and
/// nothing that tmux, `sh` or a login shell reads specially.
pub(super) fn named_here(session: &str) -> bool {
    session
        .strip_prefix("tervin-")
        .is_some_and(|id| id.len() == 12 && id.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f')))
}

fn row(store: &Store, session: &str) -> Result<Option<Kept>> {
    let Some(raw) = store.kv_get(&key(session))? else {
        return Ok(None);
    };
    parsed(session, &raw)
        .map(Some)
        .map_err(|e| CommandError::new("kept_shell_row", e))
}

/// A row, where it is about the session it is kept under and names one this module gave.
fn parsed(session: &str, raw: &str) -> std::result::Result<Kept, String> {
    let kept: Kept = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    match kept.session == session && named_here(session) {
        true => Ok(kept),
        false => Err("it names another session".to_string()),
    }
}

pub(super) fn kept(store: &Store, session: &str) -> Result<Kept> {
    row(store, session)?
        .ok_or_else(|| CommandError::new("no_such_shell", "Tervin no longer lists that shell."))
}

fn write(store: &Store, kept: &Kept) -> Result<()> {
    let raw = serde_json::to_string(kept).map_err(|e| CommandError::new("kept_shell_row", e))?;
    Ok(store.kv_set(&key(&kept.session), &raw)?)
}

/// Change the row of `session`, where there still is one.
fn change(store: &Store, session: &str, how: impl FnOnce(&mut Kept)) -> Result<()> {
    let _held = ROWS.lock();
    let Some(mut kept) = row(store, session)? else {
        return Ok(());
    };
    how(&mut kept);
    write(store, &kept)
}

fn heard(store: &Store, session: &str, at: Timestamp) -> Result<()> {
    change(store, session, |kept| {
        kept.last_heard_at = Some(kept.last_heard_at.map_or(at, |before| before.max(at)));
        kept.missing_at = None;
    })
}

/// The shells Tervin opened and has not ended, by host. Contacts no host. A row this version
/// cannot read is logged and left where it is.
pub fn list(store: &Store) -> Result<Vec<Kept>> {
    let mut all = Vec::new();
    for row in store.kv_under(KEPT_KEY)? {
        let (key, raw) = row?;
        match parsed(key.trim_start_matches(KEPT_KEY), &raw) {
            Ok(kept) => all.push(kept),
            Err(e) => tracing::warn!("{key}: a kept shell could not be read: {e}"),
        }
    }
    all.sort_by(|a, b| (&a.alias, a.opened_at).cmp(&(&b.alias, b.opened_at)));
    Ok(all)
}

/// What a press of Open on `alias` in `folder` would do. Reads this machine's ssh config and
/// known-hosts files and connects to nothing.
pub fn sheet(alias: &str, folder: &str, ssh: &Ssh) -> Result<Sheet> {
    let id = uuid::Uuid::new_v4().simple().to_string();
    compose(alias, folder, &format!("tervin-{}", &id[..12]), ssh)
}

/// Where a connection to an alias goes, for a sheet a person reads before a press.
pub(super) struct Way {
    /// What `ssh` resolves the alias to.
    pub resolved: String,
    /// The fingerprints this machine holds for the host.
    pub host_keys: Vec<String>,
    /// What the person's own config sends or goes through beside what Tervin does, a sentence each.
    pub beside: Vec<String>,
}

/// Reads this machine's ssh config and known-hosts files and connects to nothing.
pub(super) fn way(alias: &str, ssh: &Ssh) -> Result<Way> {
    let keys = host_key(alias, ssh)?.ok_or_else(|| {
        CommandError::new(
            "host_key_unread",
            format!(
                "This Mac knows no host key for {alias}, so Tervin did not connect. Open {alias} \
                 once in an ordinary pane, check the key it shows, then try again here."
            ),
        )
    })?;
    let resolved = resolve(alias, ssh)?;
    let value = |key: &str| setting(&resolved, key).filter(|value| value != "none");
    let mut reached = format!(
        "{}@{} port {}",
        value("user").unwrap_or_default(),
        value("hostname").unwrap_or_default(),
        value("port").unwrap_or_default()
    );
    let mut through = false;
    for (what, name) in [
        ("proxyjump", "through"),
        ("proxycommand", "through the command"),
    ] {
        if let Some(value) = value(what) {
            reached.push_str(&format!(", {name} {value}"));
            through = true;
        }
    }
    let mut beside = Vec::new();
    // As written, value and all: the sheet is what is agreed to, and a changed value changes it.
    for (key, says) in [
        (
            "setenv ",
            "Your ssh config itself sets this there (SetEnv):",
        ),
        (
            "sendenv ",
            "Your ssh config itself sends these from this Mac, where Tervin's ssh has them \
             (SendEnv):",
        ),
    ] {
        let named: Vec<&str> = resolved
            .lines()
            .filter_map(|line| line.strip_prefix(key))
            .collect();
        if !named.is_empty() {
            beside.push(format!("{says} {}", named.join(" ")));
        }
    }
    if through {
        beside.push(
            "The way there goes through another host or command, which follows your ssh config and \
             not these options."
                .to_string(),
        );
    }
    Ok(Way {
        resolved: reached,
        host_keys: keys.split(' ').map(str::to_string).collect(),
        beside,
    })
}

fn compose(alias: &str, folder: &str, session: &str, ssh: &Ssh) -> Result<Sheet> {
    let alias = alias.trim();
    session_manager::tmux_control::host_argv(alias, None, &[])
        .map_err(|e| CommandError::new("host_refused", e))?;
    let folder = match folder {
        "/" => "/",
        folder => folder.trim_end_matches('/'),
    };
    if !folder.starts_with('/') || folder.chars().any(char::is_control) {
        return Err(CommandError::new(
            "host_folder",
            format!("Give the folder's absolute path on {alias}, such as /home/you/project."),
        ));
    }
    if !named_here(session) {
        return Err(CommandError::new(
            "host_session",
            "That is not a session name Tervin gave.",
        ));
    }
    let way = way(alias, ssh)?;
    let script = format!(
        // Nothing is made on the host above `ready`, and the rest is sent only once Tervin has
        // read that word (`talk`). The first `echo` ends a line the host's shell startup may have
        // left open.
        "echo\n\
         folder={folder}\n\
         start={start}\n\
         session={session}\n\
         if ! command -v tmux >/dev/null 2>&1; then echo 'tervin: missing tmux'; exit 0; fi\n\
         {TMUX_TOO_OLD}\
         if ! (cd \"$folder\") 2>/dev/null; then echo 'tervin: no folder'; exit 0; fi\n\
         {READY}\
         if tmux new-session -d -s \"$session\" -c \"$start\"; then echo 'tervin: opened'\n\
         elif tmux has-session -t \"=$session\" 2>/dev/null; then echo 'tervin: opened'\n\
         else echo 'tervin: not opened'; fi\n",
        folder = sh_quote(folder),
        // tmux expands formats in `-c`, where `#(...)` is a command, and reads a last `;` as the
        // end of its own.
        start = tmux_word(&folder.replace('#', "##")),
        session = sh_quote(session),
    );
    let mut crosses = vec![
        format!(
            "Creates one tmux session on {alias}. Installs nothing. It keeps running until you \
             end it."
        ),
        format!("If {alias} restarts, or ends your processes when you sign out, it ends then."),
        "While you are connected: what you type, the pane's size, and tmux's own commands to list \
         and draw this session."
            .to_string(),
        "No key and no file from this Mac, and no environment variable that your ssh config does \
         not name. The connection forwards no agent, no X11 and no port, whatever that config says."
            .to_string(),
        format!(
            "Anyone with your account or root on {alias} can join the session and read or type \
             in it."
        ),
    ];
    crosses.extend(way.beside);
    Ok(Sheet {
        alias: alias.to_string(),
        folder: folder.to_string(),
        session: session.to_string(),
        resolved: way.resolved,
        host_keys: way.host_keys,
        command_line: "'sh' '-s'".to_string(),
        script,
        attach_line: format!("'tmux' '-C' 'attach-session' '-t' '={session}'"),
        options: session_manager::tmux_control::OWN_CONNECTION.join(" "),
        crosses,
    })
}

/// What a host said, short enough to quote and with nothing in it that moves a cursor.
pub(super) fn quoted(said: &str) -> String {
    let said: String = said
        .trim()
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(QUOTED)
        .collect();
    match said.is_empty() {
        true => "the connection ended without an answer".to_string(),
        false => said,
    }
}

/// Why `alias` was not reached, with what to do where `ssh` could not ask for a password.
pub(super) fn unreached(alias: &str, said: &str) -> CommandError {
    let ask = match said.contains("Permission denied") {
        true => {
            " Tervin has no terminal to ask you in here, so a password or a key's passphrase \
             cannot be typed. Add the key to ssh-agent first."
        }
        false => "",
    };
    CommandError::new(
        "host_unreached",
        format!("Tervin could not reach {alias}: {}.{ask}", quoted(said)),
    )
}

/// Make the shell `shown` describes and connect to it. Sends the sheet's bytes and no others.
/// Blocking.
pub fn open(
    store: &Arc<Store>,
    cc: &TmuxCc,
    shown: &Sheet,
    ssh: &Ssh,
    cols: u16,
    rows: u16,
    events: CcEventSink,
) -> Result<Reconnected> {
    let now = compose(&shown.alias, &shown.folder, &shown.session, ssh)?;
    if &now != shown {
        return Err(CommandError::new(
            "sheet_changed",
            format!(
                "What {} resolves to, its host key or what Tervin would send there changed after \
                 the sheet was shown, so nothing was sent. Read it again.",
                shown.alias
            ),
        ));
    }
    let alias = &now.alias;
    let session = &now.session;
    let _busy = Busy::with(session)?;
    {
        let _held = ROWS.lock();
        if store.kv_get(&key(session))?.is_some() {
            return Err(CommandError::new(
                "already_opened",
                format!("Open was already pressed for this sheet. The shell on {alias} is listed in Connections."),
            ));
        }
        // Before anything is sent, so a Tervin that dies here leaves the name of what it made.
        write(
            store,
            &Kept {
                alias: alias.clone(),
                folder: now.folder.clone(),
                session: session.clone(),
                host_key: now.host_keys.join(" "),
                opened_at: tervin_core::now(),
                last_heard_at: None,
                missing_at: None,
            },
        )?;
    }
    let refused = |why: CommandError| {
        let _held = ROWS.lock();
        store.kv_delete(&key(session))?;
        Err(why)
    };
    let said = match talk(alias, &now.script, ssh, ANSWER) {
        Ok(said) => said,
        Err(e) => return refused(e),
    };
    match reported(&said.heard) {
        Some("opened") if said.ready => {}
        Some("missing tmux") => {
            return refused(CommandError::new(
                "host_missing",
                format!(
                    "{alias} has no tmux on the PATH a non-interactive ssh command sees. Install \
                     it there and open again."
                ),
            ))
        }
        Some(line) if line.starts_with("old tmux") => {
            return refused(CommandError::new("host_missing", too_old(alias, line)))
        }
        Some("no folder") => {
            return refused(CommandError::new(
                "host_folder",
                format!(
                    "{alias} has no folder {} that your account can open. Nothing was made there.",
                    now.folder
                ),
            ))
        }
        Some("not opened") => {
            return refused(CommandError::new(
                "host_session",
                format!(
                    "tmux on {alias} did not start the session {session}: {}.",
                    quoted(&said.stderr)
                ),
            ))
        }
        _ if !said.ready => return refused(unreached(alias, &said.stderr)),
        _ => {
            return Err(CommandError::new(
                "host_unsure",
                format!(
                    "Tervin sent {alias} what makes the shell and did not hear that it had: {}. \
                     It may be there, in tmux session {session}. Press Reconnect in Connections \
                     to ask.",
                    quoted(&said.stderr)
                ),
            ))
        }
    }
    heard(store, session, tervin_core::now())?;
    attach(store, cc, &kept(store, session)?, ssh, cols, rows, events).map_err(|e| {
        CommandError::new(
            &e.code,
            format!(
                "The shell was made on {alias}, in tmux session {session}, and Tervin is not \
                 connected to it. {} Press Reconnect in Connections.",
                e.message
            ),
        )
    })
}

/// Reconnect to a kept shell: one press, one host. The host key is compared with those held when
/// it was opened before anything is sent. "Live" is said only where tmux listed the session on
/// this connection. Blocking.
pub fn reconnect(
    store: &Arc<Store>,
    cc: &TmuxCc,
    session: &str,
    ssh: &Ssh,
    cols: u16,
    rows: u16,
    events: CcEventSink,
) -> Result<Reconnected> {
    let _busy = Busy::with(session)?;
    let kept = kept(store, session)?;
    still_that_host(
        &kept.alias,
        Some(&kept.host_key),
        "this shell was opened",
        ssh,
    )?;
    attach(store, cc, &kept, ssh, cols, rows, events)
}

fn attach(
    store: &Arc<Store>,
    cc: &TmuxCc,
    kept: &Kept,
    ssh: &Ssh,
    cols: u16,
    rows: u16,
    events: CcEventSink,
) -> Result<Reconnected> {
    let alias = &kept.alias;
    let session = &kept.session;
    // Dropped when the stream ends, which is what stops the thread that notes the time.
    let (over, noted) = mpsc::channel::<()>();
    let over = parking_lot::Mutex::new(Some(over));
    // The time a connection starts with is the attach's own, and says nothing was heard.
    let live = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let wrapped: CcEventSink = {
        let (store, session) = (Arc::clone(store), session.clone());
        let live = Arc::clone(&live);
        Arc::new(move |event| {
            if let CcEvent::Ended { last_heard_at, .. } = &event {
                over.lock().take();
                if live.load(std::sync::atomic::Ordering::Acquire) {
                    if let Err(e) = heard(&store, &session, *last_heard_at) {
                        tracing::warn!(
                            "when a kept shell was last heard was not written: {}",
                            e.message
                        );
                    }
                }
            }
            events(event);
        })
    };
    let spec = Attach {
        session: session.clone(),
        via: Some(alias.clone()),
        ssh_config: ssh.config.clone(),
        own: ssh.own,
        ..Default::default()
    };
    let attached = match cc.attach_with(spec, cols, rows, wrapped) {
        Ok(attached) => attached,
        Err(e) => {
            let said = e.to_string();
            if !session_gone(&said) {
                return Err(unreached(alias, &said));
            }
            change(store, session, |kept| {
                kept.missing_at = Some(tervin_core::now());
            })?;
            return Ok(Reconnected {
                heard: Heard::Missing,
                report: format!("The session is no longer on {alias}; no exit was observed."),
                attached: None,
            });
        }
    };
    // Cut and not detached: a host that does not answer a listing may not answer that either.
    let (state, report, now) = listed(cc, &attached, alias, session).inspect_err(|_| {
        cc.cut(&attached.connection_id);
    })?;
    live.store(true, std::sync::atomic::Ordering::Release);
    if let Err(e) = heard(store, session, now) {
        // Nobody is given this connection.
        cc.cut(&attached.connection_id);
        return Err(e);
    }
    if let Some(at) = cc.heard_at(&attached.connection_id) {
        note(Arc::clone(store), session.clone(), at, noted);
    }
    Ok(Reconnected {
        heard: state,
        report,
        attached: Some(attached),
    })
}

/// Write when `session` was last heard, every [`NOTE_EVERY`] it said something, until `over`'s
/// other end goes.
fn note(store: Arc<Store>, session: String, at: HeardAt, over: mpsc::Receiver<()>) {
    std::thread::spawn(move || {
        let mut written = at.get();
        while over.recv_timeout(NOTE_EVERY) == Err(mpsc::RecvTimeoutError::Timeout) {
            let last = at.get();
            if last != written && heard(&store, &session, last).is_ok() {
                written = last;
            }
        }
    });
}

/// End a kept shell on its host, and what runs in it, and take it off the list. Only once tmux
/// there said that it ended it or has no such session. Blocking.
pub fn end(store: &Store, session: &str, ssh: &Ssh) -> Result<String> {
    let _busy = Busy::with(session)?;
    let kept = kept(store, session)?;
    let alias = &kept.alias;
    still_that_host(alias, Some(&kept.host_key), "this shell was opened", ssh)?;
    let script = format!(
        "echo\n\
         session={}\n\
         if tmux kill-session -t \"=$session\" 2>&1; then echo 'tervin: ended'; else echo 'tervin: not ended'; fi\n",
        sh_quote(session)
    );
    let said = talk(alias, &script, ssh, ANSWER)?;
    // After a restart of the host its tmux has no socket, and says that instead.
    let gone = |said: &str| {
        session_gone(said)
            || (said.contains("error connecting to") && said.contains("No such file or directory"))
    };
    let answer = match reported(&said.heard) {
        Some("ended") => format!("tmux on {alias} ended the session {session}."),
        // tmux's words come on this stream, apart from anything `ssh` or a host's banner says.
        Some("not ended") if gone(&said.heard) => {
            format!("The session was no longer on {alias}; no exit was observed.")
        }
        Some("not ended") => {
            return Err(CommandError::new(
                "host_session",
                format!(
                    "tmux on {alias} did not end the session {session}: {}.",
                    quoted(&said.heard)
                ),
            ))
        }
        _ => {
            return Err(CommandError::new(
                "host_unsure",
                format!(
                    "Tervin did not hear whether {alias} ended the session {session}: {}. It is \
                     still listed; press Reconnect to ask.",
                    quoted(&said.stderr)
                ),
            ))
        }
    };
    remove(store, session)?;
    Ok(answer)
}

fn remove(store: &Store, session: &str) -> Result<()> {
    let _held = ROWS.lock();
    Ok(store.kv_delete(&key(session))?)
}

/// Take a shell off the list. Contacts no host and ends nothing there.
pub fn forget(store: &Store, session: &str) -> Result<()> {
    let _busy = Busy::with(session)?;
    remove(store, session)
}
