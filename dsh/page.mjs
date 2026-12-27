// What the Dosi page (client.js) shows about a session's project: connections,
// model errors, metrics, lineage, decisions and the ontology's concepts.
// Everything comes from the dosi CLI.
//
// The page changes nothing in the project. dosi rewrites a model in an older format when it is
// given that file alone, so it gets a copy, never the project's own. Of a
// connection it passes on the name, the type and which variables are missing;
// of a decision's runs the counts, never the rows. Python functions of a decision
// run only when the user tries it and ticks the box that allows them.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, relative } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import { LAYOUT, run } from './run.mjs'

const DOSI = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'dosi')
/** Runs of a decision that the page lists. */
const RUNS = 10

async function dosi(project, args, timeout = 60_000) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: project }
  for (const name of ['DOSI_MODEL', 'DOSI_ONTOLOGY', 'DOSI_MAPPING', 'DOSI_DECISIONS', 'DOSI_ALLOW_PROGRAM']) delete env[name]
  const { status, stdout, stderr } = await run('sh', [DOSI, '--format', 'json', ...args], { cwd: project, env, timeout })
  let json
  for (const text of [stdout, stderr]) {
    try { json ??= JSON.parse(text) } catch { /* an error in words */ }
  }
  return { status, json, text: (stderr || stdout).trim().replace(/^error: /, '') }
}

const stamp = path => stat(path).then(s => `${s.mtimeMs}:${s.size}`, () => '-')

/** The YAML and JSON files below a folder of the project. dosi passes over hidden ones, and `metrics/`, where Datus keeps parts of models. */
async function documentsIn(project, folder) {
  const found = await readdir(join(project, folder), { recursive: true }).catch(() => [])
  return found.filter(name => /\.(ya?ml|json)$/.test(name) && !/(^|\/)(\.|metrics\/)/.test(name)).sort().map(name => `${folder}/${name}`)
}

const names = dir => readdir(dir).then(found => found.sort(), () => [])

/** Each decision's records, and its newest one, which dosi may still be writing. */
async function runDirs(project) {
  const found = []
  for (const root of ['.dosi/production', '.dosi/run']) {
    for (const name of await names(join(project, root))) {
      const dir = join(root, name)
      const last = (await names(join(project, dir))).at(-1)
      found.push(dir, ...(last ? [join(dir, last), join(dir, last, 'run.json')] : []))
    }
  }
  return found
}

/** Changes when a file the page is made from does. */
async function signatureOf(project, models, ontology, model) {
  const rules = await readdir(join(project, LAYOUT.decisions), { recursive: true }).catch(() => [])
  const files = [...models, ...ontology, ...rules.sort().map(name => join(LAYOUT.decisions, name)), ...await runDirs(project)]
  const stamps = await Promise.all([...[LAYOUT.connections, ...files].map(name => join(project, name)),
    join(homedir(), '.config/dosi/connections.yaml')].map(stamp))
  return createHash('sha256').update(JSON.stringify([project, model, files, stamps])).digest('hex').slice(0, 16)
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

/** `work` on every item, a few at a time, in order. */
async function each(items, work) {
  const done = []
  const queue = items.entries()
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (const [i, item] of queue) done[i] = await work(item)
  }))
  return done
}

/** An if / elif / else tree: `branches` in order, each with an outcome or a tree of its own, then `else`. */
function treeOf(tree) {
  const node = ({ id, if: condition, outcome, then, branches, else: other }) => ({
    id,
    condition: condition ?? '',
    ...(outcome
      ? { outcome: outcome.name, args: Object.entries(outcome.args ?? {}).map(([name, value]) => ({ name, value: String(value) })) }
      : { tree: treeOf(then ?? { branches, else: other }) }),
  })
  return { branches: tree.branches.map(node), else: tree.else ? node(tree.else) : null }
}

