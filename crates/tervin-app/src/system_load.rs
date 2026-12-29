//! What the machine is doing, and how much of it Tervin is answerable for.
//!
//! The v3 design draws two figures under the terminal well — `CPU 34%`, `RAM 41%` — and
//! expands each into a second claim: how much of that figure belongs to processes Tervin
//! started. The first is a measurement. The second is an *attribution*, and an
//! attribution is easy to produce and easy to produce wrongly, which is what most of this
//! module is about.
//!
//! ## What counts as a process Tervin started
//!
//! Everything descended from this process. Every pane this window opens and every agent
//! an adapter launches is spawned here, so the descendants of [`std::process::id`] are
//! exactly the processes Tervin started — and this process is deliberately *not* among
//! them, because Tervin did not start Tervin. That is also what makes the absence in
//! [`Share`] meaningful: a window with no pane open and no agent running has no
//! descendants at all, so there is nothing to attribute and no share is reported.
//!
//! Two sets of processes are known to sit outside that subtree, and both are said out
//! loud rather than quietly absorbed:
//!
//! - **Panes held by the pane supervisor** are children of the daemon, not of this
//!   window, so the caller names the daemon too and its descendants are counted. They are
//!   terminals Tervin opened, this launch or an earlier one. Where the daemon's process
//!   cannot be named the caller passes [`PANES_UNDER_A_SUPERVISOR`] and the figure becomes
//!   a floor that says so.
//! - **The webview's helper processes**, which macOS starts from launchd rather than
//!   from the app, so they are nobody's children here. They are not counted and the
//!   figure does not become a floor for them: this is a figure about what Tervin
//!   *started*, not about Tervin's whole footprint, and the interface says so in those
//!   words.
//!
//! ## A floor is a different claim from a total
//!
//! [`Share::floor`] carries the reason the number is a lower bound whenever it is one,
//! and is `None` only when every descendant was found and counted. The interface reads
//! that field and says "at least 8% of 34%" rather than "8% of 34%", because those are
//! two different claims and only one of them may be drawn from a walk that missed
//! something.
//!
//! ## What the two figures actually measure
//!
//! **CPU** is the sum of what `ps` reports per process, divided by the number of logical
//! processors, so the machine figure and the share sit on one denominator and "8% of 34%"
//! is a comparison rather than two scales. `ps`'s own `%cpu` is a decaying average over up
//! to a minute of real time, which is the reason the interface polls as slowly as it does.
//!
//! **Memory** is Activity Monitor's "Memory Used" — active plus wired plus what the
//! compressor occupies — over the machine's physical RAM. Inactive pages are left out
//! because macOS reclaims them on demand, and counting them would report a machine that is
//! permanently nearly full. The share is the resident size of the attributed processes over
//! that same physical RAM. Resident size counts a page in every process that has it mapped,
//! so a shell and the agent it started each carry the libraries they share; the share is
//! therefore not a sum of private footprints, and the interface says "resident" rather than
//! implying it is.
//!
//! ## macOS, and nowhere else
//!
//! The readings are `/bin/ps` and `/usr/bin/vm_stat`, which is the one platform this
//! repository claims. Elsewhere both readings refuse with [`NOT_MACOS`] rather than
//! compiling to a number that would be wrong, because a wrong percentage is
//! indistinguishable from a right one on the way past.

use serde::Serialize;
use std::collections::HashSet;
use std::process::Command;
use std::sync::OnceLock;

/// One reading of the machine: two figures, each either observed or refused.
#[derive(Debug, Clone, Serialize)]
pub struct SystemLoad {
    pub cpu: Reading,
    pub memory: Reading,
}

/// A figure, or the reason there is not one.
///
/// Two arms rather than an `Option` and a note beside it, for [`tervin_core::binaries`]'s
/// reason: "could not check" and "checked, and here is the answer" are different claims,
/// and a shape that can hold a number and a failure at once is a shape in which a surface
/// can draw the number and drop the failure.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Reading {
    Observed {
        /// How much of the machine's capacity is in use, as a percentage of all of it.
        percent: f32,
        /// What part of that percentage is processes Tervin started.
        ///
        /// `None` when none of them is running. An absence rather than a zero, because
        /// `0%` reads as a measurement of something that is there.
        share: Option<Share>,
    },
    /// The platform would not answer, and this is which part of it would not.
    Refused { reason: String },
}

