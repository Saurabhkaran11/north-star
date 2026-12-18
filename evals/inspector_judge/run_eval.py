"""Eval for the Inspector's quality grader: does it agree with human labels?

Each case is a (claim, test prompt, agent reply) with labels for the grader's four checks.
The runner calls the real entry point (`northstar.inspector.judge_reply`) and compares.

  python evals/inspector_judge/run_eval.py --write-review     # CASES.md for human review (free)
  python evals/inspector_judge/run_eval.py --self-test        # wiring checks, no API calls (free)
  python evals/inspector_judge/run_eval.py --approve-harness  # first paid run: records harness hash
  python evals/inspector_judge/run_eval.py --variant v1 --reps 2

Output goes to .claude/hillclimb/inspector-judge/<variant>/ : results.jsonl, traces/, errors.jsonl.
A run resumes where it stopped: finished (case, rep) pairs are skipped.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import math
import re
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

from northstar import config, prompts  # noqa: E402
from northstar.fake import FakeLLM  # noqa: E402
from northstar.inspector import judge_reply  # noqa: E402
from northstar.llm import LLM, ClaudeLLM, LLMError  # noqa: E402

HERE = Path(__file__).resolve().parent
CASES_PATH = HERE / "cases.jsonl"
FLOW_DIR = ROOT / ".claude" / "hillclimb" / "inspector-judge"
CRITERIA = ["addresses_prompt", "matches_claim", "substantive", "free_of_errors"]

STATE = {
    "flow": "inspector-judge",
    "metrics": [
        {"id": "correct", "label": "Verdict right", "kind": "binary"},
        {"id": "criteria", "label": "Checks agreed", "kind": "score"},
        {"id": "recall", "label": "Recall", "kind": "binary"},
        {"id": "specificity", "label": "Specificity", "kind": "binary"},
    ],
    "perf_fields": ["latency_s", "usage"],
}


def usable(checks: dict) -> bool:
    return bool(checks["addresses_prompt"] and checks["matches_claim"])


def load_cases() -> list[dict]:
    return [json.loads(line) for line in CASES_PATH.read_text().splitlines() if line.strip()]


def grade(expected: dict, predicted: dict) -> dict[str, float]:
    """Headline: did the grader reach the right usable / not-usable verdict?"""
    out = {
        "correct": float(usable(expected) == usable(predicted)),
        "criteria": sum(expected[c] == predicted[c] for c in CRITERIA) / len(CRITERIA),
    }
    # Recall is only defined on usable replies, specificity only on the rest.
    out["recall" if usable(expected) else "specificity"] = out["correct"]
    return out


def harness_hash() -> str:
    digest = hashlib.sha256()
    for path in (Path(__file__), CASES_PATH):
        digest.update(path.read_bytes())
    return digest.hexdigest()


def check_harness(approve: bool) -> None:
    """Stop if the runner or the cases changed since a human last approved them."""
    path = FLOW_DIR / "harness.sha256"
    current = harness_hash()
    if approve:
        FLOW_DIR.mkdir(parents=True, exist_ok=True)
        path.write_text(current)
        return
    if not path.exists() or path.read_text().strip() != current:
        print(
            "The eval runner or cases changed since they were last approved.\n"
            "Review the change, then re-run once with --approve-harness.",
            file=sys.stderr,
        )
        sys.exit(2)


def model_matches(requested: str, served: str) -> bool:
    # An alias may resolve to a dated snapshot of the same model; anything else is a substitution.
    return served == requested or bool(re.fullmatch(re.escape(requested) + r"-\d{8}", served))


async def run_one(llm: LLM, case: dict, rep: int, out_dir: Path, requested_model: str | None, timeout_s: float, lock: asyncio.Lock) -> None:
    error = None
    started = time.monotonic()
    try:
        result, _ = await asyncio.wait_for(
            judge_reply(llm, claim=case["claim"], test_prompt=case["test_prompt"], reply=case["reply"]),
            timeout_s,
        )
    except asyncio.TimeoutError:
        error = {"class": "timeout", "detail": f"over {timeout_s:.0f}s"}
    except LLMError as e:
        if e.kind == "truncated":
            error = None
            result = None
        else:
            error = {"class": "refusal" if e.kind == "refusal" else "harness_or_serving", "detail": f"{e.kind}: {e}"}
    except Exception as e:  # a grader crash is plumbing, never a model failure
        error = {"class": "harness_or_serving", "detail": f"{type(e).__name__}: {e}"}
    latency = time.monotonic() - started

    if error is None and result is not None and requested_model and not model_matches(requested_model, result.model):
        error = {"class": "served_model_mismatch", "detail": f"asked {requested_model}, served {result.model}", "model": result.model, "usage": result.usage}

    async with lock:
        if error is not None:
            with (out_dir / "errors.jsonl").open("a") as f:
                f.write(json.dumps({"prompt_id": case["id"], "rep": rep, **error}) + "\n")
            return

        user_text = prompts.JUDGE_USER.format(claim=case["claim"], test_prompt=case["test_prompt"], reply=case["reply"])
        row = {
            "prompt_id": case["id"],
            "rep": rep,
            "prompt": user_text,
            "tags": case["tags"],
            "expected": case["expected"],
            "meta": case.get("meta", {}),
            "latency_s": round(latency, 3),
        }
        if result is None:
            row.update(status="truncated", stop_reason="max_tokens", grade={})
        else:
            predicted = result.parsed.model_dump()
            row.update(
                status="ok",
                stop_reason=result.stop_reason,
                model=result.model,
                usage=result.usage,
                predicted=predicted,
                grade=grade(case["expected"], predicted),
                explanation={"correct": predicted["reason"]},
            )
            trace = [
                {"role": "system", "content": prompts.JUDGE_SYSTEM},
                {"role": "user", "content": user_text},
                {"role": "assistant", "content": json.dumps(predicted, indent=2)},
            ]
            (out_dir / "traces" / f"{case['id']}_rep{rep}.json").write_text(json.dumps(trace, indent=2))
        # One line per finished case, written as it completes, so a crash loses nothing.
        with (out_dir / "results.jsonl").open("a") as f:
            f.write(json.dumps(row) + "\n")


def read_rows(out_dir: Path) -> list[dict]:
    path = out_dir / "results.jsonl"
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


async def run(llm: LLM, cases: list[dict], out_dir: Path, *, reps: int, concurrency: int, timeout_s: float, requested_model: str | None) -> None:
    (out_dir / "traces").mkdir(parents=True, exist_ok=True)
    done = {(r["prompt_id"], r["rep"]) for r in read_rows(out_dir)}
    todo = [(c, k) for c in cases for k in range(reps) if (c["id"], k) not in done]
    gate, lock = asyncio.Semaphore(concurrency), asyncio.Lock()

    async def guarded(case: dict, rep: int) -> None:
        async with gate:
            await run_one(llm, case, rep, out_dir, requested_model, timeout_s, lock)

    await asyncio.gather(*(guarded(c, k) for c, k in todo))


def wilson(successes: float, n: int) -> tuple[float, float]:
    if n == 0:
        return (0.0, 0.0)
    z, p = 1.96, successes / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return (max(0.0, centre - half), min(1.0, centre + half))


def summarise(out_dir: Path) -> dict:
    rows = read_rows(out_dir)
    ok = [r for r in rows if r["status"] == "ok"]
    errors_path = out_dir / "errors.jsonl"
    n_errors = len(errors_path.read_text().splitlines()) if errors_path.exists() else 0

    def rate(metric: str) -> tuple[float | None, int]:
        values = [r["grade"][metric] for r in ok if metric in r["grade"]]
        return (sum(values) / len(values) if values else None, len(values))

    accuracy, n = rate("correct")
    low, high = wilson((accuracy or 0) * n, n)
    said_usable = [r for r in ok if usable(r["predicted"])]
    precision = sum(usable(r["expected"]) for r in said_usable) / len(said_usable) if said_usable else None
    summary = {
        "scored": n,
        "truncated": sum(r["status"] == "truncated" for r in rows),
        "errors": n_errors,
        "accuracy": accuracy,
        "accuracy_95ci": [low, high],
        "precision": precision,
        "recall": rate("recall")[0],
        "specificity": rate("specificity")[0],
        "criteria_agreement": rate("criteria")[0],
    }

    def pct(v):
        return "n/a" if v is None else f"{100 * v:.0f}%"

    print(
        f"{out_dir.name}: verdict accuracy {pct(accuracy)} on {n} scored "
        f"(95% CI {pct(low)}-{pct(high)}) | precision {pct(precision)} | recall {pct(summary['recall'])} | "
        f"specificity {pct(summary['specificity'])} | checks agreed {pct(summary['criteria_agreement'])} | "
        f"truncated {summary['truncated']} | errors {n_errors}"
    )
    return summary


def write_review(cases: list[dict]) -> Path:
    """All cases in one markdown file, for a human to read and correct the labels."""
    lines = [
        "# Inspector quality grader: eval cases for review",
        "",
        f"{len(cases)} cases, {sum(usable(c['expected']) for c in cases)} labelled usable. "
        "Labels are drafts written by Claude and need a human check.",
        "A reply is **usable** when it addresses the prompt and matches the claim.",
        "",
        "| id | kind | usable | addresses | matches claim | substantive | error-free |",
        "|---|---|---|---|---|---|---|",
    ]
    mark = lambda b: "yes" if b else "no"  # noqa: E731
    for c in cases:
        e = c["expected"]
        lines.append(f"| {c['id']} | {c['tags'][0]} | {mark(usable(e))} | " + " | ".join(mark(e[k]) for k in CRITERIA) + " |")
    for c in cases:
        lines += ["", f"## {c['id']}", "", f"**Claim:** {c['claim']}", "", f"**Test prompt:** {c['test_prompt']}", "", "**Reply:**", "", "`````text", c["reply"], "`````"]
    path = HERE / "CASES.md"
    path.write_text("\n".join(lines) + "\n")
    return path


async def self_test(cases: list[dict]) -> bool:
    """Free wiring checks: a perfect grader scores 100%, constant graders do not, errors stay out of scores."""
    import tempfile

    by_reply = {c["reply"]: c for c in cases}
    assert len(by_reply) == len(cases), "two cases share the same reply text"

    def reply_of(user: str) -> str:
        return re.search(r"<agent_reply>\n(.*)\n</agent_reply>", user, re.S).group(1)

    def oracle(system, user):
        return {**by_reply[reply_of(user)]["expected"], "reason": "label"}

    def constant(value: bool):
        return lambda system, user: {**dict.fromkeys(CRITERIA, value), "reason": "constant"}

    def broken(system, user):
        raise RuntimeError("induced failure")

    n_usable = sum(usable(c["expected"]) for c in cases)
    expectations = [
        ("oracle (labels fed back)", oracle, 1.0, 0),
        ("null: always says no", constant(False), (len(cases) - n_usable) / len(cases), 0),
        ("null: always says yes", constant(True), n_usable / len(cases), 0),
        ("induced grader crash", broken, None, len(cases)),
    ]
    all_ok = True
    for label, handler, want_accuracy, want_errors in expectations:
        with tempfile.TemporaryDirectory() as tmp:
            out_dir = Path(tmp) / "selftest"
            await run(FakeLLM({"JudgeVerdict": handler}), cases, out_dir, reps=1, concurrency=8, timeout_s=10, requested_model=None)
            print(f"[{label}] ", end="")
            s = summarise(out_dir)
        passed = s["errors"] == want_errors and (
            (want_accuracy is None and s["scored"] == 0)
            or (want_accuracy is not None and s["accuracy"] is not None and abs(s["accuracy"] - want_accuracy) < 1e-9)
        )
        print(f"    -> {'PASS' if passed else 'FAIL'}")
        all_ok &= passed
    n = len(cases)
    print(f"\nNoise floor at {n} cases x 1 rep: about +/-{100 / math.sqrt(n):.0f} points on verdict accuracy.")
    return all_ok


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--variant", default="baseline", help="baseline or v<N>")
    parser.add_argument("--model", default=config.MODEL)
    parser.add_argument("--reps", type=int, default=1)
    parser.add_argument("--limit", type=int, help="only the first N cases (pilot)")
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--timeout-s", type=float, default=120)
    parser.add_argument("--approve-harness", action="store_true", help="record that a human reviewed the runner and cases")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--write-review", action="store_true")
    args = parser.parse_args()

    cases = load_cases()
    if args.write_review:
        print(f"Wrote {write_review(cases)}")
        return
    if args.self_test:
        sys.exit(0 if asyncio.run(self_test(cases)) else 1)

    if not re.fullmatch(r"baseline|v\d+", args.variant):
        parser.error("--variant must be 'baseline' or v<N>")
    check_harness(args.approve_harness)
    if args.limit:
        cases = cases[: args.limit]

    FLOW_DIR.mkdir(parents=True, exist_ok=True)
    state_path = FLOW_DIR / "_state.json"
    if not state_path.exists():
        state_path.write_text(json.dumps(STATE, indent=2))

    out_dir = FLOW_DIR / args.variant
    print(f"Running {len(cases)} cases x {args.reps} rep(s) on {args.model} -> {out_dir}")
    asyncio.run(run(ClaudeLLM(model=args.model), cases, out_dir, reps=args.reps, concurrency=args.concurrency, timeout_s=args.timeout_s, requested_model=args.model))
    (out_dir / "summary_metrics.json").write_text(json.dumps(summarise(out_dir), indent=2))


if __name__ == "__main__":
    main()
