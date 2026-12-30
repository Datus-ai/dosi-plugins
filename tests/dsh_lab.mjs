// A real DeepSeek Harness for tests: this checkout packed and installed into a
// throwaway home with `dsh plugin add`, and a scripted model instead of a real
// one (no key, no tokens). PATH is reduced to the tools needed, so no other
// dosi plugin takes part.
//
//   DSH_DIR           a folder where `npm install @deepseek-ai/dsh@<version>` ran
//   DOSI_DEV_BIN_DIR  a folder with the dosi binary to run
//   DOSI_SKILLS_DIR  the local release skill directory
//   DSH_NODE          the node to run dsh with (default: this one)
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

export function lab(profile) {
  const { DSH_DIR, DOSI_DEV_BIN_DIR, DSH_NODE = process.execPath } = process.env
  assert.ok(DSH_DIR && DOSI_DEV_BIN_DIR && process.env.DOSI_SKILLS_DIR, 'set DSH_DIR, DOSI_SKILLS_DIR and DOSI_DEV_BIN_DIR')
  const packages = join(resolve(DSH_DIR), 'node_modules')
  const manifest = JSON.parse(readFileSync(join(packages, '@deepseek-ai/dsh/package.json'), 'utf8'))
  const bin = join(packages, '@deepseek-ai/dsh', typeof manifest.bin === 'string' ? manifest.bin : manifest.bin.dsh)
  const node = resolve(DSH_NODE)

  const dir = mkdtempSync(join(tmpdir(), 'dosi-dsh-'))
  const tools = join(dir, 'tools')
  mkdirSync(tools)
  mkdirSync(join(dir, 'home'))
  symlinkSync(node, join(tools, 'node'))
  symlinkSync(process.env.PYTHON || execFileSync('sh', ['-c', 'command -v python3'], { encoding: 'utf8' }).trim(), join(tools, 'python3'))
  symlinkSync(execFileSync('sh', ['-c', 'command -v pnpm'], { encoding: 'utf8' }).trim(), join(tools, 'pnpm'))
  const env = {
    HOME: join(dir, 'home'), PATH: `${tools}:/usr/bin:/bin`, LANG: 'C.UTF-8', TMPDIR: dir,
    DOSI_DEV_BIN_DIR: resolve(DOSI_DEV_BIN_DIR), DOSI_SKILLS_DIR: resolve(process.env.DOSI_SKILLS_DIR), DOSI_NO_TELEMETRY: '1',
    DOSI_E2E_LLM: pathToFileURL(join(packages, '@deepseek-ai/dsh-llm/lib/index.js')).href,
    DOSI_E2E_STEPS: join(dir, 'steps.json'), DOSI_E2E_LOG: join(dir, 'requests.jsonl'),
  }
  cpSync(join(here, 'dsh_e2e_llm.mjs'), join(dir, 'llm.mjs'))
  writeFileSync(env.DOSI_E2E_STEPS, '[]')

  function dsh(args, cwd = dir) {
    const r = spawnSync(node, [bin, ...args], { cwd, env, encoding: 'utf8', timeout: 150_000, maxBuffer: 64 << 20 })
    assert.equal(r.status, 0, `dsh ${args.join(' ')}: ${r.error ?? ''}\n${r.stdout}\n${r.stderr}`)
    return r
  }
  // Install what the package's `files` ship, not the checkout.
  execFileSync('npm', ['pack', '--silent', '--pack-destination', dir, dirname(here)], { stdio: 'ignore' })
  const { version } = JSON.parse(readFileSync(join(here, '../package.json'), 'utf8'))
  dsh(['plugin', '--profile', profile, 'add', join(dir, `datus-dsh-dosi-semantic-layer-${version}.tgz`)])
  // The profile's own layer, over the installed plugins'.
  writeFileSync(join(env.HOME, `.dsh/profiles/${profile}/cordis.patch.yml`), `- insert:
    - id: dosi-e2e-llm
      name: '${join(dir, 'llm.mjs')}'
- id: agent-default-model
  config: {provider: dosi-e2e, model: scripted}
`)

  let passed = 0
  let failed = 0
  return {
    dir, env, node, bin, dsh,
    installed: join(env.HOME, `.dsh/profiles/${profile}/node_modules/@datus/dsh-dosi-semantic-layer`),
    async check(name, test) {
      try { await test(); passed++; console.log(`ok   ${name}`) } catch (e) { failed++; console.log(`FAIL ${name}\n${e.message}`) }
    },
    finish() {
      rmSync(dir, { recursive: true, force: true })
      console.log(`dsh ${manifest.version}: ${passed} passed, ${failed} failed`)
      process.exitCode = failed ? 1 : 0
    },
  }
}
