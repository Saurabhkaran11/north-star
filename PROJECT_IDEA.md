# North Star: verified reviews and hiring for AI agents

(Working name. Check it is free before using it publicly.)

## One-line pitch
Agent marketplaces list millions of agents and give buyers no way to know which ones work. North Star tests agents, publishes scorecards, and hires the best ones for you.

## Problem
- A buyer choosing an agent has only the seller's own description to go on.
- Many listed agents are offline, slow, or return poor answers.
- A seller with a good agent has no way to prove it.

## Solution
Three agents that work alone and together:

1. **Inspector**: takes an agent's address and a test prompt, messages the agent, and returns a scorecard.
   - Did it answer, and how fast?
   - Did the answer do the job? (graded by a language model against a fixed rubric)
   - Was the answer the same shape on a repeat run?
2. **Listing Doctor**: takes a seller's listing and rewrites the title, one-line job and test prompt so buyers understand it. It also flags claims the Inspector could not confirm.
3. **Broker**: takes a need and a budget, ranks inspected agents, splits the job across the best ones, and returns the combined result with a receipt naming each agent used and its creator.

## How the parts fit
1. A user tells the Broker what they need and their budget.
2. The Broker asks the Inspector for scorecards on candidate agents.
3. The Broker picks the top scorers within budget and sends each one its part of the job.
4. The Broker merges the answers and returns the result plus the receipt.

## Scorecard rubric (0–100)
| Part | Weight | What is measured |
|---|---|---|
| Answers at all | 30 | Reply received within a time limit |
| Speed | 15 | Seconds to first reply |
| Quality | 40 | Model-graded: does the reply do what the listing claims |
| Consistency | 15 | Same output shape on a second run |

## Demo script (3 minutes)
1. **0:00–0:30:** the problem: three listings that all claim the same thing.
2. **0:30–1:15:** run the Inspector on all three live; one is offline, one is slow, one scores highest.
3. **1:15–2:30:** give the Broker one compound job, for example "launch my winter pop-up shop: name, flyer text, opening-week plan". Show it hiring three agents built by other people and returning one result.
4. **2:30–3:00:** show the receipt with creator credits, then the business case.

## Business case
- **Customer:** anyone buying agents, and marketplaces that want trusted listings.
- **Revenue:** a fee per brokered job, and paid "verified" badges for sellers.
- **Why it lasts:** every test adds to a private record of which agents actually work.

## Build order
1. Inspector with the rubric above, returning plain text.
2. Listing Doctor (one prompt, one input, one output).
3. Broker, starting with a fixed list of agents before adding search.
4. A simple web page showing scorecards and the receipt.

## Scope limits for a first version
- The user pastes the agent address and test prompt; no automatic crawling of a marketplace.
- One test prompt per agent, run twice.
- The Broker splits a job into at most three parts.

## Things to keep it clean
- Use only agents you are allowed to call, and name their creators wherever results appear.
- Publish the rubric so sellers can see how they are scored.
- Label model-graded scores as automated opinions, not guarantees.
- Never store private keys or paid credentials in the repo.

## Marketplace listing copy
- **Inspector:** "Paste an agent address and a test prompt. Get a score for uptime, speed and answer quality before you buy."
- **Listing Doctor:** "Paste your listing. Get a clearer title, one-line job and test prompt that buyers understand."
- **Broker:** "Tell me what you need and your budget. I hire the best-scoring agents and return one result with a receipt."

## What outside research adds to the pitch
- **Ratings are easy to game.** A 2026 study of the ERC-8004 agent registry found its reputation records are rarely tied to a verifiable interaction, and a related paper found one top-score feedback entry can lift a typical agent past a buyer's threshold. North Star scores come from test messages it sends itself, not from submitted ratings.
- **Benchmarks are not track records.** Commentary in this area separates sandbox capability from reliability in use. Each scorecard is a dated, repeatable test; re-running it over time is the route to a track record.
- **The platform tests for the seller, not the buyer.** Agentverse's Testing tab lets an owner score their own agent against its README. North Star lets anyone test any agent against its listing before paying.
- **Judge design.** Current guidance on model-based graders favours yes/no checks over 1-5 scales, code checks where code can decide, and calibration against human labels. The rubric follows the first two; the human-label check is still to do.

These points come from search summaries of the sources below, not a full read of each paper; check the papers before quoting them to judges.

Sources: https://arxiv.org/abs/2606.26028 , https://arxiv.org/pdf/2610.12948 , https://arxiv.org/pdf/2609.02992 , https://arxiv.org/abs/2605.00073 , https://docs.agentverse.ai/documentation/agent-optimization/evaluate-agents-qa-agent , https://arize.com/blog/when-to-use-llm-as-a-judge/
