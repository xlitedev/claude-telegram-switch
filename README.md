# Telegram Switch for Claude Code

Chat with your Claude Code sessions from Telegram — and decide, at any moment, **which** session your bot talks to.

This is a fork of Anthropic's official `telegram` plugin for Claude Code, which does a wonderful job of bridging a Telegram bot to a session, with pairing, allowlists, and group support built in. Telegram Switch keeps all of that and adds one thing on top: **explicit, per-session connect and disconnect**.

With the official plugin, the most recently started session receives your messages — a great default when you run one session at a time. If you usually have several Claude Code sessions open (different projects, different tasks), Telegram Switch lets you pick the one your bot is attached to:

```
/tg:connect      # this session now receives your Telegram messages
/tg:status       # see which session holds the bot
/tg:disconnect   # release it
```

Exactly one session receives inbound messages at a time. Run `/tg:connect` in another session and the bot moves there — the previous session gets a polite note in its transcript, and nothing is lost: while no session is connected, Telegram queues your messages (for about 24 hours) and delivers them on the next connect.

Sending is never restricted: any session can use the `reply`, `react`, and `edit_message` tools at any time. Only *receiving* is exclusive.

## Requirements

- [Claude Code](https://claude.com/claude-code) (CLI or desktop) with plugin support
- [Bun](https://bun.sh) — the plugin's MCP server runs on it
- A Telegram bot token from [@BotFather](https://t.me/BotFather) (`/newbot`, takes a minute)

## Install

```bash
claude plugin marketplace add icaliman/claude-telegram-switch
claude plugin install tg@telegram-switch
```

If you currently use the official `telegram` plugin, disable it — both plugins would otherwise poll the same bot token, and Telegram allows only one consumer per token:

```bash
claude plugin disable telegram@claude-plugins-official
```

Your existing state (token, pairings, allowlists in `~/.claude/channels/telegram/`) is fully compatible — Telegram Switch reads the same files, so there is nothing to migrate.

Restart your Claude Code sessions after installing.

## Setup

Skip this section if you're coming from the official plugin — you're already set up.

1. **Create a bot**: message [@BotFather](https://t.me/BotFather), send `/newbot`, follow the prompts, and copy the token (looks like `123456789:AAH...`).

2. **Save the token** — in any Claude Code session:

   ```
   /tg:configure 123456789:AAH...
   ```

   (This writes `~/.claude/channels/telegram/.env`. You can also create that file yourself with `TELEGRAM_BOT_TOKEN=...` inside.)

3. **Connect and pair**:

   ```
   /tg:connect
   ```

   Then DM your bot anything on Telegram. It replies with a 6-character pairing code. Back in Claude Code:

   ```
   /tg:access pair <code>
   ```

   Done — your DMs now reach the connected session, and Claude's replies come back to your Telegram chat.

Pairing is per-person, not per-session: once paired, you can switch the bot between sessions freely without pairing again. `/tg:access` also manages allowlists, group chats, and DM policy — see [ACCESS.md](tg/ACCESS.md) for the full model.

## Usage

| Command | What it does |
|---|---|
| `/tg:connect` | Claim the bot for the current session. Inbound Telegram messages arrive here as `<channel>` blocks; Claude answers via the `reply` tool. |
| `/tg:connect my-label` | Same, with a custom label shown in `/tg:status` (defaults to the project folder name). |
| `/tg:disconnect` | Release the claim. No session receives messages until the next connect; Telegram queues them meanwhile. |
| `/tg:status` | Show who holds the bot: session label, whether it's this one, whether polling is live, any errors. |
| `/tg:access` | Manage pairing, allowlists, groups, DM policy. |
| `/tg:configure` | Save/rotate the bot token, review setup. |

Typical multi-session day:

```
# terminal 1 — project A
/tg:connect            → "connected — this session now receives Telegram messages"

# ... later, terminal 2 — project B needs your attention from the road
/tg:connect            → "connected (took over from 'project-a')"
                         terminal 1 gets a transcript note that the channel moved
```

While connected, everything the official plugin supports works as usual: text, photos, documents, voice notes, reactions, message editing, and Claude Code permission prompts relayed to Telegram as Allow/Deny buttons.

## How it works

Telegram's Bot API allows exactly one `getUpdates` long-poll consumer per bot token. Each Claude Code session runs its own instance of this plugin's MCP server, so something has to decide which instance polls.

Telegram Switch makes that decision explicit with a small claim file, `~/.claude/channels/telegram/owner.json`, recording the owning process, a human-readable label, and a timestamp:

- Every server instance boots **idle** — outbound tools work, no polling.
- `/tg:connect` writes the claim and starts polling in that session.
- A lightweight watcher (every 2 s) in every instance enforces the claim: if another session takes it, the current holder stops polling within seconds and posts a short "channel moved" note to its own transcript; the new holder's poller then acquires the token (Telegram briefly returns 409 Conflict during the handoff — the plugin retries with backoff until it wins).
- `/tg:disconnect` clears the claim; a claim held by a crashed process is flagged as stale in `/tg:status` and can be taken over or force-released.

Everything else — pairing, access control, message handling, permission relay — is unchanged from the upstream plugin.

## Troubleshooting

**`/tg:connect` reports a lingering 409 Conflict.** Some other process is polling your bot token — usually a session still running the official `telegram` plugin (disable it and restart that session), or an orphaned poller from a crashed session (`ps aux | grep server.ts`, then kill it). The connected session retries automatically once the token frees up.

**`/tg:status` shows a claim held by a dead process.** Harmless — run `/tg:connect` to take over, or `/tg:disconnect` (it will offer `force`) to clear it.

**Bot doesn't answer on Telegram.** Check `/tg:status` in the session you believe is connected. If no session is connected, messages are queued, not lost — connect anywhere to receive them.

**Token errors (401/404).** The token in `~/.claude/channels/telegram/.env` is wrong or was revoked — get a fresh one from @BotFather and run `/tg:configure` again.

## Developing

The repo doubles as a Claude Code plugin marketplace (`.claude-plugin/marketplace.json`), with the plugin itself in [`tg/`](tg/). To hack on it locally:

```bash
git clone https://github.com/icaliman/claude-telegram-switch
claude plugin marketplace add ./claude-telegram-switch
claude plugin install tg@telegram-switch
```

After changing `tg/server.ts` or the skills, run `claude plugin update tg@telegram-switch` and restart your sessions (installs are cached under `~/.claude/plugins/cache/`).

## Credits & license

Built on Anthropic's official [`telegram` plugin for Claude Code](https://github.com/anthropics/claude-plugins-official) (forked at v0.0.6) — the pairing flow, access control, media handling, and permission relay are its work, and this plugin only adds the session-switching layer.

Licensed under [Apache 2.0](LICENSE), same as upstream.
