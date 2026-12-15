import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeApiKey, configureModel, modelStatus } from '../server/model.mjs';

test('DeepSeek API key sanitizer preserves the sk- prefix and removes hidden whitespace', () => {
  const input = '  sk-abc123DEF456\u200B\n';
  assert.equal(sanitizeApiKey(input), 'sk-abc123DEF456');
});

test('configured model status keeps a safe key fingerprint with sk- prefix', () => {
  configureModel({ provider:'deepseek', baseUrl:'https://api.deepseek.com', model:'deepseek-chat', apiKey:' sk-abc123DEF456 ' });
  const status = modelStatus();
  assert.equal(status.configured, true);
  assert.match(status.keyHint, /^sk-\*\*\*\*F456 · 15 位$/);
});
test('agent configuration supports per-role enable flags, model overrides and round limit', () => {
  const status = configureModel({
    provider:'deepseek', baseUrl:'https://api.deepseek.com', model:'deepseek-chat',
    agentConfig:{maxRounds:4,agents:{BIZ:{enabled:true,model:'deepseek-chat'},ARCH:{enabled:false,model:'deepseek-reasoner'},QA:{enabled:true,model:''},MOD:{enabled:false,model:'deepseek-chat'}}},
  });
  assert.equal(status.agentConfig.maxRounds,4);
  assert.equal(status.agentConfig.agents.BIZ.model,'deepseek-chat');
  assert.equal(status.agentConfig.agents.ARCH.enabled,false);
  assert.equal(status.agentConfig.agents.QA.enabled,true);
  assert.equal(status.agentConfig.agents.MOD.enabled,true);
});