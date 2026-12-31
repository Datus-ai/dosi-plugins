// The Dosi page of DSH's right sidebar: connections, model errors, metrics,
// datasets, lineage, decisions and the ontology's concepts of the session's
// project, from page.mjs. Read-only: a decision can be tried with other
// parameters, which keeps nothing. And the Datus Studio account, from
// studio.mjs: its address, who is signed in, sign-in and sign-out.
//
// Written in the form DSH's module loader takes, so there is no build step: a
// factory with a synchronous `require`, and React without JSX.
window.__ModuleLoader__.load({ id: '@datus/dsh-dosi-semantic-layer', factory: require => {
  const { createElement: h, useCallback, useEffect, useRef, useState } = require('react')

  const ID = '@datus/dsh-dosi-semantic-layer'
  const KIND = 'dosi'
  const NS = 'dosi'
  /** Check the workspace while its sidebar is visible. */
  const POLL_MS = 5000
  /** And while the user signs in to Studio in another tab. */
  const SIGN_IN_POLL_MS = 1000
  /** Rows drawn before "show more": a Hub model can have thousands. */
  const PAGE_ROWS = 100

  const en = {
    lineage: 'Lineage',
    moved: 'Changed subjects',
    guide: 'Build reusable metrics, semantic models, ontologies and data decisions',
    loading: 'Reading the project…',
    failed: 'The project could not be read: {reason}',
    refresh: 'Refresh',
    installing: 'Dosi is downloading. This page fills in when it is ready.',
    startFailed: 'Dosi could not start. Check the download source and permissions, then reload the plugin.',
    connections: 'Connections',
    noConnections: 'No connection yet. Ask in the chat: “connect dosi to my data”.',
    connectionReady: 'Configured',
    connectionMissing: 'Not set: {names}',
    connectionProblem: 'Not usable: {code}',
    default: 'default',
    model: 'Model',
    noModel: 'No model yet. Ask a question about your data in the chat, and the agent builds one.',
    modelOk: 'No errors',
    decisionErrors: 'Models passed. Check the decision rules.',
    modelErrors: 'Model validation failed',
    error: 'Error',
    warning: 'Warning',
    info: 'Info',
    declared: 'Declared metrics: {count}',
    metrics: 'Metrics',
    search: 'Search names and descriptions',
    more: 'Show more ({n} left)',
    'kind.metric': 'metric',
    'kind.dataset': 'dataset',
    'kind.table': 'table',
    decisions: 'Decisions',
    concepts: 'Concepts',
    tree: 'Decision tree',
    yes: 'yes',
    no: 'no',
    try: 'Try other values',
    tryHint: 'Nothing is saved, and it does not count as a production run.',
    tryData: 'Data',
    tryFresh: 'Query a connection',
    tryDay: 'As of',
    tryRun: 'Try',
    trying: 'Deciding…',
    tryPrograms: 'Run the Python functions in {names}, with my permissions on this computer',
    tryStale: 'The decision has just changed. Look at it again, then try.',
    reads: 'Metrics it reads',
    oldRule: 'earlier rule',
    studioAbout: 'Optional: shared metrics, alerts and published agents of your team.',
    studioSignedOut: 'Not signed in',
    studioSigningIn: 'Finish signing in in the browser tab that opened',
    studioStarting: 'Starting the sign-in…',
    studioConnecting: 'Connecting…',
    studioSignedIn: 'Signed in',
    studioExpired: 'The sign-in has expired or belongs to another address. Sign in again.',
    studioUnavailable: 'Studio cannot be reached. Restart DeepSeek Harness to try again, or sign in again.',
    studioUnsupported: 'Signing in here needs DeepSeek Harness 0.3 or later.',
    studioNameTaken: 'The DeepSeek Harness settings already have an MCP server named “datus”. Remove it there to sign in here.',
    studioFailed: 'The sign-in did not complete. Try again.',
    studioHere: 'Use a browser on the computer that runs DeepSeek Harness.',
    signIn: 'Sign in',
    signOut: 'Sign out',
    switchUser: 'Switch account',
    switchHint: 'Studio takes the account your browser is signed in with. For another one, first sign out in Studio:',
    openSignIn: 'Open the sign-in page',
    cancel: 'Cancel',
    address: 'Studio address',
    changeAddress: 'Change address',
    save: 'Save',
    checking: 'Checking…',
    useOfficial: 'Use the official site',
    addressHint: 'The HTTPS address of your Studio. Codex and Claude Code on this computer use the same one to transfer models.',
    addressSignsOut: 'Another address signs you out.',
    'studio.invalid_address': 'That is not a Studio address. It looks like https://datus.example.com:8443, without a path.',
    'studio.not_studio': 'No Datus Studio with sign-in for agents answers there.',
    'studio.untrusted_certificate': 'The certificate of this address is not trusted on this computer.',
    'studio.unreachable': 'This address cannot be reached.',
    'studio.not_saved': 'The address could not be saved in ~/.config/dosi/datus_host.',
    'studio.untrusted_setting': '~/.config/dosi/datus_host is not usable: it must hold one HTTPS address, belong to you and be writable by you only. Saving an address here replaces it.',
    'studio.no_registration': 'This Studio does not accept sign-ins from DeepSeek Harness yet. Its administrator has to update it.',
  }
  const zh = {
    lineage: '血缘',
    moved: '结果有变化的主体',
    guide: '构建可复用的指标、语义模型、本体和数据决策',
    loading: '正在读取项目…',
    failed: '没能读取项目：{reason}',
    refresh: '刷新',
    installing: '正在下载 Dosi，完成后这里会自动显示内容。',
    startFailed: 'Dosi 启动失败。请检查下载源和权限，然后重新加载插件。',
    connections: '数据连接',
    noConnections: '还没有数据连接。在对话里说“用 dosi 连接我的数据”。',
    connectionReady: '已配置',
    connectionMissing: '还没设置：{names}',
    connectionProblem: '不能使用：{code}',
    default: '默认',
    model: '模型',
    noModel: '还没有模型。在对话里问一个数据问题，Agent 会建好模型。',
    modelOk: '没有错误',
    decisionErrors: '模型校验通过，决策规则有错误',
    modelErrors: '模型校验未通过',
    error: '错误',
    warning: '警告',
    info: '提示',
    declared: '声明指标数 {count}',
    metrics: '指标',
    search: '搜索名称和说明',
    more: '显示更多（还有 {n} 个）',
    'kind.metric': '指标',
    'kind.dataset': '数据集',
    'kind.table': '表',
    decisions: '决策',
    concepts: '业务概念',
    tree: '决策树',
    yes: '是',
    no: '否',
    try: '换参数试算',
    tryHint: '试算不会保存，也不算正式执行。',
    tryData: '数据',
    tryFresh: '查询数据连接',
    tryDay: '截止日期',
    tryRun: '试算',
    trying: '正在计算…',
    tryPrograms: '允许以我的权限在这台电脑上运行 {names} 里的 Python 函数',
    tryStale: '这个决策刚刚改过，请看过新的规则再试。',
    reads: '用到的指标',
    oldRule: '旧规则',
    studioAbout: '可选：使用团队共享的指标、告警和已发布的 Agent。',
    studioSignedOut: '未登录',
    studioSigningIn: '请在打开的浏览器标签页里完成登录',
    studioStarting: '正在发起登录…',
    studioConnecting: '正在连接…',
    studioSignedIn: '已登录',
    studioExpired: '登录已过期，或者是另一个地址的登录。请重新登录。',
    studioUnavailable: '连不上 Studio。可以重启 DeepSeek Harness 再试，或者重新登录。',
    studioUnsupported: '在这里登录需要 DeepSeek Harness 0.3 或更高版本。',
    studioNameTaken: 'DeepSeek Harness 设置里已经有一个叫“datus”的 MCP 服务器。先在设置里删掉它，才能在这里登录。',
    studioFailed: '登录没有完成，请重试。',
    studioHere: '请使用运行 DeepSeek Harness 的那台电脑上的浏览器。',
    signIn: '登录',
    signOut: '退出登录',
    switchUser: '切换用户',
    switchHint: 'Studio 会使用浏览器里已登录的账号。要换成别的账号，先在 Studio 里退出：',
    openSignIn: '打开登录页面',
    cancel: '取消',
    address: 'Studio 地址',
    changeAddress: '修改地址',
    save: '保存',
    checking: '正在检查…',
    useOfficial: '使用官方站点',
    addressHint: '填写 Studio 的 HTTPS 地址。这台电脑上的 Codex 和 Claude Code 传输模型时也用这个地址。',
    addressSignsOut: '换成别的地址会退出当前登录。',
    'studio.invalid_address': '这不是有效的 Studio 地址。格式类似 https://datus.example.com:8443，不带路径。',
    'studio.not_studio': '这个地址上没有支持 Agent 登录的 Datus Studio。',
    'studio.untrusted_certificate': '这台电脑不信任该地址的证书。',
    'studio.unreachable': '连不上这个地址。',
    'studio.not_saved': '没能把地址保存到 ~/.config/dosi/datus_host。',
    'studio.untrusted_setting': '~/.config/dosi/datus_host 不能使用：里面应当只有一个 HTTPS 地址，文件属于你，并且只有你能写。在这里保存地址会替换它。',
    'studio.no_registration': '这个 Studio 还不支持从 DeepSeek Harness 登录，需要管理员升级。',
  }

  const CSS = `
.dosi-page { box-sizing: border-box; height: 100%; overflow: auto; padding: 12px 14px 24px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-size: var(--dsh-content-font-size-secondary, 13px); line-height: 1.5; }
.dosi-page *, .dosi-page *::before { box-sizing: border-box; }
.dosi-page button, .dosi-page input, .dosi-page select { font: inherit; color: inherit; }
.dosi-page input[type=search] { width: 100%; padding: 6px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-base); }
.dosi-page .dosi-link { color: var(--dsw-alias-state-business-primary); text-decoration: none; }
.dosi-page .dosi-link:hover { text-decoration: underline; }
.dosi-page button { cursor: pointer; border: 0; background: none; padding: 0; text-align: left; }
.dosi-page button:focus-visible, .dosi-page input:focus-visible, .dosi-page select:focus-visible, .dosi-page summary:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 1px; }
.dosi-top { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dosi-top strong { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; }
.dosi-page .dosi-plain { padding: 2px 8px; border-radius: var(--dsw-radius-sm, 6px); color: var(--dsw-alias-label-secondary); }
.dosi-page .dosi-plain:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dosi-page h3 { margin: 16px 0 4px; font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.dosi-page p { margin: 4px 0; }
.dosi-dim { color: var(--dsw-alias-label-secondary); }
.dosi-line { display: flex; align-items: baseline; gap: 6px; padding: 2px 0; min-width: 0; flex-wrap: wrap; }
.dosi-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; align-self: center; background: #2f9e62; }
.dosi-dot[data-tone=bad] { background: var(--dsw-alias-state-error-primary, #d6453d); }
.dosi-dot[data-tone=warn] { background: #d08a1d; }
.dosi-dot[data-tone=off] { background: var(--dsw-alias-label-tertiary, #999); }
.dosi-studio form { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin: 6px 0; }
.dosi-page .dosi-studio input { flex: 1 1 200px; width: auto; min-width: 0; }
.dosi-studio .dosi-line { gap: 4px 10px; overflow-wrap: anywhere; }
.dosi-page .dosi-link:disabled { opacity: .5; cursor: default; text-decoration: none; }
.dosi-tag { padding: 0 5px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 4px; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dosi-page select { max-width: 100%; padding: 3px 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-base); }
.dosi-issues { margin: 6px 0; padding: 0; list-style: none; }
.dosi-issues li { margin: 0 0 6px; padding: 2px 0 2px 10px; border-left: 2px solid var(--dsw-alias-state-error-primary, #d6453d); overflow-wrap: anywhere; }
.dosi-issues li[data-severity=warning] { border-color: #d08a1d; }
.dosi-issues li[data-severity=info] { border-color: var(--dsw-alias-label-tertiary, #999); }
.dosi-page .dosi-row { display: flex; flex-wrap: wrap; align-items: baseline; padding: 9px 2px; gap: 4px 10px; border-bottom: 1px solid var(--dsw-alias-border-l2); overflow-wrap: anywhere; }
.dosi-page .dosi-row .dosi-link { margin-left: auto; }
.dosi-page .dosi-row .dosi-dim { flex: 1 1 100px; }
.dosi-page .dosi-detail { border-top: 1px solid var(--dsw-alias-border-l2); margin-top: 10px; }
.dosi-page [data-dosi-trial] { margin-top: 12px; padding: 10px; background: var(--dsw-alias-interactive-bg-hover); border-radius: var(--dsw-radius-sm,6px); font-variant-numeric: tabular-nums; }
.dosi-page [data-dosi-trial] code { display:block; }
.dosi-flow { margin: 0; padding: 0; list-style: none; }
.dosi-flow > li { position: relative; padding: 0 0 22px 0; }
.dosi-flow > li:last-child { padding-bottom: 0; }
/* The way down to the next condition, when this one does not hold. */
.dosi-flow > li:not(:last-child)::before { content: ''; position: absolute; left: 10px; top: 8px; bottom: 0; border-left: 1px solid var(--dsw-alias-border-l2); }
.dosi-no { position: absolute; left: 16px; bottom: 2px; font-size: 11px; line-height: 18px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.dosi-cond { position: relative; padding: 5px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-base); overflow-wrap: anywhere; }
.dosi-yes { position: relative; margin-left: 28px; padding: 6px 0 0 34px; }
.dosi-yes::before { content: ''; position: absolute; left: 0; top: 0; width: 28px; height: 22px; border: solid var(--dsw-alias-border-l2); border-width: 0 0 1px 1px; border-bottom-left-radius: 6px; }
.dosi-yes > span { position: absolute; left: 7px; top: 3px; font-size: 11px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary)); }
.dosi-outcome { position: relative; overflow: hidden; padding: 4px 9px; border-radius: var(--dsw-radius-sm, 6px); border: 1px solid var(--dsw-alias-state-business-primary); background: var(--dsw-alias-bg-base); }
.dosi-outcome i { position: absolute; inset: 0 auto 0 0; background: var(--dsw-alias-state-business-primary); opacity: .14; }
.dosi-outcome > div { position: relative; display: flex; flex-wrap: wrap; gap: 0 8px; align-items: baseline; }
.dosi-outcome b { flex: 1; overflow-wrap: anywhere; }
.dosi-outcome small { position: relative; display: block; font-size: 12px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dosi-outcome[data-empty=true] { border-color: var(--dsw-alias-border-l2); }
.dosi-delta { font-weight: 600; color: var(--dsw-alias-state-business-primary); }
.dosi-try { margin-top: 12px; padding: 8px 10px 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); }
.dosi-try > strong { font-size: 13px; }
.dosi-try label { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; margin: 6px 0; }
.dosi-try label > span:first-child { min-width: 72px; }
.dosi-page .dosi-try input:not([type=checkbox]) { width: 130px; }
.dosi-page .dosi-try input[type=checkbox] { width: auto; }
.dosi-page .dosi-try .dosi-consent { flex-wrap: nowrap; align-items: baseline; }
.dosi-page .dosi-go { padding: 4px 14px; border-radius: var(--dsw-radius-sm, 6px); border: 1px solid var(--dsw-alias-state-business-primary); color: var(--dsw-alias-state-business-primary); font-weight: 600; }
.dosi-page .dosi-go:disabled { opacity: .5; cursor: default; }
.dosi-runs li { padding: 4px 0; }
.dosi-runs li + li { border-top: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); }
.dosi-count { margin-right: 10px; white-space: nowrap; }
.dosi-bad { color: var(--dsw-alias-state-error-primary, #d6453d); }
.dosi-page summary { cursor: pointer; color: var(--dsw-alias-label-secondary); }
`

  /** Poll only a visible sidebar. Never run a warehouse query while polling. */
  function useFacts(sessionId, model, visible) {
    const [state, setState] = useState({ facts: null, error: '', busy: true })
    const [round, setRound] = useState(0)

    const key = `${sessionId}\n${model}`
    const refresh = useCallback(() => {
      setState(old=>({...old,busy:true}))
      setRound(n => n + 1)
    }, [])
    useEffect(() => {
      if (!visible) return undefined
      const abort = new AbortController()
      let timer
      const ask = async () => {
        try {
          // Relative to the document, like DSH's own requests: it may be served under a path.
          const response = await fetch(`api/dosi.page?${new URLSearchParams({ session: sessionId, model })}`, { signal: abort.signal })
          const facts = await response.json()
          if (abort.signal.aborted) return
          if (!response.ok) throw new Error(facts.error ?? response.status)
          if (facts.status) {
            setState({ key, facts, error: '', busy: false })
          }
        } catch (error) {
          if (abort.signal.aborted) return

          setState({ facts: null, error: String(error?.message ?? error), busy: false })
        }
        timer = setTimeout(ask, POLL_MS)
      }
      void ask()
      return () => {
        abort.abort()
        clearTimeout(timer)
      }
    }, [key, visible, round])
    return { ...state, facts: state.key===key ? state.facts : null, refresh }
  }

  const Status = ({ tone, children }) => h('div', { className: 'dosi-line' }, h('span', { className: 'dosi-dot', 'data-tone': tone, 'aria-hidden': true }), children)

  function Connections({ facts, t }) {
    return h('section', null,
      h('h3', null, t('connections')),
      facts.connectionError && h(Status, { tone: 'bad' }, h('span', null, facts.connectionError)),
      !facts.connectionError && !facts.connections.length && h('p', { className: 'dosi-dim' }, t('noConnections')),
      facts.connections.map(c => h(Status, { key: c.name, tone: (!c.available || c.missing_env.length) ? 'warn' : 'good' },
        h('span', null, c.name),
        c.type && c.type !== c.name && h('span', { className: 'dosi-dim' }, c.type),
        c.default && facts.connections.length > 1 && h('span', { className: 'dosi-tag' }, t('default')),
        h('span', { className: 'dosi-dim' }, (c.available && !c.missing_env.length) ? t('connectionReady')
          : c.missing_env.length ? t('connectionMissing', { names: c.missing_env.join(', ') }) : t('connectionProblem', { code: c.type })))))
  }

  /** The Studio account, asked for while the page is visible and more often while the user signs in. */
  function useStudio(visible) {
    const [state, setState] = useState({ account: null, busy: '', error: '' })
    const latest = useRef(0)
    const signingIn = state.account?.phase === 'signing_in' || state.account?.phase === 'connecting'
    const send = useCallback(async (body, signal) => {
      // An answer to an earlier request says nothing about what came after it.
      const turn = ++latest.current
      const response = await fetch('api/dosi.studio', body
        ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { signal })
      const account = await response.json()
      if (!response.ok) throw new Error(account.error ?? response.status)
      if (turn === latest.current) setState(s => ({ ...s, account }))
      return account
    }, [])
    useEffect(() => {
      if (!visible || state.busy) return undefined
      const abort = new AbortController()
      let timer
      const ask = async () => {
        await send(undefined, abort.signal).catch(() => {})
        if (!abort.signal.aborted) timer = setTimeout(ask, signingIn ? SIGN_IN_POLL_MS : POLL_MS)
      }
      void ask()
      return () => {
        abort.abort()
        clearTimeout(timer)
      }
    }, [visible, signingIn, state.busy, send])
    const act = async (action, rest) => {
      setState(s => ({ ...s, busy: action, error: '' }))
      try {
        const account = await send({ action, ...rest })
        setState(s => ({ ...s, busy: '' }))
        return account
      } catch (error) {
        setState(s => ({ ...s, busy: '', error: String(error?.message ?? error) }))
        return null
      }
    }
    const forget = () => setState(s => ({ ...s, error: '' }))
    return { ...state, act, forget }
  }

  /** Datus Studio: which one, who is signed in, and the ways to change either. */
  function StudioAccount({ visible, t }) {
    const { account, busy, error, act, forget } = useStudio(visible)
    const [address, setAddress] = useState(null)
    if (!account) return null
    const { phase, user, origin, site } = account
    const says = code => t(`studio.${code}`) === `studio.${code}` ? code : t(`studio.${code}`)
    const signIn = async () => {
      const started = await act('sign-in')
      // The link stays for a browser that blocks this.
      if (started?.url) window.open(started.url, '_blank', 'noopener')
    }
    const save = async event => {
      event.preventDefault()
      if (await act('address', { address })) setAddress(null)
    }
    const link = (label, onClick) => h('button', { type: 'button', className: 'dosi-link', disabled: Boolean(busy), onClick }, label)
    const page = href => h('a', { className: 'dosi-link', href, target: '_blank', rel: 'noopener noreferrer' }, new URL(href).host)
    const [tone, status] = {
      signed_in: ['good', user ? '' : t('studioSignedIn')],
      signing_in: ['warn', t(account.url ? 'studioSigningIn' : 'studioStarting')],
      connecting: ['warn', t('studioConnecting')],
      expired: ['warn', t('studioExpired')],
      unavailable: ['bad', t('studioUnavailable')],
      unsupported: ['off', t('studioUnsupported')],
      name_taken: ['warn', t('studioNameTaken')],
    }[phase] ?? ['off', t('studioSignedOut')]
    const signedIn = ['signed_in', 'connecting', 'expired', 'unavailable'].includes(phase)
    return h('section', { className: 'dosi-studio', 'data-dosi-studio': phase },
      h('h3', null, 'Datus Studio'),
      h(Status, { tone },
        user && h('b', null, user.name || user.email),
        user?.name && user.email && h('span', { className: 'dosi-dim' }, user.email),
        status && h('span', { className: 'dosi-dim' }, busy === 'sign-in' ? t('studioStarting') : status)),
      phase === 'signed_out' && h('p', { className: 'dosi-dim' }, t('studioAbout')),
      origin && address === null && h('div', { className: 'dosi-line' }, page(origin),
        phase !== 'signing_in' && link(t('changeAddress'), () => setAddress(origin))),
      account.error && h('p', { className: 'dosi-bad' }, says(account.error)),
      !origin && address === null && link(t('changeAddress'), () => setAddress(site)),
      address !== null && h('form', { onSubmit: save },
        h('input', { value: address, 'aria-label': t('address'), placeholder: 'https://datus.example.com:8443', autoFocus: true, spellCheck: false,
          disabled: Boolean(busy), onChange: e => setAddress(e.target.value) }),
        h('button', { type: 'submit', className: 'dosi-go', disabled: Boolean(busy) || !address.trim() }, t(busy === 'address' ? 'checking' : 'save')),
        address !== site && link(t('useOfficial'), () => setAddress(site)),
        link(t('cancel'), () => { setAddress(null); forget() }),
        h('span', { className: 'dosi-dim' }, t('addressHint'), signedIn && ` ${t('addressSignsOut')}`)),
      error ? h('p', { className: 'dosi-bad', role: 'alert' }, says(error))
        : account.failed && !busy && h('p', { className: 'dosi-bad', role: 'alert' }, t('studioFailed')),
      address === null && h('div', { className: 'dosi-line' },
        phase === 'signing_in' && account.url && h('a', { className: 'dosi-link', href: account.url, target: '_blank', rel: 'noopener noreferrer' }, t('openSignIn')),
        phase === 'signing_in' && link(t('cancel'), () => act('cancel')),
        ['signed_out', 'expired', 'unavailable'].includes(phase) && origin && h('button', { type: 'button', className: 'dosi-go', disabled: Boolean(busy), onClick: signIn }, t('signIn')),
        phase === 'signed_in' && link(t('switchUser'), signIn),
        signedIn && link(t('signOut'), () => act('sign-out'))),
      phase === 'signing_in' && h('p', { className: 'dosi-dim' }, t('studioHere')),
      phase === 'signing_in' && user && h('p', { className: 'dosi-dim' }, t('switchHint'), ' ', page(origin)))
  }

  const Issues = ({ issues, t }) =>
    h(
      'ul',
      { className: 'dosi-issues' },
      issues.map((issue, i) =>
        h(
          'li',
          { key: i, 'data-severity': issue.severity },
          h('strong', null, t(issue.severity) + ' '),
          issue.code && h('code', null, issue.code + ' '),
          issue.files?.length > 0 && h('div', null, h('code', null, issue.files.join(', '))),
          issue.location && h('b', null, `${issue.location}: `),
          issue.message,
          issue.hint && h('div', { className: 'dosi-dim' }, issue.hint),
        ),
      ),
    )

  function Model({ facts, onModel, t }) {
    const { model, models, check } = facts
    const warnings = check?.findings?.some(issue => issue.severity === 'warning')
    const tone = !check ? 'off' : !check.valid ? 'bad' : warnings ? 'warn' : 'good'
    return h(
      'section',
      null,
      h('h3', null, t('model')),
      !model && h('p', { className: 'dosi-dim' }, t('noModel')),
      !model && facts.modelsPath && h('code', null, facts.modelsPath),
      models.length > 1 &&
        h(
          'select',
          { value: model.id, 'aria-label': t('model'), onChange: e => onModel(e.target.value) },
          models.map(m => h('option', { key: m.id, value: m.id }, m.datasource + ' / ' + m.name)),
        ),
      models.length === 1 && h('span', null, model.datasource + ' / ' + model.name),
      model && check &&
        h(Status, { tone }, t(check.valid ? 'modelOk' : check.models_valid ? 'decisionErrors' : 'modelErrors')),
      model?.error && h('p', { role: 'alert' }, model.error),
      check?.findings?.length > 0 && h(Issues, { issues: check.findings, t }),
    )
  }

  function Flow({ tree, counts, t }) {
    function branch(at) {
      if (at.then) return h(Flow, { tree: at.then, counts, t })
      const count = counts?.nodes[at.id] ?? 0
      const delta = counts?.before ? count - (counts.before[at.id] ?? 0) : 0
      return h(
        'div',
        { className: 'dosi-outcome', 'data-empty': counts && count === 0 },
        counts?.total > 0 && h('i', { style: { width: (100 * count) / counts.total + '%' } }),
        h(
          'div',
          null,
          h('b', null, at.outcome?.name),
          counts && h('span', null, String(count)),
          delta !== 0 && h('span', { className: 'dosi-delta' }, (delta > 0 ? '+' : '') + delta),
        ),
      )
    }
    if (tree.outcome) return branch(tree)
    return h(
      'ol',
      { className: 'dosi-flow' },
      tree.branches.map(b =>
        h(
          'li',
          { key: b.id },
          h('div', { className: 'dosi-cond' }, h('code', null, b.if)),
          h('div', { className: 'dosi-yes' }, h('span', null, t('yes')), branch(b)),
          h('span', { className: 'dosi-no' }, t('no')),
        ),
      ),
      tree.else && h('li', { key: 'else' }, branch(tree.else)),
    )
  }

  function Decision({ sessionId, rule, t }) {
    const [view, setView] = useState(null)
    const [log, setLog] = useState('')
    const [day, setDay] = useState(() => new Date().toLocaleDateString('sv'))
    const [params, setParams] = useState({})
    const [allowed, setAllowed] = useState(false)
    const [trial, setTrial] = useState(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    useEffect(() => {
      const controller = new AbortController()
      const args = new URLSearchParams({ session: sessionId, name: rule.name, log })
      setView(null)
      setTrial(null)
      setError('')
      fetch('api/dosi.decision?' + args, { signal: controller.signal })
        .then(async response => {
          const out = await response.json()
          if (!response.ok) throw new Error(out.error)
          if (out.digest !== rule.digest) throw new Error(t('tryStale'))
          if (!controller.signal.aborted) setView(out)
        })
        .catch(e => {
          if (!controller.signal.aborted) setError(e.message)
        })
      return () => controller.abort()
    }, [sessionId, rule.name, rule.digest, log])
    if (!view) return h('p', { role: error ? 'alert' : undefined }, error || t('loading'))
    const { detail, history, statistics } = view
    const counts = trial ? { ...trial.candidate, before: trial.baseline.nodes } : statistics
    const run = async e => {
      e.preventDefault()
      setBusy(true)
      setTrial(null)
      setError('')
      try {
        const resp = await fetch('api/dosi.try', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            session: sessionId,
            name: rule.name,
            digest: rule.digest,
            params,
            ...(log ? { log } : { as_of: day, allow_query: true }),
            allow_program: allowed,
          }),
        })
        const out = await resp.json()
        if (!resp.ok) throw new Error(out.error)
        setTrial(out)
      } catch (err) {
        setError(err.message)
      } finally {
        setBusy(false)
      }
    }
    return h(
      'section',
      { className: 'dosi-detail' },
      h('p', null, detail.subject, ' · ', detail.digest.split(':').at(-1).slice(0, 10)),
      detail.metrics?.length > 0 && h('p', null, t('reads'), ' · ', detail.metrics.join(', ')),
      h('h4', null, t('tree')),
      h(Flow, { tree: detail.tree, counts, t }),
      h(
        'form',
        { className: 'dosi-try', onSubmit: run },
        h('strong', null, t('try')),
        detail.params.map(p =>
          h(
            'label',
            { key: p.name },
            h('code', null, p.name),
            h('input', {
              'aria-label': p.name,
              disabled: busy,
              value: params[p.name] ?? statistics?.params?.[p.name] ?? p.default,
              type: typeof p.default === 'number' ? 'number' : 'text',
              min: p.range?.[0],
              max: p.range?.[1],
              step: 'any',
              required: true,
              onChange: e => {
                setTrial(null)
                setParams({ ...params, [p.name]: e.target.value })
              },
            }),
            p.range && h('small', null, p.range.join(' – ')),
          ),
        ),
        h(
          'label',
          null,
          t('tryData'),
          h(
            'select',
            {
              value: log,
              disabled: busy,
              onChange: e => {
                setParams({})
                setLog(e.target.value)
              },
            },
            h('option', { value: '' }, t('tryFresh')),
            history.runs.map(r =>
              h(
                'option',
                { key: r.log, value: r.log, disabled: r.digest !== detail.digest },
                r.as_of +
                  ' · ' +
                  (r.label || r.log.split('/').at(-1)) +
                  (r.digest === detail.digest ? '' : ' · ' + t('oldRule')),
              ),
            ),
          ),
        ),
        !log &&
          h(
            'label',
            null,
            t('tryDay'),
            h('input', {
              type: 'date',
              value: day,
              disabled: busy,
              required: true,
              onChange: e => {
                setTrial(null)
                setDay(e.target.value)
              },
            }),
          ),
        detail.programs?.length > 0 &&
          h(
            'label',
            null,
            h('input', { type: 'checkbox', checked: allowed, onChange: e => setAllowed(e.target.checked) }),
            t('tryPrograms', { names: detail.programs.join(', ') }),
          ),
        h('p', { className: 'dosi-dim' }, t('tryHint')),
        h(
          'button',
          { type: 'submit', className: 'dosi-go', disabled: busy || (detail.programs?.length > 0 && !allowed) },
          t(busy ? 'trying' : 'tryRun'),
        ),
        error && h('p', { role: 'alert' }, error),
        trial &&
          h(
            'div',
            { 'data-dosi-trial': 'ready' },
            ...trial.candidate.counts.map(c =>
              h(
                'div',
                { key: c.outcome },
                c.outcome +
                  ' · ' +
                  (trial.baseline.counts.find(b => b.outcome === c.outcome)?.count ?? 0) +
                  ' → ' +
                  c.count,
              ),
            ),
            h('p', null, t('moved') + ' ' + trial.differences[0].moved_total),
            trial.differences[0].samples.map((s, i) => h('code', { key: i }, JSON.stringify(s.key))),
          ),
      ),
      ...history.runs.slice(0, 10).map(r =>
        h(
          'p',
          { key: r.log, className: 'dosi-dim' },
          r.as_of +
            ' · ' +
            (r.digest === detail.digest ? r.digest.split(':').at(-1).slice(0, 10) : t('oldRule')) +
            ' · ' +
            Object.entries(r.counts)
              .map(([k, v]) => k + ' ' + v)
              .join(', '),
        ),
      ),
    )
  }

  function Browser({ facts, sessionId, t }) {
    const [search, setSearch] = useState('')
    const [selected, setSelected] = useState('')
    const [revision, refresh] = useState(0)
    const rule = facts.decisions.find(d => d.name === selected)
    const href = 'api/dosi.lineage?' + new URLSearchParams({ session: sessionId, model: facts.model.id })
    const open = (label, hash = '') =>
      h('a', { className: 'dosi-link', href: href + hash, target: '_blank', rel: 'noopener noreferrer' }, label)
    const rows = facts.metrics.filter(m =>
      (m.name + ' ' + (m.description ?? '')).toLowerCase().includes(search.toLowerCase()),
    )
    const [limit, setLimit] = useState(PAGE_ROWS)
    return h(
      'section',
      null,
      facts.canExport &&
        h(
          'div',
          { className: 'dosi-line' },
          open(t('lineage')),
          facts.model.has_ontology && open(t('concepts'), '#view=concepts'),
        ),
      h('h3', null, t('metrics') + (facts.metricError ? '' : ' ' + facts.metrics.length)),
      facts.model.declared_metrics != null &&
        h('p', { className: 'dosi-dim' }, t('declared', { count: facts.model.declared_metrics })),
      facts.metricError && h('p', { role: 'alert' }, facts.metricError),
      h('input', {
        type: 'search',
        value: search,
        'aria-label': t('search'),
        placeholder: t('search'),
        onChange: e => {
          setSearch(e.target.value)
          setLimit(PAGE_ROWS)
        },
      }),
      rows
        .slice(0, limit)
        .map(m =>
          h(
            'div',
            { className: 'dosi-row', key: m.name },
            h('b', null, m.display_name ?? m.name),
            h('span', { className: 'dosi-dim' }, m.description ?? m.kind),
            facts.canExport && open(t('lineage'), '#path=metric:' + encodeURIComponent(m.name)),
          ),
        ),
      rows.length > limit &&
        h(
          'button',
          { type: 'button', className: 'dosi-link', onClick: () => setLimit(limit + PAGE_ROWS) },
          t('more', { n: rows.length - limit }),
        ),
      (facts.decisions.length > 0 || facts.decisionError) && h('h3', null, t('decisions')),
      facts.decisionError && h('p', { role: 'alert' }, facts.decisionError),
      facts.decisions.map(d =>
        h(
          'button',
          {
            className: 'dosi-link',
            type: 'button',
            key: d.name,
            onClick: () => {
              setSelected(d.name)
              refresh(n => n + 1)
            },
          },
          d.name,
        ),
      ),
      rule && h(Decision, { key: sessionId + rule.name + rule.digest + revision, rule, sessionId, t }),
    )
  }

  function DosiPage({ sessionId, useTabInfo, t }) {
    const { tab } = useTabInfo()
    const [model, setModel] = useState('')
    const { facts, error, busy, refresh } = useFacts(sessionId, model, tab.visible !== false)
    useEffect(() => tab.actions?.bindCommands?.({ refresh }), [tab.actions, refresh])
    return h(
      'div',
      { className: 'dosi-page', 'data-dosi-page': facts?.status ?? (error ? 'failed' : 'loading') },
      h(
        'div',
        { className: 'dosi-top' },
        h('strong', null, facts?.project ?? 'Dosi'),
        h(
          'button',
          { type: 'button', className: 'dosi-plain', disabled: busy, onClick: refresh },
          busy && facts ? t('loading') : t('refresh'),
        ),
      ),
      !facts && !error && h('p', { className: 'dosi-dim' }, t('loading')),
      error && h('p', { role: 'alert' }, t('failed', { reason: error })),
      facts?.status === 'installing' && h('p', null, t('installing')),
      facts?.status === 'failed' && h('p', { role: 'alert' }, t('startFailed')),
      facts?.status === 'failed' && facts.reason && h('pre', { className: 'dosi-dim', style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, facts.reason),
      facts?.status === 'ready' && [
        h(Connections, { key: 'connections', facts, t }),
        h(StudioAccount, { key: 'studio', visible: tab.visible !== false, t }),
        h(Model, { key: 'model', facts, onModel: setModel, t }),
        facts.model && h(Browser, { key: sessionId + facts.model.id, facts, sessionId, t }),
      ],
    )
  }

  /** Three bars, for the sidebar's guide. */
  const Icon = ({ size = 36, className }) => h('svg', { width: size, height: size, className, viewBox: '0 0 36 36', fill: 'none', 'aria-hidden': true },
    h('path', { d: 'M9 28V18M18 28V8M27 28V14', stroke: '#3d8a7a', strokeWidth: 5, strokeLinecap: 'round' }))

  return {
    inject: ['slots', 'locale', 'sidebarRightTabs'],
    apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dosi: dictionaries')
      ctx.effect(() => {
        const style = document.createElement('style')
        style.textContent = CSS
        document.head.append(style)
        return () => style.remove()
      }, 'dosi: styles')
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: ID, kind: KIND, title: () => 'Dosi',
        guide: [{ id: 'project', order: 50, title: () => 'Dosi', description: () => t('guide'), icon: Icon }],
      }), 'dosi: tab type')
      ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
        { name: 'sidebar.right.pane.tab', key: ID, locale: NS }, DosiPage)), 'dosi: page')
    },
  }
} })
