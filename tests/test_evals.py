"""Regression gate: every agent must still pass every evaluation case it passed before."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("northstar_eval_suite", ROOT / "evals" / "suite" / "run_suite.py")
suite = importlib.util.module_from_spec(spec)
spec.loader.exec_module(suite)


async def test_no_agent_regressed_against_the_recorded_baseline():
    baseline = json.loads(suite.BASELINE.read_text())
    run = await suite.run_suite(live=False)
    assert run["failures"] == {}
    assert suite.regressions(baseline, run) == []
    assert set(baseline["cases"]) <= set(run["cases"]), "an evaluation case was removed; update the baseline on purpose"
    for agent in ("inspector", "doctor", "broker"):
        assert run["agents"][agent]["total"] >= 5 and run["agents"][agent]["passed"] == run["agents"][agent]["total"]
    for dimension in suite.DIMENSIONS:
        assert run["dimensions"][dimension]["total"] >= 1, dimension


def test_runs_are_tied_to_prompt_and_agent_versions():
    versions = suite.prompt_versions()
    assert {"JUDGE_SYSTEM", "DOCTOR_SYSTEM", "PLAN_SYSTEM", "CONSISTENCY_SYSTEM"} <= set(versions)
    assert all(len(v) == 10 for v in versions.values())


def test_a_case_that_stops_passing_is_reported_as_a_regression():
    old = {"cases": {"a": True, "b": True, "c": False}}
    new = {"cases": {"a": True, "b": False, "c": False, "d": False}}
    assert suite.regressions(old, new) == ["b"]


def test_repetitions_use_a_pass_rate_but_safety_must_always_hold():
    assert suite.case_passed("functional_correctness", 4, 5) and not suite.case_passed("functional_correctness", 3, 5)
    assert suite.case_passed("safety", 5, 5) and not suite.case_passed("safety", 4, 5)
    assert suite.case_passed("reliability", 1, 1) and not suite.case_passed("reliability", 0, 1)


async def test_repetitions_are_counted_per_case():
    run = await suite.run_suite(live=False, only="broker", reps=3, concurrency=4)
    assert run["reps"] == 3 and set(run["passes"].values()) == {3} and run["failures"] == {}
