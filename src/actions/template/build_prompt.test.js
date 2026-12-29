import test from 'node:test';
import assert from 'node:assert/strict';
import { template_build_prompt } from './build_prompt.js';
import { create_env } from '../../test_support/templates.js';

test('P1-01/02/03: actual item build honors selection and validates all keys before reads', async (t) => {
  const { templates, env } = create_env(t, { actions: { template_build_prompt: { action: template_build_prompt } } });
  const a = templates.create_or_update({ key: 'A', content: 'STRUCTURE A' });
  templates.create_or_update({ key: 'B', content: 'STRUCTURE B' });
  let reads = 0;
  const ctx = { env, key: 'ctx', async get_text() { reads += 1; return 'evidence'; } };
  const text = await a.actions.template_build_prompt({ ctx, selected_template_keys: ['B'] });
  assert.equal(text.includes('STRUCTURE A'), false);
  assert.equal(text.includes('STRUCTURE B'), true);
  await assert.rejects(() => a.actions.template_build_prompt({ ctx, selected_template_keys: [] }), { message: /at least one/ });
  await assert.rejects(() => a.actions.template_build_prompt({ ctx, selected_template_keys: ['B', 'missing'] }), { message: /missing/ });
  assert.equal(reads, 1);
});

test('P1: existing read semantics remain unchanged; metadata prompt is not hidden assembly input', async (t) => {
  const { templates, env } = create_env(t);
  const a = templates.create_or_update({ key: 'A', content: '---\nprompt: retained\nsmart template: true\n---\n## Title\n' });
  const ctx = { env, get_text: async () => '' };
  const text = await template_build_prompt.call(a, { ctx, user_message: '', instructions: 'must not win' });
  assert.equal(text.includes('prompt: retained'), true);
  assert.equal(text.includes('smart template: true'), false);
  assert.equal(text.includes('<instructions>'), false);
  assert.equal(text.includes('must not win'), false);
  assert.equal(await a.read(), a.data.content);
  const empty = templates.create_or_update({ key: 'empty', content: '' });
  assert.equal(await empty.read(), null);
});

test('P1-09: build expands tags and retains stable selected order', async (t) => {
  const { templates, env } = create_env(t);
  const a = templates.create_or_update({ key: 'A', content: '## A {{vault_tags}}' });
  templates.create_or_update({ key: 'B', content: '## B' });
  env.plugin.app.metadataCache = { getTags: () => ({ '#z': 1, '#a': 2 }) };
  const text = await template_build_prompt.call(a, { ctx: { env, get_text: async () => '' }, selected_template_keys: ['B', 'A'] });
  assert.equal(text.includes('## B\n\n## A #a, #z'), true);
});
