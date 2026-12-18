"""Small JSON files on disk: scorecards the Inspector wrote, and the Broker's agent registry."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

from pydantic import BaseModel

from . import config


class RegistryEntry(BaseModel):
    name: str
    address: str
    creator: str
    capability: str
    price: int = 0
    test_prompt: str = ""


def _read(path: Path, default):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return default


def _write(path: Path, data) -> None:
    # Write to a temp file then rename, so a crash never leaves a half-written file.
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, suffix=".tmp")
    with os.fdopen(fd, "w") as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, path)


def load_scorecards(path: Path | None = None) -> dict[str, dict]:
    return _read(path or config.SCORECARDS_PATH, {})


def save_scorecard(card: dict, path: Path | None = None) -> None:
    path = path or config.SCORECARDS_PATH
    cards = load_scorecards(path)
    cards[card["address"]] = card
    _write(path, cards)


def load_jobs(path: Path | None = None) -> list[dict]:
    return _read(path or config.JOBS_PATH, [])


def save_job(job: dict, path: Path | None = None) -> None:
    path = path or config.JOBS_PATH
    _write(path, (load_jobs(path) + [job])[-50:])  # keep the 50 most recent


def load_registry(path: Path | None = None) -> list[RegistryEntry]:
    return [RegistryEntry(**e) for e in _read(path or config.REGISTRY_PATH, [])]
