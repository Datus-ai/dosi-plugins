// What the Dosi page is served about a project, read by the real dosi without
// DeepSeek Harness or a browser: DOSI_DEV_BIN_DIR=<bin> node tests/dsh_facts.mjs
// Needs the DuckDB command line, or its path in DUCKDB.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

assert.ok(process.env.DOSI_DEV_BIN_DIR, 'DOSI_DEV_BIN_DIR must name the local CLI build')
const root = mkdtempSync(join(tmpdir(), 'dosi-facts-'))
Object.assign(process.env, { HOME: root, DOSI_PLUGIN_DATA: join(root, 'data'), DOSI_SECRETS_FILE: join(root, 'none') })
const { pageFacts, tryDecision } = await import('../dsh/page.mjs')

const project = join(root, 'project')
const write = (name, text) => {
  mkdirSync(dirname(join(project, name)), { recursive: true })
  writeFileSync(join(project, name), text)
}
const names = (facts, kind) => facts.model.nodes.filter(n => n.kind === kind).map(n => n.label)
const rows = '"SELECT * FROM (VALUES (1, 60), (2, 90), (3, 400)) AS t(id, amount)"'
const shop = `version: 0.3.0.dev0
name: shop
datasets:
  - name: orders
    source: ${rows}
    primary_key: [id]
    fields:
      - {name: id, expression: {sql: id}}
      - {name: amount, expression: {sql: amount}}
metrics:
  - {name: revenue, expression: {sql: SUM(orders.amount)}}
`
const people = `version: 0.2.0.dev0
semantic_model:
  - name: people
    datasets:
      - name: staff
        source: staff
        primary_key: [id]
        fields:
          - name: id
            expression: {dialects: [{dialect: ANSI_SQL, expression: id}]}
    metrics:
      - name: staff_count
        expression: {dialects: [{dialect: ANSI_SQL, expression: 'COUNT(staff.id)'}]}
`
const main = 'subject/semantic_models/local/shop.yml'
const other = 'subject/semantic_models/crm/people.yml'
const rule = `decision size for orders
  param floor = 80 range 10..500
  if revenue() >= floor then BIG
  else SMALL
`

try {
  mkdirSync(project)
  let facts = await pageFacts(project, '', '')
  assert.deepEqual([facts.status, facts.models, facts.model], ['ready', [], null])

  execFileSync(process.env.DUCKDB ?? 'duckdb', [join(project, 'shop.duckdb'), 'SELECT 1'])
  write('dosi-connections.yaml', `datasources:\n  local: {type: duckdb, uri: "${project}/shop.duckdb", default: true}\n`)
  write(main, shop)
  facts = await pageFacts(project, '', '')
  assert.deepEqual([facts.models, facts.model.path, facts.model.dataSource, facts.model.errors], [[main], main, 'local', []])
  assert.deepEqual(names(facts, 'metric'), ['revenue'])
  assert.deepEqual(await pageFacts(project, main, facts.signature), { signature: facts.signature })

  // A second model, in an older format: shown, and left as it is.
  write(other, people)
  write('subject/semantic_models/crm/metrics/part.yml', 'name: a part\n')
  write('decisions/size/definition.decision', rule)
  facts = await pageFacts(project, '', facts.signature)
  assert.deepEqual(facts.models, [other, main])
  assert.deepEqual([names(facts, 'metric'), names(facts, 'decision')], [['staff_count'], []])
  assert.equal(readFileSync(join(project, other), 'utf8'), people)

  // A decision is on the page of the model it reads.
  facts = await pageFacts(project, main, '')
  const [decision] = facts.model.nodes.filter(n => n.kind === 'decision')
  assert.deepEqual([decision.label, decision.error, decision.metrics, decision.file], ['size', '', ['revenue'], 'decisions/size/definition.decision'])
  assert.ok(facts.model.edges.some(e => e.source === 'metric:revenue' && e.target === decision.id))

  const tried = await tryDecision(project, { file: decision.file, name: 'size', digest: decision.digest, day: '2026-12-01', connection: 'local', params: { floor: 100 } })
  const counts = run => Object.fromEntries(run.counts.map(c => [c.outcome, c.count]))
  assert.deepEqual([counts(tried.written), counts(tried.tried)], [{ BIG: 2, SMALL: 1 }, { BIG: 1, SMALL: 2 }])
  assert.ok(!existsSync(join(project, '.dosi')))

  // Errors, with the project's own paths; a decision in error is beside the others on every page.
  write(main, shop.replace('SUM(orders.amount)', 'SUM(orders.gone)'))
  write('decisions/lost/definition.decision', 'decision lost for orders\n  if gone() > 1 then A\n  else B\n')
  facts = await pageFacts(project, main, '')
  assert.match(facts.model.errors.map(e => e.message).join('\n'), /has no field "gone"/)
  write(main, 'nonsense: 1\n')
  facts = await pageFacts(project, main, '')
  assert.match(facts.model.errors[0].message, /^failed to parse subject\/semantic_models\/local\/shop\.yml: unknown field/)
  facts = await pageFacts(project, other, '')
  assert.match(facts.model.nodes.find(n => n.label === 'lost').error, /gone/)
  assert.doesNotMatch(JSON.stringify(facts), new RegExp(root))
  console.log('dsh page: models of a project, decisions by model, errors and trials pass')
} finally {
  rmSync(root, { recursive: true, force: true })
}
