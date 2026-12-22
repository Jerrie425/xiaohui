"""Use a disposable path before collection and an independent engine per test."""

import os
from pathlib import Path
import tempfile

import pytest

# Tests may import storage indirectly at collection, in any order. Never trust
# a path inherited from the launch environment, even for an import-only test.
_collection = tempfile.TemporaryDirectory(prefix="wechat-assistant-collection-")
os.environ["ASSISTANT_DATA"] = _collection.name


@pytest.fixture
def isolated_backend(tmp_path, monkeypatch):
    import main
    import storage
    from sqlalchemy import create_engine, event
    from sqlalchemy.engine import URL

    # Each test gets a newly created private directory. There is no request to
    # erase or reset an existing database. Override both references in case a
    # plugin or an earlier import has already bound a different engine.
    root = Path(tempfile.mkdtemp(prefix="db-", dir=tmp_path)).resolve()
    path = root / "assistant.db"
    if root.parent != tmp_path.resolve() or path.exists() or path.is_symlink():
        raise RuntimeError("A fresh test directory is required")
    monkeypatch.setenv("ASSISTANT_DATA", str(root))
    db = create_engine(URL.create("sqlite", database=str(path)))
    event.listen(db, "connect", storage.secure)
    for module in (main, storage):
        monkeypatch.setattr(module, "db", db)
        monkeypatch.setattr(module, "root", root)
    monkeypatch.setattr(main, "_session_keys", {})

    def no_vault():
        raise RuntimeError("Tests must provide a fake credential store")

    monkeypatch.setattr(main, "vault", no_vault)
    try:
        with db.connect() as c:
            actual = c.exec_driver_sql("PRAGMA database_list").one()[2]
        if (
            Path(actual).resolve() != path
            or main.db is not storage.db
            or storage.migrate.__globals__["db"] is not db
        ):
            raise RuntimeError("Refusing to run tests outside the isolated database")
        main.migrate()
        yield main
    finally:
        db.dispose()


@pytest.fixture
def launch_ui():
    """Use WebKit for an additional check of the macOS webview layout."""

    def launch(playwright):
        engine = os.getenv("XIAOHUI_TEST_BROWSER", "chrome")
        if engine == "webkit":
            return playwright.webkit.launch(headless=True)
        if engine == "chrome":
            return playwright.chromium.launch(channel="chrome", headless=True)
        raise ValueError("XIAOHUI_TEST_BROWSER must be chrome or webkit")

    return launch
