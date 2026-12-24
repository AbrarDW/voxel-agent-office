# Voxel Agent Office

A live voxel office where you can watch your coding agents and their subagents work. It follows Claude Code, Codex and OpenCode sessions on your own computer.

## Start

Needs Node 20 or newer (22.13 or newer for OpenCode sessions). There is nothing to install.

```
npm start
```

Open the full link it prints, and keep it to yourself: it lets you answer permission requests and read past sessions.

## Commands

| Command | What it does |
| --- | --- |
| `npm start` | Opens the office on this computer |
| `npm run hooks:install` / `hooks:remove` | Instant alerts and Allow or Deny for Claude Code |
| `npm run opencode` / `opencode:off` | Allow or Deny for OpenCode sessions |
| `npm run phone` / `phone:off` | Phone access through Tailscale |
| `npm run vscode` | Packs and installs the VS Code extension |
| `npm test` | Runs the tests |

## Privacy

The server listens on this computer only, and prompts and code stay on it. The page loads Three.js from jsDelivr and a font from Google Fonts. Agents you start use their own model provider as usual.

See [PLAN.md](PLAN.md) for the features, how they work and their limits.

## License

[MIT](LICENSE)
