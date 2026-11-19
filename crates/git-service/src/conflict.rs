//! A conflicted file's blocks, read as text and resolved one block at a time (spec 013 US1).
//!
//! Pure: nothing here opens a file. [`crate::GitService::resolve_block`] reads the file,
//! asks [`resolve`] for the bytes a choice produces, and hands git a patch from
//! [`whole_file_patch`], so the write is `git apply`'s and its context check is what
//! refuses a file that moved after it was read.
//!
//! Markers are git's default seven characters. A repository that sets
//! `conflict-marker-size` in `.gitattributes` writes longer ones, which this does not
//! recognise and reports as a file with no blocks rather than guessing where they are.

use serde::{Deserialize, Serialize};

/// One `<<<<<<<` … `>>>>>>>` region, with each side's lines as git wrote them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ConflictBlock {
    /// Position among this file's blocks, from 0, in file order.
    pub index: usize,
    pub ours: String,
    /// The common ancestor's lines, present only when git wrote a `|||||||` section
    /// (`merge.conflictStyle diff3` or `zdiff3`). Absent is not "empty".
    pub base: Option<String>,
    pub theirs: String,
}

/// What a person chose for one block.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Choice {
    Ours,
    Theirs,
    /// Ours, then theirs.
    Both,
    /// The person's own text, written exactly as given.
    Edited {
        text: String,
    },
}

/// A file read for conflict markers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Parsed {
    Text(Vec<ConflictBlock>),
    /// A NUL byte or bytes that are not UTF-8. No block is parsed: a marker found in a
    /// binary file is a coincidence, and the whole file is ours or theirs.
    Binary,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Segment {
    Plain(String),
    Block { raw: String, block: ConflictBlock },
}

fn marker(line: &str, sign: &str) -> bool {
    let line = line.trim_end_matches(['\n', '\r']);
    line.strip_prefix(sign)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with(' '))
}

fn segments(text: &str) -> Result<Vec<Segment>, String> {
    enum In {
        Plain,
        Ours,
        Base,
        Theirs,
    }
    let mut out = Vec::new();
    let mut plain = String::new();
    let mut raw = String::new();
    let (mut ours, mut base, mut theirs) = (String::new(), None::<String>, String::new());
    let mut state = In::Plain;
    let mut index = 0;
    for line in text.split_inclusive('\n') {
        match state {
            In::Plain if marker(line, "<<<<<<<") => {
                if !plain.is_empty() {
                    out.push(Segment::Plain(std::mem::take(&mut plain)));
                }
                raw.push_str(line);
                state = In::Ours;
            }
            In::Plain => plain.push_str(line),
            In::Ours | In::Base if marker(line, "<<<<<<<") => {
                return Err(format!(
                    "Block {} opens a second <<<<<<< before its >>>>>>>. Resolve this file outside Tervin.",
                    index + 1
                ));
            }
            In::Ours if marker(line, "|||||||") => {
                raw.push_str(line);
                base = Some(String::new());
                state = In::Base;
            }
            In::Ours | In::Base if marker(line, "=======") => {
                raw.push_str(line);
                state = In::Theirs;
            }
            In::Ours => {
                raw.push_str(line);
                ours.push_str(line);
            }
            In::Base => {
                raw.push_str(line);
                if let Some(base) = base.as_mut() {
                    base.push_str(line);
                }
            }
            In::Theirs if marker(line, ">>>>>>>") => {
                raw.push_str(line);
                out.push(Segment::Block {
                    raw: std::mem::take(&mut raw),
                    block: ConflictBlock {
                        index,
                        ours: std::mem::take(&mut ours),
                        base: base.take(),
                        theirs: std::mem::take(&mut theirs),
                    },
                });
                index += 1;
                state = In::Plain;
            }
            In::Theirs => {
                raw.push_str(line);
                theirs.push_str(line);
            }
        }
    }
    if !matches!(state, In::Plain) {
        return Err(format!(
            "Block {} has no closing >>>>>>> line. Resolve this file outside Tervin.",
            index + 1
        ));
    }
    if !plain.is_empty() {
        out.push(Segment::Plain(plain));
    }
    Ok(out)
}

fn text_of(bytes: &[u8]) -> Option<&str> {
    if bytes.contains(&0) {
        return None;
    }
    std::str::from_utf8(bytes).ok()
}

