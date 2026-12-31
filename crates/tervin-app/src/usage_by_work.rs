//! What agents reported using, by the Task, branch and pull request it was for (#914).
//!
//! **Counted by conversation, not by Thread.** A resumed session is one conversation under as many
//! Threads as it was opened in, and its runtime's total covers all of them.
//!
//! **A running total is never added up.** The largest report of a conversation stands for it. Only
//! counts an adapter marks as one turn's are summed.
//!
//! **Every link is a record**: the Task a launch's Run names, the branch Tervin cut, the pull
//! request GitHub reported for a Task's branch. A title, a branch name or a folder's name that
//! looks alike links nothing.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use block_engine::{ThreadUsage, UsageEntry};
use serde::Serialize;
use tauri::State;
use tervin_core::events::{CostSnapshot, TokenScope};
use tervin_core::thread::Thread;
use tervin_core::ThreadId;
use tervin_work::{Store as Board, Task, TaskFilter};

use crate::commands::{blocking, relative_within, CommandError, Result};
use crate::state::AppState;
use crate::work::project_key;

/// How many titles a row carries: enough to recognise what is in it, and not a second list of
/// Threads. The count beside them is of all.
const TITLES: usize = 5;

/// One total, and how much of it was reported.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
pub struct Figure<T> {
    /// `None` where no conversation reported one, which is not zero.
    pub total: Option<T>,
    /// How many of the row's conversations reported one.
    pub reported: usize,
    /// How many of those reported only part of theirs, as far as Tervin can tell.
    pub partial: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct WorkUsage {
    /// The Task's key, the branch, or the pull request's number. Empty on `not_linked`.
    pub name: String,
    /// The Task's title, or the pull request's address.
    pub detail: Option<String>,
    pub conversations: usize,
    pub tokens: Figure<u64>,
    /// Money a runtime reported. Tervin prices nothing here.
    pub cost_usd: Figure<f64>,
    /// Of the newest Threads in it, on `not_linked` alone: a title is the start of a prompt, and
    /// a linked row already has a name.
    pub titles: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Grouping {
    pub linked: Vec<WorkUsage>,
    /// Every conversation with no recorded link of this kind, or with more than one.
    pub not_linked: Option<WorkUsage>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct UsageByWork {
    pub tasks: Grouping,
    pub branches: Grouping,
    pub pull_requests: Grouping,
    /// Threads in a checkout whose repository was not recorded, so their project is not known.
    pub unplaced: usize,
    /// Conversations that ran here and also somewhere else, or somewhere not recorded. What they
    /// reported covers both and cannot be divided, so it is in no total.
    pub shared: usize,
    /// Conversations counted here whose later totals may or may not include the earlier ones: see
    /// [`moved`].
    pub forked: usize,
    /// Stored Threads this build could not read.
    pub unreadable: usize,
    /// Tasks and pull request records it could not read, which link nothing here.
    pub unreadable_links: usize,
}

// Fixed sentences: a store's error quotes the value it could not read.
const BOARD_UNREAD: &str = "The board's Tasks could not be read.";
const HISTORY_UNREAD: &str = "The agent history could not be read.";

/// What the open project's agents reported, by the work it was for. Window-only, as
/// `insights_series` is: `ctl`, the MCP server and the disclosure path do not offer it.
#[tauri::command]
pub async fn usage_by_work(state: State<'_, Arc<AppState>>) -> Result<UsageByWork> {
    let state = state.inner().clone();
    blocking(move || {
        let root = state.project_root();
        let repo = state.git.repo_root(&root);
        read(&state.store, &state.work, &root, repo.as_deref())
    })
    .await
}

/// The body of [`usage_by_work`].
pub fn read(
    store: &block_engine::Store,
    board: &Board,
    root: &Path,
    repo: Option<&Path>,
) -> Result<UsageByWork> {
    let (tasks, unreadable_tasks) = board
        .tasks_naming_unreadable(&TaskFilter {
            project_root: Some(project_key(root)),
            include_archived: true,
            ..Default::default()
        })
        .map_err(|_| CommandError::new("board_unreadable", BOARD_UNREAD))?;
    let (threads, unreadable) = store
        .usage_records()
        .map_err(|_| CommandError::new("history_unreadable", HISTORY_UNREAD))?;
    let mut unreadable_links = unreadable_tasks.len();
    let mut pulls = HashMap::new();
    for task in &tasks {
        match board.pull_request(&task.id) {
            Ok(Some(pr)) => {
                pulls.insert(task.id.as_str(), pr);
            }
            Ok(None) => {}
            Err(_) => unreadable_links += 1,
        }
    }

    let place = Place::new(root, repo);
    let (mut unplaced, mut shared, mut forked) = (0, 0, 0);
    let mut ran_on: HashMap<&str, BTreeSet<String>> = HashMap::new();
    let mut found: Vec<Linked<'_>> = Vec::new();
    for conversation in conversations(&threads) {
        let linked = Linked::of(&conversation, &tasks);
        for (task, branch) in &linked.ran {
            let branches = ran_on.entry(task.id.as_str()).or_default();
            branches.insert(branch.clone());
        }
        // A Task of this project's board places its own Thread wherever that ran, and no other.
        let held: Vec<_> = conversation
            .iter()
            .zip(&linked.for_a_task)
            .map(|(one, &for_a_task)| {
                if for_a_task {
                    Some(true)
                } else {
                    place.holds(&one.thread)
                }
            })
            .collect();
        if held.iter().all(|h| *h == Some(true)) {
            let reported = linked.tokens.is_some() || linked.cost.is_some();
            forked += usize::from(reported && moved(&conversation));
            found.push(linked);
        } else if held.contains(&Some(true)) {
            shared += 1;
        } else {
            unplaced += held.iter().filter(|h| h.is_none()).count();
        }
    }
    for linked in &mut found {
        for (task, branch) in &linked.ran {
            // The board does not record which branch a pull request was noted for, so one whose
            // Task ran on two may be the earlier branch's.
            //
            // shortcut: an earlier Thread deleted from the history is not seen here; keep the
            // branch in `pull_requests` if that has to be told apart.
            let one_branch = ran_on.get(task.id.as_str()).is_some_and(|b| b.len() == 1);
            if one_branch && task.branch.as_deref() == Some(branch.as_str()) {
                if let Some(pr) = pulls.get(task.id.as_str()) {
                    linked.pulls.insert((pr.number, pr.url.clone()));
                }
            }
        }
        // A conversation that also ran for something else is not all that pull request's.
        if linked.branches.len() > 1 || linked.tasks.len() > 1 {
            linked.pulls.clear();
        }
    }

    let task_of = |id: &str| tasks.iter().find(|t| t.id.as_str() == id);
    Ok(UsageByWork {
        tasks: group(
            &found,
            |l| only(&l.tasks),
            |id| {
                task_of(id)
                    .map_or_else(Default::default, |t| (t.key.clone(), Some(t.title.clone())))
            },
        ),
        branches: group(&found, |l| only(&l.branches), |name| (name.clone(), None)),
        pull_requests: group(
            &found,
            |l| only(&l.pulls),
            |(number, url)| (format!("#{number}"), Some(url.clone())),
        ),
        unplaced,
        shared,
        forked,
        unreadable,
        unreadable_links,
    })
}

/// The one member, or `None` where there is none or no telling which.
fn only<K: Clone + Ord>(set: &BTreeSet<K>) -> Option<K> {
    set.first().filter(|_| set.len() == 1).cloned()
}

/// A conversation, what it is recorded as being for, and what it reported.
struct Linked<'a> {
    titles: Vec<&'a str>,
    tasks: BTreeSet<String>,
    branches: BTreeSet<String>,
    pulls: BTreeSet<(u32, String)>,
    /// By Thread, whether it is recorded as a Task's of this project.
    for_a_task: Vec<bool>,
    /// Each Task with a branch one of its own Threads worked on.
    ran: Vec<(&'a Task, String)>,
    tokens: Option<(u64, bool)>,
    cost: Option<(f64, bool)>,
}

impl<'a> Linked<'a> {
    fn of(conversation: &[&'a ThreadUsage], tasks: &'a [Task]) -> Self {
        let mut linked = Self {
            titles: Vec::new(),
            tasks: BTreeSet::new(),
            branches: BTreeSet::new(),
            pulls: BTreeSet::new(),
            for_a_task: Vec::new(),
            ran: Vec::new(),
            tokens: tokens(conversation),
            cost: cost(conversation),
        };
        for one in conversation {
            let thread = &one.thread;
            linked.titles.push(&thread.task_title);
            let launched_for = thread.launch.as_ref().and_then(|l| l.task_id.as_ref());
            let its: Vec<&Task> = tasks
                .iter()
                .filter(|t| {
                    t.thread_id.as_ref() == Some(&thread.id)
                        || launched_for == Some(&t.id)
                        || one.tasks.contains(&t.id)
                })
                .collect();
            let branch = thread.git_branch.clone().or_else(|| {
                its.iter()
                    .find(|t| t.thread_id.as_ref() == Some(&thread.id))
                    .and_then(|t| t.branch.clone())
            });
            linked.for_a_task.push(!its.is_empty());
            for task in its {
                linked.tasks.insert(task.id.to_string());
                linked.ran.extend(branch.clone().map(|b| (task, b)));
            }
            linked.branches.extend(branch);
        }
        linked
    }
}

/// Threads that are one conversation, oldest Thread first: those a runtime reported under one
/// session id, and those that record which Thread they went on from. Two forks of one Thread are
/// one also when that Thread was deleted since: both carry its total.
fn conversations(threads: &[ThreadUsage]) -> Vec<Vec<&ThreadUsage>> {
    let mut leader: Vec<usize> = (0..threads.len()).collect();
    fn lead(leader: &mut [usize], mut i: usize) -> usize {
        while leader[i] != i {
            leader[i] = leader[leader[i]];
            i = leader[i];
        }
        i
    }
    let mut by_id: HashMap<&str, usize> = threads
        .iter()
        .enumerate()
        .map(|(i, t)| (t.thread.id.as_str(), i))
        .collect();
    let mut sessions: HashMap<(&str, uuid::Uuid), usize> = HashMap::new();
    for (i, one) in threads.iter().enumerate() {
        let join = |leader: &mut Vec<usize>, other: usize| {
            let (a, b) = (lead(leader, i), lead(leader, other));
            leader[a.max(b)] = a.min(b);
        };
        for session in session_ids(one) {
            let key = (one.thread.agent.runtime_id.as_str(), session);
            let other = *sessions.entry(key).or_insert(i);
            join(&mut leader, other);
        }
        for from in went_on_from(&one.thread) {
            let other = *by_id.entry(from.as_str()).or_insert(i);
            join(&mut leader, other);
        }
    }
    let mut found: Vec<Vec<&ThreadUsage>> = vec![Vec::new(); threads.len()];
    for (i, one) in threads.iter().enumerate() {
        found[lead(&mut leader, i)].push(one);
    }
    found.retain(|c| !c.is_empty());
    for conversation in &mut found {
        conversation.sort_by_key(|one| one.thread.created_at);
    }
    found
}

fn went_on_from(thread: &Thread) -> impl Iterator<Item = &ThreadId> {
    let continues = thread.launch.as_ref().and_then(|l| l.continues.as_ref());
    let lineage = &thread.lineage;
    let from = lineage.parent.iter().chain(&lineage.continued_from);
    continues.into_iter().chain(from)
}

/// Only a UUID, which no two sessions share. A short id may be another session's too.
fn session_ids(one: &ThreadUsage) -> HashSet<uuid::Uuid> {
    let started = one.entries.iter().filter_map(|e| match e {
        UsageEntry::Started(id) => id.as_deref(),
        _ => None,
    });
    started
        .chain(one.thread.resume_id.as_deref())
        .filter_map(|id| uuid::Uuid::try_parse(id).ok())
        .collect()
}

/// Whether some of a conversation may be in no report here: its runtime moved it to another
/// session id, as a Codex fork does, and what the second carries of the first's total is not
/// recorded; or a Thread it went on from is not stored any more.
fn moved(conversation: &[&ThreadUsage]) -> bool {
    let ids: HashSet<_> = conversation.iter().flat_map(|t| session_ids(t)).collect();
    let stored = |id: &ThreadId| conversation.iter().any(|t| t.thread.id == *id);
    let mut from = conversation.iter().flat_map(|t| went_on_from(&t.thread));
    ids.len() > 1 || from.any(|id| !stored(id))
}

fn reports<'a>(one: &'a ThreadUsage) -> impl Iterator<Item = &'a CostSnapshot> + 'a {
    one.entries.iter().filter_map(|e| match e {
        UsageEntry::Report(snapshot) => Some(snapshot),
        _ => None,
    })
}

fn any_unreadable(conversation: &[&ThreadUsage]) -> bool {
    let unreadable = |e: &UsageEntry| matches!(e, UsageEntry::Unreadable);
    conversation
        .iter()
        .any(|t| t.entries.iter().any(unreadable))
}

/// The largest report of a running total, and whether the conversation may have used more: the
/// total went down, so it started over and what it had reached is in none of the later reports;
/// or since the last report a turn failed, or one gave no such figure, or that report is not known
/// to cover the whole (`whole`).
///
/// A failure is taken as unreported use although some come right after a report that includes
/// them, because the events do not say which are which.
///
/// shortcut: a total that started over and passed the old one before its next report looks like
/// one that went on. Claude Code before 2.1.277 starts over at a resume; record the baseline of
/// each session if that has to be told apart.
fn running<T: PartialOrd + Copy>(
    conversation: &[&ThreadUsage],
    figure: impl Fn(&CostSnapshot) -> Option<T>,
    whole: impl Fn(&CostSnapshot) -> bool,
) -> Option<(T, bool)> {
    let (mut most, mut last): (Option<T>, Option<T>) = (None, None);
    let (mut fell, mut short) = (false, false);
    for entry in conversation.iter().flat_map(|t| &t.entries) {
        match entry {
            UsageEntry::Report(report) => match figure(report) {
                Some(now) => {
                    fell |= last.is_some_and(|last| now < last);
                    most = most.filter(|most| *most >= now).or(Some(now));
                    last = Some(now);
                    short = !whole(report);
                }
                // One that only says how full the context is reports no use.
                None => {
                    short |= counted(report).is_some()
                        || report.total_cost_usd.is_some()
                        || report.context_used.is_none();
                }
            },
            UsageEntry::Failed => short = true,
            UsageEntry::Started(_) | UsageEntry::Unreadable => {}
        }
    }
    let partial = fell || short || moved(conversation) || any_unreadable(conversation);
    most.map(|most| (most, partial))
}

/// Both runtimes that report money report the conversation's, whatever their counts cover.
fn cost(conversation: &[&ThreadUsage]) -> Option<(f64, bool)> {
    let money = |s: &CostSnapshot| s.total_cost_usd.filter(|usd| usd.is_finite());
    running(conversation, money, |_| true)
}

fn counted(s: &CostSnapshot) -> Option<u64> {
    [
        s.input_tokens,
        s.output_tokens,
        s.cache_read_tokens,
        s.cache_write_tokens,
    ]
    .into_iter()
    .flatten()
    .reduce(u64::saturating_add)
}

/// What a conversation reported, and whether that may be only part of it.
fn tokens(conversation: &[&ThreadUsage]) -> Option<(u64, bool)> {
    let is_turn = |s: &CostSnapshot| s.token_scope == Some(TokenScope::Turn);
    // Muse's input count is left out where it cannot be told from the cached one, and such a
    // report is never the whole.
    let both = |s: &CostSnapshot| s.input_tokens.is_some() && s.output_tokens.is_some();
    let mut turns: Option<u64> = None;
    let mut partial = any_unreadable(conversation);
    for one in conversation {
        let mut in_turns = false;
        for turn in reports(one).filter(|s| is_turn(s)) {
            in_turns = true;
            partial |= !both(turn);
            if let Some(count) = counted(turn) {
                turns = Some(turns.unwrap_or(0).saturating_add(count));
            }
        }
        // Only a sum needs every report: a turn that failed gave none, and retention removes the
        // oldest.
        if in_turns {
            partial |= !one.from_the_start;
            partial |= one.entries.iter().any(|e| matches!(e, UsageEntry::Failed));
        }
    }
    // A report with no scope may be one turn's or the total, so what it covers is not known. The
    // largest never counts anything twice.
    let total = running(
        conversation,
        |s| counted(s).filter(|_| !is_turn(s)),
        |s| s.token_scope == Some(TokenScope::RunningTotal) && both(s),
    );
    match (turns, total) {
        (None, total) => total,
        (Some(sum), None) => Some((sum, partial || moved(conversation))),
        // One conversation counted both ways: neither covers the other for certain.
        (Some(sum), Some((most, _))) => Some((sum.max(most), true)),
    }
}

fn group<K: Clone + Eq + std::hash::Hash>(
    found: &[Linked<'_>],
    key: impl Fn(&Linked<'_>) -> Option<K>,
    named: impl Fn(&K) -> (String, Option<String>),
) -> Grouping {
    let mut grouping = Grouping::default();
    let mut at: HashMap<K, usize> = HashMap::new();
    for one in found {
        let key = key(one);
        let unlinked = key.is_none();
        let row = match key {
            None => grouping.not_linked.get_or_insert_with(Default::default),
            Some(key) => {
                let i = *at.entry(key.clone()).or_insert_with(|| {
                    let (name, detail) = named(&key);
                    grouping.linked.push(WorkUsage {
                        name,
                        detail,
                        ..Default::default()
                    });
                    grouping.linked.len() - 1
                });
                &mut grouping.linked[i]
            }
        };
        row.conversations += 1;
        if let Some((count, partial)) = one.tokens {
            let sum = row.tokens.total.unwrap_or(0).saturating_add(count);
            row.tokens.total = Some(sum);
            row.tokens.reported += 1;
            row.tokens.partial += usize::from(partial);
        }
        if let Some((usd, partial)) = one.cost {
            row.cost_usd.total = Some(row.cost_usd.total.unwrap_or(0.0) + usd);
            row.cost_usd.reported += 1;
            row.cost_usd.partial += usize::from(partial);
        }
        let room = TITLES.saturating_sub(row.titles.len());
        let titles = one.titles.last().into_iter().take(room);
        let titles = titles.filter(|_| unlinked);
        row.titles.extend(titles.map(|title| title.to_string()));
    }
    grouping
}

/// The open project on disk.
struct Place {
    root: PathBuf,
    repo: Option<PathBuf>,
    /// The project's folder inside its repository, which its worktrees repeat.
    within: PathBuf,
}

impl Place {
    fn new(root: &Path, repo: Option<&Path>) -> Self {
        Self {
            root: canonical(root),
            repo: repo.map(canonical),
            within: repo
                .and_then(|repo| relative_within(root, repo))
                .unwrap_or_default(),
        }
    }

    /// Whether a Thread worked in this project, or `None` where its record does not say.
    fn holds(&self, thread: &Thread) -> Option<bool> {
        let cwd = canonical(Path::new(&thread.cwd));
        if cwd.starts_with(&self.root) {
            return Some(true);
        }
        let Some(worktree) = &thread.worktree else {
            return Some(false);
        };
        let from = thread.launch.as_ref()?.repo.as_deref()?;
        let same = self.repo.as_deref() == Some(canonical(Path::new(from)).as_path());
        let inside = cwd.starts_with(canonical(Path::new(worktree)).join(&self.within));
        Some(same && inside)
    }
}

/// Where a path leads, resolved as far as it still exists: a checkout may be gone since, and a
/// link in what is left of its path still says which project it was.
fn canonical(path: &Path) -> PathBuf {
    path.ancestors()
        .find_map(|there| {
            let gone = path.strip_prefix(there).ok()?;
            Some(there.canonicalize().ok()?.join(gone))
        })
        .unwrap_or_else(|| path.to_path_buf())
}
