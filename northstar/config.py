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

# One model call may take this long before it is abandoned and, if retryable, tried again.
LLM_TIMEOUT_S = float(os.environ.get("NORTHSTAR_LLM_TIMEOUT_S", "90"))
LLM_ATTEMPTS = int(os.environ.get("NORTHSTAR_LLM_ATTEMPTS", "3"))

# Per-sender limit on chat requests, and the cap on what one web user may ask per minute.
RATE_PER_MINUTE = float(os.environ.get("NORTHSTAR_RATE_PER_MINUTE", "20"))

# Broker: how many times to re-ask a silent agent, the largest budget accepted, and when a
# human must approve a plan before anything is hired: "off", "always" or "over:<credits>".
BROKER_RETRIES = int(os.environ.get("NORTHSTAR_BROKER_RETRIES", "1"))
MAX_BUDGET = int(os.environ.get("NORTHSTAR_MAX_BUDGET", "10000"))
BROKER_APPROVAL = os.environ.get("NORTHSTAR_BROKER_APPROVAL", "off")

# Addresses of gateways allowed to say which web user a request is for (comma-separated).
TRUSTED_GATEWAYS = {a.strip() for a in os.environ.get("NORTHSTAR_TRUSTED_GATEWAYS", "").split(",") if a.strip()}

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
