---
name: status
description: Show every configured Telegram bot, which Claude Code session receives each one, and any polling errors. Use when the user asks whether Telegram is connected or where.
user-invocable: true
---

# /tg:status — Telegram channel status

Call the `status` tool of the `telegram` MCP server, passing `project_dir` (the
session's current working directory, absolute) so project-pinned bots are
marked. If `$ARGUMENTS` names a bot, pass it as `bot` to report just that one.

Relay the result compactly — for each bot: its `@username`, whether it is free,
held by this session, or held by another session (with that session's label),
and any error worth acting on. Lead with the bots this session holds.

Notes worth adding when they apply:

- A claim held by a dead process → `/tg:connect` here (or `/tg:disconnect` with
  force) will clear it.
- A bot listed as `unconfigured` has no token → `/tg:configure add <id> <token>`.
- No bots at all → `/tg:configure add <id> <token>` after creating one with
  BotFather.
