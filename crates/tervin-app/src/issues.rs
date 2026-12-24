//! A spec-kit Task as a GitHub issue (spec 001 US3): its title, body and labels, and whether
//! an issue already on GitHub is that Task's.
//!
//! [`compose`] and the dedupe are pure. [`Issues`] reads what GitHub holds and sends what a
//! person read: every body is in the sheet before anything is sent, and the send carries what
//! was shown and is refused where the host would now send something else. It runs the same
//! `gh` a pull request does (`crate::pull_request`), each create put to Rules as the person's
//! own command and recorded as their Run. Nothing runs on a timer: GitHub is read when the
//! sheet is opened and after a send, and a card draws what the last read said.
//!
//! [`Issues::launchpad`] lists what is open on that one repository, and
//! [`Issues::take`] files one of its issues as a Task, sending nothing (spec 013 US5).

use std::path::PathBuf;
use std::sync::Arc;

use block_engine::speckit::{Story, TaskLine};
use serde::{Deserialize, Serialize};
use tervin_work::{Store as Board, TaskId, TaskIssue};

use crate::commands::{blocking, CommandError, Result};
use crate::pull_request::{args, is_repository, line, plain, recorded_write, Gh, Permit};
use crate::speckit::{issue_sources, IssueSource};
use crate::work::{
    create_task, expected_project, list_tasks, pr_destination, project_key, PrDestination,
    TaskDraft, TaskQuery,
};

/// One issue as it would be sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Composed {
    pub title: String,
    pub body: String,
    pub labels: Vec<String>,
}

/// The line a body ends with, naming the line it came from.
const TRAILER: &str = "speckit: ";

/// The issue for one line of `specs/<feature>/tasks.md`.
///
/// `blocked_by` holds the issue numbers of the Tasks it waits on that have one; a dependency
/// with none yet is left out rather than named by a number that may never exist.
pub fn compose(
    feature: &str,
    line: &TaskLine,
    story: Option<&Story>,
    blocked_by: &[u64],
) -> Composed {
    let mut body = vec![line.line.clone()];
    let mut about = Vec::new();
    if let Some(phase) = &line.phase {
        about.push(format!("Phase: {phase}"));
    }
    if let Some(story) = story {
        about.push(format!("User Story {}: {}", story.number, story.title));
        if let Some(test) = &story.independent_test {
            about.push(format!("Independent Test: {test}"));
        }
    }
    if !about.is_empty() {
        body.push(about.join("\n"));
    }
    if !blocked_by.is_empty() {
        body.push(
            blocked_by
                .iter()
                .map(|n| format!("Blocked by #{n}"))
                .collect::<Vec<_>>()
                .join("\n"),
        );
    }
    body.push(format!("{TRAILER}specs/{feature}/tasks.md#{}", line.t_id));
    let mut labels = vec!["speckit".to_string(), feature.to_string()];
    if let Some(story) = line.story {
        labels.push(format!("US{story}"));
    }
    Composed {
        title: format!("[{}] {}: {}", number(feature), line.t_id, line.description),
        body: body.join("\n\n"),
        labels,
    }
}

/// The feature and T-id a body's trailer names, as [`compose`] wrote it.
pub fn trailer(body: &str) -> Option<(String, String)> {
    let named = body
        .lines()
        .rev()
        .find_map(|l| l.trim().strip_prefix(TRAILER))?;
    let path = named.strip_prefix("specs/")?;
    let (feature, t_id) = path.split_once("/tasks.md#")?;
    (!feature.is_empty() && !feature.contains('/') && is_t_id(t_id))
        .then(|| (feature.to_string(), t_id.to_string()))
}

/// Whether an issue titled so is this feature's Task `t_id`: its title opens `[NNN] T###:`, as
/// [`compose`] writes it. The bracketed number keeps a second feature's `T001` from being taken
/// for the first's, which spec-kit's own run, keying on the T-id alone, would do; and the whole
/// opening, rather than the T-id anywhere, keeps `[001] T014: Replace what T012 did` from being
/// T012's.
pub fn is_the_issue_of(title: &str, feature: &str, t_id: &str) -> bool {
    title.starts_with(&format!("[{}] {t_id}:", number(feature)))
}

/// The number a feature's directory starts with.
fn number(feature: &str) -> &str {
    feature.split('-').next().unwrap_or(feature)
}

