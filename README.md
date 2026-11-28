# 序流 软件开发任务编排原型

课堂作业 2 的交互原型：输入产品设计规格 → PM 任务分解 → 编排生成 → 可视化与调整。

在线演示：[打开序流原型](https://se-workflow-group11-1117.devotedmoat8.chatgpt.site/)。链接可分享给老师和同学。

在 GitHub 下载完整项目：点击 **Code → Download ZIP**，解压后按下方说明运行。

## 直接运行

双击 `offline.html`，或双击 `启动原型.cmd` 自动在默认浏览器中打开。离线版已包含页面、样式和全部应用逻辑，无须 Node.js、安装依赖或联网。建议使用 Edge 或 Chrome。

本机服务请使用 Node.js 24，并确保 Git 位于 PATH 中；本次验证版本为 Node.js 24.18.0。离线版不需要 Node.js 或 Git。

开发模式仍可运行 `node server.mjs`，打开 http://127.0.0.1:4173 。`dist/index.html` 是开发入口；直接打开请使用根目录的 `offline.html`。修改源代码后运行 `node build-offline.mjs` 重新生成离线版。


## v2.0 优化重点

- **结构化设计规格**：需求支持角色、业务规则、数据对象、接口、非功能约束、验收标准、优先级和依赖，并提供规格完整度检查。
- **显式 Agent 模型**：项目经理、架构、后端、前端、测试和审查 Agent 是计划中的一等对象，任务绑定负责人、输入交付物、输出交付物和评审关系。
- **设计态 / 执行态分离**：设计态允许修改任务与依赖；发布后形成不可变执行快照，模拟只更新快照状态，不污染设计计划。
- **新增 Agent 协作视图**：展示规格完整度、Agent 负载、任务分配、输入输出和需求到 Agent 的映射。
- **离线版同步升级**：`offline.html` 已重新构建，继续支持零依赖演示。

## 三分钟演示

1. 展示“轻聊”的设计规格，点击“生成任务与编排”。
2. 在依赖图点击任务，查看需求来源、角色、工时、交付物和验收标准。
3. 修改一个任务的工时或依赖，保存并观察重新编排。尝试设置循环依赖，验证系统拒绝保存。
4. 切换“执行计划”查看资源约束下的时间安排，点击“模拟执行”观察状态流转与暂停、恢复。
5. 切换“拾光”规格，重新生成，展示任务内容随产品变化。
6. 修改粒度、流程模板、并发或质量策略，重新生成比较结果。
7. 在“需求追踪”查看覆盖关系，导出完整 JSON。

## 输入格式

支持粘贴文本、导入 TXT / Markdown / DOCX，单文件不超过 2 MB。DOCX 提取正文与表格内的段落，不识别扫描图片。推荐格式：

```text
# 校园预约系统
## 功能需求
R01 实验室查询：按日期与楼栋查询可用实验室。
R02 预约申请：提交预约并显示审批状态。依赖 R01。
## 非功能约束
仅允许已登录用户预约。
```

需求编号必须唯一；可用“依赖 R01、R02”声明前置需求。当前原型单次处理最多 20 项需求。非功能约束会保存在计划中，严格质量策略会增加复核任务。

## 实现边界

- PM Agent **由规则引擎模拟**，依据功能需求应用任务模板，并非真实大模型调用或完整的语义推理。它支持未知产品的结构化规格，但仍需人工检查拆分结果。
- 工时由规则估算，仅用于演示。依赖编排使用拓扑检查与受并发上限约束的列表调度，未建模每名开发人员的独立资源日历。
- 关键路径按依赖与工时计算，不含资源等待；计划时长包含并发限制，因此两者可能不同。
- **模拟执行不开发产品、不调用模型、不运行真实代码**。只演示任务按既定编排从待执行到完成的状态流转。
- 规则计划与模拟执行快照保存在当前浏览器的 localStorage；v3.1 的真实验证运行、审批与日志另存于本机 SQLite。导出 JSON 可保存完整任务、规格、配置与时间计划；导入功能仅接受设计规格，不是计划恢复入口。
- 用户修改输入后，旧计划继续显示并提示待重新生成。重新生成会替换当前计划和手动任务修改。
- 不包含账户、多人协作、Git 同步或生产环境执行器。

## 文件结构与后续接入

- `dist/engine.mjs`：规格解析、PM 规则模拟、依赖校验、关键路径与资源受限调度。
- `dist/app.mjs`：界面、可视化、人工调整、本地保存、模拟与导出。
- `dist/importer.mjs`：文本与 DOCX 正文导入。
- `dist/index.html` / `dist/style.css`：页面结构与响应式样式。
- `tests/engine.test.mjs`：跨产品生成、未知产品输入、配置变化、循环校验和调度约束测试。
- `server.mjs`：静态页面、模型配置与规格审查、真实验证执行 API。

接入真实 PM Agent 时，在服务端接收产品规格与配置，调用模型返回与 `plan.tasks` 一致的 JSON。经 `validateTasks()` 校验后，继续使用当前编排和可视化逻辑。模型密钥应保存在服务端，不应写入浏览器代码。

运行测试：`node --test tests/engine.test.mjs`。

## v3.0 阶段门、证据链与模型配置

- 阶段门 G1-G4：规格门、设计确认、执行冻结、验收证据；G1/G2 未通过时禁止发布执行。
- 变更影响分析：修改任务后显示下游任务、计划时长和关键路径变化。
- 设计版本历史：保存 D1、D2 等修订摘要，执行快照继续绑定旧修订。
- 任务证据链：支持文档、测试、接口、截图和评审证据。
- 跨视图联动：任务、Agent、需求、依赖图、任务清单和执行计划同步高亮。
- 模型 API 配置：支持 DeepSeek/OpenAI 兼容接口配置和连接测试，密钥只保存在本机服务内存。
- 依赖图修正：多行阶段保持从左到右连续排列。

### 模型 API

本地服务提供 `/api/model/status`、`/api/model/config`、`/api/model/test`。可点击右上角“模型 API”配置，或从 `.env.example` 创建 `.env`：

```text
DEEPSEEK_API_KEY=
MODEL_PROVIDER=deepseek
MODEL_BASE_URL=https://api.deepseek.com
MODEL_NAME=deepseek-chat
```

运行 `npm start` 后打开 `http://127.0.0.1:4173/`。离线 `offline.html` 支持全部规则演示，但不能调用模型 API。

## v3.1 真实执行 MVP

- SQLite 持久化：工作区、设计、批准、运行、节点、命令输出和审计日志。
- Git 隔离：从指定 `baseRef` 创建独立 Worktree，不修改主工作区。
- 受限命令执行：仅允许测试、Lint、构建、`git diff --check`、`node --test` 等白名单命令。
- 真实运行状态：`ready → running → succeeded/failed`，支持暂停和继续。
- SSE 实时更新：运行、节点和命令输出通过 `/api/runs/:id/events` 推送。
- 模型规格审查：`POST /api/model/review-spec` 调用真实模型并校验结构化 JSON。
- 审计日志：设计创建/批准、运行创建/状态、节点状态均写入 SQLite。

### 真实执行 API

```text
POST /api/workspaces
GET  /api/workspaces
POST /api/designs
POST /api/designs/:id/approve
POST /api/runs
GET  /api/runs/:id
GET  /api/runs/:id/events
POST /api/runs/:id/start
POST /api/runs/:id/pause
POST /api/runs/:id/resume
GET  /api/audit?runId=...
POST /api/model/review-spec
```

### 执行边界

- 使用 Git 已完成提交作为执行基线，不会自动包含未提交修改。
- 只执行工作区配置中的验证命令，不接受任意 shell。
- 不自动 commit、push 或合并。
- 当前真实执行是“验证执行”，用于运行测试、Lint 和构建；自动代码修改 Agent 尚未接入。
- 运行数据保存在 `.orchestrator/orchestrator.sqlite`。

### 运行控制与本机 API

- 暂停会在当前验证命令结束后阻止后续命令；不会中断已经启动的命令。
- 暂停后可点击“开始”或“继续”恢复；已结束的运行不能再暂停或继续。
- 本机 API 拒绝其他网站来源的请求，POST 请求需要 `Content-Type: application/json`。
