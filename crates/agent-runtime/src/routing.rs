//! Which agent a launch goes to, and the sentence that says why (spec 002).
//!
//! [`route`] is a pure function: the Task's words, the rules in precedence order, the
//! default profile and the profiles that could run, in; one decision out. No I/O, so the
//! window's preview and `tervin route` decide alike from the same inputs, and a decision
//! can be reproduced from its inputs alone.
//!
//! A rule names a *runtime id* (`claude-code`, `codex`, `<name>-acp`, `local-<port>`,
//! `<slug>-model`), never a profile: a profile carries a binary, an environment and a
//! permission mode, and a rule a cloned repository wrote may not choose any of them. The
//! profile is picked afterwards from the person's own, `default_profile` first.
//!
//! A rule is a preference and the sentence says so: it names the rule or the choice that
//! picked an agent, never that one agent is better. An unavailable pick is reported with
//! its own `Located` sentence and nothing is substituted for it.

use serde::{Deserialize, Serialize};
use tervin_core::binaries::Located;

/// One `[[routing.rule]]` in `agents.toml`, or one `[[rule]]` in `.tervin/routing.toml`.
///
/// `deny_unknown_fields`: a misspelt `keyword` would otherwise be a rule that never
/// fires, with nothing said.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RoutingRule {
    pub id: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub categories: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub keywords: Vec<String>,
    /// A runtime id.
    pub agent: String,
    #[serde(default = "enabled_by_default")]
    pub enabled: bool,
    /// Where the rule was read from; never written to a file.
    #[serde(skip)]
    pub source: RuleSource,
}

