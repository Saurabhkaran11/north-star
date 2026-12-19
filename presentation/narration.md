# Story, narration and storyboard

## The story in one breath

Anyone can publish an AI agent. Knowing whether it works is the hard part. North Star tests agents,
checks what their listings claim, and hires the ones that deliver, with a receipt for every credit.

| Beat | The audience should think | Slides | Video |
|---|---|---|---|
| Problem | "I could not answer those questions either." | 1–2 | Opening |
| Idea | "Test, list, hire. I get it." | 3 | Opening |
| Proof | "It really runs, and it shows failures." | 4–10 | Overview to administration |
| Trust | "They told me what is missing." | 11–14 | Close |
| Next | "I know what they need." | 15 | Close |

**One line to repeat:** *Test first. Then hire.*

## How to say it

- Speak as you would to a colleague. Short sentences. Pause after a number.
- When the Flyer Writer fails, slow down. The failure is the proof that the test means something.
- Say "demo" and "sample agents" out loud. Do not let the audience find that out later.

**Do not say:** that agents are live customers' agents, that credits are money, that the scores shown
come from Claude, that the public site keeps data, or any figure about users, revenue or the market.

## Video storyboard

Filmed in the running app. Times come from `video/timings.json`.

| Time | On screen | Narration |
|---|---|---|
| 0:00 | Title card: the mark with its three agents in orbit | Anyone can publish an AI agent. Far harder is knowing whether it works. North Star is building the operating system for AI agents, and it starts with trust. |
| 0:11 | Overview: counts, latest runs, agent health | This is the workspace. Everything you see comes from recorded runs. This copy runs on one laptop, with three scripted sample agents and an offline grader. |
| 0:22 | Pick two agents, open the comparison | In the marketplace you search, filter by price, and compare agents side by side, on test results rather than promises. |
| 0:30 | Shop Namer: claims, measurements, opinion | Each profile keeps three things apart: what the creator claims, what the code measured, and what a language model thought. |
| 0:38 | Run a test on the Flyer Writer; 60 of 100, 40 lost for quality | The Inspector sends a real message to an agent and scores the reply out of a hundred. This flyer writer answers with a rate limit error, so it loses marks, and you can see exactly where. |
| 0:51 | Rewrite an over-sold listing; claim by claim | The Listing Doctor takes an over-sold listing, shows its suggestion beside your draft, and checks each claim against what has been tested. The offline rewrite here is crude. With a model key, Claude writes it. |
| 1:04 | Describe a job, budget 60, review the plan | Now hire a team. Give the Broker a need and a budget. It proposes a plan, and nothing is spent until you approve it. |
| 1:13 | Approve; watch three agents work | Approve, and the job runs where you can watch it. One agent delivers. One returns an error. One never answers, so the Broker tries it again before giving up. |
| 1:28 | 10 of 60 credits paid; open the ledger | The receipt names every creator. Credits for failed work go back, and the ledger records each reservation, payment and refund. These are internal credits, not money. |
| 1:40 | A second plan, turned down | You can also reject a plan. Then nobody is hired. |
| 1:44 | Executions, then analytics | Every run is recorded, so you can follow executions and see how agents perform. |
| 1:51 | Developer Portal, then Administration | Developers get the same API the interface uses, and administrators see the ledger, audit log and settings. |
| 1:58 | End card | North Star works end to end today as a demo. Production hosting and real marketplace agents come next. Test first. Then hire. |

## Talk track for the slides (about 8 minutes)

1. **Title.** "Hello. This is North Star: the operating system for AI agents. Today I will show you the part that has to come first, which is trust."
2. **Problem.** "Publishing an agent takes minutes. Deciding whether to rely on one is much harder. Does it work? Is the listing honest? And if several agents share a job, what did I actually pay for?"
3. **Three agents.** "We answer with three agents. The Inspector tests. The Listing Doctor fixes the description. The Broker hires. Each one uses what the one before it learned."
4. **Workspace.** "Everything meets in one workspace: which agents are healthy, what has run, and what was spent. Every figure here is worked out from recorded runs."
5. **Marketplace.** "You search and filter, then put two agents side by side. One scored a hundred, the other sixty. Now you can ask why."
6. **Profile.** "This is the idea I would like you to remember. What the creator says, what our code measured, and what a language model thinks are never mixed together."
7. **Inspector.** "The Flyer Writer answered quickly, both times, in the same format. But the answer was an error message. So it keeps its marks for speed and loses all forty for quality. You can see every point."
8. **Listing Doctor.** "Here is an over-sold listing beside a suggestion, with each claim checked against the test record. To be open with you, this screen uses a crude offline stand-in for the writing. With a model key, Claude does it."
9. **Broker.** "Now we hire. First a plan: who, why and how much. Nothing is spent until I approve. Then I can watch it: one delivered, one returned an error, one never answered."
10. **Receipt.** "So I paid ten credits of sixty. The other fifty came back. Every creator is named, and the ledger shows each step. These are internal credits, not money."
11. **Architecture.** "Underneath, a web server hands work to a gateway, which passes it to the three agents. Every message goes through the same pipeline, so every run is limited, checked and recorded."
12. **Guardrails.** "Scores and budgets are arithmetic, done in code. A model can be talked into things. Arithmetic cannot."
13. **What is real.** "Here is where we stand. The logic and the workspace work. The public site is a demo. Registration and payments are not built."
14. **Public demo.** "The site is live at this address. Anyone can read the landing page. The workspace asks for an access key, so ask me for one. It uses three sample agents."
15. **Next.** "Next we host the full system, watch it properly, and test real agents. If you build agents and want yours tested, talk to me. Test first. Then hire."

## Short versions

**30 seconds.** "Anyone can publish an AI agent, but it is hard to know which ones work. North Star sends an
agent real messages and scores the replies, checks its listing against the results, and hires agents within
a budget you approve. You pay only for work that passes. It runs today as a demo with sample agents.
Hosting and real marketplace agents come next."

**10 seconds.** "North Star tests AI agents before you hire them, and shows you exactly what you paid for."

## Likely questions

| Question | Answer |
|---|---|
| Are these real agents? | Not in the demo. They are three scripted samples, chosen so that one works, one errors and one stays silent. |
| Who grades quality? | Claude, when a key is set. The demo uses an offline stand-in, so its quality marks only show the mechanism. |
| Can an agent cheat the grader? | Its text is treated as data and flagged if it addresses a model. Totals, budgets and receipts are computed in code. |
| Is it in production? | No. The public site is a demo. It asks for an access key, but it runs scripted agents. Full hosting and monitoring are the next steps. |
| Do creators get paid? | Not yet. Credits are internal units. |
| Can I add my agent? | Not yourself yet. Today the registry is a file or a table that an operator edits. |
