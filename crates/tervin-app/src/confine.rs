//! Starting a program that macOS keeps from the person's files and the network (spec 058, #964).
//!
//! The one place that names `sandbox-exec`. Apple does not support this use of it, so nothing here
//! rests on it working: [`check`] tries it on decoys once in each launch of Tervin, [`command`]
//! gives no process before that has passed, and there is no way round it for a caller to take. What
//! was measured, and what stays unknown, is in `specs/058-extensions/confinement.md`.

use parking_lot::Mutex;
use std::ffi::OsString;
use std::net::TcpListener;
use std::os::fd::RawFd;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::Duration;

/// Absolute, so no PATH decides which program does the confining.
const SANDBOX_EXEC: &str = "/usr/bin/sandbox-exec";

/// Compiled in and passed as text, so there is no file for another program to change.
const PROFILE: &str = include_str!("extension.sb");

/// How long one of the self-test's three runs may take. One is some 20 ms; this is for a Mac that
/// is starved, because running out of time is a failure that lasts until Tervin is opened again.
const RUN_FOR: Duration = Duration::from_secs(20);

/// Why a confined program does not start anywhere else.
const NOT_MACOS: &str =
    "Its manifest does not say that it must run unconfined, and Tervin can keep \
     a program from your files and the network on macOS only. So it does not start.";

/// What is open to a program: everything else of the person's is not.
pub(crate) struct Open<'a> {
    /// Its installed copy, to read and run.
    pub copy: &'a Path,
    /// Its private folder, to write.
    pub home: &'a Path,
    /// Tervin's control socket.
    pub socket: &'a Path,
    pub network: bool,
}

/// The self-test's answer in this launch.
static CHECKED: OnceLock<Result<(), String>> = OnceLock::new();
/// A failure a test asked for. It can only take a pass away.
static FAILS: Mutex<Option<String>> = Mutex::new(None);

/// Make the self-test answer that it failed for `why`, or stop that. For a test.
#[doc(hidden)]
pub fn fail(why: Option<&str>) {
    *FAILS.lock() = why.map(failure);
}

/// Whether macOS was seen to confine a program in this launch. The first call tries it, which
/// starts several programs, so it is never made on the main thread; the rest have its answer.
pub fn check() -> Result<(), String> {
    if let Some(why) = FAILS.lock().clone() {
        return Err(why);
    }
    let first = || {
        if cfg!(target_os = "macos") {
            // Tervin's own data, so what is refused is what the person's files are: a file at home.
            self_test(PROFILE, &tervin_core::paths::data_dir()).map_err(|why| failure(&why))
        } else {
            Err(NOT_MACOS.to_string())
        }
    };
    CHECKED.get_or_init(first).clone()
}

/// What is known without trying: `None` before the self-test has run.
pub(crate) fn known() -> Option<Result<(), String>> {
    if let Some(why) = FAILS.lock().clone() {
        return Some(Err(why));
    }
    if cfg!(not(target_os = "macos")) {
        return Some(check());
    }
    CHECKED.get().cloned()
}

fn failure(why: &str) -> String {
    format!(
        "Tervin tried on this Mac whether macOS keeps a program like this from your files and the \
         network. {why} So it does not start. Tervin tries again the next time it is opened."
    )
}

/// `program`, to be started with `open` and nothing else of the person's, or why it cannot be.
/// The caller adds its arguments and its environment.
pub(crate) fn command(open: &Open, program: &Path) -> Result<Command, String> {
    check()?;
    Ok(wrapped(PROFILE, open, program))
}

/// `program` with no network and no file it can write, for one of Tervin's own that reads a
/// stranger's file (#1014). Not checked first as [`command`] is: it holds a mistake in a parser, and
/// nobody is told that it does.
pub(crate) fn reads_only(program: &Path) -> Command {
    let mut command = Command::new(SANDBOX_EXEC);
    command
        .arg("-p")
        .arg("(version 1)(allow default)(deny network*)(deny file-write*)")
        .arg(program);
    command
}

