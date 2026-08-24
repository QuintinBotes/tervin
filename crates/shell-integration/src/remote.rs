//! The exact text a remote install would run, generated without running it.
//!
//! Installing the hook on a machine Tervin has never contacted is the one place
//! where "show the user what will happen" and "do what was shown" can come apart
//! silently. Nothing here connects, spawns, reads a remote file or writes a local
//! one: [`plan`] answers with a [`RemotePlan`], and [`RemotePlan::install_script`]
//! and [`RemotePlan::uninstall_script`] render it into `sh`. The text shown for
//! consent and the text later sent are the same `String` by construction rather
//! than by review — there is one renderer, and it takes no arguments.
//!
//! ## What the text is written for
//!
//! POSIX `sh`, delivered on standard input — `ssh -T <host> /bin/sh`, not pasted
//! into whatever shell the host logs into. Two of the five shells Tervin supports
//! cannot run this script at all: fish has no here-documents and nushell is not a
//! POSIX shell. The shell being *installed for* and the shell that *does the
//! installing* are different questions, and only the second one has an answer
//! Tervin can rely on.
//!
//! [`RemotePlan::install_command`] is how that stream is opened without opening a
//! connection: one line, given to the prompt the user is already sitting at. See
//! [`carried`] for why it is one line and why the script travels encoded.
//!
//! ## What it may touch on the far side
//!
//! `crates/shell-integration/src/injection.rs` never modifies a file the user
//! owns, and that property is asserted by test. It is bought with `ZDOTDIR`,
//! `--init-file` and `vendor_conf.d` — per-launch mechanisms that need the launch
//! command rewritten, which is not available across an `ssh` hop into the user's
//! own login shell. So the remote install follows the bargain [`crate::install`]
//! already makes locally, under consent, and no wider one:
//!
//! - Tervin's own hook goes in a directory Tervin owns.
//! - The shell's own startup file gains one fenced region and nothing else.
//! - A copy of that file is taken before it is appended to.
//! - The uninstall text removes exactly the fence and Tervin's own file.
//!
//! nushell is the exception in the direction of *less*: its hook lives in the
//! vendor autoload directory it reads by itself, so no file the user owns is
//! opened at all.

use std::path::Path;

use crate::{InstallMechanism, Shell, BEGIN_MARKER, END_MARKER};

/// Where the hook goes on the remote host.
///
/// `$HOME` unexpanded, because the remote home directory is not knowable from
/// here — the remote shell expands it, and the same unexpanded string is what the
/// user is shown, which is honest about what Tervin does and does not know.
/// `.local/share` is the XDG default for a program's own data; the directory
/// under it is Tervin's alone, so nothing in this path is a file the user owns.
const REMOTE_DATA_DIR: &str = "$HOME/.local/share/tervin";

/// The here-document terminator for the hook body.
///
/// Long and prefixed rather than `EOF` because the body is a shell script Tervin
/// ships: a line in it equal to the terminator would end the document early and
/// spill the rest of the hook into `sh` as commands. Checked against every hook
/// by `no_hook_body_can_close_the_here_document_early` rather than by reading
/// them.
const HOOK_EOF: &str = "TERVIN_HOOK_EOF";

/// The here-document terminator for the fenced block, for the same reason.
const RC_EOF: &str = "TERVIN_RC_EOF";

/// The suffix of the copy taken before the startup file is appended to.
///
/// Appended rather than substituted for the extension, which is what the local
/// install's `Path::with_extension` does: `config.fish` would become
/// `config.tervin-backup`, and a user looking for their fish config would find a
/// file that no longer says what it is.
const BACKUP_SUFFIX: &str = ".tervin-backup";

/// How the far side's shell is started, because that decides which file it reads.
///
/// One shell tells the two apart and it is the commonest one. `ssh host` runs bash
/// as a **login** shell, which reads the first of `.bash_profile`, `.bash_login` and
/// `.profile` and never `.bashrc`; `docker exec -it api bash` runs it as an
/// interactive **non-login** shell, which reads `.bashrc` and none of the other
/// three. An install that picked the login files for a container wrote real files
/// into someone's container, under consent, that nothing in it would ever open — the
/// worst shape of failure this module has, because it is invisible from both ends.
///
/// The other four answer the same either way: zsh reads `.zshrc` for any interactive
/// shell, fish reads `config.fish` always, PowerShell reads its profile always, and
/// nushell's autoload directory is not a startup file at all.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RemoteEntry {
    /// A login shell — what `ssh host` starts.
    Login,
    /// An interactive shell that is not a login shell — what `docker exec -it api
    /// bash` starts.
    Interactive,
}