/// The part of one figure that belongs to processes Tervin started.
#[derive(Debug, Clone, Serialize)]
pub struct Share {
    /// On the same denominator as the figure this is a share of, so the two may be read
    /// against each other.
    pub percent: f32,
    /// How many processes it was summed from. Never zero: a share of nothing is `None`.
    pub processes: usize,
    /// Why this is a lower bound rather than a total, when it is one.
    ///
    /// `None` is the claim that every process Tervin started was found. Anything that
    /// could have hidden one from the walk fills this in, and the interface changes what
    /// it says when it is filled.
    pub floor: Option<String>,
}

/// What the caller passes when a daemon owns this window's panes.
///
/// The wording lives here rather than at the call site because it is a fact about what
/// this module can and cannot attribute, and a second copy at the one place that knows
/// about supervisors is a second copy to keep true.
pub const PANES_UNDER_A_SUPERVISOR: &str =
    "Panes are held by the pane supervisor, whose process could not be found, so none of them \
     is counted.";

/// Said on every platform but the one this repository claims.
pub const NOT_MACOS: &str =
    "Tervin reads this machine's load through macOS's own ps and vm_stat, and has no \
     reading on this platform.";

/// Read the machine now, attributing to Tervin everything descended from `roots`: this
/// process, and the pane supervisor where one holds the panes.
///
/// `unattributable` is a reason the answer is already a floor before the walk starts —
/// [`PANES_UNDER_A_SUPERVISOR`] is the one the app passes.
pub fn read(roots: &[u32], unattributable: Option<String>) -> SystemLoad {
    let table = match process_table() {
        Ok(table) => table,
        // Both figures, not only the CPU one. The memory figure would still be readable
        // from `vm_stat`, but a figure carries a share, and with no process table the
        // only share that could be reported is `None` — which is the claim "nothing
        // Tervin started is running", and that is not what was observed.
        Err(reason) => {
            return SystemLoad {
                cpu: Reading::Refused {
                    reason: reason.clone(),
                },
                memory: Reading::Refused { reason },
            }
        }
    };
    reading_from(&table, roots, unattributable.as_deref())
}

/// The reading itself, from a process table already in hand.
///
/// Split from [`read`] so a test can hand it a real table with a row in it that cannot be
/// read. That is the condition [`Share::floor`] exists for, and a healthy machine does not
/// produce one on demand.
fn reading_from(table: &Table, roots: &[u32], unattributable: Option<&str>) -> SystemLoad {
    let ours = descendants(table, roots);
    let floor = floor_reason(table, unattributable);

    let cpu = match cores() {
        Err(reason) => Reading::Refused { reason },
        Ok(cores) => {
            let machine = table.rows.iter().map(|row| row.cpu).sum::<f32>() / cores;
            let mine = table
                .rows
                .iter()
                .filter(|row| ours.contains(&row.pid))
                .map(|row| row.cpu)
                .sum::<f32>()
                / cores;
            Reading::Observed {
                // Clamped because the per-process figures are decaying averages over
                // windows that differ in length, so their sum can exceed the machine —
                // `ps` says as much in its own manual. A figure over 100% would be read
                // as a defect rather than as the estimate it is.
                percent: machine.clamp(0.0, 100.0),
                share: share(mine.clamp(0.0, 100.0), ours.len(), floor.as_deref()),
            }
        }
    };

    let memory = match memory() {
        Err(reason) => Reading::Refused { reason },
        Ok(Memory { used, total }) => {
            let resident: u64 = table
                .rows
                .iter()
                .filter(|row| ours.contains(&row.pid))
                .map(|row| row.resident_kib)
                .sum();
            Reading::Observed {
                percent: percent_of(used, total),
                share: share(
                    // `ps` reports resident size in kibibytes, and the total is in bytes.
                    percent_of(resident.saturating_mul(1024), total),
                    ours.len(),
                    floor.as_deref(),
                ),
            }
        }
    };

    SystemLoad { cpu, memory }
}

/// `part` as a percentage of `whole`, in f64 so a machine with more RAM than an f32 can
/// count exactly does not lose the low bits before the division.
fn percent_of(part: u64, whole: u64) -> f32 {
    if whole == 0 {
        return 0.0;
    }
    ((part as f64 / whole as f64) * 100.0).clamp(0.0, 100.0) as f32
}

