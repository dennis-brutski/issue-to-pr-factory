[← Back to the README](../README.md)

## Labels the factory sets
The factory sets these:

| Label | Meaning |
|---|---|
| `agent:in-progress` | A run is working on it right now. Removed when the run ends, whatever the outcome; after a kill or crash, removed on the next start. |
| `agent:needs-human` | Stopped. The newest factory comment says why. **Remove this label to try again.** After a draft pull request the trigger is gone, so removing it starts nothing; the comment says what to do. |
| `agent:done` | The pull request is open. |

## When it stops (`agent:needs-human`)
| The comment says | What to do |
|---|---|
| not clear enough to build without guessing | Answer the questions in a comment, remove the label. |
| needs your decision: not clearly easy to undo and small in reach | Read the write-up; the implement run gets it too. To go ahead, swap `agent:explore` for `agent:implement` and remove the label. |
| the agent could not finish / produced no changes | Read what is missing; sharpen the issue or do it by hand. |
| no new comments from you since the last push | `agent:review` found nothing to address. Write your comments, then remove the label. |
| the worktree has uncommitted changes | Explore only (implement, rework and merge runs keep them as a commit; explore and implement undo a half-done base merge and merge again). A run was killed mid-session. Commit or discard the changes in `runs/<target>/worktrees/issue-<n>`, remove the label. |
| the branch conflicts with the latest base | Merge the base branch in by hand in the worktree, remove the label. |
| a check failed / setup failed | A check failed twice: once before a fix session and once after it (or it timed out). The output is in the comment. A setup through the proxy also names the hosts it refused (the first 10) and why: add a host that is not in `setupHosts` if setup needs it; a listed host refused for its port, for plain HTTP or for resolving to a local address stays refused, so fix the URL instead. Remove the label for another attempt on the same branch. |
| the branch changes protected files, so the factory did not run setup | An earlier run committed a change to a protected file, and setup has network. Review it in the worktree; merge or revert it, remove the label. Or, if the change is right, approve setup for that commit: comment `approve protected setup <sha>` on the issue or pull request where the stop comment appeared (the factory reads approvals only there), with the full sha the stop names, then remove the label. Setup runs while the protected files stay as in that commit; any later change to them needs a new approval. The pull request stays a draft. |
| draft because it touches protected files | The agent changed or deleted an existing test the issue does not list under `## Tests that change`, skipped or singled out a test, or changed CI, config or a protected file (also when the issue lists it under `## Protected files that change`, which only lets the agent try). Review that part yourself, then mark the pull request ready and merge, or comment and add `agent:review` to it. The issue no longer has `agent:implement`: to build it again, add `agent:implement` and remove `agent:needs-human`. |
| CI failed on the pull request; auto-merge is off | Read the failed run the comment links. Fix it by hand, or comment on the pull request, add `agent:review` and remove `agent:needs-human`. Merge it yourself when it is green. |
| a held-out check failed | The output is in the factory's terminal, not in the comment. Sharpen the issue or fix it by hand, remove the label. |
| changes CI workflow files, so the factory did not push it | GitHub would run that workflow the moment it is pushed. Read the diff in the comment; if it is right, push the branch from `runs/<target>/worktrees/issue-<n>` yourself. |
| commits must not carry attribution lines / the branch adds what looks like a secret | An agent added a co-author or similar trailer, or an API key, token or private key. Reword the commits or remove the secret in the worktree, remove the label. |
| the worktree's .git link / the clone's git config was changed | A session tried to change where git looks or what it runs. The factory stops entirely. Read the session log, fix or delete `runs/<target>/repo`, then start again. `runs/<target>/upstream.git` is the factory's own clone; no agent can write it. |
| **Factory did not start:** issue text was edited / issue title was changed after it was approved | An issue someone else opened was edited after you labelled it (by anyone, you included), or someone else renamed it, so the factory did not run it. Re-read it, remove the label to approve it again. |
| stopped by you | You pressed `k` in the footer and stopped the session. The worktree is kept as it was. Remove the label to start it again. |
| no new step for 25 min (last: ⚙ npm test) | The session started nothing new for `sessionIdleMin`: it was stuck, most likely on the last step it names (a command that waits on the network, say). Read the session log, sharpen the issue if needed, remove the label. |
| timed out / max_turns / spent its budget | Remove the label when you want it to continue. `timed out after 120 min` is `sessionTimeoutMin`: the session kept working that long. A budget stop comes from `maxBudgetUsd`. |

The Claude plan's usage limit is not a stop: it adds no `agent:needs-human`, and the factory waits for the reset and runs the issue again by itself (see [*Usage limit*](how-a-run-works.md)). To go on before the reset, `npm run start:local <target>` uses a local model. A `--local` run that fails the same way stops as in the row above. Nothing else is retried on its own. In the terminal, a stop is a ⏸ `parked:` line.
