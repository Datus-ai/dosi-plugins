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

const { dir, env, node, bin, check, finish } = lab('web')
const project = join(dir,'shop')
mkdirSync(join(dir,'empty'))
const root=join(project,'subject/semantic_models')
const rules=join(project,'decisions/qualification')
mkdirSync(rules,{recursive:true})
const file=join(rules,'definition.decision')
const rule='decision qualification for samples\n  param floor = 80 range 1..100\n  if samples.amount is null then MISSING\n  elif samples.amount >= floor then QUALIFIED\n  else OTHER\n'
writeFileSync(file,rule)
const content=(dataset,metric)=>`version: 0.3.0.dev0
name: sample
datasets:
  - name: ${dataset}
    source: main.${dataset}
    primary_key: [id]
    fields:
      - {name: id, expression: {sql: id}}
      - {name: amount, expression: {sql: amount}}
metrics:
  - name: ${metric}
    expression: {sql: SUM(${dataset}.amount)}
`
for(const [source,data,metric] of [['first','samples','total'],['second','events','other_total']]){
  mkdirSync(join(root,source),{recursive:true})
  writeFileSync(join(root,source,'sample.yml'),content(data,metric))
}
const db=join(project,'local.duckdb')
const init=spawnSync(process.env.DUCKDB||'duckdb',[db,'-c','create table samples as select * from (values(1,70),(2,80),(3,90),(4,NULL)) t(id,amount)'])
assert.equal(init.status,0,String(init.stderr))
const config=join(project,'dosi-connections.yaml')
writeFileSync(config,`datasources:
  first: {type: duckdb, uri: '${db}'}
  warehouse: {type: postgres, host: localhost, username: reader, password: "${'$'}{WAREHOUSE_PASSWORD}"}
`)

