fn main() {
    #[cfg(target_os = "macos")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/unit.c");
        cc::Build::new().file("src/unit.c").compile("unit");
        println!("cargo:rerun-if-changed=src/editor.m");
        cc::Build::new()
            .file("src/editor.m")
            .flag("-fobjc-arc")
            .compile("editor");
        println!("cargo:rustc-link-lib=framework=Cocoa");
        println!("cargo:rustc-link-lib=framework=AudioToolbox");
        println!("cargo:rustc-link-lib=framework=CoreFoundation");
    }
}
