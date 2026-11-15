// The classifier as it stood at c1a352a, before review rounds 1 to 3 hardened it. Copied
// from `git show c1a352a:crates/rules-engine/src/classify.rs`, stopping before its tests.
//
// It exists for one reason: no line may be rated lower than this reading rated it.
// `classify::assess` takes the higher of this level and the current one, so a parse that
// reads a line more accurately can raise it and can never lower it. Review round 2 and
// round 3 each found a line the new parser lowered; examples cannot close that, and this
// does by construction. The cost is that this reading's false positives stay:
// `git -C rebase status` is still High here, because this reading takes `rebase` for the
// subcommand.
//
// Deleted from the copy: `inspect`, the types it returns and the `serde` import they needed, which call `crate::explain`
// with types of their own and are not part of the reading.
//
// It lives outside `src/` because it is a frozen copy and not a module of the design.
// It is never edited except to delete it. A fix belongs in `src/classify.rs`; changing
// this file moves the floor every line is held to.

//! Risk classification for shell commands.
//!
//! Two rules govern everything here.
//!
//! **Compound commands are split first.** `echo hi && rm -rf /` is not an `echo`.
//! Classifying only the leading program is the obvious way to build this and it
//! is wrong in exactly the case that matters most.
//!
//! **Uncertainty is never reported as safety.** A command that cannot be parsed,
//! or that reaches a shell whose contents Tervin cannot see, comes back as
//! `Moderate` and unenforceable — not `Low`. A classifier that quietly downgrades
//! what it does not understand is worse than no classifier, because it teaches
//! people to trust it.

use tervin_core::{RiskAssessment, RiskCategory, RiskLevel};

/// One command in a compound line, already split from its neighbours.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Segment {
    /// The segment's source text.
    pub raw: String,
    /// `VAR=value` prefixes, which carry intent such as `NODE_ENV=production`.
    pub env: Vec<(String, String)>,
    /// The program being run, with any leading path removed.
    pub program: String,
    pub args: Vec<String>,
    /// True when the segment could not be tokenised, e.g. unbalanced quotes.
    pub unparsed: bool,
    /// True when a single `|` joined this command to the one before it.
    ///
    /// Which separator split two commands is normally irrelevant — each is judged on
    /// its own — and for exactly one rule it is the whole question. `curl … | sh`
    /// executes what it downloaded; `curl …; sh setup.sh` runs a script that was
    /// already there. Losing the separator makes those two the same line, and
    /// [`classify_pipeline`] is why this is kept.
    pub piped_from_previous: bool,
}

impl Segment {
    /// Whether any argument equals one of `flags`.
    fn has_flag(&self, flags: &[&str]) -> bool {
        self.args.iter().any(|a| flags.contains(&a.as_str()))
    }

    /// Whether any argument starts with `prefix`, e.g. `--context=`.
    fn has_arg_prefix(&self, prefix: &str) -> bool {
        self.args.iter().any(|a| a.starts_with(prefix))
    }

    /// Whether a short flag letter appears in any clustered short option, so
    /// `-rf`, `-fr`, and `-r -f` are all recognised.
    fn has_short(&self, letter: char) -> bool {
        self.args.iter().any(|a| {
            a.starts_with('-') && !a.starts_with("--") && a.chars().skip(1).any(|c| c == letter)
        })
    }

    /// The first argument that is not a flag.
    ///
    /// The rules read this as a subcommand for the programs that have them —
    /// `git push`, `npm publish`, `cargo publish` — and nothing here knows which
    /// programs those are. For `rm -rf /tmp/x` it returns `/tmp/x`, which is an
    /// operand and not a subcommand of anything, so a caller that shows this to a
    /// user must not label it one.
    fn subcommand(&self) -> Option<&str> {
        self.args
            .iter()
            .find(|a| !a.starts_with('-'))
            .map(|s| s.as_str())
    }

    /// Case-insensitive search of the whole segment text.
    fn text_contains(&self, needle: &str) -> bool {
        self.raw
            .to_ascii_lowercase()
            .contains(&needle.to_ascii_lowercase())
    }
}

