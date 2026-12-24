fn main() {
    #[cfg(target_os = "macos")]
    {
        use std::process::Command;
        let out = std::env::var("OUT_DIR").unwrap();
        let arch = if std::env::var("CARGO_CFG_TARGET_ARCH").unwrap() == "aarch64" {
            "arm64"
        } else {
            "x86_64"
        };
        let lib = format!("{out}/libwxbridge.a");
        assert!(Command::new("xcrun")
            .args([
                "swiftc",
                "-parse-as-library",
                "-emit-library",
                "-static",
                "-O",
                "-target",
                &format!("{arch}-apple-macosx15.0"),
                "WeChat.swift",
                "VoiceStudio.swift",
                "Media.swift",
                "QuickVoice.swift",
                "-o",
                &lib
            ])
            .status()
            .unwrap()
            .success());
        println!("cargo:rerun-if-changed=WeChat.swift");
        println!("cargo:rerun-if-changed=VoiceStudio.swift");
        println!("cargo:rerun-if-changed=Media.swift");
        println!("cargo:rerun-if-changed=QuickVoice.swift");
        println!("cargo:rerun-if-changed=../scripts/voice");
        println!("cargo:rustc-link-search=native={out}");
        println!("cargo:rustc-link-search=native=/usr/lib/swift");
        let sdk = Command::new("xcrun")
            .arg("--show-sdk-path")
            .output()
            .unwrap();
        println!(
            "cargo:rustc-link-search=native={}/usr/lib/swift",
            String::from_utf8_lossy(&sdk.stdout).trim()
        );
        println!("cargo:rustc-link-lib=static=wxbridge");
        println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
    }
    tauri_build::build()
}
