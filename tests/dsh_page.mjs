// The Dosi page in a real DeepSeek Harness web UI, driven in a browser. See
// dsh_lab.mjs for what it needs, and also:
//
//   PLAYWRIGHT_DIR  a folder where `npm install playwright-core` ran
//   CHROME          a Chromium to run
//   SHOTS           optional: a folder for screenshots
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'

import { lab } from './dsh_lab.mjs'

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

const { dir, env, node, bin, check, finish } = lab('web')
const project = join(dir, 'shop')
mkdirSync(join(project, 'dosi/models'), { recursive: true })
mkdirSync(join(dir, 'empty'))
const main = join(project, 'dosi/model.yaml')
const hub = join(project, 'dosi/models/traffic.yml')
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

const port = await new Promise(done => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => done(port))
  })
})
const web = spawn(node, [bin, '--profile', 'web', '--no-open', '--port', String(port)], { cwd: project, env, detached: true })
let output = ''
web.stdout.on('data', text => { output += text })
web.stderr.on('data', text => { output += text })
let browser
try {
  for (let i = 0; i < 90 && !/http:\S+/.test(output) && web.exitCode === null; i++) await new Promise(done => setTimeout(done, 1000))
  const url = output.match(/http:\S+/)?.[0]
  assert.ok(url, output)

  browser = await chromium.launch({ executablePath: CHROME })
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' })).newPage()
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
    if (!await edit.isVisible({ timeout: 1500 }).catch(() => false)) await page.getByText(/(Choose|Add|Open).*(workspace|folder)/i).last().click({ timeout: 3000 }).catch(() => {})
    await edit.click()
    await page.keyboard.press('Control+A')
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
    await seen('dosi/model.yaml: unknown field')
  })
  await check('and the repair shows too', async () => {
    writeFileSync(main, model)
    await seen('No errors')
  })
  await check('a Hub snapshot in an older format is shown and left as it is', async () => {
    await dosi.getByRole('combobox').selectOption('dosi/models/traffic.yml')
    await row('visit_count').waitFor()
    await seen('older format')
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
  await check('an empty project says what to do', async () => {
    await open(join(dir, 'empty'))
    await seen('No connection yet')
    await seen('No model yet')
    await shot('empty')
  })
  await check('the plugin introduces itself in the language of the UI', async () => {
    for (const [locale, title, plugins, heading] of [
      ['en-US', 'Dosi: ask your data', 'Plugins', 'Quickstart'], ['zh-CN', 'Dosi 数据问答', '插件', '快速上手'],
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
  if (web.exitCode === null) {
    const closed = new Promise(done => web.on('close', done))
    process.kill(-web.pid, 'SIGTERM')
    await Promise.race([closed, new Promise(done => setTimeout(done, 5000))])
    try { process.kill(-web.pid, 'SIGKILL') } catch { /* it ended */ }
  }
  finish()
}
