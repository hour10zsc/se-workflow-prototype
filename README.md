# 序流：从想法到开发任务的工作台 v3.10

课堂作业 1（想法 → 需求）、课堂作业 2（设计规格 → 任务编排）与课堂作业 3（全链路可观测与复盘）已串联：作业 1 导出的设计规格可直接导入作业 2，任务计划可冻结为真实执行运行，计划任务会映射到验证节点并回写验证状态；验证节点按 DAG 依赖和并发上限执行，执行过程统一写入观测事件并支持逐帧回放。
作业 1 按 HAMA-Loop 机制完整落地 7 阶段、12 角色与权限矩阵、四轮讨论协议、四维独立评价、三道人工关口、三条可执行反馈回路、四条制品状态机与 7 个交接质量门；并加入双向追踪覆盖率、七项指标硬阈值、异常闭环演练、待澄清清单与观测事件筛选；补强机制真实性（二次核查真实签署、人工裁决、附条件放行、回路结束条件、异常按类型专属校验）；再补齐可观测与归因（指标趋势、门检证据指针、回放分轨）与导览模式。作业 2 提供 PM 候选、程序校验、依赖与资源排程、可视化与导出。
设计保留需求基线、版本和 R/M/AC 编号。**两阶段均为规则演示与人工审批，不代表目标产品已实现或通过测试。**

## 课堂作业 1（上游）
- 离线原型：双击 `classroom1/offline.html`（无需 Node/模型/联网）；可点"一键自动演示"走完流程，在"回放复盘"按轨道逐帧追溯，并导出全过程证据链（Markdown/JSON）。另可点"异常闭环演练"自动跑完登记→指派→处理→验证→关闭，点"开始导览讲解"按 15 步顺序讲解。
- 交付文档：机制全文 `docs/课堂作业1-机制设计说明.md`；实跑验收 `docs/课堂作业1-想法到需求-验收.md`；讲解顺序 `docs/课堂作业1-课堂演示脚本.md`；答辩逐句稿 `docs/课堂作业1-答辩稿.md`。
- 可复现验证：`npm run verify:classroom1`，产物写入 `.orchestrator/classroom1-demo/`；`npm test` 全库 77 项。
- 交接演示：在作业 1 的"设计规格"页下载 Markdown → 打开 `dist/index.html` 导入 → 规则引擎生成任务。

## 课堂作业 3（全链路可观测）
- 统一阶段视图：需求工程 → 设计规格 → 任务编排 → 执行冻结 → 真实执行 → 验收复盘。
- 任务执行覆盖：`T01–T06` 计划任务与验证节点关联，实时显示待执行、验证中、已验证、受阻。
- DAG 执行：验证节点通过前置依赖组成 DAG，支持 1–8 个节点并发；Web 模板中 Test 与 Lint 可并行，Build 等待前置完成。
- 重启恢复：服务重启时自动把在途节点标记为失败并将运行转为暂停，可继续或重试。
- 执行环境隔离：子进程只接收操作系统必需环境变量，不继承 API Key、Token、密码等敏感配置。
- 观测数据：SQLite `observability_events` 保存 `run_id / trace_id / category / type / node_id / actor / payload / created_at`。
- 实时执行：SSE 推送运行事件，支持开始、暂停、继续与失败节点重试。
- 事后复盘：运行指标、节点时间线、事件分类筛选、逐帧回放与 payload 查看。
- 流程定制：Web、CLI、数据、缺陷修复、自定义五种模板生成不同验证节点。
- 作业 1 入口：侧边栏“作业1 · 想法到需求”，或访问 `http://127.0.0.1:4173/classroom1/offline.html`。
- 交付文档：`docs/课堂作业3-可观测框架设计.md`、`docs/课堂作业3-验收.md`、`docs/课堂作业3-演示脚本.md`。
- 可复现验证：`npm run check` 与 `npm run verify:homework3`，产物写入 `.orchestrator/homework3-demo/`。

## 直接运行
离线查看：双击 offline.html 或 启动原型.cmd，无需 Node.js、模型或联网。离线版明确使用规则演示。
本机真实 PM：安装 Node.js 24 和 Git，双击 启动本机服务.cmd，或运行 npm start。服务就绪后再自动打开浏览器。
手动地址：http://127.0.0.1:4173/ 。本机界面配置模型 API，切换“真实 PM 模型”后生成。
公开 Sites 网址提供静态规则演示；真实 PM、SQLite 和 Git 验证运行需要本机 Node 服务，不能由静态网页执行。

