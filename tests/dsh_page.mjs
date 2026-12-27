// The Dosi page in a real DeepSeek Harness web UI, driven in a browser. See
// dsh_lab.mjs for what it needs, and also:
//
//   PLAYWRIGHT_DIR  a folder where `npm install playwright-core` ran
//   CHROME          a Chromium to run
//   DUCKDB          optional: the DuckDB command line (default: duckdb)
//   SHOTS           optional: a folder for screenshots
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'

import { lab } from './dsh_lab.mjs'
import { fakeStudio } from './fake_studio.mjs'

const { PLAYWRIGHT_DIR, CHROME, SHOTS } = process.env
assert.ok(PLAYWRIGHT_DIR && CHROME, 'set PLAYWRIGHT_DIR and CHROME')
const { chromium } = createRequire(`${resolve(PLAYWRIGHT_DIR)}/`)('playwright-core')

const sql = expression => `{dialects: [{dialect: ANSI_SQL, expression: "${expression}"}]}`
const field = (name, expression = name) => `      - name: ${name}\n        expression: ${sql(expression)}\n`
const metric = (name, expression, description) => `  - name: ${name}\n    description: ${description}\n    expression: ${sql(expression)}\n`
const model = `version: 0.3.0.dev0
name: shop
datasets:
  - name: orders
    source: main.orders
    fields:
${field('id')}${field('status')}${field('customer_id')}${field('net_amount', 'amount - discount')}  - name: customers
    source: main.customers
    primary_key: [id]
    fields:
${field('id')}${field('region')}relationships:
  - name: orders_to_customers
    from: orders
    to: customers
    from_columns: [customer_id]
    to_columns: [id]
metrics:
${metric('revenue', 'SUM(orders.net_amount)', 'Money received, after discounts')}${metric('order_count', 'COUNT(orders.id)', 'Number of orders')}${metric('avg_order_value', 'SUM(orders.net_amount) / COUNT(orders.id)', 'Average money received per order')}    nonportable_extensions:
      - vendor_name: DATUS
        data: {"v": "1.4", "derive": {"type": "compose", "expr": "revenue / order_count"}}
${metric('customer_count', 'COUNT(customers.id)', 'Number of customers')}`
const historical = `version: 0.2.0.dev0
semantic_model:
  - name: hub
    datasets:
      - name: visits
        source: main.visits
        fields:
          - name: id
            expression: ${sql('id')}
    metrics:
      - name: visit_count
        expression: ${sql('COUNT(visits.id)')}
`
const ontology = `version: 0.3.0.dev0
name: Shop
ontology:
  - concept: Region
    type: ValueType
    extends: [String]
    requires: ["Region == 'north' OR Region == 'south'"]
  - concept: Customer
    type: EntityType
    identify_by: [id]
    relationships:
      - {name: id, roles: [{concept: Integer}], multiplicity: OneToOne, verbalizes: ['{Customer} is identified by {Integer}']}
      - {name: region, roles: [{concept: Region}], multiplicity: ManyToOne, verbalizes: ['{Customer} lives in {Region}']}
  - concept: Order
    type: EntityType
    identify_by: [id]
    relationships:
      - {name: id, roles: [{concept: Integer}], multiplicity: OneToOne, verbalizes: ['{Order} is identified by {Integer}']}
      - {name: placed_by, roles: [{concept: Customer}], multiplicity: ManyToOne, verbalizes: ['{Order} is placed by {Customer}']}
`
const customer = 'referent_mappings: [{relationship: id, expression: customers.id}]'
const order = 'referent_mappings: [{relationship: id, expression: orders.id}]'
const mapping = `version: 0.3.0.dev0
name: shop_mapping
ontology_ref: {name: Shop, iri: ./ontology.yaml}
semantic_model_ref: {name: shop, iri: ../semantic_models/local/shop.yml}
concept_mappings:
  - concept: Customer
    object_mappings: [{${customer}}]
    link_mappings:
      - object_mapping: {${customer}}
        children: [{object_mapping: {concept: Region, expression: customers.region}, relationship: region}]
  - concept: Order
    object_mappings: [{${order}}]
    link_mappings:
      - object_mapping: {${order}}
        children: [{object_mapping: {referent_mappings: [{relationship: id, expression: orders.customer_id}]}, relationship: placed_by}]
`
// Importing it leaves a file behind: the page must never do that.
const program = `import os
open(os.path.join(os.path.dirname(__file__), "ran"), "w").close()
from dosi_decision import function

@function(returns="number")
def score(value):
    return value
`
const decision = `ontology Shop
use python "score.py"
# Who gets a call this week.
decision call_list for Customer where Customer.region = 'north'
  param floor = 100 range 50..500

  let spent = revenue()
  let points = score(spent)

  if spent is null then SKIP
  elif points < floor then
    if order_count() > 1 then CALL(reason: "loyal") else WATCH
  else FINE

  expect CALL.share <= 0.2
`

