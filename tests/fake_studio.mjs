// A Datus Studio for tests: OAuth with client registration and an MCP server
// that knows who asks, over HTTPS with a certificate of its own.
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { join } from 'node:path'

const USERS = { lin: { name: 'Lin Xiao', email: 'lin@example.com' }, sam: { name: 'Sam Reed', email: 'sam@example.com' } }

export async function fakeStudio(dir) {
  const cert = join(dir, 'studio.pem')
  const key = join(dir, 'studio.key')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' })
  /** `user` is the account the browser is signed in with; `answer` is what it says to the consent page. */
  const studio = { cert, user: 'lin', answer: 'approve', registers: true, tokens: new Map(), problems: [] }
  const codes = new Map()
  const server = createServer({ cert: readFileSync(cert), key: readFileSync(key) }, async (req, res) => {
    const { origin } = studio
    const url = new URL(req.url, origin)
    let body = ''
    for await (const chunk of req) body += chunk
    const send = (status, value, headers = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(value === undefined ? '' : JSON.stringify(value))
    const grant = () => {
      const access_token = randomUUID()
      return { access_token, token_type: 'Bearer', expires_in: 900, scope: 'context.read', refresh_token: randomUUID() }
    }
    // As the official site's firewall does.
    if (!req.headers['user-agent']) return send(403)
    switch (url.pathname) {
      case '/.well-known/oauth-protected-resource':
      case '/.well-known/oauth-protected-resource/mcp':
        return send(200, { resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ['context.read'] })
      case '/.well-known/oauth-authorization-server':
        return send(200, {
          issuer: origin, authorization_endpoint: `${origin}/oauth/authorize`, token_endpoint: `${origin}/oauth/token`,
          ...(studio.registers ? { registration_endpoint: `${origin}/oauth/register` } : {}),
          response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
          token_endpoint_auth_methods_supported: ['none'], code_challenge_methods_supported: ['S256'],
          authorization_response_iss_parameter_supported: true, scopes_supported: ['context.read'],
        })
      case '/oauth/register':
        return send(201, { ...JSON.parse(body), client_id: `${origin}/oauth/clients/${randomUUID()}` })
      case '/oauth/authorize': {
        if (studio.answer === 'wait') return res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Allow?</h1>')
        const back = new URL(url.searchParams.get('redirect_uri'))
        back.searchParams.set('state', url.searchParams.get('state'))
        back.searchParams.set('iss', origin)
        if (studio.answer === 'deny') back.searchParams.set('error', 'access_denied')
        else {
          const code = randomUUID()
          codes.set(code, { user: studio.user, challenge: url.searchParams.get('code_challenge') })
          back.searchParams.set('code', code)
        }
        return res.writeHead(302, { location: back.href }).end()
      }
      case '/oauth/token': {
        const form = new URLSearchParams(body)
        const code = codes.get(form.get('code'))
        codes.delete(form.get('code'))
        if (!code || createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== code.challenge) return send(400, { error: 'invalid_grant' })
        const tokens = grant()
        studio.tokens.set(tokens.access_token, code.user)
        return send(200, tokens)
      }
      case '/mcp': {
        const user = studio.tokens.get(req.headers.authorization?.slice(7))
        if (!user) return send(401, undefined, { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="context.read"` })
        if (req.method !== 'POST') return send(405)
        const { id, method, params } = JSON.parse(body)
        if (id === undefined) return send(202)
        const answers = {
          initialize: () => ({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'studio', version: '1' } }),
          'tools/list': () => ({ tools: [{ name: 'get_current_user', description: 'Who is signed in', inputSchema: { type: 'object', properties: {} } }] }),
          'tools/call': () => ({ content: [{ type: 'text', text: USERS[user].name }], structuredContent: { ...USERS[user], id: user, external_id: null, server: `${origin}/mcp`, scopes: ['context.read'] } }),
        }
        return send(200, { jsonrpc: '2.0', id, ...(answers[method] ? { result: answers[method]() } : { error: { code: -32601, message: 'Method not found' } }) })
      }
      default:
        return send(404)
    }
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  studio.origin = `https://localhost:${server.address().port}`
  studio.close = () => { server.closeAllConnections(); server.close() }
  return studio
}
