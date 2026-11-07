# 讨论末尾的入库选项

已选择 ima 插件的对话形成可复用答案后，先回答，再调用 `ima_offer_knowledge_save({topic})`。同主题有实质追问时，答完再次调用。主技能负责触发条件与暂停提示偏好；MCP 初始化说明同时覆盖其他客户端。

这个只读工具返回 `ui://ima/discussion-intake` 卡片。卡片只接收简短主题；展示和“继续聊”不写 D1、R2 或 ima，不创建草稿。点击“现在归纳入知识库”才使用 MCP Apps `ui/message` 向当前对话发送真实用户消息。消息要求整理同主题截至最新一轮的完整相关问答，由既有知识入口完成检索、主卡新建或更新及正文读回。卡片的“已发出”仅表示宿主接收了请求，不表示保存完成。

发送期间禁用重复点击；宿主拒绝或超时后恢复重试并显示可直接发送的文字。读取 UI 资源与工具调用沿用现有所有者/受控桥接鉴权；资源 URI 精确匹配。卡片不访问第三方网络或接触凭据。宿主不渲染 MCP App 时保留文本提示；不承诺后台监听、浏览器强制弹窗或未选择插件的聊天。

接口遵循 [MCP Apps 规范](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/draft/apps.mdx) 和 [OpenAI MCP Extensions](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md)。UI 卡片在浏览器模拟宿主内验证了第一轮展示、继续讨论无保存请求、第二轮主题更新及单次发送；生产 ChatGPT 网页对话的自动触发和卡片位置仍需实际宿主观察。

验证：`node --test tests/*.test.mjs`；`node scripts/build.mjs`；`node scripts/validate-artifact.mjs`。新增测试覆盖只读展示、UI 资源和鉴权、主题安全显示、继续追问、重复点击、宿主确认和发送失败恢复。
