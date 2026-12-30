import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { servePage } from './page.mjs'
import { serveStudio, Studio } from './studio.mjs'
import { sessions, registerTools } from './transport.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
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
  const guides =
    process.env.DOSI_SKILLS_DIR || join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'dosi/skills')
  register(ctx, guides)
  const studio = new Studio()
  ctx.inject(['mcpManager', 'credentials', 'tools'], (scope) => studio.attach(scope))
  ctx.inject(['connection'], (scope) => serveStudio(scope, studio))
  const session = sessions(ctx)
  const installed = existsSync(join(guides, 'dosi-connect/SKILL.md'))
  ctx.inject(['connection'], (scope) => servePage(scope, session, installed))
  if (!installed) return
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

  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (!exec.agent || result.isError || decision.kind !== 'accept' || Object.hasOwn(decision, 'value')) return decision
    if (!['write', 'edit', 'str_replace_editor', 'apply_patch', 'bash'].includes(exec.name)) return decision
    const path = exec.arguments?.file_path ?? exec.arguments?.path
    if (path && !/\.(ya?ml|json|decision|check)$/.test(path)) return decision
    // A failed check must not turn an already completed edit into a failed write.
    const report = await forAgent(exec.agent)
      .then((service) => service.api('project/validate', { changed: path ? [path] : [] }, exec.signal))
      .catch(() => null)
    const feedback = report
      ? {
          project_validation: {
            valid: report.valid,
            models_valid: report.models_valid,
            validated_decisions: report.validated_decisions,
          },
          diagnostics: report.related,
          full: report.full,
        }
      : { project_validation: null }
    return {
      ...decision,
      content: [...(decision.content ?? result.content), { type: 'text', text: JSON.stringify(feedback) }],
    }
  })
}
