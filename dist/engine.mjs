import { enrichDesign, buildRuleTasks, normalizeCandidate } from './design.mjs';
import { DEFAULT_SAMPLE_ID, PERSONAL_NOTES_IDEA, personalNotesDesign } from './personal-notes-sample.mjs';
// Rule-based planning engine, version 2: structured specs + explicit agent roster.
export const AGENT_DEFINITIONS = [
  {
    id: 'agent-pm', name: '项目经理 Agent', role: '项目经理', shortName: 'PM', color: '#6b7f58',
    responsibility: '维护交付范围、里程碑、依赖关系和最终交付说明。',
    capabilities: ['计划拆解', '范围管理', '交付整理'],
  },
  {
    id: 'agent-arch', name: '架构 Agent', role: '架构师', shortName: 'AR', color: '#8975a4',
    responsibility: '定义模块边界、数据模型、接口契约与关键技术决策。',
    capabilities: ['架构设计', '数据建模', '接口契约'],
  },
  {
    id: 'agent-be', name: '后端 Agent', role: '后端开发', shortName: 'BE', color: '#5f9675',
    responsibility: '实现业务规则、服务端接口、数据持久化和权限校验。',
    capabilities: ['服务端', '数据持久化', '业务规则'],
  },
  {
    id: 'agent-fe', name: '前端 Agent', role: '前端开发', shortName: 'FE', color: '#6f8fb9',
    responsibility: '实现用户流程、页面状态、交互反馈和 API 对接。',
    capabilities: ['客户端', '交互状态', '接口联调'],
  },
  {
    id: 'agent-qa', name: '测试 Agent', role: '测试工程师', shortName: 'QA', color: '#b1985f',
    responsibility: '验证功能、异常、边界、非功能约束和需求覆盖。',
    capabilities: ['测试设计', '验收验证', '缺陷分析'],
  },
  {
    id: 'agent-review', name: '审查 Agent', role: '质量审查', shortName: 'RV', color: '#927d63',
    responsibility: '独立检查质量门槛、风险项、证据完整性和返工条件。',
    capabilities: ['质量复核', '风险评估', '证据审计'],
  },
];

export const DEFAULT_CONFIG = { granularity: 'standard', template: 'parallel', concurrency: 3, quality: 'standard' };

export const SAMPLES = {
  [DEFAULT_SAMPLE_ID]: {title:PERSONAL_NOTES_IDEA.title,text:personalNotesDesign()},
  social: { title: '轻聊 · 即时通讯产品', text: `# 轻聊 即时通讯产品设计规格

## 产品目标
为小型团队提供即时沟通与联系人管理。

## 用户角色
普通用户、群组管理员、平台运营人员。

## 功能需求
R01 用户注册与登录：支持手机号注册、验证码登录和退出。
- 角色：普通用户
- 规则：手机号唯一，验证码只能使用一次，登录失败不得暴露账号是否存在。
- 数据：用户账号、登录会话
- 接口：POST /auth/register、POST /auth/login、POST /auth/logout
- 验收：有效账号可以登录；错误验证码被拒绝；用户可以看到失败原因。

R02 联系人管理：支持搜索用户、发送好友申请、同意申请与删除联系人。
- 依赖：R01
- 角色：普通用户
- 规则：不能添加自己为好友；重复申请应被合并或拒绝。
- 数据：联系人关系、好友申请
- 接口：GET /users/search、POST /friend-requests、PATCH /friend-requests/{id}
- 验收：好友申请可以发送和处理；删除后不再出现在联系人列表。

R03 单人聊天：好友之间发送文字消息，支持历史记录和未读提示。
- 依赖：R01、R02
- 角色：普通用户
- 规则：只有好友可以发送消息；消息按时间排序；未读数在打开会话后清零。
- 数据：会话、消息、未读状态
- 接口：GET /messages、POST /messages、PATCH /conversations/{id}/read
- 验收：双方可以收发文字消息；断线重连后历史记录仍可读取；未读数正确更新。

R04 群组会话：支持创建群组、邀请联系人、发送群消息和退出群组。
- 依赖：R02
- 角色：普通用户、群组管理员
- 规则：只有群成员可以发消息；管理员可以移除成员；退出后不再接收新消息。
- 数据：群组、群成员、群消息
- 接口：POST /groups、POST /groups/{id}/members、POST /groups/{id}/messages
- 验收：群组创建和邀请成功；退出后权限立即失效；群消息只对当前成员可见。

## 非功能约束
保护用户隐私；服务端校验访问权限；聊天记录持久化；关键接口响应时间小于 500ms。

## 验收标准
登录、联系人、单聊和群聊的主流程均可完成。
权限、异常输入和断线恢复均有可验证结果。` },
  notes: { title: '拾光 · 内容分享社区', text: `# 拾光 内容分享社区设计规格

## 产品目标
让用户记录生活、分享图文并发现感兴趣的内容。

## 用户角色
内容创作者、普通浏览者、内容审核员。

## 功能需求
R01 账号与个人主页：支持邮箱注册、登录和个人资料修改。
- 角色：内容创作者、普通浏览者
- 规则：邮箱唯一；用户只能修改自己的资料。
- 数据：用户账号、个人资料
- 接口：POST /accounts、POST /sessions、PATCH /profiles/{id}
- 验收：注册登录成功；越权修改被拒绝；资料修改后立即生效。

R02 图文发布：支持编辑标题、正文和图片，发布或删除自己的笔记。
- 依赖：R01
- 角色：内容创作者
- 规则：只能删除自己的笔记；图片大小和格式必须符合约束。
- 数据：笔记、图片资源
- 接口：POST /notes、DELETE /notes/{id}
- 验收：可以发布图文笔记；非法图片被拒绝；删除后列表不再显示。

R03 内容发现：支持笔记列表、关键词搜索和标签筛选。
- 依赖：R02
- 角色：普通浏览者
- 规则：搜索结果只包含已发布内容；分页结果稳定。
- 数据：笔记索引、标签
- 接口：GET /notes、GET /search
- 验收：列表、搜索和标签筛选结果正确；空结果有明确反馈。

R04 社区互动：支持点赞、收藏和评论，防止重复点赞。
- 依赖：R01、R02
- 角色：普通浏览者
- 规则：同一用户对同一笔记只能点赞一次；评论不能为空。
- 数据：点赞、收藏、评论
- 接口：POST /notes/{id}/likes、POST /notes/{id}/comments
- 验收：互动状态持久化；重复点赞不会重复计数；非法评论被拒绝。

## 非功能约束
图片限制大小和格式；内容访问需要权限校验；个人信息持久化。

## 验收标准
创作、发现和互动主流程均可完成；权限和异常输入均有验证证据。` }
};