fn is_t_id(word: &str) -> bool {
    word.strip_prefix('T')
        .is_some_and(|n| n.len() >= 3 && n.chars().all(|c| c.is_ascii_digit()))
}

// ------------------------------------------------------------------------ the host

/// The most issues one read lists. A repository with as many is refused rather than read in
/// part, because an issue past the end could be one of these Tasks' and be filed again.
const LISTED: usize = 10_000;

/// One issue the sheet shows and a press sends.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IssueDraft {
    pub task_id: String,
    pub t_id: String,
    pub title: String,
    pub body: String,
    pub labels: Vec<String>,
}

/// A Task and the issue it was filed as.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Linked {
    pub task_id: String,
    pub t_id: String,
    pub issue: TaskIssue,
}

/// What the sheet draws for one feature.
#[derive(Debug, Clone, Default, Serialize)]
pub struct IssuesView {
    /// `owner/name` on github.com, or `None` with `absent` saying why.
    pub repo: Option<String>,
    pub absent: Option<String>,
    /// Why GitHub could not be read. Nothing is offered to send.
    pub problem: Option<String>,
    /// The issues "Create issues" would send, in the file's order.
    pub drafts: Vec<IssueDraft>,
    pub linked: Vec<Linked>,
    /// Tasks whose line in `tasks.md` is no longer the one imported, a sentence each.
    pub held_back: Vec<String>,
    /// Labels the repository does not have, which are left off.
    pub labels_left_off: Vec<String>,
    /// How many of the repository's issues were read to find the ones already filed.
    pub issues_read: usize,
}

/// What the person was shown when they pressed Create issues.
#[derive(Debug, Clone, Deserialize)]
pub struct IssuesShown {
    pub repo: String,
    pub drafts: Vec<IssueDraft>,
}

/// What a press sent. `problem` is what stopped it, after the issues in `created`.
#[derive(Debug, Clone, Serialize)]
pub struct IssuesCreated {
    pub created: Vec<Linked>,
    pub problem: Option<String>,
}

#[derive(Deserialize)]
struct Listed {
    number: u32,
    title: String,
    state: String,
    url: String,
}

/// One issue with what it says.
#[derive(Deserialize)]
struct Whole {
    #[serde(flatten)]
    listed: Listed,
    body: String,
}

#[derive(Deserialize)]
struct Label {
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Seen {
    name_with_owner: String,
}

#[derive(Deserialize)]
struct Body {
    body: String,
}

/// An open issue or pull request, as Launchpad draws it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpenItem {
    pub number: u32,
    pub title: String,
    pub url: String,
    /// The key of the Task it is recorded on.
    pub task_key: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Launchpad {
    pub repo: Option<String>,
    /// Why there is no repository to list.
    pub absent: Option<String>,
    /// Why `gh` could not read it.
    pub problem: Option<String>,
    pub issues: Vec<OpenItem>,
    pub pull_requests: Vec<OpenItem>,
    /// GitHub may hold more than was read.
    pub more: bool,
}

/// How many open issues, and how many open pull requests, Launchpad reads: what a person can
/// look through, one page of GitHub's own.
const OPEN_LISTED: usize = 50;

const MOVED: &str = "The issues are no longer as they were shown. Read them again before sending.";

const FROM: &str = "From ";
const AS_WRITTEN: &str = ", as it was written there:";

/// The issue a Task's body says it was made from, in the words [`Issues::take`] writes.
fn came_from(body: &str) -> Option<&str> {
    let (url, _) = body.strip_prefix(FROM)?.split_once(AS_WRITTEN)?;
    url.starts_with("https://github.com/").then_some(url)
}

/// One send or read at a time, so a read that began before a send cannot record the board as
/// GitHub was before it.
static ONE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Everything these reads and the send touch, handed in so a test drives them with no window.
#[derive(Clone)]
pub struct Issues {
    pub gh: std::result::Result<Gh, String>,
    pub board: Arc<Board>,
    pub store: Arc<block_engine::Store>,
    pub git: git_service::GitService,
    pub root: PathBuf,
    pub permit: Permit,
    /// The project the window has open now. Rules reads the open project's own rules, so a
    /// send that outlived a switch would be judged by another project's.
    pub open_project: Arc<dyn Fn() -> PathBuf + Send + Sync>,
}

impl Issues {
    fn gh(&self) -> std::result::Result<&Gh, String> {
        self.gh.as_ref().map_err(Clone::clone)
    }

