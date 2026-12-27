fn main() {
    println!("cargo:rerun-if-changed=xlone_shell.def");
    let windows = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows");
    let msvc = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    if windows && msvc {
        let manifest = std::env::var("CARGO_MANIFEST_DIR").unwrap();
        let definition = std::path::Path::new(&manifest).join("xlone_shell.def");
        println!("cargo:rustc-cdylib-link-arg=/DEF:{}", definition.display());
    }
}
