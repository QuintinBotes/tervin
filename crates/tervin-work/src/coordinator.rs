//! Which pattern a launch runs under, and which tool kinds its Thread holds (spec 012).
//!
//! **Pure, and that is the whole design.** Every function here takes the facts the
//! caller already read (the Spec's mode, whether its plan is filed, the launched Role's
//! rule lines, the project's Roles and their tool sets, the Rules denials) and returns a
//! value. No file, no database, no model: the launch preview calls this on every change
//! to the form, and two previews of one launch must say the same sentence, which only a
//! function of its inputs can promise.
//!
//! Nothing here launches, proposes or enforces anything. The pattern is a sentence the
//! modal draws and chooses nothing from; the tool set is what the host is asked to hold,
//! and whether it held is the adapter's to say.

use std::collections::BTreeSet;
use tervin_core::ToolKind;

/// When a Role's rule hands off.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum When {
    /// A Block of the Thread reported no failed tests, or a `test.completed` did.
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
    /// Tasks filed by the same plan as this one that it does not depend on.
    pub independent_siblings: usize,
    /// Every Role in the project, with its tool set.
    pub roles: Vec<RoleTools>,
}

/// The five patterns, first match wins in this order of precedence.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PatternKind {
    MakerChecker,
    Handoff,
    Plan,
    FanOut,
    Single,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CoordinationPlan {
    pub kind: PatternKind,
    /// The sentence the launch modal draws, in spec 002's form.
    pub sentence: String,
    /// Rules that read and name no Role in this project, one sentence each.
    pub warnings: Vec<String>,
}

/// Which pattern a launch runs under.
///
/// Precedence, first match wins: a rule naming a Role whose set lacks `edit` is
/// maker-checker; one naming a Role that may edit is a handoff; a supervised Spec with no
/// filed plan is plan-first; two or more independent siblings from one plan is fan-out;
/// otherwise a single agent.
pub fn pattern(launch: &Launch) -> CoordinationPlan {
    let mut warnings = Vec::new();
    let mut unreadable = Vec::new();
    let mut targets = Vec::new();
    for line in launch.rules.iter().filter(|line| !line.trim().is_empty()) {
        match parse_rule(line) {
            HandoffRule::Unreadable { text } => unreadable.push(text),
            HandoffRule::To { role, when } => match launch.roles.iter().find(|r| r.name == role) {
                Some(target) => targets.push((target, when)),
                None => warnings.push(format!(
                    "rule '{}' names no Role in this project",
                    line.trim()
                )),
            },
        }
    }

    let who = match &launch.role {
        Some(role) => format!("{role} on {}", launch.runtime),
        None => format!("{} with no Role", launch.runtime),
    };
    let by = launch.role.as_deref().unwrap_or_default();
    let then = |kind: PatternKind, label: &str, target: &RoleTools, when: When| {
        let read_only = match kind {
            PatternKind::MakerChecker => " (read-only)",
            _ => "",
        };
        let when = match when {
            When::TestsPass => "when tests pass",
            When::ThreadEnds => "when the Thread ends",
        };
        format!(
            "{label}: {who}, then {}{read_only} {when}, by the {by} role's rule. Change the \
             rule in Settings.",
            target.name
        )
    };

    let checker = targets
        .iter()
        .find(|(target, _)| !target.tools.contains(&ToolKind::Edit));
    let (kind, mut sentence) = if let Some((target, when)) = checker {
        let kind = PatternKind::MakerChecker;
        (kind, then(kind, "Maker-checker", target, *when))
    } else if let Some((target, when)) = targets.first() {
        let kind = PatternKind::Handoff;
        (kind, then(kind, "Handoff", target, *when))
    } else if launch.supervised && !launch.plan_filed {
        (
            PatternKind::Plan,
            "Plan first: this Spec is supervised and no plan is filed; this launch proposes \
             one."
                .to_string(),
        )
    } else if launch.independent_siblings >= 2 {
        // Not "they merge as a set": that is spec 013's merge queue, which is not built,
        // and today each Task merges on its own verdict.
        (
            PatternKind::FanOut,
            format!(
                "Fan-out: one of {} independent Tasks from one plan; merging them as a set is \
                 spec 013's and not built, so each merges on its own verdict.",
                launch.independent_siblings + 1
            ),
        )
    } else {
        (
            PatternKind::Single,
            format!("Single agent: {who}; a person gives the verdict."),
        )
    };

    if !unreadable.is_empty() {
        let quoted: Vec<String> = unreadable.iter().map(|t| format!("'{t}'")).collect();
        let noun = if unreadable.len() == 1 {
            "rule"
        } else {
            "rules"
        };
        sentence.push_str(&format!(
            " {} {noun} not understood: {}",
            unreadable.len(),
            quoted.join(", ")
        ));
    }

    CoordinationPlan {
        kind,
        sentence,
        warnings,
    }
}

/// Why a kind is not in a Thread's set.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Source {
    /// The Role does not hold it.
    Role,
    /// A Rules policy denying the whole kind, by the rule's name.
    Rule { name: String },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Removed {
    pub kind: ToolKind,
    pub source: Source,
}