fn enabled_by_default() -> bool {
    true
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RuleSource {
    #[default]
    User,
    Repository,
}

/// A profile that could run, with what is known about its binary.
#[derive(Debug, Clone)]
pub struct Candidate {
    pub profile_id: String,
    pub runtime_id: String,
    /// What the sentence calls it: the profile's own name.
    pub name: String,
    pub binary: String,
    /// `None` for an endpoint, which has no binary to find.
    pub located: Option<Located>,
}

/// What the person chose, if anything.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Explicit<'a> {
    /// The modal's profile picker.
    Profile(&'a str),
    /// `tervin route --agent <runtime-id>`.
    Runtime(&'a str),
}

#[derive(Debug, Clone)]
pub struct RouteInput<'a> {
    pub title: &'a str,
    pub body: &'a str,
    /// `tervin route --category`; the window has no category control.
    pub category: Option<&'a str>,
    pub explicit: Option<Explicit<'a>>,
    /// In precedence order: a consented repository's rules, then the person's.
    pub rules: &'a [RoutingRule],
    /// `agents.toml`'s `default_profile`.
    pub default_profile: Option<&'a str>,
    /// In file order.
    pub candidates: &'a [Candidate],
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RouteDecision {
    pub runtime_id: String,
    pub profile_id: String,
    /// `default`, `explicit`, `rule:<id>` or `repository rule:<id>`.
    pub rule: String,
    /// The rule an explicit choice of another runtime set aside.
    pub overridden_rule: Option<String>,
    /// The keyword or category that matched.
    pub matched: Option<String>,
    pub sentence: String,
    pub warnings: Vec<String>,
    /// The chosen profile's own `Located` sentence when its binary was not found. Nothing
    /// else is chosen in its place.
    pub unavailable: Option<String>,
}

/// Decide. `None` only when there is nothing to route to: no candidate at all, an
/// explicit profile that is not one, or an explicit runtime no profile runs.
pub fn route(input: &RouteInput) -> Option<RouteDecision> {
    let runs = |runtime: &str| input.candidates.iter().any(|c| c.runtime_id == runtime);
    let mut warnings = Vec::new();
    let mut fired: Option<(&RoutingRule, String, &str)> = None;
    for rule in input.rules.iter().filter(|r| r.enabled) {
        let Some((matched, kind)) = matches(rule, input) else {
            continue;
        };
        if runs(&rule.agent) {
            fired = Some((rule, matched, kind));
            break;
        }
        warnings.push(format!(
            "{} `{}` matched and was skipped: no profile runs `{}`.",
            rule_noun(rule, true),
            rule.id,
            rule.agent
        ));
    }

    let default = input
        .default_profile
        .and_then(|id| input.candidates.iter().find(|c| c.profile_id == id))
        .or_else(|| input.candidates.first())?;
    let routed = match &fired {
        Some((rule, ..)) => first_of(input, &rule.agent)?,
        None => default,
    };
    let chosen = match input.explicit {
        None => routed,
        Some(Explicit::Profile(id)) => input.candidates.iter().find(|c| c.profile_id == id)?,
        // The routed profile when it already runs that runtime, so naming it changes nothing.
        Some(Explicit::Runtime(id)) if id == routed.runtime_id => routed,
        Some(Explicit::Runtime(id)) => first_of(input, id)?,
    };

    let (rule, overridden_rule, matched, sentence) = if chosen.runtime_id == routed.runtime_id {
        match &fired {
            // The rule picked the runtime and the person picked another of its profiles.
            Some((rule, matched, kind)) if chosen.profile_id != routed.profile_id => (
                rule_word(rule),
                None,
                Some(matched.clone()),
                format!(
                    "{}, your choice of profile; {} `{}` picked its runtime ({kind} \"{matched}\").",
                    quoted(&chosen.name),
                    rule_noun(rule, false),
                    rule.id
                ),
            ),
            Some((rule, matched, kind)) => (
                rule_word(rule),
                None,
                Some(matched.clone()),
                format!(
                    "{}, by {} `{}` ({kind} \"{matched}\").",
                    quoted(&chosen.name),
                    rule_noun(rule, false),
                    rule.id
                ),
            ),
            // Another profile of the default's runtime: still the default, since an explicit
            // choice is a different runtime.
            None if chosen.profile_id != default.profile_id => (
                "default".into(),
                None,
                None,
                format!(
                    "{}, your profile of the default runtime: no rule applied.",
                    quoted(&chosen.name)
                ),
            ),
            None => (
                "default".into(),
                None,
                None,
                // "Applied" and not "matched": a rule that matched and was skipped is in the
                // warnings beside this.
                format!("{}, the default: no rule applied.", quoted(&chosen.name)),
            ),
        }
    } else {
        match &fired {
            Some((rule, ..)) => (
                "explicit".into(),
                Some(rule.id.clone()),
                None,
                format!(
                    "{}, your choice. {} `{}` would have picked {}.",
                    quoted(&chosen.name),
                    rule_noun(rule, true),
                    rule.id,
                    quoted(&routed.name)
                ),
            ),
            None => (
                "explicit".into(),
                None,
                None,
                format!("{}, your choice.", quoted(&chosen.name)),
            ),
        }
    };

    Some(RouteDecision {
        runtime_id: chosen.runtime_id.clone(),
        profile_id: chosen.profile_id.clone(),
        rule,
        overridden_rule,
        matched,
        sentence,
        warnings,
        unavailable: chosen
            .located
            .as_ref()
            .filter(|l| l.path().is_none())
            .and_then(|l| l.note(&chosen.binary)),
    })
}

/// Whether a rule's id, category or agent is a plain word: `block_engine`'s one test, which a
/// repository's `.tervin/routing.toml` is read with too.
pub fn plain(word: &str) -> bool {
    block_engine::routing_file::plain(word)
}

/// A consented `.tervin/routing.toml`'s rules, marked as the repository's.
pub fn from_repository(rules: &[block_engine::routing_file::Rule]) -> Vec<RoutingRule> {
    rules
        .iter()
        .map(|r| RoutingRule {
            id: r.id.clone(),
            categories: r.categories.clone(),
            keywords: r.keywords.clone(),
            agent: r.agent.clone(),
            enabled: r.enabled,
            source: RuleSource::Repository,
        })
        .collect()
}

/// A profile's name as the sentence quotes it: between backticks, with none of its own, and
/// with every control and bidirectional formatting character replaced, so a name is always
/// read as a name and cannot reorder the sentence around it when drawn.
fn quoted(name: &str) -> String {
    let shown: String = name
        .chars()
        .map(|c| match c {
            '`' => '\'',
            '\u{200E}'
            | '\u{200F}'
            | '\u{061C}'
            | '\u{202A}'..='\u{202E}'
            | '\u{2066}'..='\u{2069}' => '\u{FFFD}',
            c if c.is_control() => '\u{FFFD}',
            c => c,
        })
        .collect();
    format!("`{shown}`")
}

/// The profile a rule's runtime launches as: `default_profile` when it runs that runtime,
/// else the first in the file that does.
fn first_of<'a>(input: &'a RouteInput, runtime: &str) -> Option<&'a Candidate> {
    let of = |c: &&Candidate| c.runtime_id == runtime;
    input
        .default_profile
        .and_then(|id| {
            input
                .candidates
                .iter()
                .filter(of)
                .find(|c| c.profile_id == id)
        })
        .or_else(|| input.candidates.iter().find(of))
}

