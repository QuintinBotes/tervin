//! Which pattern a launch runs under, and which handoff rule a Role's launch follows
//! (spec 012).
//!
//! **Pure, and that is the whole design.** Every function here takes the facts the
//! caller already read (the Spec's mode, whether its plan is filed, the launched Role's
//! rule lines, the project's Roles and their tool sets) and returns a value. No file, no
//! database, no model: the launch preview calls this on every change to the form, and
//! two previews of one launch must say the same sentence, which only a function of its
//! inputs can promise.
//!
//! Nothing here launches, proposes or enforces anything. The pattern is a sentence the
//! modal draws and chooses nothing from. A Thread's tool set is its Role's, with no
//! Rules subtraction (plan.md D12), and nothing checks a call against it yet (D17).

use serde::Serialize;
use std::collections::BTreeSet;
use tervin_core::ToolKind;

/// When a Role's rule hands off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum When {
    /// The maker's Thread's newest Block finished, exited 0 and reported tests passing
    /// and none failing. Not a `test.completed`: an event and a Block share no order, so
    /// an event cannot say a later run did not fail (plan.md D15).
    TestsPass,
    /// `thread.completed`. A rule naming no condition means this one.
    ThreadEnds,
}

/// One line of a Role's `handoff_rules`, read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HandoffRule {
    /// `to <Role name>`, with its condition. The name is as written: whether a Role
    /// carries it is the project's question, answered in [`pattern`].
    To { role: String, when: When },
    /// A line this parser does not understand, kept verbatim so it can be quoted back
    /// rather than guessed at.
    Unreadable { text: String },
}

/// Read one rule line.
///
/// Three forms and no others: `to <Role> when tests pass`, `to <Role> when the Thread
/// ends`, and `to <Role>`, which means the second. The keywords are matched without case
/// because people type them both ways; the Role name is kept as written. A line with
/// some other `when` clause is unreadable rather than a Role named "Reviewer when the
/// build is green", which would be reported as a missing Role and send the reader to
/// the wrong fix.
pub fn parse_rule(line: &str) -> HandoffRule {
    let text = line.trim();
    let unreadable = || HandoffRule::Unreadable {
        text: text.to_string(),
    };
    let Some(rest) = cut(text, "to ", true).map(str::trim) else {
        return unreadable();
    };
    let (role, when) = if let Some(role) = cut(rest, " when tests pass", false) {
        (role, When::TestsPass)
    } else if let Some(role) = cut(rest, " when the thread ends", false) {
        (role, When::ThreadEnds)
    } else if format!(" {rest} ").to_ascii_lowercase().contains(" when ") {
        return unreadable();
    } else {
        (rest, When::ThreadEnds)
    };
    let role = role.trim();
    if role.is_empty() {
        return unreadable();
    }
    HandoffRule::To {
        role: role.to_string(),
        when,
    }
}

/// `text` without an ASCII keyword at its start or its end, ignoring case. ASCII-only
/// folding, so the cut is at the same byte in the original, and `get` refuses a cut
/// that would land inside a character rather than panicking on it.
fn cut<'a>(text: &'a str, keyword: &str, at_start: bool) -> Option<&'a str> {
    let at = if at_start {
        keyword.len()
    } else {
        text.len().checked_sub(keyword.len())?
    };
    let (head, tail) = (text.get(..at)?, text.get(at..)?);
    let (matched, kept) = if at_start { (head, tail) } else { (tail, head) };
    matched.eq_ignore_ascii_case(keyword).then_some(kept)
}

/// A Role of the project, as far as the coordinator needs it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RoleTools {
    pub name: String,
    pub tools: BTreeSet<ToolKind>,
}

/// What a launch knows about itself when it asks which pattern it is.
///
/// No count of the Tasks a plan filed beside this one: sharing a plan says nothing about
/// whether they depend on each other, and no dependency is recorded (plan.md D11).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Launch {
    /// The runtime's name as the person reads it, "Claude Code".
    pub runtime: String,
    /// The launched Role's name, when one is chosen.
    pub role: Option<String>,
    /// The launched Role's `handoff_rules`, as stored.
    pub rules: Vec<String>,
    /// The Task's Spec is `supervised_multi_agent`.
    pub supervised: bool,
    /// A plan has been approved for that Spec.
    pub plan_filed: bool,
    /// Every Role in the project, with its tool set.
    pub roles: Vec<RoleTools>,
}

