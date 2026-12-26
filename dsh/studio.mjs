// The Datus Studio account on the Dosi page (client.js): which Studio, who is
// signed in, and sign-in, sign-out and another account or address.
//
// DSH's MCP manager owns the connection, the browser authorization and the
// saved grant; this only registers the server and asks it. No token passes
// through here. The server is registered while there is a grant or a sign-in is
// under way, so a project that never uses Studio has no trace of it.
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { run } from './run.mjs'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'studio.py')
const SETTING = join(homedir(), '.config/dosi/datus_host')
/** The name the skills know the server by, which its tools' names carry. */
const SERVER = 'datus'
const GRANT = 'mcp-client/datus'
const RUNNING = ['starting', 'waiting-browser', 'exchanging', 'committing']
/** How long a sign-in may take to get its browser page, and before a user that could not be read is asked for again. */
const PAGE_MS = 25_000
const RETRY_MS = 30_000

const refused = (code, reason = '') => Object.assign(new Error(code), { refused: true, reason })

async function ask(...args) {
  const { stdout } = await run('python3', [SCRIPT, ...args], { timeout: 60_000 })
  try {
    return JSON.parse(stdout)
  } catch {
    return { error: 'not_read' }
  }
}

/** `ask`, for an address the user wants to use: its errors end the request. */
async function verified(...args) {
  const answer = await ask(...args)
  if (answer.error) throw refused(answer.error, answer.reason)
  return answer
}

export class Studio {
  /** The context with DSH's services; undefined where DSH cannot sign in to an MCP server (before 0.3). */
  #host
  /** The registered server: its address and how to withdraw it. */
  #server
  #setting = { stamp: '' }
  #user = { key: '', value: null, failed: 0 }
  /** The last sign-in that did not work out, until the next one. */
  #failed = false
  #tail = Promise.resolve()
  #waiting = 0