    /// Where an issue would go, or why nowhere.
    async fn repo(&self) -> Result<std::result::Result<String, String>> {
        let (git, root) = (self.git.clone(), self.root.clone());
        blocking(move || {
            let repo_root = git.repo_root(&root).unwrap_or(root);
            Ok(match pr_destination(git.remote_url(&repo_root).as_deref()) {
                PrDestination::Github { repo } if is_repository(&repo) => Ok(repo),
                PrDestination::None => Err("This repository has no `origin` remote, so it has no issues Tervin can read or file.".into()),
                _ => Err("This repository's `origin` is not a repository on github.com, so Tervin has no issues to read or file.".into()),
            })
        })
        .await
    }

    async fn sources(&self, feature: &str) -> Result<(String, Vec<IssueSource>)> {
        let (board, root, feature) = (self.board.clone(), self.root.clone(), feature.to_string());
        blocking(move || issue_sources(&board, &root, &feature)).await
    }

    async fn note(&self, id: &str, issue: &TaskIssue) -> Result<()> {
        let (board, id, issue) = (self.board.clone(), TaskId::from_external(id), issue.clone());
        blocking(move || {
            board
                .note_issue(&id, &issue)
                .map_err(|e| CommandError::new("board_unwritable", e))
        })
        .await
    }

    /// Read what GitHub holds of a feature's Tasks, note it on the board, and compose an issue
    /// for every Task that has none. A `gh` that did not answer is `problem`, never an error.
    /// `expected` is the project the window was drawn for, as `task_create` takes it.
    pub async fn view(&self, expected: &str, feature: &str) -> Result<IssuesView> {
        let _one = ONE.lock().await;
        self.expected(expected).await?;
        self.read(feature, true).await
    }

    async fn expected(&self, expected: &str) -> Result<()> {
        let (root, expected) = (self.root.clone(), expected.to_string());
        blocking(move || expected_project(&root, &expected).map(drop)).await
    }

    /// What is open on the one repository `origin` names, and which of it a Task holds.
    pub async fn launchpad(&self, expected: &str) -> Result<Launchpad> {
        self.expected(expected).await?;
        let mut pad = Launchpad::default();
        let repo = match self.repo().await? {
            Ok(repo) => repo,
            Err(absent) => {
                pad.absent = Some(absent);
                return Ok(pad);
            }
        };
        pad.repo = Some(repo.clone());
        let (at, limit) = (format!("github.com/{repo}"), OPEN_LISTED.to_string());
        let list = |what: &str| {
            args(&[
                what,
                "list",
                "--repo",
                &at,
                "--state",
                "open",
                "--limit",
                &limit,
                "--json",
                "number,title,state,url",
            ])
        };
        let (issues, pulls) = (list("issue"), list("pr"));
        let read = async {
            let gh = self.gh()?;
            tokio::try_join!(
                gh.json::<Vec<Listed>>(&issues),
                gh.json::<Vec<Listed>>(&pulls)
            )
        };
        let (issues, pulls) = match read.await {
            Ok(read) => read,
            Err(problem) => {
                pad.problem = Some(problem);
                return Ok(pad);
            }
        };
        pad.more = issues.len() >= OPEN_LISTED || pulls.len() >= OPEN_LISTED;
        let held = self.held().await?;
        let drawn = |rows: Vec<Listed>| {
            rows.into_iter()
                .map(|row| OpenItem {
                    task_key: held
                        .iter()
                        .find(|(url, _)| url.eq_ignore_ascii_case(&row.url))
                        .map(|(_, key)| key.clone()),
                    number: row.number,
                    title: plain(row.title.as_bytes()),
                    url: row.url,
                })
                .collect()
        };
        (pad.issues, pad.pull_requests) = (drawn(issues), drawn(pulls));
        Ok(pad)
    }

