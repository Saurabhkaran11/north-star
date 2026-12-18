"""Repository hygiene: nothing secret is committed, and settings are documented."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SECRET_PATTERNS = [
    re.compile(r"sk-ant-[A-Za-z0-9_-]{60,}"),  # real keys are long; the short fakes in tests are not
    # An access key from new_api_key(): random, so it has digits and capitals, unlike a function name.
    re.compile(r"(?<![A-Za-z0-9_])ns_(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Z])[A-Za-z0-9_-]{30,}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    re.compile(r"postgres(?:ql)?(?:\+\w+)?://[^:/\s]+:[^@\s$]{6,}@(?!localhost|127\.0\.0\.1)"),
    re.compile(r"^NORTHSTAR_[A-Z]+_SEED=\S+", re.M),
]


def tracked_files() -> list[Path]:
    names = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\n")
    return [ROOT / n for n in names if n and (ROOT / n).is_file() and not n.endswith((".png", ".lock"))]


def test_no_secret_is_in_any_file_git_would_commit():
    found = []
    for path in tracked_files():
        text = path.read_text(errors="ignore")
        for pattern in SECRET_PATTERNS:
            if pattern.search(text) and path.name != "test_hygiene.py":
                found.append(f"{path.relative_to(ROOT)}: {pattern.pattern[:30]}")
    assert found == []


def test_the_scanner_would_catch_a_real_key():
    from northstar.security import new_api_key

    assert new_api_key().startswith("ns_") and SECRET_PATTERNS[1].search("KEY=ns_" + "aB3dE5" * 7)
    assert SECRET_PATTERNS[0].search("sk-ant-api03-" + "aB3" * 30)
    assert not SECRET_PATTERNS[1].search("def test_runs_are_tied_to_prompt_and_agent_versions():")


def test_secret_files_are_ignored_by_git_and_by_the_hosted_upload():
    ignored = (ROOT / ".gitignore").read_text()
    assert ".env" in ignored and "data/*.json" in ignored
    assert subprocess.run(["git", "check-ignore", "-q", ".env"], cwd=ROOT).returncode == 0


def test_every_setting_the_code_reads_is_documented():
    used = set()
    for folder in ("northstar", "agents", "scripts", "migrations"):
        for path in (ROOT / folder).rglob("*.py"):
            used |= set(re.findall(r"NORTHSTAR_[A-Z_]+", path.read_text()))
    documented = (ROOT / ".env.example").read_text() + (ROOT / "docs" / "DEPLOYMENT.md").read_text()
    internal = {"NORTHSTAR_TEMPLATE_SEED", "NORTHSTAR_TEST_DATABASE_URL", "NORTHSTAR_MIGRATION_DATABASE_URL"}
    assert sorted(n for n in used - internal if n not in documented) == []
