import type { EngineInterface, Register } from 'claude-code'

/** The host process handles the private session. No credential reaches the UI. */
async function show($: EngineInterface, args: string[]): Promise<string> {
  const root = await $.session.root()
  const result = await $.process.run(['python3', $.plugin.root + '/hooks/host.py', 'command', ...args], {
    cwd: root,
    env: { CLAUDE_PROJECT_DIR: root },
    timeoutMs: 25000,
  })
  if (result.exitCode !== 0) return 'Dosi unavailable. Check setup and reconnect.'
  const value = JSON.parse(result.stdout)
  if (value.choose_model) return 'Choose model=<id>\n' + render(value.choose_model)
  if (value.url) return 'Open lineage: ' + value.url + '\nLocal file: ' + value.file
  if (value.models) {
    $.ui.status('Dosi · ' + value.models.length + ' models')
    return value.models.length ? render(value.models) : 'No models yet. ' + (value.paths?.models ?? '')
  }
  if (Array.isArray(value))
    return (
      value.map((m) => [m.name, m.display_name, m.kind, m.description].filter(Boolean).join(' · ')).join('\n') ||
      'No metrics yet.'
    )
  return JSON.stringify(value)
}

function render(models: { datasource: string; name: string; id: string; metrics: number; declared_metrics?: number; error?: string }[]) {
  return models
    .map((m) =>
      [
        m.datasource + '/' + m.name,
        'model=' + m.id,
        m.error || m.metrics + ' metrics',
        m.declared_metrics != null && m.declared_metrics + ' declared',
      ].filter(Boolean).join(' · '),
    )
    .join('\n')
}

export const register: Register = (on) => {
  on('session.start', async ($, _e, next) => {
    await $.command.register({
      name: 'dosi',
      description: 'View project status, list metrics or open the offline lineage page',
      argumentHint: '[metrics | lineage [metric] | refresh] [model=<id>]',
    })
    await show($, ['status']).catch(() => {})
    return next(_e)
  })
  on('command.run', { command: 'dosi' }, async ($, e) => {
    const args = e.args.trim().split(/\s+/).filter(Boolean)
    if (args.length && !['metrics', 'lineage', 'refresh', 'status'].includes(args[0] ?? ''))
      return { text: 'Use /dosi metrics, /dosi lineage [metric] or /dosi refresh.' }
    return { text: await show($, args.length ? args : ['status']) }
  })
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if (['Write', 'Edit', 'MultiEdit'].includes(String(e.tool))) await show($, ['status']).catch(() => {})
    return result
  }).catch(($, e, next) => next(e))
}
