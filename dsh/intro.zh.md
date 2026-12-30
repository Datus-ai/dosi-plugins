[Dosi](https://dosi.datus.ai/zh/) 在本机加载语义模型。可以在 DeepSeek Harness 会话中查询指标、对比时间段、查看数据关系并试算决策。

## 快速上手

安装插件后，用 **dosi-setup** 设置 DSH。已有匹配的 Dosi 版本时使用 `register`，首次安装时确认后使用 `install`。重启宿主加载随 Dosi 分发的指南和 MCP 工具。

打开项目目录。默认模型目录是 `subject/semantic_models/<数据源>/`，共享本体放在 `subject/ontology/`，决策放在 `decisions/`。编辑文件后，同一会话即可读取新内容。

使用 **dosi-connect** 配置本地连接。`/dosi-connect list` 列出已有配置，`/dosi-connect discover` 显示可用的本地数据库文件和可导入的配置。输入 `/dosi-connect test {"name":"<数据源>"}` 测试指定连接。对话中只填写非敏感信息和变量名，密码留在本机。保存需要确认并通过连接测试。

## Dosi 侧栏

选择模型查看指标和校验结果。打开血缘页面查看当前模型，HTML 文件内嵌完整血缘数据，请保存在有访问权限的位置。

![Dosi 项目侧栏](intro.zh.webp)

选择决策后，可基于已保存的记录试算，或授权按日期查库。修改参数后比较各分支的命中数。试算不改变默认值，也不生成生产记录。记录缺少必要输入时，系统会指出缺项并停止重放。

Studio 可按需登录。登录后 DeepSeek Harness 连接到指定站点，本地查询仍使用本地连接。[Studio 接入指南](https://github.com/Datus-ai/dosi-plugins/blob/main/docs/studio-mcp.zh-CN.md)