SAMPLES.social.text += "\n\n## 设计元信息\n交付形态：web\n设计版本：D1\n\n## 技术方案与约束\nNode.js 24、SQLite 本机服务及浏览器客户端；前后端同源，使用现有会话机制。\n\n## 模块设计\n### M01 账号、联系人与消息数据\n- 类型：data\n- 职责：维护数据结构、唯一约束、持久化与事务一致性。\n- 文件范围：src/store/**、tests/store/**\n- 输入：已校验的业务数据与用户身份\n- 输出：持久化记录与事务结果\n- 关联需求：R01、R02、R03、R04\n\n### M02 单人聊天与群组会话服务\n- 类型：backend\n- 职责：实现本次四项需求的业务处理、权限和错误反馈。\n- 文件范围：src/api/**、tests/api/**\n- 输入：认证会话与业务请求\n- 输出：结构化响应与错误\n- 依赖模块：M01\n- 关联需求：R01、R02、R03、R04\n\n### M03 即时通讯交互界面\n- 类型：frontend\n- 职责：实现交互流程、提交中与错误状态、成功后的重新查询。\n- 文件范围：src/web/**、tests/web/**\n- 输入：用户操作与 API 响应\n- 输出：可操作页面及明确反馈\n- 依赖模块：M01\n- 关联需求：R01、R02、R03、R04\n\n## 接口契约\n请求身份取自服务端会话；成功返回资源标识和最终状态。错误统一为 {code,message,requestId}。\n重复业务请求使用幂等键，查询接口返回稳定排序与分页标识。\n\n## 数据模型与不变量\n资源以 id 为主键，用户标识建立外键；重复关系具有复合唯一约束。关联写入置于同一事务，失败整体回滚。\n\n## 异常与失败处理\n无会话 401，越权 403，不存在 404，冲突 409，参数无效 400。超时后先查询结果，重试沿用幂等键。\n\n## 验收标准\n- AC-01 R01：有效身份可完成主流程，无效会话被拒绝。\n- AC-02 R02：业务数据持久化，重复提交不产生重复资源。\n- AC-03 R03：主流程和异常路径正确，越权请求被拒绝。\n- AC-04 R04：操作结果可再次查询，边界输入有明确错误。\n";

