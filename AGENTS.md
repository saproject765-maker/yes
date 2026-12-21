# Agent Dashboard

Before working on each user message, check for a fresh `Agent Dashboard Git sync`
result for that message. If the hook did not run, check the current branch's
matching upstream on `origin` yourself. Fetch first, then fast-forward with
`git merge --ff-only --no-autostash --no-overwrite-ignore '@{upstream}'` only
after a successful fetch and when no Git operation is in progress. Never
switch branches, stash, reset, rebase or push as part of this check.

Read the updated files before starting the request. If sync fails or would
conflict, preserve local work, explain the issue and continue only with work
that is safe on the existing checkout. Respect explicit requests to skip sync.
