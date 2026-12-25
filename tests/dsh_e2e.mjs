// The plugin in a real DeepSeek Harness, driven through the headless profile by
// a scripted model. See dsh_lab.mjs for what it needs.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { lab } from './dsh_lab.mjs'

const { dir: T, env, dsh, installed, check, finish } = lab('headless')
const log = env.DOSI_E2E_LOG
const project = join(T, 'project')
const other = join(T, 'other')
for (const dir of [join(project, 'dosi'), other]) mkdirSync(dir, { recursive: true })
/** Run one headless task that makes these calls; their results, in order. */
function run(cwd, steps) {
  writeFileSync(env.DOSI_E2E_STEPS, JSON.stringify(steps.map(([name, args]) => ({ name, arguments: args }))))
  rmSync(log, { force: true })
  const { stdout } = dsh(['headless', '--json', 'go'], cwd)
  const events = stdout.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line))
  const results = events.filter(e => e.type === 'tool_result').map(e => ({
    ok: e.status !== 'error', text: typeof e.result === 'string' ? e.result : JSON.stringify(e.result) }))
  assert.equal(results.length, steps.length, stdout)
  return results
}
const historical = `version: 0.2.0.dev0
semantic_model:
  - name: shop
    datasets:
      - name: orders
        source: orders
        fields:
          - name: amount
            expression: {dialects: [{dialect: ANSI_SQL, expression: amount}]}
    metrics:
      - name: revenue
        expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.amount)'}]}
`
const bash = command => ['bash', { command, description: 'test' }]
try {
  await check('installs with every file it needs', () => {
    for (const file of ['dsh/index.mjs', 'dsh/client.js', 'bin/dosi', 'hooks/model-state.py', 'hooks/model-upgrade.py', 'DOSI_MIN_VERSION']) {
      assert.ok(existsSync(join(installed, file)), file)
    }
  })
  // A project with no model: the plugin loads and stays out of the way.
  let r = run(other, [bash('command -v dosi; dosi --version'), bash('echo hello > note.txt; cat note.txt'),
    ['skill', { name: 'dosi-query' }]])
  const first = JSON.parse(readFileSync(log, 'utf8').split('\n').find(line => JSON.parse(line).tools.length))
  await check('every skill is offered', () => {
    const text = JSON.stringify(first.messages)
    for (const skill of ['dosi-connect', 'dosi-model', 'dosi-query', 'dosi-view', 'dosi-upgrade', 'dosi-decision',
      'dosi-ontology', 'datus-monitor', 'datus-semantichub', 'datus-artifacts']) assert.ok(text.includes(`\`${skill}\``), skill)
  })
  await check('dosi on PATH is the plugin\'s and runs', () => {
    assert.match(r[0].text, /dsh-plugin-dosi\/bin\/dosi/)
    assert.match(r[0].text, /dosi \d+\.\d+\.\d+/)
  })
  await check('an unrelated command is left alone', () => assert.ok(r[1].ok && r[1].text.includes('hello') && !/dosi/i.test(r[1].text), r[1].text))
  await check('a skill loads, with its folder', () => assert.ok(r[2].ok && /dosi-query/.test(r[2].text) && r[2].text.length > 1000, r[2].text.slice(0, 300)))

  // A project with an old-format model and files the agent must not read.
  const model = join(project, 'dosi/model.yaml')
  writeFileSync(model, historical)
  writeFileSync(join(project, '.env'), 'PASSWORD=hunter2\n')
  writeFileSync(join(project, 'dosi-connections.yaml'), 'datasources: {x: {password: hunter2}}\n')
  const broken = 'version: 0.3.0.dev0\nname: shop\ndatasets:\n  - name: orders\n    source: orders\n    fields:\n      - name: amount\n        expression: {dialects: [{dialect: ANSI_SQL, expression: amount}]}\nmetrics:\n  - name: revenue\n    expression: {dialects: [{dialect: ANSI_SQL, expression: \'SUM(orders.missing)\'}]}\n'
  r = run(project, [
    ['read', { file_path: 'dosi/model.yaml' }],
    ['read', { file_path: 'dosi-connections.yaml' }],
    bash('cat .env'),
    ['grep', { pattern: 'password', path: 'dosi-connections.yaml' }],
    ['write', { file_path: 'dosi/model.yaml', content: broken }],
    bash('ls dosi'),
    bash('ls dosi'),
    ['edit', { file_path: 'dosi/model.yaml', old_string: 'orders.missing', new_string: 'orders.amount' }],
    bash('dosi list metrics --format json'),
    bash("sed -i 's/orders.amount/orders.gone/' dosi/model.yaml"),
    // DSH refuses to edit a file a command changed since it was read.
    ['read', { file_path: 'dosi/model.yaml' }],
    // On by default from DSH 0.2.3 on; before that, the plain edit tool.
    first.tools.includes('apply_patch') ? ['apply_patch', { input: "*** Begin Patch\n*** Update File: dosi/model.yaml\n@@\n-    expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.gone)'}]}\n+    expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.amount)'}]}\n*** End Patch" }]
      : ['edit', { file_path: 'dosi/model.yaml', old_string: 'orders.gone', new_string: 'orders.amount' }],
    bash('dosi validate --format json'),
  ])
  await check('an old model is upgraded before it is read', () => assert.ok(r[0].ok && r[0].text.includes('0.3.0.dev0'), r[0].text))
  await check('connection configs and .env stay closed', () => {
    for (const i of [1, 2, 3]) assert.ok(!r[i].ok && /^(Error: )?Blocked: /.test(r[i].text), r[i].text)
    assert.ok(!readFileSync(log, 'utf8').includes('hunter2'))
  })
  await check('a broken write is reported with the write', () => assert.match(r[4].text, /missing/))
  await check('known errors are repeated once, not on every call', () => {
    assert.match(r[5].text, /missing/)
    assert.doesNotMatch(r[6].text, /missing/)
  })
  await check('a fix is accepted quietly', () => assert.ok(r[7].ok && !/validate failed/.test(r[7].text), r[7].text))
  await check('dosi reads the project\'s model', () => assert.ok(r[8].ok && r[8].text.includes('revenue'), r[8].text))
  await check('an edit made by a shell command is checked', () => assert.match(r[9].text, /gone/))
  await check(`${first.tools.includes('apply_patch') ? 'apply_patch' : 'edit'} repairs it`, () => assert.ok(r[11].ok && !/validate failed/.test(r[11].text), r[11].text))
  await check('the model is valid at the end', () => assert.ok(r[12].ok && /"compile_errors": \[\]/.test(r[12].text), r[12].text))
} finally {
  finish()
}
