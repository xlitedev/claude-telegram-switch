#!/usr/bin/env bun
// Minimal mock of the Telegram Bot API, enough to drive the tg plugin.
// Logs every sendMessage to <logFile> so tests can assert on the ping.
// One "bot" per token; token -> username mapping is hardcoded below.
import { appendFileSync } from 'fs'

const port = Number(process.argv[2])
const logFile = process.argv[3]

const USERNAMES: Record<string, string> = {
  '111111111': 'DefaultTestBot',
  '222222222': 'AlertsTestBot',
  '333333333': 'SupportTestBot',
}

// Queued inbound updates, injected by POST /_inject
const pending = new Map<string, unknown[]>()
let updateId = 1000

const ok = (result: unknown) => Response.json({ ok: true, result })

Bun.serve({
  port,
  idleTimeout: 60,
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === '/_inject') {
      const body = (await req.json()) as { token: string; chat_id: number; text: string; from?: number; reply_to?: unknown; quote?: string; callback?: { data: string; message: unknown } }
      const list = pending.get(body.token) ?? []
      if (body.callback) {
        // A tap on an inline button: Telegram sends the message the button is under along with its data.
        const from = body.from ?? body.chat_id
        list.push({
          update_id: updateId++,
          callback_query: {
            id: String(updateId),
            chat_instance: '1',
            from: { id: from, is_bot: false, first_name: 'Tester', username: 'tester' },
            message: body.callback.message,
            data: body.callback.data,
          },
        })
        pending.set(body.token, list)
        return ok(true)
      }
      list.push({
        update_id: updateId++,
        message: {
          message_id: updateId,
          date: Math.floor(Date.now() / 1000),
          chat: { id: body.chat_id, type: 'private' },
          from: { id: body.chat_id, is_bot: false, first_name: 'Tester', username: 'tester' },
          text: body.text,
          ...(body.reply_to ? { reply_to_message: body.reply_to } : {}),
          ...(body.quote ? { quote: { text: body.quote, position: 0 } } : {}),
        },
      })
      pending.set(body.token, list)
      return ok(true)
    }

    const m = url.pathname.match(/^\/bot(\d+):[^/]+\/(\w+)$/)
    if (!m) return Response.json({ ok: false, error_code: 404, description: 'Not Found' }, { status: 404 })
    const [, num, method] = m
    const token = num
    const username = USERNAMES[token]
    if (!username) {
      return Response.json({ ok: false, error_code: 401, description: 'Unauthorized' }, { status: 401 })
    }
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {}

    switch (method) {
      case 'getMe':
        return ok({ id: Number(token), is_bot: true, first_name: username, username, can_join_groups: true })
      case 'getUpdates': {
        // Long-poll: hand over queued updates, else wait a beat and return [].
        const list = pending.get(token) ?? []
        if (list.length === 0) {
          await new Promise(r => setTimeout(r, 400))
          return ok([])
        }
        pending.set(token, [])
        return ok(list)
      }
      case 'sendMessage': {
        appendFileSync(logFile, JSON.stringify({ token, username, ...(body as object) }) + '\n')
        return ok({
          message_id: updateId++,
          date: Math.floor(Date.now() / 1000),
          chat: { id: (body as any).chat_id, type: 'private' },
          text: (body as any).text,
          ...((body as any).reply_markup ? { reply_markup: (body as any).reply_markup } : {}),
        })
      }
      case 'editMessageText':
      case 'answerCallbackQuery':
        appendFileSync(logFile, JSON.stringify({ token, username, method, ...(body as object) }) + '\n')
        return ok(true)
      case 'setMyCommands':
      case 'sendChatAction':
      case 'setMessageReaction':
      case 'deleteWebhook':
        return ok(true)
      default:
        return ok(true)
    }
  },
})

process.stderr.write(`mock telegram listening on ${port}\n`)
