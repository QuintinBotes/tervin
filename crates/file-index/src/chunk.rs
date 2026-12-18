//! Cutting a file's text into the passages a search answers with (spec 014).

/// Most lines one chunk holds: about a screen, so an answer is something a person reads
/// where it is rather than a file they are sent to.
pub const CHUNK_MAX_LINES: usize = 40;

/// Most bytes one chunk holds, and so the most one search result can put in front of an
/// agent. Forty ordinary lines come to about half of it.
pub const CHUNK_MAX_BYTES: usize = 4 * 1024;

/// Largest file read. Text somebody wrote is far under this; what is over it is a lock
/// file, a bundle or a data set, which would fill the index and answer nothing.
pub const CHUNK_MAX_FILE_BYTES: u64 = 512 * 1024;

/// How far into a file a NUL is looked for, which is where `grep -I` looks.
const BINARY_PREFIX: usize = 8 * 1024;

/// Whole lines of one file. Lines are counted from one, and both ends are included.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Chunk {
    pub start_line: usize,
    pub end_line: usize,
    pub text: String,
}

/// A file's chunks, or `None` for one that is not text a person would search.
///
/// Binary by its first bytes, not UTF-8, or holding a line no chunk could hold whole,
/// which is what a minified file is.
pub fn chunk(bytes: &[u8]) -> Option<Vec<Chunk>> {
    if bytes[..bytes.len().min(BINARY_PREFIX)].contains(&0) {
        return None;
    }
    let text = std::str::from_utf8(bytes).ok()?;
    let lines: Vec<&str> = text.lines().collect();
    if lines.iter().any(|line| line.len() > CHUNK_MAX_BYTES) {
        return None;
    }

    let mut chunks = Vec::new();
    let mut start = 0;
    while start < lines.len() {
        let mut bytes = 0;
        let fits = lines[start..]
            .iter()
            .take(CHUNK_MAX_LINES)
            .take_while(|line| {
                bytes += line.len() + 1;
                bytes <= CHUNK_MAX_BYTES + 1
            })
            .count();
        let mut end = start + fits;
        // Split at the last blank line there is room for, where there is one.
        if end < lines.len() {
            if let Some(blank) = (start + 1..end).rev().find(|n| lines[*n].trim().is_empty()) {
                end = blank + 1;
            }
        }
        let text = lines[start..end].join("\n");
        if !text.trim().is_empty() {
            chunks.push(Chunk {
                start_line: start + 1,
                end_line: end,
                text,
            });
        }
        start = end;
    }
    Some(chunks)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_chunk_is_whole_lines_and_never_longer_than_the_cap() {
        let text: String = (1..=100).map(|n| format!("line {n}\n")).collect();
        let chunks = chunk(text.as_bytes()).expect("text");
        assert_eq!(
            chunks
                .iter()
                .map(|c| (c.start_line, c.end_line))
                .collect::<Vec<_>>(),
            [(1, 40), (41, 80), (81, 100)]
        );
        // Nothing is lost and nothing is read twice.
        let joined: Vec<&str> = chunks.iter().map(|c| c.text.as_str()).collect();
        assert_eq!(joined.join("\n") + "\n", text);

        let wide = format!("{}\n", "x".repeat(1_500)).repeat(5);
        for chunk in chunk(wide.as_bytes()).expect("text") {
            assert!(chunk.text.len() <= CHUNK_MAX_BYTES);
        }
        let exact = "x".repeat(CHUNK_MAX_BYTES);
        assert_eq!(chunk(exact.as_bytes()).expect("text").len(), 1);
    }

    #[test]
    fn a_blank_line_is_the_first_place_a_chunk_is_split() {
        let text: String = (1..=60)
            .map(|n| {
                if n == 30 {
                    "\n".into()
                } else {
                    format!("line {n}\n")
                }
            })
            .collect();
        let spans: Vec<(usize, usize)> = chunk(text.as_bytes())
            .expect("text")
            .iter()
            .map(|c| (c.start_line, c.end_line))
            .collect();
        assert_eq!(spans, [(1, 30), (31, 60)]);
    }

    #[test]
    fn a_nul_in_the_first_8_kib_makes_the_file_binary() {
        assert_eq!(chunk(b"text\0more"), None);
        assert_eq!(
            chunk(b"caf\xe9"),
            None,
            "Latin-1 is not text this can search"
        );
        assert_eq!(chunk("x".repeat(CHUNK_MAX_BYTES + 1).as_bytes()), None);
        assert_eq!(chunk(b""), Some(vec![]));
        assert_eq!(chunk(b"\n\n  \n"), Some(vec![]));
    }
}