/// What a remote install would do, before any of it is done.
///
/// Deliberately not serialisable. A UI that rendered these fields would be
/// describing the install rather than showing it, and the two could then disagree;
/// what crosses to the interface is [`RemotePlan::install_script`], the same
/// `String` that would be sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemotePlan {
    shell: Shell,
    mechanism: InstallMechanism,
    /// How the far side's shell is started, which picks bash's startup file and
    /// decides which of the two marker sentences is the true one.
    entry: RemoteEntry,
    /// Where the hook itself lands, with `$HOME` left for the remote to expand.
    script_path: String,
    /// The file the loader goes into, as the user should be told about it. For
    /// bash this names a choice rather than a path — see [`remote_rc`].
    rc_path: String,
    /// The `sh` that picks that file on the remote, assigning `tervin_rc`.
    rc_selection: String,
    /// The hook, byte for byte as Tervin ships it.
    script: &'static str,
    /// The lines that make the remote shell load it: the marker that survives the
    /// hop, and — for shells that take one — the source line.
    line: String,
}

/// What a remote install of `shell` would write, and where.
pub fn plan(shell: Shell, entry: RemoteEntry) -> RemotePlan {
    let mechanism = shell.mechanism();
    let (rc_path, rc_selection) = remote_rc(shell, entry);
    let script_path = match mechanism {
        // The hook *is* the file nushell autoloads; a second copy under Tervin's
        // own directory would be one nothing reads.
        InstallMechanism::VendorAutoload => rc_path.clone(),
        InstallMechanism::SourceLine => format!("{REMOTE_DATA_DIR}/{}", shell.script_name()),
    };
    let line = loader(shell, &script_path);

    RemotePlan {
        shell,
        mechanism,
        entry,
        script_path,
        rc_path,
        rc_selection,
        script: shell.script(),
        line,
    }
}

impl RemotePlan {
    pub fn shell(&self) -> Shell {
        self.shell
    }

    pub fn mechanism(&self) -> InstallMechanism {
        self.mechanism
    }

    /// Where the hook lands on the remote host.
    pub fn script_path(&self) -> &str {
        &self.script_path
    }

    /// The startup file the loader goes into, as the user should be told about it.
    pub fn rc_path(&self) -> &str {
        &self.rc_path
    }

    /// The lines the remote shell will run at startup because of this install.
    pub fn line(&self) -> &str {
        &self.line
    }

