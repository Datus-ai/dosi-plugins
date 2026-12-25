// The Dosi page of DSH's right sidebar: connections, model errors, metrics,
// datasets and lineage of the session's project, from page.mjs. Read-only.
//
// Written in the form DSH's module loader takes, so there is no build step: a
// factory with a synchronous `require`, and React without JSX.
window.__ModuleLoader__.load({ id: 'dsh-plugin-dosi', factory: require => {
  const { createElement: h, useCallback, useEffect, useRef, useState } = require('react')

  const ID = 'dsh-plugin-dosi'
  const KIND = 'dosi'
  const NS = 'dosi'
  /** How often a visible page asks whether a file changed, and while dosi is installed. */
  const POLL_MS = 5000
  const INSTALL_POLL_MS = 3000
  /** Rows drawn before "show more": a Hub model can have thousands. */
  const PAGE_ROWS = 100

  const en = {
    guide: 'Metrics, model errors and connections of this project',
    loading: 'Reading the project…',
    failed: 'The project could not be read: {reason}',
    retry: 'Try again',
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
  }
  const zh = {
    guide: '查看这个项目的指标、模型错误和数据连接',
    loading: '正在读取项目…',
    failed: '没能读取项目：{reason}',
    retry: '重试',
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
    usedBy: '被这些指标使用',
    time: '时间字段',
    dimensions: '可以按这些字段拆分',
    source: '来源',
    fields: '字段',
    'kind.metric': '指标',
    'kind.dataset': '数据集',
    'kind.table': '表',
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
.dosi-tag { padding: 0 5px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 4px; font-size: 11px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dosi-page select { max-width: 100%; padding: 3px 6px; border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-base); }
.dosi-issues { margin: 6px 0; padding: 0; list-style: none; }
.dosi-issues li { margin: 0 0 6px; padding: 2px 0 2px 10px; border-left: 2px solid var(--dsw-alias-state-error-primary, #d6453d); overflow-wrap: anywhere; }
.dosi-issues[data-tone=warn] li { border-color: #d08a1d; }
.dosi-tabs { display: flex; gap: 4px; margin: 18px 0 8px; border-bottom: 1px solid var(--dsw-alias-border-l2); }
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

  function Detail({ node, graph, open, t }) {
    const up = graph.up.get(node.id) ?? []
    const users = (graph.down.get(node.id) ?? []).map(id => graph.byId.get(id)).filter(n => n?.kind === 'metric')
    const part = (title, body) => [h('h4', { key: `${title}-title` }, title), h('div', { key: title }, body)]
    return h('div', { className: 'dosi-detail' },
      node.formula && part(t('definition'), h('pre', null, node.formula)),
      node.expression && part(node.formula ? 'SQL' : t('definition'), h('pre', null, node.expression)),
      node.kind === 'dataset' && node.source && part(t('source'), h('pre', null, node.source)),
      node.kind === 'metric' && up.length > 0 && part(t('from'), h(Tree, { ids: up, graph, open, t, path: [node.id] })),
      users.length > 0 && part(t('usedBy'), users.map((n, i) => [i > 0 && ', ', h('button', { key: n.id, type: 'button', className: 'dosi-link', onClick: () => open(n.id) }, n.label)])),
      node.time && part(t('time'), h('code', null, node.time)),
      node.dimensions.length > 0 && part(t('dimensions'), h('code', null, node.dimensions.join(', '))),
      node.fields.length > 0 && part(t('fields'), h('ul', { className: 'dosi-fields' }, node.fields.map(f => h('li', { key: f.name },
        h('code', null, f.name),
        f.expression && f.expression !== f.name && h('code', { className: 'dosi-dim' }, ` = ${f.expression}`),
        f.description && h('span', { className: 'dosi-dim' }, ` ${f.description}`))))))
  }

  function Browser({ model, t }) {
    const [tab, setTab] = useState('metric')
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
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = of(tab).filter(n => words.every(word => `${n.label} ${n.description}`.toLowerCase().includes(word)))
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
      h('div', { className: 'dosi-tabs', role: 'tablist' }, [['metric', 'metrics'], ['dataset', 'datasets']].map(([kind, label]) =>
        h('button', { key: kind, type: 'button', role: 'tab', 'aria-selected': tab === kind, onClick: () => { setTab(kind); setLimit(PAGE_ROWS) } }, `${t(label)} ${of(kind).length}`))),
      of(tab).length > 0 && h('input', { type: 'search', value: query, placeholder: t('search'), 'aria-label': t('search'),
        onChange: e => { setQuery(e.target.value); setLimit(PAGE_ROWS) } }),
      !matches.length && h('p', { className: 'dosi-dim' }, of(tab).length ? t('noMatch', { query }) : t(tab === 'metric' ? 'noMetrics' : 'noDatasets')),
      h('ul', { className: 'dosi-rows' }, matches.slice(0, limit).map(node => h('li', { key: node.id },
        h('button', { type: 'button', className: 'dosi-row', 'aria-expanded': opened === node.id, onClick: () => setOpened(opened === node.id ? '' : node.id) },
          h('b', null, node.label), node.derived && h('span', { className: 'dosi-tag' }, t('derived')), node.description && h('small', null, node.description)),
        opened === node.id && h(Detail, { node, graph, open, t })))),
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
        h(Model, { key: 'model', facts, onModel: setModel, t }),
        facts.model && h(Browser, { key: facts.model.path, model: facts.model, t })])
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
