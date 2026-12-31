# Dosi 编程智能体插件

[English](README.md) · [Dosi 使用指南](https://dosi.datus.ai/zh/) · [Studio 接入](docs/studio-mcp.zh-CN.md)

Claude Code、Codex 和 DeepSeek Harness 可以直接使用 Dosi 的语义模型、指标、本体和决策。智能体通过 MCP 调用 Dosi，DeepSeek Harness 侧栏使用同一进程的本地 HTTP API。

## 安装和升级

告诉智能体“按照 https://dosi.datus.ai/agent-install.md 安装 Dosi”，也可以直接安装插件。插件支持 macOS 和 Linux，需 Python 3.9 或更高版本、curl 和 tar。

| 宿主 | 安装插件 | 宿主名称 |
|---|---|---|
| Claude Code | 依次执行 `/plugin marketplace add Datus-ai/dosi-plugins` 和 `/plugin install dosi@dosi-plugins` | `claude` |
| Codex | 依次执行 `codex plugin marketplace add Datus-ai/dosi-plugins` 和 `codex plugin add dosi@dosi-plugins` | `codex` |
| DeepSeek Harness | 安装 pnpm 后执行 `dsh plugin --profile web add github:Datus-ai/dosi-plugins` | `dsh` |

启用插件并重新加载宿主。插件会复用已安装的 Dosi 0.2.5 或更高版本及其六个原生 Skill。首次安装时会调用官方安装器。如果智能体只能写入项目目录，请在自己的终端执行安装命令，再重新打开宿主。

Claude Code 和 Codex 分别在 `~/.claude/skills` 和 `~/.agents/skills` 注册链接，DSH 直接加载共享目录里的 Skill。已有同名文件会保留。检查宿主能否找到 `dosi-connect` 和 MCP 工具 `list_metrics`。没有安装 Dosi 时，插件会在后台下载。下载完成前 `dosi` 服务显示为失败，原因可在 Claude Code 的 `/mcp`、Codex 的 F2 警告或 DSH 侧边栏里看到。下载完成后，在 Claude Code 执行 `/reload-plugins`，或新开一个 Codex 会话。DSH 侧边栏会自动变为可用。

需要升级共享安装时，在已安装的插件目录下执行 `bin/dosi-setup <宿主名称> upgrade`。版本低于最低要求时，由官方安装器安装的会在启动时自动升级，其他来源的会提示要执行的命令。卸载前用 `bin/dosi-setup <宿主名称> remove` 清理当前宿主的链接，其他宿主仍可使用 Dosi。

## 工作区和连接

默认模型目录是 `subject/semantic_models/<数据源>/`，本体和映射放在 `subject/ontology/`，决策放在 `decisions/`。宿主可分别通过 `DOSI_MODEL`、`DOSI_ONTOLOGY`、`DOSI_DECISIONS`、`DOSI_CONNECTIONS`、`DOSI_RECORDS` 和 `DOSI_BUILD_DIR` 覆盖模型、本体、决策、连接、运行记录和构建目录。修改配置或权限后重连。

可让智能体复用已有连接，或按 **dosi-connect** 指南操作。也可以[在本机配置连接](https://dosi.datus.ai/zh/connectors/)，再运行 `dosi --project . connection test <名称>`。DSH 支持 `/dosi-connect`。密码留在本机，对话中只提供环境变量名。

## 使用

- 查询和归因分别使用 `dosi-query` 和 `dosi-attribution`。宿主直接展示 MCP 返回的结果。未建模的源表需要单独授权的数据工具或已有结构资料。
- 使用 `dosi-modeling` 和 `dosi-ontology` 编辑模型和映射，宿主负责文件权限、预览和撤销。项目校验区分模型错误和决策错误。
- 修改后可请智能体校验。MCP 工具 `validate` 检查语义模型，`dosi --project . validate` 还会校验决策规则。
- 可在 DSH 右侧栏查看血缘，也可以用 `dosi lineage view --model <文件> --no-open` 生成离线 HTML。文件包含整个模型，请注意访问权限。
- `dosi-decision` 说明如何维护、执行和复盘规则。DSH 试算比较同一批输入，不写运行记录。选历史记录时离线重放，按日期试算会查库。每次调用 `run_decision` 都会写记录，执行用户程序还需单独授权。`bin/dosi-check-mcp <注册名>` 仅检查受信任的 Codex stdio 注册项能否连接、能否发现工具。

本地测试命令和环境变量见[测试说明](README.md#local-testing)。

## 连接 Datus Studio（可选）

使用本地 Dosi 无需 Studio 账号。DeepSeek Harness 在 Dosi 侧栏中登录。Codex 和 Claude Code 还可以通过 HTTP MCP
连接远程 Studio。根据需要，任选一句发给智能体。

**使用官方站点**（需要站点已开通 MCP）

> 按照 https://dosi.datus.ai/agent-install.md 安装 Dosi，并连接 Datus Studio 官方站点。

**使用企业私有化部署**（请将示例地址换成管理员提供的 HTTPS 地址）

> 按照 https://dosi.datus.ai/agent-install.md 安装 Dosi，并连接公司的 Studio，地址为 https://datus.example.com:8443

**只连接 Studio**（跳过本地引擎安装和数据库配置）

> 按照 https://dosi.datus.ai/agent-install.md 只连接 Studio MCP，地址为 https://datus.example.com:8443

在客户端完成 OAuth 授权后，先问“我连接的是哪个 Studio 站点和账号？”，然后试试以下用法。

| 场景 | 示例 |
|---|---|
| 发现资源 | 我能访问哪些工作区、项目和数据源？ |
| 理解指标 | 总营收是怎么算的？给我看它依赖的上游表和字段。 |
| 模型协作 | 拉取 orders 模型，增加人均下单次数指标，预览合并请求。 |
| 监控告警 | 现在有哪些未处理的告警？分别是怎么触发的？ |

本地 `dosi` MCP 与 Studio 连接独立运行。拉取和提交模型时，文件在本机与所选 Studio
之间传输。要在本地查询下载的模型，还需要配置本地数据连接。

[查看 Studio MCP 安装、权限、代理路由和排错指南](docs/studio-mcp.zh-CN.md)

## 隐私

本地 Dosi 连接你指定的数据源。仅使用本地分析功能时，无需向 Studio 发送模型或查询结果。
连接 Studio 后，远程工具请求会发送到所选站点，提交模型时会上传所选定义，监控查询由
Studio 执行。OAuth 凭据由客户端管理。编程智能体自身的数据处理规则仍然适用。

安装器可能会报告安装信息，可设置 `DOSI_NO_TELEMETRY=1` 关闭安装上报。

## 许可证

Copyright (c) 2025-present DatusAI, Inc.

本仓库中的插件代码采用 [Apache-2.0](LICENSE)。插件会下载并运行 dosi 引擎，引擎单独采用
[Elastic License 2.0](https://github.com/Datus-ai/dosi-dist/blob/main/LICENSE)。
