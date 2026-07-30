---
name: status
description: Show which Claude Code session currently receives inbound Telegram messages, whether it is this one, and any polling errors. Use when the user asks whether Telegram is connected or where.
user-invocable: true
---

# /tg:status — Telegram channel status

Call the `status` tool of the `telegram` MCP server and relay the result in
one or two plain sentences: who holds the channel (the label), whether it is
this session, whether polling is live, and any error worth acting on.

If the claim is held by a dead process, mention that `/tg:connect` here (or
`/tg:disconnect` force) will clear it.