/// The four patterns. Their wire words are the launch preview's `pattern.kind`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PatternKind {
    MakerChecker,
    Handoff,
    Plan,
    Single,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct CoordinationPlan {
    pub kind: PatternKind,
    /// The sentence the launch modal draws, in spec 002's form.
    pub sentence: String,
    /// Rules that read and are not followed, one sentence each: a rule naming no Role
    /// in this project, and every rule after the one followed.
    pub warnings: Vec<String>,
}

/// A Role's rule lines, read once, so the rule followed and the warnings about the
/// others come from one pass and cannot disagree.
struct Read<'a> {
    followed: Option<(&'a RoleTools, When)>,
    warnings: Vec<String>,
    unreadable: Vec<String>,
}

fn read_rules<'a>(rules: &[String], roles: &'a [RoleTools]) -> Read<'a> {
    let mut read = Read {
        followed: None,
        warnings: Vec::new(),
        unreadable: Vec::new(),
    };
    for line in rules.iter().filter(|line| !line.trim().is_empty()) {
        match parse_rule(line) {
            HandoffRule::Unreadable { text } => read.unreadable.push(text),
            HandoffRule::To { role, when } => {
                match (roles.iter().find(|r| r.name == role), read.followed) {
                    (None, _) => read.warnings.push(format!(
                        "rule '{}' names no Role in this project",
                        line.trim()
                    )),
                    (Some(target), None) => read.followed = Some((target, when)),
                    (Some(_), Some(_)) => read.warnings.push(format!(
                        "rule '{}' is not followed: this build follows only the first rule \
                         that names a Role in this project",
                        line.trim()
                    )),
                }
            }
        }
    }
    read
}

/// The rule a launch under this Role follows: the first line that reads and names a
/// Role in the project, whatever that Role may do. The one contract the launch preview
/// and a handoff proposal both read, so the two never name different Roles (plan.md
/// D13). Later rules are kept, and [`pattern`] names each as not followed.
pub fn handoff_target<'a>(
    rules: &[String],
    roles: &'a [RoleTools],
) -> Option<(&'a RoleTools, When)> {
    read_rules(rules, roles).followed
}