/// Split a command line into segments on `&&`, `||`, `;`, `|`, and newlines.
///
/// Quote- and escape-aware, so a separator inside a quoted string does not split
/// the line. Substitutions (`$(…)`, backticks) are also lifted out as their own
/// segments, since `echo $(rm -rf x)` really does run `rm`.
pub fn split_segments(command: &str) -> Vec<Segment> {
    // Each piece carries whether a `|` introduced it, which is the one thing about a
    // separator that survives the split — see [`Segment::piped_from_previous`].
    // The third field marks a substitution's contents, which are a command line of their
    // own: `$(true; rm -rf x)` is two commands, not a program called `true;`.
    let mut pieces: Vec<(String, bool, bool)> = Vec::new();
    let mut piped = false;
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;
    let mut subst_depth = 0usize;
    let mut subst: String = String::new();

    let chars: Vec<char> = command.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];

        // The backslash is kept with what it escapes, so the word parser below reads
        // the same words the shell will. Dropping it here turned `'\''`, the usual way
        // to quote a quote inside a script, into something else, and a nested
        // `bash -c` then parsed into different words than it runs.
        if escaped {
            if subst_depth > 0 {
                subst.push('\\');
                subst.push(c);
            } else {
                current.push('\\');
                current.push(c);
            }
            escaped = false;
            i += 1;
            continue;
        }

        // Inside single quotes a backslash is an ordinary character, as it is to sh.
        if c == '\\' && quote != Some('\'') {
            escaped = true;
            i += 1;
            continue;
        }

        // Single quotes suppress everything, including substitution.
        if let Some(q) = quote {
            if c == q {
                quote = None;
            }
            if subst_depth > 0 {
                subst.push(c);
            } else {
                current.push(c);
            }
            i += 1;
            continue;
        }

        if c == '\'' || c == '"' {
            quote = Some(c);
            if subst_depth > 0 {
                subst.push(c);
            } else {
                current.push(c);
            }
            i += 1;
            continue;
        }

        // Command substitution: capture the inner command as its own segment.
        if c == '$' && i + 1 < chars.len() && chars[i + 1] == '(' {
            subst_depth += 1;
            i += 2;
            continue;
        }
        if subst_depth > 0 && c == ')' {
            subst_depth -= 1;
            if subst_depth == 0 {
                // A substitution runs on its own, not in the pipeline its host is in,
                // and the pending `|` still belongs to the piece being accumulated.
                pieces.push((std::mem::take(&mut subst), false, true));
            }
            i += 1;
            continue;
        }
        if c == '`' {
            if subst_depth == 0 {
                subst_depth = 1;
            } else {
                subst_depth = 0;
                pieces.push((std::mem::take(&mut subst), false, true));
            }
            i += 1;
            continue;
        }
        if subst_depth > 0 {
            subst.push(c);
            i += 1;
            continue;
        }

        // Separators.
        let two: Option<&[char]> = if i + 1 < chars.len() {
            Some(&chars[i..i + 2])
        } else {
            None
        };
        if matches!(two, Some(['&', '&']) | Some(['|', '|'])) {
            pieces.push((std::mem::take(&mut current), piped, false));
            // `||` is a fallback, not a pipe: nothing flows from the left command to
            // the right one, so the two-character case has to be taken first.
            piped = false;
            i += 2;
            continue;
        }
        if c == ';' || c == '|' || c == '\n' || c == '&' {
            pieces.push((std::mem::take(&mut current), piped, false));
            piped = c == '|';
            i += 1;
            continue;
        }

        current.push(c);
        i += 1;
    }

    if subst_depth > 0 && !subst.is_empty() {
        pieces.push((subst, false, true));
    }
    pieces.push((current, piped, false));

    pieces
        .into_iter()
        .flat_map(|(p, piped, substitution)| {
            if substitution {
                // Strictly shorter than the line it came from, so this ends.
                split_segments(&p)
            } else {
                parse_segment(&p, piped).into_iter().collect()
            }
        })
        .collect()
}

fn parse_segment(raw: &str, piped_from_previous: bool) -> Option<Segment> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let (tokens, unparsed) = match shell_words::split(trimmed) {
        Ok(t) => (t, false),
        // Unbalanced quotes or similar. Fall back to whitespace splitting and
        // mark the segment so the caller knows classification is uncertain.
        Err(_) => (
            trimmed.split_whitespace().map(|s| s.to_string()).collect(),
            true,
        ),
    };

    let mut env = Vec::new();
    let mut rest = tokens.into_iter().peekable();

    // Leading `VAR=value` assignments.
    while let Some(tok) = rest.peek() {
        match tok.split_once('=') {
            Some((k, v))
                if !k.is_empty()
                    && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                    && !k.starts_with('-') =>
            {
                env.push((k.to_string(), v.to_string()));
                rest.next();
            }
            _ => break,
        }
    }

    let program_raw = rest.next().unwrap_or_default();
    if program_raw.is_empty() {
        // Nothing but assignments: `FOO=bar` alone changes no state worth gating.
        return None;
    }
    let program = program_raw
        .rsplit('/')
        .next()
        .unwrap_or(&program_raw)
        .to_string();

    Some(Segment {
        raw: trimmed.to_string(),
        env,
        program,
        args: rest.collect(),
        unparsed,
        piped_from_previous,
    })
}

// ------------------------------------------------------------------ wrappers

/// How deep wrappers may nest before the line is treated as unread. Eight covers
/// `sudo env nohup timeout 5 bash -c '…'` with room to spare; past it the line is asked
/// about rather than followed further.
const MAX_WRAP_DEPTH: usize = 8;

/// How many commands one line may expand to in total. Bounds the work a hostile line
/// can cause: every expansion step costs one, so a line of two hundred `env`s, or a
/// script that nests itself, stops here and is asked about.
const MAX_EXPANSION_STEPS: usize = 256;

/// What a line runs once its wrappers are looked through.
pub(crate) struct Expanded {
    /// Every command that runs, the wrappers included: a rule about `nohup` still
    /// sees `nohup`, and a rule about `rm` now sees the `rm` behind it.
    pub(crate) segments: Vec<Segment>,
    /// What runs that Tervin could not read. Never empty when something was skipped.
    opaque: Vec<Finding>,
}

impl Expanded {
    /// Whether every command the line runs was read, joins included: a pipe into a
    /// shell, or a download reaching one, runs text no rule could have covered.
    pub(crate) fn fully_read(&self) -> bool {
        self.opaque.is_empty() && classify_pipeline(&self.segments).is_empty()
    }
}

/// Look through every wrapper in a split line.
///
/// The classifier keys each rule on a segment's program, so whatever stands in front
/// of the real program used to decide the verdict: `bash -c 'rm -rf ~'` was a `bash`,
/// and `env rm -rf ~` an `env`, both Low. Every rule now reads the commands this
/// returns instead, and anything that runs code it cannot read is a finding of its own
/// at High, which is the level policy asks about.
pub(crate) fn expand(segments: Vec<Segment>) -> Expanded {
    let mut out = Expanded {
        segments: Vec::new(),
        opaque: Vec::new(),
    };
    let mut budget = MAX_EXPANSION_STEPS;
    for seg in segments {
        expand_one(seg, 0, &mut budget, &mut out);
    }
    out
}

