//! Files, Git and text on a host, read only (spec 057, slice 2).
//!
//! The seven scripts here are everything Tervin reads there with, and the person is shown all of
//! them before the first. Each goes on standard input to `'sh' '-s'`, on a kept shell's kind of
//! connection ([`super::shell::ssh`]), six of them once per press and the seventh for each line
//! Tervin is asked to type there ([`super::line`]). What is not constant is one quoted word in
//! an assignment above the script ([`script`]). They write nothing there.
//!
//! What comes back is that machine's report. It is handed to the window, or for the seventh to
//! Tervin Rules, and kept nowhere here: no store, no index, no embedder and no agent is given it. A path in it is text about the host, and
//! nothing on this Mac is opened by it.

use std::collections::BTreeMap;
use std::sync::mpsc;
use std::time::Instant;

use block_engine::Store;
use git_service::{FileDiff, RepoStatus};
use tervin_core::Timestamp;

use super::shell::{kept, quoted, unreached, way, Busy};
use super::*;

/// One read, as the window asks for it. A `path` is relative to the shell's folder, and a diff's to
/// the top of the repository that folder is in, which is how Git there names it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Ask {
    Folder {
        path: String,
    },
    File {
        path: String,
    },
    Status,
    /// What is staged against the last commit, or the file there against what is staged.
    Diff {
        path: String,
        from: Option<String>,
        staged: bool,
    },
    Text {
        words: String,
    },
    Names {
        words: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Entry {
    pub name: String,
    pub is_dir: bool,
    pub symlink: bool,
    /// Whether it can be asked for: not a socket or a device, and its name is text.
    pub opens: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Hit {
    pub path: String,
    pub opens: bool,
    /// Of a line in the file. A file found by its name has neither.
    pub line: Option<u32>,
    pub text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Found {
    Folder {
        entries: Vec<Entry>,
    },
    File {
        text: String,
    },
    Status {
        status: RepoStatus,
        /// The shell's folder, from the top of the repository, as Git writes it: `web/`, or empty.
        prefix: String,
    },
    Diff {
        files: Vec<FileDiff>,
    },
    Hits {
        hits: Vec<Hit>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Answer {
    pub found: Found,
    /// What is missing from it and why, a sentence each.
    pub notes: Vec<String>,
    /// This machine's clock when the answer was whole.
    pub at: Timestamp,
}

/// One of the scripts, as the sheet names it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Reads {
    pub what: String,
    pub script: String,
}

/// Everything a read of one kept shell's folder can send, shown before the first.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadSheet {
    pub session: String,
    pub alias: String,
    pub folder: String,
    /// What `ssh` resolves the alias to.
    pub resolved: String,
    /// The fingerprints this machine holds for the host, one line each.
    pub host_keys: Vec<String>,
    pub command_line: String,
    pub options: String,
    /// What every script starts with.
    pub start: String,
    pub reads: Vec<Reads>,
    /// What crosses, a sentence each.
    pub crosses: Vec<String>,
}

/// The most of one answer that is read. A listing, a status or a diff somebody reads is far
/// smaller, and a file this long is past what a column shows well.
const MOST: usize = 1024 * 1024;

/// The same for file names, which are looked through here and mostly dropped: 4 MiB is a hundred
/// thousand of them.
const MOST_NAMES: usize = 4 * 1024 * 1024;

/// What may surround the most of an answer: the two marked lines, and what an account's shell
/// startup printed before them.
const AROUND: usize = 64 * 1024;

/// How long one read may take, this Mac's own look at the ssh config, the sign-in and a search of a
/// large tree included.
const LIMIT: Duration = Duration::from_secs(60);

/// Rows of a folder or a status, and lines of a file or a diff: each is an element in the window.
/// The first is also in [`FOLDER`], so that a host need not list a million names to be cut off.
const ROWS: usize = 2000;
const LINES: usize = 10_000;
const HITS: usize = 500;

/// How much of a matching line is shown: a minified file is one line.
const HIT_TEXT: usize = 300;

/// Longer than any path a system opens (4096), and than any words somebody searches for.
const WORD: usize = 4096;

/// Which sheet was agreed to, for each shell, since Tervin started, and a name for that yes. A
/// window sends the name with each read, so that what one window agrees to later does not change
/// which machine a row another window still shows is read from.
static AGREED: parking_lot::Mutex<BTreeMap<String, (String, ReadSheet)>> =
    parking_lot::Mutex::new(BTreeMap::new());

/// What every script starts with. `g` is Git with what could start a program, ask a question,
/// fetch or write turned off: `diff` writes the index whatever `GIT_OPTIONAL_LOCKS` says, unless
/// `diff.autoRefreshIndex` is off. An empty `core.fsmonitor` is off to every Git; `false` was the
/// name of a program to those before 2.36. `GIT_TRACE2*` as 0 stops the log files a person's Git
/// configuration can name.
///
/// `need_git` refuses a Git older than 2.15, which knows no `GIT_OPTIONAL_LOCKS`. `one_index`
/// refuses a split index, whose shared half Git touches at each read, with no way to ask it not to.
/// `run` ends the answer: what a program complained of while it succeeded, such as a file it could
/// not open, makes the answer a part of one.
///
/// It opens the group [`FINISH`] closes, so that half of a script runs nothing.
const START: &str = r#"{
export LC_ALL=C GIT_OPTIONAL_LOCKS=0 GIT_TERMINAL_PROMPT=0 GIT_ALLOW_PROTOCOL= GIT_LITERAL_PATHSPECS=1
export GIT_TRACE=0 GIT_TRACE2=0 GIT_TRACE2_EVENT=0 GIT_TRACE2_PERF=0
g() {
  git --no-pager -c core.fsmonitor= -c core.hooksPath=/dev/null -c diff.autoRefreshIndex=false \
    -c submodule.recurse=false -c grep.column=false -c grep.fullName=false "$@"
}
end() { printf '\n%s %s\n' "$mark" "$1"; exit; }
need_git() {
  command -v git >/dev/null 2>&1 || end 'no git'
  case $(g version) in
    'git version '[01].*|'git version 2.'[0-9]|'git version 2.'[0-9].*) end 'old git' ;;
    'git version 2.1'[0-4]|'git version 2.1'[0-4].*) end 'old git' ;;
  esac
}
one_index() {
  dir=$(g rev-parse --absolute-git-dir) || end 'no repository'
  for half in "$dir"/sharedindex.*; do [ ! -e "$half" ] || end 'split index'; done
}
run() {
  most=$1; shift
  { told=$("$@" 2>&1 >&3); code=$?; } 3>&1
  [ -z "$told" ] || printf '%s\n' "$told" >&2
  [ "$code" -le "$most" ] || end failed
  [ -z "$told" ] || end part
  end done
}
printf '\n%s begin\n' "$mark"
"#;

/// Closes the group. With no standard input, or a program there would read the rest of the script.
const FINISH: &str = "} </dev/null\n";

const FOLDER: &str = r#"[ -d "$folder/$path" ] || end 'no folder'
cd "$folder/$path" && [ -r . ] || end 'not readable'
count=0
for name in * .*; do
  case $name in .|..) continue ;; esac
  link=-
  if [ -L "./$name" ]; then link=l; elif [ ! -e "./$name" ]; then continue; fi
  if [ -d "./$name" ]; then kind=d; elif [ -f "./$name" ]; then kind=f; else kind=o; fi
  count=$((count + 1))
  [ "$count" -gt 2000 ] && end more
  printf '%s%s%s\0' "$kind" "$link" "$name"