/// Which pattern a launch runs under.
///
/// The followed rule decides first: maker-checker when its Role holds no `edit`, a
/// handoff when it does. Without one, a supervised Spec with no filed plan is plan-first,
/// and anything else is a single agent.
pub fn pattern(launch: &Launch) -> CoordinationPlan {
    let read = read_rules(&launch.rules, &launch.roles);
    let who = match &launch.role {
        Some(role) => format!("{role} on {}", launch.runtime),
        None => format!("{} with no Role", launch.runtime),
    };
    let (kind, mut sentence) = if let Some((target, when)) = read.followed {
        let when = match when {
            When::TestsPass => "when tests pass",
            When::ThreadEnds => "when the Thread ends",
        };
        // The Role's set, not what the agent will do: on Codex a Role without edit is
        // not held yet (T023), so "read-only" would describe an outcome nobody checked.
        let (kind, label, then) = if target.tools.contains(&ToolKind::Edit) {
            (
                PatternKind::Handoff,
                "Handoff",
                format!("{} {when}", target.name),
            )
        } else {
            (
                PatternKind::MakerChecker,
                "Maker-checker",
                format!("{}, whose Role holds no edit, {when}", target.name),
            )
        };
        let by = launch.role.as_deref().unwrap_or_default();
        // Both clauses stay while D17 and D21 do: nothing checks a call against a Role's
        // tools, and nothing proposes or launches the handoff this sentence describes.
        (
            kind,
            format!(
                "{label}: {who}, then {then}, by the {by} role's rule. Change the rule in \
                 Settings. A Role's tools are not enforced yet. This build does not yet \
                 propose or launch a handoff."
            ),
        )
    } else if launch.supervised && !launch.plan_filed {
        (
            PatternKind::Plan,
            "Plan first: this Spec is supervised and no plan is filed; this launch proposes \
             one."
                .to_string(),
        )
    } else {
        (
            PatternKind::Single,
            format!("Single agent: {who}; a person gives the verdict."),
        )
    };

    if !read.unreadable.is_empty() {
        let quoted: Vec<String> = read.unreadable.iter().map(|t| format!("'{t}'")).collect();
        let noun = if read.unreadable.len() == 1 {
            "rule"
        } else {
            "rules"
        };
        sentence.push_str(&format!(
            " {} {noun} not understood: {}",
            read.unreadable.len(),
            quoted.join(", ")
        ));
    }

    CoordinationPlan {
        kind,
        sentence,
        warnings: read.warnings,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ToolKind::*;

    fn set(kinds: &[ToolKind]) -> BTreeSet<ToolKind> {
        kinds.iter().copied().collect()
    }

    fn role(name: &str, tools: &[ToolKind]) -> RoleTools {
        RoleTools {
            name: name.into(),
            tools: set(tools),
        }
    }

    /// A Coder on Claude Code in a project with a Coder, a read-only Reviewer and a
    /// Fixer who may edit, under a single-agent Spec, from no plan.
    fn coder(rules: &[&str]) -> Launch {
        Launch {
            runtime: "Claude Code".into(),
            role: Some("Coder".into()),
            rules: rules.iter().map(|r| r.to_string()).collect(),
            supervised: false,
            plan_filed: false,
            roles: vec![
                role("Coder", &ToolKind::ALL),
                role("Reviewer", &[Read, Shell]),
                role("Fixer", &[Read, Edit, Shell]),
            ],
        }
    }

    #[test]
    fn to_reviewer_when_tests_pass_parses() {
        assert_eq!(
            parse_rule("to Reviewer when tests pass"),
            HandoffRule::To {
                role: "Reviewer".into(),
                when: When::TestsPass
            }
        );
        assert_eq!(
            parse_rule("  To Reviewer When Tests Pass "),
            HandoffRule::To {
                role: "Reviewer".into(),
                when: When::TestsPass
            },
            "the keywords are read without case and the line without its edges"
        );
        assert_eq!(
            parse_rule("to Reviewer when the Thread ends"),
            HandoffRule::To {
                role: "Reviewer".into(),
                when: When::ThreadEnds
            }
        );
    }

    #[test]
    fn to_reviewer_alone_means_when_the_thread_ends() {
        assert_eq!(
            parse_rule("to Reviewer"),
            HandoffRule::To {
                role: "Reviewer".into(),
                when: When::ThreadEnds
            }
        );
        assert_eq!(
            parse_rule("to Senior Reviewer"),
            HandoffRule::To {
                role: "Senior Reviewer".into(),
                when: When::ThreadEnds
            },
            "a Role name may hold a space"
        );
    }

    #[test]
    fn an_unreadable_line_is_kept_verbatim_as_unreadable() {
        for line in [
            "Reviewer when tests pass",
            "to Reviewer when the build is green",
            "to  when tests pass",
            "to",
            "hand it over",
        ] {
            assert_eq!(
                parse_rule(line),
                HandoffRule::Unreadable {
                    text: line.trim().to_string()
                },
                "{line:?} was read as something"
            );
        }
    }

    #[test]
    fn a_rule_naming_a_role_that_cannot_edit_is_maker_checker() {
        let plan = pattern(&coder(&["to Reviewer when tests pass"]));
        assert_eq!(plan.kind, PatternKind::MakerChecker);
        assert_eq!(
            plan.sentence,
            "Maker-checker: Coder on Claude Code, then Reviewer, whose Role holds no edit, \
             when tests pass, by the Coder role's rule. Change the rule in Settings. A Role's \
             tools are not enforced yet. This build does not yet propose or launch a handoff."
        );
        assert!(plan.warnings.is_empty());
    }

    #[test]
    fn a_rule_naming_a_role_that_can_edit_is_handoff() {
        let plan = pattern(&coder(&["to Fixer"]));
        assert_eq!(plan.kind, PatternKind::Handoff);
        assert_eq!(
            plan.sentence,
            "Handoff: Coder on Claude Code, then Fixer when the Thread ends, by the Coder \
             role's rule. Change the rule in Settings. A Role's tools are not enforced yet. \
             This build does not yet propose or launch a handoff."
        );
        // The first rule followed decides, whatever the later ones' Roles may do.
        let both = pattern(&coder(&["to Fixer", "to Reviewer when tests pass"]));
        assert_eq!(both.kind, PatternKind::Handoff);
    }

    #[test]
    fn the_first_readable_rule_naming_a_role_is_the_one_followed_and_later_ones_are_named() {
        // D13's input: the preview took Reviewer and a card reading the lines in order
        // took Fixer. One contract now, the first line that reads and names a Role here.
        let launch = coder(&[
            "nonsense",
            "to Auditor",
            "to Fixer when the Thread ends",
            "to Reviewer when tests pass",
        ]);
        let target = handoff_target(&launch.rules, &launch.roles).expect("Fixer is a Role here");
        assert_eq!(
            (target.0.name.as_str(), target.1),
            ("Fixer", When::ThreadEnds)
        );
        let plan = pattern(&launch);
        assert_eq!(plan.kind, PatternKind::Handoff, "{}", plan.sentence);
        assert!(plan.sentence.contains("then Fixer"), "{}", plan.sentence);
        assert_eq!(
            plan.warnings,
            [
                "rule 'to Auditor' names no Role in this project",
                "rule 'to Reviewer when tests pass' is not followed: this build follows only \
                 the first rule that names a Role in this project",
            ]
        );
        assert_eq!(handoff_target(&["to Auditor".into()], &launch.roles), None);
    }

    #[test]
    fn a_task_from_a_plan_is_never_called_independent() {
        // Three Tasks one plan filed, whose bodies may say each needs the one before:
        // sharing a plan says nothing about independence (D11).
        let mut launch = coder(&[]);
        launch.supervised = true;
        launch.plan_filed = true;
        let plan = pattern(&launch);
        assert_eq!(plan.kind, PatternKind::Single);
        assert!(
            !plan.sentence.to_lowercase().contains("independent"),
            "{}",
            plan.sentence
        );
    }

    #[test]
    fn a_maker_checker_sentence_describes_the_targets_role_and_not_its_outcome() {
        // On Codex a Role without edit is not held yet (T023), so "(read-only)" would
        // describe an outcome; the Role's own set is what is known.
        let plan = pattern(&coder(&["to Reviewer when tests pass"]));
        assert_eq!(plan.kind, PatternKind::MakerChecker);
        assert!(
            plan.sentence
                .contains("then Reviewer, whose Role holds no edit, when tests pass"),
            "{}",
            plan.sentence
        );
        assert!(!plan.sentence.contains("read-only"), "{}", plan.sentence);
    }

    #[test]
    fn a_supervised_spec_with_no_filed_plan_is_plan_first() {
        let mut launch = coder(&[]);
        launch.supervised = true;
        let plan = pattern(&launch);
        assert_eq!(plan.kind, PatternKind::Plan);
        assert_eq!(
            plan.sentence,
            "Plan first: this Spec is supervised and no plan is filed; this launch proposes one."
        );
        launch.plan_filed = true;
        assert_eq!(pattern(&launch).kind, PatternKind::Single);
    }

    #[test]
    fn otherwise_single() {
        let plan = pattern(&coder(&[]));
        assert_eq!(plan.kind, PatternKind::Single);
        assert_eq!(
            plan.sentence,
            "Single agent: Coder on Claude Code; a person gives the verdict."
        );
        let mut nobody = coder(&[]);
        nobody.role = None;
        assert_eq!(
            pattern(&nobody).sentence,
            "Single agent: Claude Code with no Role; a person gives the verdict.",
            "no Role is said, not left out"
        );
    }

    #[test]
    fn a_rule_naming_a_role_that_does_not_exist_is_single_with_a_warning_naming_the_rule() {
        let plan = pattern(&coder(&["to Auditor when tests pass"]));
        assert_eq!(plan.kind, PatternKind::Single);
        assert_eq!(
            plan.warnings,
            ["rule 'to Auditor when tests pass' names no Role in this project"]
        );
        assert!(
            !plan.sentence.contains("Auditor"),
            "a Role that does not exist was drawn as a step: {}",
            plan.sentence
        );
    }

    #[test]
    fn one_unreadable_rule_ends_the_sentence_with_its_text() {
        let plan = pattern(&coder(&["hand it over"]));
        assert_eq!(plan.kind, PatternKind::Single);
        assert!(
            plan.sentence
                .ends_with(" 1 rule not understood: 'hand it over'"),
            "{}",
            plan.sentence
        );
        let two = pattern(&coder(&["hand it over", "to Reviewer when green", ""]));
        assert!(
            two.sentence
                .ends_with(" 2 rules not understood: 'hand it over', 'to Reviewer when green'"),
            "a blank line is no rule, and each unreadable one is quoted: {}",
            two.sentence
        );
    }

    #[test]
    fn equal_inputs_give_equal_plans_and_sentences() {
        let mut supervised = coder(&[]);
        supervised.supervised = true;
        for launch in [
            coder(&["to Reviewer when tests pass"]),
            coder(&["to Fixer"]),
            coder(&["to Auditor", "nonsense"]),
            supervised,
            coder(&[]),
        ] {
            assert_eq!(pattern(&launch), pattern(&launch.clone()));
        }
    }
}
