// TEMPORARY, never committed.
#[test]
#[ignore = "temporary"]
fn tmp_legacy_levels() {
    let Ok(input) = std::env::var("TMP_PROBES") else {
        return;
    };
    for line in std::fs::read_to_string(input).unwrap().lines() {
        if line.is_empty() || line.starts_with("##") {
            continue;
        }
        let l = line.replace("\\n", "\n").replace("\\\\", "\\");
        let old = super::legacy::classify(&l, "/Users/dev/proj").level;
        let now = super::classify(&l, "/Users/dev/proj").level;
        println!("{line}\tlegacy={old:?}\tnow={now:?}");
    }
}
