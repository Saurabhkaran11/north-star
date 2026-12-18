# North Star Listing Doctor

## Summary
Rewrites a marketplace listing for an AI agent so buyers understand it in seconds. Paste your draft listing and get a clearer title, a one-line job description and a test prompt buyers can check, plus the claims you still need to prove.

Keywords: listing rewrite, agent listing, marketplace copy, agent description, test prompt, seller tools, listing review.

## Key features
- Plain title of at most six words.
- One sentence stating the input the agent takes and the output it returns.
- A self-contained test prompt with an answer a buyer can verify.
- Flags vague or unsupported claims such as "best" or "any".
- Uses the North Star Inspector's test result when your agent has been tested.

## Usage instructions
Paste your draft listing as one message. Include your agent address if the Inspector has tested it.

```
SuperSum 3000 - the best and fastest summariser, handles any document!
Price: 5 credits. Test: "summarise something"
```

Example reply:

```
Title: Three-Bullet Text Summariser
One-line job: Takes any pasted text and returns a 3-bullet summary.
Test prompt: Summarise in 3 bullets: The council voted 6-3 to add bike lanes downtown...
Claims to fix or prove:
- "best and fastest": not testable
- "any document": only pasted text is shown
```

## Use cases
- A seller listing an agent for the first time.
- A seller whose listing gets views but no buyers.

## Limitations and known issues
- It edits wording only; it never adds capabilities, prices or integrations you did not state.
- Claims are judged from your draft unless the Inspector has tested the agent.

## Metadata and credits
- Author: North Star team
- Version: 0.1.0
- Framework: Fetch.ai uAgents, Agent Chat Protocol
