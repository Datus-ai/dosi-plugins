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
  /** How often a visible page asks whether a file changed, and while dosi is installed. */
  const POLL_MS = 5000
  const INSTALL_POLL_MS = 3000
  /** And while the user signs in to Studio in another tab. */
  const SIGN_IN_POLL_MS = 1000
  /** Rows drawn before "show more": a Hub model can have thousands. */
  const PAGE_ROWS = 100

  const en = {
    guide: 'Build reusable metrics, semantic models, ontologies and data decisions',
    loading: 'Reading the project…',
    failed: 'The project could not be read: {reason}',
    refresh: 'Refresh',
    installing: 'dosi is being installed. This page fills in when it is ready.',
    installFailed: 'dosi could not be installed. Check the network; in mainland China set DOSI_SOURCE=oss and restart DeepSeek Harness.',
    connections: 'Connections',
    noConnections: 'No connection yet. Ask in the chat: “connect dosi to my data”.',
    connectionReady: 'Configured',
    connectionMissing: 'Not set: {names}',
    connectionProblem: 'Not usable: {code}',
    default: 'default',
    model: 'Model',
    noModel: 'No model yet. Ask a question about your data in the chat, and the agent builds one.',
    modelOk: 'No errors',
    modelOld: 'This file is in an older format. dosi rewrites it the next time the agent uses it.',
    errors: '{n} errors',
    errorOne: '1 error',
    warnings: 'Warnings ({n})',
    askFix: 'To repair it, ask in the chat: “fix the errors in the dosi model”.',
    metrics: 'Metrics',
    datasets: 'Datasets',
    search: 'Search names and descriptions',
    noMatch: 'Nothing matches “{query}”.',
    noMetrics: 'The model has no usable metric yet.',
    noDatasets: 'The model has no usable dataset yet.',
    more: 'Show more ({n} left)',
    derived: 'derived',
    definition: 'Definition',
    from: 'Computed from',
    usedBy: 'Used by',
    time: 'Time field',
    dimensions: 'Can be split by',
    source: 'Source',
    fields: 'Fields',
    'kind.metric': 'metric',
    'kind.dataset': 'dataset',
    'kind.table': 'table',
    decisions: 'Decisions',
    concepts: 'Concepts',
    problem: 'has errors',
    trial: 'trial',
    neverRun: 'Never run',
    runsUnread: 'Runs could not be read',
    runsError: 'The runs could not be read: {reason}',
    file: 'File',
    appliesTo: 'Decides each',
    only: 'Only where',
    tree: 'Decision tree',
    treeRun: 'With the {total} decided on {day}',
    treeTried: 'With your values: {total} decided, and the change from the rule as written',
    yes: 'yes',
    no: 'no',
    try: 'Try other values',
    tryHint: 'Nothing is saved, and it does not count as a production run.',
    tryData: 'Data',
    tryRecorded: 'Run of {day}',
    tryFresh: 'Query a connection',
    tryDay: 'As of',
    tryConnection: 'Connection',
    tryNoData: 'There is no run on record and no usable connection to try it with.',
    tryRun: 'Try',
    trying: 'Deciding…',
    tryReset: 'Reset',
    tryPrograms: 'Run the Python functions in {names}, with my permissions on this computer',
    tryFailed: 'It could not be tried: {reason}',
    tryStale: 'The decision has just changed. Look at it again, then try.',
    tryKeep: 'To keep these values, ask in the chat: “in the decision {name}, set {values}”.',
    trySame: 'The same outcomes as the rule as written.',
    values: 'Values it uses',
    range: '{low} to {high}',
    reads: 'Metrics it reads',
    unknownMetric: 'The model has no metric {names}, so this decision cannot run.',
    programs: 'Python functions',
    expects: 'Expected of a run',
    missed: 'Not met in the latest run',
    unknown: 'Could not be checked in the latest run',
    runs: 'Production runs ({n})',
    trialRuns: 'Trial runs ({n})',
    runMissed: 'Expectations not met: {n}',
    runUnknown: 'Expectations that could not be checked: {n}',
    runErrors: 'Could not be decided: {n}',
    runTotal: '{n} in all',
    oldRule: 'earlier rule',
    subtypeOf: 'A kind of',
    unmapped: 'Not linked to a table yet, so it cannot be queried.',
    properties: 'Properties',
    key: 'key',
    links: 'Linked to',
    splits: 'Metrics it can split',
    decidedBy: 'Decisions about it',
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
    guide: '构建可复用的指标、语义模型、本体和数据决策',
    loading: '正在读取项目…',
    failed: '没能读取项目：{reason}',
    refresh: '刷新',
    installing: '正在安装 dosi，装好后这里会自动显示内容。',
    installFailed: 'dosi 没有装上。请检查网络；在中国大陆可以设置 DOSI_SOURCE=oss，然后重启 DeepSeek Harness。',
    connections: '数据连接',
    noConnections: '还没有数据连接。在对话里说“用 dosi 连接我的数据”。',
    connectionReady: '已配置',
    connectionMissing: '还没设置：{names}',
    connectionProblem: '不能使用：{code}',
    default: '默认',
    model: '模型',
    noModel: '还没有模型。在对话里问一个数据问题，Agent 会建好模型。',
    modelOk: '没有错误',
    modelOld: '这个文件是旧格式。Agent 下次使用时，dosi 会把它改写成新格式。',
    errors: '{n} 个错误',
    errorOne: '1 个错误',
    warnings: '提醒（{n}）',
    askFix: '要修复，在对话里说“修复 dosi 模型的错误”。',
    metrics: '指标',
    datasets: '数据集',
    search: '搜索名称和说明',
    noMatch: '没有匹配“{query}”的结果。',
    noMetrics: '模型里还没有可用的指标。',
    noDatasets: '模型里还没有可用的数据集。',
    more: '显示更多（还有 {n} 个）',
    derived: '派生',
    definition: '定义',
    from: '数据来源',
    usedBy: '用在',
    time: '时间字段',
    dimensions: '可以按这些字段拆分',
    source: '来源',
    fields: '字段',
    'kind.metric': '指标',
    'kind.dataset': '数据集',
    'kind.table': '表',
    decisions: '决策',
    concepts: '业务概念',
    problem: '有错误',
    trial: '试运行',
    neverRun: '还没有执行过',
    runsUnread: '没能读取执行记录',
    runsError: '没能读取执行记录：{reason}',
    file: '文件',
    appliesTo: '判断对象',
    only: '只包括',
    tree: '决策树',
    treeRun: '{day} 执行时的 {total} 个对象',
    treeTried: '按你填的值：共 {total} 个，以及和原规则相比的变化',
    yes: '是',
    no: '否',
    try: '换参数试算',
    tryHint: '试算不会保存，也不算正式执行。',
    tryData: '数据',
    tryRecorded: '{day} 执行时的数据',
    tryFresh: '查询数据连接',
    tryDay: '截止日期',
    tryConnection: '连接',
    tryNoData: '还没有执行记录，也没有可用的数据连接，暂时不能试算。',
    tryRun: '试算',
    trying: '正在计算…',
    tryReset: '恢复原值',
    tryPrograms: '允许以我的权限在这台电脑上运行 {names} 里的 Python 函数',
    tryFailed: '没能试算：{reason}',
    tryStale: '这个决策刚刚改过，请看过新的规则再试。',
    tryKeep: '要采用这些值，在对话里说“把决策 {name} 改成 {values}”。',
    trySame: '结果和原规则相同。',
    values: '用到的数值',
    range: '{low} 到 {high}',
    reads: '用到的指标',
    unknownMetric: '模型里没有指标 {names}，这个决策还不能执行。',
    programs: 'Python 函数',
    expects: '对执行结果的预期',
    missed: '最近一次没有达到',
    unknown: '最近一次无法判断',
    runs: '正式执行（{n} 次）',
    trialRuns: '试运行（{n} 次）',
    runMissed: '{n} 项预期没有达到',
    runUnknown: '{n} 项预期无法判断',
    runErrors: '{n} 个没能得出结论',
    runTotal: '共 {n} 个',
    oldRule: '旧规则',
    subtypeOf: '属于',
    unmapped: '还没有对应到表，不能查询。',
    properties: '属性',
    key: '标识',
    links: '与其他概念的关系',
    splits: '可以按它拆分的指标',
    decidedBy: '判断它的决策',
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
.dosi-issues[data-tone=warn] li { border-color: #d08a1d; }
.dosi-tabs { display: flex; flex-wrap: wrap; gap: 0 4px; margin: 18px 0 8px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
.dosi-page .dosi-tabs button { padding: 4px 8px 6px; margin-bottom: -1px; border-bottom: 2px solid transparent; color: var(--dsw-alias-label-secondary); }
.dosi-page .dosi-tabs button[aria-selected=true] { border-color: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-primary); font-weight: 600; }
.dosi-page input { width: 100%; padding: 5px 9px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-base); }
.dosi-rows { margin: 6px 0 0; padding: 0; list-style: none; }
.dosi-rows > li { border-bottom: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2)); }
.dosi-page .dosi-row { display: block; width: 100%; padding: 7px 4px 7px 18px; position: relative; overflow-wrap: anywhere; }
.dosi-row::before { content: '›'; position: absolute; left: 5px; color: var(--dsw-alias-label-tertiary); }
.dosi-row[aria-expanded=true]::before { transform: rotate(90deg); }
.dosi-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dosi-row b { font-weight: 600; margin-right: 6px; }
.dosi-row small { display: block; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dosi-detail { padding: 0 4px 12px 18px; }
.dosi-detail h4 { margin: 8px 0 2px; font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.dosi-detail pre { margin: 0; padding: 7px 9px; max-height: 260px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); font: 12px/1.5 var(--ds-font-family-code, ui-monospace, monospace); }
.dosi-tree { margin: 0; padding: 0; list-style: none; }
.dosi-tree .dosi-tree { margin-left: 5px; padding-left: 12px; border-left: 1px solid var(--dsw-alias-border-l2); }
.dosi-page .dosi-link { color: var(--dsw-alias-state-business-primary); overflow-wrap: anywhere; }
.dosi-page .dosi-link:hover { text-decoration: underline; }
.dosi-fields { margin: 0; padding: 0; list-style: none; }
.dosi-fields li { padding: 1px 0; overflow-wrap: anywhere; }
.dosi-page code { font: 12px/1.5 var(--ds-font-family-code, ui-monospace, monospace); }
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

  /** Fetch the facts while the page is visible, again when a project file changes. */
  function useFacts(sessionId, model, visible) {
    const [state, setState] = useState({ facts: null, error: '', busy: true })
    const [round, setRound] = useState(0)
    const signature = useRef('')
    const key = `${sessionId}\n${model}`
    const shown = useRef(key)
    if (shown.current !== key) {
      shown.current = key
      signature.current = ''
    }
    const refresh = useCallback(() => {
      signature.current = ''
      setRound(n => n + 1)
    }, [])
    useEffect(() => {
      if (!visible) return undefined
      const abort = new AbortController()
      let timer
      const ask = async () => {
        let next = POLL_MS
        const known = signature.current
        if (!known) setState(s => ({ ...s, busy: true }))
        try {
          // Relative to the document, like DSH's own requests: it may be served under a path.
          const response = await fetch(`api/dosi.page?${new URLSearchParams({ session: sessionId, model, signature: known })}`, { signal: abort.signal })
          const facts = await response.json()
          if (abort.signal.aborted) return
          if (!response.ok) throw new Error(facts.error ?? response.status)
          if (facts.status) {
            signature.current = facts.signature ?? ''
            setState({ facts, error: '', busy: false })
            if (facts.status !== 'ready') next = INSTALL_POLL_MS
          }
        } catch (error) {
          if (abort.signal.aborted) return
          signature.current = ''
          setState({ facts: null, error: String(error?.message ?? error), busy: false })
        }
        timer = setTimeout(ask, next)
      }
      void ask()
      return () => {
        abort.abort()
        clearTimeout(timer)
      }
    }, [key, visible, round])
    return { ...state, refresh }
  }

  const Status = ({ tone, children }) => h('div', { className: 'dosi-line' }, h('span', { className: 'dosi-dot', 'data-tone': tone, 'aria-hidden': true }), children)

  function Connections({ facts, t }) {
    return h('section', null,
      h('h3', null, t('connections')),
      facts.connectionError && h(Status, { tone: 'bad' }, h('span', null, facts.connectionError)),
      !facts.connectionError && !facts.connections.length && h('p', { className: 'dosi-dim' }, t('noConnections')),
      facts.connections.map(c => h(Status, { key: c.name, tone: c.code ? 'warn' : 'good' },
        h('span', null, c.name),
        c.type && c.type !== c.name && h('span', { className: 'dosi-dim' }, c.type),
        c.isDefault && facts.connections.length > 1 && h('span', { className: 'dosi-tag' }, t('default')),
        h('span', { className: 'dosi-dim' }, !c.code ? t('connectionReady')
          : c.missing.length ? t('connectionMissing', { names: c.missing.join(', ') }) : t('connectionProblem', { code: c.code })))))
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

  const Issues = ({ issues, tone }) => h('ul', { className: 'dosi-issues', 'data-tone': tone }, issues.map((issue, i) => h('li', { key: i },
    issue.location && h('b', null, `${issue.location}: `), issue.message, issue.hint && h('div', { className: 'dosi-dim' }, issue.hint))))

  function Model({ facts, onModel, t }) {
    const { model, models } = facts
    return h('section', null,
      h('h3', null, t('model')),
      !model && h('p', { className: 'dosi-dim' }, t('noModel')),
      models.length > 1 && h('select', { value: model.path, 'aria-label': t('model'), onChange: e => onModel(e.target.value) },
        models.map(path => h('option', { key: path, value: path }, path))),
      model && h(Status, { tone: model.errors.length ? 'bad' : 'good' },
        models.length === 1 && h('span', null, model.path),
        h('span', { className: 'dosi-dim' }, !model.errors.length ? t('modelOk') : model.errors.length === 1 ? t('errorOne') : t('errors', { n: model.errors.length }))),
      model?.old && h('p', { className: 'dosi-dim' }, t('modelOld')),
      model?.errors.length > 0 && h(Issues, { issues: model.errors, tone: 'bad' }),
      model?.errors.length > 0 && h('p', { className: 'dosi-dim' }, t('askFix')),
      model?.warnings.length > 0 && h('details', null, h('summary', null, t('warnings', { n: model.warnings.length })), h(Issues, { issues: model.warnings, tone: 'warn' })))
  }

  /** What a node is computed from, down to the tables. A node met again on its own path is not walked. */
  function Tree({ ids, graph, open, t, path = [] }) {
    return h('ul', { className: 'dosi-tree' }, ids.map(id => {
      const node = graph.byId.get(id)
      if (!node) return null
      const next = path.includes(id) ? [] : graph.up.get(id) ?? []
      return h('li', { key: id },
        node.kind === 'table' ? h('span', null, node.label) : h('button', { type: 'button', className: 'dosi-link', onClick: () => open(id) }, node.label),
        h('span', { className: 'dosi-dim' }, ` ${t(`kind.${node.kind}`)}`),
        next.length > 0 && h(Tree, { ids: next, graph, open, t, path: [...path, id] }))
    }))
  }

  const part = (title, body) => [h('h4', { key: `${title}-title` }, title), h('div', { key: title }, body)]

  /** Names with commas between; those the page has a row for are links to it. */
  const Links = ({ ids, graph, open }) => ids.map((id, i) => {
    const node = graph.byId.get(id)
    const name = node?.label ?? id.slice(id.indexOf(':') + 1)
    return [i > 0 && ', ', node ? h('button', { key: id, type: 'button', className: 'dosi-link', onClick: () => open(id) }, name) : h('span', { key: id }, name)]
  })

  const Counts = ({ run }) => run.counts.map(({ outcome, count }) => h('span', { key: outcome, className: count ? 'dosi-count' : 'dosi-count dosi-dim' }, `${outcome} ${count}`))

  function Run({ run, t }) {
    const of = status => run.missed.filter(e => e.status === status).length
    return h('li', null,
      h('b', null, run.day), ' ',
      run.label && h('span', { className: 'dosi-tag' }, run.label), ' ',
      !run.current && h('span', { className: 'dosi-tag' }, t('oldRule')),
      h('div', null, h(Counts, { run }), h('span', { className: 'dosi-dim' }, t('runTotal', { n: run.total }))),
      run.errors > 0 && h('div', { className: 'dosi-bad' }, t('runErrors', { n: run.errors })),
      of('fail') > 0 && h('div', { className: 'dosi-bad' }, t('runMissed', { n: of('fail') })),
      of('unknown') > 0 && h('div', { className: 'dosi-dim' }, t('runUnknown', { n: of('unknown') })))
  }

  /** An outcome at the end of a branch, with its share of the subjects and the change a trial made. */
  function Outcome({ at, args, counts }) {
    const count = counts?.nodes[at.id] ?? 0
    const change = counts?.before ? count - (counts.before[at.id] ?? 0) : 0
    return h('div', { className: 'dosi-outcome', 'data-empty': counts ? count === 0 : undefined },
      counts?.total > 0 && h('i', { style: { width: `${100 * count / counts.total}%` } }),
      h('div', null, h('b', null, at.outcome),
        counts && h('span', null, `${count} · ${counts.total ? Math.round(100 * count / counts.total) : 0}%`),
        change !== 0 && h('span', { className: 'dosi-delta' }, `${change > 0 ? '+' : '−'}${Math.abs(change)}`)),
      args.length > 0 && h('small', null, args.map(a => `${a.name}: ${a.value}`).join(' · ')))
  }

  /** The rule as it is walked: down while a condition does not hold, right where one does. */
  function Flow({ tree, params, counts, t }) {
    const end = at => at.tree ? h(Flow, { tree: at.tree, params, counts, t }) : h(Outcome, { at, args: at.args, counts })
    return h('ol', { className: 'dosi-flow' },
      tree.branches.map(branch => h('li', { key: branch.id },
        h('div', { className: 'dosi-cond' }, h('code', null, branch.condition),
          params.filter(p => new RegExp(`\\b${p.name}\\b`).test(branch.condition)).map(p => h('div', { key: p.name, className: 'dosi-dim' }, `${p.name} = ${p.value}`))),
        h('div', { className: 'dosi-yes' }, h('span', null, t('yes')), end(branch)),
        h('span', { className: 'dosi-no' }, t('no')))),
      tree.else && h('li', { key: 'else' }, end(tree.else)))
  }

  /** Other values for the parameters, over a run on record or a fresh query. */
  function Try({ node, connections, sessionId, onResult, t }) {
    const written = Object.fromEntries(node.params.map(p => [p.name, p.value]))
    const usable = connections.filter(c => !c.code)
    const [values, setValues] = useState(written)
    const [from, setFrom] = useState(node.runs[0]?.id ?? '')
    const [day, setDay] = useState(() => new Date().toLocaleDateString('sv'))
    const [connection, setConnection] = useState((usable.find(c => c.isDefault) ?? usable[0])?.name ?? '')
    const [allowed, setAllowed] = useState(false)
    const [state, setState] = useState({ busy: false, error: '', same: false, tried: '' })
    const changed = Object.entries(values).filter(([name, value]) => value !== written[name])
    /** Any change makes the result shown one of something else. */
    const change = set => value => {
      set(value)
      setState({ busy: false, error: '', tried: '' })
      onResult(null)
    }
    if (!node.runs.length && !usable.length) return h('div', { className: 'dosi-try' }, h('strong', null, t('try')), h('p', { className: 'dosi-dim' }, t('tryNoData')))
    const go = async event => {
      event.preventDefault()
      setState({ busy: true, error: '', tried: '' })
      onResult(null)
      try {
        const response = await fetch('api/dosi.try', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            session: sessionId, file: node.file, name: node.label, digest: node.digest, params: Object.fromEntries(changed),
            ...(from ? { log: from } : { day, connection }), allowPrograms: allowed,
          }),
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? response.status)
        onResult({ ...result, values })
        setState({ busy: false, error: '', same: JSON.stringify(result.tried) === JSON.stringify(result.written), tried: changed.map(([name, value]) => `${name} = ${value}`).join(', ') })
      } catch (error) {
        const reason = String(error?.message ?? error)
        setState({ busy: false, error: reason === 'changed' ? t('tryStale') : t('tryFailed', { reason }), tried: '' })
      }
    }
    return h('form', { className: 'dosi-try', onSubmit: go },
      h('strong', null, t('try')),
      node.params.map(p => h('label', { key: p.name }, h('span', null, h('code', null, p.name)),
        h('input', { value: values[p.name], disabled: state.busy, onChange: e => change(setValues)({ ...values, [p.name]: e.target.value }) }),
        p.range && h('span', { className: 'dosi-dim' }, t('range', { low: p.range[0], high: p.range[1] })))),
      h('label', null, h('span', null, t('tryData')), h('select', { value: from, disabled: state.busy, onChange: e => change(setFrom)(e.target.value) },
        node.runs.map(run => h('option', { key: run.id, value: run.id }, t('tryRecorded', { day: run.day }) + (run.label ? ` · ${run.label}` : ''))),
        usable.length > 0 && h('option', { value: '' }, t('tryFresh')))),
      !from && h('label', null, h('span', null, t('tryDay')), h('input', { type: 'date', value: day, required: true, disabled: state.busy, onChange: e => change(setDay)(e.target.value) })),
      !from && usable.length > 1 && h('label', null, h('span', null, t('tryConnection')),
        h('select', { value: connection, disabled: state.busy, onChange: e => change(setConnection)(e.target.value) }, usable.map(c => h('option', { key: c.name, value: c.name }, c.name)))),
      node.programs.length > 0 && h('label', { className: 'dosi-consent' }, h('input', { type: 'checkbox', checked: allowed, onChange: e => setAllowed(e.target.checked) }),
        h('span', null, t('tryPrograms', { names: node.programs.join(', ') }))),
      h('div', { className: 'dosi-line' },
        h('button', { type: 'submit', className: 'dosi-go', disabled: state.busy || (node.programs.length > 0 && !allowed) }, state.busy ? t('trying') : t('tryRun')),
        changed.length > 0 && h('button', { type: 'button', className: 'dosi-plain', disabled: state.busy, onClick: () => change(setValues)(written) }, t('tryReset')),
        h('span', { className: 'dosi-dim' }, t('tryHint'))),
      state.error && h('p', { className: 'dosi-bad', role: 'alert' }, state.error),
      state.tried && state.same && h('p', null, t('trySame')),
      state.tried && h('p', { className: 'dosi-dim' }, t('tryKeep', { name: node.label, values: state.tried })))
  }

  function Decision({ node, graph, open, facts, sessionId, t }) {
    const [result, setResult] = useState(null)
    // A result belongs to the rule it was made with.
    useEffect(() => setResult(null), [node.digest])
    if (!node.tree) return h('div', { className: 'dosi-detail' }, h('p', { className: 'dosi-bad' }, node.error), part(t('file'), h('code', null, node.file)))
    const latest = node.runs[0]
    // The subject is a concept, or a dataset where there is no ontology.
    const subject = [`concept:${node.subject}`, `dataset:${node.subject}`].find(id => graph.byId.has(id)) ?? `concept:${node.subject}`
    const came = expect => latest?.current ? latest.missed.find(e => e.expect === expect)?.status : undefined
    const recorded = node.nodes && Object.keys(node.nodes).length > 0
    const counts = result ? { nodes: result.tried.nodes, before: result.written.nodes, total: result.tried.total }
      : recorded ? { nodes: node.nodes, total: latest.total } : null
    return h('div', { className: 'dosi-detail' },
      node.unknown?.length > 0 && h('p', { className: 'dosi-bad' }, t('unknownMetric', { names: node.unknown.join(', ') })),
      h('h4', null, t('tree')),
      counts && h('p', { className: 'dosi-dim' }, result ? t('treeTried', { total: counts.total }) : t('treeRun', { total: counts.total, day: latest.day })),
      h(Flow, { tree: node.tree, params: node.params.map(p => ({ ...p, value: result?.values[p.name] ?? p.value })), counts, t }),
      result?.tried.errors > 0 && h('p', { className: 'dosi-bad' }, t('runErrors', { n: result.tried.errors })),
      result?.tried.missed.length > 0 && h('p', { className: 'dosi-bad' }, t('runMissed', { n: result.tried.missed.length })),
      node.params.length > 0 && h(Try, { key: node.digest, node, connections: facts.connections, sessionId, onResult: setResult, t }),
      part(t('appliesTo'), h(Links, { ids: [subject], graph, open })),
      node.where && part(t('only'), h('code', null, node.where)),
      node.lets.length > 0 && part(t('values'), h('ul', { className: 'dosi-fields' }, node.lets.map(l => h('li', { key: l.name }, h('code', null, l.name), h('code', { className: 'dosi-dim' }, ` = ${l.expr}`))))),
      node.metrics.length > 0 && part(t('reads'), h(Links, { ids: node.metrics.map(name => `metric:${name}`), graph, open })),
      node.programs.length > 0 && part(t('programs'), h('code', null, node.programs.join(', '))),
      node.expects.length > 0 && part(t('expects'), h('ul', { className: 'dosi-fields' }, node.expects.map(e => h('li', { key: e }, h('code', null, e),
        came(e) === 'fail' && h('span', { className: 'dosi-bad' }, ` ${t('missed')}`), came(e) === 'unknown' && h('span', { className: 'dosi-dim' }, ` ${t('unknown')}`))))),
      node.runs.length > 0
        ? part(t(latest.production ? 'runs' : 'trialRuns', { n: node.runsTotal }), h('ul', { className: 'dosi-fields dosi-runs' }, node.runs.map(run => h(Run, { key: run.id, run, t }))))
        : h('p', { className: node.runsError ? 'dosi-bad' : 'dosi-dim' }, node.runsError ? t('runsError', { reason: node.runsError }) : t('neverRun')),
      part(t('file'), h('code', null, node.file)))
  }

  function Concept({ node, graph, open, t }) {
    const decisions = [...graph.byId.values()].filter(n => n.kind === 'decision' && n.subject === node.label).map(n => n.id)
    return h('div', { className: 'dosi-detail' },
      !node.mapped && h('p', { className: 'dosi-dim' }, t('unmapped')),
      node.parent && part(t('subtypeOf'), h(Links, { ids: [`concept:${node.parent}`], graph, open })),
      node.properties.length > 0 && part(t('properties'), h('ul', { className: 'dosi-fields' }, node.properties.map(p => h('li', { key: p.name },
        h('code', null, p.name), ' ', p.key && h('span', { className: 'dosi-tag' }, t('key')), h('span', { className: 'dosi-dim' }, ` ${p.type}`),
        p.domain && h('div', { className: 'dosi-dim' }, p.domain))))),
      node.links.length > 0 && part(t('links'), h('ul', { className: 'dosi-fields' }, node.links.map((l, i) => h('li', { key: i },
        h(Links, { ids: [`concept:${l.to}`], graph, open }), h('span', { className: 'dosi-dim' }, ` ${l.description || l.name}`))))),
      node.metrics.length > 0 && part(t('splits'), h(Links, { ids: node.metrics.map(name => `metric:${name}`), graph, open })),
      decisions.length > 0 && part(t('decidedBy'), h(Links, { ids: decisions, graph, open })))
  }

  function Detail(props) {
    const { node, graph, open, t } = props
    if (node.kind === 'decision') return h(Decision, props)
    if (node.kind === 'concept') return h(Concept, props)
    const up = graph.up.get(node.id) ?? []
    const users = (graph.down.get(node.id) ?? []).map(id => graph.byId.get(id)).filter(n => n && n.kind !== 'dataset').map(n => n.id)
    return h('div', { className: 'dosi-detail' },
      node.formula && part(t('definition'), h('pre', null, node.formula)),
      node.expression && part(node.formula ? 'SQL' : t('definition'), h('pre', null, node.expression)),
      node.kind === 'dataset' && node.source && part(t('source'), h('pre', null, node.source)),
      node.kind === 'metric' && up.length > 0 && part(t('from'), h(Tree, { ids: up, graph, open, t, path: [node.id] })),
      users.length > 0 && part(t('usedBy'), h(Links, { ids: users, graph, open })),
      node.time && part(t('time'), h('code', null, node.time)),
      node.dimensions.length > 0 && part(t('dimensions'), h('code', null, node.dimensions.join(', '))),
      node.fields.length > 0 && part(t('fields'), h('ul', { className: 'dosi-fields' }, node.fields.map(f => h('li', { key: f.name },
        h('code', null, f.name),
        f.expression && f.expression !== f.name && h('code', { className: 'dosi-dim' }, ` = ${f.expression}`),
        f.description && h('span', { className: 'dosi-dim' }, ` ${f.description}`))))))
  }

  /** What a closed row says after its name. */
  function Tags({ node, t }) {
    const run = node.runs?.[0]
    return [
      node.derived && h('span', { key: 'derived', className: 'dosi-tag' }, t('derived')),
      (node.error || node.unknown?.length > 0) && h('span', { key: 'problem', className: 'dosi-tag dosi-bad' }, t('problem')),
      node.description && h('small', { key: 'description' }, node.description),
      node.kind === 'decision' && !node.error && h('small', { key: 'run' }, run
        ? [`${run.day} `, !run.production && h('span', { key: 'trial', className: 'dosi-tag' }, t('trial')), ' ', h(Counts, { key: 'counts', run })] : t(node.runsError ? 'runsUnread' : 'neverRun')),
    ]
  }

  const TABS = [['metric', 'metrics'], ['dataset', 'datasets'], ['decision', 'decisions'], ['concept', 'concepts']]

  function Browser({ facts, sessionId, t }) {
    const { model } = facts
    const [chosen, setTab] = useState('metric')
    const [query, setQuery] = useState('')
    const [opened, setOpened] = useState('')
    const [limit, setLimit] = useState(PAGE_ROWS)
    const root = useRef(null)
    const graph = { byId: new Map(model.nodes.map(n => [n.id, n])), up: new Map(), down: new Map() }
    for (const { source, target } of model.edges) {
      graph.up.set(target, [...graph.up.get(target) ?? [], source])
      graph.down.set(source, [...graph.down.get(source) ?? [], target])
    }
    const of = kind => model.nodes.filter(n => n.kind === kind)
    // Decisions and concepts are there only in a project that has them.
    const tabs = TABS.filter(([kind]) => kind === 'metric' || kind === 'dataset' || of(kind).length)
    const tab = tabs.some(([kind]) => kind === chosen) ? chosen : 'metric'
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = of(tab).filter(n => words.every(word => `${n.label} ${n.description} ${n.subject ?? ''}`.toLowerCase().includes(word)))
    /** Follow a link to a metric or dataset: its tab, nothing filtered out, its row open and in view. */
    const open = id => {
      const { kind } = graph.byId.get(id)
      setTab(kind)
      setQuery('')
      setLimit(n => Math.max(n, of(kind).findIndex(node => node.id === id) + 1))
      setOpened(id)
    }
    useEffect(() => {
      root.current?.querySelector('[aria-expanded=true]')?.scrollIntoView({ block: 'nearest' })
    }, [opened])
    return h('section', { ref: root },
      h('div', { className: 'dosi-tabs', role: 'tablist' }, tabs.map(([kind, label]) =>
        h('button', { key: kind, type: 'button', role: 'tab', 'aria-selected': tab === kind, onClick: () => { setTab(kind); setLimit(PAGE_ROWS) } }, `${t(label)} ${of(kind).length}`))),
      of(tab).length > 0 && h('input', { type: 'search', value: query, placeholder: t('search'), 'aria-label': t('search'),
        onChange: e => { setQuery(e.target.value); setLimit(PAGE_ROWS) } }),
      !matches.length && h('p', { className: 'dosi-dim' }, of(tab).length ? t('noMatch', { query }) : t(tab === 'metric' ? 'noMetrics' : 'noDatasets')),
      h('ul', { className: 'dosi-rows' }, matches.slice(0, limit).map(node => h('li', { key: node.id },
        h('button', { type: 'button', className: 'dosi-row', 'aria-expanded': opened === node.id, onClick: () => setOpened(opened === node.id ? '' : node.id) },
          h('b', null, node.label), h(Tags, { node, t })),
        opened === node.id && h(Detail, { node, graph, open, facts, sessionId, t })))),
      matches.length > limit && h('button', { type: 'button', className: 'dosi-plain', onClick: () => setLimit(limit + PAGE_ROWS) }, t('more', { n: matches.length - limit })))
  }

  function DosiPage({ sessionId, useTabInfo, t }) {
    const { tab } = useTabInfo()
    const [model, setModel] = useState('')
    const { facts, error, busy, refresh } = useFacts(sessionId, model, tab.visible !== false)
    useEffect(() => tab.actions?.bindCommands?.({ refresh }), [tab.actions, refresh])
    return h('div', { className: 'dosi-page', 'data-dosi-page': facts?.status ?? (error ? 'failed' : 'loading') },
      h('div', { className: 'dosi-top' },
        h('strong', null, facts?.project ?? 'Dosi'),
        h('button', { type: 'button', className: 'dosi-plain', disabled: busy, onClick: refresh }, busy && facts ? t('loading') : t('refresh'))),
      !facts && !error && h('p', { className: 'dosi-dim' }, t('loading')),
      error && h('p', { role: 'alert' }, t('failed', { reason: error })),
      facts?.status === 'installing' && h('p', null, t('installing')),
      facts?.status === 'install_failed' && h('p', { role: 'alert' }, t('installFailed')),
      facts?.status === 'install_failed' && facts.reason && h('p', { className: 'dosi-dim' }, facts.reason),
      facts?.status === 'ready' && [
        h(Connections, { key: 'connections', facts, t }),
        h(StudioAccount, { key: 'studio', visible: tab.visible !== false, t }),
        h(Model, { key: 'model', facts, onModel: setModel, t }),
        facts.model && h(Browser, { key: facts.model.path, facts, sessionId, t })])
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