/// The share, or the absence that is not a zero.
fn share(percent: f32, processes: usize, floor: Option<&str>) -> Option<Share> {
    if processes == 0 {
        return None;
    }
    Some(Share {
        percent,
        processes,
        floor: floor.map(str::to_string),
    })
}

/// Why this reading is a lower bound, when it is one.
///
/// Both halves are joined into one sentence rather than reported separately: the
/// interface has a line to say it on, and two reasons for one "at least" is the same
/// claim twice.
fn floor_reason(table: &Table, unattributable: Option<&str>) -> Option<String> {
    let mut reasons: Vec<String> = Vec::new();
    if table.unreadable > 0 {
        reasons.push(format!(
            "{} of the {} lines ps printed could not be read, and a process Tervin started \
             among them is not in this figure.",
            table.unreadable,
            table.unreadable + table.rows.len()
        ));
    }
    if let Some(reason) = unattributable {
        reasons.push(reason.to_string());
    }
    if reasons.is_empty() {
        None
    } else {
        Some(reasons.join(" "))
    }
}

// ============================================================ the process table

/// One process, as `ps` reports it.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Row {
    pid: u32,
    ppid: u32,
    /// Percent of one processor, which is why the sums above are divided by the count.
    cpu: f32,
    resident_kib: u64,
}

/// The process table at one instant, and how much of it could not be read.
struct Table {
    rows: Vec<Row>,
    /// Lines `ps` printed that did not parse as a row.
    ///
    /// Counted rather than ignored: any one of them could have been a process Tervin
    /// started, so their existence is exactly what turns a total into a floor.
    unreadable: usize,
}

/// Every process on the machine, with its parent, its CPU share and its resident size.
///
/// One call for the whole table rather than one per pid: the parent links are what make
/// the descendants of this process findable at all, and a pid at a time would be a fork
/// per process on a machine that has hundreds.
///
/// An absolute path rather than a name resolved through [`tervin_core::binaries`]:
/// `/bin/ps` is macOS's own and is not something a user installs, and this runs on a
/// timer, where a PATH probe per reading would cost more than the reading.
#[cfg(target_os = "macos")]
fn process_table() -> Result<Table, String> {
    let output = Command::new("/bin/ps")
        .args(["-A", "-o", "pid=,ppid=,pcpu=,rss="])
        .output()
        .map_err(|e| format!("ps could not be run ({e}), so this machine's load is unread."))?;
    if !output.status.success() {
        return Err(format!(
            "ps exited with {}, so this machine's load is unread.",
            output.status
        ));
    }
    Ok(parse_table(&String::from_utf8_lossy(&output.stdout)))
}

#[cfg(not(target_os = "macos"))]
fn process_table() -> Result<Table, String> {
    Err(NOT_MACOS.to_string())
}

/// `ps` output as rows, keeping count of the lines that were not rows.
fn parse_table(text: &str) -> Table {
    let mut rows = Vec::new();
    let mut unreadable = 0;
    for line in text.lines() {
        if line.trim().is_empty() {
            continue;
        }
        match parse_row(line) {
            Some(row) => rows.push(row),
            None => unreadable += 1,
        }
    }
    Table { rows, unreadable }
}

/// One line of `pid ppid pcpu rss`, or nothing when any field of it is not readable.
///
/// All four or none. A row whose CPU field is unreadable is a process whose CPU is
/// unknown, and defaulting it to zero would put a silent zero into a sum that is read as
/// a measurement.
fn parse_row(line: &str) -> Option<Row> {
    let mut fields = line.split_whitespace();
    let pid = fields.next()?.parse().ok()?;
    let ppid = fields.next()?.parse().ok()?;
    let cpu = fields.next()?.parse().ok()?;
    let resident_kib = fields.next()?.parse().ok()?;
    Some(Row {
        pid,
        ppid,
        cpu,
        resident_kib,
    })
}