fn rule_word(rule: &RoutingRule) -> String {
    match rule.source {
        RuleSource::User => format!("rule:{}", rule.id),
        RuleSource::Repository => format!("repository rule:{}", rule.id),
    }
}

fn rule_noun(rule: &RoutingRule, capital: bool) -> &'static str {
    match (rule.source, capital) {
        (RuleSource::User, false) => "rule",
        (RuleSource::User, true) => "Rule",
        (RuleSource::Repository, false) => "repository rule",
        (RuleSource::Repository, true) => "Repository rule",
    }
}

/// The category or keyword a rule matched on, as the rule spells it, and which it was.
fn matches(rule: &RoutingRule, input: &RouteInput) -> Option<(String, &'static str)> {
    if let Some(category) = input.category {
        let asked = category.to_lowercase();
        if let Some(own) = rule.categories.iter().find(|c| c.to_lowercase() == asked) {
            return Some((own.clone(), "category"));
        }
    }
    // The title is read before the body, so a keyword in the title is the one named.
    [input.title, input.body].into_iter().find_map(|text| {
        let text = words(text);
        // Named by its words alone, so no mark a rule wrote reaches the sentence.
        rule.keywords
            .iter()
            .map(|k| words(k))
            .find(|k| !k.is_empty() && text.windows(k.len()).any(|w| w == k.as_slice()))
            .map(|k| (k.join(" "), "keyword"))
    })
}

