# Telegram — Access & Delivery

A Telegram bot is publicly addressable. Anyone who finds its username can DM it, and without a gate those messages would flow straight into your assistant session. The access model described here decides who gets through.

By default, a DM from an unknown sender triggers **pairing**: the bot replies with a 6-character code and drops the message. You run `/tg:access <bot> pair <code>` from your assistant session to approve them. Once approved, their messages pass through.

Access is **per bot**. Each bot's state lives in `~/.claude/channels/telegram/bots/<bot>/access.json`. The `/tg:access` skill commands edit that file; the server re-reads it on every inbound message, so changes take effect without a restart. Set `TELEGRAM_ACCESS_MODE=static` in `~/.claude/channels/telegram/.env` to pin config to what was on disk at boot (pairing is unavailable in static mode since it requires runtime writes).

## Which bot

Every command below takes the bot id as its first argument:

```
/tg:access alerts policy allowlist
```

If you only have one bot, you can leave the id out and the skill uses it. With several bots configured the skill asks rather than guessing — an allowlist written onto the wrong bot would grant access you didn't intend. `/tg:configure` lists your bot ids; `/tg:access` with no arguments prints a read-only overview of every bot.

Allowlists never leak between bots. Pairing with `alerts` grants nothing on `support` — that separation is the point of having several. To reuse a list on a newly added bot:

```
/tg:access support copy alerts
```

## At a glance

| | |
| --- | --- |
| Default policy | `pairing` |
| Sender ID | Numeric user ID (e.g. `412587349`) |
| Group key | Supergroup ID (negative, `-100…` prefix) |
| `ackReaction` quirk | Fixed whitelist only; non-whitelisted emoji silently do nothing |
| Config file | `~/.claude/channels/telegram/bots/<bot>/access.json` |

## DM policies

`dmPolicy` controls how DMs from senders not on the allowlist are handled.

| Policy | Behavior |
| --- | --- |
| `pairing` (default) | Reply with a pairing code, drop the message. Approve with `/tg:access <bot> pair <code>`. |
| `allowlist` | Drop silently. No reply. Useful if the bot's username is guessable and pairing replies would attract spam. |
| `disabled` | Drop everything, including allowlisted users and groups. |

```
/tg:access alerts policy allowlist
```

## User IDs

Telegram identifies users by **numeric IDs** like `412587349`. Usernames are optional and mutable; numeric IDs are permanent. The allowlist stores numeric IDs.

