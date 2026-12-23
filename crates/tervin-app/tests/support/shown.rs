//! What Review would send with an Approve pressed now (#853).

use tervin_app::work::{self, Shown, VerdictHost};
use tervin_core::TaskId;
use tervin_work::PullRequestState;

/// `None` where Review could show nothing, and then the window offers no Approve.
pub fn shown(host: &VerdictHost<'_>, id: &TaskId) -> Option<Shown> {
    if let Some(pr) = host.board.pull_request(id).unwrap() {
        if pr.state == PullRequestState::Merged {
            return Some(Shown::Merged { number: pr.number });
        }
    }
    let task = host.board.task(id).unwrap()?;
    work::shown_now(&host.git, &host.root, &task).ok()
}