const studio = await fakeStudio(dir)
// Use DSH's in-browser folder picker even on a local macOS runner.
Object.assign(env, { SSH_TTY: 'headless-test', NODE_EXTRA_CA_CERTS: studio.cert, SSL_CERT_FILE: studio.cert })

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
    // The host can show either the browser directly or a list of recent
    // workspaces. isVisible() samples immediately, even with a timeout.
    if (!await edit.waitFor({ timeout: 2500 }).then(() => true, () => false))
      await page.getByText(/(Choose|Add|Open).*(workspace|folder)/i).last().click()
    await edit.click()
    const path = page.getByRole('textbox', { name: 'Edit path' })
    await path.fill(folder)
    await path.press('Enter')
    await edit.waitFor()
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
  await shot('opened')
  await check('the page shows only the selected model and uses the Dosi viewer', async () => {
    await row('total').waitFor()
    await seen('Not set: WAREHOUSE_PASSWORD')
    await shot('metrics')
    const first = dosi.getByRole('combobox', { name: 'Model' })
    await first.selectOption({ index: 1 })
    await row('other_total').waitFor()
    assert.equal(await row('total').count(), 0)
    const link = row('other_total').getByRole('link', { name: 'Lineage' })
    const [viewer] = await Promise.all([page.context().waitForEvent('page'), link.click()])
    await viewer.locator('#world').getByText('other_total', { exact: true }).first().waitFor({ timeout: 5000 })
    assert.ok(!(await viewer.content()).includes('Bearer '))
    await viewer.close()
    await first.selectOption({ index: 0 })
    await row('total').waitFor()
    assert.equal(await row('other_total').count(), 0)
  })
  await check('invalid edits show a diagnostic and a repair clears it', async () => {
    const name = join(root, 'second', 'sample.yml')
    const before = readFileSync(name)
    writeFileSync(name, 'invalid: [')
    try {
      await dosi.getByRole('button', { name: 'Refresh' }).click()
      await seen('second/sample.yml')
    } finally {
      writeFileSync(name, before)
    }
    await dosi.getByRole('button', { name: 'Refresh' }).click()
    await seen('No errors')
  })
  await check('warnings and errors have distinct labels and clear after repair', async () => {
    const name = join(root, 'first', 'sample.yml')
    const initial = readFileSync(name, 'utf8')
    const refresh = () => dosi.getByRole('button', { name: 'Refresh' }).click()
    const warning = dosi.locator('.dosi-issues [data-severity=warning]').first()
    const error = dosi.locator('.dosi-issues [data-severity=error]').first()
    try {
      // Declare a parameter the metric does not use. A redundant key constraint
      // is valid and no longer generates a warning.
      writeFileSync(name, initial + `    nonportable_extensions:
      - vendor_name: DATUS
        data: {v: "1.17", params: [{name: days, type: int, default: 7}]}
`)
      await refresh()
      await warning.waitFor()
      await seen('No errors')
      assert.match(await warning.innerText(), /Warning.*datus_param_unused/s)
      assert.equal(await error.count(), 0)
      await shot('warning-only')
      writeFileSync(file, rule.replace('samples.amount', 'samples.missing'))
      await refresh()
      await error.waitFor()
      await seen('Models passed. Check the decision rules.')
      assert.match(await error.innerText(), /Error/)
      assert.ok(!(await warning.innerText()).includes(project))
      const color = item => item.evaluate(node => getComputedStyle(node).borderLeftColor)
      assert.notEqual(await color(error), await color(warning))
      await shot('error-and-warning')
    } finally {
      writeFileSync(file, rule)
      writeFileSync(name, initial)
    }
    await refresh()
    await seen('No errors')
    await dosi.locator('.dosi-issues').waitFor({ state: 'hidden' })
    await shot('repaired')
  })
  await check('an authorized trial displays branch counts without writing a record', async () => {
    await dosi.getByRole('button', { name: 'qualification' }).click()
    const floor = dosi.locator('.dosi-try input[aria-label="floor"]')
    await floor.fill('90')
    await dosi.getByRole('button', { name: 'Try', exact: true }).click()
    await seen('QUALIFIED · 2 → 1')
    await seen('OTHER · 1 → 2')
    await seen('Changed subjects 1')
    assert.ok(!existsSync(join(project, '.dosi/production')))
    assert.equal(readFileSync(file, 'utf8'), rule)
    await shot('trial')
    writeFileSync(file, rule.replace('80 range', '81 range'))
    await dosi.getByRole('button', { name: 'Refresh' }).click()
    await page.waitForFunction(() => document.querySelector('.dosi-try input')?.value === '81')
    assert.equal(await dosi.locator('[data-dosi-trial]').count(), 0)
    writeFileSync(file, rule)
  })
  await check('historical trials use the saved values even without a connection', async () => {
    const before = readFileSync(config)
    const run = spawnSync(
      join(env.DOSI_DEV_BIN_DIR, 'dosi'),
      [
        '--project',
        project,
        'decision',
        'run',
        'qualification',
        '--connection',
        'first',
        '--as-of',
        '2024-06-01',
        '--production',
      ],
      { cwd: project, env, encoding: 'utf8' },
    )
    assert.equal(run.status, 0, run.stderr)
    renameSync(config, config + '.offline')
    try {
      await dosi.getByRole('button', { name: 'Refresh' }).click()
      await seen('No connection yet')
      await dosi.getByRole('button', { name: 'qualification', exact: true }).click()
      await dosi.locator('.dosi-try select').selectOption({ index: 1 }, { timeout: 6000 })
      const floor = dosi.locator('.dosi-try input[aria-label="floor"]')
      await floor.fill('90')
      await dosi.getByRole('button', { name: 'Try', exact: true }).click()
      await seen('Changed subjects 1')
      assert.ok(!existsSync(config))
      await shot('replay')
    } finally {
      renameSync(config + '.offline', config)
      assert.deepEqual(readFileSync(config), before)
    }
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
      // Disconnect the previous client before the planned shutdown. The new
      // page must recover the account from DSH, without a stale socket.
      await page.goto('about:blank')
      await stop()
      url = await start()
      // Reopen the saved conversation instead of adding its workspace twice.
      await page.goto(url)
      await page.getByText('done', { exact: true }).first().click()
      const sidebar = page.getByRole('button', { name: 'Open right sidebar' })
      await sidebar.or(page.getByText('Dosi', { exact: true })).first().waitFor()
      if (await sidebar.isVisible()) await sidebar.click()
      if (!await dosi.isVisible()) await page.getByText('Dosi', { exact: true }).last().click()
      await dosi.waitFor()
      await row('total').waitFor()
      await account.getByText('Sam Reed').waitFor()
      await press('Sign out')
      await phase('signed_out')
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
