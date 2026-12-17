//! Two rankings of one project's passages made one: reciprocal rank fusion (spec 014).
//!
//! The words a person typed and the meaning an embedder read rank passages on scales that
//! cannot be compared, a `bm25` score against a cosine. RRF uses only each passage's place in
//! each list, so neither scale has to be trusted.

/// How much a passage's place matters against its being found at all.
///
/// 60, the value Cormack, Clarke and Buettcher (2009) found best across their runs and the one
/// SCF's `fusion.py` uses: large enough that the first few places of one list do not outweigh
/// being found by both.
pub const K: f64 = 60.0;

/// One passage of the fused list, keyed as the store keys it: a file's path and the line its
/// passage starts on.
#[derive(Debug, Clone, PartialEq)]
pub struct Fused {
    pub path: String,
    pub start_line: i64,
    /// Its place among the words' matches, from 1; `None` where they did not find it.
    pub fts_rank: Option<usize>,
    /// Its place among the nearest vectors, from 1; `None` where they did not find it.
    pub vec_rank: Option<usize>,
    pub score: f64,
}

/// `fts` and `vec`, each best first, as one list best first. A passage's score is the sum of
/// `1 / (K + rank)` over the lists it is in.
pub fn fuse(fts: &[(String, i64)], vec: &[(String, i64)]) -> Vec<Fused> {
    let mut fused: Vec<Fused> = Vec::new();
    for (list, of_fts) in [(fts, true), (vec, false)] {
        for (index, (path, start_line)) in list.iter().enumerate() {
            let rank = index + 1;
            let at = match fused
                .iter()
                .position(|f| f.path == *path && f.start_line == *start_line)
            {
                Some(at) => at,
                None => {
                    fused.push(Fused {
                        path: path.clone(),
                        start_line: *start_line,
                        fts_rank: None,
                        vec_rank: None,
                        score: 0.0,
                    });
                    fused.len() - 1
                }
            };
            let entry = &mut fused[at];
            if of_fts {
                entry.fts_rank = Some(rank);
            } else {
                entry.vec_rank = Some(rank);
            }
            entry.score += 1.0 / (K + rank as f64);
        }
    }
    fused.sort_by(|a, b| {
        b.score
            .total_cmp(&a.score)
            .then_with(|| a.path.cmp(&b.path))
            .then_with(|| a.start_line.cmp(&b.start_line))
    });
    fused
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(path: &str, line: i64) -> (String, i64) {
        (path.to_string(), line)
    }

    #[test]
    fn rrf_scores_a_passage_by_the_sum_of_one_over_sixty_plus_its_rank() {
        let fused = fuse(&[at("a", 1), at("b", 1)], &[at("b", 1), at("a", 1)]);
        let a = fused.iter().find(|f| f.path == "a").unwrap();
        assert_eq!((a.fts_rank, a.vec_rank), (Some(1), Some(2)));
        assert_eq!(a.score, 1.0 / 61.0 + 1.0 / 62.0);
        let b = fused.iter().find(|f| f.path == "b").unwrap();
        assert_eq!(b.score, 1.0 / 62.0 + 1.0 / 61.0);
    }

    #[test]
    fn a_passage_found_by_one_source_still_ranks() {
        let fused = fuse(&[at("words", 3)], &[at("both", 1)]);
        assert_eq!(fused.len(), 2);
        let words = fused.iter().find(|f| f.path == "words").unwrap();
        assert_eq!((words.fts_rank, words.vec_rank), (Some(1), None));
        assert_eq!(words.score, 1.0 / 61.0);
        let only = fuse(&[], &[at("v", 1), at("w", 1)]);
        assert_eq!(
            only.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(),
            ["v", "w"]
        );
    }

    #[test]
    fn ties_break_by_path_then_line_so_equal_inputs_give_equal_order() {
        // Each first in one list: equal scores.
        let fused = fuse(&[at("b", 9)], &[at("a", 5)]);
        assert_eq!(fused[0].path, "a");
        let lines = fuse(&[at("a", 9)], &[at("a", 5)]);
        assert_eq!((lines[0].start_line, lines[1].start_line), (5, 9));
        assert_eq!(fuse(&[at("b", 9)], &[at("a", 5)]), fused);
    }
}