/** How many subjects ended at each node of the tree, from a run's log. */
async function nodesOf(log) {
  const nodes = {}
  try {
    for await (const line of createInterface({ input: createReadStream(join(log, 'subjects.jsonl')) })) {
      const node = line.match(/"node":"([^"]+)"/)?.[1]
      if (node) nodes[node] = (nodes[node] ?? 0) + 1
    }
  } catch { /* no rows on record: the tree goes without counts */ }
  return nodes
}

/** Ask dosi about one decision file. It finds the model with the metrics, and rewrites none: it reads the whole project. */
const asker = project => (file, ...rest) => dosi(project, ['--model', join(project, LAYOUT.models), 'decision', '--decisions', file, ...rest])

/** The decision files: in the folder of the decisions, or each in one of its own. */
async function decisionFiles(project) {
  const found = await readdir(join(project, LAYOUT.decisions), { recursive: true }).catch(() => [])
  return found.filter(name => name.endsWith('.decision') && name.split('/').length <= 2).sort().map(name => `${LAYOUT.decisions}/${name}`)
}

/**
 * The project's decisions: the rule, what it reads, and its runs on record.
 * One that cannot be read is an entry with its error, beside the others.
 */
async function decisionsOf(project) {
  const clean = text => text?.replaceAll(`${project}/`, '')
  const files = await decisionFiles(project)
  const decision = asker(project)
  const failed = ({ json, text }) => clean(json?.message ?? text) || 'dosi did not finish'
  const listed = await each(files, async file => {
    const found = await decision(file, 'list')
    return Array.isArray(found.json) ? found.json.map(entry => ({ ...entry, file }))
      : [{ name: file.replace(/\/definition\.decision$/, '').split('/').at(-1).replace(/\.decision$/, ''), file, error: failed(found) }]
  })
  return each(listed.flat(), async ({ name, file, description, subject, digest, outcomes, error }) => {
    const node = { id: `decision:${file}:${name}`, kind: 'decision', label: name, description: description ?? '', file, error: error ?? '' }
    if (error) return node
    const shown = await decision(file, 'show', name)
    const rule = shown.json?.tree ? shown.json : null
    // The runs that were acted on; trial runs only while there is no other.
    let record = await decision(file, 'runs', name, '--production', '--limit', String(RUNS))
    if (!record.json?.runs?.length) record = await decision(file, 'runs', name, '--limit', String(RUNS))
    const latest = record.json?.runs?.[0]
    return {
      ...node,
      digest,
      error: rule ? '' : failed(shown),
      subject: subject ?? '',
      where: rule?.where ?? '',
      params: (rule?.params ?? []).map(p => ({ name: p.name, value: typeof p.default === 'string' ? p.default : JSON.stringify(p.default), range: p.range ?? null })),
      lets: rule?.lets ?? [],
      tree: rule ? treeOf(rule.tree) : null,
      // On the tree only while it is the tree that ran.
      nodes: latest?.digest === digest ? await nodesOf(join(project, latest.log)) : null,
      expects: rule?.expects ?? [],
      programs: rule?.programs ?? [],
      metrics: [...new Set((rule?.reads?.metrics ?? []).map(read => read.metric))],
      runs: (record.json?.runs ?? []).map(run => ({
        id: run.log,
        day: run.as_of_to ? `${run.as_of} – ${run.as_of_to}` : run.as_of,
        label: run.label ?? '',
        production: run.production === true,
        current: run.digest === digest,
        total: run.total,
        errors: run.errors ?? 0,
        // In the order of the rule; an older rule may have had others.
        counts: [...new Set([...outcomes, ...Object.keys(run.counts)])].filter(outcome => run.counts[outcome] !== undefined)
          .map(outcome => ({ outcome, count: run.counts[outcome] })),
        missed: Object.entries(run.expects_not_ok ?? {}).map(([expect, status]) => ({ expect, status })),
      })),
      runsError: Array.isArray(record.json?.runs) ? '' : failed(record),
      runsTotal: record.json?.runs_total ?? 0,
    }
  })
}

/** `{Order} is placed by {Customer}`, as the ontology writes a relationship, in words. */
const words = text => (text ?? '').replace(/\{(\w+)\}/g, '$1')

