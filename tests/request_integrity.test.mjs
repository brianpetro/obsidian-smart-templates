import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Collection } from 'smart-collections';
import { SmartSource } from 'smart-sources/smart_source.js';
import { SmartBlock } from 'smart-blocks/smart_block.js';
import { SmartContext } from 'smart-contexts/smart_context.js';
import { SmartTemplate } from '../src/items/smart_template.js';
import { template_build_prompt } from '../src/actions/template/build_prompt.js';
import { template_copy_with_context } from '../src/actions/template/copy_with_context.js';
import { get_merged_template_text } from '../src/utils/selected_templates.js';

// Real collection/items/action proxies. Only the environment, source I/O and
// system clipboard are fixtures. This suite is independent of the UI test host.
function create_fixture() {
  const events = [];
  const sources = new Map();
  const blocks = new Map();
  const env = {
    config: { actions: {
      template_build_prompt: { action: template_build_prompt },
      template_copy_with_context: { action: template_copy_with_context },
    } },
    opts: { items: {} }, settings: {},
    create_env_getter(item) { item.env = this; },
    events: { emit(...args) { events.push(args); } },
    smart_sources: { get: (key) => sources.get(key) },
    smart_blocks: { get: (key) => blocks.get(key) },
  };
  const templates = new Collection(env, { collection_key: 'smart_templates', item_type: SmartTemplate });
  const add = (key, content) => templates.create_or_update({ key, content });
  const ctx = {
    key: 'test-context',
    data: { usage_ct: 7, last_used_at: 42 },
    get_text: async () => 'SOURCE EVIDENCE',
    record_usage: SmartContext.prototype.record_usage,
    queue_save() { this.save_calls = (this.save_calls || 0) + 1; },
  };
  return { env, templates, sources, blocks, add, ctx, events };
}

function clipboard_fixture(t) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const copied = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true, value: { clipboard: { writeText: async (text) => { copied.push(text); } } },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  });
  return copied;
}

for (const [label, content] of [
  ['empty', ''], ['whitespace', ' \n\t '],
  ['control-only', '---\nsmart template: true\n---\n'],
]) {
  test(`rejects ${label} selected structure rather than silently omitting it`, async () => {
    const { add, ctx } = create_fixture();
    const a = add('A', '## A');
    add('B', content);
    await assert.rejects(a.actions.template_build_prompt({ ctx, selected_template_keys: ['A', 'B'] }), /B/);
  });
}

test('unresolved source rejects before any clipboard write or success event', async (t) => {
  const copied = clipboard_fixture(t);
  const { templates, add, ctx, events } = create_fixture();
  const a = add('A', '## A');
  templates.create_or_update({ key: 'Missing.md', source_key: 'Missing.md' });
  await assert.rejects(a.actions.template_copy_with_context({ ctx, selected_template_keys: ['A', 'Missing.md'] }), /Missing\.md/);
  assert.deepEqual(copied, []);
  assert.equal(ctx.data.usage_ct, 7);
  assert.equal(ctx.data.last_used_at, 42);
  assert.equal(events.some(([key]) => key === 'templates:prompt_copied' || key === 'template:copied'), false);
});

test('source I/O failure is not turned into an empty successful request', async () => {
  const { templates, sources, ctx } = create_fixture();
  const failure = new Error('permission denied');
  sources.set('Private.md', {
    key: 'Private.md', read: SmartSource.prototype.read,
    use_source_adapter: async () => { throw failure; },
  });
  const item = templates.create_or_update({ key: 'Private.md', source_key: 'Private.md' });
  await assert.rejects(item.actions.template_build_prompt({ ctx }), (error) => {
    assert.match(error.message, /Private\.md/);
    assert.equal(error.cause, failure);
    return true;
  });
});

