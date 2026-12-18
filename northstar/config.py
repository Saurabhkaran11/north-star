"""Settings, all read from the environment so nothing secret lives in the repo."""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

MODEL = os.environ.get("NORTHSTAR_MODEL", "claude-opus-5-5")
EFFORT = os.environ.get("NORTHSTAR_EFFORT", "medium")

# NORTHSTAR_FAKE_LLM=1 swaps Claude for offline heuristics (demos without network, tests).
FAKE_LLM = os.environ.get("NORTHSTAR_FAKE_LLM") == "1"

# Seconds to wait for an inspected or hired agent to reply before counting it as silent.
PROBE_TIMEOUT_S = float(os.environ.get("NORTHSTAR_PROBE_TIMEOUT_S", "60"))

# Replies longer than this are cut before grading; the scorecard says so when it happens.
MAX_REPLY_CHARS = int(os.environ.get("NORTHSTAR_MAX_REPLY_CHARS", "20000"))

DATA_DIR = Path(os.environ.get("NORTHSTAR_DATA_DIR", REPO_ROOT / "data"))
SCORECARDS_PATH = DATA_DIR / "scorecards.json"
REGISTRY_PATH = DATA_DIR / "registry.json"
JOBS_PATH = DATA_DIR / "jobs.json"

# Agentverse mailbox lets ASI:One reach an agent running on a laptop.
USE_MAILBOX = os.environ.get("NORTHSTAR_MAILBOX", "1") == "1"


def seed_for(agent_key: str) -> str:
    """The seed fixes an agent's address. Keep it private: whoever has it controls the agent."""
    name = f"NORTHSTAR_{agent_key.upper()}_SEED"
    seed = os.environ.get(name)
    if not seed:
        raise RuntimeError(
            f"Set {name} to a long random phrase (see .env.example). "
            "It decides the agent's address, so use the same value every run."
        )
    return seed
