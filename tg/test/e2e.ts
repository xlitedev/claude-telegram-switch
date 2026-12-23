#!/usr/bin/env bun
/**
 * End-to-end test of the multi-bot tg plugin against a mock Telegram API.
 *
 *   cd tg && bun install && bun run test
 *
 * Spawns test/mock-telegram.ts, then drives real server.ts processes over
 * stdio MCP with TELEGRAM_STATE_DIR + TELEGRAM_API_ROOT pointed at throwaway
 * fixtures — so it never touches your real bots or ~/.claude state. Covers the
 * picker (list_bots scope/status), project defaults, the connect ping, inbound
 * bot attribution, outbound bot inference, holding several bots at once,
 * release_others, cross-session takeover, and disconnect.
 */
import { spawn, type ChildProcess } from 'child_process'
import { mkdirSync, writeFileSync, rmSync, readFileSync, existsSync } from 'fs'
import { join } from 'path'

const HERE = import.meta.dir
const SERVER = process.argv[2] ?? join(HERE, '..', 'server.ts')
const PORT = Number(process.env.E2E_PORT ?? 8791)
const ROOT = join(HERE, '.tmp')
const STATE = join(ROOT, 'state')
const PROJ = join(ROOT, 'proj')
const LOG = join(ROOT, 'sent.jsonl')

let failures = 0
function check(name: string, cond: boolean, detail = '') {
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${name}${cond || !detail ? '' : `\n         ${detail}`}`)
  if (!cond) failures++
}

// ---- fixtures ----
rmSync(ROOT, { recursive: true, force: true })
mkdirSync(PROJ + '/.claude', { recursive: true })
writeFileSync(join(PROJ, '.claude/telegram.json'), JSON.stringify({ bots: ['alerts', 'support'], default: 'alerts' }, null, 2))
writeFileSync(LOG, '')
for (const [id, num] of [['default', '111111111'], ['alerts', '222222222'], ['support', '333333333']]) {
  mkdirSync(join(STATE, 'bots', id), { recursive: true })
  writeFileSync(join(STATE, 'bots', id, '.env'), `TELEGRAM_BOT_TOKEN=${num}:AAHtestAAHtestAAHtestAAHtest\n`)
  writeFileSync(
    join(STATE, 'bots', id, 'access.json'),
    JSON.stringify({ dmPolicy: 'allowlist', allowFrom: ['555'], groups: {}, pending: {} }, null, 2),
  )
}

// ---- mock telegram ----
const mock = spawn('bun', [join(HERE, 'mock-telegram.ts'), String(PORT), LOG], { stdio: ['ignore', 'ignore', 'ignore'] })
await Bun.sleep(700)

// ---- MCP client over stdio ----
class Session {
  child: ChildProcess
  private buf = ''
  private waiters = new Map<number, (v: any) => void>()
  private nextId = 1
  notifications: any[] = []
  stderr = ''

  constructor(public name: string) {
    this.child = spawn('bun', [SERVER], {
      env: { ...process.env, TELEGRAM_STATE_DIR: STATE, TELEGRAM_API_ROOT: `http://localhost:${PORT}` },
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    this.child.stderr!.on('data', d => { this.stderr += d })
    this.child.stdout!.on('data', d => {
      this.buf += d
      let i: number
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim()
        this.buf = this.buf.slice(i + 1)
        if (!line) continue
        try {
          const msg = JSON.parse(line)
          if (msg.id != null && this.waiters.has(msg.id)) {
            this.waiters.get(msg.id)!(msg)
            this.waiters.delete(msg.id)
          } else if (msg.method) this.notifications.push(msg)
        } catch {}
      }
    })
  }
  send(method: string, params?: unknown): Promise<any> {
    const id = this.nextId++
    const p = new Promise<any>(res => this.waiters.set(id, res))
    this.child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    return p
  }
  async init() {
    await this.send('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } })
    this.child.stdin!.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
  }
  async call(name: string, args: Record<string, unknown> = {}): Promise<string> {
    const r = await this.send('tools/call', { name, arguments: args })
    if (r.error) return `RPC_ERROR ${JSON.stringify(r.error)}`
    return (r.result.isError ? 'ERROR: ' : '') + r.result.content.map((c: any) => c.text).join('\n')
  }
  kill() { this.child.kill('SIGKILL') }
}

