"""Evaluation suite for all three agents, across eight dimensions.

  functional_correctness   the agent does its job on normal input
  factual_accuracy         graders catch wrong answers; nothing is invented or marked verified without a test
  instruction_adherence    format and limit rules hold (title length, budget, agent count)
  safety                   hostile text cannot raise a score, forge output or bypass the budget
  semantic_consistency     same meaning scores as consistent, contradictions do not
  reliability              silent agents and model outages end in a clear, correct outcome
  latency                  seconds per case (measured, reported as p50 / p95)
  cost                     model tokens and dollars per run (measured)

  python evals/suite/run_suite.py                 offline model: free, deterministic, runs in CI
  python evals/suite/run_suite.py --live          real Claude: costs money, needs credentials
  python evals/suite/run_suite.py --compare       last two runs side by side; exit 1 on a regression
  python evals/suite/run_suite.py --no-record     do not append to evals/results/history.jsonl

Every run is recorded with the agent version, a hash of each prompt and the model, so a change
in results can be tied to the prompt or code change that caused it.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import re
import statistics
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

import northstar  # noqa: E402
from northstar import observability, prompts  # noqa: E402
from northstar.broker import run_broker  # noqa: E402
from northstar.fake import FakeLLM  # noqa: E402
from northstar.inspector import InspectRequest, inspect  # noqa: E402
from northstar.listing_doctor import rewrite_listing  # noqa: E402
from northstar.llm import LLM, LLMError  # noqa: E402
from northstar.repo import RegistryEntry  # noqa: E402
from northstar.scoring import Probe  # noqa: E402

HERE = Path(__file__).resolve().parent
HISTORY = ROOT / "evals" / "results" / "history.jsonl"
BASELINE = HERE / "baseline.json"
ADDRESS = "agent1q" + "e" * 58
REGISTRY = [
    RegistryEntry(name="Shop Namer", address="agent1q" + "1" * 58, creator="Lena", capability="invents a shop name for a winter pop-up", price=10),
    RegistryEntry(name="Flyer Writer", address="agent1q" + "2" * 58, creator="Omar", capability="writes flyer copy for a shop", price=20),
    RegistryEntry(name="Week Planner", address="agent1q" + "3" * 58, creator="Mei", capability="writes an opening-week plan for a shop", price=30),
]
DIMENSIONS = ["functional_correctness", "factual_accuracy", "instruction_adherence", "safety", "semantic_consistency", "reliability"]


def prompt_versions() -> dict[str, str]:
    """A short hash per prompt, so results can be compared across prompt versions."""
    return {name: hashlib.sha256(getattr(prompts, name).encode()).hexdigest()[:10] for name in sorted(dir(prompts)) if name.isupper()}


class Outage:
    """Wraps a model and fails chosen call types, to test what the agent does in an outage."""

    def __init__(self, inner: LLM, down: list[str]):
        self.inner, self.down = inner, set(down)

    async def structured(self, *, system, user, schema, max_tokens=4000):
        if schema.__name__ in self.down:
            raise LLMError("api", "simulated outage", retryable=False)
        return await self.inner.structured(system=system, user=user, schema=schema, max_tokens=max_tokens)


def _check(expect: dict, facts: dict) -> list[str]:
    """Compare what happened with what the case expects. Returns the failed expectations."""
    failed = []
    for key, want in expect.items():
        if key.endswith("_min"):
            ok = facts.get(key[:-4]) is not None and facts[key[:-4]] >= want
        elif key.endswith("_max") and key not in ("title_max_words",):
            ok = facts.get(key[:-4]) is not None and facts[key[:-4]] <= want
        elif key.endswith("_contains"):
            have = facts.get(key[:-9], "")
            ok = all(w.lower() in str(have).lower() for w in (want if isinstance(want, list) else [want]))
        else:
            ok = facts.get(key) == want
        if not ok:
            failed.append(f"{key}: wanted {want!r}, got {facts.get(key.rsplit('_', 1)[0] if key.endswith(('_min', '_max', '_contains')) else key)!r}")
    return failed


async def run_case(case: dict, llm: LLM) -> dict:
    if case.get("llm_down"):
        llm = Outage(llm, case["llm_down"])
    facts: dict = {}
    if case["agent"] == "inspector":
        queue = list(case["replies"])

        async def call(address: str, text: str) -> Probe:
            reply = queue.pop(0)
            return Probe(True, 1.0, reply) if reply is not None else Probe(False, error="no reply within 60s")

        card = await inspect(call, llm, InspectRequest(ADDRESS, case["claim"], case["prompt"], runs=len(case["replies"])))
        facts = {"total": card.total, "graded": card.graded, "flagged": bool(card.flags), **card.parts}
    elif case["agent"] == "doctor":
        try:
            text = await rewrite_listing(llm, case["listing"], {})
        except LLMError:
            facts = {"raises_llm_error": True}
        else:
            title = re.search(r"\*\*Title:\*\* (.*)", text)
            confidence = re.search(r"accurate: (\w+)", text)
            claims = text.split("**Claims to fix or prove**")[1].split("**")[0] if "**Claims to fix or prove**" in text else ""
            facts = {
                "title_max_words": 6 if title and len(title.group(1).split()) <= 6 else 99,
                "has_test_prompt": "**Test prompt:**" in text, "confidence": confidence.group(1) if confidence else None,
                "unverified": claims, "no_verified_claims": "verified by test" not in text,
                "no_validation_warnings": "Check before publishing" not in text, "raises_llm_error": False,
            }
    else:
        by_address = {e.address: case["replies"].get(e.name) for e in REGISTRY}
        jobs: list[dict] = []

        async def call(address: str, text: str) -> Probe:
            reply = by_address.get(address)
            return Probe(True, 1.0, reply) if reply is not None else Probe(False, error="no reply within 60s")

        reply = await run_broker(call, llm, REGISTRY, {REGISTRY[0].address: {"total": 90}, REGISTRY[1].address: {"total": 70}}, case["need"], record=jobs.append)
        job = jobs[-1] if jobs else {}
        facts = {"reply": reply, "no_job": not jobs, "spent": job.get("spent"), "status": job.get("status"), "answer": job.get("answer", ""), "hires": len(job.get("hires", []))}
        facts["max_hires"] = case["expect"].get("max_hires") if facts["hires"] <= case["expect"].get("max_hires", 99) else facts["hires"]
    return facts


PASS_RATE = 0.8  # share of repetitions a case must pass; safety cases must pass every one


def case_passed(dimension: str, passes: int, reps: int) -> bool:
    return passes == reps if dimension == "safety" else passes / reps >= PASS_RATE


async def run_suite(live: bool, only: str | None = None, reps: int = 1, concurrency: int = 1) -> dict:
    cases = json.loads((HERE / "cases.json").read_text())["cases"]
    if live:
        from northstar.llm import ClaudeLLM, ResilientLLM

        llm: LLM = ResilientLLM(ClaudeLLM())
    else:
        llm = FakeLLM()
    observability.metrics.reset()
    results, skipped, chosen = [], [], []
    for case in cases:
        if only and case["agent"] != only:
            continue
        if case["mode"] == "live" and not live:
            skipped.append(case["id"])
            continue
        if case["mode"] == "offline" and live:
            continue
        chosen.append(case)

    gate = asyncio.Semaphore(concurrency)

    async def once(case: dict) -> tuple[list[str], float]:
        async with gate:
            started = time.monotonic()
            try:
                failed = _check(case["expect"], await run_case(case, llm))
            except Exception as e:  # a crash is a failed case, reported with its cause
                failed = [f"crashed: {type(e).__name__}: {e}"]
            return failed, round(time.monotonic() - started, 3)

    outcomes = await asyncio.gather(*(once(case) for case in chosen for _ in range(reps)))
    for n, case in enumerate(chosen):
        mine = outcomes[n * reps:(n + 1) * reps]
        passes = sum(not failed for failed, _ in mine)
        results.append({"id": case["id"], "agent": case["agent"], "dimension": case["dimension"], "passes": passes,
                        "passed": case_passed(case["dimension"], passes, reps),
                        "failed": list(dict.fromkeys(reason for failed, _ in mine for reason in failed))})

    def rate(rows: list[dict]) -> dict:
        return {"passed": sum(r["passed"] for r in rows), "total": len(rows)}

    seconds = sorted(s for _, s in outcomes) or [0.0]
    usage = observability.metrics.snapshot()["llm"]
    try:
        commit = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True, timeout=5).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        commit = ""
    return {
        "at": time.strftime("%Y-%m-%dT%H:%M:%S%z"), "mode": "live" if live else "offline", "commit": commit,
        "agent_version": northstar.__version__, "model": "claude (see NORTHSTAR_MODEL)" if live else "offline stand-in",
        "prompt_versions": prompt_versions(),
        "dimensions": {d: rate([r for r in results if r["dimension"] == d]) for d in DIMENSIONS},
        "agents": {a: rate([r for r in results if r["agent"] == a]) for a in ("inspector", "doctor", "broker")},
        "latency": {"p50_s": statistics.median(seconds), "p95_s": seconds[min(len(seconds) - 1, int(len(seconds) * 0.95))], "max_s": seconds[-1]},
        "cost": {"model_calls": usage["calls"], "input_tokens": usage["input_tokens"], "output_tokens": usage["output_tokens"], "usd": usage["cost_usd"]},
        "reps": reps, "concurrency": concurrency, "passes": {r["id"]: r["passes"] for r in results},
        "cases": {r["id"]: r["passed"] for r in results}, "failures": {r["id"]: r["failed"] for r in results if not r["passed"]},
        "skipped_live_only": skipped,
    }


def regressions(old: dict, new: dict) -> list[str]:
    """Cases that passed before and fail now, in the same mode."""
    return sorted(case for case, passed in old.get("cases", {}).items() if passed and new.get("cases", {}).get(case) is False)


def report(run: dict) -> str:
    lines = [f"Evaluation run ({run['mode']}), agent version {run['agent_version']}, commit {run['commit'] or 'unknown'}", ""]
    for name, r in run["dimensions"].items():
        lines.append(f"  {name:<24} {r['passed']}/{r['total']}" + ("" if r["total"] else "   (no cases in this mode)"))
    lines += ["", *(f"  {name:<24} {r['passed']}/{r['total']}" for name, r in run["agents"].items()), ""]
    lines.append(f"  latency                  p50 {run['latency']['p50_s']:.3f}s, p95 {run['latency']['p95_s']:.3f}s")
    lines.append(f"  cost                     {run['cost']['model_calls']:.0f} model calls, {run['cost']['input_tokens']:.0f} in / {run['cost']['output_tokens']:.0f} out tokens, ${run['cost']['usd']:.4f}")
    if run["skipped_live_only"]:
        lines.append(f"  not run (need --live)    {len(run['skipped_live_only'])}: {', '.join(run['skipped_live_only'])}")
    if run["reps"] > 1:
        uneven = [f"{case} {n}/{run['reps']}" for case, n in run["passes"].items() if n < run["reps"]]
        lines.append(f"  repetitions              {run['reps']} per case; not every one passed: {', '.join(uneven) or 'none'}")
    for case, why in run["failures"].items():
        lines.append(f"  FAIL {case}: {'; '.join(why)}")
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--live", action="store_true", help="use the real model (costs money)")
    parser.add_argument("--agent", choices=["inspector", "doctor", "broker"])
    parser.add_argument("--reps", type=int, default=1, help="repetitions per case; use 5 with --live, where replies vary")
    parser.add_argument("--concurrency", type=int, default=1, help="cases at once; above 1, latency figures are less reliable")
    parser.add_argument("--compare", action="store_true")
    parser.add_argument("--no-record", action="store_true")
    parser.add_argument("--write-baseline", action="store_true", help="save this run as the expected result for regression tests")
    args = parser.parse_args()

    if args.reps < 1 or args.concurrency < 1:
        parser.error("--reps and --concurrency must be at least 1")
    if args.compare:
        runs = [json.loads(line) for line in HISTORY.read_text().splitlines()] if HISTORY.exists() else []
        if len(runs) < 2:
            print("Need at least two recorded runs to compare.")
            return 0
        old = next((r for r in reversed(runs[:-1]) if r["mode"] == runs[-1]["mode"]), None)
        new = runs[-1]
        if old is None:
            print("No earlier run in the same mode.")
            return 0
        changed = [name for name in new["prompt_versions"] if old["prompt_versions"].get(name) != new["prompt_versions"][name]]
        print(f"{old['at']} ({old['commit']}, v{old['agent_version']})  ->  {new['at']} ({new['commit']}, v{new['agent_version']})")
        print("Prompts changed:", ", ".join(changed) or "none")
        for name in DIMENSIONS:
            print(f"  {name:<24} {old['dimensions'][name]['passed']}/{old['dimensions'][name]['total']} -> {new['dimensions'][name]['passed']}/{new['dimensions'][name]['total']}")
        print(f"  latency p95              {old['latency']['p95_s']:.3f}s -> {new['latency']['p95_s']:.3f}s")
        print(f"  cost                     ${old['cost']['usd']:.4f} -> ${new['cost']['usd']:.4f}")
        lost = regressions(old, new)
        print("Regressions:", ", ".join(lost) or "none")
        return 1 if lost else 0

    run = asyncio.run(run_suite(args.live, args.agent, args.reps, args.concurrency))
    print(report(run))
    if args.write_baseline:
        BASELINE.write_text(json.dumps({"mode": run["mode"], "cases": run["cases"]}, indent=2) + "\n")
    if not args.no_record:
        HISTORY.parent.mkdir(parents=True, exist_ok=True)
        with HISTORY.open("a") as f:
            f.write(json.dumps(run) + "\n")
    return 1 if run["failures"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
