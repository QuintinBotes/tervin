use block_engine::{run::Verification, store::Store};
use tervin_core::events::CostSnapshot;

#[test]
fn a_sealed_run_keeps_its_original_cost_bytes_and_digest() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("workspace.sqlite3");
    std::fs::copy(
        concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/ledger-schema-1.sqlite3"
        ),
        &path,
    )
    .unwrap();

    let assert_sealed_cost = || {
        let store = Store::open(&path).unwrap();
        let row = store
            .recent_runs(6)
            .unwrap()
            .into_iter()
            .find(|row| row.seq == 2)
            .unwrap();
        let stored = row.run.cost_json.as_deref().unwrap();
        assert_eq!(stored, r#"{"total_cost_usd":0.12}"#);
        assert_eq!(
            row.hash,
            "e99e77418279e3c558bb0026546dcc605c1658e40633bc29e4b2bcbe7760080b"
        );
        assert!(
            matches!(store.verify_ledger().unwrap(), Verification::Intact { checked, .. } if checked == 6)
        );
        let snapshot: CostSnapshot = serde_json::from_str(stored).unwrap();
        assert_eq!(snapshot.total_cost_usd, Some(0.12));
        assert_eq!(snapshot.token_scope, None);
    };
    assert_sealed_cost();
    assert_sealed_cost();
}
