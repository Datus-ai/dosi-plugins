// DSH authorizes the session. Only its backend can use the private API.
import { basename, relative } from 'node:path'

/** The folder a session works in and whose client to use; undefined for an unknown session. */
async function projectOf(ctx, sessionId) {
  const live = ctx.get('sessions')?.get(sessionId)
  if (live) {
    const root = ctx.get('sandboxPolicy')?.resolve({ session: live }).workspaceRoot
    return root && { root, client: sessionId }
  }
  const stored = await ctx.get('sessionPersistence')?.stat(sessionId)
  if (!stored) return undefined
  const root =
    ctx.get('sessionProjections')?.getProjectionsFromCache(stored.header, ['workingDirectory'])?.values
      .workingDirectory ?? stored.header.cwd
  // DSH never disposes a stored session. All of a folder's share one client.
  return root && { root, client: 'stored:' + root }
}

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } })

export function servePage(ctx, session, setup = { status: 'ready' }) {
  function route(path, method, handle) {
    ctx.connection.fetch.register({
      path: '/api/dosi.' + path,
      methods: [method],
      requestBody: 'buffered',
      async fetch(request) {
        try {
          if (method === 'POST' && !request.headers.get('content-type')?.startsWith('application/json'))
            return reply({ error: 'JSON expected' }, 415)
          const query = method === 'GET' ? Object.fromEntries(new URL(request.url).searchParams) : await request.json()
          const id = String(query.session ?? '')
          const project = id && (await projectOf(ctx, id))
          if (!project) return reply({ error: 'unknown session' }, 404)
          if (setup.status !== 'ready') return reply(setup)
          const { root, client } = project
          const { api } = await session(client, root)
          return await handle(api, query, root, request.signal)
        } catch (error) {
          return reply({ error: error.message }, error.status ?? 503)
        }
      },
    })
  }

  route('page', 'GET', async (api, query, root, signal) => {
    const project = await api('project', undefined, signal)
    const { models } = project
    const model = models.find((m) => m.id === query.model) ?? models[0]
    // Keep diagnostics and working panels visible when one list cannot load.
    const list = (path) =>
      api(path, undefined, signal).then(
        (rows) => ({ rows }),
        (err) => ({ rows: [], error: err.message }),
      )
    const [connections, check, decisions, metrics] = await Promise.all([
      list('connections'),
      project.paths ? api('project/validate', {}, signal) : null,
      project.paths ? list('decisions') : { rows: [] },
      model && !model.error ? list('metrics?model=' + encodeURIComponent(model.id)) : { rows: [] },
    ])
    return reply({
      status: 'ready',
      project: basename(root),
      modelsPath: project.paths?.models,
      models,
      model,
      metrics: metrics.rows,
      metricError: metrics.error,
      connections: connections.rows,
      connectionError: connections.error,
      decisions: decisions.rows,
      decisionError: decisions.error,
      check: check && {
        valid: check.valid,
        models_valid: check.models_valid,
        findings: check.findings.map(issue => ({ ...issue, files: issue.files.map(file => relative(root, file)) })),
      },
      canExport: !!project.paths && !model?.error,
    })
  })
  route('lineage', 'GET', async (api, { model }, root, signal) => {
    const html = await api('models/' + encodeURIComponent(model) + '/lineage.html', undefined, signal)
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:",
        'Referrer-Policy': 'no-referrer',
      },
    })
  })
  route('decision', 'GET', async (api, { name, log }, root, signal) => {
    const path = 'decisions/' + encodeURIComponent(name)
    const [detail, runs] = await Promise.all([
      api(path, undefined, signal),
      api(path + '/runs' + (log ? '?log=' + encodeURIComponent(log) : ''), undefined, signal),
    ])
    if (detail.digest !== runs.digest) return reply({ error: 'changed' }, 409)
    return reply({ detail, ...runs })
  })
  route('try', 'POST', async (api, { name, session, ...body }, root, signal) =>
    reply(await api('decisions/' + encodeURIComponent(name) + '/trial', body, signal)),
  )
}
