//! Whether a command starts a known agent CLI with a prompt (#274).
//!
//! The owner's decision of 2026-12-10: such a line asks. The agent it starts runs under its own
//! permissions, so an agent in a pane could otherwise hand another a prompt with nobody asked.
//! An interactive start with no prompt (`claude`, `codex resume`) is not one: the person types it.
//!
//! What cannot be told apart is read as a prompt, because asking costs an answer and the other
//! error costs the decision. The table is only what stops an ordinary line from asking, so a
//! subcommand or an option it does not name asks.

use crate::classify::Segment;

struct AgentCli {
    program: &'static str,
    /// First words that start no run, so nothing after one is a prompt. Read only as the first
    /// argument: further along, the word may be an option's value (`--model mcp 'fix it'`).
    quiet: &'static [&'static str],
    /// Options whose next word is a value rather than a prompt.
    values: &'static [&'static str],
    prompt: Prompt,
}

enum Prompt {
    /// Any word that is no option or option's value is one, and so is an option beginning with
    /// one of these, whose prompt is attached to it or on standard input.
    AnyWord(&'static [&'static str]),
    /// The CLI's plain words are files or a directory: only one of these words, or an
    /// option beginning with one.
    Only(&'static [&'static str]),
}

/// `claude`'s options that take every word up to the next option.
const CLAUDE_TAKES_MANY: [&str; 6] = [
    "--add-dir",
    "--allowed-tools",
    "--allowedTools",
    "--disallowed-tools",
    "--disallowedTools",
    "--mcp-config",
];

/// Words every one of them but the ACP server answers by printing and exiting.
const PRINTS: [&str; 4] = ["--version", "-V", "--help", "-h"];

/// The CLIs `agent-runtime`'s registry names; a test there holds this to it. `claude`, `codex`
/// and `muse` were read from their own `--help`; the others are from their documentation.
const AGENT_CLIS: [AgentCli; 9] = [
    AgentCli {
        program: "claude",
        quiet: &[
            "-v",
            "accept-program",
            "agents",
            "attach",
            "auth",
            "auto-mode",
            "doctor",
            "import",
            "install",
            "kill",
            "logs",
            "mcp",
            "plugin",
            "plugins",
            "purge",
            "rm",
            "setup-token",
            "stop",
            "update",
            "upgrade",
        ],
        values: &[
            "--add-dir",
            "--agent",
            "--allowed-tools",
            "--allowedTools",
            "--disallowed-tools",
            "--disallowedTools",
            "--effort",
            "--fallback-model",
            "--mcp-config",
            "--model",
            "--name",
            "--permission-mode",
            "--plugin-dir",
            "--resume",
            "--session-id",
            "--settings",
            "--worktree",
            "-n",
            "-r",
            "-w",
        ],
        prompt: Prompt::AnyWord(&["-p", "--print", "--cloud="]),
    },
    AgentCli {
        program: "codex",
        quiet: &[
            "agents",
            "apply",
            "archive",
            "completion",
            "delete",
            "doctor",
            "features",
            "help",
            "login",
            "logout",
            "mcp",
            "plugin",
            "sandbox",
            "unarchive",
            "update",
        ],
        values: &[
            "--add-dir",
            "--ask-for-approval",
            "--cd",
            "--config",
            "--disable",
            "--enable",
            "--local-provider",
            "--model",
            "--profile",
            "--sandbox",
            "-C",
            "-a",
            "-c",
            "-m",
            "-p",
            "-s",
        ],
        prompt: Prompt::AnyWord(&[]),
    },
    AgentCli {
        program: "muse",
        quiet: &[
            "attach",
            "auth",
            "config",
            "export",
            "init",
            "login",
            "logout",
            "mcp",
            "model-profile",
            "plugins",
            "resume",
            "sandbox",
            "schema",
            "sessions",
            "skills",
            "trace",
            "usage",
            "voice",
        ],
        values: &[
            "--approval-mode",
            "--config",
            "--effort",
            "--model",
            "--permission-profile",
            "--preset",
            "--provider",
            "--reasoning-effort",
            "--workspace",
            "-c",
        ],
        prompt: Prompt::AnyWord(&[]),
    },
    AgentCli {
        program: "gemini",
        quiet: &[
            "--list-extensions",
            "--list-sessions",
            "-l",
            "-v",
            "extensions",
            "hooks",
            "mcp",
            "skills",
        ],
        values: &[
            "--approval-mode",
            "--extensions",
            "--include-directories",
            "--model",
            "--resume",
            "-e",
            "-m",
            "-r",
        ],
        prompt: Prompt::AnyWord(&["-p", "-i", "--prompt"]),
    },
    AgentCli {
        program: "copilot",
        quiet: &[
            "-v", "help", "init", "login", "mcp", "plugin", "update", "version",
        ],
        values: &["--add-dir", "--agent", "--model", "--resume"],
        prompt: Prompt::AnyWord(&["-p", "-i", "--prompt", "--interactive"]),
    },
    AgentCli {
        program: "cursor-agent",
        quiet: &[
            "-v",
            "about",
            "create-chat",
            "help",
            "login",
            "logout",
            "ls",
            "mcp",
            "models",
            "status",
            "update",
            "whoami",
        ],
        values: &["--model", "--resume", "--workspace"],
        prompt: Prompt::AnyWord(&["-p", "--print"]),
    },
    // An ACP server: its prompts arrive on standard input.
    AgentCli {
        program: "claude-agent-acp",
        quiet: &["--version", "-v"],
        values: &[],
        prompt: Prompt::AnyWord(&[]),
    },
    AgentCli {
        program: "aider",
        quiet: &[],
        values: &[],
        // `--message`, `--msg`, `--message-file`, the abbreviations argparse takes for them, and
        // the short forms after `-v`, the one letter that can stand before them.
        prompt: Prompt::Only(&["-m", "-f", "-vm", "-vf", "-vv", "--me", "--ms"]),
    },
    AgentCli {
        program: "opencode",
        quiet: &["-v"],
        values: &[],
        prompt: Prompt::Only(&["run", "--prompt"]),
    },
];

