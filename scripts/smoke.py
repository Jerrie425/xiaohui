"""Exercise a packaged API without reading Keychain or contacting any provider."""

import os
from pathlib import Path
import selectors
import subprocess
import sys
import tempfile
import time

import httpx


def check(executable):
    with tempfile.TemporaryDirectory(prefix="xiaohui-smoke-") as folder:
        root = Path(folder).resolve()
        data = root / "data"
        p = subprocess.Popen(
            [str(Path(executable).resolve())],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            cwd=root,
            env={
                "HOME": str(root),
                "ASSISTANT_DATA": str(data),
                "PATH": "/usr/bin:/bin:/usr/sbin:/sbin",
                "TMPDIR": str(root),
            },
        )
        try:
            with selectors.DefaultSelector() as ready:
                ready.register(p.stdout, selectors.EVENT_READ)
                if not ready.select(timeout=60):
                    raise TimeoutError("Sidecar startup timed out")
                port, token = p.stdout.readline().decode().split()
            with httpx.Client(
                base_url="http://127.0.0.1:" + str(int(port)) + "/api/v1/",
                trust_env=False,
                timeout=5,
                headers={
                    "Authorization": "Bearer " + token,
                    "Origin": "tauri://localhost",
                },
            ) as h:
                for attempt in range(30):
                    try:
                        h.get("health").raise_for_status()
                        break
                    except httpx.ConnectError:
                        if attempt == 29:
                            raise
                        time.sleep(0.2)
                assert h.get("health", headers={"Authorization": ""}).status_code == 403
                assert (
                    h.get(
                        "health", headers={"Origin": "https://untrusted.invalid"}
                    ).status_code
                    == 403
                )
                version = h.get("version").raise_for_status().json()
                assert Path(version["data"]).resolve() == data
                assert h.get("models").raise_for_status().json() == []
                services = h.get("providers").raise_for_status().json()
                assert len([s for s in services if s["auto"]]) == 7
                for path in ("settings", "contacts", "usage"):
                    h.get(path).raise_for_status()
                profile = h.get("profiles").raise_for_status().json()[0]["id"]
                # Create a keyless configuration for a preview only. Listing or
                # deleting a saved configuration would access the system vault.
                model = (
                    h.post(
                        "models",
                        json={
                            "display_name": "Example",
                            "provider": "Custom",
                            "model_id": "example",
                            "base_url": "https://example.invalid/v1",
                        },
                    )
                    .raise_for_status()
                    .json()["id"]
                )
                preview = h.post(
                    "chat/preview",
                    json={"model": model, "profile": profile, "text": "Demo question"},
                ).raise_for_status()
                assert "Demo question" in preview.text
                print(
                    "Packaged API",
                    version["version"],
                    "passed isolation, access, catalog and draft checks.",
                )
        finally:
            p.stdin.close()
            try:
                p.wait(timeout=12)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
                raise


if __name__ == "__main__":
    check(sys.argv[1])
