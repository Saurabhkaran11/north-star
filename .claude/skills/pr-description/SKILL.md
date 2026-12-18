---
name: pr-description
description: Write a complete pull request description from the actual changes on the current branch, and open the PR when asked. Use when the user says "write a PR description", "open a PR", "create a pull request", "describe my changes", or finishes a piece of work that needs review.
---

# PR description

Write a pull request description a reviewer can trust without re-deriving it from the diff.
Every statement in it must come from something you looked at in this session.

## 1. Gather the facts

Run these and read the output before writing anything:

```bash
git status --short
git branch --show-current
git log --oneline <base>..HEAD        # base is main unless the user names another
git diff --stat <base>...HEAD
git diff <base>...HEAD                # read it; for a very large diff read file by file
```

If there are uncommitted changes, say so and ask whether they belong in this PR.

Then collect test evidence. Run the project's checks now if they have not been run since
the last change, and keep the exact commands and their result lines. In this repo:

```bash
.venv/bin/python -m pytest -q
.venv/bin/python scripts/local_smoke.py
.venv/bin/python evals/inspector_judge/run_eval.py --self-test
```

## 2. Write the description

Use this structure. Drop a section only when it truly has nothing to say.

```markdown
## Summary
Two or three sentences: what this PR does and why, for someone who has not seen the work.

## What changed
Grouped by area, not by file. One line per change, saying what it does.

## How it was tested
Each command that was run and its result line, copied from the output.

## Not tested
What was not exercised and why (no credentials, needs a live service, out of scope).
Never leave this out when something is untested.

## Risks and rollback
What could go wrong for users or other code, and how to undo the change.

## Follow-ups
Work this PR deliberately leaves for later, and decisions waiting on someone.

## Reviewer notes
Where to start reading, and anything that looks odd but is intentional.
```

Title: under 70 characters, imperative, says the outcome ("Add Inspector, Listing Doctor
and Broker agents"), no ticket prefix unless the repo uses them.

## 3. Rules

- Report only what you verified. "Tests pass" needs the command and its output line.
  If a check failed or was skipped, say that plainly.
- Describe behaviour, not effort. No "refactored extensively", no adjectives about quality.
- Name secrets handling when the change touches credentials, seeds or keys, and confirm
  none are in the diff (`git diff <base>...HEAD | grep -iE "api[_-]?key|secret|seed="`).
- Call out anything a reviewer must do by hand: migrations, new environment variables,
  accounts to create.
- Keep it scannable: short lines, tables for commands and results when there are several.

## 4. Deliver

Save the description to `PR_DESCRIPTION.md` at the repo root and show it to the user.

Opening the PR publishes the code. Before pushing or creating a repository, confirm with
the user which remote and visibility they want. Then:

```bash
git push -u origin <branch>
gh pr create --base <base> --title "<title>" --body-file PR_DESCRIPTION.md
```

End the PR body with the attribution line the session specifies, if it specifies one.
