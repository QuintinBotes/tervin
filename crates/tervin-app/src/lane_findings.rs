//! The Block join (spec 026 US3, which spec 043 US2 names): a reviewer's finding is verified by a
//! command that was seen to fail, and never by what the reviewer wrote about it.

use std::path::Path;

use block_engine::{BlockFilter, BlockStatus, BlockSummary, Store};
use tervin_work::{FindingState, KeptFinding, Store as Board};

use crate::commands::{CommandError, Result};

/// What a stack-partner review's findings are filed under, before the partner's own name.
pub const PARTNER_PREFIX: &str = "stack-partner:";

/// The finding's failing case, where it can be a command line somebody ran: one whole line, from
/// a reviewer whose failing case is not prose by its own schema, as stack-partner's is.
pub fn failing_command(kept: &KeptFinding) -> Option<&str> {
    let line = kept.finding.failing_case.as_deref()?.trim();
    let cut = kept.finding.cut.iter().any(|field| field == "failing_case");
    let prose = kept.reviewer.starts_with(PARTNER_PREFIX);
    (!line.is_empty() && !line.contains(['\n', '\r']) && !cut && !prose).then_some(line)
}

/// Whether `block` shows the command itself failing. 126 and 127 are the shell saying it ran no
/// such command, which is what prose pasted at a prompt gets, and a signal is somebody's Ctrl-C.
// shortcut: prose holding a glob ends in zsh's own exit 1, which reads as a failure here; tell
// them apart if a reviewer is seen putting prose in `failing_case` and a person running it.
fn failed(block: &BlockSummary) -> Option<i32> {
    block
        .exit_code
        .filter(|code| block.status == BlockStatus::Failed && !matches!(code, 126 | 127))
}

/// Verify each candidate among `findings` whose failing case a Block in `worktree` ran after the
/// finding was kept and saw fail, on the board and in place.
pub fn join_blocks(
    board: &Board,
    blocks: &Store,
    worktree: &Path,
    findings: &mut [KeptFinding],
) -> Result<()> {
    // The path a shell reports is the resolved one.
    let Ok(root) = worktree.canonicalize() else {
        return Ok(());
    };
    for kept in findings {
        if kept.state != FindingState::Candidate {
            continue;
        }
        let Some(command) = failing_command(kept) else {
            continue;
        };
        let ran = blocks.query_blocks(&BlockFilter {
            cwd_prefix: Some(root.display().to_string()),
            command_contains: Some(command.to_string()),
            statuses: vec![BlockStatus::Failed],
            since: Some(kept.created_at),
            ..Default::default()
        })?;
        let Some((block, exit)) = ran.iter().find_map(|block| {
            (block.command.trim() == command
                && crate::circuit_breaker::in_checkout(Path::new(&block.cwd), &root))
            .then(|| failed(block).map(|exit| (block, exit)))
            .flatten()
        }) else {
            continue;
        };
        let by = format!("block {}, exit {exit}", block.id);
        let judged = board
            .judge_finding(
                &kept.task_id,
                &kept.id,
                FindingState::Verified,
                &by,
                tervin_core::now(),
            )
            .map_err(|e| CommandError::new("board_unwritable", e))?;
        if let Some(judged) = judged {
            *kept = judged;
        }
    }
    Ok(())
}
