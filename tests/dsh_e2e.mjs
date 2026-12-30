import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { lab } from './dsh_lab.mjs'

const { dir, env, dsh, installed, check, finish } = lab('headless')
const project = join(dir, 'first')
const second = join(dir, 'second')
for (const folder of [project, second]) mkdirSync(folder)
const prefix = 'mcp__dosi__'
function run(cwd, steps) {
  writeFileSync(env.DOSI_E2E_STEPS, JSON.stringify(steps.map(([name, args]) => ({ name, arguments: args }))))
  const { stdout } = dsh(['headless', '--json', 'go'], cwd)
  const events = stdout
    .split('\n')
    .filter(l => l.startsWith('{'))
    .map(l => JSON.parse(l))
  const results = events
    .filter(e => e.type === 'tool_result')
    .map(e => ({
      ok: e.status !== 'error',
      text: typeof e.result === 'string' ? e.result : JSON.stringify(e.result),
    }))
  assert.equal(results.length, steps.length, stdout.slice(-2000))
  return results
}
try {
  await check('packed plugin contains setup and Studio guides', () => {
    for (const path of [
      'dsh/transport.mjs',
      'bin/dosi-setup',
      'skills/dosi-setup/SKILL.md',
      'skills/datus-semantichub/SKILL.md',
    ])
      assert.ok(existsSync(join(installed, path)), path)
    assert.deepEqual(
      readdirSync(join(installed, 'skills')).filter(n => n.startsWith('dosi-')),
      ['dosi-setup'],
    )
    for (const name of ['datus-artifacts', 'datus-monitor', 'datus-semantichub']) {
      assert.ok(existsSync(join(installed, 'skills', name, 'SKILL.md')))
    }
  })
  await check('native guide loading, empty workspace and catalog', () => {
    const guides = ['dosi-query', 'dosi-connect', 'dosi-attribution', 'dosi-modeling', 'dosi-ontology', 'dosi-decision']
    const result = run(project, [...guides.map(name => ['skill', { name }]), [prefix + 'list_models', {}]])
    assert.match(result[0].text, /query_metrics/)
    assert.match(result[1].text, /Local data connections/)
    for (const [i, name] of guides.entries()) {
      assert.ok(result[i].ok && result[i].text.length > 100, name)
    }
    const first = JSON.parse(
      readFileSync(env.DOSI_E2E_LOG, 'utf8')
        .split('\n')
        .find(line => line && JSON.parse(line).tools.length),
    )
    assert.ok(first.tools.includes(prefix + 'run_decision'))
    assert.ok(!first.tools.includes(prefix + 'compile_metrics'))
  })
  await check('each session selects its actual project and connection', () => {
    for (const [path, num] of [
      [project, 217],
      [second, 403],
    ]) {
      const target = join(path, 'subject/semantic_models/local')
      mkdirSync(target, { recursive: true })
      writeFileSync(
        join(target, 'model.yml'),
        'version: 0.3.0.dev0\nname: sample' +
          num +
          '\ndatasets:\n  - name: samples\n    source: main.samples\n    primary_key: [amount]\n    fields:\n      - {name: amount, expression: {sql: amount}}\nmetrics:\n  - {name: total, expression: {sql: SUM(samples.amount)}}\n',
      )
      const db = join(path, 'local.duckdb')
      execFileSync(process.env.DUCKDB || 'duckdb', [db, '-c', 'create table samples as select ' + num + ' as amount'])
      writeFileSync(join(path, 'dosi-connections.yaml'), 'datasources:\n  local: {type: duckdb, uri: ' + db + '}\n')
      const r = run(path, [[prefix + 'query_metrics', { metrics: ['total'] }]])
      assert.ok(r[0].ok && r[0].text.includes(String(num)), r[0].text)
    }
  })
  await check('parallel project clients, disposal, connection command and one-time approval', async () => {
    // Test the installed DSH adapter against real servers. Only the host's
    // registration callbacks and approval decision are supplied by this test.
    const { apply } = await import(pathToFileURL(join(installed, 'dsh/index.mjs')).href)
    const command = new Map(),
      tools = new Map(),
      event = new Map(),
      cleanup = []
    const previousPath = process.env.PATH
    const one = { session: { id: 'one' }, cwd: project },
      two = { session: { id: 'two' }, cwd: second }
    let approvals = 0
    const ctx = {
      workingDirectory: { ensure: agent => agent.cwd },
      skills: { register: skill => assert.ok(existsSync(skill.resourceBase.path)) },
      tools: { register: tool => tools.set(tool.name, tool) },
      get: key =>
        key === 'approval'
          ? {
              request: () => {
                approvals++
                return approvals === 2 ? 'allowed-once' : 'rejected'
              },
            }
          : undefined,
      on: (name, listener) => event.set(name, listener),
      effect: cb => cleanup.push(cb()),
      inject: ([name], cb) => {
        if (name === 'commands') cb({ commands: { register: c => command.set(c.name, c) } })
      },
    }
    try {
      await apply(ctx)
      const call = (agent, name, args) =>
        tools.get(prefix + name).execute(args, { agent, callId: 'test', signal: new AbortController().signal })
      const read = agent => call(agent, 'query_metrics', { metrics: ['total'] })
      const [a, b] = await Promise.all([read(one), read(two)])
      assert.match(a, /217/)
      assert.match(b, /403/)
      assert.equal(approvals, 0)
      const connect = rawInput => command.get('dosi-connect').handler({ agent: one, rawInput })
      const file = join(project, 'dosi-connections.yaml')
      const before = readFileSync(file, 'utf8')
      const marker = 'dosi-test-local-only'
      writeFileSync(join(project, '.env'),
        'CUBEJS_DB_TYPE=postgres\nCUBEJS_DB_HOST=localhost\nCUBEJS_DB_USER=test\n' +
          'CUBEJS_DB_NAME=test\nCUBEJS_DB_PASS=' + marker + '\n')
      assert.equal(command.get('dosi-connect').recordInput, false)
      const discovery = await connect('discover')
      assert.ok(JSON.parse(discovery.text).imports.sources.some(source => source.kind === 'cube'))
      assert.ok(!discovery.text.includes(marker))
      const missing = await connect('test {"name":"test","settings":{"type":"postgres","password_env":"DOSI_TEST_MISSING"}}')
      assert.deepEqual(JSON.parse(missing.text), { tested: false, saved: false, missing_env: ['DOSI_TEST_MISSING'] })
      assert.match((await connect('list')).text, /local/)
      assert.deepEqual(JSON.parse((await connect('test {"name":"local"}')).text), { tested: true, saved: false })
      assert.equal((await connect('save {"name":"local"}')).kind, 'error')
      const failed = await connect('save {"name":"local","settings":{"type":"duckdb","uri":"missing.duckdb"},"confirm":true}')
      assert.equal(JSON.parse(failed.text).saved, false)
      assert.equal(readFileSync(file, 'utf8'), before)
      const rules = join(project, 'decisions/check')
      mkdirSync(rules, { recursive: true })
      const rule = join(rules, 'definition.decision')
      const checkEdit = async () => {
        const result = await event.get('tools/post-execute')(
          { name: 'edit', agent: one, arguments: { path: rule } },
          { content: [{ type: 'text', text: 'saved' }] },
          async () => ({ kind: 'accept' }),
        )
        assert.equal(result.content[0].text, 'saved')
        return JSON.parse(result.content[1].text)
      }
      writeFileSync(rule, 'decision check for samples\n  if samples.missing > 0 then PASS\n  else FAIL\n')
      const broken = await checkEdit()
      assert.equal(broken.project_validation.valid, false)
      assert.equal(broken.project_validation.models_valid, true)
      assert.ok(broken.diagnostics.some(d => d.severity === 'error'))
      writeFileSync(
        rule,
        'decision check for samples\n  if samples.amount >= 80 then PASS\n  else FAIL\n',
      )
      const restored = await checkEdit()
      assert.deepEqual(restored.project_validation, { valid: true, models_valid: true, validated_decisions: ['check'] })
      assert.deepEqual(restored.diagnostics, [])
      const run = () => call(one, 'run_decision', { name: 'check', as_of: '2024-06-01', production: true })
      await assert.rejects(run, /requires approval/)
      assert.equal(approvals, 1)
      assert.ok(!existsSync(join(project, '.dosi')))
      await run()
      const records = () =>
        readdirSync(join(project, '.dosi'), { recursive: true }).filter(file => file.endsWith('subjects.jsonl'))
      assert.equal(records().length, 1)
      await assert.rejects(run, /requires approval/)
      event.get('session/disposed')(one.session)
      assert.match(await read(two), /403/)
      assert.match(await read(one), /217/)
      assert.equal(approvals, 3)
      assert.equal(records().length, 1)
    } finally {
      await Promise.all(cleanup.map(fn => fn()))
      process.env.PATH = previousPath
    }
  })
} finally {
  finish()
}
