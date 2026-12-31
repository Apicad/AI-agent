# Evals

These check whether an agent finds the right notes and answers correctly.

```sh
cd app && npm install && cd ..
node app/evals/run.mjs                                     # made-up sample notes
node app/evals/run.mjs --vault <path> --cases <file>       # your own notes
npm run test:evals                                         # tests, no model calls
```

You need Claude Code installed and signed in. Each question is one model call.

## What it measures

- **Found the right page:** the agent opened a page that holds the answer.
- **Right answer:** the answer contains every expected fact.

The two are separate on purpose. Right page and wrong answer means the agent misread the
page. Wrong page means the index or the page title needs work.

Always include questions the notes can't answer (`"pages": []`), to catch made-up answers.

## Limits

Answers are checked by looking for words, so a correct answer in other words can fail, and a
wrong one that contains the word can pass. Read the saved answers (`--out`) before trusting
a number. A few questions show problems, but they don't prove small improvements.

## Task record

`fleet-tools send --wait` saves one line per task in `~/.pixel-agents/runs.jsonl`: the agent,
the start of the message, the outcome, the time and the tokens.

```sh
node app/scripts/fleet-tools.mjs runs             # totals per agent
node app/scripts/fleet-tools.mjs runs --failed    # tasks that failed
```
