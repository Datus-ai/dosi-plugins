// A model for tests/dsh_e2e.mjs: makes the tool calls listed in
// DOSI_E2E_STEPS, one per step, and logs each request it gets.
import { appendFileSync, readFileSync } from 'node:fs'

const { LlmAdapter, ReasoningEffortId, ToolCallId } = await import(process.env.DOSI_E2E_LLM)
const OFF = ReasoningEffortId('off')
const steps = JSON.parse(readFileSync(process.env.DOSI_E2E_STEPS, 'utf8'))
let made = 0

class Scripted extends LlmAdapter {
  async resolveModel(provider, id) {
    return { provider, id, name: id, reasoning: { efforts: [{ id: OFF, name: 'Off' }], defaultEffort: OFF } }
  }

  async * stream({ tools, messages }) {
    appendFileSync(process.env.DOSI_E2E_LOG, `${JSON.stringify({ tools: (tools ?? []).map(t => t.name), messages })}\n`)
    // The request for a session title has no tools.
    const step = tools?.length ? steps[made++] : undefined
    let block = { type: 'text', text: 'done' }
    let delta = { type: 'text-delta', index: 0, text: 'done' }
    if (step) {
      const id = ToolCallId(`call-${made}`)
      const args = JSON.stringify(step.arguments)
      block = { type: 'tool-call', id, name: step.name, arguments: args }
      delta = { type: 'tool-call-delta', index: 0, id, name: step.name, argumentsDelta: args }
    }
    yield { type: 'block-start', index: 0, blockType: block.type }
    yield delta
    yield { type: 'block-end', index: 0, block }
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
    yield { type: 'finish', reason: { kind: step ? 'tool-calls' : 'stop' } }
  }
}

export const name = 'dosi-e2e-llm'
export const inject = ['llm']
export function apply(ctx) {
  ctx.llm.registerAdapter(['dosi-e2e'], new Scripted())
}