// The decisions' project: its rows are in the model, over an empty database.
const inline = (rows, columns) => `"SELECT * FROM (VALUES ${rows}) AS t(${columns})"`
const calls = model
  .replace('source: main.orders', `source: ${inline('(1, 1, 60, 0), (2, 1, 90, 0), (3, 2, 80, 0), (4, 3, 400, 10)', 'id, customer_id, amount, discount')}`)
  .replace('source: main.customers', `source: ${inline("(1, 'north'), (2, 'north'), (3, 'north'), (4, 'north'), (5, 'south')", 'id, region')}`)
  .replace('name: orders\n', 'name: orders\n    primary_key: [id]\n')
  .replace(field('status'), '')

const { dir, env, node, bin, check, finish } = lab('web')
const project = join(dir, 'shop')
for (const name of ['shop', 'warehouse']) mkdirSync(join(project, 'subject/semantic_models', name), { recursive: true })
mkdirSync(join(dir, 'empty'))
const main = join(project, 'subject/semantic_models/shop/shop.yml')
const hub = join(project, 'subject/semantic_models/warehouse/traffic.yml')
writeFileSync(main, model)
writeFileSync(hub, historical)
writeFileSync(join(project, 'dosi-connections.yaml'), `datasources:
  shop:
    type: duckdb
    uri: duckdb:///shop.duckdb
    default: true
  warehouse:
    type: postgres
    host: db.internal.example
    username: reader
    password: \${WAREHOUSE_PASSWORD}
`)

const studio = await fakeStudio(dir)
Object.assign(env, { NODE_EXTRA_CA_CERTS: studio.cert, SSL_CERT_FILE: studio.cert })
// Started over SSH, DSH picks a folder in its own page; on a Mac's desktop it
// would open the system's dialog, which a browser test cannot reach.
env.SSH_TTY = 'none'

