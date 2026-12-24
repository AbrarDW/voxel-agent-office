# Voxel agent office: features and build order

Decided: built from scratch, Voxel Crossing theme only. Runs locally on this computer.
Run it with `npm start`, then open http://localhost:4180 (add `?demo` for made-up agents). Tests: `npm test`.

Code: `server/logs.js` reads the log format, `server/watch.js` finds sessions, `server/index.js` serves the page, `web/office.js` moves agents, `web/world.js` holds the models, `web/app.js` draws and shows panels, `web/layout.js` holds and checks floor plans and looks, `web/editor.js` and `web/creator.js` change them, `web/audio.js` makes the sounds, `server/store.js` saves, `server/history.js` and `web/history.js` show the past.
The old mockup is in `mockups/`.

## 1. Live view (first version)

**Sessions**
- [x] Find Claude Code sessions on this computer automatically
- [x] Watch several sessions and projects at once
- [x] Read session logs only; no change to Claude settings
- [x] Show sessions already running when the office opens
- [x] Remove agents when their session ends or goes quiet

**Agents**
- [x] One voxel animal per session, with a name and team colour
- [x] Hop between places, avoiding furniture
- [x] Edit at a desk, read in the library, run commands at the servers, plan at the whiteboard, rest in the lounge
- [x] Web search and other tools get a place too
- [x] Bubble showing the current file or command
- [x] Very short actions update the bubble without a walk

**Subagents**
- [x] Smaller animals in the parent's team colour
- [x] Cross the road, take a brief, work, report back, leave
- [x] Roster grouped by parent

**Office and controls**
- [x] Voxel office with road, cars that stop, and trees
- [x] Turn, zoom, follow an agent, reset view
- [x] Click an agent for its task, recent activity and context use
- [x] Pause drawing when the window is hidden

Known limit: the page loads Three.js and its font from the internet.

## 2. Alerts and approvals (needs Claude Code hooks; ask before changing settings)

- [x] Instant updates through hooks
- [x] Raised hand and yellow bubble when permission is needed
- [x] Deny from the office: tested with real Claude Code
- [ ] Allow from the office: tested up to the hook; still needs one real click by you
- [x] Sounds and desktop notifications for "needs you" and "finished"
- [x] Error reaction when a command fails
- [x] One-click removal of the hooks

How it works: `npm run hooks:install` adds three hooks (PermissionRequest, Notification, Stop) to `~/.claude/settings.json` after backing it up; `npm run hooks:remove` or the page's Remove hooks button takes them out. The hook script lives in `~/.voxel-agent-office/`. If the office is closed or anything fails, Claude Code asks as usual.

Safety: answering needs the private link that `npm start` prints, so agents cannot approve themselves through the server. Requests are shown in full, with hidden characters written out; ones too long to show can only be denied. Terminal sessions show the alert but are answered in the terminal, because a waiting hook might hold up their prompt (not tested).

## 3. Make it yours

- [x] Layout editor: floors, walls, furniture, with undo
- [x] Office grows when more agents need desks
- [x] Areas assigned to projects
- [x] Character creator: animal, colours, hats, accessories
- [x] Office pets
- [x] Day and night, following the clock if wanted
- [x] Music and sound volume
- [x] Save, export and import offices

How it works: Edit office, Change look (on an agent's card) and Settings are buttons on the page. Offices and looks are saved in `~/.voxel-agent-office/offices.json`; light and volume are remembered by the browser. Extra desks for a crowd are temporary and never saved. A look can apply to one session, a whole project, or every subagent of a type.

## 4. History and usage

- [x] Timeline of what each agent did
- [x] Replay a past session, with speed control
- [x] Token use per agent and per session
- [x] Search past sessions

How it works: the History button lists past sessions, searches them and shows tokens. Opening one shows its timeline; Play walks through it in the office at 1 to 60 times speed. `server/history.js` reads the logs into memory and writes nothing; `web/replay.js` holds the clock and `web/history.js` the panel. Reading history needs the private link, because it shows your conversations.

Limits: pauses are shortened on the timeline. Waiting for a permission is not in the logs, so a replay shows it as the step itself. Tokens are counts, not prices. Sessions disappear when Claude Code deletes their logs.

## 5. Extras

- [x] VS Code extension: the office in a tab, and working agents in the status bar. Install with `npm run vscode`.
- [x] Phone view through Tailscale: `npm run phone` turns it on, `npm run phone:off` turns it off. Tested with a stand-in for Tailscale; still needs one try on your phone.
- [x] Start, continue, message and stop agents from the office. They always ask before risky steps, and only start in folders already used with Claude Code. Needs the `claude` command to be signed in.
- [x] Open a project or an old session in Windows Terminal. Chosen instead of terminals inside the page.
- [x] Codex sessions, live and in History. Written from the public source code; not yet tested with real Codex logs.
- [x] OpenCode sessions, live and in History. Tested with the real OpenCode 1.19.6 on Windows, using a fake model.
- [x] OpenCode: Allow once or Deny from the office. Turn on with `npm run opencode`, off with `npm run opencode:off`. It adds one plugin file to OpenCode's own folder, needs no open port, and also works with OpenCode's terminal screen.
- [x] OpenCode: start, continue, message and stop agents from New agent and History. The office runs one private OpenCode server for them, on this computer only, and closes it when the office closes. They always ask before commands, edits, web pages and unknown tools, whatever the OpenCode settings allow; rules that deny still count. Tested with the real OpenCode 1.19.6 on Windows, using a fake model.

## Rules for every phase

- Prompts and code never leave this computer; the server listens on this computer only. With phone access on, Tailscale passes on requests from your own devices, and they need the private link.
- All log reading sits in one tested module, because the log format can change.
- Original characters and art only.
- Target 60 fps with 12 agents on an integrated-graphics laptop.
