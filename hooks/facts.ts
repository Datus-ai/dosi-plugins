// What the dosi mod knows about the project, gathered through `$` and never
// through the model: the CLI's JSON and file existence.
// The connections file is read here for names and types only (parse.ts).
import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { DosiFacts, DosiGraph } from '../types'
import { extractJson, mergeGraphs, parseConnections, parseGraph, parseMetrics, parseValidate } from './parse'

const facts = atom({ plugin: 'dosi', key: 'facts' } as const, null)
const graph = atom({ plugin: 'dosi', key: 'graph' } as const, null)

type Run = { code: number; out: string }

async function sh($: EngineInterface, root: string, argv: string[]): Promise<Run> {
  try {
    const run = await $.process.run(['sh', ...argv], {
      cwd: root,
      env: { CLAUDE_PROJECT_DIR: root },
      timeoutMs: 15000,
    })
    return { code: run.exitCode, out: run.stdout }
  } catch {
    return { code: -1, out: '' }
  }
}

/** The installed dosi through the plugin's shim, JSON out, parsed. */
export async function dosi($: EngineInterface, root: string, args: string[]): Promise<unknown> {
  const run = await sh($, root, [`${$.plugin.root}/bin/dosi`, '--format', 'json', ...args])
  return extractJson(run.out)
}

type Layout = { models: string; ontology: string; connections: string }

/** Where hooks/lib.sh says the project's files are, and which there are, each with a checksum. */
async function projectFiles($: EngineInterface, root: string): Promise<{ layout: Layout; sums: string; models: string[]; ontologies: string[] } | null> {
  const run = await sh($, root, ['-c', '. "$1"; dosi_layout; dosi_files', 'sh', `${$.plugin.root}/hooks/lib.sh`])
  const [first = '', ...lines] = run.out.trim().split('\n')
  const layout = extractJson(first) as Layout | undefined
  if (!layout) return null
  const paths = lines.map(line => line.replace(/^\d+ \d+ /, ''))
  const under = (folder: string) => paths.filter(path => path.startsWith(`${folder}/`))
  return { layout, sums: lines.join('\n'), models: under(layout.models), ontologies: under(layout.ontology) }
}

// One model of several is read by its file, and dosi rewrites a file it is
// given alone when it is in an older format: it gets a copy.
const DUMP = 'd=$(mktemp -d) && cp "$2" "$d/" && sh "$1" --format json --model "$d/${2##*/}" lineage dump; rm -rf "$d"'

async function lineage($: EngineInterface, root: string, layout: Layout, models: string[]): Promise<DosiGraph | null> {
  if (models.length === 1) return parseGraph(await dosi($, root, ['lineage', 'dump']))
  const parts = await Promise.all(
    models.map(async path => {
      const run = await sh($, root, ['-c', DUMP, 'sh', `${$.plugin.root}/bin/dosi`, path])
      return { file: path.slice(layout.models.length + 1), graph: parseGraph(extractJson(run.out)) }
    }),
  )
  return mergeGraphs(parts.flatMap(({ file, graph }) => (graph ? [{ file, graph }] : [])))
}

async function mtime($: EngineInterface, path: string): Promise<number> {
  try {
    return (await $.fs.stat(path)).mtimeMs
  } catch {
    return 0
  }
}

/** What step 1 could connect from, by existence only (as session-start.sh). */
async function sources($: EngineInterface, root: string): Promise<string[]> {
  const found: string[] = []
  const has = (p: string) => $.fs.exists(`${root}/${p}`).catch(() => false)
  if (await has('dbt_project.yml')) found.push('dbt')
  if (await has('.env')) found.push('.env')
  try {
    const files = (await $.fs.list(root)).filter(f => f.kind === 'file')
    for (const f of files) {
      if (/\.(duckdb|sqlite|parquet|csv)$/.test(f.name)) found.push(f.name)
    }
  } catch {
    // an unreadable folder only means nothing found
  }
  return found.slice(0, 4)
}

/**
 * Re-reads the facts when a file they come from changed (or when `force`),
 * and writes them to state; the status line, band and pane redraw from it.
 */
export async function refresh($: EngineInterface, force = false): Promise<DosiFacts | null> {
  const root = await $.session.root()
  const files = await projectFiles($, root)
  if (!files) return null
  const { layout, models, ontologies } = files
  const connPath = `${root}/${layout.connections}`
  const c = await mtime($, connPath)
  const signature = `${files.sums}|${c}`
  const prev = await read($, facts)
  if (!force && prev && prev.signature === signature && prev.isBinReady) return prev

  const connections = c ? parseConnections(await $.fs.read(connPath).catch(() => '')) : []
  let isBinReady = true
  let model: DosiFacts['model'] = null
  let ontology: DosiFacts['ontology'] = null
  if (models.length > 0) {
    const [ds, ms, val, lin] = await Promise.all([
      dosi($, root, ['list', 'datasets']),
      dosi($, root, ['list', 'metrics']),
      dosi($, root, ['validate', '--no-migrate']),
      lineage($, root, layout, models),
    ])
    const code = (ds as { code?: string } | undefined)?.code
    isBinReady = code !== 'dosi_installing' && code !== 'install_failed'
    const checked = parseValidate(val)
    model = {
      path: models.length === 1 ? (models[0] ?? '') : layout.models,
      files: models.length,
      datasets: Array.isArray(ds) ? ds.length : 0,
      metrics: parseMetrics(ms),
      issues: checked.issues,
      warnings: checked.warnings,
    }
    await update($, graph, () => lin)
  } else {
    await update($, graph, () => null)
  }
  if (ontologies.length > 0 && models.length > 0) {
    const described = (await dosi($, root, ['describe'])) as { concepts?: { name?: string }[] } | undefined
    ontology = {
      path: layout.ontology,
      concepts: (described?.concepts ?? []).map(x => String(x.name ?? '')).filter(Boolean),
    }
  }
  const next: DosiFacts = {
    isBinReady,
    sources: models.length > 0 ? [] : await sources($, root),
    connections,
    model,
    ontology,
    signature,
  }
  await update($, facts, () => next)
  return next
}

/**
 * The status line: the live facts in one short line. The engine puts the
 * plugin's name before it; undefined clears it, where there is nothing of
 * dosi's in the project.
 */
export function statusText(f: DosiFacts | null): string | undefined {
  if (!f) return undefined
  if (!f.isBinReady) return 'installing'
  const conn = f.connections.find(x => x.isDefault) ?? f.connections[0]
  if (!conn && !f.model) return undefined
  const parts: string[] = []
  if (conn) parts.push(conn.type && conn.type !== conn.name ? `${conn.type}:${conn.name}` : conn.name)
  if (f.model) {
    const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
    parts.push(count(f.model.datasets, 'dataset'), count(f.model.metrics.length, 'metric'))
    const errors = f.model.issues.length
    if (errors) parts.push(`⚠ ${count(errors, 'issue')}`)
  } else {
    parts.push('no model yet')
  }
  if (f.ontology) parts.push(`ontology ${f.ontology.concepts.length}`)
  return parts.join(' · ')
}
