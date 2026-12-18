"""Create an access key for the web app.

  python scripts/create_api_key.py alice operator
      prints the key once, and the NORTHSTAR_API_KEYS entry (which holds only its hash)
  NORTHSTAR_DATABASE_URL=... python scripts/create_api_key.py alice operator --store
      also saves the user in the database's users table

The key itself is shown once and stored nowhere. Roles: viewer, operator, admin.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from northstar import security  # noqa: E402


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 2 or args[1] not in security.ROLES or ":" in args[0] or "," in args[0]:
        print(__doc__, file=sys.stderr)
        return 2
    user, role = args
    key = security.new_api_key()
    digest = security.hash_key(key)
    if "--store" in sys.argv:
        if not os.environ.get("NORTHSTAR_DATABASE_URL"):
            print("--store needs NORTHSTAR_DATABASE_URL.", file=sys.stderr)
            return 2
        from northstar.repo import get_repository

        get_repository().upsert_user(user, role, digest)
        print(f"Saved user {user} ({role}) in the database.")
    print(f"Access key for {user} (shown once, give it to them privately):\n  {key}")
    print(f"Entry for NORTHSTAR_API_KEYS:\n  {user}:{role}:{digest}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
