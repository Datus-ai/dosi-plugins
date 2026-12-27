// Exercise the real DSH middleware with two independent session directories.
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../dsh/index.mjs'

assert.ok(process.env.DOSI_DEV_BIN_DIR, 'DOSI_DEV_BIN_DIR must name the local CLI build')
const root = mkdtempSync(join(tmpdir(), 'dosi-dsh-model-'))
const originalPath = process.env.PATH
try {
  process.env.DOSI_PLUGIN_DATA = join(root, 'plugin-data')
  process.env.DOSI_MODEL_STATE_DIR = join(root, 'cache')
  process.env.DOSI_SECRETS_FILE = join(root, 'absent-secrets')
  for (const key of ['DOSI_MODEL', 'DOSI_ONTOLOGY', 'DOSI_MAPPING', 'DOSI_SECRETS_ENV']) delete process.env[key]
  const historical = `version: 0.2.0.dev0
semantic_model:
  - name: shop
    datasets:
      - name: orders
        source: orders
    metrics: []
`
  const projects = ['read-session', 'write-session'].map(name => {
    const path = join(root, name)
    mkdirSync(join(path, 'subject/semantic_models/local'), { recursive: true })
    writeFileSync(join(path, 'subject/semantic_models/local/shop.yml'), historical)
    return path
  })
  // The two events a call goes through, as DSH runs them.
  const handlers = {}
  const execute = async (exec, body) => {
    const result = await handlers['tools/execute'](exec, body)
    const decision = await handlers['tools/post-execute'](exec, result, async () => ({ kind: 'accept' }))
    return decision.content ? { ...result, content: decision.content } : result
  }
  apply({
    skills: { register() {} },
    workingDirectory: { async ensure(agent) { return agent.cwd } },
    on(event, handler) { handlers[event] = handler },
    inject() {},
  })
  let nextCalls = 0
  const read = await execute({ name: 'read', arguments: { path: 'subject/semantic_models/local/shop.yml' }, agent: { cwd: projects[0] } }, async () => {
    nextCalls++
    assert.equal(readFileSync(join(projects[0], 'subject/semantic_models/local/shop.yml'), 'utf8'), historical)
    return { content: [{ type: 'text', text: 'read' }] }
  })
  assert.equal(read.isError, undefined)
  assert.equal(nextCalls, 1)
  assert.equal(readFileSync(join(projects[1], 'subject/semantic_models/local/shop.yml'), 'utf8'), historical)
  const edited = 'version: 0.3.0.dev0\nname: shop\ndescription: First edit\ndatasets:\n  - {name: orders, source: orders}\n'
  const write = await execute({ name: 'write', arguments: { path: 'subject/semantic_models/local/shop.yml', content: edited }, agent: { cwd: projects[1] } }, async () => {
    nextCalls++
    writeFileSync(join(projects[1], 'subject/semantic_models/local/shop.yml'), edited)
    return { content: [{ type: 'text', text: 'written' }] }
  })
  assert.equal(write.isError, undefined)
  assert.deepEqual(write.content, [{ type: 'text', text: 'written' }])
  assert.equal(nextCalls, 2)
  // Checked, and left as it was written.
  assert.equal(readFileSync(join(projects[1], 'subject/semantic_models/local/shop.yml'), 'utf8'), edited)
  assert.equal(readFileSync(join(projects[0], 'subject/semantic_models/local/shop.yml'), 'utf8').includes('First edit'), false)

  // A patch (its text in `input`) that breaks the model gets the problem
  // back; a call that changes none of the project's files gets nothing.
  const model = join(projects[1], 'subject/semantic_models/local/shop.yml')
  const patched = await execute({
    name: 'apply_patch',
    arguments: { input: '*** Begin Patch\n*** Update File: subject/semantic_models/local/shop.yml\n@@\n+bogus_root_key: 1\n*** End Patch' },
    agent: { cwd: projects[1] },
  }, async () => {
    writeFileSync(model, `${readFileSync(model, 'utf8')}bogus_root_key: 1\n`)
    return { content: [{ type: 'text', text: 'patched' }] }
  })
  assert.equal(patched.content.length, 2)
  assert.match(patched.content[1].text, /bogus_root_key/)
  // The next call, which changed nothing, is not told again.
  const list = () => execute({ name: 'bash', arguments: { command: 'ls' }, agent: { cwd: projects[1] } },
    async () => ({ content: [{ type: 'text', text: 'subject' }] }))
  assert.deepEqual((await list()).content, [{ type: 'text', text: 'subject' }])

  // Models where an earlier version of the plugin kept them: told with the first result.
  const old = join(root, 'old-session')
  mkdirSync(join(old, 'dosi'), { recursive: true })
  writeFileSync(join(old, 'dosi/model.yaml'), historical)
  const told = await execute({ name: 'bash', arguments: { command: 'ls' }, agent: { cwd: old } }, async () => ({ content: [] }))
  assert.match(told.content[0].text, /dosi-upgrade/)
  assert.equal(readFileSync(join(old, 'dosi/model.yaml'), 'utf8'), historical)
  console.log('DSH: first write, per-session paths, patch validation and the old folder passed')
} finally {
  process.env.PATH = originalPath
  rmSync(root, { recursive: true, force: true })
}
