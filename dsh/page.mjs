// What the Dosi page (client.js) shows about a session's project: connections,
// model errors, metrics and lineage. Everything comes from the dosi CLI.
//
// The page only looks. dosi rewrites a model in an older format when it loads
// it, so it is given a copy of the files, never the project's own. Of a
// connection it passes on the name, the type and which variables are missing.
import { createHash } from 'node:crypto'
import { copyFile, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { run } from './run.mjs'

const DOSI = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'dosi')
const MAIN = 'dosi/model.yaml'

async function dosi(project, args) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: project }
  for (const name of ['DOSI_MODEL', 'DOSI_ONTOLOGY', 'DOSI_MAPPING', 'DOSI_DECISIONS']) delete env[name]
  const { status, stdout, stderr } = await run('sh', [DOSI, '--format', 'json', ...args], { cwd: project, env, timeout: 60_000 })
  let json
  try { json = JSON.parse(stdout) } catch { /* an error in words, on stderr */ }
  return { status, json, text: (stderr || stdout).trim().replace(/^error: /, '') }
}

const stamp = path => stat(path).then(s => `${s.mtimeMs}:${s.size}`, () => '-')

/** The project's own model first, then the Semantic Hub snapshots beside it. */
async function modelsIn(project) {
  const hub = await readdir(join(project, 'dosi/models')).catch(() => [])
  const found = hub.filter(name => /\.(ya?ml|json)$/i.test(name) && !name.startsWith('.')).sort().map(name => `dosi/models/${name}`)
  return await stamp(join(project, MAIN)) === '-' ? found : [MAIN, ...found]
}

/** Changes when a file the page is made from does. */
async function signatureOf(project, models, model) {
  const files = ['dosi-connections.yaml', 'dosi/ontology.yaml', 'dosi/mapping.yaml', ...(model ? [model] : [])]
    .map(name => join(project, name))
  const stamps = await Promise.all([...files, join(homedir(), '.config/dosi/connections.yaml')].map(stamp))
  return createHash('sha256').update(JSON.stringify([project, models, model, stamps])).digest('hex').slice(0, 16)
}

const issue = w => typeof w === 'string' ? { message: w } : { code: w.code, location: w.location, message: w.message, hint: w.hint }

/**
 * How a metric is declared over other metrics: its formula, or for a filter,
 * window or level of detail the declaration without what dosi adds to it.
 */
function formulaOf({ derive, window }) {
  if (derive?.family === 'compose' && derive.expr) return derive.expr
  const declared = Object.entries(derive ?? window ?? {}).filter(([key, value]) =>
    value !== null && !['members', 'linear', 'conformed_dimensions'].includes(key))
  return declared.map(([key, value]) => `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`).join('\n')
}

/** The lineage graph, cut down to what the page draws. */
function graphOf(json) {
  const nodes = (json?.nodes ?? []).filter(n => /^(table|dataset|metric):/.test(n.id)).map(({ id, kind, label, name, detail }) => {
    const d = detail ?? {}
    return {
      id,
      kind: id.slice(0, id.indexOf(':')),
      derived: kind === 'metric_derived',
      label: label || name,
      description: d.description ?? '',
      formula: formulaOf(d),
      expression: d.expression ?? '',
      source: d.source_sql_pretty ?? d.source ?? '',
      dimensions: d.dimensions ?? [],
      time: d.time_dimension ?? d.primary_time_dimension ?? '',
      fields: (d.fields ?? []).map(f => ({ name: f.name, expression: f.expr_sql ?? '', description: f.description ?? '' })),
    }
  })
  // Joins are lateral, not lineage.
  const edges = (json?.edges ?? []).filter(e => e.kind !== 'join').map(e => ({ source: e.source, target: e.target }))
  return { nodes, edges }
}

