//! Pausing an agent that sits idle in a pane, and letting it go on (#1006).
//!
//! Off by default. Tervin stops only what it has seen to be idle: the agent said its turn ended,
//! the pane has been still since, and nothing the agent started is at work. How a job is stopped
//! without its shell taking the prompt back is `terminal_core::job`.
//!
//! What is paused must be able to go on without Tervin. So before anything is stopped a small
//! shell is started that holds a pipe from here: a Tervin that is gone, however it went, ends the
//! pipe, and that shell lets the agent go on.

use std::collections::HashMap;
use std::io;
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use terminal_core::job::{self, Job};
use terminal_core::process::ChildProcess;
use terminal_core::{AgentActivity, AgentEvent, ProgramStatus, ProgramStatusChange};
use tervin_core::PaneId;

use crate::state::AppState;

/// Told to every window when an agent is paused or goes on.
pub const PAUSED_EVENT: &str = "pane://agent-paused";

/// How often the panes are looked at. The setting is in minutes, so this is well inside it, and two
/// looks this far apart are what says whether a process is at work.
pub const LOOK_EVERY: Duration = Duration::from_secs(15);

/// The most of one core an idle agent and its servers use, together. Four idle Claude Code sessions
/// used up to 0.15% over 20 seconds on 2026-12-28, and a working one that waited for a command 2%.
const IDLE_SHARE: f64 = 0.01;

/// A helper started this soon after the agent is one of its servers. Later, it is something the
/// agent was asked to do. The slowest of those sessions' servers came 4 seconds after it.
const STARTED_WITH_IT: u64 = 30;

/// What the shell that outlives a crash does: wait for Tervin's end of the pipe to close, then let
/// the agent's group go on, and the pane's shell after it.
const LET_GO: &str = r#"read -r _; kill -CONT "-$1"; [ "$1" = "$2" ] || kill -CONT "$2""#;

type Announce = Box<dyn Fn(&PaneId, bool) + Send + Sync>;

#[derive(Default)]
pub struct AgentPause {
    inner: Mutex<Inner>,
}

#[derive(Default)]
struct Inner {
    seen: HashMap<PaneId, Seen>,
    /// The pane each window's keyboard is in.
    looked_at: HashMap<String, PaneId>,
    announce: Option<Announce>,
}

/// What Tervin has seen of one pane.
struct Seen {
    /// The agent's own name for itself, once it has said anything.
    agent: Option<String>,
    /// How many times it has spoken, so a slow look at who spoke cannot answer for a later word.
    words: u64,
    /// The last thing it said is that its turn ended.
    finished: bool,
    /// The pane's program says it is working, or waits for an answer (OSC 7501).
    claims_busy: bool,
    /// The pane's own process, and who led the job in front when the agent last spoke.
    who: Option<(ChildProcess, ChildProcess)>,
    /// The last output, input or focus.
    used: Instant,
    /// What the job had used of the processor when it was last looked at.
    sample: Option<(Instant, Duration)>,
    paused: Option<Paused>,
}

struct Paused {
    child: ChildProcess,
    leader: ChildProcess,
    /// The shell that lets it go on if Tervin cannot.
    guard: Child,
}

impl Default for Seen {
    fn default() -> Self {
        Self {
            agent: None,
            words: 0,
            finished: false,
            claims_busy: false,
            who: None,
            used: Instant::now(),
            sample: None,
            paused: None,
        }
    }
}

impl Seen {
    fn used(&mut self) {
        self.used = Instant::now();
        self.sample = None;
    }

    /// Whether everything but the processes themselves says it is idle.
    fn idle_for(&self, idle: Duration) -> bool {
        self.finished && !self.claims_busy && self.used.elapsed() >= idle
    }
}

impl Inner {
    fn go_on(&mut self, pane: &PaneId) {
        let Some(seen) = self.seen.get_mut(pane) else {
            return;
        };
        seen.used();
        let Some(mut paused) = seen.paused.take() else {
            return;
        };
        job::go_on(&paused.child, Some(&paused.leader));
        // Ended before it can say the same again.
        let _ = paused.guard.kill();
        let _ = paused.guard.wait();
        self.say(pane, false);
    }

    fn say(&self, pane: &PaneId, paused: bool) {
        if let Some(announce) = &self.announce {
            announce(pane, paused);
        }
    }
}