/// Whether the shell hands `word` on as it is, and as one word: an expansion, a brace or a
/// redirection can make more of it than the value it stands for (`--model $M`).
fn plain(word: &str) -> bool {
    !word.starts_with('-')
        && word
            .chars()
            .all(|c| c.is_alphanumeric() || "-_.,:=@/~".contains(c))
}

/// Whether `seg` starts an agent CLI with a prompt. A redirection left among the words is a word
/// (`claude < notes.md`), so `claude > log` asks too: a quoted `'> x'` looks the same here.
pub(crate) fn starts_with_a_prompt(seg: &Segment) -> bool {
    let args: Vec<&str> = seg.args.iter().map(String::as_str).collect();
    if seg.name == "tervin" {
        return args.starts_with(&["route", "run"]);
    }
    let Some(cli) = AGENT_CLIS.iter().find(|cli| cli.program == seg.name) else {
        return false;
    };
    if args.first().is_some_and(|first| cli.quiet.contains(first)) {
        return false;
    }
    // `codex exec --help`: with no option before it, it is neither an option's value nor, after
    // `--`, a prompt.
    if cli.program != "claude-agent-acp"
        && args
            .iter()
            .find(|word| !plain(word))
            .is_some_and(|word| PRINTS.contains(word))
    {
        return false;
    }
    if seg.piped_from_previous || seg.continues_from_input {
        return true;
    }
    // `codex resume [session] [PROMPT]`: with a session alone, or options alone, no prompt.
    if cli.program == "codex" {
        match args.as_slice() {
            ["resume" | "fork", one] if plain(one) => return false,
            ["resume" | "fork", options @ ..] if options.iter().all(|o| o.starts_with('-')) => {
                return false
            }
            _ => {}
        }
    }
    // An option may have its value attached; `run` is a word of its own (`opencode runtime`).
    let begins = |word: &str, with: &[&str]| {
        with.iter()
            .any(|w| word == *w || (w.starts_with('-') && word.starts_with(w)))
    };
    let mut words = args.iter().peekable();
    while let Some(word) = words.next() {
        let asks = match cli.prompt {
            Prompt::Only(spellings) => begins(word, spellings),
            // What follows `--` is no option, so it is a prompt whatever it begins with.
            Prompt::AnyWord(spellings) => {
                !word.starts_with('-') || *word == "--" || begins(word, spellings)
            }
        };
        if asks {
            return true;
        }
        if cli.values.contains(word) {
            let many = cli.program == "claude" && CLAUDE_TAKES_MANY.contains(word);
            while words.next_if(|value| plain(value)).is_some() && many {}
        }
    }
    false
}
