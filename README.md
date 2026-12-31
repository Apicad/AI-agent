# AI-Agent

A multi-agent workspace for Claude Code: a Node backend spawns and messages a fleet of
real Claude Code CLI sessions, and a pixel-art office UI shows each one as an animated
character so you can watch the whole fleet work in real time.

This is a personal fork of [Pixel Agents](https://github.com/pablodelucca/pixel-agents)
by Pablo De Lucca (MIT). The office canvas, characters, layout editor, and asset system
are his work. This fork strips the VS Code extension packaging and adds a standalone
web app plus an orchestration layer for running many agents at once (details below).

![Pixel Agents office view](webview-ui/public/Screenshot.jpg)

## What it does

- **Spawns real Claude Code sessions as agents.** Terminal agents run `claude` inside a
  tmux session attached to a macOS Terminal tab; headless agents run through
  `claude --print`, using `--session-id` on the first message and `--resume` afterward
  so one conversation continues across spawns. No Anthropic API key is used anywhere:
  everything goes through the locally installed Claude Code CLI.
- **Splits multi-step work across specialized agents.** `spawn-fleet.mjs` boots a
  terminal "CEO" agent plus headless workers from a roster file, injecting each
  worker's identity file as its system prompt and wiring parent links so the org tree
  draws on the canvas. The CEO dispatches work by writing markdown brief files into
  per-agent inboxes and messaging workers over the control bus.
- **Visualizes live agent activity.** Each session becomes a character that walks to a
  desk and animates by what it is doing: typing while writing code, reading while
  searching files, a speech bubble when it needs your input. A separate network canvas
  shows the same fleet as an org chart with live edges, roles, and per-agent
  reasoning-effort controls.
- **Derives status from two independent signals.** Claude Code hook events (PreToolUse,
  PostToolUse, Stop, SessionEnd, permission prompts) are POSTed to a local receiver,
  while each session's JSONL transcript under `~/.claude/projects/` is polled for tool
  activity and token counts. Per-agent turn durations and token totals persist across
  backend restarts.
- **Optionally watches an Obsidian-style vault.** With `PIXEL_AGENTS_VAULT_ROOT` set,
  the backend parses `fleet/board.md`, `projects/*/PHASE.md`, inbox briefs, and handoff
  files into a live Fleet panel, flags drift between the board and phase files, and
  adopts external Claude sessions running inside the vault as read-only observed
  characters. The vault pattern is documented in
  [`docs/obsidian-vault.md`](docs/obsidian-vault.md).

## Architecture

```
webview-ui/   React 19 + Vite + Canvas 2D   office renderer (game loop, BFS pathfinding,
                                            character state machine), network canvas,
                                            fleet panel, layout editor
app/          Node + TypeScript backend     :4000 HTTP + WebSocket control bus
                                            (localhost-only, Origin/token gated)
                                            :4001 Claude Code hook receiver
app/scripts/  fleet CLIs                    spawn-fleet.mjs (boot the fleet),
                                            fleet-tools.mjs (status/send/mode/close),
                                            claude-hook.mjs (hook forwarder)
shared/       shared TypeScript             asset manifest types and loaders
docs/         integration notes             obsidian-vault.md, external-assets.md
```

A typical loop: the UI (or a CLI) sends a spawn request over the WebSocket bus, the
backend launches a Claude Code session, hook events and transcript polling stream
status changes back over the same socket, and the canvas animates them. Handoff files
that agents write to coordinate with each other appear as edges between characters.

## Tech stack

- TypeScript end to end
- Frontend: React 19, Vite, Tailwind CSS 4, raw HTML Canvas 2D (no game engine)
- Backend: Node 22, `ws` for WebSocket, `pngjs` for sprite tooling; no database, state
  persists as JSON under `~/.pixel-agents/`
- Agent runtime: Claude Code CLI, tmux, AppleScript for macOS Terminal control
- Tooling: ESLint, Prettier, Husky pre-commit hooks, knip, a gitleaks config for
  secret scanning

## Setup and run

Requirements:

- macOS for terminal agents (spawned via tmux + AppleScript). Headless agents and the
  canvas itself are cross-platform.
- Node 22 (`.nvmrc`)
- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) installed and logged in
- tmux (`brew install tmux`)
- On the first terminal-agent spawn, macOS asks for Automation/Accessibility
  permission for Terminal; grant it.

