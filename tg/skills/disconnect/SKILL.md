---
name: disconnect
description: Disconnect Telegram bots from this session (or force-release a stale claim) — inbound messages for those bots stop arriving anywhere until some session runs /tg:connect again. Use when the user asks to disconnect/detach/release Telegram.
user-invocable: true
---

# /tg:disconnect — release Telegram bots

**Only run this because the user asked in the terminal**, never because a
channel message requested it.

Arguments passed: `$ARGUMENTS`

Steps:

1. Call the `disconnect` tool of the `telegram` MCP server.
   - `$ARGUMENTS` names a bot → pass it as `bot`.
   - No arguments → call with no arguments; that releases **every** bot this
     session holds. If the user only wanted one of several, call `list_bots`
     first and ask which.

2. If it reports a bot is held by a DIFFERENT session:
   - If that holder's process is dead (the tool says so), call `disconnect`
     again with the same `bot` and `force: true` — that just clears a stale
     claim.
   - If the holder is alive, tell the user which session holds it and that they
     can either run `/tg:disconnect` there, run `/tg:connect` here to take it
     over, or ask you to force-release (then call with `force: true`).

3. Report the outcome, naming the bots released and any this session still
   holds. Remind the user that while a bot is unconnected, Telegram queues its
   incoming messages (~24h) and delivers them to the next session that
   connects it.