## 本次改进
- v3.10：执行器升级为依赖 DAG 和有限并发调度，新增节点依赖、运行并发配置、DAG 死锁检测和并发执行测试；Web 自动案例改为 Test/Lint 并行、Build 汇聚。
- v3.9：增加任务级执行覆盖、run_tasks 持久化、验证节点与计划任务映射、重启恢复、子进程环境变量白名单和语法健康检查；测试扩至 76 项。
- v3.8：新增课堂作业 3 全链路可观测框架：统一事件模型、六阶段视图、SSE 实时观测、运行指标、逐帧回放、执行暂停/继续/重试、流程模板配置、作业 1 服务内入口及端到端验收脚本。
- v3.7：补齐论文式机制设计说明（主流程图、术语表、边界标注、7 阶段分述、隐私/安全条款、运行示例、机制到实现索引）与一页纸答辩稿；引擎新增指标趋势、门检证据指针、回放分轨并写入证据链；前端加入指标趋势表、轨道筛选与 15 步导览；测试扩至 68 项。
- v3.6：机制真实性补强——二次核查需复核人/结论/证据真实签署；人工裁决（裁决人/结论/依据）解除升级态；附条件批准需逐条放行才能进 PRD；回路触发后必须确认结束条件才能推进；X1–X8 关闭按类型做专属校验（拆环、可观察验收、脱敏、否决记录等）。证据链覆盖全部新动作，测试扩至 62 项。
- v3.5：双向追踪覆盖（含反向模块回溯）接入交接质量门；七项质量指标设硬阈值，不达标原因写入证据链；新增异常闭环演练、待澄清清单、观测事件筛选与课堂演示脚本。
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
npm run verify:classroom1
npm run verify:classroom2
npm run check
npm run verify:homework3
npm run build:offline
npm run build:classroom1

verify:classroom1 验证作业 1 的阶段门、需求基线与“导出规格 → 作业 2 解析/编排”的完整交接。
verify:classroom2 生成两类产品的 JSON 计划、Mermaid 图和汇总，保存于 .orchestrator/classroom2-demo/。
verify:homework3 串联作业 1 需求确认、作业 2 任务编排、隔离 Worktree、真实验证命令与观测回放，保存于 .orchestrator/homework3-demo/。
完整演示与验收步骤见 docs/课堂作业1-机制设计说明.md、docs/课堂作业1-想法到需求-验收.md、docs/课堂作业1-课堂演示脚本.md、docs/课堂作业1-答辩稿.md 与 docs/课堂作业2验收.md、docs/课堂作业3-可观测框架设计.md、docs/课堂作业3-验收.md 与 docs/课堂作业3-演示脚本.md。

## 实现边界
- 真实模型目前用于规格审查和 PM 任务分解；角色卡片表示任务分配，不代表已启动多个自治编码 Agent。
- 冻结执行快照推进的是模拟状态；另一个“真实验证运行”入口在隔离 Git Worktree 中执行测试、Lint 和构建命令。
- 真实验证运行尚未按计划自动编写目标产品代码；请勿把模拟完成或命令验证通过解释为目标产品已经完成。
- 工时是规则或模型估计。关键路径按依赖和工时计算；资源限制后的计划时长另算。
- 计划数据保存在浏览器；真实 PM 草稿、工作区、设计批准、验证运行及审计保存在 .orchestrator/orchestrator.sqlite。
- 本机 API 仅监听回环地址，拒绝跨站与非 JSON 写请求；不是多人共享后端。
- 暂停验证运行会在当前命令完成后停止后续派发，不强行中断在途命令。
- 任务验证覆盖表示计划任务被真实验证节点覆盖的程度；没有对应可执行验证命令的任务会保持待执行，不会被伪造为已验证。
- 命令环境已做变量白名单，但仍不是操作系统级恶意代码沙箱；执行不可信仓库前仍需额外隔离。
- 可观测事件与回放是单次运行级追踪，不是跨服务分布式追踪；静态离线页不连接本地观测 API。
- DAG 并发在单机进程内执行，不是分布式任务队列；并发上限按运行快照保存。

## 文件
classroom1/engine.mjs：作业 1 HAMA-Loop 7 阶段、12 角色与权限矩阵、四轮讨论协议、四维独立评价、三道人门、三条可执行回路（含结束条件确认 satisfyLoopExit）、制品状态机、异常闭环（登记→指派→处理→验证→关闭 + X1–X8 专属校验）、二次核查签署（performSecondCheck）、人工裁决（recordRuling）、附条件放行（releaseCondition）、版本演变时间轴、7 个交接质量门、事件回放帧与分轨（replayTrack / replayTrackSummary）、证据链导出、质量指标与硬阈值、指标趋势（metricTrend）、门检证据指针（gateEvidence）、双向追踪覆盖、需求追踪与 PRD 目录导出（纯逻辑，浏览器/测试共用）。
classroom1/index.template.html、build-classroom1.mjs：作业 1 界面模板与单文件离线构建。
classroom1/offline.html：作业 1 离线原型（双击即用）。
scripts/verify-classroom1.mjs、tests/classroom1.test.mjs、tests/classroom1-ui.test.mjs：作业 1 验证、单元测试与离线页内联脚本冒烟测试。
dist/design.mjs：结构化设计、模块规则与候选任务契约。
dist/engine.mjs：规格解析、计划装配、依赖校验、关键路径和资源排程。
server/model.mjs：模型配置、规格审查、真实 PM、一次修复与拒绝机制。
server.mjs / server/db.mjs / server/runner.mjs：本机 API、SQLite、隔离验证执行。
server/observability.mjs、server/workflows.mjs：统一观测事件、指标与回放服务，以及任务到验证节点的映射和工作流模板。
scripts/verify-homework3.mjs、tests/observability.test.mjs：作业 3 端到端验收和观测/模板测试。
dist/app.mjs：界面、人工调整、来源追踪、阶段门和模拟。
