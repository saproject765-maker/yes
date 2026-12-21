# ba6a6aHQ

A local pixel-art monitor for Codex sessions. No npm install or cloud service is required.

## Launch

Double-click **Dashboard.cmd** on Windows or run **node server.cjs** with Node 22 or newer. Open [Studio HQ](http://127.0.0.1:43821/). Keep the server running. Press Ctrl+C in its terminal to stop it. Set HQ_PORT to use a different local port.

The default project is the folder containing server.cjs. For multiple projects, start a fresh server with additional trusted project folders as arguments, for example **node server.cjs "D:\Projects\Map editor" "D:\Games\Demo"**. You can also drop folders on Dashboard.cmd. Choose a project from the header. A session belongs to a project when its recorded working directory matches that folder.

## Read the floor

- Counts cover sessions with recorded activity in the last 24 hours. Planned seats are separate. New workers start in Unassigned. Use Agents to change placement, open older sessions or browse parent and child relationships.
- Working indicates an open turn. Waiting reflects a recorded wait operation. After three minutes without activity during a turn, Quiet signals uncertainty. Completed indicates a closed turn. Individual operations may still have failed. The bell shows recent failures and outstanding decisions.
- Activity supports search, event filters and turn history. History is rebuilt from retained local Codex session files. Deleting or moving the source logs removes that history on reindexing.
- The inspector shows recognized session edits and test summaries. Workspace lists repository-wide changes and recent commits when Git is installed. Shell edits may lack attribution.
- Insights uses reported token counters. For an optional estimate, set rates per million tokens for a named model. Sessions that changed models can have imprecise estimates. No billing information is retrieved.
- Project decisions are records only. Handle actual permissions in Codex. Where the Codex CLI supports queueing, expand a lead and choose Queue follow-up to send an explicit message. A queued message may require resuming the session in Codex. No automatic approvals, agent launches or terminations occur.

## Local data

The server listens on the IPv4 loopback interface. Other local processes can access it. Do not expose this port through a proxy or tunnel. The monitor reads session metadata from CODEX_HOME/sessions or your home folder under .codex/sessions. It watches for changes and periodically reconciles the index. The browser refreshes every three seconds.

Short task and response excerpts can contain project information. Enable **Hide task and message excerpts** in settings before screen sharing. File names, tool labels, commit subjects and request details remain visible. The default project's requests.json is ignored by Git. Settings, seating and additional projects' decisions are stored under .studio-hq in your home folder.

## Tests

Run **node --test** to exercise the parser, request history, project settings and server with isolated fixtures.