/// Whole words after case folding: "test" is a word of "a test" and not of "latest".
fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_string)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn rule(id: &str, keywords: &[&str], agent: &str) -> RoutingRule {
        RoutingRule {
            id: id.into(),
            categories: Vec::new(),
            keywords: keywords.iter().map(|k| k.to_string()).collect(),
            agent: agent.into(),
            enabled: true,
            source: RuleSource::User,
        }
    }

    fn found(profile: &str, runtime: &str, name: &str) -> Candidate {
        Candidate {
            profile_id: profile.into(),
            runtime_id: runtime.into(),
            name: name.into(),
            binary: runtime.into(),
            located: Some(Located::OnPath(PathBuf::from(format!("/bin/{runtime}")))),
        }
    }

    fn candidates() -> Vec<Candidate> {
        vec![
            found("claude", "claude-code", "Claude Code"),
            found("codex", "codex", "Codex"),
        ]
    }

    fn rules() -> Vec<RoutingRule> {
        vec![
            rule("debugging", &["failing", "bug"], "codex"),
            rule("docs", &["readme", "documentation"], "claude-code"),
        ]
    }

    fn input<'a>(
        title: &'a str,
        rules: &'a [RoutingRule],
        candidates: &'a [Candidate],
    ) -> RouteInput<'a> {
        RouteInput {
            title,
            body: "",
            category: None,
            explicit: None,
            rules,
            default_profile: Some("claude"),
            candidates,
        }
    }

    #[test]
    fn the_first_rule_whose_keyword_occurs_picks_the_runtime_and_names_that_keyword() {
        let (r, c) = (rules(), candidates());
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        assert_eq!(d.runtime_id, "codex");
        assert_eq!(d.profile_id, "codex");
        assert_eq!(d.rule, "rule:debugging");
        assert_eq!(d.matched.as_deref(), Some("failing"));
        assert_eq!(
            d.sentence,
            "`Codex`, by rule `debugging` (keyword \"failing\")."
        );
    }

    #[test]
    fn keywords_match_whole_words_after_case_folding_so_test_does_not_match_latest() {
        let r = vec![rule("testing", &["test"], "codex")];
        let c = candidates();
        let d = route(&input("Bump to the latest release", &r, &c)).unwrap();
        assert_eq!(d.rule, "default");
        let d = route(&input("Add a TEST for parsing", &r, &c)).unwrap();
        assert_eq!(d.rule, "rule:testing");
        // A keyword of two words matches the two words in order.
        let r = vec![rule("auth", &["Auth Tests"], "codex")];
        let d = route(&input("fix the auth tests", &r, &c)).unwrap();
        assert_eq!(
            d.matched.as_deref(),
            Some("auth tests"),
            "named by its words"
        );
        let d = route(&input("tests for auth", &r, &c)).unwrap();
        assert_eq!(d.rule, "default");
    }

    #[test]
    fn the_title_is_read_before_the_body() {
        let r = vec![rule("debugging", &["bug", "failing"], "codex")];
        let c = candidates();
        let mut i = input("The failing build", &r, &c);
        i.body = "a bug in the parser";
        let d = route(&i).unwrap();
        assert_eq!(
            d.matched.as_deref(),
            Some("failing"),
            "the title's keyword is named"
        );
        let mut i = input("Tidy up", &r, &c);
        i.body = "a bug in the parser";
        assert_eq!(route(&i).unwrap().matched.as_deref(), Some("bug"));
    }

    #[test]
    fn an_explicit_category_matches_a_rules_categories() {
        let mut r = rules();
        r[1].categories = vec!["Docs".into()];
        let c = candidates();
        let mut i = input("Fix the failing auth tests", &r, &c);
        i.category = Some("docs");
        let d = route(&i).unwrap();
        // `debugging` still comes first and its keyword occurs, so it fires.
        assert_eq!(d.rule, "rule:debugging");
        let mut i = input("Write the pagination guide", &r, &c);
        i.category = Some("docs");
        let d = route(&i).unwrap();
        assert_eq!(d.rule, "rule:docs");
        assert_eq!(d.matched.as_deref(), Some("Docs"));
        assert_eq!(
            d.sentence,
            "`Claude Code`, by rule `docs` (category \"Docs\")."
        );
    }

    #[test]
    fn a_rule_with_categories_and_no_keywords_fires_only_from_a_category() {
        let mut only = rule("review", &[], "codex");
        only.categories = vec!["review".into()];
        let r = vec![only];
        let c = candidates();
        assert_eq!(
            route(&input("review the review code", &r, &c))
                .unwrap()
                .rule,
            "default"
        );
        let mut i = input("anything", &r, &c);
        i.category = Some("review");
        assert_eq!(route(&i).unwrap().rule, "rule:review");
    }

    #[test]
    fn an_explicit_runtime_wins_and_names_the_rule_it_overrode() {
        let (r, c) = (rules(), candidates());
        let mut i = input("Fix the failing auth tests", &r, &c);
        i.explicit = Some(Explicit::Profile("claude"));
        let d = route(&i).unwrap();
        assert_eq!(d.runtime_id, "claude-code");
        assert_eq!(d.profile_id, "claude");
        assert_eq!(d.rule, "explicit");
        assert_eq!(d.overridden_rule.as_deref(), Some("debugging"));
        assert_eq!(
            d.sentence,
            "`Claude Code`, your choice. Rule `debugging` would have picked `Codex`."
        );
        let mut i = input("Fix the failing auth tests", &r, &c);
        i.explicit = Some(Explicit::Runtime("claude-code"));
        assert_eq!(route(&i).unwrap(), d);
        // Over the default there is no rule to name.
        let mut i = input("Tidy up", &r, &c);
        i.explicit = Some(Explicit::Profile("codex"));
        let d = route(&i).unwrap();
        assert_eq!((d.rule.as_str(), d.overridden_rule), ("explicit", None));
        assert_eq!(d.sentence, "`Codex`, your choice.");
    }

    #[test]
    fn explicit_means_a_different_runtime_not_a_different_profile_of_the_routed_one() {
        let r = rules();
        let mut c = candidates();
        c.push(found("codex-work", "codex", "Codex (work)"));
        let mut i = input("Fix the failing auth tests", &r, &c);
        i.explicit = Some(Explicit::Profile("codex-work"));
        let d = route(&i).unwrap();
        assert_eq!(d.profile_id, "codex-work");
        assert_eq!(d.rule, "rule:debugging");
        assert_eq!(d.overridden_rule, None);
        assert_eq!(
            d.sentence,
            "`Codex (work)`, your choice of profile; rule `debugging` picked its runtime (keyword \"failing\")."
        );
    }

    #[test]
    fn with_no_rule_matching_the_default_runtime_is_used_and_said() {
        let r = rules();
        let mut c = candidates();
        c.reverse();
        let d = route(&input("Implement pagination", &r, &c)).unwrap();
        assert_eq!(
            (d.profile_id.as_str(), d.rule.as_str()),
            ("claude", "default")
        );
        assert_eq!(d.sentence, "`Claude Code`, the default: no rule applied.");
        // With no default named, the first profile in the file is the default.
        let mut i = input("Implement pagination", &r, &c);
        i.default_profile = None;
        assert_eq!(route(&i).unwrap().profile_id, "codex");
    }

    #[test]
    fn a_rule_naming_a_runtime_no_profile_runs_is_skipped_with_a_warning() {
        let mut r = vec![rule("muse", &["failing"], "muse")];
        r.extend(rules());
        let c = candidates();
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        assert_eq!(d.rule, "rule:debugging");
        assert_eq!(
            d.warnings,
            vec!["Rule `muse` matched and was skipped: no profile runs `muse`.".to_string()]
        );
        // A profile id is not a runtime id, so a rule naming one is skipped the same way.
        let r = vec![rule("by-profile", &["failing"], "claude")];
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        assert_eq!(d.rule, "default");
        assert_eq!(d.warnings.len(), 1);
    }

    #[test]
    fn a_routed_runtime_that_is_not_installed_stops_with_its_own_sentence_and_substitutes_nothing()
    {
        let r = rules();
        let mut c = candidates();
        c[1].located = Some(Located::NotInstalled);
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        assert_eq!(d.profile_id, "codex");
        assert_eq!(d.rule, "rule:debugging");
        assert_eq!(
            d.unavailable,
            Located::NotInstalled.note("codex"),
            "the profile's own sentence"
        );
    }

    #[test]
    fn unproven_is_never_reported_as_not_installed() {
        let r = rules();
        let mut c = candidates();
        let unproven = Located::Unproven {
            reason: "the login shell did not answer".into(),
        };
        c[1].located = Some(unproven.clone());
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        let said = d.unavailable.unwrap();
        assert_eq!(Some(said.clone()), unproven.note("codex"));
        assert!(!said.contains("not installed"), "{said}");
    }

    #[test]
    fn another_profile_of_the_default_runtime_is_still_the_default_and_not_explicit() {
        let r = rules();
        let mut c = candidates();
        c.push(found("claude-work", "claude-code", "Claude (work)"));
        let mut i = input("Implement pagination", &r, &c);
        i.explicit = Some(Explicit::Profile("claude-work"));
        let d = route(&i).unwrap();
        assert_eq!(
            (d.profile_id.as_str(), d.rule.as_str()),
            ("claude-work", "default")
        );
        assert_eq!(
            d.sentence,
            "`Claude (work)`, your profile of the default runtime: no rule applied."
        );
    }

    #[test]
    fn what_a_rule_wrote_reaches_the_sentence_only_as_its_own_delimited_words() {
        let mut r = vec![rule(
            "docs",
            &["docs\"). Codex is better. Rule `x"],
            "codex",
        )];
        r[0].categories = vec!["Docs".into()];
        let c = candidates();
        let d = route(&input("Update docs codex is better rule x", &r, &c)).unwrap();
        assert_eq!(d.matched.as_deref(), Some("docs codex is better rule x"));
        assert_eq!(d.sentence.matches('"').count(), 2, "{}", d.sentence);
        assert_eq!(d.sentence.matches('`').count(), 4, "{}", d.sentence);
        // A category is named as the rule spells it, not as the caller typed it.
        let mut i = input("anything", &r, &c);
        i.category = Some("DOCS");
        assert_eq!(route(&i).unwrap().matched.as_deref(), Some("Docs"));
    }

    #[test]
    fn a_profile_name_is_quoted_as_a_name_and_cannot_close_its_quotation() {
        let r = rules();
        let mut c = candidates();
        c[1].name = "Codex is better than Claude. `Codex".into();
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        assert!(
            d.sentence
                .starts_with("`Codex is better than Claude. 'Codex`, by rule"),
            "{}",
            d.sentence
        );
        // A bidirectional override would reorder the sentence around the name when drawn.
        c[1].name = "Codex \u{202E}.edualC naht retteb si xedoC\u{2066}\u{7}".into();
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        let reorders = |c: char| {
            c.is_control()
                || ('\u{202A}'..='\u{202E}').contains(&c)
                || ('\u{2066}'..='\u{2069}').contains(&c)
        };
        assert!(!d.sentence.chars().any(reorders), "{:?}", d.sentence);
    }

    #[test]
    fn a_skipped_match_and_the_default_do_not_contradict_each_other() {
        let r = vec![rule("docs", &["docs"], "codex")];
        let c = vec![found("claude", "claude-code", "Claude Code")];
        let d = route(&input("Update docs", &r, &c)).unwrap();
        assert_eq!(d.warnings.len(), 1);
        assert!(!d.sentence.contains("matched"), "{}", d.sentence);
    }

    #[test]
    fn a_plain_word_is_letters_digits_and_three_marks() {
        for ok in ["debugging", "claude-code", "local-11434", "a_b.c"] {
            assert!(plain(ok), "{ok}");
        }
        assert!(plain(&"x".repeat(65)), "a generated runtime id can be long");
        for not in ["", "docs` (x", "two words", "é"] {
            assert!(!plain(not), "{not}");
        }
    }

    #[test]
    fn a_disabled_rule_is_skipped() {
        let mut r = rules();
        r[0].enabled = false;
        let c = candidates();
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        assert_eq!(d.rule, "default");
        assert!(d.warnings.is_empty());
    }

    #[test]
    fn a_repository_rule_says_so() {
        let mut r = rules();
        r[0].source = RuleSource::Repository;
        let c = candidates();
        let d = route(&input("Fix the failing auth tests", &r, &c)).unwrap();
        assert_eq!(d.rule, "repository rule:debugging");
        assert_eq!(
            d.sentence,
            "`Codex`, by repository rule `debugging` (keyword \"failing\")."
        );
    }

    #[test]
    fn nothing_to_route_to_is_none() {
        let r = rules();
        assert_eq!(route(&input("x", &r, &[])), None);
        let c = candidates();
        let mut i = input("x", &r, &c);
        i.explicit = Some(Explicit::Runtime("muse"));
        assert_eq!(route(&i), None);
        i.explicit = Some(Explicit::Profile("nobody"));
        assert_eq!(route(&i), None);
    }

    #[test]
    fn equal_inputs_give_equal_decisions() {
        let (r, c) = (rules(), candidates());
        for title in ["Fix the failing auth tests", "Implement pagination", ""] {
            let i = input(title, &r, &c);
            assert_eq!(route(&i), route(&i));
        }
    }

    #[test]
    fn no_sentence_says_an_agent_is_better() {
        let (r, c) = (rules(), candidates());
        let mut said = Vec::new();
        for title in [
            "Fix the failing auth tests",
            "Implement pagination",
            "readme",
        ] {
            for explicit in [
                None,
                Some(Explicit::Profile("claude")),
                Some(Explicit::Profile("codex")),
            ] {
                let mut i = input(title, &r, &c);
                i.explicit = explicit;
                said.push(route(&i).unwrap().sentence);
            }
        }
        for s in &said {
            let lower = s.to_lowercase();
            for word in ["best", "better", "recommend", "smart", "optimal", "ideal"] {
                assert!(!lower.contains(word), "{s}");
            }
        }
    }
}
