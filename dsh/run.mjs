// Run one of the plugin's programs without stopping the DSH process, which
// serves every session.
import { spawn } from 'node:child_process'

/**
 * Its exit status (null when it did not finish) and output. After `timeout` the
 * whole process group is ended: ending only the shell would leave what it runs.
 */
export function run(command, args, { cwd, env = process.env, input = '', timeout }) {
  return new Promise(resolve => {
    const child = spawn(command, args, { cwd, env, detached: true })
    const timer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL') } catch { /* it just ended */ }
    }, timeout)
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', text => { stdout += text })
    child.stderr.setEncoding('utf8').on('data', text => { stderr += text })
    const end = status => {
      clearTimeout(timer)
      resolve({ status, stdout, stderr })
    }
    child.on('error', () => end(null))
    child.on('close', end)
    // It may exit without reading its input.
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}
