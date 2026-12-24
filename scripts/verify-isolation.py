"""Run the regression suite with a disposable home and a protected test database.

Use from the project root after building the frontend. The real application does
not need to be running. The UI test uses installed Chrome and a mocked bridge.
"""

import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile

PROJECT = Path(__file__).resolve().parents[1]


def verify():
    with tempfile.TemporaryDirectory(prefix="assistant-check-") as folder:
        private = Path(folder).resolve()
        home = private / "home"
        target = private / "existing"
        home.mkdir()
        target.mkdir()
        env = {
            **os.environ,
            "HOME": str(home),
            "USERPROFILE": str(home),
            "LOCALAPPDATA": str(home),
            "ASSISTANT_DATA": str(target),
            "PYTHONDONTWRITEBYTECODE": "1",
            "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1",
        }
        sample = target / "assistant.db"
        with sqlite3.connect(sample) as c:
            c.execute(
                "create table sentinel(id integer primary key, content text not null)"
            )
            c.execute("insert into sentinel values(1,'preserve')")
        c.close()
        before = sample.read_bytes()

        def run(order, preload=False):
            prefix = "import sys;sys.path.insert(0,'backend');"
            if preload:
                # Reproduce starting pytest after the database engine was bound.
                prefix += "import storage,main,personality;"
            args = ["-q", "-p", "no:cacheprovider", *order]
            code = prefix + f"import pytest;sys.exit(pytest.main({args!r}))"
            result = subprocess.run(
                [sys.executable, "-B", "-c", code],
                cwd=PROJECT,
                env=env,
            )
            if before != sample.read_bytes() or any(home.rglob("assistant.db")):
                raise RuntimeError("Tests modified a database outside the test fixture")
            print("Verified isolation after", ", ".join(order), flush=True)
            result.check_returncode()

        modules = [
            "backend/test_thread.py",
            "backend/test_initiative.py",
            "backend/test_spoken.py",
            "backend/test_api.py",
            "backend/test_providers.py",
        ]
        run(modules, preload=True)
        run(modules[::-1])
        run(
            [
                "backend/test_ui.py",
                "backend/test_studio_ui.py",
                "backend/test_quick_ui.py",
                "backend/test_rooms_ui.py",
            ]
        )


if __name__ == "__main__":
    verify()