test('missing block uses strict shared reader rather than its compatibility string', async () => {
  const { templates, blocks, ctx } = create_fixture();
  const failure = new Error('BLOCK NOT FOUND: invalid line references');
  blocks.set('Notes.md#Form', {
    key: 'Notes.md#Form', read: SmartBlock.prototype.read,
    block_adapter: { read: async () => { throw failure; } },
  });
  const item = templates.create_or_update({ key: 'Notes.md#Form', source_key: 'Notes.md#Form' });
  await assert.rejects(item.actions.template_build_prompt({ ctx }), (error) => {
    assert.match(error.message, /Notes\.md#Form/);
    assert.equal(error.cause, failure);
    return true;
  });
});

test('strict forwarding does not reinterpret legitimate error-like template text', async () => {
  const { templates, sources, ctx } = create_fixture();
  const content = 'BLOCK NOT FOUND is an example label, not a read failure.';
  const calls = [];
  sources.set('Guide.md', { read: async (params) => { calls.push(params); return content; } });
  const item = templates.create_or_update({ key: 'Guide.md', source_key: 'Guide.md' });
  const text = await item.actions.template_build_prompt({ ctx });
  assert.ok(text.includes(content));
  assert.deepEqual(calls, [{ throw_on_error: true }]);
});

test('deleted source cannot supply stale cached structure', async () => {
  const { templates, sources, ctx } = create_fixture();
  let reads = 0;
  sources.set('Deleted.md', { deleted: true, read: async () => { reads++; return 'STALE'; } });
  const item = templates.create_or_update({ key: 'Deleted.md', source_key: 'Deleted.md' });
  await assert.rejects(item.actions.template_build_prompt({ ctx }), /Deleted\.md/);
  assert.equal(reads, 0);
});

test('selection removed while context is read rejects', async () => {
  const { templates, add } = create_fixture();
  const a = add('A', '## A');
  add('B', '## B');
  const ctx = { get_text: async () => { delete templates.items.B; return 'EVIDENCE'; } };
  await assert.rejects(a.actions.template_build_prompt({ ctx, selected_template_keys: ['A', 'B'] }), /B/);
});

test('selection replaced during a later read rejects the old item identity', async () => {
  const { templates, sources, add, ctx, env } = create_fixture();
  const a = add('A', '## ORIGINAL A');
  sources.set('B.md', { read: async () => {
    templates.items.A = new SmartTemplate(env, { key: 'A', content: '## REPLACEMENT A' });
    return '## B';
  } });
  templates.create_or_update({ key: 'B.md', source_key: 'B.md' });
  await assert.rejects(a.actions.template_build_prompt({ ctx, selected_template_keys: ['A', 'B.md'] }), /A/);
});

test('selection marked deleted during a later read rejects', async () => {
  const { templates, sources, add, ctx } = create_fixture();
  const a = add('A', '## A');
  sources.set('B.md', { read: async () => { a.deleted = true; return '## B'; } });
  templates.create_or_update({ key: 'B.md', source_key: 'B.md' });
  await assert.rejects(a.actions.template_build_prompt({ ctx, selected_template_keys: ['A', 'B.md'] }), /A/);
});

test('valid selections preserve ordering, deduplication, metadata and context evidence', async () => {
  const { add, ctx, env } = create_fixture();
  const a = add('A', '---\nsmart template: true\nprompt: Keep this metadata\n---\n## A {{vault_tags}}');
  add('B', '## B');
  env.plugin = { app: { metadataCache: { getTags: () => ({ '#z': 1, '#a': 1 }) } } };
  ctx.get_text = async () => 'SOURCE {{vault_tags}} EVIDENCE';
  const text = await a.actions.template_build_prompt({ ctx, selected_template_keys: ['B', 'A', 'B'], user_message: 'INSTRUCTIONS {{vault_tags}}' });
  assert.ok(text.includes('## B\n\n---\nprompt: Keep this metadata\n---\n## A #a, #z'));
  assert.ok(text.includes('SOURCE {{vault_tags}} EVIDENCE'));
  assert.ok(text.includes('INSTRUCTIONS #a, #z'));
  assert.equal(text.includes('smart template:'), false);
  assert.equal((text.match(/## B/g) || []).length, 2); // Intentional repeated request wrapper.
});

test('explicit empty and invalid selections reject before source/context I/O', async () => {
  const { add } = create_fixture();
  const a = add('A', '## A');
  let reads = 0;
  const ctx = { get_text: async () => { reads++; return 'EVIDENCE'; } };
  await assert.rejects(a.actions.template_build_prompt({ ctx, selected_template_keys: [] }), /at least one/);
  await assert.rejects(a.actions.template_build_prompt({ ctx, selected_template_keys: ['A', 'missing'] }), /missing/);
  await assert.rejects(a.actions.template_build_prompt({ ctx, selected_template_keys: ['A', 7] }), /non-empty strings/);
  assert.equal(reads, 0);
});

test('default read and permissive merge compatibility remain unchanged', async () => {
  const { templates, blocks } = create_fixture();
  const missing = templates.create_or_update({ key: 'Missing.md', source_key: 'Missing.md' });
  assert.equal(await missing.read(), null);
  assert.equal(await missing.get_template(), null);
  blocks.set('Notes.md#Form', {
    read: SmartBlock.prototype.read,
    block_adapter: { read: async () => { throw new Error('BLOCK NOT FOUND: missing'); } },
  });
  const block = templates.create_or_update({ key: 'Notes.md#Form', source_key: 'Notes.md#Form' });
  assert.equal(await block.read(), 'BLOCK NOT FOUND (run "Prune" to remove)');
  assert.equal(await get_merged_template_text([{ get_template: async () => null }]), '');
  assert.equal(await get_merged_template_text([{ get_template: async () => 'A' }, { get_template: async () => null }]), 'A');
});

test('successful copy runs configured builder once and writes its exact result', async (t) => {
  const copied = clipboard_fixture(t);
  const { add, ctx, events, env } = create_fixture();
  const item = add('A', '## A');
  let calls = 0;
  env.opts.items.smart_template = { actions: { template_build_prompt: { action() {
    calls++; assert.equal(this, item); return 'CONFIGURED REQUEST';
  } } } };
  assert.equal(await item.actions.template_copy_with_context({ ctx }), 'CONFIGURED REQUEST');
  assert.equal(calls, 1);
  assert.deepEqual(copied, ['CONFIGURED REQUEST']);
  assert.equal(ctx.data.usage_ct, 8);
  assert.ok(ctx.data.last_used_at > 42);
  assert.equal(ctx.save_calls, 1);
  assert.ok(events.some(([key]) => key === 'templates:prompt_copied'));
});

test('template copy by context key updates both usage fields, while a failed write preserves them', async (t) => {
  const copied = clipboard_fixture(t);
  const { add, ctx, env } = create_fixture();
  env.smart_contexts = { get: (key) => key === ctx.key ? ctx : null };
  const item = add('A', '## A');
  const before_copy = Date.now();
  await item.actions.template_copy_with_context({ ctx_key: ctx.key });
  assert.equal(copied.length, 1);
  assert.equal(ctx.data.usage_ct, 8);
  assert.ok(ctx.data.last_used_at >= before_copy);
  assert.equal(ctx.save_calls, 1);

  const used_at = ctx.data.last_used_at;
  globalThis.navigator.clipboard.writeText = async () => { throw new Error('Clipboard denied'); };
  await assert.rejects(item.actions.template_copy_with_context({ ctx_key: ctx.key }), /could not be copied/);
  assert.equal(ctx.data.usage_ct, 8);
  assert.equal(ctx.data.last_used_at, used_at);
  assert.equal(ctx.save_calls, 1);
});

test('a configured prompt without a context copies without inventing context usage', async (t) => {
  const copied = clipboard_fixture(t);
  const { add, env } = create_fixture();
  const item = add('A', '## A');
  env.opts.items.smart_template = { actions: { template_build_prompt: { action: () => 'NO CONTEXT' } } };
  assert.equal(await item.actions.template_copy_with_context(), 'NO CONTEXT');
  assert.deepEqual(copied, ['NO CONTEXT']);
});
