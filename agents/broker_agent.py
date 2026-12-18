"""Broker agent: state a need and a budget, get one result and a receipt."""

from __future__ import annotations

import os

import asyncio

from northstar import config, reliability
from northstar.broker import run_broker
from northstar.chat import make_chat_agent
from northstar.llm import LLM, default_llm
from northstar.runtime import Services, audit, build_services

KEY = "broker"
NAME = "northstar-broker"
PORT = 8103
DESCRIPTION = (
    "Tell me what you need and your budget. I hire the best-scoring agents for each part "
    "and return one result with a receipt naming every agent used and who made it."
)


def build(seed: str | None = None, mailbox: bool | None = None, llm: LLM | None = None, timeout_s: float | None = None,
          services: Services | None = None, trusted_gateways: set[str] | None = None,
          approval: str | None = None, retries: int | None = None):
    llm = llm or default_llm()
    services = services or build_services()
    repo = services.repo

    async def handle(text: str, call) -> str:
        ctx = reliability.current()
        # Read both per request so new registry entries and scorecards apply at once.
        registry, scorecards = await asyncio.gather(asyncio.to_thread(repo.load_registry), asyncio.to_thread(repo.latest_scorecards))

        def record(job: dict) -> None:
            repo.save_job(job)
            audit(repo, "job.recorded", target=ctx.owner, status=job.get("status"), spent=job.get("spent"), budget=job.get("budget"))

        return await run_broker(
            call, llm, registry, scorecards, text, record=record,
            owner=ctx.owner, repo=repo,
            approval=config.BROKER_APPROVAL if approval is None else approval,
            retries=config.BROKER_RETRIES if retries is None else retries,
            breakers=services.breakers,
            execution_id=ctx.execution_id, correlation_id=ctx.correlation_id,
            on_event=lambda kind, **data: services.executions.event(ctx.execution_id, kind, **data),
        )

    return make_chat_agent(
        name=NAME,
        seed=seed or config.seed_for(KEY),
        port=PORT,
        handler=handle,
        description=DESCRIPTION,
        readme_path=str(config.REPO_ROOT / "agents" / "readmes" / "broker.md"),
        handle=os.environ.get("NORTHSTAR_BROKER_HANDLE", "northstar-broker"),
        avatar_url=os.environ.get("NORTHSTAR_AVATAR_URL"),
        mailbox=mailbox,
        timeout_s=timeout_s or config.PROBE_TIMEOUT_S,
        services=services,
        trusted_gateways=trusted_gateways,
    )


if __name__ == "__main__":
    build().run()
