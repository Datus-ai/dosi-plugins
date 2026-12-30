import { describe, expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

function host(on: On) {
  on('session.root', () => ({ value: '/tmp/test' }))
  on('ui.status', () => ({ value: undefined }))
  on('command.register', () => ({ value: undefined }) as never)
  on('process.run', (_$, e) => {
    const command = e.argv.slice(3).join(' ')
    const models = [{ datasource: 'local', name: 'one', id: '123', metrics: 2, declared_metrics: 3 }]
    const body =
      command === 'metrics'
        ? [{ name: 'total', description: 'Visible' }]
        : command === 'lineage total'
          ? { url: 'file:///tmp/test.html#path=metric:total', file: '/tmp/test.html' }
          : command === 'lineage'
            ? { choose_model: models }
            : { models }
    return {
      value: {
        exitCode: 0,
        stdout: JSON.stringify(body),
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
}
const command = ($: { command: { run: (i: never) => Promise<{ text?: string }> } }, args: string) =>
  $.command.run({
    command: 'dosi',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 120 },
  } as never)

describe('Dosi commands', () => {
  test('select a model from the project', async ($, on) => {
    host(on)
    expect((await command($ as never, '')).text).toContain('local/one')
    expect((await command($ as never, '')).text).toContain('2 metrics · 3 declared')
    expect((await command($ as never, 'lineage')).text).toContain('model=123')
  })
  test('render the metric list and offline file', async ($, on) => {
    host(on)
    expect((await command($ as never, 'metrics')).text).toContain('total · Visible')
    expect((await command($ as never, 'lineage total')).text).toContain('test.html#path=metric:total')
  })
})
