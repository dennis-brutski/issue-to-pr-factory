[← Back to the README](../README.md)

# The cockpit page

What each screen of the cockpit page shows. To start the page, see [Cockpit page](../README.md#cockpit-page) in the README. All pictures show made-up data. To make them again, run `npm --prefix web run docshots`.

The header and the rail on the left are on every screen. The header shows the target repo, how many runs are going, the time of the **next check** of GitHub for labelled issues, plan usage and any usage-limit wait, warnings, the Stop factory button, where the page opens, and the theme. Where the page opens is **this computer only**, or **home network**, which leads to Access in Settings.

The rail lists the running, queued, stopped and finished issues, and its links lead to the screens below. **Queued** lists the labelled issues and pull requests the factory would start next, or that wait for other issues, in the order it takes them. Each says what it waits for, other issues or a free slot, and opens on GitHub. **Stopped** lists the factory's last runs that stopped, newest first; it leaves out a run whose issue is queued again or closed.

Once the factory has stopped, the page says so. Close the tab, and open the new link the next start prints.

## Several repos

One factory can serve several targets. Then:

- **Repo tag.** Every item shows its target in a plain outlined label next to its issue number: Live's cards, the rail (on the second line, before the stage), the inbox, History and the run pages. With one target the tag is not shown.
- **Repo filter.** Where the header names the repo, a picker says **All repos ▾** or the chosen target. Its list shows each target with its running and waiting runs, or that it is paused or halted, and ends with **Repos page →**. On a phone it opens as a sheet from the bottom. The filter narrows Live, Inbox, History and Stats; a filtered view says "Showing `<target>` only" with **Show all repos**. The filter is in the URL as `?repo=<target>`, so it holds from one screen to the next, through a reload and in a link you share.
- **Halted.** When a fatal error halts one target, the header says "`<target>` halted" and leads to Repos; the other targets go on. A warning about one target names it.
- **URLs.** A run is `/run/<target>/<issue>` and its history `/history/<target>/<issue>`. The old `/run/<issue>` and `/history/<issue>` still open the run when only one target has that issue, and go to Live or History otherwise.

![Repos: four targets, two running with their running, queued and stopped counts and a warning, one halted with the error that halted it, and one paused in local.mjs](img/cockpit-repos.png)

## Live

One card per running issue: the steps of its stage in rounds, the step it is on now (a command with what it does; **Show all N lines** opens a long script), how long it has been quiet against the idle limit, what it has cost so far (counted when a session ends), and its latest activity. When tool calls of the agents were refused, **N denied** opens the list: the tool, its path or command, how often, in which session, and why. **Stop** stops that run.

While the factory runs one of its own steps, the card says what runs now and how long it usually takes:

- **Setup and checks** show which command runs ("Check 3 of 7") and for how long, its newest output, the finished commands with their total time, and what comes next. Only what a command prints on stdout shows, so one that prints nothing until it ends says "No output yet."
- **Held-out checks** are one entry with their count. Their names and output stay off this page.
- **Usually 2m 10s** is the median of the last 5 setups or check runs that passed in this target; for checks, only runs of the same commands with as many held-out checks. A line under the step's name fills up to it. Past it, the card says "longer than usual". Without such a run there is no time and no line.
- **Tests on the base** shows which test file runs on the old code and how many are left. The other steps say in a sentence what they do.

On a desk, drag the line beside the **Now** panel to make it wider or narrower, or focus the line and press ← or →; a double-click gives the normal width back, and the browser remembers the width for every run.

Click any step of the pipeline to see what it did, while the run goes on. A finished session shows what it used and what it decided, with the words of its history: the gate's confidence, the review's findings. A finished factory step shows all its commands or files with their times and which one failed, however long ago it ran, or what it does in a sentence; its output is not kept. A step still to come says what it will do. The opened step stays as it is while the run moves on, and the **Now** bar above it goes on. **Back to now**, Esc or a click on the running step goes back to the run. On a phone, tap an old round to see its steps. A line of the activity can be picked in the same way.

Under the cards, **Waits for you** lists what is in the inbox. When nothing runs but the queue has issues, Live says what they wait for: the next poll, other issues, or the usage limit. On a phone, which has no rail, Live shows how many are queued.

![Live with all repos: the picker, a halted target and a warning in the header; two running issues of two repos side by side, each with its repo tag, steps in rounds, the current step, cost and activity; and under them three stopped issues that wait for you](img/cockpit-live.png)

## Inbox

Everything that waits for you, newest first, with filters at the top:

- **Stopped** runs say why they stopped. Retry them, or answer the factory's questions and retry.
- **Setup** approvals show the protected files a branch changed. Approve once you have read every file.
- **Ready** issues have no factory label and nothing holding them back. Approve them for implement or explore, or put them in the backlog with **Backlog**.
- **Backlog** issues have the `backlog` label: they stay open on GitHub but are not ready, so they are not under **All**. **Back to ready** takes the label off. On a phone, where the inbox has no filters, a **Backlog** toggle shows them.

![Inbox: each item with its repo tag; two runs stopped on a failed check, a run stopped on unclear questions, and a setup approval with its diff](img/cockpit-inbox.png)

## History

Every past run: its stage, outcome, sessions, duration, cost, and denied tool calls. A write-up that explore queued for implement says "promoted", with the note "queued for implement". Search by number or title, or filter by stage and outcome.

![History: a table of past runs of two repos, each with its repo tag, stage, outcome, sessions, duration, cost, denied and when](img/cockpit-history.png)

## One run

Open a run in History to see it step by step: the timeline of factory steps and agent sessions, each session with the decisions it made (the gate's scores, questions and claims; the explore write-up's flags), who spent the time, the refused tool calls behind the number under **denied**, and the outcome: its pull request, or the full stop reason, write-up or comment under Details. Under the pull request, the outcome says whether the run handed it to auto-merge, and if not, why: the reason, or that auto-merge is off in the settings. Runs from before this was recorded say nothing about it. An issue that ran more than once lists its runs to switch between.

![One run: an issue that ran twice, with machine time, cost, sessions and one denied tool call at the top, the timeline of steps and sessions, who spent the time, and the pull request it opened](img/cockpit-history-run.png)

## Stats

The last 7, 30 or 90 days: pull requests, merged, stops, cost, and the median time to a pull request. Charts show pull requests by outcome, how many issues needed more than one round, why runs stop, time per week, and cost per day. Time per week has one bar per week, and a full bar is the whole week: the time with at least one run going, and over it the time with something waiting for you.

![Stats over 30 days: five totals, then charts of pull requests by outcome, rework, why runs stop, time per week and cost per day](img/cockpit-stats.png)

## Repos

One row per target in `targets/`: its state (running, paused, left out or halted), name, repo and base branch, how many of its runs are running, queued and stopped, and its warnings. A row that does not run says why: the error that halted it or left it out, that it is paused in `local.mjs`, or that it was not named when the factory started. The chevron opens its warnings and its settings that the page only shows; they change in its file in `targets/` or in `local.mjs`. Pausing or starting a target stays in `local.mjs` and the terminal. In the rail, Repos counts the targets and the paused ones. On a phone, which has no Repos tab, the repo filter's sheet leads there, and the page has a Back link.

## Settings

**Access** shows the links that open the page on this computer and, with `webHost`, in your home network, with a QR code for the phone. For the home network, let the factory's `webPort` in through the firewall: see `webHost` in [Settings you change](settings.md). **Operating settings** can be changed here; each shows where its value comes from. **Trust settings** are the factory-wide ones the page only shows (`owner`, `bot`, `webPort`, `webHost`): they change only in `local.mjs`. A target's own read-only settings are on Repos. For every setting, see [Settings you change](settings.md).

![Settings: the page's address, the operating settings with where each value comes from, and the read-only trust settings](img/cockpit-settings.png)
