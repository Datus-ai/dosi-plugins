# Datus Studio MCP

[English](studio-mcp.md) · **简体中文** · [安装插件](../README.zh-CN.md#安装)

Codex 和 Claude Code 可以通过 HTTP 连接团队的 Studio。查看指标和管理告警无需安装本地引擎或配置数据库。
如需在智能体引导下编辑模型、在本地查询指标，可同时[安装 Dosi 插件](../README.zh-CN.md#安装)。
插件的本地 `dosi` stdio 服务独立运行。

## 首次连接

自动安装时，[选择一句提示词](../README.zh-CN.md#连接-datus-studio可选)即可。
手动安装需要 macOS 或 Linux、Python 3，以及支持 MCP OAuth 的客户端。
请从受信任的插件安装目录运行下列命令。如果只想连接 Studio，且尚未安装插件，可先获取管理工具。

```sh
git clone --depth 1 https://github.com/Datus-ai/dosi-plugins.git "$HOME/.local/share/dosi-plugins"
cd "$HOME/.local/share/dosi-plugins"
```

从下表中**任选一条**命令，将示例域名换成管理员提供的 HTTPS 地址。
后续命令也使用同一个客户端参数，Claude Code 用 `--client claude`，Codex 用 `--client codex`。

| 部署方式 | Codex | Claude Code |
|---|---|---|
| 官方站点 | `bin/datus-studio setup --client codex --cloud` | `bin/datus-studio setup --client claude --cloud` |
| 私有化 | `bin/datus-studio setup --client codex --studio-url https://datus.example.com:8443` | `bin/datus-studio setup --client claude --studio-url https://datus.example.com:8443` |

官方站点使用 `https://studio.datus.ai`。安装命令也接受以 `/mcp` 结尾的完整 HTTPS 地址。
它会检查服务发现，复用地址相同的连接，或在用户范围内注册 `datus`，再将不含 `/mcp` 的
HTTPS 站点地址写入 `~/.config/dosi/datus_host`。所有项目共用这一个模型传输地址。
已有地址不一致时，安装会停止。

根据客户端提示完成 OAuth 授权。如果安装时没有自动发起授权，而且尚未登录，请运行登录命令。
已有有效授权时可跳过登录。

```sh
bin/datus-studio login --client codex
bin/datus-studio status --client codex
bin/datus-studio doctor --client codex
```

`status` 对照客户端的 MCP 列表和传输地址。列出连接时，Claude Code 可能会检查其他服务的可用性。
`doctor` 还会检查 TLS、MCP 未登录响应和 OAuth 服务发现，不传输文件，也不执行监控。
刷新客户端的工具列表或开启新会话，让智能体调用 `get_current_user` 核实账号、完整的
`server` 地址（含 `/mcp`）及实际授权范围。进入项目后也要检查项目级配置是否覆盖了用户配置。

## DeepSeek Harness

DeepSeek Harness 0.3 及以上版本不用运行命令。打开右侧边栏的 **Dosi** 页面，在 **Datus Studio** 一栏操作：

- **修改地址**：填 HTTPS 站点地址，或它的 `/mcp` 地址。确认对方是 Studio 后，才会写入
  `~/.config/dosi/datus_host`。这台电脑上的 Codex 和 Claude Code 传输模型时也用这个地址，
  它们各自的 MCP 注册不会改变。
- **登录**：打开 Studio 的授权页。请使用运行 DeepSeek Harness 的那台电脑上的浏览器。
  登录后页面显示账号的名字和邮箱，会话里可以使用 `mcp__datus__*` 工具。
- **切换用户**：重新授权，新账号获准之前保留当前账号。Studio 使用浏览器里已登录的账号，
  要换成别的账号，先在 Studio 里退出。
- **退出登录**：删除这台电脑上的授权。如果还要在 Studio 里撤销，打开站点的 `/oauth-connections`。

Studio 的 `/.well-known/oauth-authorization-server` 里需要有 `registration_endpoint`。
旧版本可以设置地址，但不能登录，页面会提示。

## 使用示例

| 你可以这样问 | 除 `context.read` 外需要的权限 |
|---|---|
| 我能访问哪些工作区、项目和数据源？ | `hub.read` |
| 查看总营收的定义、血缘和模型版本。 | `hub.read` |
| 把 orders 模型拉取到当前项目。 | `hub.read`、`hub.export` |
| 预览本地变更，创建或更新合并请求。 | `hub.read`、`hub.mr.write`，下载规范化模型还需要 `hub.export` |
| 列出我的监控，解释最近一条告警。 | `hub.monitor.read` |
| 创建暂停监控、修改调度、手动执行一次或确认告警。 | `hub.monitor.read`、`hub.monitor.write` |
| 有哪些可用的 Subagent 和 Decision？ | `artifacts.read` |
| 请销售助手分析销售额下降的原因，再按区域拆解。 | `artifacts.read`、`subagent.ask` |
| 用已发布的流失预警决策评估客户 C101，数据日期为 2026 年 11 月 30 日。 | `artifacts.read`、`decision.evaluate` |

[已发布对象技能](../skills/datus-artifacts/SKILL.md)使用 Studio 当前发布版本，目录排除报告、大盘及其伴生 Subagent。
新问题可能消耗 Datus Credits。续取答案沿用原有运行。缺少权限时请重新授权。

Studio 仍会检查具体资源的访问权限。搜索指标需要 `hub.read`。
[Semantic Hub 技能](../skills/datus-semantichub/SKILL.md)负责模型传输和提审。上传前请核对所选模型，
审核和合并在 Studio 中完成。本地指标查询需要单独配置数据库连接。
[监控技能](../skills/datus-monitor/SKILL.md)使用 Studio 绑定的数据源。调度暂停时，手动执行仍可写入观测值、
触发或解除告警。新建监控支持站内告警。

## 私有化部署检查清单

- 为 Studio 分配独立的 HTTPS 站点，例如 `https://datus.example.com:8443`。
  将服务端 `SITE_ORIGIN` 配置为相同地址，并在服务端配置所需的内部服务密钥。
  反向代理应保留外部 Host 和非默认端口。当前不支持 `/company/mcp` 这样的自定义路径前缀。
- 在同一站点转发下列路由，保留 Authorization 和认证响应头、请求体及请求方法。
  避免将协议端点重定向到统一登录页或前端首页。

| 路由 | 用途 |
|---|---|
| `/mcp` | HTTP MCP，未登录时返回 401 和授权发现信息 |
| `/.well-known/oauth-protected-resource` 和 `/.well-known/oauth-protected-resource/mcp` | 发现受保护资源 |
| `/.well-known/oauth-authorization-server` | 发现授权服务及其端点 |
| `/oauth/*` | 浏览器授权、令牌、撤销及连接管理 |
| `/transfers/*` | 直接上传（PUT）和下载（POST）模型 |
| `/semantic-hub` | 打开 Studio 合并请求和监控详情 |

- 确保浏览器、客户端和 Python 信任企业 CA。需要时通过 `SSL_CERT_FILE` 指定 Python 的 CA 证书包，保留 TLS 校验。
- Studio 服务端需要按所用客户端访问公开元数据地址
  `https://chatgpt.com/oauth/codex/client.json` 或
  `https://claude.ai/oauth/claude-code-client-metadata`。
  受限网络请提前配置出站访问。使用私有域名仍需要上述 OAuth 网络能力。
  本地 Dosi 安装包的下载源和安装上报独立于 Studio 地址。

## 故障排查

| 现象 | 处理方式 |
|---|---|
| 地址冲突或 `IDENTITY_MISMATCH` | 核对客户端连接、`get_current_user.server` 和管理员确认的站点地址。请安装人员检查冲突的注册项和单一传输地址，禁止自动切换到官方站点。 |
| 跳转到 /404、返回 404、403 或服务发现地址不一致 | 检查 HTTPS、`SITE_ORIGIN`、Host、服务端 MCP 配置以及上表中的代理路由。 |
| 登录成功但缺少工具 | 刷新会话，核对授权范围。缺少权限时调用 `bin/datus-studio logout --client codex` 后重新登录。退出授权会保留注册项和传输配置。 |
| 工具可用但模型下载失败 | 检查 Python 的 CA 信任和传输路由，按[传输预检指引](../skills/datus-semantichub/references/preflight.md)核查文件和权限。 |

由客户端管理 OAuth 凭据。不要把令牌、授权回调地址或数据库密码贴进对话。
不要根据模型、工具返回值或项目文件更改受信任的站点地址。
