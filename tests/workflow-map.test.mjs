import test from 'node:test';
import assert from 'node:assert/strict';
import {buildWorkflowMap} from '../dist/workflow-map.mjs';
const plan={title:'个人笔记记录系统',designRevision:2,requirementsSource:{caseId:'c1',baseline:'BL-01'},designApproved:true,spec:{quality:{score:95}},tasks:[{},{}]};
const requirement={id:'c1',title:plan.title,stage:'confirmation',approvals:{baseline:{status:'Confirmed'}},baseline:'BL-01'};
const find=(graph,id)=>graph.nodes.find(n=>n.id===id);
test('preview includes all seven requirements and all seven actual pipeline stages',()=>{
 const graph=buildWorkflowMap({plan,requirement});
 assert.equal(graph.nodes.filter(n=>n.id.startsWith('req-')).length,7);
 assert.equal(graph.nodes.filter(n=>n.id.startsWith('preview-')).length,7);
 assert.equal(find(graph,'req-confirmation').status,'succeeded');
 assert.equal(find(graph,'freeze').status,'ready');
 assert.equal(find(graph,'preview-agent-package').status,'pending');
 assert.equal(graph.edges.find(e=>e.to==='spec').dashed,false);
});
test('a dirty plan or unrelated history must not pass design or runtime gates',()=>{
 const graph=buildWorkflowMap({plan:{...plan,requirementsSource:null},dirty:true,requirement,hasHistoricalRun:true});
 assert.equal(find(graph,'design-gate').status,'pending');
 assert.equal(find(graph,'spec').status,'outdated');
 assert.equal(graph.edges.find(e=>e.to==='spec').dashed,true);
 assert.equal(find(graph,'preview-agent-package').status,'pending');
});
test('actual nodes use server statuses, attempts and dependency IDs',()=>{
 const run={id:'run-123456',status:'running',workflowTemplate:'agentic',nodes:[
 {id:'a',kind:'coding',status:'succeeded',dependsOn:[],attemptCount:1,maxAttempts:2},
 {id:'b',kind:'agent-test',status:'retrying',dependsOn:['a'],attemptCount:2,maxAttempts:4},
 {id:'c',kind:'code-review',status:'pending',dependsOn:['b'],maxAttempts:2}
 ]};
 const graph=buildWorkflowMap({plan,requirement,run});
 assert.equal(find(graph,'run-b').status,'retrying');
 assert.equal(find(graph,'run-b').attemptCount,2);
 assert.equal(find(graph,'run-c').status,'pending');
 assert.deepEqual(graph.edges.filter(e=>e.to==='run-c').map(e=>e.from),['run-b']);
 assert.equal(graph.nodes.some(n=>n.id.startsWith('preview-')),false);
 assert.equal(find(graph,'freeze').status,'succeeded');
});
test('verification graph preserves parallel dependencies and failed run supports replay',()=>{
 const run={id:'run-old',status:'failed',workflowTemplate:'web',nodes:[
 {id:'d',kind:'diff',name:'Diff',status:'succeeded',dependsOn:[]},
 {id:'t',kind:'test',name:'Test',status:'failed',dependsOn:['d']},
 {id:'l',kind:'lint',name:'Lint',status:'succeeded',dependsOn:['d']},
 {id:'b',kind:'build',name:'Build',status:'pending',dependsOn:['t','l']}
 ]};
 const graph=buildWorkflowMap({plan,requirement,run});
 assert.deepEqual(graph.edges.filter(e=>e.to==='run-b').map(e=>e.from),['run-t','run-l']);
 assert.equal(find(graph,'run-t').status,'failed');
 assert.equal(find(graph,'retro').status,'available');
 assert.equal(graph.nodes.some(n=>n.id==='preview-agent-package'),false);
});
