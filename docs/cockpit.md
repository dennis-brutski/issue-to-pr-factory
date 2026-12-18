[← Back to the README](../README.md)

# The cockpit page

What each screen of the cockpit page shows. To start the page, see [Cockpit page](../README.md#cockpit-page) in the README. Apart from Live, the pictures show made-up data.

The header and the rail on the left are on every screen. The header shows the target repo, how many runs are going, the time of the **next check** of GitHub for labelled issues, plan usage and any usage-limit wait, warnings, the Stop factory button, where the page opens, and the theme. Where the page opens is **this computer only**, or **home network**, which leads to Access in Settings.

The rail lists the running, queued, stopped and finished issues, and its links lead to the screens below. **Queued** lists the labelled issues and pull requests the factory would start next, or that wait for other issues, in the order it takes them. Each says what it waits for, other issues or a free slot, and opens on GitHub. **Stopped** lists the factory's last runs that stopped, newest first; it leaves out a run whose issue is queued again or closed.

Once the factory has stopped, the page says so. Close the tab, and open the new link the next start prints.

## Live

One card per running issue: the steps of its stage in rounds, the step it is on now, how long it has been quiet against the idle limit, what it has cost so far, and its latest activity. **Stop** stops that run. Under the cards, **Waits for you** lists what is in the inbox. When nothing runs but the queue has issues, Live says what they wait for: the next poll, other issues, or the usage limit. On a phone, which has no rail, Live shows how many are queued.

![Live: two running issues side by side, each with its steps, the current step, cost and activity, and under them an issue that waits for you](img/cockpit-live.png)

## Inbox

Everything that waits for you, newest first, with filters at the top:

- **Stopped** runs say why they stopped. Retry them, or answer the factory's questions and retry.
- **Setup** approvals show the protected files a branch changed. Approve once you have read every file.
- **Ready** issues have no factory label and nothing holding them back. Approve them for implement or explore, or put them in the backlog with **Backlog**.
- **Backlog** issues have the `backlog` label: they stay open on GitHub but are not ready, so they are not under **All**. **Back to ready** takes the label off. On a phone, where the inbox has no filters, a **Backlog** toggle shows them.

![Inbox: a run stopped on a failed check, a run stopped on unclear questions, a setup approval with its diff, and an issue ready to approve](img/cockpit-inbox.png)

## History

Every past run: its stage, outcome, sessions, duration, cost, and denied tool calls. Search by number or title, or filter by stage and outcome.

![History: a table of three past runs with stage, outcome, sessions, duration, cost, denied and when](img/cockpit-history.png)

## One run

Open a run in History to see it step by step: the timeline of factory steps and agent sessions, each session with the decisions it made (the gate's scores, questions and claims; the explore write-up's flags), who spent the time, and the outcome: its pull request, or the full stop reason, write-up or comment under Details. Under the pull request, the outcome says whether the run handed it to auto-merge, and if not, why: the reason, or that auto-merge is off in the settings. Runs from before this was recorded say nothing about it. An issue that ran more than once lists its runs to switch between.

![One run: machine time, cost, sessions and denied at the top, the timeline of steps and sessions, who spent the time, and the outcome](img/cockpit-history-run.png)

## Stats

The last 7, 30 or 90 days: pull requests, merged, stops, cost, and the median time to a pull request. Charts show pull requests by outcome, how many issues needed more than one round, why runs stop, time per week, and cost per day. Time per week has one bar per week, and a full bar is the whole week: the time with at least one run going, and over it the time with something waiting for you.

![Stats: five totals, then charts of pull requests by outcome, rework, why runs stop, time per week and cost per day](img/cockpit-stats.png)

## Settings

**Access** shows the links that open the page on this computer and, with `webHost`, in your home network, with a QR code for the phone. For the home network, give each target its own `webPort` and let it in through the firewall: see `webHost` in [Settings you change](settings.md). **Operating settings** can be changed here; each shows where its value comes from. **Trust settings** are read-only: they change only in the file. For every setting, see [Settings you change](settings.md).

![Settings: the page's address, an operating setting with its source, and the read-only trust settings](img/cockpit-settings.png)