  attach(ctx) {
    if (typeof ctx.mcpManager.startAuthorization !== 'function') return
    this.#host = ctx
    ctx.effect(() => () => {
      this.#host = undefined
      this.#server = undefined
      this.#user = { key: '', value: null, failed: 0 }
    }, 'dosi: Studio account')
    ctx.on('mcp-manager/status', name => { if (name === SERVER && this.#server) this.#changed() })
    void this.#serial(() => this.#sync()).catch(() => {})
  }

  /** One change at a time: two tabs, or a tab and an edit of the setting. */
  #serial(work) {
    this.#waiting++
    const done = this.#tail.then(work).finally(() => { this.#waiting-- })
    this.#tail = done.catch(() => {})
    return done
  }

  #view() {
    return this.#host?.mcpManager.list().find(server => server.name === SERVER)
  }

  async #address() {
    const stamp = await stat(SETTING).then(s => `${s.mtimeMs}:${s.size}:${s.mode}`, () => '-')
    if (this.#setting.stamp !== stamp) this.#setting = { stamp, ...await ask('get') }
    return this.#setting
  }

  async #granted() {
    return (await this.#host.credentials.describeRecord(GRANT)).configured
  }

  #register(origin) {
    if (this.#server?.origin === origin) return
    this.#withdraw()
    try {
      const withdraw = this.#host.mcpManager.register(SERVER, {
        transport: 'streamable-http', url: `${origin}/mcp`, oauth: { credentialKey: GRANT },
      })
      this.#server = { origin, withdraw }
    } catch {
      throw refused('name_taken')
    }
  }

  #withdraw() {
    this.#server?.withdraw()
    this.#server = undefined
    this.#user = { key: '', value: null, failed: 0 }
  }

  /** Register the server for a saved grant, at the address as it is now: `datus-studio setup` may have changed it. */
  async #sync() {
    const { origin } = await this.#address()
    if (!this.#host || (this.#server && this.#server.origin === origin)) return
    if (origin && await this.#granted()) this.#register(origin)
    else this.#withdraw()
  }

  #changed() {
    const view = this.#view()
    const attempt = view?.authorization
    if (attempt?.phase === 'failed') this.#failed = true
    const connected = view?.status.state === 'connected'
    // A new authorization may be of another account, also over the connection there is.
    const key = connected ? `connected ${attempt?.phase === 'authorized' ? attempt.id : ''}` : ''
    if (key === this.#user.key && !(attempt && RUNNING.includes(attempt.phase))) return
    if (attempt && RUNNING.includes(attempt.phase) && connected) return
    this.#user = { key, value: null, failed: 0 }
    if (connected) void this.#who()
  }

  /** Ask Studio whose grant it is, as any agent would. */
  async #who() {
    const asked = this.#user
    asked.failed = Date.now()
    try {
      const tool = this.#host.tools.get('mcp__datus__get_current_user')
      const { structuredContent } = await tool.execute({}, { signal: AbortSignal.timeout(15_000) })
      const { name, email, server } = structuredContent
      if (server === `${this.#server?.origin}/mcp`) asked.value = { name: String(name ?? ''), email: String(email ?? '') }
    } catch { /* signed in, and nobody to name yet: asked again later */ }
  }

  async state() {
    if (!this.#waiting) await this.#serial(() => this.#sync())
    const { origin = '', public: site = '', error = '' } = await this.#address()
    const shown = { origin, site, error, failed: this.#failed, user: null, url: '' }
    if (!this.#host) return { ...shown, phase: 'unsupported' }
    const view = this.#view()
    if (!this.#server) return { ...shown, phase: view?.configured ? 'name_taken' : 'signed_out' }
    const { status, authorization: attempt } = view ?? {}
    const connected = status?.state === 'connected'
    if (connected && !this.#user.value && Date.now() - this.#user.failed > RETRY_MS) void this.#who()
    const user = connected ? this.#user.value : null
    if (attempt && RUNNING.includes(attempt.phase)) return { ...shown, phase: 'signing_in', url: attempt.authorizationUrl ?? '', user }
    if (connected) return { ...shown, phase: 'signed_in', user }
    if (status?.state === 'waiting-authorization') return { ...shown, phase: status.reason === 'missing' ? 'signed_out' : 'expired' }
    if (!status || ['connecting', 'reconnecting'].includes(status.state)) return { ...shown, phase: 'connecting' }
    return { ...shown, phase: 'unavailable' }
  }

  /** Sign in, or while signed in, with another account: the grant there is stays until the new one is saved. */
  async signIn() {
    if (!this.#host) throw refused('unsupported')
    const { origin, error } = await this.#address()
    if (error) throw refused(error)
    if (!(await verified('check', origin)).registers) throw refused('no_registration')
    await this.#serial(async () => {
      this.#failed = false
      this.#register(origin)
      await this.#host.mcpManager.startAuthorization(SERVER)
    })
    // The page to open comes a few requests later.
    for (const end = Date.now() + PAGE_MS; Date.now() < end && this.#view()?.authorization?.phase === 'starting';) {
      await new Promise(done => setTimeout(done, 100))
    }
  }

  async cancel() {
    await this.#serial(async () => {
      const attempt = this.#view()?.authorization
      if (this.#server && attempt) await this.#host.mcpManager.cancelAuthorization(SERVER, attempt.id)
      if (this.#server && !await this.#granted()) this.#withdraw()
    })
  }

  async #forget() {
    if (!this.#server) return
    await this.#host.mcpManager.signOut(SERVER)
    this.#withdraw()
  }

  signOut() {
    return this.#serial(() => this.#forget())
  }

  /** Use another Studio, once it has answered as one. The grant is for the old one, so it goes. */
  async setAddress(address) {
    const { origin } = await verified('check', String(address ?? ''))
    await this.#serial(async () => {
      if ((await this.#address()).origin === origin) return
      await verified('set', origin)
      this.#failed = false
      await this.#forget()
    })
  }
}

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** Serve the account, like the rest of the page. */
export function serveStudio(ctx, studio) {
  const actions = {
    'sign-in': () => studio.signIn(),
    cancel: () => studio.cancel(),
    'sign-out': () => studio.signOut(),
    address: ({ address }) => studio.setAddress(address),
  }
  ctx.connection.fetch.register({
    path: '/api/dosi.studio',
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      try {
        if (request.method === 'POST') {
          // A form on another site cannot send this type.
          if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({ error: 'JSON expected' }, 415)
          const ask = await request.json()
          if (!Object.hasOwn(actions, ask.action)) return reply({ error: 'no such action' }, 400)
          await actions[ask.action](ask)
        }
        return reply(await studio.state())
      } catch (error) {
        return reply({ error: String(error?.message ?? error), reason: error?.reason ?? '' }, error?.refused ? 400 : 500)
      }
    },
  })
}