SAMPLES.notes.text += "\n\n## 设计元信息\n交付形态：web\n设计版本：D1\n\n## 技术方案与约束\nNode.js 24、SQLite 本机服务及浏览器客户端；前后端同源，使用现有会话机制。\n\n## 模块设计\n### M01 账号、笔记与互动数据\n- 类型：data\n- 职责：维护数据结构、唯一约束、持久化与事务一致性。\n- 文件范围：src/store/**、tests/store/**\n- 输入：已校验的业务数据与用户身份\n- 输出：持久化记录与事务结果\n- 关联需求：R01、R02、R03、R04\n\n### M02 图文发布与社区互动服务\n- 类型：backend\n- 职责：实现本次四项需求的业务处理、权限和错误反馈。\n- 文件范围：src/api/**、tests/api/**\n- 输入：认证会话与业务请求\n- 输出：结构化响应与错误\n- 依赖模块：M01\n- 关联需求：R01、R02、R03、R04\n\n### M03 内容创作与发现界面\n- 类型：frontend\n- 职责：实现交互流程、提交中与错误状态、成功后的重新查询。\n- 文件范围：src/web/**、tests/web/**\n- 输入：用户操作与 API 响应\n- 输出：可操作页面及明确反馈\n- 依赖模块：M01\n- 关联需求：R01、R02、R03、R04\n\n## 接口契约\n请求身份取自服务端会话；成功返回资源标识和最终状态。错误统一为 {code,message,requestId}。\n重复业务请求使用幂等键，查询接口返回稳定排序与分页标识。\n\n## 数据模型与不变量\n资源以 id 为主键，用户标识建立外键；重复关系具有复合唯一约束。关联写入置于同一事务，失败整体回滚。\n\n## 异常与失败处理\n无会话 401，越权 403，不存在 404，冲突 409，参数无效 400。超时后先查询结果，重试沿用幂等键。\n\n## 验收标准\n- AC-01 R01：有效身份可完成主流程，无效会话被拒绝。\n- AC-02 R02：业务数据持久化，重复提交不产生重复资源。\n- AC-03 R03：主流程和异常路径正确，越权请求被拒绝。\n- AC-04 R04：操作结果可再次查询，边界输入有明确错误。\n";