/** The ontology's concepts: properties, links both ways, and the metrics each can split. */
async function conceptsOf(project, args) {
  const catalog = (await dosi(project, [...args, 'describe'])).json?.concepts ?? []
  return each(catalog, async entry => {
    const d = (await dosi(project, [...args, 'describe', entry.name])).json ?? {}
    return {
      id: `concept:${entry.name}`,
      kind: 'concept',
      label: entry.name,
      description: words(entry.summary),
      parent: entry.subtype_of ?? '',
      mapped: entry.queryable !== false,
      properties: (d.properties ?? []).map(p => ({
        name: p.name, type: p.type_name ?? '', domain: p.domain?.join(', ') ?? p.domain_summary ?? '', key: (d.identity ?? []).includes(p.name),
      })),
      links: [
        ...(d.links ?? []).map(l => ({ name: l.name, to: l.to, incoming: false, description: words(l.description) })),
        ...(d.incoming ?? []).map(l => ({ name: l.name, to: l.from, incoming: true, description: words(l.description) })),
      ],
      metrics: [...new Set([...(d.metrics_reachable ?? []), ...(d.groupable_metrics ?? []).flatMap(g => g.metrics)].map(m => typeof m === 'string' ? m : m.name))],
    }
  })
}

/** What `dosi validate` found: of a model alone, or of one with the ontologies of its project. */
function findingsOf(doc) {
  const found = (doc?.datasources ?? []).flatMap(source => source.findings)
  return {
    errors: [...doc?.issues ?? [], ...doc?.compile_errors ?? [], ...found.filter(f => f.severity === 'error')].map(issue),
    warnings: [...doc?.warnings ?? [], ...found.filter(f => f.severity !== 'error')].map(issue),
  }
}