/// The commands `command` runs, wrappers looked through. For policy rules, which have
/// to see the same commands the classifier judges.
pub(crate) fn expand_line(command: &str) -> Expanded {
    expand(split_segments(command))
}

fn unread(out: &mut Expanded, reason: String) {
    out.opaque.push(Finding {
        rule: "execution.unread",
        level: RiskLevel::High,
        categories: &[],
        reason,
        side_effects: vec!["Unknown: Tervin could not read what this runs.".to_string()],
    });
}

/// A command made from a wrapper's remaining arguments.
fn child_of(parent: &Segment, argv: &[String]) -> Option<Segment> {
    let (first, rest) = argv.split_first()?;
    // `env NAME=value cmd` and a bare `NAME=value cmd` behind another wrapper.
    let mut env = parent.env.clone();
    let mut rest_iter = std::iter::once(first).chain(rest.iter()).peekable();
    while let Some(tok) = rest_iter.peek() {
        match tok.split_once('=') {
            Some((k, v))
                if !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') =>
            {
                env.push((k.to_string(), v.to_string()));
                rest_iter.next();
            }
            _ => break,
        }
    }
    let program_raw = rest_iter.next()?.clone();
    let args: Vec<String> = rest_iter.cloned().collect();
    let program = program_raw
        .rsplit('/')
        .next()
        .unwrap_or(&program_raw)
        .to_string();
    let mut words = vec![program_raw];
    words.extend(args.iter().cloned());
    Some(Segment {
        raw: shell_words::join(&words),
        env,
        program,
        args,
        unparsed: parent.unparsed,
        piped_from_previous: parent.piped_from_previous,
    })
}

/// The arguments after a wrapper's own options: `with_value` are options that take the
/// next word, `operands` how many plain words the wrapper itself consumes (`timeout`'s
/// duration). `None` when nothing follows.
fn after_options(args: &[String], with_value: &[&str], operands: usize) -> Option<Vec<String>> {
    let mut i = 0;
    while i < args.len() {
        let a = args[i].as_str();
        if a == "--" {
            i += 1;
            break;
        }
        if a.starts_with('-') && a.len() > 1 {
            i += if with_value.contains(&a) { 2 } else { 1 };
            continue;
        }
        break;
    }
    i += operands;
    (i < args.len()).then(|| args[i..].to_vec())
}

/// Words that open or continue a compound command; what follows them runs.
const CONTROL_WORDS: [&str; 7] = ["do", "then", "else", "elif", "if", "while", "until"];

const SHELLS: [&str; 7] = ["sh", "bash", "zsh", "dash", "ksh", "mksh", "fish"];

const INTERPRETERS: [&str; 12] = [
    "python",
    "python2",
    "python3",
    "node",
    "nodejs",
    "perl",
    "ruby",
    "php",
    "osascript",
    "deno",
    "bun",
    "lua",
];