    /// The issue and the pull request each Task is recorded on, with its key, archived too.
    async fn held(&self) -> Result<Vec<(String, String)>> {
        let (board, project) = (self.board.clone(), project_key(&self.root));
        blocking(move || {
            let query = TaskQuery {
                include_archived: true,
                ..Default::default()
            };
            let mut held = Vec::new();
            for card in list_tasks(&board, &project, &query)? {
                let pull = board
                    .pull_request(&card.task.id)
                    .map_err(|e| CommandError::new("board_unreadable", e))?;
                let urls = [
                    card.issue.map(|issue| issue.url),
                    pull.map(|pull| pull.url),
                    // A Task made here whose issue could not be recorded says it in its body.
                    came_from(&card.task.body).map(str::to_owned),
                ];
                held.extend(
                    urls.into_iter()
                        .flatten()
                        .map(|url| (url, card.task.key.clone())),
                );
            }
            Ok(held)
        })
        .await
    }

    /// File one open issue of `shown`, the repository the person was looking at, as a Task with
    /// its number recorded. Reads GitHub and changes nothing there.
    pub async fn take(&self, expected: &str, shown: &str, number: u32) -> Result<String> {
        // One at a time, so two presses on one row are not two Tasks, here or in another Tervin.
        let _one = ONE.lock().await;
        let refused = |why: String| CommandError::new("launchpad", why);
        let _held =
            match crate::gates::hold(&self.board, "launchpad") {
                Ok(crate::gates::Held::Here(held)) => held,
                Ok(crate::gates::Held::Elsewhere) => return Err(refused(
                    "Another Tervin is making a Task from an issue. Try again when it has ended."
                        .into(),
                )),
                Err(e) => return Err(refused(format!("The Task could not be made: {e}"))),
            };
        self.expected(expected).await?;
        let repo = self.repo().await?.map_err(refused)?;
        if repo != shown {
            return Err(refused(format!(
                "origin names {repo} now, and this list is of {shown}. Refresh Launchpad."
            )));
        }
        let at = format!("github.com/{repo}");
        let issue: Whole = self
            .gh()
            .map_err(refused)?
            .json(&args(&[
                "issue",
                "view",
                &number.to_string(),
                "--repo",
                &at,
                "--json",
                "number,title,state,url,body",
            ]))
            .await
            .map_err(refused)?;
        if issue.listed.state != "OPEN" {
            return Err(refused(format!(
                "#{number} is no longer open. Refresh Launchpad."
            )));
        }
        if let Some((_, key)) = self
            .held()
            .await?
            .into_iter()
            .find(|(url, _)| url.eq_ignore_ascii_case(&issue.listed.url))
        {
            return Err(refused(format!("#{number} is on {key} already.")));
        }
        let draft = TaskDraft {
            spec_id: None,
            title: plain(issue.listed.title.as_bytes()),
            // Somebody else's words, so the Task says whose they are.
            body: format!(
                "{FROM}{}{AS_WRITTEN}\n\n{}",
                issue.listed.url,
                plain(issue.body.as_bytes())
            ),
            role_id: None,
            execution_mode: None,
            isolation: None,
        };
        let (board, root, expected) = (self.board.clone(), self.root.clone(), expected.to_string());
        let task = blocking(move || {
            let project = expected_project(&root, &expected)?;
            create_task(&board, &project, &draft).map(|card| card.task)
        })
        .await?;
        let noted = TaskIssue {
            number,
            url: issue.listed.url,
            closed: false,
        };
        self.note(task.id.as_str(), &noted).await?;
        Ok(task.key)
    }

    /// Whether `url` is an issue on `repo`, which GitHub names in either case.
    fn on(url: &str, repo: &str) -> bool {
        url.get(..19 + repo.len() + 8).is_some_and(|at| {
            at.eq_ignore_ascii_case(&format!("https://github.com/{repo}/issues/"))
        })
    }

