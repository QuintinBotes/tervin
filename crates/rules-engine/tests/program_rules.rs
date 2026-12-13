//! A policy rule naming a program, against the classifier's parse of a command.
//!
//! The rule is compared with `Segment::program`. The classifier matches on a
//! lowercased copy, because `RM` runs `rm` on a case-insensitive disk, and these
//! tests hold that the lowering stayed out of the name a person's rule is read
//! against: a rule that silently stops matching is a loosening. A rule that denies is read in
//! any case as well (#520).

use rules_engine::{
    classify, split_segments, ActionContext, ActionKind, Decision, Effect, Pattern, PolicyRule,
    RulesEngine,
};

fn refused_by_a_rule_naming(program: &str, command: &str) -> bool {
    let engine = RulesEngine::new();
    engine.add_rule(PolicyRule::new(
        "never this program",
        Pattern::Program {
            program: program.to_string(),
        },
        Effect::Deny,
    ));
    matches!(
        engine.evaluate(command, ActionKind::Command, &ActionContext::user("/tmp")),
        Decision::Deny { .. }
    )
}

#[test]
fn a_rule_naming_a_program_in_capitals_still_matches_it() {
    assert!(refused_by_a_rule_naming("R", "R script.R"));
    assert!(refused_by_a_rule_naming("R", "/usr/local/bin/R script.R"));
    assert!(refused_by_a_rule_naming(
        "Rscript",
        "env LANG=C Rscript run.R"
    ));
    // And a rule that denies holds back every case, which a disk that ignores case runs as
    // the same program (#520). An allow rule keeps to the person's case.
    assert!(refused_by_a_rule_naming("R", "r script.R"));
    assert!(refused_by_a_rule_naming("printf", "/usr/bin/PRINTF ok"));
}

#[test]
fn a_program_is_kept_as_it_was_typed_and_classified_as_what_it_runs() {
    let segments = split_segments("RM -rf ~");
    let segment = segments.first().expect("one command");
    assert_eq!(segment.program, "RM");
    assert_eq!(segment.name, "rm");
    assert_eq!(
        classify("RM -rf ~", "/tmp").level,
        classify("rm -rf ~", "/tmp").level,
    );
}