const logged = () => readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
const sent = () => logged().filter(l => !l.method)
const edits = () => logged().filter(l => l.method === 'editMessageText')
const tap = (token: string, data: string, message: unknown, from = 555) =>
  fetch(`http://localhost:${PORT}/_inject`, { method: 'POST', body: JSON.stringify({ token, chat_id: 555, from, callback: { data, message } }) })
const inject = (token: string, text: string, extra: object = {}) =>
  fetch(`http://localhost:${PORT}/_inject`, { method: 'POST', body: JSON.stringify({ token, chat_id: 555, text, ...extra }) })

// ================= tests =================

// Legacy migration, including the case where a second bot was registered
// before the first boot of a migrating version. Guarding idempotency on bots/
// rather than bots/default/ would skip the migration and orphan access.json.
console.log('\n== legacy migration ==')
for (const [label, preexisting] of [['plain legacy layout', false], ['legacy + a pre-registered second bot', true]] as const) {
  const LS = join(ROOT, `legacy-${preexisting ? 'withbot' : 'plain'}`)
  mkdirSync(join(LS, 'approved'), { recursive: true })
  mkdirSync(join(LS, 'inbox'), { recursive: true })
  writeFileSync(join(LS, '.env'), 'TELEGRAM_BOT_TOKEN=111111111:AAHtestAAHtestAAHtestAAHtest\n')
  writeFileSync(join(LS, 'access.json'), JSON.stringify({ dmPolicy: 'allowlist', allowFrom: ['555'], groups: {}, pending: {} }))
  writeFileSync(join(LS, 'owner.json'), JSON.stringify({ pid: 999999, label: 'stale', since: '2026-01-01T00:00:00.000Z' }))
  // A pre-multi-bot server reads access.json from the root, so migration must
  // leave a readable copy there rather than moving it away under a live session.
  if (preexisting) {
    mkdirSync(join(LS, 'bots', 'other'), { recursive: true })
    writeFileSync(join(LS, 'bots/other/.env'), 'TELEGRAM_BOT_TOKEN=333333333:AAHtestAAHtestAAHtestAAHtest\n')
  }
  const S = spawn('bun', [SERVER], {
    env: { ...process.env, TELEGRAM_STATE_DIR: LS, TELEGRAM_API_ROOT: `http://localhost:${PORT}` },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  await Bun.sleep(1200)
  S.kill('SIGKILL')
  const moved = existsSync(join(LS, 'bots/default/access.json'))
  const kept = moved ? JSON.parse(readFileSync(join(LS, 'bots/default/access.json'), 'utf8')) : null
  check(`${label}: access.json moved into bots/default/`, moved)
  check(`${label}: allowlist survived`, kept?.allowFrom?.[0] === '555', JSON.stringify(kept))
  check(`${label}: token copied, root .env kept as backup`,
    existsSync(join(LS, 'bots/default/.env')) && existsSync(join(LS, '.env')))
  check(`${label}: root access.json left readable for a running old server`, existsSync(join(LS, 'access.json')))
  check(`${label}: stale root claim cleared`, !existsSync(join(LS, 'owner.json')))
  if (preexisting) check(`${label}: the pre-registered bot is untouched`, existsSync(join(LS, 'bots/other/.env')))
}

// A LIVE legacy holder must survive migration untouched: `claude plugin update`
// boots a throwaway server, and that boot must not knock a running session off.
{
  const LS = join(ROOT, 'legacy-live-holder')
  mkdirSync(LS, { recursive: true })
  writeFileSync(join(LS, '.env'), 'TELEGRAM_BOT_TOKEN=111111111:AAHtestAAHtestAAHtestAAHtest\n')
  writeFileSync(join(LS, 'access.json'), JSON.stringify({ dmPolicy: 'allowlist', allowFrom: ['555'], groups: {}, pending: {} }))
  // our own pid is unquestionably alive
  writeFileSync(join(LS, 'owner.json'), JSON.stringify({ pid: process.pid, label: 'live old session', since: '2026-01-01T00:00:00.000Z' }))
  const S = spawn('bun', [SERVER], {
    env: { ...process.env, TELEGRAM_STATE_DIR: LS, TELEGRAM_API_ROOT: `http://localhost:${PORT}` },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  let err = ''
  S.stderr!.on('data', d => { err += d })
  await Bun.sleep(1200)
  S.kill('SIGKILL')
  check('live legacy holder: claim NOT deleted', existsSync(join(LS, 'owner.json')))
  check('live legacy holder: claim still names it', JSON.parse(readFileSync(join(LS, 'owner.json'), 'utf8')).label === 'live old session')
  check('live legacy holder: root access.json still there', existsSync(join(LS, 'access.json')))
  check('live legacy holder: migration still ran', existsSync(join(LS, 'bots/default/access.json')))
  check('live legacy holder: says why it left the claim', err.includes('leaving the legacy claim in place'), err.split('\n').slice(0, 4).join(' | '))
}

console.log('\n== session A ==')
const A = new Session('A')
await A.init()

let out = await A.call('list_bots', { project_dir: PROJ })
check('list_bots resolves @usernames from getMe', out.includes('@AlertsTestBot') && out.includes('@DefaultTestBot'), out)
check('list_bots marks the project default with *', /alerts \| @AlertsTestBot \| project\* \| free/.test(out), out)
check('list_bots marks non-pinned bots global', /default \| @DefaultTestBot \| global \| free/.test(out), out)

out = await A.call('connect', { label: 'proj-a / main', project_dir: PROJ })
check('connect with no bot picks the project default', out.includes('bot "alerts"') && out.includes('@AlertsTestBot'), out)
check('connect reports the ping', /Pinged 1 chat/.test(out), out)

const ping = sent().find(s => s.text.includes('🟢'))
check('ping went to the allowlisted chat via the right bot', !!ping && ping.chat_id === '555' && ping.username === 'AlertsTestBot', JSON.stringify(ping))
check('ping names the session and dir', !!ping && ping.text.includes('proj-a / main') && ping.text.includes('(alerts)'), ping?.text)

await inject('222222222', 'hello from telegram')
await Bun.sleep(1500)
const inbound = A.notifications.find(n => n.method === 'notifications/claude/channel' && n.params?.content === 'hello from telegram')
check('inbound message delivered as a channel notification', !!inbound, JSON.stringify(A.notifications.map(n => n.method)))
check('inbound meta carries bot id + username', inbound?.params?.meta?.bot === 'alerts' && inbound?.params?.meta?.bot_username === 'AlertsTestBot', JSON.stringify(inbound?.params?.meta))
check('a message that answers nothing has no reply_to', !('reply_to_message_id' in (inbound?.params?.meta ?? {})), JSON.stringify(inbound?.params?.meta))

await inject('222222222', 'start a task for what you wrote here', {
  reply_to: {
    message_id: 77,
    date: 1,
    chat: { id: 555, type: 'private' },
    from: { id: 222222222, is_bot: true, first_name: 'Alerts', username: 'AlertsTestBot' },
    text: 't16 is done.\n1. Lists fixed\n2. A "retry" is <missing>',
  },
  quote: 'A "retry" is <missing>',
})
await Bun.sleep(1500)
const answer = A.notifications.find(n => n.method === 'notifications/claude/channel' && n.params?.content === 'start a task for what you wrote here')?.params?.meta
check('a reply names the message it answers', answer?.reply_to_message_id === '77' && answer?.reply_to_user === 'AlertsTestBot', JSON.stringify(answer))
check('a reply carries the quoted text on one line, safe inside a tag', answer?.reply_to_text === "t16 is done. 1. Lists fixed 2. A 'retry' is _missing_", JSON.stringify(answer))
check('a reply carries the part the user selected', answer?.reply_to_quote === "A 'retry' is _missing_", JSON.stringify(answer))

out = await A.call('reply', { chat_id: '555', text: 'reply-one-bot' })
check('reply infers the single held bot', out.startsWith('sent'), out)
check('reply used that bot', sent().some(s => s.text === 'reply-one-bot' && s.username === 'AlertsTestBot'))

console.log('\n== buttons ==')
out = await A.call('reply', { chat_id: '555', text: 'Run the workflow?', buttons: ['1. Yes, run it', '2. No'] })
const asked = sent().find(s => s.text === 'Run the workflow?')
const rows = asked?.reply_markup?.inline_keyboard
check('reply with buttons sends one button per row', out.startsWith('sent') && rows?.length === 2 && rows[0][0].text === '1. Yes, run it' && rows[1][0].callback_data === 'btn:1', JSON.stringify(asked))
const askedId = Number(/id: (\d+)/.exec(out)?.[1])
const askedMessage = { message_id: askedId, date: 1, chat: { id: 555, type: 'private' }, text: 'Run the workflow?', reply_markup: asked?.reply_markup }

await tap('222222222', 'btn:1', askedMessage, 999)
await Bun.sleep(1500)
check('a tap from someone not allowlisted is not delivered', !A.notifications.some(n => n.params?.meta?.button === 'true'), JSON.stringify(A.notifications.at(-1)?.params))

await tap('222222222', 'btn:1', askedMessage)
await Bun.sleep(1500)
const tapped = A.notifications.find(n => n.method === 'notifications/claude/channel' && n.params?.meta?.button === 'true')
check('a tap arrives as an inbound message with the button text', tapped?.params?.content === '2. No', JSON.stringify(tapped?.params))
check('the tap names the message it was under', tapped?.params?.meta?.button_message_id === String(askedId) && tapped?.params?.meta?.chat_id === '555' && tapped?.params?.meta?.bot === 'alerts', JSON.stringify(tapped?.params?.meta))
const edited = edits().find(e => e.message_id === askedId)
check('the message keeps the choice and loses its buttons', edited?.text === 'Run the workflow?\n\n→ 2. No' && !edited?.reply_markup, JSON.stringify(edited))

out = await A.call('reply', { chat_id: '555', text: 'too many', buttons: Array.from({ length: 11 }, (_, i) => `b${i}`) })
check('more buttons than the limit are refused', out.startsWith('ERROR') && out.includes('too many buttons'), out)
check('nothing was sent for the refused reply', !sent().some(s => s.text === 'too many'))

console.log('\n== holding two bots (release_others: false) ==')
out = await A.call('connect', { label: 'proj-a / main', bot: 'support', project_dir: PROJ, release_others: false })
check('second connect succeeds', out.includes('bot "support"'), out)
check('second connect reports the other bot still held', out.includes('also holds: alerts'), out)

out = await A.call('list_bots', { project_dir: PROJ })
check('list_bots shows both held by THIS session', (out.match(/held by THIS session/g) ?? []).length === 2, out)

out = await A.call('reply', { chat_id: '555', text: 'ambiguous' })
check('reply refuses to guess between two held bots', out.startsWith('ERROR') && out.includes('pass bot:'), out)

out = await A.call('reply', { chat_id: '555', text: 'explicit-support', bot: 'support' })
check('reply with explicit bot works', out.startsWith('sent') && sent().some(s => s.text === 'explicit-support' && s.username === 'SupportTestBot'), out)

console.log('\n== release_others: true ==')
out = await A.call('connect', { label: 'proj-a / main', bot: 'default', release_others: true })
check('connect released the other two', out.includes('Released:') && out.includes('alerts') && out.includes('support'), out)
check('alerts claim file is gone', !existsSync(join(STATE, 'bots/alerts/owner.json')))
check('support claim file is gone', !existsSync(join(STATE, 'bots/support/owner.json')))
out = await A.call('list_bots')
check('only default is held now', (out.match(/held by THIS session/g) ?? []).length === 1, out)

console.log('\n== takeover by session B ==')
const B = new Session('B')
await B.init()
out = await B.call('list_bots')
check('B sees default held by A', /default \| @DefaultTestBot \| global \| held by "proj-a \/ main"/.test(out), out)

out = await B.call('connect', { label: 'proj-b / hotfix', bot: 'default' })
check('B takes the bot over', out.includes('took over from "proj-a / main"'), out)
await Bun.sleep(3000)
const lost = A.notifications.find(n => n.params?.meta?.event === 'disconnected')
check('A was told it lost the bot', !!lost && lost.params.meta.bot === 'default', JSON.stringify(lost?.params))
check('A stopped polling that bot', A.stderr.includes('claim moved to "proj-b / hotfix"'), A.stderr.split('\n').slice(-4).join(' | '))

out = await A.call('list_bots')
check('A now holds nothing', out.includes('holds no bots'), out)

console.log('\n== disconnect ==')
out = await B.call('disconnect')
check('B releases everything it holds', out.includes('disconnected: default'), out)
out = await B.call('disconnect')
check('second disconnect is a no-op', out.includes('nothing to do'), out)

// ---- teardown ----
A.kill(); B.kill(); mock.kill()
console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`)
process.exit(failures === 0 ? 0 : 1)