done
end done
"#;

const FILE: &str = r#"file=$folder/$path
[ -e "$file" ] || end 'no file'
[ -f "$file" ] || end 'not a file'
[ -r "$file" ] || end 'not readable'
cat "$file" || end failed
end done
"#;

const STATUS: &str = r#"cd "$folder" || end 'no folder'
need_git
top=$(g rev-parse --show-toplevel) || end 'no repository'
one_index
prefix=$(g rev-parse --show-prefix)
going=
for name in rebase-merge rebase-apply MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD BISECT_LOG; do
  if [ -e "$dir/$name" ]; then going=$name; break; fi
done
printf '%s\0%s\0%s\0' "$top" "$prefix" "$going"
run 0 g status --porcelain=v2 --branch --untracked-files=normal --ignore-submodules=dirty -z
"#;

/// `--submodule=short`, because the longer forms start a second `git diff` in the submodule without
/// the options that keep its programs off. `--ours` is for a file in a conflict and says nothing of
/// any other: a plain `git diff` answers with a combined diff there.
const DIFF: &str = r#"cd "$folder" || end 'no folder'
need_git
top=$(g rev-parse --show-toplevel) || end 'no repository'
cd "$top" || end 'no repository'
one_index
g diff "$side" --submodule=short --no-color --no-ext-diff --no-textconv --src-prefix=a/ --dst-prefix=b/ --full-index \
  --unified=3 --ignore-submodules=dirty --find-renames -- "$path" "$from" || end failed
end done
"#;

const TEXT: &str = r#"cd "$folder" || end 'no folder'
need_git
if g rev-parse --is-inside-work-tree >/dev/null 2>&1; then one_index; where=--untracked
else where='--no-index --exclude-standard'; fi
run 1 g grep $where --no-color -z -n -I -i -F -e "$words"
"#;