/** One model, read from a copy; null while dosi is being installed. */
async function modelFacts(project, path) {
  const dir = await mkdtemp(join(tmpdir(), 'dosi-page-'))
  try {
    const copy = join(dir, basename(path))
    await copyFile(join(project, path), copy)
    // The ontology and its mapping are checked together with the project's model.
    const args = ['--model', copy]
    if (path === MAIN) {
      for (const name of ['ontology', 'mapping']) {
        const file = join(dir, `${name}.yaml`)
        if (await copyFile(join(project, 'dosi', `${name}.yaml`), file).then(() => true, () => false)) args.push(`--${name}`, file)
      }
    }
    const before = await readFile(copy, 'utf8')
    const checked = await dosi(project, [...args, 'validate'])
    if (checked.status === 3) return null
    const old = await readFile(copy, 'utf8') !== before
    const doc = checked.json
    let errors = [...doc?.issues ?? [], ...doc?.compile_errors ?? []].map(issue)
    if (checked.status !== 0 && !errors.length) {
      const message = (doc?.message ?? checked.text).replaceAll(`${dir}/`, `${dirname(path)}/`)
      errors = [{ message: message || 'dosi did not finish' }]
    }
    const lineage = await dosi(project, ['--model', copy, 'lineage', 'dump'])
    return { path, old, errors, warnings: (doc?.warnings ?? []).map(issue), ...graphOf(lineage.json) }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * The page's facts, or only `{ signature }` when nothing changed since the
 * caller's `known` one. `wanted` picks one of the project's models.
 */
export async function pageFacts(project, wanted, known) {
  const models = await modelsIn(project)
  const chosen = models.includes(wanted) ? wanted : models[0]
  const signature = await signatureOf(project, models, chosen)
  if (signature === known) return { signature }
  const name = basename(project)
  const listed = await dosi(project, ['connection', 'list'])
  // No signature with these: the page asks again until dosi is there.
  if (listed.status === 3 && listed.json?.code === 'install_failed') return { project: name, status: 'install_failed', reason: listed.json.reason ?? '' }
  const model = chosen && listed.status !== 3 ? await modelFacts(project, chosen) : null
  if (listed.status === 3 || (chosen && !model)) return { project: name, status: 'installing' }
  const connections = Array.isArray(listed.json) ? listed.json : []
  return {
    signature,
    project: name,
    status: 'ready',
    connections: connections.map(c => ({
      name: c.name, type: c.dialect ?? '', isDefault: c.default === true, missing: c.missing_env ?? [], code: c.available ? '' : c.code ?? 'unavailable',
    })),
    connectionError: Array.isArray(listed.json) ? '' : listed.json?.message ?? listed.text,
    models,
    model,
  }
}

/** The folder a session works in, live or stored; undefined for an unknown session. */
async function projectOf(ctx, sessionId) {
  const live = ctx.get('sessions')?.get(sessionId)
  if (live) return ctx.get('sandboxPolicy')?.resolve({ session: live }).workspaceRoot
  const stored = await ctx.get('sessionPersistence')?.stat(sessionId)
  if (!stored) return undefined
  return ctx.get('sessionProjections')?.getProjectionsFromCache(stored.header, ['workingDirectory'])?.values.workingDirectory ?? stored.header.cwd
}

/** Serve the facts to the page, behind DSH's own sign-in. */
export function servePage(ctx) {
  const running = new Map()
  ctx.connection.fetch.register({
    path: '/api/dosi.page',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
      const query = new URL(request.url).searchParams
      try {
        const project = await projectOf(ctx, query.get('session') ?? '')
        if (!project) return reply({ error: 'unknown session' }, 404)
        const args = [project, query.get('model') ?? '', query.get('signature') ?? '']
        // Two tabs on one project share the work.
        const key = JSON.stringify(args)
        if (!running.has(key)) running.set(key, pageFacts(...args).finally(() => running.delete(key)))
        return reply(await running.get(key))
      } catch (error) {
        return reply({ error: String(error?.message ?? error) }, 500)
      }
    },
  })
}
