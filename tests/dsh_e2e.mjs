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
for (const dir of [join(project, 'subject/semantic_models/local'), other]) mkdirSync(dir, { recursive: true })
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
    for (const file of ['dsh/index.mjs', 'dsh/client.js', 'bin/dosi', 'hooks/model-state.py', 'hooks/model-upgrade.py', 'hooks/move-project.py', 'DOSI_MIN_VERSION']) {
      assert.ok(existsSync(join(installed, file)), file)
    }
  })
  // A project with no model: the plugin loads and stays out of the way.
  let r = run(other, [bash('command -v dosi; dosi --version'), bash('echo hello > note.txt; cat note.txt'),
    ['skill', { name: 'dosi-query' }]])
  const first = JSON.parse(readFileSync(log, 'utf8').split('\n').find(line => JSON.parse(line).tools.length))
  await check('every skill is offered', () => {
    const text = JSON.stringify(first.messages)
    for (const skill of ['dosi-connect', 'dosi-modeling', 'dosi-query', 'dosi-attribution', 'dosi-view', 'dosi-upgrade', 'dosi-decision',
      'dosi-ontology', 'datus-monitor', 'datus-semantichub', 'datus-artifacts']) assert.ok(text.includes(`\`${skill}\``), skill)
  })
  await check('dosi on PATH is the plugin\'s and runs', () => {
    assert.match(r[0].text, /dsh-plugin-dosi\/bin\/dosi/)
    assert.match(r[0].text, /dosi \d+\.\d+\.\d+/)
  })
  await check('an unrelated command is left alone', () => assert.ok(r[1].ok && r[1].text.includes('hello') && !/dosi/i.test(r[1].text), r[1].text))
  await check('a skill loads, with its folder', () => assert.ok(r[2].ok && /dosi-query/.test(r[2].text) && /dosi skill show dosi-query/.test(r[2].text), r[2].text.slice(0, 300)))

  // A project with an old-format model.
  const model = join(project, 'subject/semantic_models/local/shop.yml')
  writeFileSync(model, historical)
  const broken = 'version: 0.3.0.dev0\nname: shop\ndatasets:\n  - name: orders\n    source: orders\n    fields:\n      - name: amount\n        expression: {dialects: [{dialect: ANSI_SQL, expression: amount}]}\nmetrics:\n  - name: revenue\n    expression: {dialects: [{dialect: ANSI_SQL, expression: \'SUM(orders.missing)\'}]}\n'
  r = run(project, [
    ['read', { file_path: 'subject/semantic_models/local/shop.yml' }],
    ['write', { file_path: 'subject/semantic_models/local/shop.yml', content: broken }],
    bash('ls subject'),
    bash('ls subject'),
    ['edit', { file_path: 'subject/semantic_models/local/shop.yml', old_string: 'orders.missing', new_string: 'orders.amount' }],
    bash('dosi list metrics --format json'),
    bash("f=subject/semantic_models/local/shop.yml; sed -i.tmp 's/orders.amount/orders.gone/' $f && rm $f.tmp"),
    // DSH refuses to edit a file a command changed since it was read.
    ['read', { file_path: 'subject/semantic_models/local/shop.yml' }],
    // On by default from DSH 0.2.3 on; before that, the plain edit tool.
    first.tools.includes('apply_patch') ? ['apply_patch', { input: "*** Begin Patch\n*** Update File: subject/semantic_models/local/shop.yml\n@@\n-    expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.gone)'}]}\n+    expression: {dialects: [{dialect: ANSI_SQL, expression: 'SUM(orders.amount)'}]}\n*** End Patch" }]
      : ['edit', { file_path: 'subject/semantic_models/local/shop.yml', old_string: 'orders.gone', new_string: 'orders.amount' }],
    bash('dosi validate --format json'),
  ])
  await check('an old model is read as it is', () => assert.ok(r[0].ok && r[0].text.includes('0.2.0.dev0'), r[0].text))
  await check('a broken write is reported with the write', () => assert.match(r[1].text, /missing/))
  await check('and not again after the calls that follow', () => {
    for (const i of [2, 3]) assert.doesNotMatch(r[i].text, /missing/)
  })
  await check('a fix is accepted quietly', () => assert.ok(r[4].ok && !/validate failed/.test(r[4].text), r[4].text))
  await check('dosi reads the project\'s model', () => assert.ok(r[5].ok && r[5].text.includes('revenue'), r[5].text))
  await check('an edit made by a shell command is checked', () => assert.match(r[6].text, /gone/))
  await check(`${first.tools.includes('apply_patch') ? 'apply_patch' : 'edit'} repairs it`, () => assert.ok(r[8].ok && !/validate failed/.test(r[8].text), r[8].text))
  await check('the model is valid at the end', () => assert.ok(r[9].ok && /"valid": true/.test(r[9].text), r[9].text))
} finally {
  finish()
}