fn expand_one(seg: Segment, depth: usize, budget: &mut usize, out: &mut Expanded) {
    if *budget == 0 || depth > MAX_WRAP_DEPTH {
        unread(
            out,
            "Nests commands deeper than Tervin reads, so what finally runs is unverified."
                .to_string(),
        );
        out.segments.push(seg);
        return;
    }
    *budget -= 1;

    if seg.program.starts_with('$') {
        unread(
            out,
            format!(
                "Runs a command named by `{}`, which Tervin cannot see.",
                seg.program
            ),
        );
    }
    if double_quoted_substitution(&seg.raw) {
        unread(
            out,
            "Runs a command substitution inside double quotes, which Tervin does not read."
                .to_string(),
        );
    }

    // The wrapper before what it runs, so pipeline order survives: `curl x | env sh`
    // stays a download reaching a shell.
    out.segments.push(seg.clone());
    let program = seg.program.clone();
    let args = seg.args.clone();
    let follow = |argv: Option<Vec<String>>, out: &mut Expanded, budget: &mut usize| {
        if let Some(child) = argv.and_then(|a| child_of(&seg, &a)) {
            expand_one(child, depth + 1, budget, out);
        }
    };

    match program.as_str() {
        p if CONTROL_WORDS.contains(&p) => follow(Some(args.clone()), out, budget),
        "env" => {
            if let Some(i) = args.iter().position(|a| {
                a == "-S" || a == "--split-string" || a.starts_with("--split-string=")
            }) {
                // `env -S STRING ARG…` splits STRING and appends ARG…: the arguments are
                // part of the command that runs.
                let (string, rest) = match args[i].split_once('=') {
                    Some((_, v)) => (v.to_string(), &args[i + 1..]),
                    None => (
                        args.get(i + 1).cloned().unwrap_or_default(),
                        args.get(i + 2..).unwrap_or(&[]),
                    ),
                };
                let script = std::iter::once(string)
                    .chain(rest.iter().map(|a| shell_words::quote(a).into_owned()))
                    .collect::<Vec<_>>()
                    .join(" ");
                for inner in split_segments(&script) {
                    expand_one(inner, depth + 1, budget, out);
                }
            } else {
                follow(
                    after_options(&args, &["-u", "--unset", "-C", "--chdir"], 0),
                    out,
                    budget,
                );
            }
        }
        "nohup" | "builtin" | "chronic" => follow(after_options(&args, &[], 0), out, budget),
        "time" => follow(after_options(&args, &["-o", "-f"], 0), out, budget),
        "timeout" => follow(
            after_options(&args, &["-s", "-k", "--signal", "--kill-after"], 1),
            out,
            budget,
        ),
        "nice" => follow(
            after_options(&args, &["-n", "--adjustment"], 0),
            out,
            budget,
        ),
        "ionice" => follow(after_options(&args, &["-c", "-n", "-p"], 0), out, budget),
        "stdbuf" => follow(after_options(&args, &["-i", "-o", "-e"], 0), out, budget),
        "caffeinate" => follow(after_options(&args, &["-t", "-w"], 0), out, budget),
        "exec" => follow(after_options(&args, &["-a"], 0), out, budget),
        "sudo" | "doas" => follow(
            after_options(
                &args,
                &["-u", "-g", "-C", "-h", "-p", "-r", "-t", "-U", "-D"],
                0,
            ),
            out,
            budget,
        ),
        // `command -v` and `-V` describe a program and run nothing.
        // `command -v` and `-V` describe a program and run nothing; only `command`'s own
        // options, the ones before the program, can say that.
        "command"
            if !args
                .iter()
                .take_while(|a| a.starts_with('-'))
                .any(|a| a == "-v" || a == "-V") =>
        {
            follow(after_options(&args, &[], 0), out, budget)
        }
        "xargs" => {
            let child = after_options(&args, &["-I", "-n", "-L", "-P", "-d", "-E", "-s", "-a"], 0);
            let runs_code = child.as_ref().and_then(|c| c.first()).is_some_and(|p| {
                let p = p.rsplit('/').next().unwrap_or(p);
                SHELLS.contains(&p) || INTERPRETERS.contains(&p) || p == "eval"
            });
            if runs_code {
                unread(
                    out,
                    "Runs a script built from input Tervin has not seen.".to_string(),
                );
            }
            follow(child, out, budget)
        }
        "find" => {
            let mut i = 0;
            while i < args.len() {
                if matches!(args[i].as_str(), "-exec" | "-execdir" | "-ok" | "-okdir") {
                    let end = args[i + 1..]
                        .iter()
                        .position(|a| a == ";" || a == "+" || a == r"\;")
                        .map_or(args.len(), |p| i + 1 + p);
                    follow(Some(args[i + 1..end].to_vec()), out, budget);
                    i = end;
                }
                i += 1;
            }
        }
        "eval" if seg.unparsed => unread(
            out,
            "Runs `eval` on words Tervin could not parse.".to_string(),
        ),
        "eval" => {
            for inner in split_segments(&args.join(" ")) {
                expand_one(inner, depth + 1, budget, out);
            }
        }
        "source" | "." => unread(
            out,
            "Runs a script file in the current shell, which Tervin does not read.".to_string(),
        ),
        p if SHELLS.contains(&p) => shell(&seg, depth, budget, out),
        p if INTERPRETERS.contains(&p) => {
            if args.iter().any(|a| runs_inline_code(a)) {
                unread(
                    out,
                    format!("Runs inline `{p}` code, which Tervin does not read."),
                );
            }
        }
        "git" => {
            let runs_config = args.windows(2).any(|w| {
                w[0] == "-c" && {
                    let key = w[1].split('=').next().unwrap_or("").to_ascii_lowercase();
                    key.contains("command")
                        || key.ends_with("editor")
                        || key.ends_with("pager")
                        || key.ends_with("askpass")
                        || key.starts_with("alias.")
                }
            });
            if runs_config {
                unread(
                    out,
                    "Sets a git option that runs a program, which Tervin does not read."
                        .to_string(),
                );
            }
        }
        _ => {}
    }
}

/// Whether an interpreter argument hands it code to run: `-c`, `-e`, `-p` alone, attached
/// (`-c'…'`) or in a cluster (`-pe`, `-Bc`), or a long form.
fn runs_inline_code(arg: &str) -> bool {
    if matches!(arg, "--eval" | "--print" | "--command" | "eval") || arg.starts_with("--eval=") {
        return true;
    }
    let Some(letters) = arg.strip_prefix('-').filter(|_| !arg.starts_with("--")) else {
        return false;
    };
    letters
        .chars()
        .take_while(|c| c.is_ascii_alphabetic())
        .any(|c| matches!(c, 'c' | 'e' | 'p'))
}

/// A shell: read its `-c` script, and say so when it runs something else.
fn shell(seg: &Segment, depth: usize, budget: &mut usize, out: &mut Expanded) {
    // Words that did not parse cannot be trusted to hold the script where it seems.
    if seg.unparsed {
        unread(
            out,
            format!("Runs `{}` with words Tervin could not parse.", seg.program),
        );
        return;
    }
    let mut saw_c = false;
    let mut i = 0;
    let mut operand = None;
    while i < seg.args.len() {
        let a = seg.args[i].as_str();
        if a == "--" {
            operand = seg.args.get(i + 1);
            break;
        }
        if matches!(a, "-o" | "+o" | "-O" | "+O") {
            i += 2;
            continue;
        }
        if (a.starts_with('-') || a.starts_with('+')) && a.len() > 1 {
            saw_c |= a.starts_with('-') && !a.starts_with("--") && a.contains('c');
            if a == "-s" {
                unread(
                    out,
                    format!("Runs a `{}` script read from its input.", seg.program),
                );
            }
            i += 1;
            continue;
        }
        operand = Some(&seg.args[i]);
        break;
    }
    let redirected = seg.raw.contains("<<") || seg.raw.contains('<');
    match (saw_c, operand) {
        (true, Some(script)) => {
            for inner in split_segments(script) {
                expand_one(inner, depth + 1, budget, out);
            }
        }
        (true, None) => unread(
            out,
            format!("Runs `{} -c` with no script Tervin can see.", seg.program),
        ),
        (false, Some(path)) => unread(
            out,
            format!(
                "Runs the script `{path}` with `{}`, which Tervin does not read.",
                seg.program
            ),
        ),
        // Fed by a pipe is the join's business, which `classify_pipeline` judges, so a
        // command's own tier stays the tier it would have on its own.
        (false, None) if redirected => unread(
            out,
            format!(
                "Runs whatever reaches `{}` on its input, which Tervin does not read.",
                seg.program
            ),
        ),
        (false, None) => {}
    }
}

