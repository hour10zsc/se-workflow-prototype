export const WORKFLOW_TEMPLATES = [
  {
    id: 'web', name: 'Web 应用', description: '代码差异、测试、Lint 与构建四类验证。',
    checks: ['diff','test','lint','build'],
  },
  {
    id: 'cli', name: 'CLI / 工具', description: '重点验证代码差异与自动化测试，可按需增加构建。',
    checks: ['diff','test','build'],
  },
  {
    id: 'data', name: '数据处理', description: '验证代码差异与测试结果，适合脚本和数据管道。',
    checks: ['diff','test'],
  },
  {
    id: 'bugfix', name: '缺陷修复', description: '验证差异、回归测试、Lint 与构建。',
    checks: ['diff','test','lint','build'],
  },
  {
    id: 'custom', name: '自定义', description: '执行工作区中配置的全部验证命令。',
    checks: ['diff','test','lint','build'],
  },
];

const TASK_KINDS_BY_CHECK = {
  diff: ['design','feature','backend','frontend'],
  test: ['feature','backend','frontend','qa'],
  lint: ['design','qa','release'],
  build: ['feature','backend','frontend','qa','release'],
};

export function getWorkflowTemplate(id = 'web') {
  return WORKFLOW_TEMPLATES.find(item => item.id === id) || WORKFLOW_TEMPLATES[0];
}

export function relatedTaskIds(checkKind, tasks = []) {
  if (!Array.isArray(tasks) || !tasks.length) return [];
  const preferredKinds = new Set(TASK_KINDS_BY_CHECK[checkKind] || []);
  const preferred = tasks.filter(task => preferredKinds.has(task.kind)).map(task => task.id);
  return [...new Set(preferred.length ? preferred : tasks.map(task => task.id))];
}

export function executionNodesFor(workspace, templateId = 'web', tasks = []) {
  const template = getWorkflowTemplate(templateId);
  const nodes = [{ key:'diff', name:'Git diff check', kind:'diff', command:'git diff --check', taskIds:relatedTaskIds('diff', tasks), dependsOnKeys:[] }];
  if (template.checks.includes('test') && workspace.testCommand) {
    nodes.push({ key:'test', name:'Test', kind:'test', command:workspace.testCommand, taskIds:relatedTaskIds('test', tasks), dependsOnKeys:['diff'] });
  }
  if (template.checks.includes('lint') && workspace.lintCommand) {
    nodes.push({ key:'lint', name:'Lint', kind:'lint', command:workspace.lintCommand, taskIds:relatedTaskIds('lint', tasks), dependsOnKeys:['diff'] });
  }
  if (template.checks.includes('build') && workspace.buildCommand) {
    const prior = nodes.filter(node => ['test','lint'].includes(node.key)).map(node => node.key);
    nodes.push({ key:'build', name:'Build', kind:'build', command:workspace.buildCommand, taskIds:relatedTaskIds('build', tasks), dependsOnKeys:prior.length ? prior : ['diff'] });
  }
  return nodes;
}
