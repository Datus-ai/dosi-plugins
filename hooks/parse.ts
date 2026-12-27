// Pure parsers for the dosi mod: CLI JSON and project files → the shapes the
// state contract declares. No `$` here, so the tests can run them as is.
import type { DosiConnection, DosiEdge, DosiGraph, DosiIssue, DosiMetric, DosiNode } from '../types'

type Json = Record<string, unknown>

const asList = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : [])
const asText = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v))

/**
 * The JSON document in a tool's output text. Bash merges stderr warnings and,
 * on a non-zero exit, prefixes the exit code, so the document is the first
 * line opening with `{` or `[` up to its last closing bracket.
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    // fall through to the line scan
  }
  const lines = trimmed.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i]?.trimStart() ?? ''
    if (!head.startsWith('{') && !head.startsWith('[')) continue
    const rest = lines.slice(i).join('\n')
    const close = Math.max(rest.lastIndexOf('}'), rest.lastIndexOf(']'))
    try {
      return JSON.parse(rest.slice(0, close + 1))
    } catch {
      // keep scanning
    }
  }
  return undefined
}

/**
 * Connection names, types and the default flag from `dosi-connections.yaml`.
 * Reads only those three keys line by line; every other value (hosts, users,
 * `${VAR}` references) is skipped and never leaves this function.
 */
export function parseConnections(yaml: string): DosiConnection[] {
  const out: DosiConnection[] = []
  let inBlock = false
  let entryIndent = -1
  for (const raw of yaml.split('\n')) {
    const line = raw.replace(/\s+#.*$/, '')
    if (!line.trim()) continue
    const indent = line.length - line.trimStart().length
    if (indent === 0) {
      inBlock = /^datasources\s*:/.test(line)
      entryIndent = -1
      continue
    }
    if (!inBlock) continue
    const key = /^(\s*)([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line)
    if (!key) continue
    const [, , name = '', value = ''] = key
    if (entryIndent < 0 || indent === entryIndent) {
      entryIndent = indent
      out.push({ name, type: '', isDefault: false })
      continue
    }
    const last = out[out.length - 1]
    if (!last || indent <= entryIndent) continue
    if (name === 'type') last.type = value.replace(/^['"]|['"]$/g, '')
    if (name === 'default') last.isDefault = /^true$/i.test(value)
  }
  return out
}

export function parseMetrics(json: unknown): DosiMetric[] {
  return asList(json).map(m => ({
    name: asText(m.name),
    kind: asText(m.kind),
    datasets: asList(m.datasets).map(asText),
    description: asText(m.description),
    display: asText(m.display_name),
    path: asList(m.subject_path).map(asText).filter(Boolean),
    datasource: asText(m.datasource),
    model: asText(m.model),
  }))
}

export type MetricRow = { depth: number; heading: string; metric?: undefined } | { depth: number; heading?: undefined; metric: DosiMetric }

/** Whether the metrics are of more than one model, so that a list has to say which. */
export const ofSeveralModels = (metrics: DosiMetric[]): boolean =>
  new Set(metrics.map(m => `${m.datasource}/${m.model}`)).size > 1

/**
 * The metrics as a tree of their directories, below their data source and
 * model where there are several; null when none has a directory, and a flat
 * list says it better.
 */
export function metricTree(metrics: DosiMetric[]): MetricRow[] | null {
  if (!metrics.some(m => m.path.length > 0)) return null
  const several = ofSeveralModels(metrics)
  const rows: MetricRow[] = []
  const put = (depth: number, items: { at: string[]; metric: DosiMetric }[]) => {
    const below = new Map<string, { at: string[]; metric: DosiMetric }[]>()
    for (const { at, metric } of items) {
      const [heading, ...rest] = at
      if (heading === undefined) rows.push({ depth, metric })
      else below.set(heading, [...(below.get(heading) ?? []), { at: rest, metric }])
    }
    for (const [heading, inside] of below) {
      rows.push({ depth, heading })
      put(depth + 1, inside)
    }
  }
  put(0, metrics.map(metric => ({ at: [...(several ? [metric.datasource, metric.model] : []), ...metric.path], metric })))
  return rows
}

export function parseValidate(json: unknown): { issues: DosiIssue[]; warnings: number } {
  const top = (json ?? {}) as Json
  // Of a project, the findings of each data source; what no one source owns, each of them has.
  const seen = new Set<string>()
  const found = asList(top.datasources)
    .flatMap(source => asList(source.findings))
    .filter(f => !seen.has(JSON.stringify(f)) && seen.add(JSON.stringify(f)))
  const isError = (f: Json) => f.severity === 'error'
  const rules = asList(top.decisions)
    .filter(d => d.valid === false)
    .map(d => ({ severity: 'error', location: `decision '${asText(d.name)}'`, ...((d.error ?? {}) as Json) }))
  const doc: Json = {
    issues: [...asList(top.issues), ...found.filter(isError), ...rules],
    compile_errors: top.compile_errors,
    warnings: [...asList(top.warnings), ...found.filter(f => !isError(f))],
  }
  const toIssue = (i: Json): DosiIssue => ({
    severity: asText(i.severity) || 'error',
    code: asText(i.code),
    location: asText(i.location),
    message: asText(i.message),
  })
  return {
    issues: [...asList(doc.issues), ...asList(doc.compile_errors)].map(toIssue),
    warnings: asList(doc.warnings).length,
  }
}

/** `dosi lineage dump` (graph contract v2), cut down to what the pane draws. */
export function parseGraph(json: unknown): DosiGraph | null {
  const doc = json as Json | undefined
  if (!doc || !Array.isArray(doc.nodes) || !Array.isArray(doc.edges)) return null
  const layers = asList(doc.layers).map(l => asText(l.kind))
  const nodes: DosiNode[] = asList(doc.nodes).map(n => {
    const d = (n.detail ?? {}) as Json
    const detail = asText(d.expression) || asText(d.description) || asText(d.source) || asText(d.table)
    return {
      id: asText(n.id),
      kind: asText(n.kind),
      layer: typeof n.layer === 'number' ? n.layer : 0,
      label: asText(n.label) || asText(n.name),
      detail,
    }
  })
  const edges: DosiEdge[] = asList(doc.edges).map(e => ({
    source: asText(e.source),
    target: asText(e.target),
    kind: asText(e.kind),
  }))
  return { layers, nodes, edges }
}

/**
 * The graphs of several models as one. The models may use the same names, so
 * each id says which file it is of, and each label which model.
 */
export function mergeGraphs(parts: { file: string; graph: DosiGraph }[]): DosiGraph {
  const own = parts.map(({ file, graph }) => {
    const model = file.replace(/^.*\//, '').replace(/\.\w+$/, '')
    return {
      layers: graph.layers,
      nodes: graph.nodes.map(n => ({ ...n, id: `${n.id}@${file}`, label: `${n.label} (${model})` })),
      edges: graph.edges.map(e => ({ ...e, source: `${e.source}@${file}`, target: `${e.target}@${file}` })),
    }
  })
  return {
    layers: own.reduce<string[]>((most, g) => (g.layers.length > most.length ? g.layers : most), []),
    nodes: own.flatMap(g => g.nodes),
    edges: own.flatMap(g => g.edges),
  }
}
