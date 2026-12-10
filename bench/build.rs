// The /dev/tract resource manager is a small C shim over QNX's dispatch API.
// It is only built for QNX targets.
fn main() {
    println!("cargo:rerun-if-changed=c/resmgr.c");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if os == "qnx" || os == "nto" {
        cc::Build::new().file("c/resmgr.c").warnings(true).compile("tract_resmgr");
    }
}
