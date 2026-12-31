// One native MCP child per DSH session. The browser never sees the
// loopback URL or bearer token. Dosi owns the tool definitions and data.
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'

const binary = () =>
  join(process.env.DOSI_DEV_BIN_DIR || process.env.DOSI_INSTALL_DIR || join(homedir(), '.local/bin'), 'dosi-server')

/** Passwords the user keeps outside the project, unless another file is named. */
function environment() {
  const secrets = join(homedir(), '.config/dosi/secrets.env')
  return process.env.DOSI_ENV_FILE || !existsSync(secrets) ? process.env : { ...process.env, DOSI_ENV_FILE: secrets }
}

export async function start(root, closed = () => {}) {
  // Project overrides for model, ontology, connections and decisions
  // are native dosi-server environment variables.
  const args = ['--project', root, '--mcp-stdio', '--local-http', '--mcp-static-catalog']
  for (const [key, flag] of [
    ['DOSI_RECORDS', 'records'],
    ['DOSI_BUILD_DIR', 'build-dir'],
  ]) {
    if (process.env[key]) args.push('--' + flag, process.env[key])
  }
  for (const [key, flag] of [
    ['DOSI_ONLY_METRICS', 'only-metric'],
    ['DOSI_VISIBLE_DATASOURCES', 'visible-datasource'],
  ]) {
    if (process.env[key] === undefined) continue
    for (const name of process.env[key].split(',')) {
      if (!name.trim()) throw new Error('Empty permission scope')
      args.push('--' + flag, name.trim())
    }
  }
  const dir = await mkdtemp(join(tmpdir(), 'dosi-client-'))
  const file = join(dir, 'connection.json')
  args.push('--session-file', file)
  const client = new Client({ name: 'dsh-dosi', version: '1' })
  const transport = new StdioClientTransport({ command: binary(), args, cwd: root, env: environment(), stderr: 'ignore' })
  const clean = () => rm(dir, { recursive: true, force: true })
  client.onclose = () => {
    closed()
    void clean()
  }
  try {
    await client.connect(transport)
    const info = JSON.parse(await readFile(file, 'utf8'))
    if (
      info.pid !== transport.pid ||
      resolve(info.root) !== resolve(root) ||
      new URL(info.url).hostname !== '127.0.0.1'
    ) {
      throw new Error('Unexpected Dosi session')
    }
    return {
      client,
      close: () => client.close(),
      async api(path, body, signal) {
        const response = await fetch(info.url + '/v1/' + path, {
          method: body === undefined ? 'GET' : 'POST',
          body: JSON.stringify(body),
          headers: { authorization: 'Bearer ' + info.token, 'content-type': 'application/json' },
          redirect: 'error',
          signal,
        })
        if (response.ok && path.endsWith('.html')) return response.text()
        const value = await response.json().catch(() => null)
        if (!response.ok)
          throw Object.assign(new Error(value?.error?.message ?? 'Dosi request failed (' + response.status + ')'), {
            status: response.status,
          })
        return value
      },
    }
  } catch (error) {
    await client.close().catch(() => {})
    await clean()
    throw error
  }
}

export function sessions(ctx) {
  const active = new Map()
  const close = (id) => {
    const entry = active.get(id)
    active.delete(id)
    return entry?.ready.then((s) => s.close()).catch(() => {})
  }
  ctx.on('session/disposed', (session) => {
    void close(session.id)
  })
  ctx.effect(() => () => Promise.all([...active.keys()].map(close)), 'dosi: close project clients')
  return (id, root) => {
    if (!id || !root) throw new Error('No DSH workspace')
    let entry = active.get(id)
    if (entry && entry.root !== root) {
      void close(id)
      entry = null
    }
    if (!entry) {
      const forget = () => {
        if (active.get(id) === entry) active.delete(id)
      }
      entry = {
        root,
        ready: start(root, forget).catch((error) => {
          forget()
          throw error
        }),
      }
      active.set(id, entry)
    }
    return entry.ready
  }
}

// Read the fixed catalog once without selecting a user's project.
export async function registerTools(ctx, forAgent) {
  const root = await mkdtemp(join(tmpdir(), 'dosi-catalog-'))
  let catalog
  try {
    catalog = await start(root)
    const { tools } = await catalog.client.listTools()
    for (const tool of tools) {
      const name = 'mcp__dosi__' + tool.name
      ctx.tools.register({
        name,
        description: tool.description,
        parameters: tool.inputSchema,
        output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
        async execute(args, exec) {
          if (!tool.annotations?.readOnlyHint) {
            const answer = await ctx
              .get('approval')
              ?.request({
                agent: exec.agent,
                toolName: name,
                callId: exec.callId,
                signal: exec.signal,
                reason: 'This action writes a Dosi record.',
              })
            if (answer !== 'allowed-once') throw new Error('Dosi action requires approval')
          }
          const session = await forAgent(exec.agent)
          const result = await session.client.callTool({ name: tool.name, arguments: args }, { signal: exec.signal })
          const text = result.content
            .filter((b) => b.type === 'text')
            .map((b) => b.text)
            .join('\n')
          if (result.isError) throw new Error(text)
          return text
        },
      })
    }
  } finally {
    await catalog?.close()
    await rm(root, { recursive: true, force: true })
  }
}
