//! What an embedder made of a project's passages, and the passages nearest a query's
//! (spec 014).
//!
//! A cosine scan in Rust over `BLOB` rows rather than a native vector extension: at the
//! spec's 50,000 passages of 384 floats it is twenty million multiply-adds a query, which
//! `benches/knowledge.rs` measures, and it links everywhere SQLite does.

use crate::store::{passage, Knowledge, KnowledgeError, Passage};
use rusqlite::params;

type Result<T> = std::result::Result<T, KnowledgeError>;

impl Knowledge {
    /// Passages of the project's files with no vector from `model`, as `(chunk id, text)`, at
    /// most `limit`. A transcript's never: none is sent to an embedder.
    pub fn unembedded(
        &self,
        project: &str,
        model: &str,
        limit: usize,
    ) -> Result<Vec<(i64, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT chunks.id, chunks.text FROM chunks
               JOIN files ON files.id = chunks.file_id
               LEFT JOIN vectors ON vectors.chunk_id = chunks.id AND vectors.model = ?2
              WHERE files.project_root = ?1 AND files.thread_id IS NULL
                AND vectors.chunk_id IS NULL
              ORDER BY chunks.id LIMIT ?3",
        )?;
        let rows = stmt.query_map(params![project, model, limit as i64], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Keep each chunk's vector from `model`, replacing one another model made. A chunk
    /// that went, or whose id now holds other text, while its text was being embedded is
    /// passed over: an id is reused once its row is gone.
    pub fn store_vectors(&self, model: &str, vectors: &[(i64, String, Vec<f32>)]) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        for (chunk, text, vector) in vectors {
            tx.execute(
                "INSERT OR REPLACE INTO vectors (chunk_id, model, vector)
                 SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM chunks WHERE id = ?1 AND text = ?4)",
                params![chunk, model, encode(vector), text],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// How many of the project's passages have a vector from `model`.
    pub fn vector_count(&self, project: &str, model: &str) -> Result<i64> {
        Ok(self.conn.query_row(
            "SELECT count(*) FROM vectors
               JOIN chunks ON chunks.id = vectors.chunk_id
               JOIN files ON files.id = chunks.file_id
              WHERE files.project_root = ?1 AND vectors.model = ?2",
            params![project, model],
            |row| row.get(0),
        )?)
    }

    /// The project's passages whose vectors from `model` are nearest `query` by cosine, best
    /// first, ties by path then line.
    ///
    /// Scores every vector straight from its blob and reads a passage's text only for the
    /// few that are kept: reading 50,000 passages' text and decoding each vector into its own
    /// `Vec` was most of the 94 ms `docs/PERFORMANCE.md` measured against a 50 ms budget.
    pub fn nearest(
        &self,
        project: &str,
        model: &str,
        query: &[f32],
        limit: usize,
    ) -> Result<Vec<Passage>> {
        // One moment for both reads: between them a reindex can delete a scored chunk and
        // give its id to another file's, even another project's, text.
        self.read_together(|k| k.nearest_now(project, model, query, limit))
    }

    fn nearest_now(
        &self,
        project: &str,
        model: &str,
        query: &[f32],
        limit: usize,
    ) -> Result<Vec<Passage>> {
        let query_norm = query.iter().map(|x| x * x).sum::<f32>();
        let mut stmt = self.conn.prepare(
            "SELECT vectors.chunk_id, vectors.vector
               FROM vectors
               JOIN chunks ON chunks.id = vectors.chunk_id
               JOIN files ON files.id = chunks.file_id
              WHERE files.project_root = ?1 AND vectors.model = ?2",
        )?;
        let mut scored: Vec<(f32, i64)> = Vec::new();
        let mut rows = stmt.query(params![project, model])?;
        while let Some(row) = rows.next()? {
            let blob = row.get_ref(1)?.as_blob().map_err(rusqlite::Error::from)?;
            if let Some(score) = cosine_blob(query, query_norm, blob) {
                scored.push((score, row.get(0)?));
            }
        }
        scored.sort_by(|(a, _), (b, _)| b.total_cmp(a));
        // Every passage tied with the last one kept is read, so path and line can break the
        // tie as before.
        let cut = match scored.get(limit.saturating_sub(1)) {
            Some(&(last, _)) if limit > 0 => scored.partition_point(|(s, _)| *s >= last),
            _ => scored.len().min(limit),
        };
        let mut fetch = self.conn.prepare(
            "SELECT files.path, start_line, end_line, chunks.text, files.thread_id
               FROM chunks JOIN files ON files.id = chunks.file_id
              WHERE chunks.id = ?1",
        )?;
        let mut kept = Vec::with_capacity(cut);
        for &(score, id) in &scored[..cut] {
            kept.push((score, fetch.query_row(params![id], passage)?));
        }
        kept.sort_by(|(a, pa), (b, pb)| {
            b.total_cmp(a)
                .then_with(|| pa.path.cmp(&pb.path))
                .then_with(|| pa.start_line.cmp(&pb.start_line))
        });
        Ok(kept
            .into_iter()
            .take(limit)
            .map(|(_, passage)| passage)
            .collect())
    }
}

pub fn encode(vector: &[f32]) -> Vec<u8> {
    vector.iter().flat_map(|f| f.to_le_bytes()).collect()
}

pub fn decode(blob: &[u8]) -> Vec<f32> {
    // A short tail is no float, and is dropped.
    blob.chunks(4)
        .filter_map(|b| b.try_into().ok().map(f32::from_le_bytes))
        .collect()
}

/// `None` where the two cannot be compared: other lengths, or a zero vector.
pub fn cosine(a: &[f32], b: &[f32]) -> Option<f32> {
    if a.len() != b.len() || a.is_empty() {
        return None;
    }
    let (mut dot, mut aa, mut bb) = (0f32, 0f32, 0f32);
    for (x, y) in a.iter().zip(b) {
        dot += x * y;
        aa += x * x;
        bb += y * y;
    }
    let norm = (aa * bb).sqrt();
    (norm > 0.0 && norm.is_finite()).then(|| dot / norm)
}

/// [`cosine`] against a vector still in its blob, with the query's squared norm given once.
fn cosine_blob(query: &[f32], query_norm: f32, blob: &[u8]) -> Option<f32> {
    if blob.len() / 4 != query.len() || query.is_empty() {
        return None;
    }
    let (mut dot, mut bb) = (0f32, 0f32);
    for (x, b) in query.iter().zip(blob.as_chunks::<4>().0) {
        let y = f32::from_le_bytes(*b);
        dot += x * y;
        bb += y * y;
    }
    let norm = (query_norm * bb).sqrt();
    (norm > 0.0 && norm.is_finite()).then(|| dot / norm)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_vector_for_text_its_id_no_longer_holds_is_not_kept() {
        let dir = tempfile::tempdir().expect("a directory");
        let root = dir.path().canonicalize().expect("a path").join("proj");
        std::fs::create_dir(&root).expect("a project");
        std::fs::write(root.join("a.txt"), "old\n").expect("a file");
        let mut k = Knowledge::open(&dir.path().join("k.sqlite3")).expect("a file");
        let walked = crate::FileIndex::new().rebuild(&root);
        k.index("/proj", &walked, &[], || true).expect("a run");
        let asked = k.unembedded("/proj", "m", 10).expect("unembedded");
        // While the embedder reads it, the file changes and its passage takes the same id.
        std::fs::write(root.join("a.txt"), "new text\n").expect("changed");
        let walked = crate::FileIndex::new().rebuild(&root);
        k.index("/proj", &walked, &[], || true).expect("a run");
        let now = k.unembedded("/proj", "m", 10).expect("unembedded");
        assert_eq!(
            now[0].0, asked[0].0,
            "the id was not reused, so this proves nothing"
        );
        k.store_vectors("m", &[(asked[0].0, asked[0].1.clone(), vec![1.0])])
            .expect("stored");
        assert_eq!(k.vector_count("/proj", "m").unwrap(), 0);
    }

    #[test]
    fn a_vector_survives_its_blob() {
        let v = vec![0.5, -1.25, 3.0e-7];
        assert_eq!(decode(&encode(&v)), v);
    }

    #[test]
    fn cosine_compares_only_like_with_like() {
        assert_eq!(cosine(&[1.0, 0.0], &[2.0, 0.0]), Some(1.0));
        assert_eq!(cosine(&[1.0, 0.0], &[0.0, 1.0]), Some(0.0));
        assert_eq!(cosine(&[1.0], &[1.0, 0.0]), None);
        assert_eq!(cosine(&[0.0, 0.0], &[1.0, 0.0]), None);
    }

    #[test]
    fn the_scan_scores_a_blob_as_cosine_scores_its_floats() {
        let q = [0.5f32, -1.0, 2.0];
        let norm = q.iter().map(|x| x * x).sum();
        for v in [vec![1.0, 2.0, 3.0], vec![0.0, 0.0, 0.0], vec![1.0, 2.0]] {
            assert_eq!(cosine_blob(&q, norm, &encode(&v)), cosine(&q, &v), "{v:?}");
        }
        let mut tail = encode(&[1.0, 2.0, 3.0]);
        tail.push(7);
        assert_eq!(cosine_blob(&q, norm, &tail), cosine(&q, &decode(&tail)));
    }

    #[test]
    fn passages_tied_at_the_limit_are_chosen_by_path_then_line() {
        let dir = tempfile::tempdir().expect("a directory");
        let root = dir.path().canonicalize().expect("a path").join("proj");
        std::fs::create_dir(&root).expect("a project");
        let mut k = Knowledge::open(&dir.path().join("k.sqlite3")).expect("a file");
        // Indexed one at a time, so the chunk ids run against the path order the tie follows.
        for name in ["c.txt", "b.txt", "a.txt"] {
            std::fs::write(root.join(name), format!("{name}\n")).expect("a file");
            let walked = crate::FileIndex::new().rebuild(&root);
            k.index("/proj", &walked, &[], || true).expect("a run");
        }
        // `unembedded` answers in id order.
        let texts: Vec<String> = k
            .unembedded("/proj", "m", 10)
            .unwrap()
            .into_iter()
            .map(|(_, text)| text)
            .collect();
        assert_eq!(texts, ["c.txt", "b.txt", "a.txt"]);
        let made: Vec<(i64, String, Vec<f32>)> = k
            .unembedded("/proj", "m", 10)
            .unwrap()
            .into_iter()
            .map(|(id, text)| (id, text, vec![1.0, 0.0]))
            .collect();
        k.store_vectors("m", &made).expect("stored");
        let near: Vec<String> = k
            .nearest("/proj", "m", &[1.0, 0.0], 2)
            .unwrap()
            .into_iter()
            .map(|p| p.path)
            .collect();
        assert_eq!(near, ["a.txt", "b.txt"]);
        assert_eq!(k.nearest("/proj", "m", &[1.0, 0.0], 0).unwrap(), []);
    }

    #[test]
    fn the_nearest_come_first_and_a_changed_file_loses_its_vectors() {
        let dir = tempfile::tempdir().expect("a directory");
        let root = dir.path().canonicalize().expect("a path").join("proj");
        std::fs::create_dir(&root).expect("a project");
        std::fs::write(root.join("east.txt"), "east\n").expect("a file");
        std::fs::write(root.join("north.txt"), "north\n").expect("a file");
        let mut k = Knowledge::open(&dir.path().join("k.sqlite3")).expect("a file");
        let walked = crate::FileIndex::new().rebuild(&root);
        k.index("/proj", &walked, &[], || true).expect("a run");

        let todo = k.unembedded("/proj", "m", 10).expect("unembedded");
        assert_eq!(todo.len(), 2);
        let made: Vec<(i64, String, Vec<f32>)> = todo
            .iter()
            .map(|(id, text)| {
                let v = if text.starts_with("east") {
                    vec![1.0, 0.0]
                } else {
                    vec![0.0, 1.0]
                };
                (*id, text.clone(), v)
            })
            .collect();
        k.store_vectors("m", &made).expect("stored");
        assert!(k.unembedded("/proj", "m", 10).unwrap().is_empty());
        assert_eq!(k.unembedded("/proj", "other", 10).unwrap().len(), 2);

        let near = k.nearest("/proj", "m", &[0.1, 1.0], 10).unwrap();
        assert_eq!(near[0].path, "north.txt");
        assert_eq!(k.nearest("/proj", "other", &[0.1, 1.0], 10).unwrap(), []);

        std::fs::write(root.join("north.txt"), "north and more\n").expect("changed");
        let walked = crate::FileIndex::new().rebuild(&root);
        k.index("/proj", &walked, &[], || true).expect("a run");
        assert_eq!(k.vector_count("/proj", "m").unwrap(), 1);
    }
}