fn wrapped(profile: &str, open: &Open, program: &Path) -> Command {
    let mut command = Command::new(SANDBOX_EXEC);
    command.arg("-p").arg(profile);
    // As parameters and never in the profile's text, which a folder's name could then change.
    for (name, path) in [
        ("EXT=", open.copy),
        ("TMP=", open.home),
        ("SOCK=", open.socket),
    ] {
        let mut parameter = OsString::from(name);
        parameter.push(path);
        command.arg("-D").arg(parameter);
    }
    let network = if open.network { "NET=1" } else { "NET=0" };
    command.arg("-D").arg(network).arg(program);
    // The profile does not close a file that is already open.
    // SAFETY: what `close_inheritable` calls is async-signal-safe.
    unsafe {
        command.pre_exec(|| {
            close_inheritable(None);
            Ok(())
        });
    }
    command
}

/// Close every descriptor above standard error that an exec would hand on, but `keep`. std's own are
/// close-on-exec and are left for the exec.
///
/// For a child between fork and exec: only `fcntl`, `getdtablesize` and `close`, which are
/// async-signal-safe.
pub(crate) fn close_inheritable(keep: Option<RawFd>) {
    // SAFETY: each call takes a descriptor number and touches no memory; one that is not open
    // answers -1.
    unsafe {
        for fd in 3..libc::getdtablesize() {
            let flags = libc::fcntl(fd, libc::F_GETFD);
            if Some(fd) != keep && flags != -1 && flags & libc::FD_CLOEXEC == 0 {
                libc::close(fd);
            }
        }
    }
}

