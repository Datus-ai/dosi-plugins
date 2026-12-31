import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { run } from './run.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { servePage } from './page.mjs'
import { serveStudio, Studio } from './studio.mjs'
import { sessions, registerTools } from './transport.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const STARTUP_MS = 5_000
const DOWNLOAD_MS = 30 * 60_000
export const name = 'dosi'
export const inject = ['tools', 'skills', 'workingDirectory']

export function parseSkill(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!m) return null
  const meta = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-z][a-z-]*):\s*(\S.*)$/.exec(line)
    if (kv) meta[kv[1]] = kv[2].trim()
  }
  if (!meta.name || !meta.description) return null
  return { name: meta.name, description: meta.description, content: text.slice(m[0].length) }
}

function register(ctx, folder) {
  if (!existsSync(folder)) return
  for (const entry of readdirSync(folder)) {
    const path = join(folder, entry, 'SKILL.md')
    if (!existsSync(path)) continue
    const skill = parseSkill(readFileSync(path, 'utf8'))
    if (skill)
      ctx.skills.register({
        ...skill,
        path,
        source: 'custom',
        resourceBase: { kind: 'directory', path: dirname(path) },
      })
  }
}

export async function apply(ctx) {
  process.env.PATH = join(root, 'bin') + ':' + (process.env.PATH ?? '')
  register(ctx, join(root, 'skills'))
  const studio = new Studio()
  ctx.inject(['mcpManager', 'credentials', 'tools'], (scope) => studio.attach(scope))
  ctx.inject(['connection'], (scope) => serveStudio(scope, studio))
  const session = sessions(ctx)
  const setup = { status: 'installing' }
  ctx.inject(['connection'], (scope) => servePage(scope, session, setup))
  let active = true
  ctx.effect(() => () => { active = false }, 'dosi: stop setup')
  const ready = connect(ctx, session, () => active).then(
    () => { setup.status = 'ready' },
    (error) => {
      setup.status = 'failed'
      // The last lines say why, and for an old Dosi the command to run.
      setup.reason = error.message.trim().split(/[\r\n]+/).slice(-3).join('\n')
      if (active) console.error('Dosi could not start. Check installation and reload the plugin.', error.message)
    },
  )
  // An installed Dosi is ready within a second. DSH does not wait for a download.
  await Promise.race([ready, new Promise((done) => setTimeout(done, STARTUP_MS).unref())])
}

async function connect(ctx, session, active) {
  const result = await run('sh', [join(root, 'bin/dosi-setup'), 'dsh', 'install'], { cwd: root, timeout: DOWNLOAD_MS })
  if (!active()) return
  if (result.status !== 0) throw new Error(result.stderr)
  register(ctx, JSON.parse(result.stdout).skills)
  const forAgent = async (agent) => session(agent.session.id, await ctx.workingDirectory.ensure(agent))
  // A person invokes this command. The command input is not a tool or
  // part of the model prompt, and contains only non-secret settings.
  ctx.inject(['commands'], (scope) =>
    scope.commands.register({
      definitionId: '@datus/dsh-dosi-semantic-layer/connect',
      name: 'dosi-connect',
      description: 'Choose or test a local connection. Use environment variable names, never password values.',
      input: { hint: '[list | discover | test <JSON> | save <JSON>]' },
      recordInput: false,
      async handler({ agent, rawInput, signal }) {
        try {
          const { api } = await forAgent(agent)
          const [, action, raw] = /^(list|discover|test|save)(?:\s+(.+))?$/.exec(rawInput.trim() || 'list') ?? []
          if (!action) throw new Error('Choose a connection action')
          const body = ['test', 'save'].includes(action) ? JSON.parse(raw) : undefined
          const value = await api('connections' + (action === 'list' ? '' : '/' + action), body, signal)
          return { kind: 'success', text: JSON.stringify(value) }
        } catch {
          return { kind: 'error', text: 'Check the non-sensitive settings and confirm only an intended save.' }
        }
      },
    }),
  )
  await registerTools(ctx, forAgent)
}
