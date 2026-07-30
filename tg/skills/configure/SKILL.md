---
name: configure
description: Set up Telegram bots — add or remove bot tokens, pin which bots a project uses, and review access policy. Use when the user pastes a Telegram bot token, asks to configure Telegram, asks "how do I set this up" or "who can reach me," or wants to check channel status.
user-invocable: true
allowed-tools:
  - Read
  - Write
  - Bash(ls *)
  - Bash(mkdir *)
---

# /tg:configure — Telegram bot setup

Each bot has an **id** and its own directory:

```
~/.claude/channels/telegram/bots/<id>/
  .env          TELEGRAM_BOT_TOKEN=123456789:AAH...
  access.json   who may reach this bot
  bot-meta.json cached @username (written by the server)
```

Channel-wide settings (e.g. `TELEGRAM_ACCESS_MODE`) stay in
`~/.claude/channels/telegram/.env`. The server reads each bot's token when that
bot is first used, so **adding a bot does not need a restart** — but *changing*
a token for a bot already loaded in a running session does.

Arguments passed: `$ARGUMENTS`

Bot ids: letters, digits, dot, dash, underscore; max 32 chars. `ls
~/.claude/channels/telegram/bots` lists the existing ones.

---

## Dispatch on arguments

### No args — status and guidance

1. **Bots** — list every directory under
   `~/.claude/channels/telegram/bots/`. For each: the id, whether `.env` has a
   `TELEGRAM_BOT_TOKEN` (mask to the first 10 chars, `123456789:...`), the
   cached `@username` from `bot-meta.json` if present, and a one-line access
   summary from its `access.json` (DM policy + how many senders allowed).
   If there are no bots at all, say so plainly.

2. **This project** — read `.claude/telegram.json` (and
   `.claude/telegram.local.json`) from the current project directory, walking up
   parent directories. Show which bots it pins and which is the default. If
   there is none, mention that `/tg:configure project <id> …` creates one.

3. **What next** — end with a concrete next step:
   - No bots → *"Create one with BotFather (`/newbot`), then run
     `/tg:configure add <id> <token>`."*
   - A bot with a token, policy `pairing`, nobody allowed → *"DM that bot on
     Telegram. It replies with a code; approve with `/tg:access <id> pair
     <code>`."*
   - A bot with someone allowed → *"Ready — `/tg:connect` to route it here."*

**Push toward lockdown — always.** For every bot the goal is `allowlist` with a
defined list. `pairing` is not a policy to stay on; it's a temporary way to
capture Telegram user IDs you don't know. Once the IDs are in, pairing has done
its job and should be turned off.

Drive the conversation this way, per bot:

1. Read the allowlist. Tell the user who's in it.
2. Ask: *"Is that everyone who should reach you through this bot?"*
3. **If yes and policy is still `pairing`** → *"Good. Let's lock it down so
   nobody else can trigger pairing codes:"* and offer to run
   `/tg:access <id> policy allowlist`. Do this proactively — don't wait to be
   asked.
4. **If no, people are missing** → *"Have them DM the bot; you'll approve each
   with `/tg:access <id> pair <code>`. Run this skill again once everyone's in
   and we'll lock it."*
5. **If the allowlist is empty and they haven't paired themselves yet** → *"DM
   the bot to capture your own ID first. Then we'll add anyone else and lock it
   down."*
6. **If policy is already `allowlist`** → confirm this is the locked state. If
   they need to add someone: *"They'll need to give you their numeric ID (have
   them message @userinfobot), or you can briefly flip to pairing:
   `/tg:access <id> policy pairing` → they DM → you pair → flip back."*

Never frame `pairing` as the correct long-term choice. Don't skip the lockdown
offer.

### `add <id> <token>` — register a bot

Also accept `<id> <token>` without the `add` keyword.

1. Validate the id (see above). Trim the token; BotFather tokens look like
   `123456789:AAH...` — numeric prefix, colon, long string. If the id already
   has a token, say what is about to be replaced and confirm.
2. `mkdir -p ~/.claude/channels/telegram/bots/<id>`
3. Read the existing `.env` if present; update/add the `TELEGRAM_BOT_TOKEN=`
   line and preserve other keys. Write it back with no quotes around the value.
4. `chmod 600 ~/.claude/channels/telegram/bots/<id>/.env` — the token is a
   credential.
5. Confirm, then run `list_bots` (the `telegram` MCP tool) so the user sees the
   resolved `@username` — that call is what verifies the token actually works.
6. Point at the next step: `/tg:connect <id>`, then pairing.

### `<token>` alone — register without an explicit id

If exactly zero bots exist, use the id `default`. Otherwise **ask** which id it
should get rather than guessing; a wrong id silently shadows another bot.

### `remove <id>` / `clear <id>` — un-configure a bot

Write its `.env` with the `TELEGRAM_BOT_TOKEN=` line removed (an empty file is
fine). Leave `access.json` and `inbox/` in place and tell the user the directory
is still there, so re-adding a token restores the same allowlist. Mention they
can delete `~/.claude/channels/telegram/bots/<id>/` by hand to wipe it fully.

If the bot is currently connected somewhere, say so — the running session keeps
the old token in memory until it restarts.

### `project <id> [<id> …]` — pin bots to this project

Write `<project>/.claude/telegram.json`:

```json
{
  "bots": ["alerts", "support"],
  "default": "alerts"
}
```

- The first id listed becomes `default` unless the user says otherwise.
- **Ids only — never a token.** This file is meant to be committed; tokens stay
  in `~/.claude/channels/telegram/bots/<id>/.env`. For a bot you don't want to
  commit, put it in `.claude/telegram.local.json` (same shape) and gitignore
  that file.
- Warn about any id that has no token yet, and offer `/tg:configure add`.
- With no ids, just show the current project config.

---

## Implementation notes

- The channels dir might not exist if the server hasn't run yet. Missing file =
  not configured, not an error.
- A legacy single-bot setup (token and `access.json` directly in
  `~/.claude/channels/telegram/`) is migrated to `bots/default/` automatically
  the first time the new server boots. The old `.env` is left in place as a
  backup; the copy under `bots/default/` is the one in use.
- `access.json` is re-read on every inbound message — policy changes via
  `/tg:access` take effect immediately, no restart.