/// Whether `raw` holds `$(…)` or a backtick inside double quotes, which the splitter
/// keeps as text and the shell still runs. Inside single quotes both are literal.
fn double_quoted_substitution(raw: &str) -> bool {
    let mut quote: Option<char> = None;
    let mut escaped = false;
    let chars: Vec<char> = raw.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        if escaped {
            escaped = false;
            continue;
        }
        match (quote, c) {
            (Some('\''), '\'') => quote = None,
            (Some('\''), _) => {}
            (_, '\\') => escaped = true,
            (None, '\'' | '"') => quote = Some(c),
            (Some('"'), '"') => quote = None,
            (Some('"'), '`') => return true,
            (Some('"'), '$') if chars.get(i + 1) == Some(&'(') => return true,
            _ => {}
        }
    }
    false
}

/// A finding produced by one built-in rule.
struct Finding {
    rule: &'static str,
    level: RiskLevel,
    categories: &'static [RiskCategory],
    reason: String,
    side_effects: Vec<String>,
}

/// Paths whose contents are credentials or key material.
const CREDENTIAL_MARKERS: [&str; 12] = [
    ".ssh/",
    "id_rsa",
    "id_ed25519",
    "authorized_keys",
    ".aws/credentials",
    ".kube/config",
    ".netrc",
    ".npmrc",
    ".pypirc",
    "secrets.",
    "credentials.json",
    ".env",
];

/// Words that indicate a shared or production environment.
const PRODUCTION_MARKERS: [&str; 6] = ["prod", "production", "live", "master-db", "prd", "main-db"];

/// Classify one command line.
///
/// `cwd` is used only to describe side effects; nothing is read from disk.
pub fn classify(command: &str, cwd: &str) -> RiskAssessment {
    assess(&split_segments(command), cwd)
}

/// Classify segments that have already been split.
///
/// The whole of `classify` except the split, so that a caller wanting one
/// segment's own verdict — [`inspect`] does — reaches the same rules and the same
/// aggregation rather than a second copy of them. A second copy would drift, and
/// the drift would be between what a surface shows and what the gate decides.
fn assess(segments: &[Segment], cwd: &str) -> RiskAssessment {
    if segments.is_empty() {
        return RiskAssessment::benign();
    }

    // Every rule reads what runs, wrappers looked through; what could not be read is a
    // finding of its own. See [`expand`].
    let expanded = expand(segments.to_vec());
    let mut findings: Vec<Finding> = expanded.opaque;
    let segments = expanded.segments.as_slice();
    let mut any_unparsed = false;

    for seg in segments {
        any_unparsed |= seg.unparsed;
        findings.extend(classify_segment(seg, cwd));
    }
    // The rules that read the joins rather than the commands. They live here, with the
    // per-command rules, because everything that calls `assess` — the gate, and the
    // strip a user reads before pressing Return — has to reach the same verdict, and a
    // check bolted onto one caller is a second classifier however short it is.
    findings.extend(classify_pipeline(segments));

    if findings.is_empty() {
        if any_unparsed {
            return RiskAssessment::unclassifiable(
                "Tervin could not fully parse this command line, so its effects are unverified.",
            );
        }
        return RiskAssessment::benign();
    }

    // The whole line is as risky as its most dangerous part.
    let level = findings
        .iter()
        .map(|f| f.level)
        .max()
        .unwrap_or(RiskLevel::Low);

    let mut categories: Vec<RiskCategory> = findings
        .iter()
        .flat_map(|f| f.categories.iter().copied())
        .collect();
    categories.sort();
    categories.dedup();

    let mut reasons: Vec<String> = findings.iter().map(|f| f.reason.clone()).collect();
    reasons.dedup();
    if any_unparsed {
        reasons.push(
            "Part of this command line could not be parsed; other effects may not be listed."
                .to_string(),
        );
    }

    let mut side_effects: Vec<String> = findings
        .iter()
        .flat_map(|f| f.side_effects.iter().cloned())
        .collect();
    side_effects.dedup();

    RiskAssessment {
        level,
        categories,
        reasons,
        side_effects,
        matched_rule: findings.first().map(|f| f.rule.to_string()),
        // Tervin gates commands it is asked to run itself, so this assessment is
        // enforceable. Callers that only observe an action override this.
        enforceable: true,
    }
}

