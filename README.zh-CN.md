# Dosi 编程智能体插件

[English](README.md) | **简体中文**

[Dosi](https://dosi.datus.ai/zh/) 是一个基于 Apache Ossie（原 OSI）的本地数据语义层，
这个仓库是它面向各种编程智能体的插件。Claude Code、Codex 和 DeepSeek Harness 各有专门的插件，
其他智能体使用同一套 skill。在智能体里，你可以：

- 连接数仓或本地文件
- 构建语义模型和可复用的指标
- 直接提问，答案由这些指标计算得出（你要时也给出 SQL）
- 查看指标是怎么算的、数据从哪里来
- 把反复要做的判断写成决策：建在指标上的规则
- 在问题需要时构建本体（ontology）

| | Claude Code | Codex | DeepSeek Harness | 其他智能体 |
|---|---|---|---|---|
| 安装方式 | [插件](#claude-code) | [插件](#codex) | [插件](#deepseek-harness) | [一句话安装](#其他智能体) |
| 各个 skill | 有 | 有 | 有 | 有 |
| 智能体怎样调用 dosi | MCP 工具 | MCP 工具 | 命令行 | 命令行，也可以自己配置 [MCP](https://dosi.datus.ai/zh/agents/mcp-server/) |
| 自动安装 dosi | 有 | 有 | 有 | 由智能体按安装说明完成 |
| 每次改模型后自动校验 | 有 | 有 | 有 | 靠 skill 里的规则 |
| 对话旁边的界面 | [状态栏、`/dosi`、血缘面板](#claude-code状态面板与结果表格) | 没有 | [Dosi 页面](#deepseek-harnessdosi-页面) | 没有 |

本地分析在你的机器上运行。你也可以连接 Datus Studio，与团队共享指标定义、提交模型审核、配置监控和告警。

## 安装

三个插件首次启动时都会在后台下载最新版 dosi（约 10 秒），无需再安装其他东西。之后在对话里说
“升级 dosi”就能更新到新版本；有新版本发布时，插件也会提一句。

### Claude Code

在 Claude Code 提示符中输入：

```
/plugin marketplace add Datus-ai/dosi-plugins
/plugin install dosi@dosi-plugins
```

然后运行 `/reload-plugins`，或开启新会话。

在 Claude Code 2.1.275 及以上版本，一行即可完成两步：
`/plugin install dosi --marketplace Datus-ai/dosi-plugins`。在 shell 中则运行
`claude plugin install dosi --marketplace Datus-ai/dosi-plugins`。

### Codex

```bash
codex plugin marketplace add Datus-ai/dosi-plugins
codex plugin add dosi@dosi-plugins
```

也可以在运行第一条命令后，在 Codex 里打开 `/plugins` 安装 **dosi**。
Codex 的沙箱默认不能访问网络，连接云上数仓之前，需要先为会话放开网络；本地文件不受影响。
[Codex 使用说明](https://dosi.datus.ai/zh/agents/codex/)

### DeepSeek Harness

在网页界面打开**插件 → 添加插件**，填入 `https://github.com/Datus-ai/dosi-plugins`。
也可以在 shell 中运行：

```bash
npx @deepseek-ai/dsh plugin --profile web add github:Datus-ai/dosi-plugins
```

两种方式都要求 `PATH` 上有 `pnpm`。装好后重启 DeepSeek Harness 生效。
[DeepSeek Harness 使用说明](https://dosi.datus.ai/zh/agents/deepseek-harness/)

### 其他智能体

对 Gemini CLI、Cursor、OpenCode、Grok 或其他任何智能体说：

> 按照 https://dosi.datus.ai/agent-install.md 安装 Dosi

智能体会以它支持的方式安装 dosi 和各个 skill。

## 连接 Datus Studio（可选）

使用本地 Dosi 无需 Studio 账号。DeepSeek Harness 在 [Dosi 页面](#deepseek-harnessdosi-页面)上登录。Codex 和 Claude Code 还可以通过 HTTP MCP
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

## 教程：10 分钟从零到 ontology

在各个智能体里步骤都一样。把示例数据集（20 万条订单，含客户和商品）放进一个空目录：

```bash
mkdir dosi-try && cd dosi-try
curl -fsSLO https://dosi.datus.ai/orders-200k.duckdb
```

在这个目录里启动你的智能体（DeepSeek Harness 则是在这个目录里开一个会话），然后依次输入下面的提示。
耗时是在 Claude Code 里实测的，换成其他智能体或模型会有出入。

### 1. 连接数据，约 10 秒

> 帮我连上数据

插件会找到 `orders-200k.duckdb` 并直接连接，不会提问。
预期输出：一行确认，`local` 连接（duckdb，`orders-200k.duckdb`）已连上。

如果是你自己的数据，这一步会检测 dbt 项目或 Cube 的 `.env`，并询问使用哪个连接
（见[使用你自己的数据](#使用你自己的数据)）。

### 2. 构建语义模型，约 2 分钟

> 给这些数据建一个语义模型

智能体读取 schema，在 `subject/semantic_models/local/` 里写出模型（Apache Ossie）并完成校验。
预期结果：3 个数据集、2 个关系、约 9 个指标。随后你会收到**最多三个**关于业务含义的问题，
例如"销售额是否包含已取消的订单？"。每个问题都附带推荐答案；选一个，或者直接说"按推荐的来"。

### 3. 用指标提问，约 15 秒

> 各地区每个月的销售额是多少？

预期输出：一句话结论、一张表，以及一行注明数据来源和行数的说明。
可以随意追问："只看 north"、"按周看"、"环比呢"，或者"给我看 SQL"。

### 4. 查看数字是怎么算出来的，约 15 秒

> 销售额是怎么算出来的？

预期输出：对话中的血缘树（表 → 数据集 → 指标）。想看完整的血缘图，说一声就会生成一个独立的 HTML 页面。
在 Claude Code 里，也可以用 `/dosi lineage revenue` 在面板里打开；在 DeepSeek Harness 里，到 Dosi 页面点开这个指标。

### 5. 查询明细记录，约 20 秒

> 列出金额最大的 10 个订单，带上客户地区和商品类目

预期输出：行级结果，关联关系由 dosi 自动选择。再试一个实体类问题：

> 哪些客户下单次数最多？

### 6. 构建 ontology，约 1.5 分钟

ontology 写明数据背后有哪些业务对象、它们之间是什么关系，之后就能直接按业务概念提问。在对话里说：

> 给这个模型构建一个 ontology。

助手在对话里写出 `subject/ontology/` 下的两个文件，包含 Customer、Order、Product 三个概念及其关联，
完成校验，只有在确实存在歧义时才会提问。问过几个涉及多类对象的问题后，它也可能主动建议一次。

### 7. 按业务概念提问，约 20 秒

> 每个商品类目下，哪个地区的客户买得最多？

预期结果：答案通过 `Order.placed_by.region`、`Order.purchases.category` 这样的概念路径计算得出，
这些路径在之后的问题中可以复用。

## 决策：建在指标上的规则

有些问题每周都要再问一遍，而且答案是一个动作，不是一个数：这些里面哪些要有人管、该怎么管？**决策**每次都用
同一套标准来回答：按某一天，根据指标和对象自己的属性，给每家门店、每个客户或每个物料一个且仅一个结论，并留下
每次执行的记录，这样以后能看到它有没有用，再来调整。用你自己的话说就行：

| 你说 | 插件做什么 |
|---|---|
| “有些门店在下滑，我想每周有人去看该看的那几家” | 先看你的数据，再问几个可以直接选的问题：谁来跟进、一次能跟进几家、怎样算有效果。每个选项都写明上周会选中哪些。然后建好这个决策 |
| “每周一给每家门店一个结论，连续三周低于目标的 90% 算严重，……” | 照你说的建好，用某一天跑一遍，给你看各种结论、一个例子，以及以后怎么判断它有没有用 |
| “用最近七个周一比一下 85% 和 95%” | 各版本跑同样的日子，并排给出结果分布、换了结论的对象、规则改了什么。你选定之前决策不变 |
| “上线：给定时任务写个脚本，再给另一个 agent 配好 MCP” | 两样都写好，并完成第一次正式执行。不管从哪里执行，正式执行都有记录 |
| “上线六周了，达到目标了吗？要改什么？” | 用后来发生的数据评判生产中实际作出的决策；每条修改建议都先在同样的日子上试过；也会说明历史数据回答不了什么 |

规则可以调用你自己的 Python 函数，例如评分卡。函数只有在你同意后才会执行：命令行每次询问；
也可以在环境里设置 `DOSI_ALLOW_PROGRAM=true`，对整个会话生效，MCP server 执行函数也需要它。

语言和命令见[决策文档](https://dosi.datus.ai/zh/reference/decisions/)。

## 各个智能体独有的功能

没有这些，上面的每一步也照常可用。

### Claude Code：状态、面板与结果表格

插件会绘制自己的界面，这些都不会改变 Claude 读到的内容。

- **状态栏**：项目的实时状态，例如 `dosi: duckdb:local · 3 datasets · 8 metrics · ontology 3`。
  每次执行 dosi 命令、每次修改模型或 ontology 后都会更新；项目里既没有连接也没有模型时不显示。
- **`/dosi`**：当前连接、有哪些模型及其是否通过校验、数据集和指标的数量、ontology，
  以及下一步。`/dosi metrics` 列出所有指标及其说明；指标归了业务目录时，按目录展示成树。
- **`/dosi lineage [指标]`**：打开血缘面板。在终端里以树的形式展示一个指标由什么算出，
  或一张表被哪些指标依赖；在 Claude Code Desktop 中还会绘制完整的血缘图，并高亮所选路径。
  按 `h` 可同时生成 HTML 页面。
- **输入框上方的提示条**，只在有事可做时出现：模型校验有问题，或目录里有数据但还没有连接。
- **结果展示**：`dosi … --format json` 的结果显示为表格，下方注明数据来源和行数，
  SQL 点一下即可展开。命令出错时显示错误、原因和下一步建议。

### DeepSeek Harness：Dosi 页面

在网页界面打开右侧边栏，选 **Dosi**，可以看到当前项目的数据连接、各个模型和其中的错误，以及每个指标和数据集的定义和来源。
项目里有决策时，页面会画出决策树，还可以换参数试算；有本体时，会列出业务概念和它们之间的关系。模型改动后，页面会自动更新。
页面的 **Datus Studio** 一栏可以[设置 Studio 地址](docs/studio-mcp.zh-CN.md#deepseek-harness)，查看当前登录的用户，以及登录、退出和切换用户。

![DeepSeek Harness 里的 Dosi 页面：数据连接、模型，以及一个指标的定义和来源](dsh/intro.zh.webp)

### Codex：只读工具

dosi 的 MCP 工具标记为只读，Codex 调用时不必逐次确认，在 `codex exec` 里也一样。只有执行决策的那个工具例外，它每次都会留下记录。
用 `/mcp` 可以看到这些工具。Codex 一开始就能看到完整的工具清单；需要本体或决策的工具，在项目里还没有时会说明缺什么。

## 使用你自己的数据

在你的项目目录中启动智能体，直接问数据问题即可。插件的行为与教程相同，只有第 1 步不同：

| 目录中有什么 | 第 1 步会做什么 |
|---|---|
| dbt 项目（`dbt_project.yml`、`~/.dbt/profiles.yml`） | 用 `dosi migrate conf` 转换 profiles，并询问使用哪个 target，默认推荐项目当前的 target |
| Cube 的 `.env` | 以同样方式转换 `CUBEJS_DB_*` 配置 |
| `.duckdb` / `.sqlite` 文件 | 直接连接，与教程相同 |
| 都没有 | 询问数据在哪里（你已经说过的不再问），然后写出连接配置 |

智能体不会向你要密码。需要口令时，它在配置里写一个 `${NAME}` 占位符，请你自己填：
直接在 `dosi-connections.yaml` 里换成口令（这个文件不进 git，写明文没问题），或者把 `NAME=...`
写进 `~/.config/dosi/secrets.env`。下一次调用就会生效，不用重启。
暂不支持浏览器 SSO 登录（`authenticator: externalbrowser`），请改用密钥对认证或口令。

各个 skill 都要求 Agent 不打开存放连接和口令的文件，这些文件由 dosi 读取。这只是要求，不是强制拦截。
想让 Claude Code 拒绝读取，在 `~/.claude/settings.json` 里加上规则：

```json
{"permissions": {"deny": ["Read(**/dosi-connections.yaml)", "Read(~/.config/dosi/secrets.env)", "Read(**/.env)"]}}
```

## 插件组成

| 组件 | 作用 |
|---|---|
| [`skills/datus-semantichub`](skills/datus-semantichub/SKILL.md) | 查看 Studio 指标和血缘，下载模型，提交变更审核 |
| [`skills/datus-monitor`](skills/datus-monitor/SKILL.md) | 管理 Studio 监控，查看观测值，确认告警 |
| [`skills/datus-artifacts`](skills/datus-artifacts/SKILL.md) | 查找已发布的 Subagent 和 Decision，连续追问或执行决策求值 |
| `bin/datus-studio` | 配置并检查 Studio 连接，调用客户端管理 OAuth 授权 |
| `skills/dosi-connect` | 连接数仓或本地文件。用 `dosi migrate conf` 转换 dbt / Cube 配置。口令由你自己在对话之外填写 |
| `skills/dosi-modeling` | 新建和修改语义模型（Apache Ossie），并和你的 SQL、参考数字核对 |
| `skills/dosi-query` | 用指标和明细记录回答问题，也可以只给 SQL |
| `skills/dosi-attribution` | 解释指标为什么变化：按公式拆，也按地区、商品、客户等拆 |
| `skills/dosi-view` | 在对话中和本地 HTML 页面里展示指标血缘与 ontology 图 |
| `skills/dosi-ontology` | 构建 ontology，并按业务概念回答问题 |
| `skills/dosi-decision` | 在指标上编写决策、对比各版本、上线执行，并复盘后来的效果 |
| `skills/dosi-upgrade` | 告诉你当前运行的 dosi 版本，并在你要求时安装新版本。新版本如果改了模型文件格式，会先检查文件、做好备份，再告诉你改了什么。也负责把项目文件从旧的 `dosi/` 目录搬出来 |
| `agents/dosi-modeler`、`agents/dosi-ontologist` | 在你要求时，在后台完成建模或构建 ontology |
| `hooks/` | 安装最新版 dosi，告诉 Agent 项目当前的状态，校验每次模型修改，并让 dosi 自己的命令不弹确认（Claude Code）。在没有用到 dosi 的项目里什么也不做。`register.tsx` 是 Claude Code 界面：状态栏、`/dosi`、提示条、血缘面板和结果表格 |
| `bin/dosi` | 运行插件装好的 dosi：第一次使用时装最新版，且不低于 `DOSI_MIN_VERSION`。在对话里说“升级 dosi”（`bin/dosi-upgrade`）即可更新到更新的版本 |
| `bin/dosi-check-mcp` | 启动一份 MCP 配置里写的 dosi-server，说明它能不能执行决策、还缺什么 |
| `.claude-plugin/`、`.codex-plugin/`、`dsh/` | 各个智能体加载的部分：Claude Code 和 Codex 的插件清单，以及带 **Dosi** 页面的 DeepSeek Harness 插件。三者共用上面的 skill 和校验 |

查询、模型、ontology 和决策具体怎么写，不在这些 skill 里：它们让智能体去读 dosi 自带的说明（`dosi skill list`），
dosi 的工具也自带说明。所以只升级 dosi，智能体就能用上新的写法。

### 在项目中生成的文件

```
subject/
├─ semantic_models/
│  └─ <数据源>/            # 和连接同名
│     └─ <模型>.yml        # Apache Ossie 语义模型：请提交
└─ ontology/               # 仅在构建 ontology 后生成：请提交
decisions/
└─ <名字>/                 # 仅在写了决策后生成：规则、函数和目标：请提交
.dosi/                     # 每次决策执行的记录，包含读到的数据：会加入 .gitignore，复盘要用，请保留
dosi-connections.yaml      # 生成的连接配置；可能包含密钥，因此会加入 .gitignore
```

[Datus](https://docs.datus.ai/) 也把模型、ontology 和决策放在这些目录里，同一个项目用哪个打开都行。

**早期版本的插件**把它们放在 `dosi/` 目录，现在不再读取。打开项目后直接问一个数据问题，或者说“把我的 dosi 文件搬过来”，
智能体会先列出每个文件要搬到哪里，你同意后再复制。原文件会保留，由你决定什么时候删。

## 故障排查

| 现象 | 解决办法 |
|---|---|
| Claude Code：`Plugin "dosi" not found in any marketplace` | Claude Code 版本低于 2.1.275。请使用上面的两行安装方式 |
| `dosi_installing` | 首次二进制下载仍在进行。稍等几秒，智能体会自动重试 |
| Codex：`network_blocked` | 会话没有放开网络。放开后再问一次 |
| Codex：`/mcp` 里没有 `dosi` | 会话启动时首次下载还没完成。开启新会话 |
| DeepSeek Harness：**添加插件**失败 | 它运行时的 `PATH` 上没有 `pnpm`。装好后重试 |
| DeepSeek Harness：右侧边栏没有 **Dosi** | 插件版本太旧。重新运行 `add` 命令，然后重启 |
| 受限网络下出现 `install_failed` | 设置 `DOSI_SOURCE=oss`（阿里云镜像）或 `DOSI_SOURCE=cloudflare`，然后开启新会话 |

### 更新和卸载

| 智能体 | 更新插件 | 卸载 |
|---|---|---|
| Claude Code | 先运行 `claude plugin marketplace update dosi-plugins`，再运行 `claude plugin update dosi@dosi-plugins` | `/plugin uninstall dosi@dosi-plugins`，下载的二进制也会一并删除 |
| Codex | 先运行 `codex plugin marketplace upgrade dosi-plugins`，再运行 `codex plugin add dosi@dosi-plugins` | `codex plugin remove dosi@dosi-plugins` |
| DeepSeek Harness | 重新运行 `add` 命令，然后重启 | `npx @deepseek-ai/dsh plugin --profile web remove dsh-plugin-dosi` |

## 隐私

本地 Dosi 连接你指定的数据源。仅使用本地分析功能时，无需向 Studio 发送模型或查询结果。
连接 Studio 后，远程工具请求会发送到所选站点，提交模型时会上传所选定义，监控查询由
Studio 执行。OAuth 凭据由客户端管理。编程智能体自身的数据处理规则仍然适用。

安装器可能会报告安装信息，可设置 `DOSI_NO_TELEMETRY=1` 关闭安装上报。

## 许可证

Copyright (c) 2025-present DatusAI, Inc.

本仓库中的插件代码采用 [Apache-2.0](LICENSE)。插件会下载并运行 dosi 引擎，引擎单独采用
[Elastic License 2.0](https://github.com/Datus-ai/dosi-dist/blob/main/LICENSE)。
