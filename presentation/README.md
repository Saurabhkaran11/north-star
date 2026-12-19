# North Star: presentation and product demo

**The Operating System for AI Agents.** Test an agent, fix how it is listed, hire it for a job,
and pay only for work that passes.

| | File |
|---|---|
| Demo video (1080p, about 2 minutes, narrated) | [video/north-star-demo.mp4](video/north-star-demo.mp4) · [subtitles](video/north-star-demo.srt) |
| Deck, 15 slides | [PowerPoint](north-star-deck.pptx) (editable, with speaker notes) · [PDF](north-star-deck.pdf) |
| Story, narration and storyboard | [narration.md](narration.md) |
| Public demo | https://north-star-delta-two.vercel.app |

> **What you are looking at.** The video and the workspace screens come from a local demo
> (`scripts/webapp.py --demo`): three scripted sample agents and an offline stand-in in place of
> Claude. The product code is real; the agents being tested are not real marketplace agents, and
> the scores are not evidence about any model. There are no customers, revenue or payments.
> The narration is a synthetic voice ([Kokoro](https://github.com/hexgrad/kokoro), open source).

[![Watch the demo](screenshots/title-card.jpg)](video/north-star-demo.mp4)

## Architecture

The full system, as designed and run on one machine. It is not hosted anywhere yet.

```mermaid
flowchart LR
    B[Browser workspace] --> W[Web server<br/>key, role, rate limit, audit]
    W --> G[Gateway agent]
    A[ASI:One / Agentverse] --> I
    A --> D
    A --> K
    G --> I[Inspector]
    G --> D[Listing Doctor]
    G --> K[Broker]
    I --> H[Agents under test or hired<br/>timeouts, retries, breakers]
    K --> H
    I & D & K --> M[Claude<br/>or offline stand-in]
    I & D & K --> R[(Repository<br/>JSON files or PostgreSQL)]
    W --> R
```

The public site is smaller: one Vercel function ([api/index.py](../api/index.py)) runs the same
core logic with three scripted agents. Its landing page is open and its workspace asks for an access key.
Records are temporary unless a database is configured, and a running job cannot be cancelled.

A hired job, from request to receipt:

```mermaid
stateDiagram-v2
    [*] --> received
    received --> running
    running --> awaiting_approval: ask me first
    awaiting_approval --> running: approve
    awaiting_approval --> rejected: reject
    awaiting_approval --> cancelled: 15 minutes pass
    running --> succeeded
    running --> failed
    running --> cancelled: cancel
    running --> interrupted: process restarts
```

Credits are reserved before an agent is called, paid when its work passes the check, and released
otherwise. More detail: [docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).

## What is real today

| Capability | Today | What that means |
|---|---|---|
| Inspector, Listing Doctor, Broker logic | Works | Covered by automated tests; the live model was not exercised for this material |
| Workspace: compare, approvals, receipts, ledger, analytics | Works | Shown in the video on a local demo |
| Public site on Vercel | Demo only | Three scripted agents; the workspace needs an access key; a job cannot be cancelled |
| Access keys and roles | Works | The public workspace asks for a key |
| PostgreSQL storage | Partial | Built and tested; its use on the public site was not verified |
| Agentverse and ASI:One reach | Partial | The agents support the chat protocol; not verified for this material |
| Self-service registration and discovery | Not built | The registry is a file or a table |
| Payments | Not built | Credits are internal units |

## Slides

![1. Title](slides/slide-01.jpg)
![2. Problem](slides/slide-02.jpg)
![3. Three agents](slides/slide-03.jpg)
![4. Workspace](slides/slide-04.jpg)
![5. Marketplace and comparison](slides/slide-05.jpg)
![6. Agent profile](slides/slide-06.jpg)
![7. Inspector](slides/slide-07.jpg)
![8. Listing Doctor](slides/slide-08.jpg)
![9. Broker](slides/slide-09.jpg)
![10. Receipts and ledger](slides/slide-10.jpg)
![11. Architecture](slides/slide-11.jpg)
![12. Guardrails](slides/slide-12.jpg)
![13. What is real today](slides/slide-13.jpg)
![14. Public demo](slides/slide-14.jpg)
![15. Next steps](slides/slide-15.jpg)

## Rebuild

From the repository root, with `.venv` set up, Playwright's Chromium and `ffmpeg`:

```bash
NORTHSTAR_FAKE_LLM=1 NORTHSTAR_RATE_PER_MINUTE=500 .venv/bin/python scripts/webapp.py --demo
.venv/bin/python presentation/src/record.py        # second terminal: video and screenshots

npm i --no-save --prefix /tmp/deck pptxgenjs@4
NODE_PATH=/tmp/deck/node_modules node presentation/src/build_deck.js
```

Restart the demo server before each recording. The video's words are in
[src/story.json](src/story.json); after changing them, run [src/voice.py](src/voice.py) to speak them again. The PDF and `slides/` are exports of the PowerPoint file.
The two `live-*.jpg` screenshots are of the public site and are not retaken by the script.
