//! Links the icon and version data, and hardens how the .exe finds its libraries.

fn main() {
    println!("cargo:rerun-if-changed=assets/wattscope.res");
    let dir = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    // Compiled from assets/wattscope.rc, so building does not need the Windows SDK's rc.exe.
    println!("cargo:rustc-link-arg-bins={dir}/assets/wattscope.res");
    // The loader of WebView2 goes inside, so there is no other file to carry.
    println!("cargo:rustc-link-search=native={dir}/assets/webview2");
    // Look for system libraries only in System32, never next to a downloaded .exe.
    println!("cargo:rustc-link-arg-bins=/DEPENDENTLOADFLAG:0x800");
}