    /// What GitHub holds, and the drafts for the rest. Only with `persist` is anything found
    /// written to the board: a send reads again first, and a read whose send is then refused
    /// must leave the board as it was.
    async fn read(&self, feature: &str, persist: bool) -> Result<IssuesView> {
        let (feature, sources) = self.sources(feature).await?;
        let mut view = IssuesView::default();
        let origin = match self.repo().await? {
            Ok(repo) => repo,
            Err(absent) => {
                view.absent = Some(absent);
                return Ok(view);
            }
        };
        let gh = match self.gh() {
            Ok(gh) => gh,
            Err(problem) => {
                view.problem = Some(problem);
                return Ok(view);
            }
        };
        // The repository as GitHub names it now. `origin` may name it by an old owner or name,
        // which GitHub follows, and the sheet must say where the issues will land.
        let repo = match gh
            .json::<Seen>(&args(&[
                "repo",
                "view",
                &format!("github.com/{origin}"),
                "--json",
                "nameWithOwner",
            ]))
            .await
        {
            Ok(seen) if is_repository(&seen.name_with_owner) => seen.name_with_owner,
            Ok(seen) => {
                view.problem = Some(format!(
                    "GitHub names the repository `{}`, which Tervin cannot send to.",
                    seen.name_with_owner
                ));
                return Ok(view);
            }
            Err(problem) => {
                view.problem = Some(problem);
                return Ok(view);
            }
        };
        view.repo = Some(repo.clone());
        let at = format!("github.com/{repo}");
        let limit = LISTED.to_string();
        let list = args(&[
            "issue",
            "list",
            "--repo",
            &at,
            "--state",
            "all",
            "--limit",
            &limit,
            "--json",
            "number,title,state,url",
        ]);
        let label_list = args(&[
            "label", "list", "--repo", &at, "--limit", &limit, "--json", "name",
        ]);
        let (listed, labels) = tokio::join!(
            gh.json::<Vec<Listed>>(&list),
            gh.read(&label_list, crate::pull_request::MAX_ANSWER),
        );
        // `gh` prints nothing at all for a repository with no labels.
        let labels = labels.and_then(|out| match String::from_utf8_lossy(&out).trim() {
            "" => Ok(Vec::new()),
            text => serde_json::from_str::<Vec<Label>>(text)
                .map_err(|e| format!("gh's answer was not in the shape Tervin reads: {e}")),
        });
        let (listed, labels) = match (listed, labels) {
            (Ok(listed), Ok(labels)) => (listed, labels),
            (Err(problem), _) | (_, Err(problem)) => {
                view.problem = Some(problem);
                return Ok(view);
            }
        };
        view.issues_read = listed.len();
        if listed.len() >= LISTED {
            view.problem = Some(format!(
                "{repo} has {LISTED} issues or more, past what Tervin reads, so it cannot tell which of these Tasks are filed already. Nothing is offered to send."
            ));
            return Ok(view);
        }
        let mut known: Vec<(String, u32)> = Vec::new();
        let mut claimed: Vec<u32> = Vec::new();
        let mut unfiled = Vec::new();
        for source in sources {
            let task_id = source.task.task_id.as_str().to_string();
            let t_id = source.task.t_id.clone();
            let (board, id) = (self.board.clone(), source.task.task_id.clone());
            let recorded = blocking(move || {
                board
                    .issue(&id)
                    .map_err(|e| CommandError::new("board_unreadable", e))
            })
            .await?
            // One recorded on another repository says nothing about this one.
            .filter(|issue| Self::on(&issue.url, &repo));
            let mine = |l: &&Listed| {
                is_the_issue_of(&l.title, &feature, &t_id) && !claimed.contains(&l.number)
            };
            let mut issue = None;
            if let Some(recorded) = recorded {
                match listed.iter().find(|l| l.number == recorded.number) {
                    Some(l) if mine(&l) => issue = Some(l),
                    // Gone from the listing: kept as the board last knew it.
                    None => {
                        claimed.push(recorded.number);
                        known.push((t_id.clone(), recorded.number));
                        view.linked.push(Linked {
                            task_id,
                            t_id,
                            issue: recorded,
                        });
                        continue;
                    }
                    // Retitled so it no longer names this Task.
                    Some(_) => {}
                }
            }
            if issue.is_none() {
                for l in listed.iter().filter(mine) {
                    // Two features may share a number; the trailer names the directory.
                    let body = gh
                        .json::<Body>(&args(&[
                            "issue",
                            "view",
                            &l.number.to_string(),
                            "--repo",
                            &at,
                            "--json",
                            "body",
                        ]))
                        .await;
                    match body.map(|b| trailer(&b.body)) {
                        Ok(Some((f, t))) if f != feature || t != t_id => continue,
                        Ok(_) => {
                            issue = Some(l);
                            break;
                        }
                        Err(problem) => {
                            view.problem = Some(problem);
                            return Ok(view);
                        }
                    }
                }
            }
            match issue {
                Some(l) => {
                    let issue = TaskIssue {
                        number: l.number,
                        url: l.url.clone(),
                        closed: l.state != "OPEN",
                    };
                    if persist {
                        self.note(&task_id, &issue).await?;
                    }
                    claimed.push(issue.number);
                    known.push((t_id.clone(), issue.number));
                    view.linked.push(Linked {
                        task_id,
                        t_id,
                        issue,
                    });
                }
                None => unfiled.push(source),
            }
        }
        for source in unfiled {
            let Some(line) = &source.line else {
                view.held_back.push(format!(
                    "{} ({}): its line in tasks.md changed since it was imported, so its issue would describe other work.",
                    source.task.t_id, source.task.key
                ));
                continue;
            };
            let blocked_by: Vec<u64> = source
                .depends_on
                .iter()
                .filter_map(|t| known.iter().find(|(k, _)| k == t))
                .map(|(_, n)| u64::from(*n))
                .collect();
            let mut composed = compose(&feature, line, source.story.as_ref(), &blocked_by);
            composed.labels.retain(|label| {
                let there = labels.iter().any(|l| l.name.eq_ignore_ascii_case(label));
                if !there && !view.labels_left_off.contains(label) {
                    view.labels_left_off.push(label.clone());
                }
                there
            });
            view.drafts.push(IssueDraft {
                task_id: source.task.task_id.as_str().to_string(),
                t_id: source.task.t_id.clone(),
                title: composed.title,
                body: composed.body,
                labels: composed.labels,
            });
        }
        Ok(view)
    }