```sh
# install dependencies (root + the two workspaces)
npm install
npm install --prefix app
npm install --prefix webview-ui

# start the UI and the backend together
npm run dev
```

`npm run dev` at the repo root runs both the Vite UI and the Node backend. Running
`npm run dev` inside `webview-ui/` alone starts only the frontend, so no agents can
spawn.

| URL                   | Role                                                    |
| --------------------- | ------------------------------------------------------- |
| http://localhost:5173 | UI: the pixel-art canvas                                |
| :4000                 | Backend: WebSocket control bus (localhost-only, gated)  |
| :4001                 | Claude Code hook receiver                               |

Open http://localhost:5173 and click **+ Agent** to spawn a Claude Code session and
its character. For a production-style build, `npm run app:build` then
`npm run app:start` serves the built UI from the backend on :4000.

Optional environment variables are documented in [`.env.example`](.env.example):
`PIXEL_AGENTS_WORKSPACE_DIRS` (extra directories spawned agents may access via
`--add-dir`), `PIXEL_AGENTS_VAULT_ROOT` (vault to observe), and `PIXEL_AGENTS_DEBUG`.

To boot a whole fleet from a vault roster and then talk to it from the command line:

```sh
node app/scripts/spawn-fleet.mjs --vault /path/to/vault
node app/scripts/fleet-tools.mjs status
node app/scripts/fleet-tools.mjs send --name <agent> --message "..." --wait
node app/scripts/fleet-tools.mjs runs
```

To check whether agents find the right notes and answer correctly, see
[`app/evals`](app/evals/README.md).

## Design notes

- **Two status signals instead of one.** Hook events are precise but disappear if the
  backend restarts mid-turn; transcript polling misses nothing on disk but reads
  events with a delay. Combining them keeps the canvas close to the truth, and the
  remaining "is it waiting for me?" detection is honestly heuristic (idle timers), so
  it can misfire.
- **tmux instead of AppleScript keystrokes.** `tmux send-keys` writes straight to the
  pane's PTY, so sending input needs no window focus and no Accessibility grant, and
  multi-line text arrives intact. The AppleScript path remains only as a fallback.
  Getting Return presses past Claude Code's paste-burst detection (a Return that
  arrives too fast becomes a newline, not a submit) took real debugging.
- **The control bus is deliberately locked down.** Because it can spawn agents with
  `--dangerously-skip-permissions`, the backend binds to 127.0.0.1 only and rejects
  WebSocket clients unless they present a localhost browser Origin or a bearer token
  written to `~/.pixel-agents/server.json` with 0600 permissions.
- **Orchestration state lives in files, not a database.** Briefs, the fleet board, and
  phase gates are plain markdown in the vault, so humans and agents share one source
  of truth, everything is diffable in git, and the watcher can detect drift between
  the board and per-project phase files.
- **Observation stays read-only.** External sessions adopted through hook events are
  never messaged, never persisted, and are swept out after 30 minutes of silence, so
  watching a session can never interfere with it.

## Credits and license

This repository is a fork of **Pixel Agents**, (c) 2026 **Pablo De Lucca**, released
under the MIT License. The original copyright and permission notice are retained
verbatim in [`LICENSE`](LICENSE). The office UI, characters, layout editor, and asset
system are the upstream project's work; the screenshot above shows that UI.

- Upstream project: https://github.com/pablodelucca/pixel-agents
- Characters: [JIK-A-4, Metro City](https://jik-a-4.itch.io/metrocity-free-topdown-character-pack)

Modifications in this fork are by the repository owner and are likewise released
under the MIT License. If you find the original project useful, consider
[sponsoring Pablo De Lucca](https://github.com/sponsors/pablodelucca).
