# 序流：设计规格到开发任务与编排工作台 v3.2

当前交付课堂作业 2：产品 Design Spec → PM 任务候选 → 程序校验 → 依赖与资源排程 → 可视化、调整及导出。
后续再接入想法讨论、建设方案、独立评价与需求确认。设计保留需求基线、版本和 R/M/AC 编号。

## 直接运行
离线查看：双击 offline.html 或 启动原型.cmd，无需 Node.js、模型或联网。离线版明确使用规则演示。
本机真实 PM：安装 Node.js 24 和 Git，双击 启动本机服务.cmd，或运行 npm start。服务就绪后再自动打开浏览器。
手动地址：http://127.0.0.1:4173/ 。本机界面配置模型 API，切换“真实 PM 模型”后生成。
公开 Sites 网址提供静态规则演示；真实 PM、SQLite 和 Git 验证运行需要本机 Node 服务，不能由静态网页执行。

## 本次改进
- 增加完整的校园实验室预约 Web 设计和 CSV 去重 CLI 设计，包含模块、文件范围、接口、数据、异常与可观察验收。
- 规则演示按实际模块拆分；CLI 不再生成前后端任务。
- 真实 PM 调用 OpenAI 兼容 / DeepSeek 接口生成任务 JSON，服务端检查编号、模块/需求覆盖、验收、工时与依赖。
- 无效候选最多修复一次，仍失败明确拒绝；没有模型密钥或调用失败不会冒充真实模型成功。
- 计划记录生成来源、模型、尝试次数、设计版本和模块映射，真实模型计划及排程保存为 SQLite 草稿。
- 保留依赖图、任务清单、Agent 分工、工时/并发排程、阶段门、变更历史、冻结模拟快照、证据与 JSON 导出。

## 配置模型
复制 .env.example 为 .env，填写 DEEPSEEK_API_KEY 或 MODEL_API_KEY；也可在界面的“模型 API”中配置。
MODEL_BASE_URL 是 OpenAI 兼容基础地址，例如 https://api.deepseek.com 或 https://api.openai.com/v1。
运行时输入密钥仅保存在服务内存，浏览器仅保存非密钥连接偏好；不要提交 .env。
只有配置密钥并实际生成后，计划才标记 generation.mode=model。规则演示标记 rule。

## 输入设计规格
从 examples/设计规格模板.md 开始，保留稳定需求编号 R01、模块编号 M01 和验收编号 AC-01。
模块必须说明职责、类型、输入输出、文件范围、关联需求，以及需要时的依赖模块。
完整示例见 examples/校园预约系统.md 和 examples/CSV去重命令行工具.md。
支持 TXT / Markdown / DOCX 正文导入；FR-01 编号与“需求”标题会规范化为内部 R01 功能需求。
结构检查只验证字段和引用，不是业务设计质量评分。缺少关键模块或验收时，G1 不允许发布；G2 仍需人类复核。
API：POST /api/plans/generate，输入 {specText,config}；成功 201 返回 {plan,planning,designId}，无效输入或候选返回 422。

## 验证与演示
npm test
npm run verify:classroom2
npm run build:offline

verify:classroom2 生成两类产品的 JSON 计划、Mermaid 图和汇总，保存于 .orchestrator/classroom2-demo/。
完整演示与验收步骤、对外部项目的实跑记录见 docs/课堂作业2验收.md。

## 实现边界
- 真实模型目前用于规格审查和 PM 任务分解；角色卡片表示任务分配，不代表已启动多个自治编码 Agent。
- 冻结执行快照推进的是模拟状态；另一个“真实验证运行”入口在隔离 Git Worktree 中执行测试、Lint 和构建命令。
- 真实验证运行尚未按计划自动编写目标产品代码；请勿把模拟完成或命令验证通过解释为目标产品已经完成。
- 工时是规则或模型估计。关键路径按依赖和工时计算；资源限制后的计划时长另算。
- 计划数据保存在浏览器；真实 PM 草稿、工作区、设计批准、验证运行及审计保存在 .orchestrator/orchestrator.sqlite。
- 本机 API 仅监听回环地址，拒绝跨站与非 JSON 写请求；不是多人共享后端。
- 暂停验证运行会在当前命令完成后停止后续派发，不强行中断在途命令。

## 文件
dist/design.mjs：结构化设计、模块规则与候选任务契约。
dist/engine.mjs：规格解析、计划装配、依赖校验、关键路径和资源排程。
server/model.mjs：模型配置、规格审查、真实 PM、一次修复与拒绝机制。
server.mjs / server/db.mjs / server/runner.mjs：本机 API、SQLite、隔离验证执行。
dist/app.mjs：界面、人工调整、来源追踪、阶段门和模拟。
