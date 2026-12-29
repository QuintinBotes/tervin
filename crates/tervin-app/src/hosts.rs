//! What Connections asks about hosts (#1012), beside opening one.

use crate::commands::{blocking, CommandError, Result};
use session_manager::copy::{plan, CopyPlan, CopyRequest};

/// The `scp` line that makes a copy, for the person to read and run. It runs nothing and reaches
/// no host. The path on this Mac is any the person names, as with `scp` itself, and what comes
/// back of it is whether it is there and whether it is a folder.
#[tauri::command]
pub async fn host_copy_plan(request: CopyRequest) -> Result<CopyPlan> {
    blocking(move || {
        plan(&request, dirs::home_dir().as_deref()).map_err(|why| CommandError::new("copy", why))
    })
    .await
}

/// The line that brings a whole folder from a host (#1026), once per press. It reaches the host for
/// the names in that folder, tries them on this Mac's disk, and writes the list the line names.
/// `leave_out` is the tick that links may stay behind. It copies nothing.
#[tauri::command]
pub async fn host_copy_folder(request: CopyRequest, leave_out: bool) -> Result<CopyPlan> {
    blocking(move || {
        let home = dirs::home_dir();
        session_manager::copy_folder::plan_folder(&request, leave_out, home.as_deref(), None)
            .map_err(|why| CommandError::new("copy", why))
    })
    .await
}

/// The machines on the person's tailnet, once per press.
#[tauri::command]
pub async fn tailscale_machines() -> Result<session_manager::tailscale::Machines> {
    blocking(move || {
        session_manager::tailscale::machines().map_err(|why| CommandError::new("tailscale", why))
    })
    .await
}