fn classify_segment(seg: &Segment, cwd: &str) -> Vec<Finding> {
    let mut out: Vec<Finding> = Vec::new();
    let program = seg.program.as_str();

    // --- privilege escalation -------------------------------------------
    if matches!(program, "sudo" | "doas" | "su" | "pkexec") {
        out.push(Finding {
            rule: "privilege.escalation",
            level: RiskLevel::Critical,
            categories: &[RiskCategory::Privilege],
            reason: format!("Runs with elevated privileges via `{program}`."),
            side_effects: vec![
                "Can modify any file on the system, outside this project.".to_string()
            ],
        });
    }

    // --- destructive deletion --------------------------------------------
    if program == "find" && seg.has_flag(&["-delete"]) {
        out.push(Finding {
            rule: "destructive.find_delete",
            level: RiskLevel::High,
            categories: &[RiskCategory::Destructive],
            reason: "Deletes every file the search matches.".to_string(),
            side_effects: vec!["Files are removed without being moved to the Trash.".to_string()],
        });
    }
    if program == "rm" {
        let recursive = seg.has_short('r') || seg.has_short('R') || seg.has_flag(&["--recursive"]);
        let forced = seg.has_short('f') || seg.has_flag(&["--force"]);
        let targets: Vec<&String> = seg.args.iter().filter(|a| !a.starts_with('-')).collect();
        let catastrophic = targets.iter().any(|t| {
            let t = t.trim_end_matches('/');
            matches!(t, "/" | "~" | "" | "/*" | "$HOME" | "~/*") || t == cwd.trim_end_matches('/')
        });

        if catastrophic {
            out.push(Finding {
                rule: "destructive.rm.root",
                level: RiskLevel::Critical,
                categories: &[RiskCategory::Destructive],
                reason: "Deletes a root, home, or whole-project path.".to_string(),
                side_effects: vec!["Irreversible. Not recoverable through Git.".to_string()],
            });
        } else if recursive || forced {
            out.push(Finding {
                rule: "destructive.rm",
                level: RiskLevel::High,
                categories: &[RiskCategory::Destructive],
                reason: format!(
                    "Deletes {} without confirmation.",
                    if recursive {
                        "directories recursively"
                    } else {
                        "files forcibly"
                    }
                ),
                side_effects: vec![
                    "Untracked and ignored files are not recoverable through Git.".to_string(),
                ],
            });
        }
    }

    if matches!(program, "shred" | "mkfs" | "fdisk" | "diskutil")
        || (program == "dd" && seg.has_arg_prefix("of=/dev/"))
    {
        out.push(Finding {
            rule: "destructive.device",
            level: RiskLevel::Critical,
            categories: &[RiskCategory::Destructive, RiskCategory::SystemConfig],
            reason: format!("`{program}` writes directly to a device or filesystem."),
            side_effects: vec!["Can destroy a disk or partition irrecoverably.".to_string()],
        });
    }

    // --- git history -------------------------------------------------------
    if program == "git" {
        match seg.subcommand() {
            Some("push") => {
                let lease = seg.has_flag(&["--force-with-lease"])
                    || seg.has_arg_prefix("--force-with-lease=");
                let force = seg.has_flag(&["--force", "-f"]) || seg.has_flag(&["--mirror"]);
                if force {
                    out.push(Finding {
                        rule: "git.force_push",
                        level: RiskLevel::Critical,
                        categories: &[RiskCategory::GitHistory, RiskCategory::Network],
                        reason: "Force-pushes, overwriting remote history.".to_string(),
                        side_effects: vec![
                            "Discards commits on the remote that others may already have."
                                .to_string(),
                        ],
                    });
                } else if lease {
                    // Safer, because it refuses when the remote moved — but it
                    // still rewrites published history.
                    out.push(Finding {
                        rule: "git.force_push_with_lease",
                        level: RiskLevel::High,
                        categories: &[RiskCategory::GitHistory, RiskCategory::Network],
                        reason: "Force-pushes with a lease, rewriting remote history.".to_string(),
                        side_effects: vec![
                            "Refuses if the remote moved, but still replaces published commits."
                                .to_string(),
                        ],
                    });
                }
            }
            Some("reset") if seg.has_flag(&["--hard"]) => out.push(Finding {
                rule: "git.reset_hard",
                level: RiskLevel::High,
                categories: &[RiskCategory::GitHistory, RiskCategory::Destructive],
                reason: "Discards all uncommitted changes in the working tree.".to_string(),
                side_effects: vec!["Uncommitted work is unrecoverable.".to_string()],
            }),
            Some("clean") if seg.has_short('f') || seg.has_short('x') || seg.has_short('d') => out
                .push(Finding {
                    rule: "git.clean",
                    level: RiskLevel::High,
                    categories: &[RiskCategory::Destructive],
                    reason: "Deletes untracked files from the working tree.".to_string(),
                    side_effects: vec![
                        "Untracked files were never in Git and cannot be restored.".to_string()
                    ],
                }),
            Some("rebase")
                if !seg.has_flag(&["--abort", "--continue", "--skip", "--quit", "--edit-todo"]) =>
            {
                out.push(Finding {
                    rule: "git.rebase",
                    level: RiskLevel::High,
                    categories: &[RiskCategory::GitHistory],
                    reason: "Rewrites commit history.".to_string(),
                    side_effects: vec![
                        "Changes commit identities; published branches will diverge.".to_string(),
                    ],
                })
            }
            Some("filter-branch") | Some("filter-repo") => out.push(Finding {
                rule: "git.filter_branch",
                level: RiskLevel::Critical,
                categories: &[RiskCategory::GitHistory, RiskCategory::Destructive],
                reason: "Rewrites the entire repository history.".to_string(),
                side_effects: vec!["Every commit hash changes.".to_string()],
            }),
            _ => {}
        }
    }

    // --- databases ---------------------------------------------------------
    let db_destructive = [
        "drop database",
        "drop table",
        "truncate table",
        "drop schema",
    ]
    .iter()
    .any(|p| seg.text_contains(p));
    let delete_without_where = seg.text_contains("delete from") && !seg.text_contains(" where ");

    if db_destructive || delete_without_where {
        out.push(Finding {
            rule: "database.destructive",
            level: RiskLevel::Critical,
            categories: &[RiskCategory::Database, RiskCategory::Destructive],
            reason: if delete_without_where {
                "Deletes every row from a table: the statement has no WHERE clause.".to_string()
            } else {
                "Drops or truncates database objects.".to_string()
            },
            side_effects: vec!["Data loss is not recoverable without a backup.".to_string()],
        });
    }
    if matches!(program, "dropdb" | "dropuser")
        || (program == "redis-cli"
            && (seg.text_contains("flushall") || seg.text_contains("flushdb")))
    {
        out.push(Finding {
            rule: "database.destructive.tool",
            level: RiskLevel::Critical,
            categories: &[RiskCategory::Database, RiskCategory::Destructive],
            reason: format!("`{program}` destroys stored data."),
            side_effects: vec!["Data loss is not recoverable without a backup.".to_string()],
        });
    }

    // --- production deployment ---------------------------------------------
    let deploy_tool = matches!(
        program,
        "terraform"
            | "pulumi"
            | "kubectl"
            | "helm"
            | "serverless"
            | "vercel"
            | "flyctl"
            | "fly"
            | "heroku"
            | "eb"
            | "ansible-playbook"
            | "octo"
            | "aws"
    );
    let mentions_prod = PRODUCTION_MARKERS.iter().any(|m| {
        seg.args.iter().any(|a| a.to_ascii_lowercase().contains(m))
            || seg
                .env
                .iter()
                .any(|(_, v)| v.to_ascii_lowercase().contains(m))
    });
    let applying = seg.args.iter().any(|a| {
        matches!(
            a.as_str(),
            "apply" | "deploy" | "destroy" | "up" | "delete" | "rollout" | "promote"
        )
    });

    if deploy_tool && applying && mentions_prod {
        out.push(Finding {
            rule: "production.deploy",
            level: RiskLevel::Critical,
            categories: &[RiskCategory::Production, RiskCategory::Network],
            reason: format!("`{program}` targets what looks like a production environment."),
            side_effects: vec!["Affects a shared, live environment.".to_string()],
        });
    } else if deploy_tool && applying {
        out.push(Finding {
            rule: "deploy.apply",
            level: RiskLevel::High,
            categories: &[RiskCategory::Production, RiskCategory::Network],
            reason: format!("`{program}` changes deployed infrastructure."),
            side_effects: vec!["Affects an environment outside this machine.".to_string()],
        });
    }
    if program == "terraform" && seg.args.iter().any(|a| a == "destroy") {
        out.push(Finding {
            rule: "production.destroy",
            level: RiskLevel::Critical,
            categories: &[RiskCategory::Production, RiskCategory::Destructive],
            reason: "Destroys managed infrastructure.".to_string(),
            side_effects: vec!["Tears down real resources.".to_string()],
        });
    }

    // --- credentials --------------------------------------------------------
    if CREDENTIAL_MARKERS.iter().any(|m| seg.text_contains(m)) {
        out.push(Finding {
            rule: "credentials.access",
            level: RiskLevel::High,
            categories: &[RiskCategory::Credentials],
            reason: "Touches a path that normally holds credentials or key material.".to_string(),
            side_effects: vec![
                "Secrets could be read, changed, or copied somewhere else.".to_string()
            ],
        });
    }
    if matches!(program, "ssh-keygen" | "ssh-add")
        || (program == "security" && seg.text_contains("find-generic-password"))
        || (program == "gpg" && seg.text_contains("export-secret"))
    {
        out.push(Finding {
            rule: "credentials.keys",
            level: RiskLevel::High,
            categories: &[RiskCategory::Credentials],
            reason: format!("`{program}` reads or modifies key material."),
            side_effects: vec!["Can change how this machine authenticates.".to_string()],
        });
    }

    // --- network and remote code -------------------------------------------
    let fetcher = matches!(program, "curl" | "wget" | "http" | "httpie");
    if fetcher {
        let uploads = seg.has_flag(&["-T", "--upload-file"])
            || seg
                .args
                .iter()
                .any(|a| a.starts_with("@") || a.contains("=@"))
            || seg.has_flag(&["-F", "--form"]);
        if uploads {
            out.push(Finding {
                rule: "network.upload",
                level: RiskLevel::High,
                categories: &[RiskCategory::Network],
                reason: "Uploads local file contents to a remote host.".to_string(),
                side_effects: vec!["Local data leaves this machine.".to_string()],
            });
        }
    }
    if matches!(program, "scp" | "rsync" | "sftp") {
        out.push(Finding {
            rule: "network.transfer",
            level: RiskLevel::Moderate,
            categories: &[RiskCategory::Network],
            reason: format!("`{program}` copies files between machines."),
            side_effects: vec!["Data may leave or overwrite a remote host.".to_string()],
        });
    }

    // --- publishing ---------------------------------------------------------
    let publishing = match program {
        "npm" | "pnpm" | "yarn" => seg.subcommand() == Some("publish"),
        "cargo" => seg.subcommand() == Some("publish"),
        "twine" => seg.subcommand() == Some("upload"),
        "gem" => seg.subcommand() == Some("push"),
        "docker" | "podman" => seg.subcommand() == Some("push"),
        "gh" => seg.args.iter().any(|a| a == "release"),
        _ => false,
    };
    if publishing {
        out.push(Finding {
            rule: "publishing.release",
            level: RiskLevel::High,
            categories: &[RiskCategory::Publishing, RiskCategory::Network],
            reason: format!("Publishes an artefact with `{program}`."),
            side_effects: vec![
                "Published versions are public and usually cannot be withdrawn.".to_string(),
            ],
        });
    }

    // --- process control ----------------------------------------------------
    if matches!(program, "killall" | "pkill")
        || (program == "kill" && seg.has_flag(&["-9", "-KILL"]))
    {
        out.push(Finding {
            rule: "process.terminate",
            level: RiskLevel::Moderate,
            categories: &[RiskCategory::ProcessControl],
            reason: format!("`{program}` terminates processes by name or signal."),
            side_effects: vec![
                "May stop processes outside this session, including unsaved work.".to_string(),
            ],
        });
    }

    // --- system configuration ----------------------------------------------
    let system_paths = ["/etc/", "/usr/", "/System/", "/Library/", "/boot/", "/var/"];
    if matches!(program, "chmod" | "chown" | "chgrp")
        && (seg
            .args
            .iter()
            .any(|a| system_paths.iter().any(|p| a.starts_with(p)))
            || seg.has_flag(&["777"])
            || seg.args.iter().any(|a| a == "777"))
    {
        out.push(Finding {
            rule: "system.permissions",
            level: RiskLevel::High,
            categories: &[RiskCategory::SystemConfig],
            reason: "Changes permissions on system paths or grants world-write access.".to_string(),
            side_effects: vec!["Can weaken system security or break the OS.".to_string()],
        });
    }

    out
}