    /// The hook, byte for byte as Tervin ships it locally.
    pub fn script(&self) -> &'static str {
        self.script
    }

    /// What still has to be true before the installed hook loads.
    ///
    /// The other half of the install, and the half that used to go unsaid. Writing
    /// the file is not the capability; the capability is Blocks forming, and between
    /// the two sits [`loader`]'s first line — the hook stays inert unless
    /// [`tervin_core::SSH_INTEGRATION_MARKER`] is in the environment of the shell
    /// that sources it. Nothing carries a client's environment across either hop by
    /// itself, so the connection has to be told to, and the interface that showed the
    /// script has to say so before anyone agrees to it. Two sentences and no
    /// reassurance: this is the sheet's own copy, generated where the mechanism is,
    /// so it cannot drift from the loader it describes.
    pub fn marker_requirement(&self) -> String {
        let marker = tervin_core::SSH_INTEGRATION_MARKER;
        // Said first because it is the part a user is most likely to expect
        // otherwise: an install that "worked" and a prompt that goes on not
        // reporting look identical from here.
        let now = "The shell at this prompt read its startup files before the install ran, so \
                   nothing changes in the session you are in.";
        match self.entry {
            RemoteEntry::Login => format!(
                "{now} The hook also stays inert until a connection carries `{marker}` — \
                 `TERM_PROGRAM` does not cross an ssh hop, so that variable is the only thing \
                 telling the far side it is inside Tervin. An SSH pane Tervin opens sends it \
                 (Connections → SSH, and saved connections). A hand-typed `ssh` does not, \
                 unless it is written `ssh -o SendEnv={marker} <host>`."
            ),
            RemoteEntry::Interactive => format!(
                "{now} The hook also stays inert until the shell's environment carries \
                 `{marker}`, and `docker exec` does not pass this machine's environment into a \
                 container. The next exec has to set it: `-e {marker}=1`, before the container \
                 name."
            ),
        }
    }

    /// The whole install, as `sh`.
    pub fn install_script(&self) -> String {
        match self.mechanism {
            InstallMechanism::SourceLine => self.install_source_line(),
            InstallMechanism::VendorAutoload => self.install_vendor_autoload(),
        }
    }

    /// The exact reverse of [`RemotePlan::install_script`], as `sh`.
    pub fn uninstall_script(&self) -> String {
        match self.mechanism {
            InstallMechanism::SourceLine => self.uninstall_source_line(),
            InstallMechanism::VendorAutoload => self.uninstall_vendor_autoload(),
        }
    }

    /// [`RemotePlan::install_script`] as one line, for a prompt that is already open.
    pub fn install_command(&self) -> String {
        carried(&self.install_script())
    }

    /// [`RemotePlan::uninstall_script`] as one line, for the same prompt.
    pub fn uninstall_command(&self) -> String {
        carried(&self.uninstall_script())
    }

    /// What the hook file will contain on the remote.
    ///
    /// The shipped hook and, for nushell only, the marker line ahead of it —
    /// nushell has no startup file of the user's in this install, so the one file
    /// Tervin writes is where the marker has to go.
    fn hook_file(&self) -> String {
        let mut body = String::new();
        if self.mechanism == InstallMechanism::VendorAutoload {
            // Whoever finds this file on the host later deserves to know which of
            // the two lines is the hook and which is the reason it runs at all.
            body.push_str(
                "# Added by Tervin. TERM_PROGRAM does not survive an ssh hop; the marker below does.\n",
            );
            body.push_str(&self.line);
            body.push('\n');
        }
        body.push_str(self.script);
        // A hook that did not end in a newline would glue the here-document
        // terminator to its last line, and `sh` would then read the rest of the
        // install as part of the hook.
        if !body.ends_with('\n') {
            body.push('\n');
        }
        body
    }

    fn install_source_line(&self) -> String {
        let Self {
            script_path,
            rc_path,
            rc_selection,
            line,
            shell,
            ..
        } = self;
        let name = shell.name();
        let hook = self.hook_file();

        format!(
            "\
# Tervin shell integration for {name}, on this host.
#
# Writes:  {script_path}
# Appends: {rc_path}
#          — one fenced block, and a copy of the file first at <file>{BACKUP_SUFFIX}
#
# Nothing else on this host is read, changed, or sent anywhere. The uninstall text
# Tervin shows beside this one removes exactly what this adds.
set -e

tervin_dir=\"{REMOTE_DATA_DIR}\"
tervin_script=\"{script_path}\"
{rc_selection}

mkdir -p \"$tervin_dir\"
cat > \"$tervin_script\" <<'{HOOK_EOF}'
{hook}{HOOK_EOF}

if grep -q '{BEGIN_MARKER}' \"$tervin_rc\" 2>/dev/null; then
  printf 'tervin: %s already loads the hook; nothing was changed.\\n' \"$tervin_rc\"
  exit 0
fi

mkdir -p \"$(dirname \"$tervin_rc\")\"
if [ -s \"$tervin_rc\" ]; then
  cp \"$tervin_rc\" \"$tervin_rc{BACKUP_SUFFIX}\"
  # A file that did not end in a newline would otherwise have its last line joined
  # to the fence. Command substitution strips trailing newlines, so this is empty
  # exactly when the file already ends in one.
  if [ -n \"$(tail -c 1 \"$tervin_rc\")\" ]; then
    printf '\\n' >> \"$tervin_rc\"
  fi
fi

cat >> \"$tervin_rc\" <<'{RC_EOF}'
{BEGIN_MARKER}
# Added by Tervin. Remove this whole fenced block to uninstall.
{line}
{END_MARKER}
{RC_EOF}

printf 'tervin: hook at %s, loaded from %s\\n' \"$tervin_script\" \"$tervin_rc\"
"
        )
    }

    fn uninstall_source_line(&self) -> String {
        let Self {
            script_path,
            rc_path,
            rc_selection,
            shell,
            ..
        } = self;
        let name = shell.name();

        format!(
            "\
# Tervin shell integration for {name} — remove.
#
# Deletes: {script_path}
# Edits:   {rc_path}
#          — only the lines between Tervin's two markers, inclusive
#
# The copy taken at install is left where it is: it is the user's file, not
# Tervin's, and deleting a backup is not an uninstall.
set -e

tervin_dir=\"{REMOTE_DATA_DIR}\"
tervin_script=\"{script_path}\"
{rc_selection}

if grep -q '{BEGIN_MARKER}' \"$tervin_rc\" 2>/dev/null; then
  # `sed -i` spells its argument differently on BSD and GNU, and replacing the file
  # with `mv` would give it the temporary file's permissions. Writing back through
  # `cat` keeps both the inode and the mode the user set.
  sed '/^{BEGIN_MARKER}$/,/^{END_MARKER}$/d' \"$tervin_rc\" > \"$tervin_rc.tervin-removing\"
  cat \"$tervin_rc.tervin-removing\" > \"$tervin_rc\"
  rm -f \"$tervin_rc.tervin-removing\"
  printf 'tervin: removed the fenced block from %s\\n' \"$tervin_rc\"
else
  printf 'tervin: %s has no Tervin block; it was left alone.\\n' \"$tervin_rc\"
fi

rm -f \"$tervin_script\"
# Succeeds only while the directory is empty, so it can never take anything with it.
rmdir \"$tervin_dir\" 2>/dev/null || true
"
        )
    }

    fn install_vendor_autoload(&self) -> String {
        let Self { rc_path, shell, .. } = self;
        let name = shell.name();
        let hook = self.hook_file();
        let script_name = shell.script_name();

        format!(
            "\
# Tervin shell integration for {name}, on this host.
#
# Writes: {rc_path}
#
# nushell reads every file in that directory at startup, so there is no line to add
# to a file you own, nothing to back up, and nothing of yours to restore. Nothing
# else on this host is read, changed, or sent anywhere.
set -e

if ! command -v nu >/dev/null 2>&1; then
  printf 'tervin: nu is not on the PATH on this host; nothing was changed.\\n' >&2
  exit 1
fi

# Asked of the remote's own nushell rather than guessed at, and asked as the one
# question whose every answer is safe: each entry is a directory nushell autoloads
# from, the per-user one last, so a wrong pick either lands in another directory
# nushell reads or fails on permissions — never in a directory nothing reads.
# `$nu.default-config-dir` is the answer that looks right and is not: it follows
# XDG_CONFIG_HOME while the autoload directories follow XDG_DATA_HOME. Narrowing
# the list by `$nu.data-dir` is no better — nushell canonicalises that one and not
# the others, so on macOS it answers /private/tmp/... against /tmp/... and matches
# nothing. `--no-config-file` so that asking does not run the user's configuration
# as a side effect of an install.
tervin_dir=\"$(nu --no-config-file -c 'print ($nu.vendor-autoload-dirs | last)')\"
tervin_rc=\"$tervin_dir/{script_name}\"

mkdir -p \"$tervin_dir\"
cat > \"$tervin_rc\" <<'{HOOK_EOF}'
{hook}{HOOK_EOF}

printf 'tervin: hook at %s\\n' \"$tervin_rc\"
"
        )
    }

    fn uninstall_vendor_autoload(&self) -> String {
        let Self { rc_path, shell, .. } = self;
        let name = shell.name();
        let script_name = shell.script_name();

        format!(
            "\
# Tervin shell integration for {name} — remove.
#
# Deletes: {rc_path}
#
# Tervin wrote that file whole, so removing it is exact. Nothing of yours was ever
# in it, and no other file is touched.
set -e

if ! command -v nu >/dev/null 2>&1; then
  printf 'tervin: nu is not on the PATH on this host; nothing was changed.\\n' >&2
  exit 1
fi

tervin_dir=\"$(nu --no-config-file -c 'print ($nu.vendor-autoload-dirs | last)')\"
tervin_rc=\"$tervin_dir/{script_name}\"

rm -f \"$tervin_rc\"
printf 'tervin: removed %s\\n' \"$tervin_rc\"
"
        )
    }
}

/// One line that runs `script` on whatever is at the other end of a live pane.
///
/// There is no second connection here and there is deliberately no way to open
/// one: `SECURITY.md` says a remote install must not cache a passphrase or need
/// one beyond what the user's own `ssh` already asked for, and the connection
/// they are sitting in has already paid that cost. The same line reaches a
/// `docker exec` shell and a `kubectl exec` pod, which a second `ssh` could not
/// reach at all.
///
/// **One line, because the far side's shell is not known.** The script is `sh`,
/// but the prompt it has to be handed to belongs to whatever that host logs into.
/// Sent as a here-document it works at a zsh prompt and not at a fish one: fish has
/// no here-documents, so `sh <<'EOF'` is a redirection error, and fish 4.8.1 then
/// keeps the rejected text in its line editor and appends everything typed after it
/// to the same line. Observed in
/// `a_here_document_typed_at_a_fish_prompt_leaves_the_script_stuck_on_the_command_line`:
/// nothing installs, and the pane is left holding the whole script as one
/// unparseable command for the user to clear. A single line has no such half-state.
///
/// **Encoded, because the payload then has no syntax.** Base64 is `A-Z a-z 0-9 +
/// /=` and nothing else — no quote, no newline, no backslash, no `$` — so no shell
/// between here and `sh`'s standard input can read anything in it as its own. That
/// is what makes the same line safe to hand to zsh, bash, fish and nushell alike,
/// and it is why the script is not quoted and passed to `sh -c` instead: escaping
/// is a claim about the reader's rules, and the reader is unknown.
///
/// The text is not hidden by this. What the user is shown for consent is
/// [`RemotePlan::install_script`], and `the_line_typed_into_a_pane_decodes_to_the_script_that_was_shown`
/// asserts the two cannot come apart; the interface says the line is encoded and
/// why. `printf %s` rather than `echo`, which is the one builtin whose treatment of
/// its argument differs between shells, and `base64 -d` rather than `-D`, which is
/// the spelling GNU coreutils, busybox and macOS all accept.
///
/// A host with no `base64` runs nothing and says so on its own stderr, in the pane,
/// where the user is looking.
fn carried(script: &str) -> String {
    use base64::Engine as _;
    let encoded = base64::engine::general_purpose::STANDARD.encode(script);
    // The trailing newline submits it. The sheet that showed the script is the
    // consent, so this is a command the user asked for rather than text left on
    // their prompt to inspect — which for a 4 KB line would be an unreadable
    // thing to ask of them.
    format!("printf %s '{encoded}' | base64 -d | sh\n")
}

/// The file the loader goes into on the remote, and the `sh` that finds it.
///
/// Two strings rather than one because bash's is a decision rather than a path, and
/// it is the only one `entry` changes. A login bash reads the first of
/// `.bash_profile`, `.bash_login` and `.profile` that exists and stops there, so
/// creating `.bash_profile` on a host whose login environment lives in `.profile`
/// would hide that file — a change to the user's shell nobody asked for, and one
/// they would notice as their PATH quietly changing. An interactive non-login bash
/// reads none of those three: `docker exec -it api bash` reads `.bashrc` alone, and
/// an install that wrote to the login files there wrote into a container for nothing.
///
/// The other four are paths, but written as the remote will expand them rather
/// than as this machine would answer them. `${ZDOTDIR:-$HOME}` is the one that
/// matters most: `sh` does not read `.zshenv`, so a host that sets `ZDOTDIR` there
/// still gets `$HOME/.zshrc` — a file its zsh will not read. Nothing breaks when
/// that happens; the hook simply never loads and the pane goes on saying Blocks
/// are not forming, which is the visible failure rather than the silent one.
fn remote_rc(shell: Shell, entry: RemoteEntry) -> (String, String) {
    match shell {
        Shell::Zsh => (
            "${ZDOTDIR:-$HOME}/.zshrc".to_string(),
            "tervin_rc=\"${ZDOTDIR:-$HOME}/.zshrc\"".to_string(),
        ),
        Shell::Bash if entry == RemoteEntry::Interactive => (
            "$HOME/.bashrc".to_string(),
            [
                "# An interactive bash that is not a login shell reads this file and none of",
                "# the login ones, which is how `docker exec -it <container> bash` starts.",
                "tervin_rc=\"$HOME/.bashrc\"",
            ]
            .join("\n"),
        ),
        Shell::Bash => (
            "the first of $HOME/.bash_profile, $HOME/.bash_login or $HOME/.profile that exists"
                .to_string(),
            [
                "# An `ssh` login shell reads the first of these that exists and stops there,",
                "# so creating an earlier one would hide the file this host already uses.",
                "if [ -f \"$HOME/.bash_profile\" ]; then tervin_rc=\"$HOME/.bash_profile\"",
                "elif [ -f \"$HOME/.bash_login\" ]; then tervin_rc=\"$HOME/.bash_login\"",
                "elif [ -f \"$HOME/.profile\" ]; then tervin_rc=\"$HOME/.profile\"",
                "else tervin_rc=\"$HOME/.bash_profile\"",
                "fi",
            ]
            .join("\n"),
        ),
        Shell::Fish => (
            "${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish".to_string(),
            "tervin_rc=\"${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish\"".to_string(),
        ),
        Shell::PowerShell => (
            "${XDG_CONFIG_HOME:-$HOME/.config}/powershell/Microsoft.PowerShell_profile.ps1"
                .to_string(),
            "tervin_rc=\"${XDG_CONFIG_HOME:-$HOME/.config}/powershell/Microsoft.PowerShell_profile.ps1\""
                .to_string(),
        ),
        // Found by asking the remote's own nushell, inside the script; see
        // `install_vendor_autoload` for why neither half of that question is
        // enough on its own.
        Shell::Nushell => (
            "($nu.vendor-autoload-dirs | last)/tervin.nu".to_string(),
            String::new(),
        ),
    }
}

/// What the remote shell runs at startup because of this install.
///
/// Two statements, and the first is the whole reason this module is not just
/// [`crate::install`] with a different path. `TERM_PROGRAM` is set on the local
/// `ssh` process and does not cross the hop: `sshd` builds the remote environment
/// from the user's login files, not from the client's. Every hook opens with a
/// refusal to run unless `TERM_PROGRAM` says `Tervin`
/// (`assets/tervin.zsh:12`, `tervin.bash:11`, `tervin.fish:9`), so a hook
/// installed remotely and sourced remotely would return on its first line for ever.
///
/// [`tervin_core::SSH_INTEGRATION_MARKER`] is the channel that does cross, and
/// `session_manager::resolve` is what sends it. A host whose `sshd` does not
/// accept it loads nothing at all: the marker is absent, `TERM_PROGRAM` is left
/// exactly as the remote set it, and the hook returns as it would for any other
/// terminal. That is also what keeps this inert for anyone reaching the same host
/// from somewhere that is not Tervin.
///
/// The assignment is deliberately not exported. The hook reads it in the shell
/// that sources it, and a child shell on the remote has its own copy of the marker
/// to answer for itself. PowerShell is the exception and has no choice: `$env:` is
/// the process environment there, and its hook reads `$env:TERM_PROGRAM`.
fn loader(shell: Shell, script_path: &str) -> String {
    let marker = tervin_core::SSH_INTEGRATION_MARKER;
    let source = shell.source_line(Path::new(script_path));

    match shell {
        Shell::Zsh | Shell::Bash => {
            format!("[ -n \"${marker}\" ] && TERM_PROGRAM=Tervin\n{source}")
        }
        Shell::Fish => {
            format!("test -n \"${marker}\"; and set -g TERM_PROGRAM Tervin\n{source}")
        }
        Shell::PowerShell => {
            format!("if ($env:{marker}) {{ $env:TERM_PROGRAM = 'Tervin' }}\n{source}")
        }
        // No source line: nushell resolves `source` while parsing, so a line naming
        // a file that has since moved is a startup error rather than a no-op — the
        // reason `Shell::mechanism` sends it to the autoload directory instead. The
        // marker is the whole of what Tervin adds ahead of the hook, in the file it
        // owns entirely.
        Shell::Nushell => format!(
            "$env.TERM_PROGRAM = (if (($env.{marker}? | default '') != '') \
             {{ 'Tervin' }} else {{ ($env.TERM_PROGRAM? | default '') }})"
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ALL_SHELLS;

    /// Both ways into a far side, for one shell.
    ///
    /// Every claim in this module is a claim about the text, and the text differs by
    /// entry for bash. Written as a flat_map over `ALL_SHELLS` so that a test added
    /// later covers both without its author having to know that bash is special.
    fn both_entries(shell: Shell) -> [(Shell, RemoteEntry); 2] {
        [
            (shell, RemoteEntry::Login),
            (shell, RemoteEntry::Interactive),
        ]
    }

    #[test]
    fn no_hook_body_can_close_the_here_document_early() {
        // The failure this prevents is not a broken install, it is a remote shell
        // executing the tail of its own hook as commands. Checked against every
        // shipped hook rather than against the ones a reader thought to look at.
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            let plan = plan(shell, entry);
            for terminator in [HOOK_EOF, RC_EOF] {
                assert!(
                    !plan.hook_file().contains(terminator),
                    "the {} hook contains {terminator}",
                    shell.name()
                );
                assert!(
                    !plan.line.contains(terminator),
                    "the {} loader contains {terminator}",
                    shell.name()
                );
            }
        }
    }

    /// The bytes that would land in the hook file, read back out of the script.
    fn hook_as_sent(script: &str) -> &str {
        let opened = format!("<<'{HOOK_EOF}'\n");
        let start = script
            .find(&opened)
            .expect("the hook travels in a here-doc")
            + opened.len();
        let end = script[start..]
            .find(&format!("\n{HOOK_EOF}\n"))
            .expect("the here-doc closes")
            + start
            // The newline belongs to the hook; the terminator is the next line.
            + 1;
        &script[start..end]
    }

    #[test]
    fn the_hook_sent_to_a_remote_host_is_the_hook_tervin_ships() {
        // A remote host that got a rewritten hook would report in a dialect the
        // block engine has never been tested against.
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            let plan = plan(shell, entry);
            let sent = hook_as_sent(&plan.install_script()).to_string();
            match plan.mechanism() {
                InstallMechanism::SourceLine => assert_eq!(
                    sent,
                    shell.script(),
                    "the {} hook was altered on its way to a remote host",
                    shell.name()
                ),
                // The marker ahead of it, and only because there is no file of the
                // user's for the marker to live in.
                InstallMechanism::VendorAutoload => {
                    assert!(sent.contains(plan.line()));
                    assert!(
                        sent.ends_with(shell.script()),
                        "the {} hook was altered on its way to a remote host",
                        shell.name()
                    );
                }
            }
        }
    }

    #[test]
    fn the_rc_reads_the_marker_an_ssh_pane_actually_sends() {
        // The two halves live in crates that cannot see each other, and a drift
        // between them is silent: the hook would simply never load.
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            let plan = plan(shell, entry);
            assert!(
                plan.line().contains(tervin_core::SSH_INTEGRATION_MARKER),
                "the {} loader does not read the marker that crosses the hop: {}",
                shell.name(),
                plan.line()
            );
            assert!(
                plan.line().contains("TERM_PROGRAM"),
                "the {} loader never sets what the hook guards on: {}",
                shell.name(),
                plan.line()
            );
        }
    }

    #[test]
    fn everything_the_user_is_shown_appears_in_the_text_that_would_run() {
        // The point of the module. A field rendered in a sheet and a script sent
        // over a pipe are two chances to describe different installs; there is one
        // renderer, it is deterministic, and every displayed string is in it.
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            let plan = plan(shell, entry);
            let script = plan.install_script();
            assert_eq!(
                script,
                plan.install_script(),
                "{} is not deterministic",
                shell.name()
            );
            for shown in [plan.script_path(), plan.rc_path(), plan.line()] {
                assert!(
                    script.contains(shown),
                    "the {} install does not contain what it shows: {shown}",
                    shell.name()
                );
            }
        }
    }

    #[test]
    fn an_install_adds_exactly_one_fenced_region_and_an_uninstall_names_only_it() {
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            let plan = plan(shell, entry);
            let install = plan.install_script();
            let uninstall = plan.uninstall_script();

            match plan.mechanism() {
                InstallMechanism::SourceLine => {
                    // Twice each: once in the here-doc that writes the fence, once
                    // in the `grep` that refuses to write it a second time.
                    assert_eq!(
                        install.matches(BEGIN_MARKER).count(),
                        2,
                        "{} writes a fence somewhere unexpected",
                        shell.name()
                    );
                    assert!(uninstall.contains(BEGIN_MARKER) && uninstall.contains(END_MARKER));
                    assert!(
                        uninstall.contains("rm -f \"$tervin_script\""),
                        "{} leaves its hook behind",
                        shell.name()
                    );
                }
                InstallMechanism::VendorAutoload => {
                    // Nothing the user owns is opened, so there is no fence at all.
                    assert!(
                        !install.contains(BEGIN_MARKER),
                        "{} fences a file it writes whole",
                        shell.name()
                    );
                }
            }
        }
    }

    #[test]
    fn the_line_typed_into_a_pane_decodes_to_the_script_that_was_shown() {
        // The consent is given against `install_script` and the bytes are
        // `install_command`. If those two can differ, the sheet is describing an
        // install rather than showing one — the failure this whole module exists to
        // make impossible.
        use base64::Engine as _;
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            let plan = plan(shell, entry);
            for (line, script) in [
                (plan.install_command(), plan.install_script()),
                (plan.uninstall_command(), plan.uninstall_script()),
            ] {
                let encoded = line
                    .split('\'')
                    .nth(1)
                    .expect("the payload is single-quoted");
                let decoded = base64::engine::general_purpose::STANDARD
                    .decode(encoded)
                    .expect("the payload is base64");
                assert_eq!(
                    String::from_utf8(decoded).expect("the payload is text"),
                    script,
                    "the {} line does not carry the script it was rendered from",
                    shell.name()
                );
            }
        }
    }

    #[test]
    fn a_line_typed_into_a_pane_is_one_line_a_shell_cannot_read_part_of() {
        // The reason it is encoded at all. A multi-line payload sent to a prompt
        // that is not `sh` leaves the shell executing the tail of the script as
        // commands of its own — at a fish prompt, the hook body line by line. One
        // line with no quote, no backslash and no newline in it is one command
        // whatever reads it, so the failure mode is "that command failed" rather
        // than "some of it ran".
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            for line in [
                plan(shell, entry).install_command(),
                plan(shell, entry).uninstall_command(),
            ] {
                assert!(
                    line.ends_with('\n'),
                    "the {} line would sit unsubmitted at the prompt",
                    shell.name()
                );
                assert_eq!(
                    line.matches('\n').count(),
                    1,
                    "the {} line is more than one command",
                    shell.name()
                );
                // Two quotes and nothing between them but the alphabet: the payload
                // cannot close its own quoting however the far side parses it.
                assert_eq!(line.matches('\'').count(), 2);
                assert!(!line.contains('\\'));
                let payload = line.split('\'').nth(1).expect("the payload is quoted");
                assert!(
                    payload
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '='),
                    "the {} payload is not base64",
                    shell.name()
                );
            }
        }
    }

    #[test]
    fn a_container_install_writes_the_file_a_container_shell_actually_reads() {
        // The defect this parameter exists for. `docker exec -it api bash` starts an
        // interactive non-login bash, which reads `.bashrc` and none of the three
        // login files — so the install used to write real files into someone's
        // container, under consent, that nothing in it would ever open. Invisible
        // from both ends: the script prints success and the prompt goes on not
        // reporting.
        let container = plan(Shell::Bash, RemoteEntry::Interactive);
        assert_eq!(container.rc_path(), "$HOME/.bashrc");
        assert!(container
            .install_script()
            .contains("tervin_rc=\"$HOME/.bashrc\""));
        assert!(
            !container.install_script().contains(".bash_profile"),
            "a container install still reaches for a login file"
        );

        // And an `ssh` login shell reads none of `.bashrc`, so the other answer has
        // to stay the other answer.
        let host = plan(Shell::Bash, RemoteEntry::Login);
        assert!(host.rc_path().contains(".bash_profile"));
        assert!(!host.install_script().contains("$HOME/.bashrc"));

        // The four whose startup file does not depend on how the shell was started
        // must not have gained a second answer along the way.
        for shell in ALL_SHELLS.into_iter().filter(|s| *s != Shell::Bash) {
            assert_eq!(
                plan(shell, RemoteEntry::Login).install_script(),
                plan(shell, RemoteEntry::Interactive).install_script(),
                "{} rendered two different installs for one file",
                shell.name()
            );
        }
    }

    #[test]
    fn every_plan_states_the_marker_the_hook_will_not_load_without() {
        // Writing the file is not the capability; Blocks forming is, and between the
        // two sits the loader's first line. A sheet that showed the script without
        // this sentence was asking for consent to an install whose effect it had not
        // described — and the pane would then go on saying Blocks are not forming
        // with nothing anywhere to explain why.
        let marker = tervin_core::SSH_INTEGRATION_MARKER;
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            let plan = plan(shell, entry);
            let said = plan.marker_requirement();
            assert!(
                said.contains(marker),
                "the {} plan does not name the variable its own loader reads: {said}",
                shell.name()
            );
            // The half a user is most likely to assume otherwise.
            assert!(
                said.contains("nothing changes in the session you are in"),
                "the {} plan lets the current session be mistaken for fixed: {said}",
                shell.name()
            );
            match entry {
                // Named as the flag, because a hand-typed `ssh` is the one route
                // Tervin cannot put the marker on itself.
                RemoteEntry::Login => assert!(
                    said.contains(&format!("ssh -o SendEnv={marker} <host>")),
                    "the {} plan does not say what carries the marker: {said}",
                    shell.name()
                ),
                RemoteEntry::Interactive => assert!(
                    said.contains(&format!("-e {marker}=1")),
                    "the {} plan does not say what carries the marker: {said}",
                    shell.name()
                ),
            }
        }
    }

    #[test]
    fn no_generated_script_carries_a_path_from_this_machine() {
        // Every destination hangs off `$HOME`, off `${XDG_CONFIG_HOME:-...}`, or off
        // an answer the remote's own shell gave — never off `dirs::home_dir()`,
        // which answers for the machine holding the keyboard. This is the same
        // failure `ConnectionProfile` refuses by storing an alias rather than a
        // hostname: a value resolved here and used there points somewhere nobody
        // chose.
        //
        // What is *written* is a claim about a filesystem rather than about a
        // string, and `tests/remote_install.rs` makes that one by running the text.
        let home = dirs::home_dir().expect("this machine has a home directory");
        let home = home.display().to_string();
        for (shell, entry) in ALL_SHELLS.into_iter().flat_map(both_entries) {
            for script in [
                plan(shell, entry).install_script(),
                plan(shell, entry).uninstall_script(),
            ] {
                for local in [home.as_str(), "/Users/", "/home/"] {
                    assert!(
                        !script.contains(local),
                        "the {} script carries {local}, a path on this machine",
                        shell.name()
                    );
                }
            }
        }
    }
}