    /// Send the issues the person was shown, each once, and record each number on its Task.
    ///
    /// GitHub is read again first, and anything other than what was shown is refused: an issue
    /// filed meanwhile, a changed line or another destination.
    pub async fn create(
        &self,
        expected: &str,
        feature: &str,
        shown: &IssuesShown,
    ) -> Result<IssuesCreated> {
        let _one = ONE.lock().await;
        self.expected(expected).await?;
        let now = self.read(feature, false).await?;
        if let Some(why) = now.absent.or(now.problem) {
            return Err(CommandError::new("gh", why));
        }
        if now.repo.as_deref() != Some(shown.repo.as_str()) || now.drafts != shown.drafts {
            return Err(CommandError::new("issues_moved", MOVED));
        }
        let gh = self
            .gh()
            .map_err(|why| CommandError::new("gh_not_found", why))?;
        let at = format!("github.com/{}", shown.repo);
        let mut created = Vec::new();
        for draft in &shown.drafts {
            let mut command = args(&["issue", "create", "--repo", &at, "--title", &draft.title]);
            for label in &draft.labels {
                command.extend(args(&["--label", label]));
            }
            command.extend(args(&["--body-file", "-"]));
            if crate::work::project_key(&(self.open_project)())
                != crate::work::project_key(&self.root)
            {
                return Ok(IssuesCreated {
                    created,
                    problem: Some("The open project changed, so nothing more was sent.".into()),
                });
            }
            let permit = self.permit.clone();
            let said = line(&command);
            let stopped = |e: CommandError| IssuesCreated {
                created: created.clone(),
                problem: Some(e.message),
            };
            let gate = match blocking(move || permit(&said)).await {
                Ok(gate) => gate,
                Err(e) => return Ok(stopped(e)),
            };
            let intent = format!("File {} as an issue on {at}, through gh", draft.t_id);
            let (printed, unrecorded) = match recorded_write(
                gh,
                &self.store,
                &self.root,
                &command,
                draft.body.as_bytes(),
                intent,
                None,
                gate,
            )
            .await
            {
                Ok(done) => done,
                Err(e) => return Ok(stopped(e)),
            };
            let printed = plain(&printed);
            let url = printed
                .lines()
                .rev()
                .map(str::trim)
                .find(|l| l.starts_with("https://github.com/"));
            let Some((url, number)) =
                url.filter(|url| Self::on(url, &shown.repo))
                    .and_then(|url| {
                        let number = url.rsplit_once("/issues/")?.1.parse().ok()?;
                        Some((url.to_string(), number))
                    })
            else {
                return Ok(stopped(CommandError::new(
                    "gh",
                    format!(
                        "gh printed no issue address on {} Tervin could read, so {} is not recorded: {}",
                        shown.repo,
                        draft.t_id,
                        printed.trim()
                    ),
                )));
            };
            let issue = TaskIssue {
                number,
                url,
                closed: false,
            };
            let noted = self.note(&draft.task_id, &issue).await;
            created.push(Linked {
                task_id: draft.task_id.clone(),
                t_id: draft.t_id.clone(),
                issue,
            });
            if let Some(problem) = noted
                .err()
                .map(|e| format!("The board could not record it: {}", e.message))
                .or(unrecorded)
            {
                return Ok(IssuesCreated {
                    created,
                    problem: Some(problem),
                });
            }
        }
        Ok(IssuesCreated {
            created,
            problem: None,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use block_engine::speckit::{parse_spec, parse_tasks};

    const SPEC: &str = "# Feature Specification: Demo\n\n\
        ### User Story 1 - Import tasks (Priority: P1)\n\n\
        Text.\n\n\
        **Independent Test**: import the fixture and count the cards.\n";

    const TASKS: &str = "# Tasks\n\n\
        ## Phase 1: Setup\n\n\
        - [ ] T001 Fixtures in tests/fixtures\n\n\
        ## Phase 3: User Story 1 - Import tasks (Priority: P1)\n\n\
        - [ ] T012 [P] [US1] Parse the line in src/speckit.rs\n\
        - [ ] T014 [US1] Import it in src/work.rs (depends on T012)\n";

    fn line(t_id: &str) -> TaskLine {
        parse_tasks(TASKS)
            .tasks
            .into_iter()
            .find(|t| t.t_id == t_id)
            .expect("the fixture holds it")
    }

    fn of(t_id: &str, blocked_by: &[u64]) -> Composed {
        let spec = parse_spec(SPEC);
        let line = line(t_id);
        let story = line.story.and_then(|n| spec.story(n));
        compose("001-demo", &line, story, blocked_by)
    }

    #[test]
    fn the_title_is_nnn_t_id_and_the_description() {
        assert_eq!(
            of("T012", &[]).title,
            "[001] T012: Parse the line in src/speckit.rs"
        );
    }

    #[test]
    fn the_body_holds_the_line_verbatim_the_phase_the_story_and_its_test() {
        let body = of("T012", &[]).body;
        assert!(body.starts_with("- [ ] T012 [P] [US1] Parse the line in src/speckit.rs\n"));
        assert!(body.contains("Phase: Phase 3: User Story 1 - Import tasks (Priority: P1)"));
        assert!(body.contains("User Story 1: Import tasks"));
        assert!(body.contains("Independent Test: import the fixture and count the cards."));
    }

    #[test]
    fn blocked_by_is_written_only_for_a_dependency_with_a_known_number() {
        assert!(!of("T014", &[]).body.contains("Blocked by"));
        let body = of("T014", &[41]).body;
        assert_eq!(body.matches("Blocked by #").count(), 1);
        assert!(body.contains("Blocked by #41"));
    }

    #[test]
    fn the_trailer_is_read_back_by_the_parser() {
        let composed = of("T014", &[41]);
        assert!(composed
            .body
            .ends_with("speckit: specs/001-demo/tasks.md#T014"));
        assert_eq!(
            trailer(&composed.body),
            Some(("001-demo".to_string(), "T014".to_string()))
        );
        assert_eq!(trailer("speckit: specs/../x/tasks.md#T014"), None);
        assert_eq!(trailer("speckit: specs/001-demo/tasks.md#T1"), None);
    }

    #[test]
    fn dedupe_needs_both_the_feature_number_and_the_t_id() {
        assert!(is_the_issue_of("[001] T012: Parse", "001-demo", "T012"));
        // spec-kit's own title carries no number.
        assert!(!is_the_issue_of("T012: Parse", "001-demo", "T012"));
        assert!(!is_the_issue_of("[001] T0123: Parse", "001-demo", "T012"));
        assert!(!is_the_issue_of("[001] T013: Parse", "001-demo", "T012"));
        // A T-id named in another Task's title is not this Task's issue.
        assert!(!is_the_issue_of(
            "[001] T014: Replace what T012 did",
            "001-demo",
            "T012"
        ));
    }

    #[test]
    fn a_second_features_t001_is_not_skipped() {
        let first = of("T001", &[]);
        assert!(is_the_issue_of(&first.title, "001-demo", "T001"));
        assert!(!is_the_issue_of(&first.title, "002-other", "T001"));
    }

    #[test]
    fn labels_are_speckit_the_feature_and_the_story() {
        assert_eq!(of("T012", &[]).labels, ["speckit", "001-demo", "US1"]);
        assert_eq!(of("T001", &[]).labels, ["speckit", "001-demo"]);
    }
}
