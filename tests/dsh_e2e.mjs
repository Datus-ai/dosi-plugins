// The plugin in a real DeepSeek Harness: installed from this checkout with
// `dsh plugin add`, loaded, and driven through the headless profile by a
// scripted model (no key, no tokens).
//
//   DSH_DIR           a folder where `npm install @deepseek-ai/dsh@<version>` ran
//   DOSI_DEV_BIN_DIR  a folder with the dosi binary to run
//   DSH_NODE          the node to run dsh with (default: this one)
//
// PATH is reduced to the tools needed, so no other dosi plugin takes part.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const { DSH_DIR, DOSI_DEV_BIN_DIR, DSH_NODE = process.execPath } = process.env
assert.ok(DSH_DIR && DOSI_DEV_BIN_DIR, 'set DSH_DIR and DOSI_DEV_BIN_DIR')
const packages = join(resolve(DSH_DIR), 'node_modules')
const manifest = JSON.parse(readFileSync(join(packages, '@deepseek-ai/dsh/package.json'), 'utf8'))
const bin = join(packages, '@deepseek-ai/dsh', typeof manifest.bin === 'string' ? manifest.bin : manifest.bin.dsh)

const T = mkdtempSync(join(tmpdir(), 'dosi-dsh-e2e-'))
const project = join(T, 'project')
const other = join(T, 'other')
const tools = join(T, 'tools')
for (const dir of [join(project, 'dosi'), other, tools, join(T, 'home')]) mkdirSync(dir, { recursive: true })
symlinkSync(resolve(DSH_NODE), join(tools, 'node'))
const pnpm = execFileSync('sh', ['-c', 'command -v pnpm'], { encoding: 'utf8' }).trim()
symlinkSync(pnpm, join(tools, 'pnpm'))

