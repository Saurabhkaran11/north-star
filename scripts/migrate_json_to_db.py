"""Copy the JSON data files into the database. Safe to run more than once.

  NORTHSTAR_DATABASE_URL=postgresql+psycopg://user@host/northstar alembic upgrade head
  NORTHSTAR_DATABASE_URL=...  python scripts/migrate_json_to_db.py [--data-dir data] [--dry-run]

Each run is tracked with an idempotency key per source record, so re-running copies only
what is new. The JSON files are left untouched: keep them as the rollback.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from northstar.repo import JsonRepository, Repository, SqlRepository  # noqa: E402


def _key(kind: str, record: dict) -> str:
    return f"migrate:{kind}:" + hashlib.sha256(json.dumps(record, sort_keys=True, default=str).encode()).hexdigest()[:40]


def migrate(source: JsonRepository, target: Repository, dry_run: bool = False) -> dict[str, int]:
    """Returns how many records of each kind were copied this run."""
    copied = {"agents": 0, "scorecards": 0, "jobs": 0, "skipped": 0}

    def once(kind: str, record: dict, write) -> None:
        key = _key(kind, record)
        if target.idem_get(key):
            copied["skipped"] += 1
            return
        if not dry_run:
            write()
            target.idem_put(key, {"state": "done", "reply": None, "at": time.time()})
        copied[kind] += 1

    for entry in source.load_registry():
        once("agents", entry.model_dump(), lambda e=entry: target.upsert_agent(e))
    history = source._read("scorecard_history", [])
    latest = source.latest_scorecards()
    seen = {(c.get("address"), c.get("created_at")) for c in history}
    # Files written before history existed hold only the latest card per agent.
    cards = history + [c for c in latest.values() if (c.get("address"), c.get("created_at")) not in seen]
    current = {(a, c.get("created_at")) for a, c in latest.items()}
    for card in cards:
        is_latest = (card.get("address"), card.get("created_at")) in current
        once("scorecards", card, lambda c=card, flag=is_latest: target.save_scorecard(c, latest=flag))
    for job in source.load_jobs():
        once("jobs", job, lambda j=job: target.save_job(j))
    return copied


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data-dir", default=os.environ.get("NORTHSTAR_DATA_DIR", "data"))
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    url = os.environ.get("NORTHSTAR_DATABASE_URL")
    if not url:
        print("Set NORTHSTAR_DATABASE_URL first.", file=sys.stderr)
        return 2
    copied = migrate(JsonRepository(Path(args.data_dir)), SqlRepository(url), dry_run=args.dry_run)
    print(("Would copy" if args.dry_run else "Copied"), json.dumps(copied))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