/// The blocks in a file's bytes, or why they cannot be read as blocks.
pub fn parse(bytes: &[u8]) -> Result<Parsed, String> {
    let Some(text) = text_of(bytes) else {
        return Ok(Parsed::Binary);
    };
    Ok(Parsed::Text(
        segments(text)?
            .into_iter()
            .filter_map(|segment| match segment {
                Segment::Block { block, .. } => Some(block),
                Segment::Plain(_) => None,
            })
            .collect(),
    ))
}

/// The whole file's text with block `index` replaced by `choice`, every other block
/// left with its markers.
pub fn resolve(bytes: &[u8], index: usize, choice: &Choice) -> Result<String, String> {
    let text =
        text_of(bytes).ok_or("This file is binary: choose ours or theirs for the whole file.")?;
    let mut found = false;
    let mut out = String::with_capacity(text.len());
    for segment in segments(text)? {
        match segment {
            Segment::Plain(plain) => out.push_str(&plain),
            Segment::Block { block, .. } if block.index == index => {
                found = true;
                match choice {
                    Choice::Ours => out.push_str(&block.ours),
                    Choice::Theirs => out.push_str(&block.theirs),
                    Choice::Both => {
                        out.push_str(&block.ours);
                        out.push_str(&block.theirs);
                    }
                    Choice::Edited { text } => out.push_str(text),
                }
            }
            Segment::Block { raw, .. } => out.push_str(&raw),
        }
    }
    if !found {
        return Err(format!("This file has no block {}.", index + 1));
    }
    Ok(out)
}

/// git's quoting for a path in a patch header, for the bytes that need it.
fn header_path(prefix: &str, path: &str) -> String {
    if !path
        .chars()
        .any(|c| c == '"' || c == '\\' || c.is_control())
    {
        return format!("{prefix}{path}");
    }
    let mut quoted = String::from("\"");
    quoted.push_str(prefix);
    for c in path.chars() {
        match c {
            '"' => quoted.push_str("\\\""),
            '\\' => quoted.push_str("\\\\"),
            '\n' => quoted.push_str("\\n"),
            '\t' => quoted.push_str("\\t"),
            c if c.is_control() => quoted.push_str(&format!("\\{:03o}", c as u32)),
            c => quoted.push(c),
        }
    }
    quoted.push('"');
    quoted
}

/// A patch that turns `old` into `new` as one hunk with every unchanged line as context.
///
/// Every line is context or a change, so `git apply` refuses it if a single byte of the
/// file differs from `old`: the check that the file is still the one the person was shown.
/// shortcut: the hunk is the whole file, so a very large conflicted file makes a patch of
/// its own size; a hunk around the block alone would need context bookkeeping nobody has
/// asked for yet.
pub fn whole_file_patch(path: &str, old: &str, new: &str) -> String {
    let old_lines: Vec<&str> = old.split_inclusive('\n').collect();
    let new_lines: Vec<&str> = new.split_inclusive('\n').collect();
    let prefix = old_lines
        .iter()
        .zip(&new_lines)
        .take_while(|(a, b)| a == b)
        .count();
    let suffix = old_lines[prefix..]
        .iter()
        .rev()
        .zip(new_lines[prefix..].iter().rev())
        .take_while(|(a, b)| a == b)
        .count();
    let range = |n: usize| {
        if n == 0 {
            "0,0".to_string()
        } else {
            format!("1,{n}")
        }
    };
    let mut patch = format!(
        "diff --git {a} {b}\n--- {a}\n+++ {b}\n@@ -{} +{} @@\n",
        range(old_lines.len()),
        range(new_lines.len()),
        a = header_path("a/", path),
        b = header_path("b/", path),
    );
    let mut line = |sign: char, text: &str| {
        patch.push(sign);
        patch.push_str(text);
        if !text.ends_with('\n') {
            patch.push_str("\n\\ No newline at end of file\n");
        }
    };
    for text in &old_lines[..prefix] {
        line(' ', text);
    }
    for text in &old_lines[prefix..old_lines.len() - suffix] {
        line('-', text);
    }
    for text in &new_lines[prefix..new_lines.len() - suffix] {
        line('+', text);
    }
    for text in &old_lines[old_lines.len() - suffix..] {
        line(' ', text);
    }
    patch
}

#[cfg(test)]
mod tests {
    use super::*;

    const ONE: &str = "head\n<<<<<<< HEAD\nmine\n=======\nyours\n>>>>>>> topic\ntail\n";

