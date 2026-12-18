"""The original storage functions, kept so existing callers work unchanged.

They now go through `repo.get_repository()`: JSON files by default (with locking, see
repo.JsonRepository), PostgreSQL when NORTHSTAR_DATABASE_URL is set. Passing `path` keeps
the old behaviour of reading that one file directly.
"""

from __future__ import annotations

from pathlib import Path

from .repo import JsonRepository, RegistryEntry, Repository, get_repository

__all__ = ["RegistryEntry", "load_scorecards", "save_scorecard", "load_jobs", "save_job", "load_registry"]


class _SingleFile(JsonRepository):
    """Old call style: an explicit file path instead of the data directory."""

    def __init__(self, path: Path, collection: str):
        super().__init__(path.parent)
        self._file, self._collection = path, collection

    def _path(self, name: str) -> Path:
        return self._file if name == self._collection else super()._path(name)


def _repo(path: Path | None, collection: str) -> Repository:
    return _SingleFile(Path(path), collection) if path else get_repository()


def load_scorecards(path: Path | None = None) -> dict[str, dict]:
    return _repo(path, "scorecards").latest_scorecards()


def save_scorecard(card: dict, path: Path | None = None) -> None:
    _repo(path, "scorecards").save_scorecard(card)


def load_jobs(path: Path | None = None) -> list[dict]:
    return _repo(path, "jobs").load_jobs()


def save_job(job: dict, path: Path | None = None) -> None:
    _repo(path, "jobs").save_job(job)


def load_registry(path: Path | None = None) -> list[RegistryEntry]:
    return _repo(path, "registry").load_registry()
