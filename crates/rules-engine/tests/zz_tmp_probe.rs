// TEMPORARY, never committed: levels for the plan's measurements.
fn unescape(line: &str) -> String {
    let mut out = String::new();
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('\\') => out.push('\\'),
            Some('t') => out.push('\t'),
            Some('n') => out.push('\n'),
            Some('r') => out.push('\r'),
            Some('0') => out.push('\0'),
            other => panic!("{other:?}"),
        }
    }
    out
}

fn escape(line: &str) -> String {
    line.replace('\\', "\\\\")
        .replace('\t', "\\t")
        .replace('\n', "\\n")
        .replace('\r', "\\r")
        .replace('\0', "\\0")
}

#[test]
#[ignore = "temporary"]
fn tmp_probe() {
    use std::io::Write;
    let Ok(input) = std::env::var("TMP_PROBES") else {
        return;
    };
    let out_path = std::env::var("TMP_OUT").unwrap();
    let mut out = std::fs::File::create(out_path).unwrap();
    for line in std::fs::read_to_string(input).unwrap().lines() {
        if line.is_empty() || line.starts_with("##") {
            continue;
        }
        let l = unescape(line);
        let a = rules_engine::classify(&l, "/Users/dev/proj");
        writeln!(
            out,
            "{}\t{:?}\t{}\t{}",
            line,
            a.level,
            a.matched_rule.unwrap_or_default(),
            a.reasons.first().cloned().unwrap_or_default()
        )
        .unwrap();
    }
}

#[test]
#[ignore = "temporary"]
fn tmp_record() {
    use std::io::Write;
    let Ok(path) = std::env::var("TMP_RECORD") else {
        return;
    };
    let mut lines: Vec<String> = include_str!("fixtures/054/corpus.txt")
        .lines()
        .map(unescape)
        .collect();
    if let Ok(extra) = std::env::var("TMP_PROBES") {
        lines.extend(
            std::fs::read_to_string(extra)
                .unwrap()
                .lines()
                .filter(|l| !l.is_empty() && !l.starts_with("##"))
                .map(unescape),
        );
    }
    let mut out = std::fs::File::create(path).unwrap();
    for line in lines {
        let a = rules_engine::classify(&line, "/Users/dev/proj");
        writeln!(out, "{}\t{:?}", escape(&line), a.level).unwrap();
    }
}

#[test]
#[ignore = "temporary"]
fn tmp_policy() {
    use rules_engine::{ActionContext, ActionKind, Decision, RulesEngine};
    let Ok(input) = std::env::var("TMP_POLICY") else {
        return;
    };
    let e = RulesEngine::new();
    for r in rules_engine::default_rules() {
        e.add_rule(r);
    }
    for line in std::fs::read_to_string(input).unwrap().lines() {
        let l = unescape(line);
        let ctx = ActionContext::user("/Users/dev/proj");
        let d = e.evaluate(&l, ActionKind::Command, &ctx);
        let what = match d {
            Decision::Deny { matched_rule, .. } => format!("deny {matched_rule:?}"),
            Decision::Allow { matched_rule, .. } => format!("allow {matched_rule:?}"),
            Decision::RequireApproval { request } => format!("ask: {}", request.reason),
        };
        println!("{line}\t{what}");
    }
}
