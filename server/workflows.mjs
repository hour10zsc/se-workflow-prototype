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
  {
    id: 'delivery', name: '手工交付', description: '完整 CI 后进入 Staging，人工审批后发布 Production。',
    checks: ['diff','test','lint','build'], delivery:'manual',
  },
  {
    id: 'delivery-auto', name: '自动部署', description: '完整 CI 和 Staging 验证后自动发布 Production。',
    checks: ['diff','test','lint','build'], delivery:'auto',
  },
];

const TASK_KINDS_BY_CHECK = {
  diff: ['design','feature','backend','frontend'],
  test: ['feature','backend','frontend','qa'],
  lint: ['design','qa','release'],
  build: ['feature','backend','frontend','qa','release'],
  artifact: ['qa','release'],
  deploy: ['release'],
  smoke: ['qa'],
  approval: ['release'],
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
  if (template.delivery) {
    const buildNode = nodes.find(node=>node.key==='build');
    const verification = buildNode ? ['build'] : nodes.filter(node=>['test','lint'].includes(node.key)).map(node=>node.key);
    const artifactBase = verification.length ? verification : ['diff'];
    nodes.push({ key:'artifact', name:'Release manifest', kind:'artifact', command:'', taskIds:relatedTaskIds('artifact', tasks), dependsOnKeys:artifactBase, maxAttempts:1 });
    nodes.push({ key:'deploy-staging', name:'Deploy staging', kind:'deploy', command:'', environment:'staging', taskIds:relatedTaskIds('deploy', tasks), dependsOnKeys:['artifact'], maxAttempts:1 });
    const smokeCommand = workspace.testCommand || workspace.buildCommand;
    if (smokeCommand) {
      nodes.push({ key:'smoke-test', name:'Smoke test', kind:'smoke', command:smokeCommand, taskIds:relatedTaskIds('smoke', tasks), dependsOnKeys:['deploy-staging'] });
    }
    const smokeKey = smokeCommand ? 'smoke-test' : 'deploy-staging';
    let prodDependency = smokeKey;
    if (template.delivery === 'manual') {
      nodes.push({ key:'approval', name:'Release approval', kind:'approval', command:'', taskIds:relatedTaskIds('approval', tasks), dependsOnKeys:[smokeKey], maxAttempts:1 });
      prodDependency = 'approval';
    }
    nodes.push({ key:'deploy-production', name:'Deploy production', kind:'deploy', command:'', environment:'production', taskIds:relatedTaskIds('deploy', tasks), dependsOnKeys:[prodDependency], maxAttempts:1 });
  }
  return nodes;
}