/// The rules that no single command triggers.
///
/// One rule so far: `curl … | sh`, which is remote code execution and is invisible to
/// every per-command rule, because a download is a download and a shell is a shell.
/// A line is cut into its pipelines first — `curl a.sh; sh b.sh` executes nothing that
/// arrived over the network, and reading the whole line at once would say it did.
///
/// **What it does not catch**, so nobody has to rediscover it: a download written to a
/// file and run afterwards (`curl -o i.sh …; sh i.sh`) is the same act through a
/// filename, and matching it would mean tracking a path from one command to another.
/// The piped form is the one that gets pasted from a web page.
fn classify_pipeline(segments: &[Segment]) -> Vec<Finding> {
    let mut out = Vec::new();
    let mut run: Vec<&Segment> = Vec::new();

    let judge = |run: &[&Segment], out: &mut Vec<Finding>| match piped_remote_execution(run) {
        Some(finding) => out.push(finding),
        // Not a download, and still a shell running text Tervin never saw.
        // Only a pipe whose source is in this run: judging one command alone, its input
        // comes from outside, and that join is the whole line's to report.
        None if run.first().is_some_and(|f| !f.piped_from_previous)
            && run
                .iter()
                .skip(1)
                .any(|s| s.piped_from_previous && runs_its_input(s)) =>
        {
            out.push(Finding {
                rule: "execution.piped_script",
                level: RiskLevel::High,
                categories: &[],
                reason: "Runs, as a shell script, whatever the command before it prints."
                    .to_string(),
                side_effects: vec!["Unknown: Tervin could not read what this runs.".to_string()],
            })
        }
        None => {}
    };
    for seg in segments {
        if !seg.piped_from_previous && !run.is_empty() {
            judge(&run, &mut out);
            run.clear();
        }
        run.push(seg);
    }
    judge(&run, &mut out);
    out
}

