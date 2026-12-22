import ssl, subprocess, sys, pathlib, shutil

root = pathlib.Path(__file__).resolve().parents[1]
windows = sys.platform == "win32"
target = (
    subprocess.check_output(["rustc", "-vV"], text=True)
    .split("host: ")[1]
    .splitlines()[0]
)
suffix = ".exe" if windows else ""
subprocess.run(
    [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--onefile",
        "--name",
        "assistant-api",
        "--collect-all",
        "alembic",
        "--collect-all",
        "keyring",
        "--exclude-module",
        "playwright",
        "--exclude-module",
        "pytest",
        "--exclude-module",
        "black",
        "backend/main.py",
    ],
    cwd=root,
    check=True,
)
shutil.move(
    root / ("dist/assistant-api" + suffix),
    root / "src-tauri" / ("assistant-api-" + target + suffix),
)
