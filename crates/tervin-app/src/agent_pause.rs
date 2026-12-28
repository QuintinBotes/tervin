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

/// How often one that is paused is looked at. A key typed with `tervin attach` waits this long.
const CHECK_EVERY: Duration = Duration::from_secs(1);

/// A helper started this soon after the agent, and before it was asked anything, is one of its
/// servers. Any other is something it was asked to do. The slowest of those sessions' servers came
/// 4 seconds after it.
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
    /// The last thing it said is that its turn ended, and nobody has given it a line since.
    finished: bool,
    /// When it was first asked something, in seconds since 1970, for an agent Tervin saw start.
    /// Without it no helper can be told from work.
    first_asked: Option<u64>,
    /// The agent whose start was seen.
    saw_start_of: Option<ChildProcess>,
    /// When it last spoke.
    spoke_at: Duration,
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
            first_asked: None,
            saw_start_of: None,
            spoke_at: Duration::ZERO,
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

/// End a guard that is not needed any more, away from whoever is waiting for a key to arrive.
fn dismiss(mut guard: Child) {
    let _ = guard.kill();
    std::thread::spawn(move || guard.wait());
}

fn since_1970() -> Duration {
    (std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)).unwrap_or_default()
}

impl Inner {
    fn go_on(&mut self, pane: &PaneId) {
        let Some(seen) = self.seen.get_mut(pane) else {
            return;
        };
        seen.used();
        let Some(paused) = seen.paused.take() else {
            return;
        };
        if !job::go_on(&paused.child, &paused.leader) {
            // Kept, with its guard, so that `check` tries again and a crash still frees it.
            seen.paused = Some(paused);
            return;
        }
        dismiss(paused.guard);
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
        seen.spoke_at = since_1970();
        if activity.event == AgentEvent::PromptSubmit && seen.first_asked.is_none() {
            seen.first_asked = Some(seen.spoke_at.as_secs());
        }
        seen.who = None;
        seen.used();
        seen.words
    }

    /// Who was in front of `pane` when the agent said its word number `word`, given the pane's own
    /// process. `started` where the word was that it started.
    pub fn spoke(&self, pane: &PaneId, word: u64, started: bool, child: ChildProcess) {
        let leader = job::leader(&child);
        let mut inner = self.inner.lock();
        let Some(seen) = inner.seen.get_mut(pane).filter(|seen| seen.words == word) else {
            return;
        };
        // One that came in front after the word was said did not say it.
        let leader = leader.filter(|leader| {
            let at = Duration::new(leader.started_sec, leader.started_usec as u32 * 1000);
            at <= seen.spoke_at
        });
        seen.who = leader.map(|leader| (child, leader));
        // Soon after it started, or Tervin came later and does not know what it was asked.
        let new = leader.filter(|leader| {
            started
                && seen.saw_start_of != Some(*leader)
                && seen.spoke_at.as_secs() <= leader.started_sec + STARTED_WITH_IT
        });
        if new.is_some() {
            seen.saw_start_of = new;
            seen.first_asked = None;
        }
    }