/// Whether a shell in a pipeline runs whatever reaches its input: no `-c` script and
/// no script file named.
fn runs_its_input(seg: &Segment) -> bool {
    if !SHELLS.contains(&seg.program.as_str()) {
        return false;
    }
    let mut i = 0;
    while i < seg.args.len() {
        let a = seg.args[i].as_str();
        if a == "--" {
            return seg.args.get(i + 1).is_none();
        }
        if matches!(a, "-o" | "+o" | "-O" | "+O") {
            i += 2;
            continue;
        }
        if (a.starts_with('-') || a.starts_with('+')) && a.len() > 1 {
            if a.starts_with('-') && !a.starts_with("--") && a.contains('c') {
                return false;
            }
            i += 1;
            continue;
        }
        // A script file is named: it runs that, not its input.
        return false;
    }
    true
}

/// The download-and-execute shape within one pipeline.
fn piped_remote_execution(pipeline: &[&Segment]) -> Option<Finding> {
    let fetches = pipeline
        .iter()
        .position(|s| matches!(s.program.as_str(), "curl" | "wget" | "fetch"));
    let executes = pipeline.iter().rposition(|s| {
        matches!(
            s.program.as_str(),
            "sh" | "bash" | "zsh" | "python" | "python3" | "ruby" | "perl" | "node"
        )
    });

    // Order decides what this is. Downloaded bytes reaching an interpreter is remote
    // code execution; an interpreter's output reaching `curl` is an upload, which is
    // `network.upload`'s business and not this rule's.
    match (fetches, executes) {
        (Some(f), Some(e)) if e > f => Some(Finding {
            rule: "network.remote_execution",
            level: RiskLevel::Critical,
            categories: &[RiskCategory::Network],
            reason: "Downloads a script from the network and executes it immediately.".to_string(),
            side_effects: vec![
                "Runs code nobody has read, with this account's privileges.".to_string()
            ],
        }),
        _ => None,
    }
}