Pairing captures the ID automatically. To find one manually, have the person message [@userinfobot](https://t.me/userinfobot), which replies with their ID. Forwarding any of their messages to @userinfobot also works.

```
/tg:access alerts allow 412587349
/tg:access alerts remove 412587349
```

## Groups

Groups are off by default. Opt each one in individually, per bot.

```
/tg:access alerts group add -1001654782309
```

Supergroup IDs are negative numbers with a `-100` prefix, e.g. `-1001654782309`. They're not shown in the Telegram UI. To find one, either add [@RawDataBot](https://t.me/RawDataBot) to the group temporarily (it dumps a JSON blob including the chat ID), or add your bot and run `/tg:access <bot>` to see recent dropped-from groups.

With the default `requireMention: true`, the bot responds only when @mentioned or replied to. Pass `--no-mention` to process every message, or `--allow id1,id2` to restrict which members can trigger it.

```
/tg:access alerts group add -1001654782309 --no-mention
/tg:access alerts group add -1001654782309 --allow 412587349,628194073
/tg:access alerts group rm -1001654782309
```

**Privacy mode.** Telegram bots default to a server-side privacy mode that filters group messages before they reach your code: only @mentions and replies are delivered. This matches the default `requireMention: true`, so it's normally invisible. Using `--no-mention` requires disabling privacy mode as well: message [@BotFather](https://t.me/BotFather), send `/setprivacy`, pick your bot, choose **Disable**. Without that step, Telegram never delivers the messages regardless of local config. This is a per-bot setting in BotFather — doing it for one bot does not do it for the others.

## Mention detection

In groups with `requireMention: true`, any of the following triggers the bot:

- A structured `@botusername` mention — matched against *that bot's* username
- A reply to one of the bot's messages
- A match against any regex in `mentionPatterns`

```
/tg:access alerts set mentionPatterns '["^hey claude\\b", "\\bassistant\\b"]'
```

## Delivery

Configure outbound behavior with `/tg:access <bot> set <key> <value>`. These keys are per bot, so a chatty bot and an alerts-only bot can behave differently.

**`ackReaction`** reacts to inbound messages on receipt. Telegram accepts only a **fixed whitelist** of reaction emoji; anything else is silently ignored. The full Bot API list:

> 👍 👎 ❤ 🔥 🥰 👏 😁 🤔 🤯 😱 🤬 😢 🎉 🤩 🤮 💩 🙏 👌 🕊 🤡 🥱 🥴 😍 🐳 ❤‍🔥 🌚 🌭 💯 🤣 ⚡ 🍌 🏆 💔 🤨 😐 🍓 🍾 💋 🖕 😈 😴 😭 🤓 👻 👨‍💻 👀 🎃 🙈 😇 😨 🤝 ✍ 🤗 🫡 🎅 🎄 ☃ 💅 🤪 🗿 🆒 💘 🙉 🦄 😘 💊 🙊 😎 👾 🤷‍♂ 🤷 🤷‍♀ 😡

```
/tg:access alerts set ackReaction 👀
/tg:access alerts set ackReaction ""
```

**`replyToMode`** controls threading on chunked replies. When a long response is split, `first` (default) threads only the first chunk under the inbound message; `all` threads every chunk; `off` sends all chunks standalone.

**`textChunkLimit`** sets the split threshold. Telegram rejects messages over 4096 characters.

**`chunkMode`** chooses the split strategy: `length` cuts exactly at the limit; `newline` prefers paragraph boundaries.

## Skill reference

| Command | Effect |
| --- | --- |
| `/tg:access` | Print current state for every bot: policy, allowlist, pending pairings, enabled groups. |
| `/tg:access alerts` | Same, for one bot. |
| `/tg:access alerts pair a4f91c` | Approve pairing code `a4f91c`. Adds the sender to `allowFrom` and sends a confirmation on Telegram. |
| `/tg:access alerts deny a4f91c` | Discard a pending code. The sender is not notified. |
| `/tg:access alerts allow 412587349` | Add a user ID directly. |
| `/tg:access alerts remove 412587349` | Remove from the allowlist. |
| `/tg:access alerts policy allowlist` | Set `dmPolicy`. Values: `pairing`, `allowlist`, `disabled`. |
| `/tg:access alerts group add -1001654782309` | Enable a group. Flags: `--no-mention` (also requires disabling privacy mode), `--allow id1,id2`. |
| `/tg:access alerts group rm -1001654782309` | Disable a group. |
| `/tg:access alerts set ackReaction 👀` | Set a config key: `ackReaction`, `replyToMode`, `textChunkLimit`, `chunkMode`, `mentionPatterns`. |
| `/tg:access support copy alerts` | Merge another bot's allowlist, groups and policy into this one. |

The pairing confirmation ("Paired! Say hi to Claude.") is sent by whichever session currently holds that bot. If no session holds it, the confirmation waits in `bots/<bot>/approved/` until one connects — the pairing itself is already in effect.

## Config file

`~/.claude/channels/telegram/bots/<bot>/access.json`. Absent file is equivalent to `pairing` policy with empty lists, so the first DM triggers pairing.

```jsonc
{
  // Handling for DMs from senders not in allowFrom.
  "dmPolicy": "pairing",

  // Numeric user IDs allowed to DM.
  "allowFrom": ["412587349"],

  // Groups the bot is active in. Empty object = DM-only.
  "groups": {
    "-1001654782309": {
      // true: respond only to @mentions and replies.
      // false also requires disabling privacy mode via BotFather.
      "requireMention": true,
      // Restrict triggers to these senders. Empty = any member (subject to requireMention).
      "allowFrom": []
    }
  },

  // Case-insensitive regexes that count as a mention.
  "mentionPatterns": ["^hey claude\\b"],

  // Emoji from Telegram's fixed whitelist. Empty string disables.
  "ackReaction": "👀",

  // Threading on chunked replies: first | all | off
  "replyToMode": "first",

  // Split threshold. Telegram rejects > 4096.
  "textChunkLimit": 4096,

  // length = cut at limit. newline = prefer paragraph boundaries.
  "chunkMode": "newline"
}
```
