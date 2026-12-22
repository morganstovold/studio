---
name: retro
description: Look back over a hard session and propose changes to the checks, guide, briefs or tooling so the next run goes better. Only proposes; changes nothing until a candidate is picked.
disable-model-invocation: true
---

# Retro

Review this session (or the one named in the arguments, from the session logs) for the moments where work went wrong or slow. Fix the environment that let it happen, not the result itself.

It covers both repositories: Studio (`/Users/morganstovold/projects/studio`) and the site builder (`/Users/morganstovold/projects/studio-sites`).

## Find the moments

List each moment from the session's own record, with what happened and what it cost: a failed deploy, a check that passed something wrong, a fact looked up three times, a correction from Morgan, a fix that needed several attempts. Drop any moment you cannot point to in the record. A smooth session has nothing to report; say so and stop.

## Give each moment one fix

Classify the mistake before choosing where its fix goes.

| The mistake                                             | The fix                                                                                                    |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Mechanical: a tool could have caught it                 | A check that fails. In studio-sites: a rule in `packages/checks`, a type, a test, or the commit/push hooks |
| A judgement call the builder got wrong                  | One sentence in `packages/frame/GUIDE.md` or the brief that was running, in the section it belongs to      |
| Something was slow to find                              | A pointer from a file already read at that point                                                           |
| A step failed for lack of access or information         | Widen what the step can see: a log written to a file, a command that reports the state                     |
| A line in a guide, brief or `CLAUDE.md` changed nothing | Delete it                                                                                                  |
| An instruction described something that no longer holds | Correct or delete it                                                                                       |

A check is always preferred to a sentence: a check can fail and a sentence cannot. Never propose a new line in a `CLAUDE.md` when a check or a line in a brief would do, since `CLAUDE.md` is read in every session.

## Report

Candidates, most costly moment first. For each: the moment, the fix, the file it lands in, and what the fix would cost (a new check invalidates every site's `checked.json`). Then stop. Make only the changes Morgan picks.
