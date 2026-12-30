# Dosi 编程智能体插件

[English](README.md) · [Dosi 使用指南](https://dosi.datus.ai/zh/) · [Studio 接入](docs/studio-mcp.zh-CN.md)

Claude Code、Codex 和 DeepSeek Harness 可以直接使用 Dosi 的语义模型、指标、本体和决策。每个会话持有一个本地 `dosi-server` 进程。智能体通过 MCP 使用工具，宿主通过同一进程的私有 HTTP 接口获取状态、校验结果和页面。

## 安装和升级

此分支需要带原生 Skill 和 `--local-http` 的 Dosi 发行包。插件适用于 macOS 和 Linux，需 Python 3.9 或更高版本。

| 宿主 | 安装插件 | 宿主名称 |
|---|---|---|
| Claude Code | 依次执行 `/plugin marketplace add Datus-ai/dosi-plugins` 和 `/plugin install dosi@dosi-plugins` | `claude` |
| Codex | 依次执行 `codex plugin marketplace add Datus-ai/dosi-plugins` 和 `codex plugin add dosi@dosi-plugins` | `codex` |
| DeepSeek Harness | 安装 pnpm 后执行 `dsh plugin --profile web add github:Datus-ai/dosi-plugins` | `dsh` |

加载插件的 **dosi-setup** 指南。在受信任的插件安装目录下运行 `bin/dosi-setup <宿主名称> install`，调用官方安装器。已有匹配版本时用 `register` 注册。完成后重新加载插件并重连。插件不会迁移项目文件。

Claude Code 和 Codex 分别在 `~/.claude/skills` 和 `~/.agents/skills` 下注册目录链接，DSH 直接读取 Dosi 安装目录。使用 `upgrade` 更新。禁用或卸载前用 `remove` 清理本宿主管理的链接，保留用户文件、其他宿主注册和共享安装。

宿主提示信任 Hook 时，请先核对安装目录中的命令。Codex 新装后，即使已经能看到 MCP 工具和指南，Hook 仍可能处于未信任状态。启用 Hook 后才能通过消息操作连接、获取编辑反馈。不能逐次确认写入的宿主应关闭写入权限，避免自动批准 `run_decision`。

Codex 通过原生 MCP 确认框授权执行决策。只执行一次时，选择单次允许。Claude Code 通过执行前的 Hook 请求确认。

## 工作区和连接

编辑后，宿主可以返回 `project_validation`。`validated_decisions` 中的规则已通过静态检查。MCP 工具 `validate` 只检查语义模型。没有收到项目反馈时，决策校验状态仍待确认。分支命中情况需要通过试算或执行核实。

默认模型目录是 `subject/semantic_models/<数据源>/`，本体和映射放在 `subject/ontology/`，决策放在 `decisions/`。宿主可分别通过 `DOSI_MODEL`、`DOSI_ONTOLOGY`、`DOSI_DECISIONS`、`DOSI_CONNECTIONS`、`DOSI_RECORDS` 和 `DOSI_BUILD_DIR` 覆盖模型、本体、决策、连接、运行记录和构建目录。修改配置或权限后重连。

优先复用已绑定的连接。需要配置时按 **dosi-connect** 指南在对话中选择。Claude Code 和 Codex 支持输入 `dosi connect list`、`dosi connect discover` 或 `dosi connect test {"name":"<数据源>"}`。DSH 使用 `/dosi-connect` 加相同的操作。设置中只传非敏感信息和环境变量名，密码留在本机。保存时需要明确提供 `"confirm":true`，Dosi 实测成功才会写入。宿主无法确认会话时，先在本机配置连接并重连。

## 使用

- 查询和归因分别使用 `dosi-query` 和 `dosi-attribution`。宿主直接展示 MCP 返回的结果。未建模的源表需要单独授权的数据工具或已有结构资料。
- 使用 `dosi-modeling` 和 `dosi-ontology` 编辑模型和映射，宿主负责文件权限、预览和撤销。项目校验区分模型错误和决策错误。
- Claude Code 使用 `/dosi metrics` 和 `/dosi lineage [指标]`，Codex 在对话中输入 `dosi metrics` 或 `dosi lineage [指标]`。多个模型时，用 `dosi status` 获取标识并附加 `model=<标识>`。DSH 在右侧栏选择模型并打开血缘。HTML 内含所选模型完整信息，可离线使用，注意访问权限。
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
