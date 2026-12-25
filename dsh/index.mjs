// DeepSeek Harness entry. DSH loads no Claude Code plugin files, so this
// module wires the same plugin through DSH's own seams:
//   * the skills, registered from skills/*/SKILL.md (ctx.skills);
//   * the plugin's commands on PATH, and a data dir for the dosi it installs;
//   * the hooks that matter outside Claude Code, run on DSH's tool calls
//     (tools/execute): the config-read guard and model loading before a call;
//     and (tools/post-execute) validation after a call that changed a
//     YAML/JSON file under dosi/ (write, edit, str_replace_editor, apply_patch
//     or bash; run_code's sub-calls come through here one by one).
//   * the Dosi page in the web UI's right sidebar (client.js, page.mjs).
// No MCP server: DSH starts one per process with one fixed cwd, while
// dosi-server serves one project's model. The skills fall back to the CLI,
// which runs in each session's own workspace.
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { servePage } from './page.mjs'
import { run } from './run.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const name = 'dosi'
export const inject = ['tools', 'skills', 'workingDirectory']

// The hooks match Claude Code's tool names and argument keys; a patch keeps
// its name and carries its text in `command`, as Codex sends it.
const CLAUDE_TOOLS = {
  bash: 'Bash', read: 'Read', write: 'Write', edit: 'Edit',
  str_replace_editor: 'Edit', grep: 'Grep', glob: 'Glob', apply_patch: 'apply_patch',
}
// The tools that can change a file; after one, validate-on-edit checks the
// YAML/JSON files under dosi/ that changed (and nothing when none did).
const WRITES = new Set(['Bash', 'Write', 'Edit', 'apply_patch'])

/** The hook payload's tool_input for one DSH call. */
function hookInput(tool, args) {
  if (tool === 'apply_patch') return { command: typeof args.input === 'string' ? args.input : '' }
  if (args.file_path === undefined && typeof args.path === 'string' && tool !== 'Grep' && tool !== 'Glob') {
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

/** The context a hook that let the call through has for the agent. */
function hookContext(stdout) {
  try {
    return JSON.parse(stdout).hookSpecificOutput?.additionalContext || null
  } catch {
    return null
  }
}

/**
 * Run one of the plugin's Claude Code hooks: `problem` when it fails, else the
 * `context` it adds.
 */
async function runHook(script, payload, cwd) {
  const { status, stdout, stderr } = await run('sh', [join(root, 'hooks', script)], {
    cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd }, input: JSON.stringify(payload), timeout: 120_000,
  })
  if (status === null) return { problem: `Dosi hook ${script} did not finish; retry before using the model.` }
  if (status !== 0) return { problem: (stderr || stdout || `Dosi hook ${script} failed with status ${status}.`).trim() }
  return { context: hookContext(stdout) }
}

function blocked(message) {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
    error: { message, info: { name: 'DosiGuard', code: 'DOSI_GUARD' } },
  }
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

  /** The hook payload for one DSH call; null for a tool the hooks do not cover. */
  const payloadOf = async exec => {
    const tool = CLAUDE_TOOLS[exec.name]
    if (!tool) return null
    const cwd = exec.agent ? await ctx.workingDirectory.ensure(exec.agent) : process.cwd()
    return { tool_name: tool, tool_input: hookInput(tool, exec.arguments ?? {}), cwd }
  }

  // What the hooks have to say, by project, until a result can carry it; and
  // what was last said, so that errors the agent is already fixing are not
  // repeated after every call.
  const pending = new Map()
  const told = new Map()
  ctx.on('tools/execute', async (exec, next) => {
    const payload = await payloadOf(exec)
    if (!payload) return next()
    const { cwd } = payload
    const guard = await runHook('guard-config-read.sh', payload, cwd)
    if (guard.problem) return blocked(guard.problem)
    const load = await runHook('load-before-use.sh', payload, cwd)
    if (load.problem) return blocked(load.problem)
    if (load.context && told.get(cwd) !== load.context) pending.set(cwd, load.context)
    told.set(cwd, load.context)
    return next()
  })

  // DSH renders a tool's result again after tools/execute, so text added there
  // is lost: only this event's decision can add to it.
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next()
    const payload = await payloadOf(exec)
    if (!payload || result.isError || decision.kind !== 'accept' || Object.hasOwn(decision, 'value')) return decision
    const { cwd } = payload
    const notes = []
    if (pending.has(cwd)) notes.push(pending.get(cwd))
    pending.delete(cwd)
    if (WRITES.has(payload.tool_name)) {
      const { problem } = await runHook('validate-on-edit.sh', payload, cwd)
      if (problem) notes.push(problem)
    }
    if (!notes.length) return decision
    return { ...decision, content: [...(decision.content ?? result.content), ...notes.map(text => ({ type: 'text', text }))] }
  })
}