    #[test]
    fn one_block_yields_ours_and_theirs() {
        let Parsed::Text(blocks) = parse(ONE.as_bytes()).unwrap() else {
            panic!("text read as binary");
        };
        assert_eq!(
            blocks,
            vec![ConflictBlock {
                index: 0,
                ours: "mine\n".into(),
                base: None,
                theirs: "yours\n".into(),
            }]
        );
    }

    #[test]
    fn a_diff3_block_also_yields_the_base() {
        let text = "<<<<<<< HEAD\nmine\n||||||| merged common ancestors\nwas\n=======\nyours\n>>>>>>> topic\n";
        let Parsed::Text(blocks) = parse(text.as_bytes()).unwrap() else {
            panic!("text read as binary");
        };
        assert_eq!(blocks[0].base.as_deref(), Some("was\n"));
        assert_eq!(blocks[0].ours, "mine\n");
        assert_eq!(blocks[0].theirs, "yours\n");
    }

    #[test]
    fn ours_theirs_both_or_edited_text_produce_exact_bytes() {
        let two = format!("{ONE}<<<<<<< HEAD\nsecond mine\n=======\nsecond yours\n>>>>>>> topic\n");
        let bytes = two.as_bytes();
        let rest = "<<<<<<< HEAD\nsecond mine\n=======\nsecond yours\n>>>>>>> topic\n";
        assert_eq!(
            resolve(bytes, 0, &Choice::Ours).unwrap(),
            format!("head\nmine\ntail\n{rest}")
        );
        assert_eq!(
            resolve(bytes, 0, &Choice::Theirs).unwrap(),
            format!("head\nyours\ntail\n{rest}")
        );
        assert_eq!(
            resolve(bytes, 0, &Choice::Both).unwrap(),
            format!("head\nmine\nyours\ntail\n{rest}")
        );
        assert_eq!(
            resolve(
                bytes,
                0,
                &Choice::Edited {
                    text: "both, merged by hand\n".into()
                }
            )
            .unwrap(),
            format!("head\nboth, merged by hand\ntail\n{rest}")
        );
        assert_eq!(
            resolve(bytes, 1, &Choice::Theirs).unwrap(),
            "head\n<<<<<<< HEAD\nmine\n=======\nyours\n>>>>>>> topic\ntail\nsecond yours\n"
        );
        assert!(
            resolve(bytes, 2, &Choice::Ours).is_err(),
            "a block that is not there"
        );
    }

    #[test]
    fn a_binary_file_is_whole_file_ours_or_theirs_and_no_block_is_parsed() {
        let mut bytes = ONE.as_bytes().to_vec();
        bytes.insert(3, 0);
        assert_eq!(parse(&bytes).unwrap(), Parsed::Binary);
        assert!(resolve(&bytes, 0, &Choice::Ours)
            .unwrap_err()
            .contains("whole file"));
        assert_eq!(
            parse(&[0xff, 0xfe, b'\n']).unwrap(),
            Parsed::Binary,
            "not UTF-8"
        );
    }

    #[test]
    fn an_unterminated_marker_is_refused_and_the_file_is_untouched() {
        let text = "<<<<<<< HEAD\nmine\n=======\nyours\n";
        let before = text.as_bytes().to_vec();
        assert!(parse(text.as_bytes()).unwrap_err().contains(">>>>>>>"));
        assert!(resolve(text.as_bytes(), 0, &Choice::Ours).is_err());
        assert_eq!(text.as_bytes(), before.as_slice());
        let nested = "<<<<<<< a\n<<<<<<< b\nx\n=======\ny\n>>>>>>> b\n";
        assert!(
            parse(nested.as_bytes()).is_err(),
            "a nested opening is not guessed at"
        );
    }

    #[test]
    fn a_patch_keeps_every_unchanged_line_as_context_and_names_a_missing_final_newline() {
        let patch = whole_file_patch("a b.txt", "x\n<<<\ny", "x\nz");
        assert_eq!(
            patch,
            "diff --git a/a b.txt b/a b.txt\n--- a/a b.txt\n+++ b/a b.txt\n@@ -1,3 +1,2 @@\n x\n-<<<\n-y\n\\ No newline at end of file\n+z\n\\ No newline at end of file\n"
        );
        assert!(whole_file_patch("q\"t", "a\n", "b\n")
            .starts_with("diff --git \"a/q\\\"t\" \"b/q\\\"t\"\n"));
    }
}
