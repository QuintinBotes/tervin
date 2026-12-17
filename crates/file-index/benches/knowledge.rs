//! A project's text search at the spec's scale (spec 014, T013): 50,000 passages, each with a
//! 384-float vector, the size `bge-small-en` and `all-MiniLM-L6-v2` make.
//!
//! The budget is the palette's: it asks on every pause of 150 ms in typing, so a query that
//! takes longer than **50 ms** here is one a person waits on, before the embedder's own round
//! trip is added. The cosine scan is the number that decides whether `sqlite-vec` is needed;
//! `docs/PERFORMANCE.md` records it under "Project search".
//!
//! Indexing is measured as passages a second, reading a tree of 5,000 files from disk into a
//! fresh project, since that is what a first reindex does.

use criterion::{criterion_group, criterion_main, Criterion};
use file_index::store::Knowledge;

const FILES: usize = 5_000;
/// Forty-line passages: ten to a file.
const LINES: usize = 400;
const DIMENSIONS: usize = 384;

const WORDS: &[&str] = &[
    "walrus", "badger", "parser", "socket", "ledger", "thread", "render", "branch", "commit",
    "window", "button", "kernel", "buffer", "stream", "worker", "signal",
];

/// A deterministic stream of numbers, so every run measures the same corpus.
struct Lcg(u64);

impl Lcg {
    fn next(&mut self) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        self.0 >> 33
    }

    fn float(&mut self) -> f32 {
        (self.next() % 2_000) as f32 / 1_000.0 - 1.0
    }
}

fn tree(root: &std::path::Path, rng: &mut Lcg) {
    for f in 0..FILES {
        let dir = root.join(format!("d{}", f % 50));
        std::fs::create_dir_all(&dir).expect("a directory");
        let mut text = String::new();
        for _ in 0..LINES {
            for _ in 0..5 {
                text.push_str(WORDS[rng.next() as usize % WORDS.len()]);
                text.push(' ');
            }
            text.push('\n');
        }
        std::fs::write(dir.join(format!("f{f}.txt")), text).expect("a file");
    }
}

fn vector(rng: &mut Lcg) -> Vec<f32> {
    (0..DIMENSIONS).map(|_| rng.float()).collect()
}

fn search(c: &mut Criterion) {
    let dir = tempfile::tempdir().expect("a directory");
    let root = dir.path().canonicalize().expect("a path").join("proj");
    let mut rng = Lcg(14);
    tree(&root, &mut rng);
    let walked = file_index::FileIndex::new().rebuild(&root);
    let db = dir.path().join("knowledge.sqlite3");
    let mut k = Knowledge::open(&db).expect("a file");
    // Timed once rather than sampled: a first reindex of the whole tree takes long enough
    // that criterion's fifty-five runs would be most of an hour.
    let started = std::time::Instant::now();
    let indexed = k.index("/proj", &walked, &[], || true).expect("a run");
    let took = started.elapsed();
    assert_eq!(indexed.chunks as usize, FILES * LINES / 40);
    println!(
        "knowledge_index/passages_from_disk: {} passages from {FILES} files in {:.1} s, {:.0} passages/s",
        indexed.chunks,
        took.as_secs_f64(),
        indexed.chunks as f64 / took.as_secs_f64()
    );

    loop {
        let todo = k.unembedded("/proj", "m", 1_000).expect("unembedded");
        if todo.is_empty() {
            break;
        }
        let made: Vec<(i64, String, Vec<f32>)> = todo
            .into_iter()
            .map(|(id, text)| (id, text, vector(&mut rng)))
            .collect();
        k.store_vectors("m", &made).expect("stored");
    }
    let query = vector(&mut rng);
    let key = |p: &file_index::store::Passage| (p.path.clone(), p.start_line);

    let mut group = c.benchmark_group("knowledge_query");
    group.sample_size(20);
    group.bench_function("fts", |b| {
        b.iter(|| {
            k.search("/proj", "walrus parser", 20, false)
                .expect("a search")
        })
    });
    group.bench_function("cosine_scan", |b| {
        b.iter(|| k.nearest("/proj", "m", &query, 20).expect("a scan"))
    });
    group.bench_function("fused", |b| {
        b.iter(|| {
            let words = k
                .search("/proj", "walrus parser", 20, false)
                .expect("a search");
            let near = k.nearest("/proj", "m", &query, 20).expect("a scan");
            file_index::fusion::fuse(
                &words.iter().map(key).collect::<Vec<_>>(),
                &near.iter().map(key).collect::<Vec<_>>(),
            )
        })
    });
    group.finish();
}

criterion_group!(benches, search);
criterion_main!(benches);