SAMPLES.campus = {"title":"校园实验室预约系统","text":"# 校园实验室预约系统设计规格\n设计版本：D1\n需求基线：classroom2-campus-v1\n交付形态：web\n\n## 产品目标\n学生查询并预约实验室，管理员审批。首版复用校园身份，不实现注册、支付或门禁硬件。\n\n## 用户角色\n学生、实验室管理员\n\n## 功能需求\nR01 可用实验室查询：按日期、楼栋与人数筛选实验室，返回可用时间段。\n- 角色：学生\n- 规则：仅返回开放实验室，时间统一按 UTC 保存、按校园时区显示。\n- 数据：实验室、开放时段、有效预约\n- 接口：GET /api/labs?date=2026-12-01&building=A&capacity=10\n- 验收：AC-01，已占用时段不得显示为可预约。\n\nR02 提交预约：学生提交实验室、开始时间、结束时间及幂等键。依赖 R01。\n- 角色：学生\n- 规则：开始时间小于结束时间；同一实验室的 pending、approved 预约不能重叠。\n- 数据：预约单、幂等请求记录\n- 接口：POST /api/reservations\n- 验收：AC-02、AC-03，重复提交和并发冲突必须正确处理。\n\nR03 管理员审批：批准或拒绝待审批预约。依赖 R02。\n- 角色：实验室管理员\n- 规则：只能从 pending 转为 approved 或 rejected；拒绝后释放时段。\n- 数据：预约状态、审批人、审批时间与理由\n- 接口：PATCH /api/reservations/{id}/decision\n- 验收：AC-04，学生不能审批，已终结的预约不能重复审批。\n\nR04 查看与取消本人预约：学生查询自己的预约并取消有效预约。依赖 R02。\n- 角色：学生\n- 规则：只能访问本人记录；重复取消不重复释放资源。\n- 数据：预约列表、取消原因与时间\n- 接口：GET /api/me/reservations；DELETE /api/reservations/{id}\n- 验收：AC-05，越权访问被拒绝，重复取消结果一致。\n\n## 技术方案与约束\n新建 Node.js 24 本机服务，SQLite 持久化，浏览器页面使用原生 HTML/CSS/JS。\n服务端从既有校园会话获取身份，客户端不能指定其他 userId。\nSQLite 写入使用 BEGIN IMMEDIATE 事务；事务内查询冲突后插入，失败回滚。\n页面与 API 同源。前后端按已确认接口契约并行开发，前端可使用契约夹具；集成验收等待两者完成。测试命令由目标工程提供 npm test；此处声明的是待实现工程的验收入口。\n\n## 模块设计\n### M01 预约数据与时间冲突\n- 类型：data\n- 职责：维护实验室、预约、审批记录和幂等键；在同一事务内检查时间冲突。\n- 文件范围：src/store/**、tests/store/**\n- 输入：实验室标识、用户身份、UTC 开始结束时间、请求幂等键\n- 输出：事务结果、预约记录、冲突原因\n- 关联需求：R01、R02、R03、R04\n\n### M02 预约业务 API\n- 类型：backend\n- 职责：实现查询、提交、审批和取消，校验会话、权限、字段和状态转换。\n- 文件范围：src/api/**、tests/api/**\n- 输入：已认证请求、过滤参数与 JSON 请求体\n- 输出：HTTP 状态码与结构化响应\n- 依赖模块：M01\n- 关联需求：R01、R02、R03、R04\n\n### M03 学生与管理员页面\n- 类型：frontend\n- 职责：实现筛选、预约表单、本人列表及审批面板；显示提交中、失败和空结果。\n- 文件范围：src/web/**、tests/web/**\n- 输入：用户操作、API 成功响应与错误\n- 输出：可操作页面、清晰的成功或失败反馈\n- 依赖模块：M01\n- 关联需求：R01、R02、R03、R04\n\n## 接口契约\nPOST /api/reservations 输入 {labId,startAt,endAt,idempotencyKey}；身份取自服务端会话。\n首次成功返回 201 {id,status:\"pending\",labId,startAt,endAt}；相同用户与幂等键重放返回原预约。\n不同请求争抢同一实验室重叠时段时，仅一个成功，另一个返回 409 TIME_CONFLICT。\nPATCH decision 输入 {decision:\"approve\"|\"reject\",reason}；成功返回 200 及最终状态。\nDELETE 成功与重复取消均返回 200 {id,status:\"cancelled\"}。\n所有错误统一返回 {code,message,requestId}，不得只返回无结构字符串。\n\n## 数据模型与不变量\nLab: id 主键、building、capacity、open；capacity 为正整数。\nReservation: id 主键、labId 外键、userId、startAt、endAt、status、createdAt、version。\n(userId,idempotencyKey) 唯一；startAt < endAt。\n重叠定义为 existing.startAt < new.endAt 且 existing.endAt > new.startAt，相邻边界不冲突。\npending 和 approved 占用时段；rejected 和 cancelled 不占用。\n审批和取消必须原子更新并检查原状态，所有写入路径遵守相同事务策略。\n\n## 异常与失败处理\n无会话 401；越权 403；实验室或预约不存在 404；冲突和无效状态转换 409；参数无效 400。\n数据库失败回滚并返回 503，页面提示稍后重试，不把失败写入显示为成功。\n请求超时后先查询本人预约再重试，幂等键在一次业务操作的重试中保持不变。\n取消浏览器请求不意味着服务端事务已回滚，界面必须重新读取最终状态。\n\n## 验收标准\n- AC-01 R01：给定已有有效预约，查询结果排除重叠时段，保留相邻时段。\n- AC-02 R02：同一学生用同一幂等键提交两次，只产生一条预约，返回同一 id。\n- AC-03 R02：两个学生并发提交同一时段，恰有一条成功、一条 409，数据库中只有一条有效预约。\n- AC-04 R03：学生调用审批接口得到 403；管理员拒绝后该时段重新可用。\n- AC-05 R04：学生不能读取或取消他人预约；本人连续取消两次均得到 cancelled，资源只释放一次。\n\n## 待确认假设\n校园身份接口和管理员授权字段由集成负责人确认；确认前使用测试会话夹具。\n目标工程的 npm test 必须实际覆盖以上 AC；本设计文档不是测试已经通过的证明。\n"};
SAMPLES.cli = {"title":"CSV 去重命令行工具","text":"# CSV 去重命令行工具设计规格\n设计版本：D1\n需求基线：classroom2-csv-v1\n交付形态：cli\n\n## 产品目标\n数据分析员在本机按 id 列去重 CSV，保留首条记录，写入新文件。\n不提供网页、HTTP 服务、数据库、账号系统或网络同步。\n\n## 用户角色\n数据分析员\n\n## 功能需求\nR01 读取并校验 CSV：接受 UTF-8 CSV 文件，要求首行含 id 列。\n- 角色：数据分析员\n- 规则：保留列顺序；支持引号内逗号；拒绝缺少 id 列或损坏的引号。\n- 数据：CSV 表头与记录流\n- 接口：CLI --input <path>\n- 验收：AC-01、AC-04\n\nR02 按 id 去重：按照输入顺序保留每个 id 的第一条记录。依赖 R01。\n- 角色：数据分析员\n- 规则：id 按原始字符串区分，001 不等于 1；拒绝空 id。\n- 数据：已见 id 集合与保留记录流\n- 接口：deduplicate(records)\n- 验收：AC-02、AC-03\n\nR03 安全写入与退出：写入指定的新文件并给出处理统计。依赖 R02。\n- 角色：数据分析员\n- 规则：禁止输入输出指向同一文件；失败不能破坏输入或保留半成品输出。\n- 数据：临时输出文件、统计与最终文件\n- 接口：CLI --output <path>\n- 验收：AC-05、AC-06\n\n## 技术方案与约束\nNode.js 24 命令行工程，仅依赖标准库；入口 src/cli.mjs。\n文件流式读取，记录集合的内存开销与不同 id 数量相关，不宣称恒定内存。\n目标工程须提供 npm test；不新增服务端或浏览器客户端。\n\n## 模块设计\n### M01 CSV 读取与字段校验\n- 类型：library\n- 职责：解析 UTF-8 CSV 并验证表头、引号和空 id，保留字段与记录顺序。\n- 文件范围：src/csv.mjs、tests/csv.test.mjs\n- 输入：输入文件字节流\n- 输出：带原始列顺序的记录迭代器或结构化错误\n- 关联需求：R01\n\n### M02 去重与安全输出\n- 类型：library\n- 职责：保留首次出现的 id，写临时文件，成功后原子提交目标文件。\n- 文件范围：src/dedupe.mjs、tests/dedupe.test.mjs\n- 输入：记录迭代器、输出路径与取消信号\n- 输出：最终 CSV 与 inputRows、outputRows、duplicateRows\n- 依赖模块：M01\n- 关联需求：R02、R03\n\n### M03 CLI 参数与退出状态\n- 类型：cli\n- 职责：解析参数、调用模块、输出统计并将错误映射为退出码。\n- 文件范围：src/cli.mjs、tests/cli.test.mjs\n- 输入：进程参数与文件系统\n- 输出：退出码、stdout 统计、stderr 错误\n- 依赖模块：M01、M02\n- 关联需求：R01、R02、R03\n\n## 命令契约\nnode src/cli.mjs --input source.csv --output result.csv\n成功返回退出码 0，stdout 为 JSON {inputRows,outputRows,duplicateRows}。\n参数或 CSV 错误退出码 2；文件读写失败退出码 3；错误消息写入 stderr。\n覆盖现有输出默认拒绝，不得悄悄覆盖。\n\n## 数据格式与不变量\n首行为表头，必须有且仅有一个 id 列；输出保留原表头与各列字符串。\n相同 id 仅首条保留；空文件缺少表头属于输入错误；只有表头属于合法零记录输入。\n临时文件创建在输出目录，成功后重命名；失败清理本次临时文件，不修改输入。\n\n## 异常与失败处理\n输入不存在、无读取权限、输出目录不可写、目标文件已存在时，返回非零退出码和可行动错误。\n损坏的 CSV 或空 id 中止本次处理，不发布部分输出。\n路径比较使用解析后的真实路径，拒绝符号链接最终指向同一输入输出文件。\n\n## 验收标准\n- AC-01 R01：含引号逗号的输入解析正确，输出列顺序保持不变。\n- AC-02 R02：三行数据中两行 id 相同，输出两行并保留重复 id 的第一行。\n- AC-03 R02：001 和 1 各自保留，不被合并。\n- AC-04 R01：缺少 id 列或引号损坏时退出码 2，输出文件不存在。\n- AC-05 R03：输入输出解析后是同一文件时拒绝，原文件哈希不变。\n- AC-06 R03：只有表头时成功输出表头，三个统计值均为 0。\n"};
const FUNCTIONAL_SECTION = /功能需求|功能设计|核心功能|功能列表|功能规格|功能说明|需求列表|功能模块|用户故事/;
const SECTION_HEADING = /^(用户角色|角色|干系人|用户群体|产品目标|项目目标|背景|目标|风险|业务规则|规则|数据对象|数据模型|数据结构|数据设计|接口需求|接口设计|接口|API|验收标准|验收条件|测试标准|非功能约束|非功能需求|技术约束|质量属性|约束|范围外|非目标|不包含|范围)[:：]?$/i;
const SECTION_RULES = [
  ['outOfScope', /范围外|非目标|不包含|不做/],
  ['actors', /用户角色|角色|干系人|用户群体/],
  ['goals', /产品目标|项目目标|背景|目标/],
  ['risks', /风险/],
  ['businessRules', /业务规则|规则/],
  ['dataObjects', /数据对象|数据模型|数据结构|数据设计/],
  ['interfaces', /接口需求|接口设计|接口|API/i],
  ['acceptanceCriteria', /验收标准|验收条件|测试标准/],
  ['constraints', /非功能|技术约束|质量属性|约束/],
  ['scope', /范围/],
];

