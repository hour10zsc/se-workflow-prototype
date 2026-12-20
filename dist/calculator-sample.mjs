// Small local Web product for exercising the complete development workflow.
export const CALCULATOR_SAMPLE_ID='mini-calculator';
export const CALCULATOR_IDEA=Object.freeze({
  id:'I-04',title:'迷你计算器',type:'standard',deliverable:'web',
  problem:'日常学习和生活中需要快速完成简单算术，希望使用一个打开即可操作的网页计算器。',
  users:'学生及个人用户',
  value:'输入两个数字并选择加、减、乘、除，点击计算立即显示结果；支持清空，非法输入和除零时给出明确提示。',
  constraints:'Node.js 24 内置模块 + 原生 HTML/CSS/JS，零第三方依赖；计算通过本机 HTTP 接口完成，不使用数据库、账号、历史记录、复杂表达式或科学计算。',
  owner:'第 11 组事项负责人',
});

export function calculatorArtifacts(){
  const role=CALCULATOR_IDEA.users;
  return {
    facts:['需要一个简单的网页算术工具','首版只需两个数字的四则运算'],
    assumptions:['单用户在本机浏览器使用','计算不需要持久化或外部服务'],
    options:[
      {name:'A 科学计算器',summary:'支持复杂表达式、函数及历史记录，超出首版范围'},
      {name:'B 迷你计算器',summary:'两个数字、四则运算、结果显示、错误提示与清空'},
      {name:'不做',summary:'使用系统现有工具'}
    ],
    openQuestions:[],
    objections:[{text:'仅检查正常整数不能保证实际可用',reason:'小数、负数、非法输入和除零也需要验证'}],
    conclusion:'选择 B，先完成本地网页的四则运算及异常处理闭环。',
    estimate:'约 1–2 人天（仅为示例估算）',
    risks:['小数计算的显示精度','无效输入或除零导致异常','网页结果与接口不一致'],
    proposalAssumptions:['仅支持两个有限十进制数和一个四则运算符'],
    recommendation:'选择 B：计算逻辑、业务 API 与网页按模块开发，首版不含科学计算与历史记录。',
    hardGates:[{name:'安全与数据',ok:true},{name:'技术可行性',ok:true}],
    dimensions:[
      {name:'价值',verdict:'通过',note:'快速完成基本算术'},
      {name:'工作量',verdict:'通过',note:'三个小模块，无数据库'},
      {name:'风险',verdict:'通过',note:'明确校验输入和除零'},
      {name:'时机',verdict:'通过',note:'适合最小端到端流程验证'}
    ],
    decision:{outcome:'Go',owner:'产品负责人（唯一决策人）',due:'首版设计确认前',conditions:[],objection:'须验证真实操作及异常输入'},
    technicalUncertainty:'以实际单元测试、HTTP 响应和浏览器交互确认计算结果。',
    requirements:[
      {id:'R01',title:'四则运算',role,rule:'支持两个有限十进制数的加减乘除，允许负数和小数；除数不能为零。',data:'两个数字、运算符、数值结果',api:'POST /api/calculate',acceptance:['AC-01'],priority:'Must'},
      {id:'R02',title:'输入校验与错误反馈',role,rule:'空值、非数字、非法运算符、除零或非有限结果返回明确错误，不展示错误数值。',data:'输入参数、错误信息',api:'POST /api/calculate',acceptance:['AC-02'],deps:['R01'],priority:'Must'},
      {id:'R03',title:'网页计算与清空',role,rule:'网页提供数字输入、四则运算选项、计算和清空按钮；通过本地接口显示结果或错误；清空后输入和结果恢复初始状态。',data:'输入框、运算选择、结果与错误提示',api:'POST /api/calculate',acceptance:['AC-03','AC-04'],deps:['R01','R02'],priority:'Must'}
    ],
    acceptanceTexts:{
      'AC-01':'使用 8 和 2，分别执行加减乘除，得到 10、6、16、4；负数与小数计算正确。',
      'AC-02':'空值、非数字、非法运算符或除零返回 400 和明确错误，不返回成功结果。',
      'AC-03':'浏览器输入 7 和 3，选择加法并点击计算，页面显示 10；除零时页面显示错误。',
      'AC-04':'点击清空后，两个输入框、结果及错误提示恢复初始状态。'
    },
    modules:[
      {id:'M01',name:'计算核心',type:'library',duty:'实现独立纯函数及输入校验、除零处理。',files:'src/calculator.mjs',inputs:'两个数字、运算符',outputs:'计算结果或业务错误',deps:[],reqs:['R01','R02']},
      {id:'M02',name:'计算 API',type:'backend',duty:'将计算核心接入本机 HTTP 路由，返回 JSON 和正确状态码。',files:'src/index.mjs',inputs:'POST /api/calculate 的 JSON',outputs:'结果或错误响应',deps:['M01'],reqs:['R01','R02']},
      {id:'M03',name:'计算器页面',type:'frontend',duty:'实现数字输入、运算选择、显示结果、错误与清空。',files:'public/index.html、public/app.js、public/style.css',inputs:'输入与计算 API 响应',outputs:'可交互网页',deps:['M02'],reqs:['R03']}
    ],
    interfaces:'POST /api/calculate 输入 {a:number,b:number,operator:string}，operator 为 +、-、*、/；成功返回 200 {result:number}，非法请求返回 400 {error:string}。',
    dataModel:'仅使用请求中的临时数字与运算符，无数据库或持久化状态。',
    exceptions:'无效 JSON、空值、非数字、非法运算符、除零、非有限结果返回 400；页面显示可理解的错误。',
    goals:'用本地网页完成四则运算、结果显示、错误反馈与清空。不提供历史、账号、科学计算和复杂表达式。',
    roles:role,
    tech:'Node.js 24 ESM、原生 HTML/CSS/JS、零第三方依赖。src/index.mjs 导出 createApp({dataDir}) 与 handle 请求接口，由平台提供本机启动器及静态文件服务。node:test 与实际 HTTP、浏览器验收。',
    openAssumptions:'范围外：数据库、账户、历史记录、科学计算、多运算符表达式与外部网络。测试未实际执行不得视为通过。'
  };
}
