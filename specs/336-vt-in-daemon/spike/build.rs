// Links the static libghostty-vt from `GHOSTTY_VT_LIB_DIR` (a `zig build` install
// tree's `lib/`, or the release XCFramework's `macos-arm64_x86_64/`). No download
// and no Zig here: the research note says how that directory was produced.
fn main() {
    println!("cargo:rerun-if-env-changed=GHOSTTY_VT_LIB_DIR");
    let dir = std::env::var("GHOSTTY_VT_LIB_DIR").expect("set GHOSTTY_VT_LIB_DIR");
    println!("cargo:rustc-link-search=native={dir}");
    println!("cargo:rustc-link-lib=static=ghostty-vt");
}