/// Every pid descended from `root`, which is every process Tervin started.
///
/// `root` itself is not in the answer: this window is not a process Tervin started.
///
/// Breadth-first over the parent links rather than an ancestor walk per pid, because an
/// ancestor walk needs a guard against a cycle and this cannot loop: a pid is queued only
/// on the step that first inserts it.
fn descendants(table: &Table, roots: &[u32]) -> HashSet<u32> {
    let mut found = HashSet::new();
    let mut frontier = roots.to_vec();
    while let Some(parent) = frontier.pop() {
        for row in table.rows.iter().filter(|row| row.ppid == parent) {
            if found.insert(row.pid) {
                frontier.push(row.pid);
            }
        }
    }
    // A machine where something has been reparented to this pid after it exited cannot
    // happen — this process is the one asking — but the root is removed rather than
    // assumed absent, because the set is the claim.
    found.retain(|pid| !roots.contains(pid));
    found
}

// ============================================================ the machine itself

/// How many logical processors the sums above are a share of.
fn cores() -> Result<f32, String> {
    std::thread::available_parallelism()
        .map(|count| count.get() as f32)
        .map_err(|e| {
            format!("this machine's processor count could not be read ({e}), so a share of it cannot be worked out.")
        })
}

/// Bytes in use, and bytes there are.
struct Memory {
    used: u64,
    total: u64,
}

#[cfg(target_os = "macos")]
fn memory() -> Result<Memory, String> {
    let total = memory_total()?;
    let output = Command::new("/usr/bin/vm_stat").output().map_err(|e| {
        format!("vm_stat could not be run ({e}), so this machine's memory is unread.")
    })?;
    if !output.status.success() {
        return Err(format!(
            "vm_stat exited with {}, so this machine's memory is unread.",
            output.status
        ));
    }
    let used = parse_vm_stat(&String::from_utf8_lossy(&output.stdout)).ok_or_else(|| {
        "vm_stat answered in a shape Tervin does not recognise, so this machine's memory is \
         unread."
            .to_string()
    })?;
    Ok(Memory { used, total })
}

#[cfg(not(target_os = "macos"))]
fn memory() -> Result<Memory, String> {
    Err(NOT_MACOS.to_string())
}

/// This machine's physical RAM, in bytes.
///
/// Read once and kept. The figure cannot change while the process runs, and this is on a
/// timer: a `sysctl` per reading would be a fork for an answer that is already known.
#[cfg(target_os = "macos")]
pub(crate) fn memory_total() -> Result<u64, String> {
    static TOTAL: OnceLock<Result<u64, String>> = OnceLock::new();
    TOTAL
        .get_or_init(|| {
            let output = Command::new("/usr/sbin/sysctl")
                .args(["-n", "hw.memsize"])
                .output()
                .map_err(|e| {
                    format!("sysctl could not be run ({e}), so this machine's memory is unread.")
                })?;
            if !output.status.success() {
                return Err(format!(
                    "sysctl exited with {}, so this machine's memory is unread.",
                    output.status
                ));
            }
            String::from_utf8_lossy(&output.stdout)
                .trim()
                .parse()
                .map_err(|e| {
                    format!("sysctl did not answer hw.memsize as a number ({e}), so this machine's memory is unread.")
                })
        })
        .clone()
}

/// Bytes in use, out of `vm_stat`'s counters.
///
/// Active, wired and compressor-occupied, which is the sum Activity Monitor draws as
/// "Memory Used". Inactive and speculative pages are left out: macOS hands them back on
/// demand, and a figure that counted them would say this machine is nearly full at rest.
fn parse_vm_stat(text: &str) -> Option<u64> {
    let mut lines = text.lines();
    let page = lines
        .next()?
        .split("page size of ")
        .nth(1)?
        .split_whitespace()
        .next()?
        .parse::<u64>()
        .ok()?;

    let mut active = None;
    let mut wired = None;
    let mut compressor = None;
    for line in lines {
        let Some((name, value)) = line.split_once(':') else {
            continue;
        };
        // `vm_stat` ends each count with a full stop, and the quoted counter names in the
        // middle of its output have colons of their own that this simply does not match.
        let Ok(pages) = value.trim().trim_end_matches('.').parse::<u64>() else {
            continue;
        };
        match name.trim() {
            "Pages active" => active = Some(pages),
            "Pages wired down" => wired = Some(pages),
            "Pages occupied by compressor" => compressor = Some(pages),
            _ => {}
        }
    }

    // All three or none: a missing counter defaulted to zero would report a machine with
    // more free memory than it has, which is the direction that reads as working.
    Some((active? + wired? + compressor?).saturating_mul(page))
}