/// The kinds a Thread launches with, and every kind it does not, each with why.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThreadTools {
    pub kinds: BTreeSet<ToolKind>,
    pub removed: Vec<Removed>,
}

/// A Thread's set: the Role's, minus every kind a Rules denial covers.
///
/// Only ever a subtraction. Nothing outside the Role's set can enter it, so a profile, a
/// `.tervin/` file or a rule naming a kind the Role lacks narrows nothing and widens
/// nothing. A kind the Role lacks is credited to the Role even where a rule also denies
/// it, because the Role is where a person would change it.
pub fn thread_tools(role: &BTreeSet<ToolKind>, denied: &[(ToolKind, String)]) -> ThreadTools {
    let mut kinds = BTreeSet::new();
    let mut removed = Vec::new();
    for kind in ToolKind::ALL {
        let source = if !role.contains(&kind) {
            Some(Source::Role)
        } else {
            denied
                .iter()
                .find(|(denied, _)| *denied == kind)
                .map(|(_, name)| Source::Rule { name: name.clone() })
        };
        match source {
            Some(source) => removed.push(Removed { kind, source }),
            None => {
                kinds.insert(kind);
            }
        }
    }
    ThreadTools { kinds, removed }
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
            independent_siblings: 0,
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
            "Maker-checker: Coder on Claude Code, then Reviewer (read-only) when tests pass, \
             by the Coder role's rule. Change the rule in Settings."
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
             role's rule. Change the rule in Settings."
        );
        // Maker-checker outranks a handoff whatever order the rules are written in.
        let both = pattern(&coder(&["to Fixer", "to Reviewer when tests pass"]));
        assert_eq!(both.kind, PatternKind::MakerChecker);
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
    fn two_independent_siblings_from_one_plan_are_fan_out() {
        let mut launch = coder(&[]);
        launch.independent_siblings = 3;
        let plan = pattern(&launch);
        assert_eq!(plan.kind, PatternKind::FanOut);
        assert_eq!(
            plan.sentence,
            "Fan-out: one of 4 independent Tasks from one plan; merging them as a set is \
             spec 013's and not built, so each merges on its own verdict."
        );
        launch.independent_siblings = 1;
        assert_eq!(
            pattern(&launch).kind,
            PatternKind::Single,
            "one sibling is a pair, not a fan"
        );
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
        let mut fan = coder(&[]);
        fan.independent_siblings = 2;
        for launch in [
            coder(&["to Reviewer when tests pass"]),
            coder(&["to Fixer"]),
            coder(&["to Auditor", "nonsense"]),
            supervised,
            fan,
            coder(&[]),
        ] {
            assert_eq!(pattern(&launch), pattern(&launch.clone()));
        }
    }

    #[test]
    fn a_threads_set_is_the_role_minus_rule_denials() {
        let tools = thread_tools(
            &set(&[Read, Edit, Shell, Web]),
            &[(Web, "no-web".into()), (Mcp, "no-mcp".into())],
        );
        assert_eq!(tools.kinds, set(&[Read, Edit, Shell]));
    }

    #[test]
    fn every_subtraction_names_its_source() {
        let tools = thread_tools(&set(&[Read, Shell, Web]), &[(Web, "no-web".into())]);
        assert_eq!(
            tools.removed,
            [
                Removed {
                    kind: Edit,
                    source: Source::Role
                },
                Removed {
                    kind: Web,
                    source: Source::Rule {
                        name: "no-web".into()
                    }
                },
                Removed {
                    kind: Mcp,
                    source: Source::Role
                },
                Removed {
                    kind: Subagent,
                    source: Source::Role
                },
            ]
        );
        // A kind the Role lacks is the Role's to give back, even where a rule denies it.
        let both = thread_tools(&set(&[Read]), &[(Edit, "no-edit".into())]);
        assert!(both.removed.contains(&Removed {
            kind: Edit,
            source: Source::Role
        }));
    }

    #[test]
    fn nothing_is_ever_added_to_a_roles_set() {
        // Every one of the 64 Roles there can be, against denials that name every kind
        // and none: the Thread's set is inside the Role's, and every kind is either held
        // or removed with a source, never both and never neither.
        let everything: Vec<(ToolKind, String)> = ToolKind::ALL
            .iter()
            .map(|k| (*k, format!("deny-{k:?}")))
            .collect();
        for bits in 0u8..64 {
            let held: BTreeSet<ToolKind> = ToolKind::ALL
                .iter()
                .enumerate()
                .filter(|(i, _)| bits & (1 << i) != 0)
                .map(|(_, k)| *k)
                .collect();
            for denied in [&[][..], &everything[..2], &everything[..]] {
                let tools = thread_tools(&held, denied);
                assert!(tools.kinds.is_subset(&held), "{held:?} gained a kind");
                let removed: BTreeSet<ToolKind> = tools.removed.iter().map(|r| r.kind).collect();
                assert!(tools.kinds.is_disjoint(&removed));
                assert_eq!(tools.kinds.len() + removed.len(), ToolKind::ALL.len());
            }
        }
    }
}