const NAMES: &str = r#"cd "$folder" || end 'no folder'
if command -v git >/dev/null 2>&1 && need_git && g rev-parse --is-inside-work-tree >/dev/null 2>&1
then one_index; run 0 g ls-files -z --cached --others --exclude-standard
else run 0 find . -name .git -prune -o -type f -print0
fi
"#;

/// Whether the shell itself has the terminal, and the rules files from its folder up. A program in
/// front, a `sudo` shell among them, would read the line as another account or not at all. What
/// cannot be looked at is said and never passed over: a rule in it may deny the line.
const RULES: &str = r#"cd "$folder" || end 'no folder'
front=$(ps -o tpgid= -p "$shell" | tr -d ' ')
[ "$front" = "$shell" ] || end 'not in front'
dir=$folder
while :; do
  here=${dir%/}/.tervin
  [ ! -e "${dir%/}/.git" ] || printf 'root\0%s\0' "$dir"
  if [ -e "$here" ] || [ -L "$here" ]; then
    { [ -d "$here" ] && [ -x "$here" ]; } || end 'not readable'
    rules=$here/policy.yaml
    if [ -e "$rules" ] || [ -L "$rules" ]; then
      { [ -f "$rules" ] && [ -r "$rules" ]; } || end 'not readable'
      printf 'rules\0%s\0%s\0' "$dir" "$(wc -c < "$rules" | tr -d ' ')"
      cat "$rules" || end failed
      printf '\0'
    fi
  fi
  [ "$dir" != / ] || end done
  dir=${dir%/*}
  [ -n "$dir" ] || dir=/
done
"#;

/// What each script reads, in the sheet's order.
const READS: [(&str, &str); 7] = [
    ("Lists one folder", FOLDER),
    ("Reads one file", FILE),
    ("Git status", STATUS),
    ("One changed file's diff", DIFF),
    ("Searches the text of files", TEXT),
    ("Searches the names of files", NAMES),
    ("Tervin's rules for a line it types there", RULES),
];

/// What a read of `session`'s folder can send. Reads this machine's ssh config and known-hosts
/// files and connects to nothing.
pub fn sheet(store: &Store, session: &str, ssh: &Ssh) -> Result<ReadSheet> {
    let kept = kept(store, session)?;
    let alias = &kept.alias;
    still_that_host(alias, Some(&kept.host_key), "this shell was opened", ssh)?;
    let way = way(alias, ssh)?;
    let mut crosses = vec![
        format!(
            "Runs only these seven scripts on {alias}: six of them once for each press. The seventh \
             runs for a line that you or a tool ask Tervin to type in this shell, before you are \
             asked about it and again once you approve. They only read, and nothing is installed."
        ),
        "Above each script Tervin writes up to five lines: mark, a random word; folder, as above, \
         or for the seventh the one that shell is in; path, from and words, which are what you \
         press or type; side, which half of a change; and shell, the number of that shell's \
         process. Each is one quoted word."
            .to_string(),
        format!(
            "Git runs there, as your account. It starts no pager, no outside diff program, no file \
             monitor, no hook and no log, takes no lock and fetches nothing. A filter that Git's own \
             configuration on {alias} names can still run there."
        ),
        "Every answer has a limit in size and in time. It is kept in memory only: Tervin does not \
         store it, index it, or give it to an agent."
            .to_string(),
        "No key, no file and no environment variable from this Mac that your ssh config does not \
         name. The connection forwards no agent, no X11 and no port."
            .to_string(),
    ];
    crosses.extend(way.beside);
    Ok(ReadSheet {
        session: session.to_string(),
        alias: alias.clone(),
        folder: kept.folder,
        resolved: way.resolved,
        host_keys: way.host_keys,
        command_line: "'sh' '-s'".to_string(),
        options: session_manager::tmux_control::OWN_CONNECTION.join(" "),
        start: START.to_string(),
        reads: READS
            .iter()
            .map(|(what, script)| Reads {
                what: (*what).to_string(),
                script: format!("{script}{FINISH}"),
            })
            .collect(),
        crosses,
    })
}

/// Whether `now` is what `shown` said. A key this machine has dropped since is no matter; one it has
/// learned since was not shown, and `ssh` would take it.
fn same(shown: &ReadSheet, now: &ReadSheet) -> bool {
    let keyless = |sheet: &ReadSheet| ReadSheet {
        host_keys: Vec::new(),
        ..sheet.clone()
    };
    keyless(shown) == keyless(now)
        && now
            .host_keys
            .iter()
            .all(|key| shown.host_keys.contains(key))
}

/// The name of the yes `sheet` was given since Tervin started.
pub fn agreed(sheet: &ReadSheet) -> Option<String> {
    let all = AGREED.lock();
    let (name, before) = all.get(&sheet.session)?;
    same(before, sheet).then(|| name.clone())
}

fn changed(alias: &str) -> CommandError {
    CommandError::new(
        "sheet_changed",
        format!(
            "What {alias} resolves to, or what Tervin would send there, is not what you agreed to, \
             so nothing was sent. Read it again."
        ),
    )
}

/// The person read `shown` and agreed to it: the name of that yes. Connects to nothing.
pub fn agree(store: &Store, shown: ReadSheet, ssh: &Ssh) -> Result<String> {
    let now = sheet(store, &shown.session, ssh)?;
    if !same(&shown, &now) {
        return Err(changed(&shown.alias));
    }
    // Another window agreed to the same while this sheet was open.
    if let Some(name) = agreed(&now) {
        return Ok(name);
    }
    let name = uuid::Uuid::new_v4().simple().to_string();
    AGREED
        .lock()
        .insert(shown.session.clone(), (name.clone(), shown));
    Ok(name)
}

/// One word a script is given, or why it is not sent.
fn word(what: &str, word: &str) -> Result<()> {
    if word.len() > WORD || word.contains('\0') {
        return Err(CommandError::new(
            "host_read",
            format!("That {what} cannot be sent to a host."),
        ));
    }
    Ok(())
}

/// A path under the folder it is relative to, as written. A link there leads where it leads.
fn under(path: &str) -> Result<()> {
    word("path", path)?;
    if path.starts_with('/') || path.split('/').any(|part| part == "..") {
        return Err(CommandError::new(
            "host_read",
            "That path is outside the folder this shell was opened in.",
        ));
    }
    Ok(())
}

/// What is sent for `ask`: the assignments, then the start and the script as the sheet shows them.
fn script(folder: &str, mark: &str, ask: &Ask) -> Result<String> {
    let (body, given): (&str, Vec<(&str, &str)>) = match ask {
        Ask::Folder { path } => (FOLDER, vec![("path", path)]),
        Ask::File { path } => (FILE, vec![("path", path)]),
        Ask::Status => (STATUS, vec![]),
        Ask::Diff { path, from, staged } => (
            DIFF,
            vec![
                ("path", path),
                ("from", from.as_ref().unwrap_or(path)),
                ("side", if *staged { "--cached" } else { "--ours" }),
            ],
        ),
        Ask::Text { words } => (TEXT, vec![("words", words)]),
        // The words are compared here and never sent.
        Ask::Names { .. } => (NAMES, vec![]),
    };
    for (_, path) in given
        .iter()
        .filter(|(name, _)| matches!(*name, "path" | "from"))
    {
        under(path)?;
    }
    if matches!(ask, Ask::File { path } | Ask::Diff { path, .. } if path.is_empty()) {
        return Err(CommandError::new("host_read", "Name a file."));
    }
    if let Ask::Text { words } | Ask::Names { words } = ask {
        word("text", words)?;
        // A line break would be two searches to `git grep`.
        if words.trim().is_empty() || words.chars().any(char::is_control) {
            return Err(CommandError::new(
                "host_read",
                "Type one line to search for.",
            ));
        }
    }
    Ok(whole_script(folder, mark, &given, body))
}

fn whole_script(folder: &str, mark: &str, given: &[(&str, &str)], body: &str) -> String {
    let mut script = String::new();
    for (name, value) in [("mark", mark), ("folder", folder)].iter().chain(given) {
        script.push_str(&format!("{name}={}\n", sh_quote(value)));
    }
    script.push_str(START);
    script.push_str(body);
    script.push_str(FINISH);
    script
}

/// The rules files that speak for a line in one folder there, as text: held only while the line is.
pub(super) struct RulesThere {
    /// The nearest folder up that holds a `.git`.
    pub root: Option<String>,
    /// Each file's folder and its text, nearest first.
    pub files: Vec<(String, String)>,
}

/// More than any rules file: Tervin reads 64 rules from one.
const MOST_RULES: usize = 256 * 1024;

/// Whether the person agreed to the sheet for `session` since Tervin started, as `rules_there`
/// asks: for whoever has to know before it asks that host anything.
pub(super) fn may_read(store: &Store, session: &str, ssh: &Ssh) -> Result<()> {
    let agreement = AGREED.lock().get(session).map(|(name, _)| name.clone());
    still_agreed(store, session, &agreement.unwrap_or_default(), ssh).map(drop)
}

/// Read the rules files for `folder` there, if process `shell` has its terminal. The person agreed
/// to the sheet since Tervin started, or this refuses. No word of the host's is in a refusal, which
/// a tool can be handed.
pub(super) fn rules_there(
    store: &Store,
    session: &str,
    folder: &str,
    shell: u32,
    ssh: &Ssh,
    limit: Duration,
) -> Result<RulesThere> {
    let deadline = Instant::now() + limit;
    let agreement = AGREED.lock().get(session).map(|(name, _)| name.clone());
    let alias = &still_agreed(store, session, &agreement.unwrap_or_default(), ssh)?.alias;
    word("folder", folder)?;
    let mark = format!("tervin-{}", uuid::Uuid::new_v4().simple());
    let script = whole_script(folder, &mark, &[("shell", &shell.to_string())], RULES);
    let unread = |why: &str| {
        CommandError::new(
            "host_rules",
            format!("Tervin could not read the rules of that folder on {alias}: {why}."),
        )
    };
    let left = deadline.saturating_duration_since(Instant::now());
    let heard = hear(alias, &script, ssh, MOST_RULES, left)
        .map_err(|_| unread("the host did not answer in time, or not at all"))?;
    let (body, word) = between(alias, &mark, MOST_RULES, &heard)
        .map_err(|_| unread("its answer did not arrive whole"))?;
    match word.as_deref() {
        Some("done") => {}
        Some("not in front") => {
            return Err(CommandError::new(
                "host_shell_busy",
                format!(
                "Something other than that shell itself has its terminal on {alias}: a program, \
                     or another shell started in it. Tervin types only at the shell it opened."
            ),
            ))
        }
        Some("not readable") => return Err(unread("your account there may not read a file of it")),
        None => return Err(unread("they are larger than Tervin reads")),
        _ => return Err(unread("the folder or a file in it is gone")),
    }
    let malformed = || unread("its answer was not one Tervin knows");
    let mut found = RulesThere {
        root: None,
        files: Vec::new(),
    };
    let mut rest: &[u8] = &body;
    while !rest.is_empty() {
        let kind = field(&mut rest, None).ok_or_else(malformed)?;
        let dir = field(&mut rest, None).ok_or_else(malformed)?;
        match kind.as_str() {
            "root" => {
                found.root.get_or_insert(dir);
            }
            // By its length: a NUL inside the file is the file's, and not the end of it.
            "rules" => {
                let long = field(&mut rest, None).and_then(|n| n.parse().ok());
                let text = field(&mut rest, Some(long.ok_or_else(malformed)?));
                found.files.push((dir, text.ok_or_else(malformed)?));
            }
            _ => return Err(malformed()),
        }
    }
    Ok(found)
}

/// The text up to the next NUL, or `long` bytes and the NUL after them.
fn field(rest: &mut &[u8], long: Option<usize>) -> Option<String> {
    let end = long.or_else(|| rest.iter().position(|b| *b == 0))?;
    if rest.get(end) != Some(&0) {
        return None;
    }
    let text = std::str::from_utf8(&rest[..end]).ok()?.to_string();
    *rest = &rest[end + 1..];
    Some(text)
}

/// What a host said to one script.
struct Heard {
    said: Vec<u8>,
    /// It had more to say than was read.
    over: bool,
    errors: String,
}

/// One connection carrying `script`: `most` bytes of answer and what is [`AROUND`] it, within
/// `limit`.
fn hear(alias: &str, script: &str, ssh: &Ssh, most: usize, limit: Duration) -> Result<Heard> {
    let most = most + AROUND;
    let deadline = Instant::now() + limit;
    let left = || deadline.saturating_duration_since(Instant::now());
    let failed = |why: String| CommandError::new("host_unreached", why);
    let mut command = ssh.command(alias, &["sh", "-s"])?;
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = binaries::spawn_whole(&mut command, limit)
        .ok_or_else(|| failed(stopped_waiting(alias, limit)))?
        .map_err(|e| failed(format!("ssh did not start: {e}")))?;
    let listed = asked(Feature::HostWork, "ssh", To::Alias(alias));
    let pipes = (child.stdin.take(), child.stdout.take(), child.stderr.take());
    let (Some(mut stdin), Some(stdout), Some(mut stderr)) = pipes else {
        binaries::end_whole(&mut child);
        return Err(failed("ssh gave no pipe to speak through".to_string()));
    };
    // Each on a thread of its own, because a pipe can be held open past the `ssh` that is ended.
    let script = script.to_string();
    std::thread::spawn(move || {
        // A write that fails is a connection that ended; what was read says so.
        let _ = stdin.write_all(script.as_bytes());
    });
    let (tell, said) = mpsc::channel();
    std::thread::spawn(move || {
        let mut read = Vec::new();
        let _ = stdout.take(most as u64 + 1).read_to_end(&mut read);
        let _ = tell.send(read);
    });
    let (tell, errors) = mpsc::channel();
    std::thread::spawn(move || {
        let mut read = Vec::new();
        let _ = (&mut stderr).take(SAID_LIMIT).read_to_end(&mut read);
        let _ = tell.send(read);
    });
    let said = said.recv_timeout(left());
    let over = matches!(&said, Ok(said) if said.len() > most);
    // One that is still talking is not waited for: its errors would come after all of it.
    let errors = match &said {
        Ok(_) if !over => errors.recv_timeout(left().min(Duration::from_secs(5))).ok(),
        _ => None,
    };
    // A connection of its own, so nobody else's session goes with it.
    binaries::end_whole(&mut child);
    let mut said = said.map_err(|_| failed(stopped_waiting(alias, limit)))?;
    listed.received(said.len());
    said.truncate(most);
    Ok(Heard {
        said,
        over,
        errors: String::from_utf8_lossy(&errors.unwrap_or_default()).into_owned(),
    })
}

/// The last place `needle` is in `said`.
fn last(said: &[u8], needle: &[u8]) -> Option<usize> {
    said.windows(needle.len()).rposition(|at| at == needle)
}

/// At most `most` of the answer between the two lines `mark` is on, and the word on the second:
/// `None` where the answer was cut off here. What an account's shell startup printed comes before
/// the first.
fn between<'a>(
    alias: &str,
    mark: &str,
    most: usize,
    heard: &'a Heard,
) -> Result<(&'a [u8], Option<String>)> {
    let begin = format!("\n{mark} begin\n");
    let at = heard
        .said
        .windows(begin.len())
        .position(|at| at == begin.as_bytes())
        // Later than that, and the last line could be cut in two inside the limit.
        .filter(|at| !heard.over || at + 2 * begin.len() < AROUND);
    let Some(at) = at else {
        return Err(match heard.over {
            true => CommandError::new(
                "host_read",
                format!("{alias} said more than Tervin reads before it answered."),
            ),
            false => unreached(alias, &heard.errors),
        });
    };
    let body = &heard.said[at + begin.len()..];
    if heard.over {
        return Ok((&body[..most.min(body.len())], None));
    }
    let end = format!("\n{mark} ");
    let ended = last(body, end.as_bytes()).and_then(|at| {
        let word = body[at + end.len()..].strip_suffix(b"\n")?;
        Some((&body[..at], String::from_utf8_lossy(word).into_owned()))
    });
    let (body, word) = ended.ok_or_else(|| {
        CommandError::new(
            "host_cut",
            format!(
                "The connection to {alias} ended before its answer did, so none of it is shown. {}",
                quoted(&heard.errors)
            ),
        )
    })?;
    match body.len() > most {
        true => Ok((&body[..most], None)),
        false => Ok((body, Some(word))),
    }
}

/// The sheet as it is now. Refused unless it is still what was agreed to, and that yes is the one
/// named.
pub(super) fn still_agreed(
    store: &Store,
    session: &str,
    agreement: &str,
    ssh: &Ssh,
) -> Result<ReadSheet> {
    let now = sheet(store, session, ssh)?;
    match AGREED.lock().get(session) {
        None => Err(CommandError::new(
            "read_not_agreed",
            format!("Read what Tervin would send {} first.", now.alias),
        )),
        Some((name, before)) if name != agreement || !same(before, &now) => {
            Err(changed(&now.alias))
        }
        Some(_) => Ok(now),
    }
}

/// Read `ask` from the host `session` is kept on, under the yes the window names. Blocking.
pub fn read(store: &Store, session: &str, agreement: &str, ask: &Ask, ssh: &Ssh) -> Result<Answer> {
    let limit = ssh.wait.unwrap_or(LIMIT);
    let deadline = Instant::now() + limit;
    let now = still_agreed(store, session, agreement, ssh)?;
    let (alias, folder) = (&now.alias, &now.folder);
    let mark = format!("tervin-{}", uuid::Uuid::new_v4().simple());
    let script = script(folder, &mark, ask)?;
    let _busy = Busy::with(&format!("read {session}")).map_err(|_| {
        CommandError::new(
            "host_reading",
            format!("Tervin is still reading from {alias}. Press again once it has its answer."),
        )
    })?;
    let most = match ask {
        Ask::Names { .. } => MOST_NAMES,
        _ => MOST,
    };
    let left = deadline.saturating_duration_since(Instant::now());
    let heard = hear(alias, &script, ssh, most, left)?;
    let (body, word) = between(alias, &mark, most, &heard)?;
    let mut notes = Vec::new();
    let refused = |why: String| Err(CommandError::new("host_read", why));
    match word.as_deref() {
        Some("done") => {}
        None => notes.push(format!(
            "Cut off: Tervin reads the first {} MB of an answer, and {alias} had more.",
            most / MOST
        )),
        Some("more") => notes.push(format!("Cut off after {ROWS} entries. There are more.")),
        Some("no folder") => {
            return refused(format!(
                "{alias} has no such folder, or your account cannot open it."
            ))
        }
        Some("no file") => return refused(format!("{alias} has no such file now.")),
        Some("not a file") => {
            return refused("That is not a file, so Tervin did not read it.".to_string())
        }
        Some("not readable") => {
            return refused(format!("Your account on {alias} may not read that."))
        }
        Some("no git") => {
            return refused(format!(
                "{alias} has no git on the PATH a non-interactive ssh command sees, and Tervin \
                 reads this with it. Use the shell there."
            ))
        }
        Some("old git") => {
            return refused(format!(
                "The Git on {alias} is older than 2.15, which cannot be asked to read without \
                 writing, so Tervin did not run it. Use the shell there."
            ))
        }
        Some("split index") => {
            return refused(format!(
                "The repository on {alias} keeps its index in two files, and Git changes the time \
                 of one whenever it reads it, so Tervin did not. Use the shell there."
            ))
        }
        Some("no repository") => {
            return refused(format!(
                "Git on {alias} opens no repository in {folder}: {}.",
                quoted(&heard.errors)
            ))
        }
        Some("part") => notes.push(format!(
            "Not all of it was read. {alias} said: {}",
            quoted(&heard.errors)
        )),
        // What was found before one folder could not be read is still an answer.
        Some("failed")
            if !body.is_empty() && matches!(ask, Ask::Names { .. } | Ask::Text { .. }) =>
        {
            notes.push(format!(
                "Not all of it was read. {alias} said: {}",
                quoted(&heard.errors)
            ))
        }
        _ => {
            return refused(format!(
                "{alias} did not answer that: {}.",
                quoted(&heard.errors)
            ))
        }
    }
    let found = match ask {
        Ask::Folder { .. } => Found::Folder {
            entries: entries(body, &mut notes),
        },
        Ask::File { .. } => Found::File {
            text: text(body, word.is_none(), &mut notes)?,
        },
        Ask::Status => status(body, &mut notes)?,
        Ask::Diff { .. } => Found::Diff {
            files: git_service::parse_unified_diff(lines(
                whole(body, b'\n', word.is_none()),
                &mut notes,
            ))
            .map_err(|e| CommandError::new("host_read", e))?,
        },
        Ask::Text { .. } => Found::Hits {
            hits: matches_in(whole(body, b'\n', word.is_none()), &mut notes),
        },
        Ask::Names { words } => Found::Hits {
            hits: names(whole(body, 0, word.is_none()), words, &mut notes),
        },
    };
    Ok(Answer {
        found,
        notes,
        at: tervin_core::now(),
    })
}

/// `body` without the part after its last `end`, where it was cut off.
fn whole(body: &[u8], end: u8, cut: bool) -> &[u8] {
    match cut {
        true => &body[..body.iter().rposition(|b| *b == end).map_or(0, |at| at + 1)],
        false => body,
    }
}

/// The first [`LINES`] lines of `body`, by the breaks the window draws: a carriage return alone is
/// one too.
fn lines<'a>(body: &'a [u8], notes: &mut Vec<String>) -> &'a [u8] {
    let breaks = body.iter().enumerate().filter(|(at, b)| {
        **b == b'\n' || (**b == b'\r' && body.get(at + 1).is_none_or(|next| *next != b'\n'))
    });
    match breaks.map(|(at, _)| at + 1).nth(LINES - 1) {
        Some(at) if at < body.len() => {
            notes.push(format!("Cut off after {LINES} lines. There are more."));
            &body[..at]
        }
        _ => body,
    }
}

/// A name as it is drawn, and whether it is text that names the same file when it is sent back.
fn name(bytes: &[u8]) -> (String, bool) {
    match std::str::from_utf8(bytes) {
        Ok(name) => (name.to_string(), true),
        Err(_) => (String::from_utf8_lossy(bytes).into_owned(), false),
    }
}

/// Folders first, then by name.
fn entries(body: &[u8], notes: &mut Vec<String>) -> Vec<Entry> {
    // A record ends with its NUL, so what follows the last one is a part of a name.
    let whole = whole(body, 0, true);
    let mut entries: Vec<Entry> = whole
        .split(|b| *b == 0)
        .filter_map(|record| {
            let (kind, name_) = record.split_at_checked(2)?;
            let (name, named) = name(name_);
            // A host's name for a place in this folder is never a way out of it.
            if name.is_empty() || name.contains('/') || name == ".." || name == "." {
                return None;
            }
            Some(Entry {
                name,
                is_dir: kind[0] == b'd',
                symlink: kind[1] == b'l',
                opens: named && kind[0] != b'o',
            })
        })
        .collect();
    if entries.len() > ROWS {
        entries.truncate(ROWS);
        notes.push(format!("Cut off after {ROWS} entries. There are more."));
    }
    entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.cmp(&b.name)));
    entries
}

fn text(body: &[u8], cut: bool, notes: &mut Vec<String>) -> Result<String> {
    if body.contains(&0) {
        return Err(CommandError::new(
            "host_read",
            "That file is not text, so Tervin does not draw it.",
        ));
    }
    let body = lines(body, notes);
    let body = match std::str::from_utf8(body) {
        // The cut fell inside a character.
        Err(e) if cut && e.error_len().is_none() => &body[..e.valid_up_to()],
        _ => body,
    };
    let text = String::from_utf8_lossy(body);
    if matches!(text, std::borrow::Cow::Owned(_)) {
        notes.push("Some of it is not UTF-8 and is drawn as \u{fffd}.".to_string());
    }
    Ok(text.into_owned())
}

fn status(body: &[u8], notes: &mut Vec<String>) -> Result<Found> {
    let mut parts = body.splitn(4, |b| *b == 0);
    let mut part = || parts.next();
    let (Some(top), Some(prefix), Some(going), Some(rest)) = (part(), part(), part(), part())
    else {
        return Err(CommandError::new(
            "host_read",
            "The host answered with something that is not a Git status.",
        ));
    };
    let rest = whole(rest, 0, true);
    let mut status =
        git_service::parse_status(rest).map_err(|e| CommandError::new("host_read", e))?;
    status.root = name(top).0;
    status.operation_in_progress = git_service::OPERATIONS
        .iter()
        .find(|(marker, ..)| marker.as_bytes() == going)
        .map(|(.., label)| (*label).to_string());
    if status.files.len() > ROWS {
        status.files.truncate(ROWS);
        notes.push(format!(
            "Cut off after {ROWS} changed files. There are more."
        ));
    }
    Ok(Found::Status {
        status,
        prefix: name(prefix).0,
    })
}

fn enough(hits: &mut Vec<Hit>, notes: &mut Vec<String>) {
    if hits.len() > HITS {
        hits.truncate(HITS);
        notes.push(format!("The first {HITS} are shown. There are more."));
    }
}

/// `git grep -z -n`: the path, a NUL, the line's number, a NUL, the line.
fn matches_in(body: &[u8], notes: &mut Vec<String>) -> Vec<Hit> {
    let mut hits = Vec::new();
    let mut rest = body;
    // By record and not by line: a path can hold a line break, and the line cannot.
    while hits.len() <= HITS {
        let mut fields = rest.splitn(3, |b| *b == 0);
        let (Some(path), Some(number), Some(after)) = (fields.next(), fields.next(), fields.next())
        else {
            break;
        };
        let end = after
            .iter()
            .position(|b| *b == b'\n')
            .unwrap_or(after.len());
        let line = String::from_utf8_lossy(&after[..end]);
        let mut text: String = line.chars().take(HIT_TEXT).collect();
        if text.len() < line.len() {
            text.push('…');
        }
        let (path, opens) = name(path);
        hits.push(Hit {
            path,
            opens,
            line: std::str::from_utf8(number)
                .ok()
                .and_then(|n| n.parse().ok()),
            text: Some(text),
        });
        rest = after.get(end + 1..).unwrap_or_default();
    }
    enough(&mut hits, notes);
    hits
}

/// The names that hold `words`, capitals or not.
fn names(body: &[u8], words: &str, notes: &mut Vec<String>) -> Vec<Hit> {
    let words = words.trim().to_lowercase();
    // A set, because a file in a conflict is listed once for each side.
    let found: std::collections::BTreeSet<(String, bool)> = body
        .split(|b| *b == 0)
        .map(|path| name(path.strip_prefix(b"./").unwrap_or(path)))
        .filter(|(path, _)| !path.is_empty() && path.to_lowercase().contains(&words))
        .collect();
    let mut hits: Vec<Hit> = found
        .into_iter()
        .map(|(path, opens)| Hit {
            path,
            opens,
            line: None,
            text: None,
        })
        .collect();
    enough(&mut hits, notes);
    hits
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_sent_is_the_sheet_s_own_text_under_one_word_assignments() {
        let sent = script("/a b", "m", &Ask::Status).unwrap();
        assert_eq!(
            sent,
            format!("mark='m'\nfolder='/a b'\n{START}{STATUS}{FINISH}")
        );
    }
}