    /// The person gave the program in `pane` a line. Whatever it said before, it has something to
    /// answer now, and only its next word says otherwise.
    pub fn given_a_line(&self, pane: &PaneId) {
        if let Some(seen) = self.inner.lock().seen.get_mut(pane) {
            seen.finished = false;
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

    /// Look at each paused agent, and let go on what should: one that was typed at from outside this
    /// window, one that ended or runs already, whose shell must not stay stopped, and one whose
    /// guard is gone. Says whether any stays paused.
    pub fn check(&self) -> bool {
        let mut inner = self.inner.lock();
        for pane in inner.paused() {
            let stays = (inner.seen.get_mut(&pane))
                .and_then(|seen| seen.paused.as_mut())
                .is_some_and(|paused| {
                    job::stopped(&paused.leader)
                        && job::unread(&paused.child) == Some(0)
                        && matches!(paused.guard.try_wait(), Ok(None))
                });
            if !stays {
                inner.go_on(&pane);
            }
        }
        !inner.paused().is_empty()
    }

    /// Look at every pane once, and pause each agent nobody has used for `idle`. `held` is asked
    /// whether something else is against pausing what is in a pane.
    pub fn look(&self, idle: Duration, held: &dyn Fn(&PaneId) -> bool) {
        let candidates: Vec<_> = {
            let inner = self.inner.lock();
            let looked_at: Vec<_> = inner.looked_at.values().cloned().collect();
            (inner.seen.iter())
                .filter(|(pane, seen)| {
                    seen.paused.is_none() && seen.idle_for(idle) && !looked_at.contains(pane)
                })
                .filter_map(|(pane, seen)| {
                    let (child, leader) = seen.who?;
                    let first_asked = seen
                        .first_asked
                        .filter(|_| seen.saw_start_of == Some(leader));
                    let agent = seen.agent.clone()?;
                    Some((pane.clone(), seen.used, agent, first_asked, (child, leader)))
                })
                .collect()
        };
        for (pane, used, agent, first_asked, (child, leader)) in candidates {
            if held(&pane) {
                continue;
            }
            // Read with nothing locked: it asks the kernel about every process of the job.
            let quiet = job::front(&child).filter(|job| at_rest(job, &leader, &agent, first_asked));
            // Started before anything is locked: every pane's keys and output wait on that lock.
            let guard = match guard(&child, &leader) {
                Ok(guard) => guard,
                Err(e) => {
                    tracing::warn!("no agent is paused, because nothing could free it: {e}");
                    return;
                }
            };
            if let Err(guard) = self.pause(&pane, used, quiet, guard) {
                dismiss(guard);
            }
        }
    }

    /// Pause what was read of `pane`, if nothing has changed since and it did nothing between two
    /// looks. The guard comes back where it was not needed.
    fn pause(
        &self,
        pane: &PaneId,
        used: Instant,
        quiet: Option<Job>,
        guard: Child,
    ) -> Result<(), Child> {
        let mut inner = self.inner.lock();
        if inner.looked_at.values().any(|at| at == pane) {
            return Err(guard);
        }
        // Used while it was read: the next look starts again.
        let seen = (inner.seen.get_mut(pane)).filter(|seen| seen.used == used && seen.finished);
        let Some(seen) = seen else {
            return Err(guard);
        };
        let (Some(job), Some((child, leader))) = (quiet, seen.who) else {
            seen.sample = None;
            return Err(guard);
        };
        let cpu = job.processes.iter().map(|one| one.cpu).sum();
        let before = seen.sample.replace((Instant::now(), cpu));
        if !before.is_some_and(|before| did_nothing(before, cpu)) {
            return Err(guard);
        }
        let stopped = job::stop(&child, &leader);
        seen.paused = Some(Paused {
            child,
            leader,
            guard,
        });
        inner.say(pane, true);
        if let Err(e) = stopped {
            tracing::debug!("the agent in {pane} was not paused: {e}");
            inner.go_on(pane);
        }
        Ok(())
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
/// says and are themselves the program in front, and because a shell without job control shares
/// its group with what it runs. Claude Code runs each command in a group of its own, and its
/// servers in its own, started with it.
///
/// shortcut: a server that waits on the network looks as idle as one that waits for the agent,
/// until an agent says what its servers do.
fn at_rest(job: &Job, leader: &ChildProcess, agent: &str, first_asked: Option<u64>) -> bool {
    job.leader == *leader
        && job.processes.iter().all(|one| {
            let started = one.process.started_sec;
            if one.process == *leader {
                return one.name == agent;
            }
            one.in_group
                && started <= leader.started_sec + STARTED_WITH_IT
                && first_asked.is_some_and(|asked| started < asked)
        })
}

fn did_nothing((then, before): (Instant, Duration), now: Duration) -> bool {
    let over = then.elapsed();
    // A process that ended took its time with it, so less than before says nothing.
    let spent = now.checked_sub(before);
    spent.is_some_and(|spent| spent.as_secs_f64() <= over.as_secs_f64() * IDLE_SHARE)
}

/// The shell that lets `leader` and `child` go on when Tervin is gone.
fn guard(child: &ChildProcess, leader: &ChildProcess) -> io::Result<Child> {
    use std::os::unix::process::CommandExt as _;
    Command::new("/bin/sh")
        .args(["-c", LET_GO, "tervin-agent-pause"])
        .args([leader.pid.to_string(), child.pid.to_string()])
        .env_clear()
        .current_dir("/")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        // What ends Tervin's own group must not end this with it.
        .process_group(0)
        .spawn()
}

/// After how long an unused agent is paused: the appearance record's `pauseAgentsAfter`, in minutes.
/// `None`, which is the default, is never.
pub fn wanted(store: &block_engine::Store) -> Option<Duration> {
    let json = store.kv_get("appearance").ok().flatten()?;
    let record = serde_json::from_str::<serde_json::Value>(&json).ok()?;
    let minutes = record["pauseAgentsAfter"].as_u64().filter(|m| *m > 0)?;
    Some(Duration::from_secs(minutes.saturating_mul(60)))
}

/// Look every [`LOOK_EVERY`], and at a paused agent more often, for as long as Tervin runs.
pub fn start(state: Arc<AppState>) -> io::Result<()> {
    let run = move || {
        let mut looked = Instant::now();
        loop {
            let any_paused = state.agent_pause.check();
            std::thread::sleep(if any_paused { CHECK_EVERY } else { LOOK_EVERY });
            if looked.elapsed() < LOOK_EVERY {
                continue;
            }
            looked = Instant::now();
            match wanted(&state.store) {
                Some(idle) => state.agent_pause.look(idle, &|pane| against(&state, pane)),
                None => state.agent_pause.go_on_all(),
            }
        }
    };
    std::thread::Builder::new()
        .name("tervin-agent-pause".to_string())
        .spawn(run)
        .map(drop)
}

/// What the rest of Tervin knows of `pane` that is against pausing what is in it.
fn against(state: &AppState, pane: &PaneId) -> bool {
    let unseen = (state.panes.read().get(pane)).is_none_or(|pane| {
        // The quick terminal draws no head and no tab to say it on.
        pane.exited || pane.supervisor_lost.is_some() || pane.window == crate::window::QUICK_WINDOW
    });
    unseen || state.is_secure_input(pane)
}

#[cfg(test)]
mod tests {
    use super::*;
    use terminal_core::job::Member;

    #[test]
    fn an_agents_servers_do_not_keep_it_from_pausing_and_what_it_was_asked_to_run_does() {
        let at = |pid, started_sec| ChildProcess {
            pid,
            started_sec,
            started_usec: 0,
        };
        let member = |pid, started_sec, name: &str, in_group| Member {
            process: at(pid, started_sec),
            name: name.to_string(),
            in_group,
            cpu: Duration::ZERO,
        };
        let leader = at(10, 1_000);
        let with = |extra: Option<Member>| {
            let mut processes = vec![member(10, 1_000, "claude", true)];
            processes.push(member(11, 1_004, "node", true));
            processes.extend(extra);
            at_rest(&Job { leader, processes }, &leader, "claude", Some(1_040))
        };
        assert!(with(None));
        assert!(!with(Some(member(12, 1_004, "zsh", false))));
        assert!(!with(Some(member(12, 1_031, "make", true))));
        // The same servers, for an agent already asked something by then, or whose start was missed.
        let served = Job {
            leader,
            processes: vec![
                member(10, 1_000, "claude", true),
                member(11, 1_004, "node", true),
            ],
        };
        assert!(!at_rest(&served, &leader, "claude", Some(1_002)));
        assert!(!at_rest(&served, &leader, "claude", None));
        // A shell without job control, in one group with its agent and what else it runs.
        let shared = Job {
            leader,
            processes: vec![
                member(10, 1_000, "bash", true),
                member(11, 1_004, "claude", true),
            ],
        };
        assert!(!at_rest(&shared, &leader, "claude", Some(1_040)));
        // Another program at that id.
        assert!(!at_rest(&served, &at(10, 999), "claude", Some(1_040)));
    }
}
