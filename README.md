# ba6a6aHQ

A local pixel-art monitor for Codex sessions. No npm install is required.

## Launch

Double-click **Dashboard.cmd** on Windows. The launcher opens a matching dashboard or tries the next port if the default port is busy. You can also run **node server.cjs** with Node 22 or newer and open [Studio HQ](http://127.0.0.1:43821/). Keep the server running. Press Ctrl+C in its terminal to stop it. Set HQ_PORT to use a different local port.

The default project is the folder containing server.cjs. For multiple projects, start a fresh server with additional trusted project folders as arguments, for example **node server.cjs "D:\Projects\Map editor" "D:\Games\Demo"**. You can also drop folders on Dashboard.cmd. Choose a project from the header. A session belongs to a project when its recorded working directory matches that folder.

To keep a trusted project across restarts, run `StudioHQ.cmd add-project "D:\Games\Racer"` from this folder on Windows. The folder must exist. You can also save an array of absolute folder paths in `~/.studio-hq/projects.json` under your user account, such as `["D:/Games/Racer", "D:/Games/Platformer"]`. Restart the server when idle and select the project in the header. Unavailable folders are skipped. Each project has a separate queue. Only add workspaces you trust, because their jobs can edit files and run project checks. The default target is the Studio HQ source folder.

## Windows startup and recovery

Run these commands in this checkout. First stop any manually launched dashboard using port 43821 once its jobs are idle. The supervisor never terminates an unrelated listener.

| Command | Effect |
| --- | --- |
| `StudioHQ.cmd install` | Add a visible **Studio HQ** shortcut to this user's Windows Startup folder. No administrator rights are required. |
| `StudioHQ.cmd start` | Start the background supervisor now. Open [Jobs](http://127.0.0.1:43821/#jobs). |
| `StudioHQ.cmd status` | Check shortcut, supervisor, server PID, runtime versions and local log location. |
| `StudioHQ.cmd stop` | Stop the supervised dashboard until the next start or sign-in. |
| `StudioHQ.cmd restart` | Stop and start the supervised dashboard. Prefer an idle queue. |
| `StudioHQ.cmd uninstall` | Remove this checkout's Startup shortcut and stop the supervisor. Existing jobs and project files are preserved. |

The launcher locates Node, Codex and Git from installed Codex packages or your PATH. The supervisor starts one dashboard on **127.0.0.1:43821**. If that child exits unexpectedly, it retries after 2 seconds and backs off to 60 seconds. A local service log is bounded to 64 KiB. You can close the browser. The PC must remain awake and signed in. After a reboot, work can resume at the next Windows sign-in. If the supervisor itself stops, run `StudioHQ.cmd start` or sign in again.

## GitHub updates

The build button in the header shows the running Git commit count. Select it to see the commit IDs and the last check. Green means the running commit matches GitHub. An asterisk indicates local changes at load time. Red means the running build is outdated. An offline check retries automatically.

While running, Studio HQ checks the dashboard repository on startup and every minute. Active and queued work defers Git checks until the queues are idle. This works with a Git clone of [saproject765-maker/yes](https://github.com/saproject765-maker/yes) on `main` tracking `origin/main`. Additional monitored projects are left alone. A ZIP download has no Git history, so automatic updates are paused.

**Only run this dashboard if you trust the people who can push to main.** New commits can run code locally under your account. Updates use fast-forward only and never stash, reset, push or overwrite conflicting edits. Resolve a conflict or divergent branch in Git to resume. After a pull, Studio HQ checks the new scripts and probes the local monitor before switching the running server and refreshing the page. Close open forms to finish the refresh. If validation fails, the running process retains the previous build in memory and retries. The checkout on disk still contains the pulled commit.

For an additional check before each Codex prompt, review the project's `UserPromptSubmit` hook under **Settings → Hooks** or use `/hooks` in the CLI. Each PC needs its own review. The hook syncs the current branch with its matching branch on origin. It discards the prompt. Project instructions cover sessions without a hook result. The dashboard's minute-by-minute checks operate independently.

## Automatic delegation

The [project instructions](AGENTS.md) make the root Codex agent the Lead. For each development request, the Lead automatically starts or reuses specialist workers, assigns ownership and checks the results. For example, a dashboard fix can go to `dashboard_programmer`, followed by verification from `qa_tester`. The Lead returns failed checks to the responsible worker. Routine status questions go directly to the Lead.

This workflow applies to Codex sessions that load this project's instructions and have access to subagents. You can ask for changes in ordinary language. The Lead uses available worker slots, queues dependent work and reports any delegation blocker. It never takes over development when a worker is unavailable.

The interactive rule lives in this checkout. It leaves global Codex settings unchanged and requires an active Codex turn to run. The [project configuration](.codex/config.toml) allows 29 worker threads plus the Lead in a trusted checkout. Start a fresh Codex session to pick up the new limit. Use **Agents → Hierarchy** and **Activity** to follow sessions and their reported work.

## Persistent jobs

1. Select a trusted project and open **Jobs → New job → Development**. Enter a goal, constraints and acceptance checks in up to 32,000 characters. Reference project design documents by their relative paths for additional context. Select **Run job** to allow local workers to edit that project and use your signed-in Codex CLI account. You need a compatible CLI on PATH and available usage. Only submit work you want to run. Reading chat logs and opening desks never creates jobs.
2. The Lead plans without editing. The scheduler assigns tasks to independent workers, tracks dependencies and file ownership, and sends completed work to read-only QA. A failed review can trigger a fix followed by another review. Check the task evidence and any blockers in **Jobs**. Select a worker with a recorded thread to inspect its activity.
3. For a single local operation, choose an available tool under **Local tools**. A tool job runs directly without a Codex planning stage. The Unity and UE5 editor checks are optional. Only enable them for projects you trust to run code locally. See the [local tool setup and import instructions](INTEGRATIONS.md).
4. **Pause queue** prevents new tasks from starting and lets active tasks finish. **Resume queue** releases pending work. Resolve a blocked job's cause before selecting **Retry**. **Cancel job** interrupts active work and keeps files already changed. Use a new job to continue after cancellation.

Jobs are saved under `~/.studio-hq` by project. Closing the tab leaves the server running. On startup the server loads existing queues and resumes eligible work. The computer must be awake and Studio HQ running to dispatch jobs. Scheduled Codex processes skip the independent Git sync hook to preserve their shared checkout. Avoid starting overlapping interactive work in the same files.

### Queue from chat

Explicitly ask the Lead to queue a persistent Studio HQ job and name the registered project. The Lead assigns one submission worker. Ordinary chat and dashboard activity never enqueue a job on their own.

The worker reads `GET /monitor` on the local dashboard, finds the requested trusted project in `projects`, then checks `GET /monitor?project=<id>` for an existing job. If there is no matching submission, it sends `POST /orchestration?project=<id>` with the local dashboard origin as the `Origin` header, `Content-Type: application/json`, and a body like `{"action":"submit","kind":"development","brief":"Add a checkpoint and test respawn."}`. Include only the requested brief. Confirm the new job ID and state from the returned `jobs` list and report them in chat. If the response is lost, check the queue before trying again. Report completion only after verifying the result.

## Automatic seating

On startup, Studio HQ reads the local Codex concurrency limit for each project using `codex debug prompt-input`. It keeps only the total count. If the CLI cannot report a count, the dashboard checks the user and project Codex settings for `[agents]` and `max_concurrent_threads_per_session` or its legacy alias `max_threads`. These settings count workers, so the dashboard adds one Lead. If no limit is available it shows a single Lead seat. Restart after changing your Codex settings.

Leadership gets the Lead. The other ten departments split the remaining desks evenly. For example, a 30-worker limit gives 31 seats with three per worker department. A 44-worker limit gives 45 seats with four or five per department. Recognized roles and task names determine where workers sit. Other workers fill the least populated departments. Recent sessions fill open seats and remain visible if the 24-hour history exceeds the limit.

Use **Edit seating** to override the total for this PC and project, or clear it to restore detection. Turn off automatic seating to reserve desks manually. Existing nonempty reservation plans retain manual mode. Use **Agents** to pin a session or restore its default placement. The **Seats** button toggles open desks. Seating never launches agents or changes Codex limits.

## Read the floor

- Counts cover sessions with recorded activity in the last 24 hours. Open seats are separate. Use Agents to change placement, open older sessions or browse parent and child relationships.
- Working indicates an open turn. Waiting reflects a recorded wait operation. After three minutes without activity during a turn, Quiet signals uncertainty. Completed indicates a closed turn. Individual operations may still have failed. The bell shows recent failures and outstanding decisions.
- Activity supports search, event filters and turn history. History is rebuilt from retained local Codex session files. Deleting or moving the source logs removes that history on reindexing.
- The inspector shows recognized session edits and test summaries. Workspace lists repository-wide changes and recent commits when Git is installed. Shell edits may lack attribution.
- Insights uses reported token counters. For an optional estimate, set rates per million tokens for a named model. Sessions that changed models can have imprecise estimates. No billing information is retrieved.
- Project decisions are records only. Handle actual permissions in Codex. Where the Codex CLI supports queueing, expand an interactive lead and choose Queue follow-up to send an explicit message. A queued message may require resuming the session in Codex. Manage scheduled work separately under **Jobs**.

## Local data

The server listens on the IPv4 loopback interface. Other local processes can access it. Do not expose this port through a proxy or tunnel. The monitor reads session metadata from CODEX_HOME/sessions or your home folder under .codex/sessions. It watches for changes and periodically reconciles the index. The browser refreshes every three seconds.

Short task and response excerpts can contain project information. Enable **Hide task and message excerpts** in settings before screen sharing. This also hides job briefs and evidence in the dashboard. File names elsewhere in the dashboard, tool labels, commit subjects and request details remain visible. Local queue data can include full briefs, assignments and evidence. Keep secrets out of briefs. The default project's requests.json is ignored by Git. Settings, seating and additional projects' decisions are stored under .studio-hq in your home folder.

## Tests

Run **node --test** with Git installed to exercise the parser, request history, project settings, seat assignments, Git sync and live updates with isolated fixtures.
