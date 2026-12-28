fn main() {
    // `src/dictation_ears.m` says why it is not Rust. `cc` is in the lock file already, as every
    // crate's that builds C.
    println!("cargo:rerun-if-changed=src/dictation_ears.m");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("src/dictation_ears.m")
            .flag("-fobjc-arc")
            // The frameworks are loaded by hand, and a Mac without them is refused before this.
            .flag("-Wno-unguarded-availability")
            // The tap macOS 27 puts in the place of this one is not on the versions before it.
            .flag("-Wno-deprecated-declarations")
            .flag("-Wno-unused-parameter")
            .compile("tervin_dictation_ears");
    }
    tauri_build::build()
}
