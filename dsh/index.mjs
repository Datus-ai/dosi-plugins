// DeepSeek Harness entry. DSH loads no Claude Code plugin files, so this
// module wires the same plugin through DSH's own seams:
//   * the skills, registered from skills/*/SKILL.md (ctx.skills);
//   * the plugin's commands on PATH, and a data dir for the dosi it installs;
//   * in a project with a dosi/ folder, its model files loaded once before the
//     first call (tools/execute), and validation after a call that changed a
//     YAML/JSON file under dosi/ (tools/post-execute; write, edit,
//     str_replace_editor, apply_patch or bash; run_code's sub-calls come
//     through here one by one).
//   * the Dosi page in the web UI's right sidebar (client.js, page.mjs);
//   * the Datus Studio MCP server, once the user signs in on that page
//     (studio.mjs).
// No dosi MCP server: DSH starts one per process with one fixed cwd, while
// dosi-server serves one project's model. The skills fall back to the CLI,
// which runs in each session's own workspace.
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { servePage } from './page.mjs'
import { run } from './run.mjs'
import { serveStudio, Studio } from './studio.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const name = 'dosi'
export const inject = ['tools', 'skills', 'workingDirectory']

// The tools that can change a file; after one, validate-on-edit checks the
// YAML/JSON files under dosi/ that changed (and nothing when none did). It
// takes Claude Code's tool names and argument keys; a patch keeps its name and
// carries its text in `command`, as Codex sends it.
const WRITES = { bash: 'Bash', write: 'Write', edit: 'Edit', str_replace_editor: 'Edit', apply_patch: 'apply_patch' }

/** The hook payload's tool_input for one DSH call. */
function hookInput(tool, args) {
  if (tool === 'apply_patch') return { command: typeof args.input === 'string' ? args.input : '' }
  if (args.file_path === undefined && typeof args.path === 'string') {
    return { ...args, file_path: args.path }
  }
  return args
}

/** `name` and `description` from a SKILL.md's frontmatter, and its body. */
export function parseSkill(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!m) return null
  const meta = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([a-z][a-z-]*):\s*(\S.*)$/.exec(line)
    if (kv) meta[kv[1]] = kv[2].trim()
  }
  if (!meta.name || !meta.description) return null
  return { name: meta.name, description: meta.description, content: text.slice(m[0].length) }
}

/** The context a hook that found nothing wrong has for the agent. */
function hookContext(stdout) {
  try {
    return JSON.parse(stdout).hookSpecificOutput?.additionalContext || null
  } catch {
    return null
  }
}

/** What validate-on-edit has to say about a call, if anything. */
async function validate(payload, cwd) {
  const { status, stdout, stderr } = await run('sh', [join(root, 'hooks/validate-on-edit.sh')], {
    cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd }, input: JSON.stringify(payload), timeout: 120_000,
  })
  if (status === null) return 'The dosi model could not be checked in time; run `dosi validate`.'
  if (status !== 0) return (stderr || stdout || `validate-on-edit.sh failed with status ${status}.`).trim()
  return hookContext(stdout)
}

/**
 * Load the project's model files, so that validate-on-edit can tell what a
 * later call changed; the errors there are, if any. DSH has no session-start
 * hook. It never holds a call up for a problem.
 */
async function loadModels(cwd) {
  const { status, stdout } = await run('python3', [join(root, 'hooks/model-state.py')], {
    cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd }, input: JSON.stringify({ cwd }), timeout: 60_000,
  })
  return status === 0 ? stdout.trim() : ''
}

export function apply(ctx) {
  // Commands the skills call by name (dosi, dosi-reconcile, ...), and where
  // the dosi shim keeps the binary it installs on first use.
  process.env.PATH = `${join(root, 'bin')}:${process.env.PATH ?? ''}`
  process.env.DOSI_PLUGIN_DATA ??= join(homedir(), '.dsh', 'plugin-data', 'dosi')

  // DSH has no session-start hook: install dosi now, in the background, so it
  // is there by the first question. Does nothing when a usable one is.
  spawn('sh', [join(root, 'hooks', 'ensure-binary.sh')], { detached: true, stdio: 'ignore' })
    .on('error', () => {})
    .unref()

  const skills = join(root, 'skills')
  for (const entry of readdirSync(skills)) {
    const path = join(skills, entry, 'SKILL.md')
    if (!existsSync(path)) continue
    const skill = parseSkill(readFileSync(path, 'utf8'))
    if (!skill) continue
    ctx.skills.register({
      ...skill,
      path,
      source: 'custom',
      resourceBase: { kind: 'directory', path: join(skills, entry) },
    })
  }

  // Only profiles with a web UI have a connection to serve the page through.
  ctx.inject(['connection'], servePage)

  const studio = new Studio()
  ctx.inject(['mcpManager', 'credentials', 'tools'], scope => studio.attach(scope))
  ctx.inject(['connection'], scope => serveStudio(scope, studio))

  const cwdOf = async exec => (exec.agent ? await ctx.workingDirectory.ensure(exec.agent) : process.cwd())

  // The first call in a project waits until its models are loaded; what that
  // found goes with the first result that can carry it.
  const loading = new Map()
  const found = new Map()
  ctx.on('tools/execute', async (exec, next) => {
    const cwd = await cwdOf(exec)
    if (!loading.has(cwd)) {
      loading.set(cwd, existsSync(join(cwd, 'dosi')) ? loadModels(cwd).then(text => { if (text) found.set(cwd, text) }) : null)
    }
    await loading.get(cwd)
    return next()
  })

  // DSH renders a tool's result again after tools/execute, so text added there
  // is lost: only this event's decision can add to it.
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    if (result.isError || decision.kind !== 'accept' || Object.hasOwn(decision, 'value')) return decision
    const cwd = await cwdOf(exec)
    const notes = []
    if (found.has(cwd)) notes.push(found.get(cwd))
    found.delete(cwd)
    const tool = WRITES[exec.name]
    if (tool && existsSync(join(cwd, 'dosi'))) {
      const problem = await validate({ tool_name: tool, tool_input: hookInput(tool, exec.arguments ?? {}), cwd }, cwd)
      if (problem) notes.push(problem)
    }
    if (!notes.length) return decision
    return { ...decision, content: [...(decision.content ?? result.content), ...notes.map(text => ({ type: 'text', text }))] }
  })
}