const port = await new Promise(done => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => done(port))
  })
})
let web
/** Start DSH; the address it prints, which signs a browser in. */
async function start() {
  web = spawn(node, [bin, '--profile', 'web', '--no-open', '--port', String(port)], { cwd: project, env, detached: true })
  let output = ''
  web.stdout.on('data', text => { output += text })
  web.stderr.on('data', text => { output += text })
  for (let i = 0; i < 90 && !/http:\S+/.test(output) && web.exitCode === null; i++) await new Promise(done => setTimeout(done, 1000))
  const address = output.match(/http:\S+/)?.[0]
  assert.ok(address, output)
  return address
}
async function stop() {
  if (!web || web.exitCode !== null) return
  const closed = new Promise(done => web.on('close', done))
  process.kill(-web.pid, 'SIGTERM')
  await Promise.race([closed, new Promise(done => setTimeout(done, 5000))])
  try { process.kill(-web.pid, 'SIGKILL') } catch { /* it ended */ }
}
let browser
try {
  let url = await start()

  browser = await chromium.launch({ executablePath: CHROME })
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US', ignoreHTTPSErrors: true })).newPage()
  page.setDefaultTimeout(20_000)
  const problems = []
  page.on('pageerror', error => problems.push(error.message))
  page.on('console', message => { if (message.type() === 'error') problems.push(message.text()) })
  const bodies = []
  page.on('response', async response => { if (response.url().includes('dosi.page')) bodies.push(await response.text().catch(() => '')) })
  const shot = name => SHOTS && page.screenshot({ path: join(SHOTS, `${name}.png`) })
  const dosi = page.locator('.dosi-page:visible')
  const seen = text => dosi.getByText(text, { exact: false }).first().waitFor()
  const row = name => dosi.locator('.dosi-row', { has: page.locator('b', { hasText: new RegExp(`^${name}$`) }) })

  /** A session in this folder with one turn, and its Dosi page open. */
  async function open(folder) {
    await page.goto(url)
    const notice = page.getByRole('button', { name: 'Continue' })
    await notice.click({ timeout: 8000 }).catch(() => {})
    await page.getByRole('button', { name: 'New session' }).last().click()
    await page.getByRole('button', { name: 'Choose workspace' }).or(page.getByRole('button', { name: 'shop', exact: true }).last()).first().click()
    const edit = page.getByRole('button', { name: 'Edit path' })
    if (!await edit.waitFor({ timeout: 1500 }).then(() => true, () => false)) await page.getByText(/(Choose|Add|Open).*(workspace|folder)/i).last().click({ timeout: 3000 }).catch(() => {})
    await edit.click()
    await page.keyboard.press('ControlOrMeta+A')
    await page.keyboard.type(folder)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: 'Open', exact: true }).click()
    // The composer belongs to the new session only once it names the folder.
    await page.getByRole('button', { name: folder.split('/').at(-1), exact: true }).last().waitFor()
    await page.waitForTimeout(1000)
    await page.locator('[contenteditable=true]').first().click()
    await page.keyboard.type('go')
    await page.keyboard.press('Enter')
    await page.getByText('done', { exact: true }).last().waitFor()
    await page.getByRole('button', { name: 'Open right sidebar' }).click()
    await page.getByText('Dosi', { exact: true }).last().click()
    await dosi.waitFor()
  }

  await open(project)
  await check('the page opens and lists the metrics', async () => {
    await row('avg_order_value').waitFor()
    assert.match(await dosi.innerText(), /No errors[\s\S]*Metrics 4[\s\S]*Datasets 2/)
    await shot('metrics')
  })
  await check('connections: configured, and what is missing', () => seen('Not set: WAREHOUSE_PASSWORD'))
  await check('a metric shows its definition and where it comes from', async () => {
    await row('avg_order_value').click()
    await seen('revenue / order_count')
    assert.match((await dosi.locator('.dosi-tree').first().innerText()).replaceAll('\n', ' '), /revenue metric orders dataset main\.orders table/)
    await shot('lineage')
  })
  await check('a link in the lineage leads to the dataset', async () => {
    await dosi.locator('.dosi-tree .dosi-link', { hasText: 'orders' }).first().click()
    await seen('amount - discount')
    await shot('dataset')
  })
  await check('search looks in names and descriptions', async () => {
    await dosi.getByRole('tab', { name: /Metrics/ }).click()
    await dosi.getByRole('searchbox').fill('money per order')
    assert.equal(await dosi.locator('.dosi-row').count(), 1)
    await dosi.getByRole('searchbox').fill('')
  })
  await check('in Chinese and in the dark', async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN', colorScheme: 'dark' })
    const zh = await context.newPage()
    await zh.goto(url)
    await zh.goto(page.url())
    const panel = zh.locator('.dosi-page:visible')
    await panel.or(zh.getByRole('button', { name: '打开右侧边栏' })).first().waitFor()
    if (!await panel.isVisible()) {
      await zh.getByRole('button', { name: '打开右侧边栏' }).click()
      await zh.getByText('Dosi', { exact: true }).last().click()
    }
    await panel.getByRole('tab', { name: '指标 4' }).waitFor()
    await panel.locator('.dosi-row', { hasText: 'avg_order_value' }).click()
    if (SHOTS) await zh.screenshot({ path: join(SHOTS, 'zh.png') })
    await context.close()
  })
  await check('an edit that breaks the model shows by itself', async () => {
    writeFileSync(main, model.replace('SUM(orders.net_amount)"', 'SUM(orders.missing)"'))
    await seen('has no field "missing"')
    await row('order_count').waitFor()
    await shot('errors')
  })
  await check('a file that is not a model is an error, with its own path', async () => {
    writeFileSync(main, 'nonsense: 1\n')
    await seen('subject/semantic_models/shop/shop.yml: unknown field')
  })
  await check('and the repair shows too', async () => {
    writeFileSync(main, model)
    await seen('No errors')
  })
  await check('a model of another data source, in an older format, is shown and left as it is', async () => {
    await dosi.getByRole('combobox').selectOption('subject/semantic_models/warehouse/traffic.yml')
    await row('visit_count').waitFor()
    assert.equal(readFileSync(hub, 'utf8'), historical)
    assert.equal(readFileSync(main, 'utf8'), model)
  })
  await check('nothing changed, nothing sent; no address, user or password ever', async () => {
    await page.waitForTimeout(6000)
    assert.match(bodies.at(-1), /^\{"signature":"[0-9a-f]+"\}$/)
    assert.doesNotMatch(bodies.join(''), /db\.internal|reader|shop\.duckdb/)
  })
  await check('no other sign-in, no page', async () => {
    const response = await fetch(new URL('/api/dosi.page?session=x', url))
    assert.ok([401, 403].includes(response.status), String(response.status))
  })
  const shop = join(dir, 'calls')
  const ran = () => existsSync(join(shop, 'decisions/call_list/ran'))
  await check('decisions and concepts have tabs only once the project has them', async () => {
    for (const name of ['subject/semantic_models/local', 'subject/ontology']) mkdirSync(join(shop, name), { recursive: true })
    writeFileSync(join(shop, 'subject/semantic_models/local/shop.yml'), calls)
    spawnSync(process.env.DUCKDB ?? 'duckdb', [join(shop, 'calls.duckdb'), 'select 1'])
    writeFileSync(join(shop, 'dosi-connections.yaml'), 'datasources:\n  local: {type: duckdb, uri: "duckdb:///calls.duckdb", default: true}\n')
    await open(shop)
    await row('revenue').waitFor()
    assert.equal(await dosi.getByRole('tab').count(), 2)
    writeFileSync(join(shop, 'subject/ontology/ontology.yaml'), ontology)
    writeFileSync(join(shop, 'subject/ontology/mapping.yaml'), mapping)
    for (const name of ['call_list', 'broken', 'lost']) mkdirSync(join(shop, 'decisions', name), { recursive: true })
    writeFileSync(join(shop, 'decisions/call_list/score.py'), program)
    writeFileSync(join(shop, 'decisions/call_list/definition.decision'), decision)
    await dosi.getByRole('tab', { name: 'Decisions 1' }).click()
    await dosi.getByRole('tab', { name: 'Concepts 2' }).waitFor()
    await seen('Never run')
    await seen('No errors')
  })
  const flow = async () => (await dosi.locator('.dosi-flow').first().innerText()).replace(/\s+/g, ' ')
  await check('a decision shows its tree, and its Python does not run', async () => {
    await row('call_list').click()
    assert.equal(await flow(), "spent is null yes SKIP no points < floor floor = 100 yes order_count() > 1 yes CALL reason: 'loyal' no WATCH no FINE")
    assert.ok(!ran())
  })
  const attempt = dosi.getByRole('button', { name: 'Try', exact: true })
  const floor = dosi.locator('.dosi-try label', { hasText: 'floor' }).locator('input')
  await check('its Python runs only once allowed', async () => {
    assert.ok(await attempt.isDisabled())
    await dosi.getByRole('checkbox').check()
    assert.ok(!ran())
  })
  await check('trying another value: the new counts on the tree, and the change', async () => {
    await floor.fill('200')
    await attempt.click()
    await seen('With your values: 4 decided')
    assert.equal(await flow(), "spent is null yes SKIP 1 · 25% no points < floor floor = 200 yes order_count() > 1 yes CALL 1 · 25% +1 reason: 'loyal' no WATCH 1 · 25% no FINE 1 · 25% −1")
    await seen('floor = 200')
    await shot('decision-tried')
  })
  await check('it leaves nothing in the project', () => assert.ok(!existsSync(join(shop, '.dosi'))))
  await check('a value out of range is refused in words', async () => {
    await floor.fill('9000')
    await attempt.click()
    await seen('outside its range 50..500')
    await dosi.getByRole('button', { name: 'Reset' }).click()
    assert.equal(await floor.inputValue(), '100')
  })
  await check('it runs on the connection of the model, and on another only when the user chooses it', async () => {
    const connections = join(shop, 'dosi-connections.yaml')
    const local = readFileSync(connections, 'utf8')
    const other = '  crm: {type: duckdb, uri: "duckdb:///crm.duckdb", default: true}\n'
    const connection = dosi.locator('.dosi-try label', { has: page.getByText('Connection', { exact: true }) }).locator('select')
    spawnSync(process.env.DUCKDB ?? 'duckdb', [join(shop, 'crm.duckdb'), 'select 1'])
    writeFileSync(connections, local.replace(', default: true', '') + other)
    await connection.waitFor()
    // As on a page opened with both.
    await row('call_list').click()
    await connection.waitFor({ state: 'detached' })
    await row('call_list').click()
    assert.equal(await connection.inputValue(), 'local')
    await dosi.getByRole('checkbox').check()
    writeFileSync(connections, `datasources:\n${other}`)
    await connection.locator('option', { hasText: 'Choose one' }).waitFor({ state: 'attached' })
    assert.equal(await connection.inputValue(), '')
    await attempt.click()
    assert.equal(await connection.evaluate(select => select.validity.valueMissing), true)
    await connection.selectOption('crm')
    await attempt.click()
    await seen('With your values: 4 decided')
    writeFileSync(connections, local)
    await connection.waitFor({ state: 'detached' })
    await dosi.getByRole('button', { name: 'Reset' }).waitFor({ state: 'detached' })
  })
  await check('a new run shows by itself: outcomes in the order of the rule, and what it missed', async () => {
    const run = (day, ...rest) => {
      const { status, stderr } = spawnSync(join(env.DOSI_DEV_BIN_DIR, 'dosi'), ['decision', '--decisions', 'decisions', '--model', 'subject/semantic_models', 'run', 'call_list', '--as-of', day, '--connection', 'local', '--production', '--label', 'v1', '--allow-program', ...rest],
      { cwd: shop, env, encoding: 'utf8' })
      assert.equal(status, 0, stderr)
    }
    writeFileSync(join(shop, 'decisions/call_list/definition.decision'), decision.replace('= 100 range', '= 60 range'))
    run('2026-11-30')
    writeFileSync(join(shop, 'decisions/call_list/definition.decision'), decision.replace('= 100 range', '= 200 range'))
    run('2026-12-07')
    await seen('Production runs (2)')
    assert.match((await row('call_list').innerText()).replace(/\s+/g, ' '), /2026-12-07 SKIP 1 ?CALL 1 ?WATCH 1 ?FINE 1/)
    await seen('With the 4 decided on 2026-12-07')
    await seen('Not met in the latest run')
    await seen('earlier rule')
    await shot('decision')
  })
  await check('trying with the values of a run asks the warehouse nothing', async () => {
    renameSync(join(shop, 'calls.duckdb'), join(shop, 'away.duckdb'))
    await dosi.getByRole('checkbox').check()
    await floor.fill('100')
    await attempt.click()
    await seen('With your values: 4 decided')
    assert.match(await flow(), /CALL 0 · 0% −1/)
    renameSync(join(shop, 'away.duckdb'), join(shop, 'calls.duckdb'))
  })
  await check('from the decision to its concept, to a metric, and back', async () => {
    await dosi.getByRole('button', { name: 'Customer', exact: true }).click()
    await seen('Order is placed by Customer')
    await seen('north, south')
    await shot('concept')
    await dosi.getByRole('button', { name: 'revenue', exact: true }).click()
    await seen('Used by')
    await dosi.getByRole('button', { name: 'call_list', exact: true }).click()
    await dosi.locator('.dosi-flow').first().waitFor()
  })
  await check('decisions and concepts in Chinese and in the dark', async () => {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN', colorScheme: 'dark' })
    const zh = await context.newPage()
    zh.setDefaultTimeout(20_000)
    await zh.goto(url)
    await zh.goto(page.url())
    const panel = zh.locator('.dosi-page:visible')
    await panel.or(zh.getByRole('button', { name: '打开右侧边栏' })).first().waitFor()
    if (!await panel.isVisible()) {
      await zh.getByRole('button', { name: '打开右侧边栏' }).click()
      await zh.getByText('Dosi', { exact: true }).last().click()
    }
    await panel.getByRole('tab', { name: '业务概念 2' }).click()
    await panel.locator('.dosi-row', { has: zh.locator('b', { hasText: /^Customer$/ }) }).click()
    await panel.getByText('判断它的决策').waitFor()
    if (SHOTS) await zh.screenshot({ path: join(SHOTS, 'zh-concept.png') })
    await panel.getByRole('button', { name: 'call_list', exact: true }).click()
    await panel.getByText('正式执行（2 次）').waitFor()
    if (SHOTS) await zh.screenshot({ path: join(SHOTS, 'zh-decision.png') })
    await context.close()
  })
  await check('a decision that cannot be read or run says so, beside the others', async () => {
    writeFileSync(join(shop, 'decisions/broken/definition.decision'), 'decision broken for Customer\n  if then\n')
    writeFileSync(join(shop, 'decisions/lost/definition.decision'), 'ontology Shop\ndecision lost for Customer\n  if gone() > 1 then A\n  else B\n')
    await dosi.getByRole('tab', { name: 'Decisions 3' }).waitFor()
    await row('broken').click()
    await seen('expected an expression')
    await row('lost').click()
    await seen('no metric "gone"')
    await shot('decision-errors')
    assert.equal(readFileSync(join(shop, 'subject/semantic_models/local/shop.yml'), 'utf8'), calls)
  })
  await check('an attempt needs a sign-in and JSON', async () => {
    const response = await fetch(new URL('/api/dosi.try', url), { method: 'POST', body: '{}' })
    assert.ok([401, 403].includes(response.status), String(response.status))
    assert.equal(await page.evaluate(async () => (await fetch('/api/dosi.try', { method: 'POST', body: '{}' })).status), 415)
    problems.length = problems.findLastIndex(text => !/415|400/.test(text)) + 1
  })
  const account = dosi.locator('.dosi-studio')
  const setting = join(env.HOME, '.config/dosi/datus_host')
  const press = name => account.getByRole('button', { name, exact: true }).click()
  const phase = name => dosi.locator(`[data-dosi-studio=${name}]`).waitFor()
  const setAddress = async address => {
    await press('Change address')
    await account.getByRole('textbox', { name: 'Studio address' }).fill(address)
    await press('Save')
  }
  // Refusals are expected here, and the browser logs each.
  const refusals = async work => { await work(); problems.length = problems.findLastIndex(text => !/400/.test(text)) + 1 }
  await check('Studio: the official site, nobody signed in, and nothing registered for it', async () => {
    await account.getByText('studio.datus.ai', { exact: true }).waitFor()
    assert.ok(!existsSync(setting))
  })
  await check('Studio: an address is saved only once a Studio has answered there', () => refusals(async () => {
    await setAddress('http://localhost')
    await account.getByText('not a Studio address').waitFor()
    await account.getByRole('textbox').fill(`https://127.0.0.1:${port}`)
    await press('Save')
    await account.getByText('cannot be reached').waitFor()
    assert.ok(!existsSync(setting))
    await account.getByRole('textbox').fill(`${studio.origin}/mcp`)
    await shot('studio-address')
    await press('Save')
    await account.getByText(new URL(studio.origin).host, { exact: true }).waitFor()
    assert.equal(readFileSync(setting, 'utf8'), studio.origin)
    assert.equal(statSync(setting).mode & 0o777, 0o600)
  }))
  const signsIn = existsSync(join(resolve(process.env.DSH_DIR), 'node_modules/@deepseek-ai/dsh-mcp-account'))
  if (!signsIn) {
    await check('Studio: this DSH cannot sign in, and the page says so', () => account.getByText('needs DeepSeek Harness 0.3').waitFor())
  } else {
    await check('Studio: one that registers no clients says so', () => refusals(async () => {
      studio.registers = false
      await press('Sign in')
      await account.getByText('does not accept sign-ins from DeepSeek Harness yet').waitFor()
      studio.registers = true
    }))
    await check('Studio: a sign-in can be cancelled', async () => {
      studio.answer = 'wait'
      const [tab] = await Promise.all([page.context().waitForEvent('page'), press('Sign in')])
      await tab.getByText('Allow?').waitFor()
      await account.getByRole('link', { name: 'Open the sign-in page' }).waitFor()
      await shot('studio-signing-in')
      await tab.close()
      await press('Cancel')
      await phase('signed_out')
    })
    /** Press a button that opens the sign-in page, and wait for DSH's own page at the end of it. */
    const through = async (button, answer) => {
      studio.answer = answer
      const [tab] = await Promise.all([page.context().waitForEvent('page'), press(button)])
      await tab.getByText(/Authorization (received|was not completed)/).waitFor()
      await tab.close()
    }
    await check('Studio: signing in shows who it is', async () => {
      await through('Sign in', 'approve')
      await account.getByText('Lin Xiao').waitFor()
      await account.getByText('lin@example.com').waitFor()
      await shot('studio-signed-in')
    })
    await check('Studio: refusing another account keeps the one there is', async () => {
      studio.user = 'sam'
      await through('Switch account', 'deny')
      await phase('signed_in')
      await account.getByText('Lin Xiao').waitFor()
    })
    await check('Studio: another account', async () => {
      await through('Switch account', 'approve')
      await account.getByText('Sam Reed').waitFor()
      assert.equal(await account.getByText('Lin Xiao').count(), 0)
    })
    await check('Studio: no token reaches the browser', async () => {
      const text = await page.evaluate(async () => (await fetch('/api/dosi.studio')).text())
      assert.match(text, /Sam Reed/)
      for (const token of studio.tokens.keys()) assert.ok(!text.includes(token))
    })
    await check('Studio: signing out, and nothing is asked of it any more', async () => {
      await press('Sign out')
      await phase('signed_out')
      await account.getByText('Not signed in').waitFor()
      assert.equal(await account.getByText('Sam Reed').count(), 0)
      await shot('studio-signed-out')
    })
    await check('Studio: another address signs out', async () => {
      await through('Sign in', 'approve')
      await account.getByText('Sam Reed').waitFor()
      mkdirSync(join(dir, 'other'))
      const other = await fakeStudio(join(dir, 'other'))
      // Same certificate name, another key: not trusted here.
      await refusals(async () => {
        await setAddress(other.origin)
        await account.getByText('is not trusted on this computer').waitFor()
        await press('Cancel')
      })
      other.close()
      await account.getByText('Sam Reed').waitFor()
      // The setting changed by `datus-studio setup`, say: the grant is not for that address.
      writeFileSync(setting, 'https://studio.example.com')
      await phase('expired')
      await setAddress(studio.origin)
      await phase('signed_out')
    })
  }
  if (signsIn) {
    await check('Studio: still signed in after a restart', async () => {
      studio.answer = 'approve'
      const [tab] = await Promise.all([page.context().waitForEvent('page'), press('Sign in')])
      await tab.getByText('Authorization received').waitFor()
      await tab.close()
      await account.getByText('Sam Reed').waitFor()
      await stop()
      url = await start()
      await open(shop)
      await account.getByText('Sam Reed').waitFor()
      await press('Sign out')
      await phase('signed_out')
      problems.length = 0
    })
  }
  await check('Studio: a change needs a sign-in to DSH and JSON', async () => {
    const response = await fetch(new URL('/api/dosi.studio', url), { method: 'POST', body: '{}' })
    assert.ok([401, 403].includes(response.status), String(response.status))
    assert.equal(await page.evaluate(async () => (await fetch('/api/dosi.studio', { method: 'POST', body: '{}' })).status), 415)
    problems.length = problems.findLastIndex(text => !/415/.test(text)) + 1
  })
  await check('an empty project says what to do', async () => {
    await open(join(dir, 'empty'))
    await seen('No connection yet')
    await seen('No model yet')
    await shot('empty')
  })
  await check('the plugin introduces itself in the language of the UI', async () => {
    for (const [locale, title, plugins, heading] of [
      ['en-US', 'Dosi: data semantic layer', 'Plugins', 'Quickstart'], ['zh-CN', 'Dosi 数据语义层', '插件', '快速上手'],
    ]) {
      const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale })
      const tab = await context.newPage()
      tab.setDefaultTimeout(20_000)
      await tab.goto(url)
      await tab.getByRole('button', { name: /^(Continue|继续)$/ }).click({ timeout: 8000 }).catch(() => {})
      await tab.getByRole('button', { name: plugins, exact: true }).first().click()
      if (SHOTS) await tab.waitForTimeout(3000).then(() => tab.screenshot({ path: join(SHOTS, `plugins-${locale}.png`) }))
      await tab.getByRole('button', { name: title }).first().click()
      if (SHOTS) await tab.waitForTimeout(3000).then(() => tab.screenshot({ path: join(SHOTS, `intro-${locale}.png`) }))
      // DSH 0.2.1 shows the title and the summary only.
      if (!existsSync(join(resolve(process.env.DSH_DIR), 'node_modules/@deepseek-ai/dsh-plugin-detail'))) {
        await context.close()
        continue
      }
      // DSH 0.4 has it in a tab of its own.
      const overview = tab.getByRole('tab', { name: /^(Overview|概述)$/ })
      await overview.or(tab.getByRole('heading', { name: heading })).first().waitFor()
      if (await overview.isVisible()) await overview.click()
      await tab.getByRole('heading', { name: heading }).waitFor()
      if (SHOTS) await tab.waitForTimeout(1500).then(() => tab.screenshot({ path: join(SHOTS, `intro-text-${locale}.png`) }))
      const picture = tab.locator('img[alt*="Dosi"]').last()
      await picture.scrollIntoViewIfNeeded()
      await tab.waitForFunction(image => image.naturalWidth > 0, await picture.elementHandle())
      if (SHOTS) await tab.waitForTimeout(1500).then(() => tab.screenshot({ path: join(SHOTS, `intro-picture-${locale}.png`) }))
      await context.close()
    }
  })
  await check('no copies left behind, no errors in the browser', () => {
    assert.deepEqual(readdirSync(dir).filter(name => name.startsWith('dosi-page-')), [])
    assert.deepEqual(problems, [])
  })
} finally {
  await browser?.close()
  studio.close()
  await stop()
  finish()
}