#[cfg(test)]
mod tests {
    //! Against this machine, because there is no other honest way to test a reading of
    //! it: a fabricated process table would test the arithmetic and say nothing about
    //! whether `ps` answers in the shape this module reads.
    //!
    //! Two tests spawn real children and wait for `ps` to see them. They return early
    //! rather than failing where the platform has no reading at all, which is every
    //! platform but macOS.

    use super::*;
    use std::process::{Child, Stdio};
    use std::time::{Duration, Instant};

    /// Whether this machine has a reading at all.
    fn readable() -> bool {
        process_table().is_ok()
    }

    /// A real child that does nothing but stay alive, and a real grandchild under it.
    ///
    /// `sleep` on its own would be exec'd by the shell in place of the shell itself, so
    /// the interesting case — a process Tervin did not start directly — would not exist.
    /// Backgrounding it and waiting keeps the shell in the middle.
    fn child_with_a_child_of_its_own() -> std::io::Result<Child> {
        Command::new("/bin/sh")
            .args(["-c", "/bin/sleep 30 & wait"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
    }

    /// Poll the real process table until `want` is true of it, or give up.
    fn until(want: impl Fn(&Table) -> bool) -> Option<Table> {
        // Long enough for a fork and an exec on a loaded machine, short enough that a
        // wrong claim fails the suite rather than stalling it.
        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if let Ok(table) = process_table() {
                if want(&table) {
                    return Some(table);
                }
            }
            if Instant::now() >= deadline {
                return None;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn the_machine_figure_is_a_percentage_of_this_machine_rather_than_a_sum_of_processes() {
        if !readable() {
            return;
        }
        let load = read(&[std::process::id()], None);
        let Reading::Observed { percent, .. } = load.cpu else {
            panic!("this machine refused a CPU reading it can give");
        };
        assert!(
            (0.0..=100.0).contains(&percent),
            "a sum of per-process figures escaped as the machine's own: {percent}"
        );
        let Reading::Observed { percent, .. } = load.memory else {
            panic!("this machine refused a memory reading it can give");
        };
        assert!(
            (0.0..=100.0).contains(&percent),
            "the memory figure is not a percentage of this machine: {percent}"
        );
        // A machine running this test has something resident. Zero would mean `vm_stat`
        // was parsed into nothing and the reading reported it as an observation.
        assert!(percent > 0.0, "this machine claims to be using no memory");
    }

    #[test]
    fn a_process_tervin_started_and_its_own_child_are_both_attributed_to_tervin() {
        if !readable() {
            return;
        }
        let mut child = match child_with_a_child_of_its_own() {
            Ok(child) => child,
            // No shell to spawn is a machine this test cannot make a claim about.
            Err(_) => return,
        };
        let me = std::process::id();
        let table = until(|table| {
            let ours = descendants(table, &[me]);
            // Two: the shell Tervin started, and the `sleep` the shell started. The
            // second is the claim — Tervin never asked for it and is answerable for it.
            ours.contains(&child.id()) && ours.len() >= 2
        });
        let found = table.map(|table| descendants(&table, &[me]));
        let _ = child.kill();
        let _ = child.wait();

        let found = found.unwrap_or_else(|| {
            panic!(
                "a process this test started, or the one it started in turn, was never attributed"
            )
        });
        assert!(
            !found.contains(&me),
            "the window counted itself among the processes it started"
        );
    }

    #[test]
    fn a_running_partner_is_counted_as_a_tervin_descendant() {
        if !readable() {
            return;
        }
        // `partner.rs` puts `stack-partner` in a process group of its own so Stop can end
        // the agent under it; a new group must not take it out of Tervin's share.
        use std::os::unix::process::CommandExt;
        let Ok(mut child) = Command::new("/bin/sh")
            .args(["-c", "/bin/sleep 30 & wait"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
        else {
            return;
        };
        let me = std::process::id();
        let table = until(|table| {
            let ours = descendants(table, &[me]);
            ours.contains(&child.id()) && ours.len() >= 2
        });
        let _ = child.kill();
        let _ = child.wait();
        assert!(
            table.is_some(),
            "a partner in its own process group, or the agent under it, was never attributed"
        );
    }

    #[test]
    fn no_agent_running_draws_no_share_rather_than_zero() {
        if !readable() {
            return;
        }
        // A pid nothing is descended from, which is the state of a window with no pane
        // open and no agent running.
        let orphan = u32::MAX;
        let load = read(&[orphan], None);
        let Reading::Observed { share, .. } = load.cpu else {
            panic!("this machine refused a CPU reading it can give");
        };
        assert!(
            share.is_none(),
            "a share was reported for a process with no descendants: {share:?}"
        );
        let Reading::Observed { share, .. } = load.memory else {
            panic!("this machine refused a memory reading it can give");
        };
        assert!(
            share.is_none(),
            "a memory share was reported for a process with no descendants: {share:?}"
        );
    }

    #[test]
    fn a_share_that_could_not_enumerate_descendants_is_drawn_as_a_floor() {
        if !readable() {
            return;
        }
        let mut child = match child_with_a_child_of_its_own() {
            Ok(child) => child,
            Err(_) => return,
        };
        let me = std::process::id();
        let seen = until(|table| descendants(table, &[me]).contains(&child.id()));
        let outcome = seen.map(|table| {
            // The real table, with one line of it made unreadable. That is the condition
            // the floor exists for, and a machine cannot be asked to produce it: what it
            // stands for is a process that `ps` printed and this module could not read,
            // which may have been one of Tervin's own.
            let damaged = Table {
                rows: table.rows.clone(),
                unreadable: 1,
            };
            (
                reading_from(&table, &[me], None),
                reading_from(&damaged, &[me], None),
                reading_from(&table, &[me], Some(PANES_UNDER_A_SUPERVISOR)),
            )
        });
        let _ = child.kill();
        let _ = child.wait();

        let Some((whole, damaged, supervised)) = outcome else {
            panic!("a process this test started was never attributed");
        };

        let Reading::Observed {
            share: Some(share), ..
        } = whole.cpu
        else {
            panic!("a reading of a table with this process's own children in it reported no share");
        };
        assert!(
            share.floor.is_none(),
            "a table that was read in full was reported as a floor: {:?}",
            share.floor
        );

        let Reading::Observed {
            share: Some(share), ..
        } = damaged.cpu
        else {
            panic!("a damaged table reported no share at all");
        };
        let floor = share.floor.unwrap_or_else(|| {
            panic!("a row that could not be read did not make the share a floor")
        });
        assert!(
            floor.contains("could not be read"),
            "the floor does not say what was missed: {floor}"
        );

        // The other way a walk comes up short, and the one that happens in production:
        // panes held by a daemon are not this window's children at all.
        let Reading::Observed {
            share: Some(share), ..
        } = supervised.memory
        else {
            panic!("a supervised reading reported no share at all");
        };
        assert_eq!(share.floor.as_deref(), Some(PANES_UNDER_A_SUPERVISOR));
    }

    #[test]
    fn a_platform_that_cannot_be_read_refuses_both_figures_rather_than_reporting_one() {
        // The shape of the refusal, asserted wherever it can be: a reading that lost the
        // process table must not go on to say "no share", because that is the claim that
        // nothing Tervin started is running, and nothing observed it.
        if readable() {
            return;
        }
        let load = read(&[std::process::id()], None);
        assert!(matches!(load.cpu, Reading::Refused { .. }));
        assert!(matches!(load.memory, Reading::Refused { .. }));
    }

    #[test]
    fn vm_stat_is_read_as_used_memory_rather_than_as_everything_it_counts() {
        // Its real output, with the counters this module does not read left in: a parser
        // that summed every line would answer several times the machine's size.
        let text = "Mach Virtual Memory Statistics: (page size of 16384 bytes)\n\
                    Pages free:                                   152542.\n\
                    Pages active:                                      2.\n\
                    Pages inactive:                               696995.\n\
                    Pages speculative:                              2523.\n\
                    Pages wired down:                                  3.\n\
                    \"Translation faults\":                     1118879181.\n\
                    Pages occupied by compressor:                      5.\n";
        assert_eq!(parse_vm_stat(text), Some(10 * 16384));
    }

    #[test]
    fn a_row_missing_a_field_is_counted_as_unread_rather_than_read_as_a_zero() {
        let table =
            parse_table("  1     0   0.6  21344\n  2     1   nonsense\n\n  3  1  0.0  10\n");
        assert_eq!(table.rows.len(), 2);
        assert_eq!(table.unreadable, 1);
        assert_eq!(
            table.rows[0],
            Row {
                pid: 1,
                ppid: 0,
                cpu: 0.6,
                resident_kib: 21344
            }
        );
    }
}