/** One model, read from a copy with the project's ontologies; null while dosi is being installed. */
async function modelFacts(project, path, ontology, alone) {
  const dir = await mkdtemp(join(tmpdir(), 'dosi-page-'))
  try {
    for (const name of [path, ...ontology]) {
      await mkdir(dirname(join(dir, name)), { recursive: true })
      await copyFile(join(project, name), join(dir, name))
    }
    const args = ['--model', join(dir, path), ...(ontology.length ? ['--ontology', join(dir, LAYOUT.ontology)] : [])]
    const clean = text => text?.replaceAll(`${dir}/`, '')
    const checked = await dosi(project, [...args, 'validate', '--no-migrate'])
    if (checked.status === 3) return null
    let { errors, warnings } = findingsOf(checked.json)
    if (checked.status !== 0 && !errors.length) errors = [{ message: checked.json?.message ?? checked.text ?? 'dosi did not finish' }]
    for (const error of errors) error.message = clean(error.message)
    const graph = graphOf((await dosi(project, [...args, 'lineage', 'dump'])).json)
    const metrics = new Set(graph.nodes.filter(n => n.kind === 'metric').map(n => n.label))
    for (const decision of await decisionsOf(project)) {
      const read = (decision.metrics ?? []).filter(metric => metrics.has(metric))
      // One that reads another model is on the page of that one.
      if (!alone && !decision.error && !read.length) continue
      for (const metric of read) graph.edges.push({ source: `metric:${metric}`, target: decision.id })
      graph.nodes.push(decision)
    }
    if (ontology.length) graph.nodes.push(...await conceptsOf(project, args))
    // The data source, by its folder: a decision about this model runs on the connection of that name.
    const [dataSource, ...file] = relative(LAYOUT.models, path).split('/')
    return { path, dataSource: file.length ? dataSource : '', errors, warnings, ...graph }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/**
 * The page's facts, or only `{ signature }` when nothing changed since the
 * caller's `known` one. `wanted` picks one of the project's models.
 */
export async function pageFacts(project, wanted, known) {
  const [models, ontology] = await Promise.all([LAYOUT.models, LAYOUT.ontology].map(folder => documentsIn(project, folder)))
  const chosen = models.includes(wanted) ? wanted : models[0]
  const signature = await signatureOf(project, models, ontology, chosen)
  if (signature === known) return { signature }
  const name = basename(project)
  const listed = await dosi(project, ['connection', 'list'])
  // No signature with these: the page asks again until dosi is there.
  if (listed.status === 3 && listed.json?.code === 'install_failed') return { project: name, status: 'install_failed', reason: listed.json.reason ?? '' }
  const model = chosen && listed.status !== 3 ? await modelFacts(project, chosen, ontology, models.length === 1) : null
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

const refused = message => Object.assign(new Error(message), { refused: true })

/**
 * Try a decision with other parameters: the counts with them, and with the
 * rule as it is written, over the same values. These come from a run on record
 * (`log`), or for a `day` from the warehouse. Never a production run, and
 * nothing is kept: dosi's logs go to a folder that is removed.
 */
export async function tryDecision(project, { file, name, digest, params = {}, log, day, connection, allowPrograms }) {
  const dir = await mkdtemp(join(tmpdir(), 'dosi-page-'))
  try {
    if (!(await decisionFiles(project)).includes(file)) throw refused('no such decision')
    const decision = asker(project)
    const listed = await decision(file, 'list')
    const entry = Array.isArray(listed.json) ? listed.json.find(d => d.name === name) : undefined
    // The digest covers the rule and its Python files: what runs is what the user saw.
    if (!entry || entry.digest !== digest) throw refused('changed')
    const options = ['--rows', '0', ...(allowPrograms === true ? ['--allow-program'] : [])]
    const start = async (to, ...rest) => {
      const out = join(dir, to)
      const { json, text } = await dosi(project,
        ['--model', join(project, LAYOUT.models), 'decision', '--decisions', file, 'run', name, ...options, '--log', out, ...rest], 300_000)
      if (!json?.counts) throw refused((json?.message ?? text).replaceAll(`${dir}/`, '') || 'dosi did not finish')
      return {
        total: json.total,
        errors: json.errors ?? 0,
        counts: json.counts.map(({ outcome, count }) => ({ outcome, count })),
        missed: (json.expects ?? []).filter(e => e.status !== 'ok').map(({ expect, status }) => ({ expect, status })),
        nodes: await nodesOf(out),
        out,
      }
    }
    let from
    if (log) {
      const runs = (await decision(file, 'runs', name, '--limit', '1000')).json?.runs ?? []
      if (!runs.some(run => run.log === log)) throw refused('no such run')
      from = ['--replay', log]
    } else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '')) throw refused('a day is YYYY-MM-DD')
      const connections = (await dosi(project, ['connection', 'list'])).json
      if (!Array.isArray(connections) || !connections.some(c => c.name === connection)) throw refused('no such connection')
      from = [`--as-of=${day}`, `--connection=${connection}`]
    }
    const written = await start('written', ...from)
    const changed = Object.entries(params).map(([key, value]) => `--param=${key}=${value}`)
    const tried = await start('tried', '--replay', written.out, ...changed).catch(error => {
      // A parameter that a metric is read with needs other values from the warehouse.
      if (log) throw error
      return start('again', ...from, ...changed)
    })
    delete written.out
    delete tried.out
    return { written, tried }
  } finally {
    await rm(dir, { recursive: true, force: true })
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

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

/** Serve the page, behind DSH's own sign-in and its check that a request comes from its own UI. */
export function servePage(ctx) {
  const running = new Map()
  ctx.connection.fetch.register({
    path: '/api/dosi.page',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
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
  ctx.connection.fetch.register({
    path: '/api/dosi.try',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      // A form on another site cannot send this type.
      if (!request.headers.get('content-type')?.startsWith('application/json')) return reply({ error: 'JSON expected' }, 415)
      try {
        const { session, ...ask } = await request.json()
        const project = await projectOf(ctx, String(session ?? ''))
        if (!project) return reply({ error: 'unknown session' }, 404)
        return reply(await tryDecision(project, ask))
      } catch (error) {
        return reply({ error: String(error?.message ?? error) }, error?.refused ? 400 : 500)
      }
    },
  })
}