impl AgentPause {
    /// Tell `sink` whenever an agent is paused or goes on. Called with the panes locked, so that two
    /// changes to one pane are told in the order they happened.
    pub fn announce_to(&self, sink: impl Fn(&PaneId, bool) + Send + Sync + 'static) {
        self.inner.lock().announce = Some(Box::new(sink));
    }

    /// The agent in `pane` said something about itself. The answer is for [`Self::spoke`].
    pub fn said(&self, pane: &PaneId, activity: &AgentActivity) -> u64 {
        let mut inner = self.inner.lock();
        let seen = inner.seen.entry(pane.clone()).or_default();
        seen.agent = Some(activity.agent.clone());
        seen.words += 1;
        seen.finished = activity.event == AgentEvent::Stop;
        seen.who = None;
        seen.used();
        seen.words
    }

    /// Who was in front of `pane` when the agent said its word number `word`, given the pane's own
    /// process.
    pub fn spoke(&self, pane: &PaneId, word: u64, child: ChildProcess) {
        let leader = job::leader(&child);
        let mut inner = self.inner.lock();
        if let Some(seen) = inner.seen.get_mut(pane).filter(|seen| seen.words == word) {
            seen.who = leader.map(|leader| (child, leader));
        }
    }

    /// The program in `pane` reported a status of its own, or took it back.
    pub fn claimed(&self, pane: &PaneId, change: &ProgramStatusChange) {
        let busy = matches!(
            change,
            ProgramStatusChange::Reported {
                status: ProgramStatus::Working | ProgramStatus::Blocked
            }
        );
        let mut inner = self.inner.lock();
        inner.seen.entry(pane.clone()).or_default().claims_busy = busy;
    }

    /// `pane` printed something. A paused agent prints nothing, so one that did was let go on from
    /// outside this window, by `tervin attach` or by a person's own `kill -CONT`.
    pub fn printed(&self, pane: &PaneId) {
        let mut inner = self.inner.lock();
        let Some(seen) = inner.seen.get_mut(pane) else {
            return;
        };
        match &seen.paused {
            Some(paused) if job::stopped(&paused.leader) => {}
            Some(_) => inner.go_on(pane),
            None => seen.used(),
        }
    }

    /// Let the agent in `pane` go on, if it is paused, and count the pane as used now.
    pub fn go_on(&self, pane: &PaneId) {
        self.inner.lock().go_on(pane);
    }

    /// The keyboard of `window` is in `pane` now, or in none.
    pub fn looked_at(&self, window: &str, pane: Option<PaneId>) {
        let mut inner = self.inner.lock();
        let before = match &pane {
            Some(pane) => inner.looked_at.insert(window.to_string(), pane.clone()),
            None => inner.looked_at.remove(window),
        };
        // The time starts when a person leaves it, not when they came.
        for pane in [before, pane].into_iter().flatten() {
            inner.go_on(&pane);
        }
    }

    /// `pane` is about to end, or is out of reach. What was in it goes on first.
    pub fn forget(&self, pane: &PaneId) {
        let mut inner = self.inner.lock();
        inner.go_on(pane);
        inner.seen.remove(pane);
    }

    /// Every paused agent goes on: Tervin is quitting, or the person switched this off.
    pub fn go_on_all(&self) {
        let mut inner = self.inner.lock();
        for pane in inner.paused() {
            inner.go_on(&pane);
        }
    }

    pub fn is_paused(&self, pane: &PaneId) -> bool {
        let inner = self.inner.lock();
        (inner.seen.get(pane)).is_some_and(|seen| seen.paused.is_some())
    }