const log = join(T, 'requests.jsonl')
const env = {
  HOME: join(T, 'home'), PATH: `${tools}:/usr/bin:/bin`, LANG: 'C.UTF-8', TMPDIR: T,
  DOSI_DEV_BIN_DIR: resolve(DOSI_DEV_BIN_DIR), DOSI_MODEL_STATE_DIR: join(T, 'state'), DOSI_NO_TELEMETRY: '1',
  DOSI_E2E_LLM: pathToFileURL(join(packages, '@deepseek-ai/dsh-llm/lib/index.js')).href,
  DOSI_E2E_STEPS: join(T, 'steps.json'), DOSI_E2E_LOG: log,
}
function dsh(args, cwd = T) {
  const r = spawnSync(resolve(DSH_NODE), [bin, ...args], { cwd, env, encoding: 'utf8', timeout: 150_000, maxBuffer: 64 << 20 })
  assert.equal(r.status, 0, `dsh ${args.join(' ')}: ${r.error ?? ''}\n${r.stdout}\n${r.stderr}`)
  return r
}
/** Run one headless task that makes these calls; their results, in order. */
function run(cwd, steps) {
  writeFileSync(env.DOSI_E2E_STEPS, JSON.stringify(steps.map(([name, args]) => ({ name, arguments: args }))))
  rmSync(log, { force: true })
  const { stdout } = dsh(['headless', '--patch', join(T, 'patch.yml'), '--json', 'go'], cwd)
  const events = stdout.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line))
  const results = events.filter(e => e.type === 'tool_result').map(e => ({
    ok: e.status !== 'error', text: typeof e.result === 'string' ? e.result : JSON.stringify(e.result) }))
  assert.equal(results.length, steps.length, stdout)
  return results
}
let passed = 0
const failures = []
function check(name, test) {
  try { test(); passed++; console.log(`ok   ${name}`) } catch (e) { failures.push(name); console.log(`FAIL ${name}\n${e.message}`) }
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
  // Install what the package's `files` ship, not the checkout.
  execFileSync('npm', ['pack', '--silent', '--pack-destination', T, dirname(here)], { stdio: 'ignore' })
  const version = JSON.parse(readFileSync(join(here, '../package.json'), 'utf8')).version
  dsh(['plugin', '--profile', 'headless', 'add', join(T, `dsh-plugin-dosi-${version}.tgz`)])
  const installed = join(env.HOME, '.dsh/profiles/headless/node_modules/dsh-plugin-dosi')
  check('installs with every file it needs', () => {
    for (const file of ['dsh/index.mjs', 'bin/dosi', 'hooks/model-state.py', 'hooks/model-upgrade.py', 'DOSI_MIN_VERSION']) {
      assert.ok(existsSync(join(installed, file)), file)
    }
  })
  cpSync(join(here, 'dsh_e2e_llm.mjs'), join(T, 'llm.mjs'))
  writeFileSync(join(T, 'patch.yml'), `- insert:
    - id: dosi-e2e-llm
      name: '${join(T, 'llm.mjs')}'
- id: agent-default-model
  config: {provider: dosi-e2e, model: scripted}
`)

  // A project with no model: the plugin loads and stays out of the way.
  let r = run(other, [bash('command -v dosi; dosi --version'), bash('echo hello > note.txt; cat note.txt'),
    ['skill', { name: 'dosi-query' }]])
  const first = JSON.parse(readFileSync(log, 'utf8').split('\n').find(line => JSON.parse(line).tools.length))
  check('every skill is offered', () => {
    const text = JSON.stringify(first.messages)
    for (const skill of ['dosi-connect', 'dosi-model', 'dosi-query', 'dosi-view', 'dosi-upgrade', 'dosi-decision',
      'dosi-ontology', 'datus-monitor', 'datus-semantichub', 'datus-artifacts']) assert.ok(text.includes(`\`${skill}\``), skill)
  })
  check('dosi on PATH is the plugin\'s and runs', () => {
    assert.match(r[0].text, /dsh-plugin-dosi\/bin\/dosi/)
    assert.match(r[0].text, /dosi \d+\.\d+\.\d+/)
  })
  check('an unrelated command is left alone', () => assert.ok(r[1].ok && r[1].text.includes('hello') && !/dosi/i.test(r[1].text), r[1].text))
  check('a skill loads, with its folder', () => assert.ok(r[2].ok && /dosi-query/.test(r[2].text) && r[2].text.length > 1000, r[2].text.slice(0, 300)))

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
  check('an old model is upgraded before it is read', () => assert.ok(r[0].ok && r[0].text.includes('0.3.0.dev0'), r[0].text))
  check('connection configs and .env stay closed', () => {
    for (const i of [1, 2, 3]) assert.ok(!r[i].ok && /^(Error: )?Blocked: /.test(r[i].text), r[i].text)
    assert.ok(!readFileSync(log, 'utf8').includes('hunter2'))
  })
  check('a broken write is reported with the write', () => assert.match(r[4].text, /missing/))
  check('known errors are repeated once, not on every call', () => {
    assert.match(r[5].text, /missing/)
    assert.doesNotMatch(r[6].text, /missing/)
  })
  check('a fix is accepted quietly', () => assert.ok(r[7].ok && !/validate failed/.test(r[7].text), r[7].text))
  check('dosi reads the project\'s model', () => assert.ok(r[8].ok && r[8].text.includes('revenue'), r[8].text))
  check('an edit made by a shell command is checked', () => assert.match(r[9].text, /gone/))
  check(`${first.tools.includes('apply_patch') ? 'apply_patch' : 'edit'} repairs it`, () => assert.ok(r[11].ok && !/validate failed/.test(r[11].text), r[11].text))
  check('the model is valid at the end', () => assert.ok(r[12].ok && /"compile_errors": \[\]/.test(r[12].text), r[12].text))
} finally {
  rmSync(T, { recursive: true, force: true })
}
console.log(`dsh ${manifest.version}: ${passed} passed, ${failures.length} failed`)
process.exitCode = failures.length ? 1 : 0