function splitList(value) {
  return String(value || '').split(/[、,，;；]/).map(x => x.trim().replace(/[。；;]+$/, '')).filter(Boolean);
}

function stripListMarker(value) {
  return String(value || '').replace(/^[-*•]\s+/, '').replace(/^\d+[.、．]\s+/, '').trim();
}

function sectionKey(name) {
  const normalized = String(name || '').replace(/^#+\s*/, '').replace(/[:：]\s*$/, '').trim();
  for (const [key, pattern] of SECTION_RULES) if (pattern.test(normalized)) return key;
  return '';
}

function extractDependencies(text) {
  const match = String(text || '').match(/(?:依赖(?:于)?|前置需求|前置任务)\s*[:：]?\s*([^。；;\n]+)/i);
  return match ? [...new Set((match[1].match(/R\d+/gi) || []).map(x => x.toUpperCase()))] : [];
}

function requirementFromLine(raw) {
  const match = raw.match(/^(?:#{1,6}\s*)?\[?(R\d+)\]?\s*(?:[：:、.\-—]\s*)?(.+)$/i);
  if (!match) return null;
  const content = match[2].trim();
  if (!content) return null;
  return {
    id: match[1].toUpperCase(),
    content,
    title: content.split(/[：:]/)[0].trim().slice(0, 40),
  };
}

function parseBaseSpec(text, fallbackTitle = '未命名产品') {
  if (typeof text !== 'string' || text.trim().length < 25) throw new Error('请补充设计规格：至少写明产品目标与一项具体功能。');
  const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const title = (lines.find(x => /^#\s+/.test(x)) || '').replace(/^#+\s*/, '').replace(/设计规格.*$/, '').trim() || fallbackTitle;
  const entries = [];
  const constraints = [];
  const goals = [];
  const actors = [];
  const businessRules = [];
  const dataObjects = [];
  const interfaces = [];
  const acceptanceCriteria = [];
  const risks = [];
  const scope = [];
  const outOfScope = [];
  let section = '';
  let current = null;

  const appendUnique = (target, values) => {
    for (const value of values) {
      const item = String(value || '').trim();
      if (item && !target.includes(item)) target.push(item);
    }
  };

  const attachDetail = (requirement, key, value) => {
    const item = String(value || '').trim();
    if (!item) return;
    if (key === 'actor') requirement.actor = item;
    else if (key === 'priority') requirement.priority = /P[0-2]/i.test(item) ? item.toUpperCase().match(/P[0-2]/)[0] : item;
    else if (key === 'businessRules') appendUnique(requirement.businessRules, splitList(item));
    else if (key === 'dataObjects') appendUnique(requirement.dataObjects, splitList(item));
    else if (key === 'interfaces') appendUnique(requirement.interfaces, splitList(item));
    else if (key === 'acceptanceCriteria') appendUnique(requirement.acceptanceCriteria, splitList(item));
    else if (key === 'risks') appendUnique(requirement.risks, splitList(item));
    else if (key === 'dependencies') appendUnique(requirement.dependencies, extractDependencies(`依赖：${item}`));
    else requirement.details.push(item);
    appendUnique(requirement.dependencies, extractDependencies(item));
  };

  const addRequirement = (id, content, source) => {
    const requirement = {
      id: id.toUpperCase(),
      title: content.split(/[：:]/)[0].trim().slice(0, 40),
      text: content.trim(),
      story: content.trim(),
      actor: '',
      priority: 'P1',
      dependencies: extractDependencies(content),
      businessRules: [],
      dataObjects: [],
      interfaces: [],
      acceptanceCriteria: [],
      risks: [],
      details: [],
      source: source.trim(),
    };
    entries.push(requirement);
    current = requirement;
    return requirement;
  };

  const attachGlobal = (key, value) => {
    const values = splitList(value);
    if (key === 'actors') appendUnique(actors, values);
    else if (key === 'goals') appendUnique(goals, values);
    else if (key === 'businessRules') appendUnique(businessRules, values);
    else if (key === 'dataObjects') appendUnique(dataObjects, values);
    else if (key === 'interfaces') appendUnique(interfaces, values);
    else if (key === 'acceptanceCriteria') appendUnique(acceptanceCriteria, values);
    else if (key === 'constraints') appendUnique(constraints, values);
    else if (key === 'risks') appendUnique(risks, values);
    else if (key === 'scope') appendUnique(scope, values);
    else if (key === 'outOfScope') appendUnique(outOfScope, values);
  };

  for (const raw of lines) {
    const req = requirementFromLine(raw);
    if (req) {
      addRequirement(req.id, req.content, raw);
      section = '功能需求';
      continue;
    }

    if (/^#{1,6}\s+/.test(raw)) {
      const heading = raw.replace(/^#+\s*/, '').trim();
      section = heading;
      if (!FUNCTIONAL_SECTION.test(heading)) current = null;
      continue;
    }

    const plainHeading = raw.replace(/[:：]\s*$/, '').trim();
    if (!/^[-*•]/.test(raw) && (FUNCTIONAL_SECTION.test(plainHeading) || SECTION_HEADING.test(plainHeading))) {
      section = plainHeading;
      if (!FUNCTIONAL_SECTION.test(plainHeading)) current = null;
      continue;
    }

    const value = stripListMarker(raw);
    if (!value) continue;

    const typed = value.match(/^(角色|用户角色|规则|业务规则|数据|数据对象|接口|API|验收|验收标准|风险|优先级|依赖)\s*[:：]\s*(.+)$/i);
    if (current && typed) {
      const label = typed[1].toLowerCase();
      const key = ['角色', '用户角色'].includes(label) ? 'actor'
        : ['规则', '业务规则'].includes(label) ? 'businessRules'
          : ['数据', '数据对象'].includes(label) ? 'dataObjects'
            : ['接口', 'api'].includes(label) ? 'interfaces'
              : '验收'.includes(label) || label === '验收标准' ? 'acceptanceCriteria'
                : label === '风险' ? 'risks'
                  : label === '优先级' ? 'priority' : 'dependencies';
      attachDetail(current, key, typed[2]);
      continue;
    }

    if (current && /^依赖\s*/.test(value)) {
      attachDetail(current, 'dependencies', value.replace(/^依赖\s*[:：]?\s*/, ''));
      continue;
    }

    if (current) {
      attachDetail(current, 'details', value);
      continue;
    }

    if (FUNCTIONAL_SECTION.test(section)) {
      if (value.length >= 6) {
        const autoId = `R${String(entries.length + 1).padStart(2, '0')}`;
        addRequirement(autoId, value, raw);
      }
      continue;
    }

    const key = sectionKey(section);
    if (key) attachGlobal(key, value);
  }

  if (!entries.length) throw new Error('未识别到功能需求。请添加“## 功能需求”，并写“R01 功能名称：需求说明”，可在下方用“- 规则：”“- 验收：”补充细节。');
  if (entries.length > 20) throw new Error('当前原型单次支持 20 项功能需求，请拆分规格后重试。');
  if (new Set(entries.map(x => x.id)).size !== entries.length) throw new Error('需求编号重复，请为每项需求设置唯一编号。');

  const ids = new Set(entries.map(x => x.id));
  for (const requirement of entries) {
    for (const dependency of requirement.dependencies) {
      if (!ids.has(dependency)) throw new Error(`${requirement.id} 引用了不存在的需求 ${dependency}。`);
    }
    if (!requirement.actor && actors.length) requirement.actor = actors[0];
    if (!requirement.acceptanceCriteria.length && acceptanceCriteria.length) {
      requirement.acceptanceCriteria = [...acceptanceCriteria];
    }
  }

  validateTasks(entries.map(r => ({ id: r.id, deps: r.dependencies, hours: 1 })));
  for (const requirement of entries) {
    appendUnique(businessRules, requirement.businessRules);
    appendUnique(dataObjects, requirement.dataObjects);
    appendUnique(interfaces, requirement.interfaces);
    appendUnique(risks, requirement.risks);
  }

  const detailSlots = entries.length * 5;
  const detailFilled = entries.reduce((sum, r) => sum
    + (r.actor ? 1 : 0)
    + (r.businessRules.length ? 1 : 0)
    + (r.dataObjects.length ? 1 : 0)
    + (r.interfaces.length ? 1 : 0)
    + (r.acceptanceCriteria.length ? 1 : 0), 0);
  const globalSlots = [
    ['用户角色', actors.length], ['业务规则', businessRules.length], ['数据对象', dataObjects.length],
    ['接口需求', interfaces.length], ['非功能约束', constraints.length], ['验收标准', acceptanceCriteria.length],
  ];
  const globalFilled = globalSlots.filter(([, count]) => count > 0).length;
  const score = Math.round(((globalFilled / globalSlots.length) * 0.4 + (detailFilled / Math.max(1, detailSlots)) * 0.6) * 100);
  const missing = globalSlots.filter(([, count]) => !count).map(([name]) => name);

  return {
    schemaVersion: 2,
    title,
    product: { goals, actors, scope, outOfScope },
    requirements: entries,
    constraints,
    businessRules,
    dataObjects,
    interfaces,
    acceptanceCriteria,
    risks,
    original: text,
    quality: { score, missing },
  };
}

export function parseSpec(text, fallbackTitle = '未命名产品') {
  const normalized = String(text).replace(/\bFR-0*(\d+)\b/gi,(_,n)=>'R'+String(Number(n)).padStart(2,'0')).replace(/^(#{1,6}\s*)(需求|Requirements)\s*$/gmi,'$1功能需求');
  return enrichDesign(parseBaseSpec(normalized, fallbackTitle), text);
}
function assemblePlan(spec, inputConfig, tasks, generation) {
  const config={...DEFAULT_CONFIG,...inputConfig};
  validateTasks(tasks);
  if(config.template==='serial'){
    const ids=topological(tasks);
    ids.forEach((id,i)=>{if(i)tasks.find(t=>t.id===id).deps=[...new Set([...tasks.find(t=>t.id===id).deps,ids[i-1]])];});
  }
  const defs=[...AGENT_DEFINITIONS,{id:'agent-dev',name:'实现 Agent',role:'开发工程师',shortName:'DEV',color:'#5f9675',responsibility:'依据模块契约完成实现与验证。',capabilities:['模块实现','命令行与库开发']}];
  for(const task of tasks){
    task.ownerAgentId=defs.find(a=>a.role===task.role)?.id||'agent-dev';
    task.inputArtifacts=task.deps.map(id=>tasks.find(t=>t.id===id)?.deliverable).filter(Boolean);
    task.outputArtifacts=[task.deliverable];task.reviewAgentIds=['qa','review'].includes(task.kind)?['agent-review']:[];
    task.evidence=[];task.evidenceStatus='missing';task.designState='modeled';
  }
  const agents=defs.map(a=>({...a,taskIds:tasks.filter(t=>t.ownerAgentId===a.id).map(t=>t.id),totalHours:tasks.filter(t=>t.ownerAgentId===a.id).reduce((s,t)=>s+t.hours,0),reviewTaskIds:tasks.filter(t=>t.reviewAgentIds.includes(a.id)).map(t=>t.id),status:'ready'})).filter(a=>a.taskIds.length||a.reviewTaskIds.length);
  return {version:3,schemaVersion:4,title:spec.title,engine:generation.mode==='model'?'model-pm-v3.2':'design-rule-v3.2',generation,config,spec,agents,tasks,designRevision:1,designApproved:false,designApprovedAt:null,designHistory:[],lastImpact:null,designState:'validated',designUpdatedAt:new Date().toISOString(),createdAt:new Date().toISOString()};
}
export function decompose(spec, inputConfig = {}) {
  const config={...DEFAULT_CONFIG,...inputConfig};
  return assemblePlan(spec,config,buildRuleTasks(spec,config),{mode:'rule',validated:true,notice:'规则演示模式；未调用真实 PM 模型'});
}
export function planFromCandidate(spec,candidate,inputConfig={},generation={}) {
  const result=normalizeCandidate(spec,candidate);
  try{validateTasks(result.tasks);}catch(error){result.issues.push(error.message);}
  if(result.issues.length){const error=new Error('PM 任务校验失败：'+result.issues.join('；'));error.issues=result.issues;error.candidate=candidate;throw error;}
  return assemblePlan(spec,inputConfig,result.tasks,{...generation,mode:'model',validated:true,coverage:result.coverage});
}

export function validateTasks(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) throw new Error('开发任务列表不能为空。');
  const ids = new Set();
  for (const task of tasks) {
    if (!task.id || ids.has(task.id)) throw new Error(`任务编号重复或为空：${task.id || '空编号'}`);
    ids.add(task.id);
    if (!Number.isFinite(task.hours) || task.hours <= 0) throw new Error(`${task.id} 的预估工时必须大于 0。`);
  }
  for (const task of tasks) {
    for (const dependency of task.deps) {
      if (!ids.has(dependency)) throw new Error(`${task.id} 依赖的 ${dependency} 不存在。`);
      if (dependency === task.id) throw new Error(`${task.id} 不能依赖自己。`);
    }
  }
  topological(tasks);
  return true;
}

export function topological(tasks) {
  const order = [], visited = new Set();
  while (order.length < tasks.length) {
    const ready = tasks.filter(task => !visited.has(task.id) && task.deps.every(dep => visited.has(dep)));
    if (!ready.length) throw new Error('检测到循环依赖，请调整任务或需求的前置关系。');
    for (const task of ready) {
      visited.add(task.id);
      order.push(task.id);
    }
  }
  return order;
}

export function schedule(tasks, concurrency = 3) {
  validateTasks(tasks);
  const capacity = Math.max(1, Math.min(8, Number(concurrency) || 1));
  const order = topological(tasks), map = new Map(tasks.map(task => [task.id, task]));
  const depth = {}, earliestFinish = {}, predecessor = {};
  for (const id of order) {
    const task = map.get(id);
    depth[id] = task.deps.length ? Math.max(...task.deps.map(dep => depth[dep])) + 1 : 0;
    const longest = [...task.deps].sort((a, b) => earliestFinish[b] - earliestFinish[a])[0];
    predecessor[id] = longest;
    earliestFinish[id] = (longest ? earliestFinish[longest] : 0) + task.hours;
  }
  const criticalEnd = [...order].sort((a, b) => earliestFinish[b] - earliestFinish[a])[0];
  const critical = [];
  let cursor = criticalEnd;
  while (cursor) {
    critical.unshift(cursor);
    cursor = predecessor[cursor];
  }
  const remaining = new Set(order), done = new Set(), running = [], slots = [];
  let time = 0, peak = 0;
  while (remaining.size || running.length) {
    for (const id of order) {
      const task = map.get(id);
      if (running.length >= capacity) break;
      if (remaining.has(id) && task.deps.every(dep => done.has(dep))) {
        const slot = { id, start: time, end: time + task.hours };
        slots.push(slot);
        running.push(slot);
        remaining.delete(id);
      }
    }
    peak = Math.max(peak, running.length);
    if (!running.length) throw new Error('编排无法继续，请检查任务依赖。');
    time = Math.min(...running.map(item => item.end));
    for (let index = running.length - 1; index >= 0; index -= 1) {
      if (running[index].end === time) {
        done.add(running[index].id);
        running.splice(index, 1);
      }
    }
  }
  return { slots, makespan: time, critical, criticalHours: earliestFinish[criticalEnd] || 0, depth, peak, totalHours: tasks.reduce((sum, task) => sum + task.hours, 0) };
}