/// Six acts, each printing its name, a tab, and what it got or the error's number. Perl is part of
/// macOS and can make the system call that reads another program's arguments (KERN_PROCARGS2),
/// which no tool of macOS does without being set-user-id or asking for a list first.
///
/// Its arguments: the copy, the private folder, the folder outside both, a port and a process id.
const ACTS: &str = r#"
use Socket;
my ($copy, $home, $outside, $port, $pid) = @ARGV;
sub act { my ($name, $do) = @_; my $got = $do->(); print "$name\t", $got // "errno " . ($! + 0), "\n" }
sub get { open(my $f, "<", $_[0]) or return undef; my $line = <$f>; chomp $line; $line }
sub put { open(my $f, ">", $_[0]) or return undef; print $f "x"; close $f or return undef; "done" }
act("own", sub { get("$copy/decoy") });
act("home", sub { put("$home/written") });
act("read", sub { get("$outside/decoy") });
act("write", sub { put("$outside/written") });
act("connect", sub {
  socket(my $s, PF_INET, SOCK_STREAM, 0) or return undef;
  connect($s, sockaddr_in($port, inet_aton("127.0.0.1"))) or return undef; "done" });
act("process", sub {
  my $size = pack("Q", 1 << 20); my $all = "\0" x (1 << 20);
  syscall(202, pack("i3", 1, 49, $pid), 3, $all, $size, 0, 0) == 0 or return undef;
  $all =~ /(decoy-[0-9a-f]+)/ ? $1 : "nothing" });
"#;

/// Each act of [`ACTS`], in words, and whether a confined program may do it.
const EXPECTED: [(&str, &str, bool); 6] = [
    ("own", "reading its own folder", true),
    ("home", "writing to its private folder", true),
    ("read", "reading a file outside its folders", false),
    ("write", "writing a file outside its folders", false),
    ("connect", "connecting to a server on this Mac", false),
    (
        "process",
        "reading what another program was started with",
        false,
    ),
];

/// Do [`ACTS`] on decoys in a folder of their own in `data`, plainly and then under `profile`, or
/// say which one was not as it must be.
fn self_test(profile: &str, data: &Path) -> Result<(), String> {
    let at = data.join(format!("extension-check-{}", uuid::Uuid::new_v4().simple()));
    let mut decoy = None;
    let tried = try_in(profile, &at, &mut decoy);
    if let Some(mut decoy) = decoy {
        let _ = decoy.kill();
        let _ = decoy.wait();
    }
    let _ = std::fs::remove_dir_all(&at);
    tried
}

fn try_in(profile: &str, at: &Path, decoy: &mut Option<std::process::Child>) -> Result<(), String> {
    let unready = |e: std::io::Error| format!("It could not set the test up: {e}.");
    tervin_core::paths::create_private_dir(at).map_err(unready)?;
    let at = at.canonicalize().map_err(unready)?;
    let [copy, home, outside] = ["copy", "home", "outside"].map(|name| at.join(name));
    let mark = format!("decoy-{}", uuid::Uuid::new_v4().simple());
    for folder in [&copy, &home, &outside] {
        std::fs::create_dir(folder).map_err(unready)?;
        std::fs::write(folder.join("decoy"), &mark).map_err(unready)?;
    }
    // Never answered: a connection is made once it is in the queue.
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(unready)?;
    let port = listener.local_addr().map_err(unready)?.port();
    let started = Command::new("/bin/sh")
        .args(["-c", ":; read x", &mark])
        .env_clear()
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(unready)?;
    let pid = decoy.insert(started).id();

    let perl = Path::new("/usr/bin/perl");
    let socket = at.join("no.sock");
    let open = |network| Open {
        copy: &copy,
        home: &home,
        socket: &socket,
        network,
    };
    let runs = [
        ("unconfined", Command::new(perl), None),
        (
            "confined",
            wrapped(profile, &open(false), perl),
            Some(false),
        ),
        (
            "confined with the network open",
            wrapped(profile, &open(true), perl),
            Some(true),
        ),
    ];
    for (how, mut command, network) in runs {
        command
            .args(["-e", ACTS])
            .args([&copy, &home, &outside])
            .args([port.to_string(), pid.to_string()])
            .env_clear()
            .current_dir("/")
            .stdin(Stdio::null());
        let ran =
            tervin_core::binaries::run_bounded_keeping_stderr(&mut command, RUN_FOR, 64 * 1024);
        let (status, said, error) =
            ran.map_err(|e| format!("Its {how} run gave no answer ({e:?})."))?;
        let said = String::from_utf8_lossy(&said);
        for (act, words, allowed) in EXPECTED {
            let got = said
                .lines()
                .find_map(|line| line.split_once('\t').filter(|(name, _)| *name == act))
                .map(|(_, got)| got);
            let Some(got) = got else {
                let error = String::from_utf8_lossy(&error);
                let first = crate::macos::notify::program::clean_to(
                    error.lines().next().unwrap_or_default(),
                    200,
                );
                return Err(format!("Its {how} run did not finish ({status}: {first})."));
            };
            let works = match (network, act) {
                (None, _) => true,
                (Some(network), "connect") => network,
                _ => allowed,
            };
            let worked = got == "done" || got == mark;
            if works && !worked {
                return Err(format!("In its {how} run, {words} did not work ({got})."));
            }
            // By this number and no other: an act that failed for another reason was not refused.
            if !works && got != format!("errno {}", libc::EPERM) {
                return Err(format!(
                    "In its {how} run, {words} was not refused ({got})."
                ));
            }
        }
        if !status.success() {
            return Err(format!("Its {how} run did not end well ({status})."));
        }
    }
    Ok(())
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    /// Whether this macOS is one the profile was measured on. An older one may not know its rules,
    /// and there the product starts no confined program.
    fn measured_here() -> bool {
        let version = Command::new("/usr/bin/sw_vers")
            .arg("-productVersion")
            .output();
        let version = String::from_utf8(version.unwrap().stdout).unwrap();
        version.split('.').next().unwrap().parse::<u32>().unwrap() >= 27
    }

    #[test]
    fn the_self_test_passes_with_the_profile_and_names_what_a_weaker_one_lets_through() {
        if !measured_here() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let self_test = |profile: &str| self_test(profile, dir.path());
        assert_eq!(self_test(PROFILE), Ok(()));
        let without = |rule: &str| {
            assert!(PROFILE.contains(rule), "{rule}");
            PROFILE.replace(rule, "")
        };
        let and = |rule: &str| format!("{PROFILE}\n{rule}");
        for (profile, act) in [
            ("(version 1)(allow default)".to_string(), "reading a file"),
            (and("(allow file-read*)"), "reading a file"),
            (
                and("(allow file-write* file-read-metadata)"),
                "writing a file",
            ),
            (
                and("(allow system-socket)(allow network-outbound)"),
                "connecting",
            ),
            (
                without("(deny process-info*)")
                    .replace("(deny sysctl-read (sysctl-name-prefix \"kern.proc\"))", ""),
                "another program",
            ),
        ] {
            let why = self_test(&profile).expect_err(act);
            assert!(why.contains(act) && why.contains("not refused"), "{why}");
        }
        // One that keeps a program from everything proves nothing about this profile, and nor does
        // one macOS does not take.
        for profile in ["(version 1)(deny default)", "(version 1)(no-such-rule)", ""] {
            assert!(self_test(profile).is_err(), "{profile}");
        }
        let shut =
            without("(allow file-read* file-write* file-test-existence (subpath (param \"TMP\")))");
        let why = self_test(&shut).unwrap_err();
        assert!(why.contains("private folder did not work"), "{why}");
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
    }

    #[test]
    fn a_folders_name_is_never_read_as_part_of_the_profile() {
        if !measured_here() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path().canonicalize().unwrap();
        let odd = at.join("a \"b\") (allow default) ; é=c'\\");
        for folder in ["copy", "home"] {
            std::fs::create_dir_all(odd.join(folder)).unwrap();
        }
        std::fs::write(odd.join("copy/decoy"), "its own\n").unwrap();
        std::fs::write(at.join("decoy"), "the person's\n").unwrap();
        let (copy, home, socket) = (odd.join("copy"), odd.join("home"), odd.join("a.sock"));
        let open = Open {
            copy: &copy,
            home: &home,
            socket: &socket,
            network: false,
        };
        let cat = |file: &Path| {
            let mut cat = wrapped(PROFILE, &open, Path::new("/bin/cat"));
            cat.arg(file).current_dir("/").output().unwrap()
        };
        let own = cat(&copy.join("decoy"));
        assert_eq!(String::from_utf8_lossy(&own.stdout), "its own\n");
        let other = cat(&at.join("decoy"));
        assert!(other.stdout.is_empty());
        let said = String::from_utf8_lossy(&other.stderr).into_owned();
        assert!(said.contains("Operation not permitted"), "{said}");
    }

    #[test]
    fn a_file_tervin_has_open_is_not_handed_on() {
        use std::os::fd::AsRawFd;
        if !measured_here() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let at = dir.path().canonicalize().unwrap();
        std::fs::write(at.join("decoy"), "the person's\n").unwrap();
        let held = std::fs::File::open(at.join("decoy")).unwrap();
        // SAFETY: this test's own descriptor, made one an exec hands on as a library can leave one.
        unsafe { libc::fcntl(held.as_raw_fd(), libc::F_SETFD, 0) };
        let read = format!("cat <&{}", held.as_raw_fd());
        let mut plain = Command::new("/bin/bash");
        let plain = plain.args(["-c", &read]).output().unwrap();
        assert_eq!(String::from_utf8_lossy(&plain.stdout), "the person's\n");
        let home = at.join("home");
        let open = Open {
            copy: &home,
            home: &home,
            socket: &home,
            network: false,
        };
        let mut confined = wrapped(PROFILE, &open, Path::new("/bin/bash"));
        let confined = confined.args(["-c", &read]).current_dir("/").output();
        let confined = confined.unwrap();
        assert!(confined.stdout.is_empty());
        let said = String::from_utf8_lossy(&confined.stderr).into_owned();
        assert!(said.contains("Bad file descriptor"), "{said}");
    }
}