    /// Look at every pane once, and pause each agent nobody has used for `idle`. `held` is asked
    /// whether something else says a pane waits for a person.
    pub fn look(&self, idle: Duration, held: &dyn Fn(&PaneId) -> bool) {
        let candidates: Vec<_> = {
            let mut inner = self.inner.lock();
            // One that ended, or was let go on, while paused: its shell must not stay stopped.
            for pane in inner.paused() {
                let still = (inner.seen.get(&pane))
                    .and_then(|seen| seen.paused.as_ref())
                    .is_some_and(|paused| job::stopped(&paused.leader));
                if !still {
                    inner.go_on(&pane);
                }
            }
            let looked_at: Vec<_> = inner.looked_at.values().cloned().collect();
            (inner.seen.iter())
                .filter(|(pane, seen)| {
                    seen.paused.is_none() && seen.idle_for(idle) && !looked_at.contains(pane)
                })
                .filter_map(|(pane, seen)| {
                    Some((pane.clone(), seen.used, seen.agent.clone()?, seen.who?))
                })
                .collect()
        };
        for (pane, used, agent, (child, leader)) in candidates {
            if held(&pane) {
                continue;
            }
            // Read with nothing locked: it asks the kernel about every process of the job.
            let quiet = job::front(&child).filter(|job| at_rest(job, &leader, &agent));
            let mut inner = self.inner.lock();
            if inner.looked_at.values().any(|at| *at == pane) {
                continue;
            }
            // Used while it was read: the next look starts again.
            let Some(seen) = (inner.seen.get_mut(&pane)).filter(|seen| seen.used == used) else {
                continue;
            };
            let Some(job) = quiet else {
                seen.sample = None;
                continue;
            };
            let cpu = job.processes.iter().map(|one| one.cpu).sum();
            let before = seen.sample.replace((Instant::now(), cpu));
            if !before.is_some_and(|before| did_nothing(before, cpu)) {
                continue;
            }
            match pause(child, leader) {
                Ok(paused) => {
                    seen.paused = Some(paused);
                    inner.say(&pane, true);
                }
                Err(e) => {
                    seen.sample = None;
                    tracing::debug!("the agent in {pane} was not paused: {e}");
                }
            }
        }
    }
}

impl Inner {
    fn paused(&self) -> Vec<PaneId> {
        (self.seen.iter())
            .filter(|(_, seen)| seen.paused.is_some())
            .map(|(pane, _)| pane.clone())
            .collect()
    }
}

/// Whether `job` is still the one that spoke, is that agent on this Mac, and runs nothing it was
/// asked to.
///
/// Its name is asked for besides what it said, because `ssh` and `tmux` pass on what a far agent
/// says and are themselves the program in front. Claude Code runs each command in a group of its
/// own, and its servers in its own, started with it.
fn at_rest(job: &Job, leader: &ChildProcess, agent: &str) -> bool {
    job.leader == *leader
        && job.processes.iter().any(|one| one.in_group && one.name == agent)
        && job.processes.iter().all(|one| {
            one.in_group && one.process.started_sec <= leader.started_sec + STARTED_WITH_IT
        })
}

fn did_nothing((then, before): (Instant, Duration), now: Duration) -> bool {
    let over = then.elapsed();
    // A process that ended took its time with it, so less than before says nothing.
    let spent = now.checked_sub(before);
    spent.is_some_and(|spent| spent.as_secs_f64() <= over.as_secs_f64() * IDLE_SHARE)
}

fn pause(child: ChildProcess, leader: ChildProcess) -> io::Result<Paused> {
    use std::os::unix::process::CommandExt as _;
    let mut guard = Command::new("/bin/sh")
        .args(["-c", LET_GO, "tervin-agent-pause"])
        .args([leader.pid.to_string(), child.pid.to_string()])
        .env_clear()
        .current_dir("/")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        // What ends Tervin's own group must not end this with it.
        .process_group(0)
        .spawn()?;
    if let Err(e) = job::stop(&child, &leader) {
        let _ = guard.kill();
        let _ = guard.wait();
        return Err(e);
    }
    Ok(Paused {
        child,
        leader,
        guard,
    })
}

/// After how long an unused agent is paused: the appearance record's `pauseAgentsAfter`, in minutes.
/// `None`, which is the default, is never.
pub fn wanted(store: &block_engine::Store) -> Option<Duration> {
    let json = store.kv_get("appearance").ok().flatten()?;
    let record = serde_json::from_str::<serde_json::Value>(&json).ok()?;
    let minutes = record["pauseAgentsAfter"].as_u64().filter(|m| *m > 0)?;
    Some(Duration::from_secs(minutes.saturating_mul(60)))
}

/// Look every [`LOOK_EVERY`] for as long as Tervin runs.
pub fn start(state: Arc<AppState>) -> io::Result<()> {
    std::thread::Builder::new()
        .name("tervin-agent-pause".to_string())
        .spawn(move || loop {
            std::thread::sleep(LOOK_EVERY);
            match wanted(&state.store) {
                Some(idle) => {
                    (state.agent_pause).look(idle, &|pane| state.is_secure_input(pane));
                }
                None => state.agent_pause.go_on_all(),
            }
        })
        .map(drop)
}
