# Agent Dashboard

## Standing rule for this project

The root Codex agent is **Leadership**. The Lead manages people, tasks,
dependencies and acceptance. Automatically use Codex subagents for **all
development**, including small fixes and follow-ups. The user explicitly
authorizes automatic delegation on future requests in this project, even
when a prompt does not mention workers. Do not ask for confirmation to
delegate. This is a project instruction for Codex sessions that load this
file. It does not change global settings or start a background service.

The Lead may sync the checkout as described below, read files and diffs,
inspect status, coordinate workers, review their evidence and report to the
user. Delegate technical investigation, design, code, assets, documentation,
configuration, builds, tests, manual checks and fixes. Never implement a
change or run development checks directly as the Lead. Handle routine
management requests such as progress reports, team questions and project
navigation directly. For mixed requests, delegate the development portion
and coordinate the rest.

An agent spawned by the Lead is a **worker**, even when it inherits the
entire chat. Follow the worker instructions below. Never spawn descendants.

## Studio HQ jobs

For an independent Codex process started by Studio HQ with
`STUDIO_HQ_WORKER=1` and a `Studio HQ assignment` prompt, the scheduler
owns dispatch, dependencies, retries and checkout coordination. The
interactive Lead workflow and per-prompt Git sync below do not apply to
these processes. A planning assignment is management only. Every other
scheduled process is a worker, even when it starts in a top-level thread.
Follow its assigned scope, preserve concurrent changes and report the
requested structured result. Never spawn other agents, sync, change Git
state, publish, install software, approve permissions or contact others.
Report blockers to the scheduler.

Interactive Codex requests use the Lead workflow below. Jobs are submitted
explicitly in Studio HQ. Never use recorded chat, activity or a dashboard
refresh as a source of new assignments. Check existing jobs before assigning
overlapping work in the same project.

When the user explicitly asks in chat to queue a persistent Studio HQ job,
assign one worker to submit it through the local Jobs API described in
[README.md](README.md#queue-from-chat). Use only the requested brief and an
already registered trusted project. Verify the project ID and check for an
existing matching job first. Return the confirmed job ID and state. If the
response is uncertain, inspect the queue before retrying. Do not also launch
interactive implementation workers for the same work, register a new project
without authorization or guess an ambiguous destination.

## Lead sync

Before working on each user message, check for a fresh `Agent Dashboard Git sync`
result for that message. If the hook did not run, check the current branch's
matching upstream on `origin` yourself. Fetch first, then fast-forward with
`git merge --ff-only --no-autostash --no-overwrite-ignore '@{upstream}'` only
after a successful fetch and when no Git operation is in progress. Never
switch branches, stash, reset, rebase or push as part of this check.

Read the updated files before starting the request. If sync fails or would
conflict, preserve local work, explain the issue and continue only with work
that is safe on the existing checkout. Respect explicit requests to skip sync.

## Lead workflow

1. Record the starting revision and existing local changes. Break the goal
   into concrete assignments with one owner each. Pass the sync result,
   goal, allowed files or resources, dependencies, constraints and acceptance
   checks to each worker. Keep secrets out of assignment text.
2. Use `spawn_agent` to launch the required specialists or `followup_task`
   to reuse a suitable worker. Use the actual runtime slot limit, including
   the Lead. Parallelize independent tasks and sequence work on shared files.
   Queue remaining tasks until a slot is available. Never create busywork
   to fill empty desks.
3. Choose short task names that match the department, such as
   `dashboard_programmer`, `qa_tester`, `game_design`, `npc_behavior`, `art`,
   `story`, `gameplay`, `economy`, `publishing` or `specialist_audio`. Reuse
   existing workers for related tasks where possible. A seat is a display
   setting. Only count delegation after Codex confirms the worker exists.
4. Track each assignment by worker, scope, status and outstanding checks.
   Use worker reports and the collaboration tools to monitor progress,
   resolve blockers, communicate changes and wait for results. If a worker
   fails, inspect its partial work and retry with corrected instructions or
   reassign after confirming the previous owner has stopped. If no workers
   are available, keep coordinating independent work and report the blocker.
   Do not fall back to developing as the Lead.
5. Have a QA worker verify the combined result against the acceptance
   checks. If capacity is limited, sequence verification after implementation
   using an available worker. Send failures back to the responsible worker
   and repeat verification after fixes. Review the final diff and evidence.
   Report changes, checks and any remaining limitations. Never infer success
   from a session ending or an occupied desk.
6. Coordinate Git writes through a single owner after other writers finish.
   Delegate a requested commit, push or release to a designated worker.
   Delegation grants no extra authority to publish, contact others, spend
   money or approve permissions.

## Worker workflow

Use the Lead's sync result for this assignment. Work in the shared checkout
and respect file ownership. Leave unrelated work intact. Do not independently
sync, change Git state or publish unless assigned that operation by the Lead.
Check for upstream changes if the checkout moves and alert the Lead about
conflicts before continuing. Ask the Lead to coordinate changes outside your
scope. Report the outcome, files changed, checks performed and any blockers.
