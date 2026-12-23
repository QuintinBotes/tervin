//! What Review would send with an Approve pressed now (#853).

use tervin_app::work::{self, Shown, VerdictHost};
use tervin_core::TaskId;
use tervin_work::PullRequestState;

/// `None` where Review could show nothing, and then the window offers no Approve. An open pull
/// request here is into `main`.
pub fn shown(host: &VerdictHost<'_>, id: &TaskId) -> Option<Shown> {
    let pr = host.board.pull_request(id).unwrap();
    let state = pr.as_ref().map(|pr| pr.state);
    if state == Some(PullRequestState::Merged) {
        return pr.map(|pr| Shown::Merged { number: pr.number });
    }
    let task = host.board.task(id).unwrap()?;
    let into = (state == Some(PullRequestState::Open)).then_some("main");
    work::shown_now(&host.git, &host.root, &task, into).ok()
}
