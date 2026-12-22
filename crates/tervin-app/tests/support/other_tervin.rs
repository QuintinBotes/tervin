//! Another process holding a Task, as the Tervin running its agent does (#786). What it holds is
//! the lock `work::hold_task` takes, taken by a program that shares none of Tervin's code.
//! `tests/arena.rs` has the case of a whole second Tervin running the agents.

use std::io::Read;
use std::process::{Child, Command, Stdio};

const PYTHON: &str = "/usr/bin/python3";
const HOLD: &str = "import fcntl,sys
f=open(sys.argv[1],'a')
fcntl.flock(f,fcntl.LOCK_EX)
print('held',flush=True)
sys.stdin.read()";

/// Holds until it is dropped.
pub struct OtherTervin(Child);

impl OtherTervin {
    /// `None` where there is no Python to be the other process.
    pub fn holding(board: &tervin_work::Store, task: &tervin_core::TaskId) -> Option<Self> {
        if !std::path::Path::new(PYTHON).is_file() {
            return None;
        }
        let mut dir = board.path().unwrap().canonicalize().unwrap();
        dir.as_mut_os_string().push(".task-locks");
        std::fs::create_dir_all(&dir).unwrap();
        let mut child = Command::new(PYTHON)
            .args(["-c", HOLD])
            .arg(dir.join(task.as_str()))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut held = [0; 4];
        child
            .stdout
            .as_mut()
            .unwrap()
            .read_exact(&mut held)
            .unwrap();
        Some(Self(child))
    }
}

impl Drop for OtherTervin {
    fn drop(&mut self) {
        drop(self.0.stdin.take());
        let _ = self.0.wait();
    }
}
