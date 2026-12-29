import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { run_action_entry } from 'smart-environment/utils/action_entry.js';
import { create_heading_env } from '../../test_support/heading_inference.js';
import { smart_env_config } from '../../default.config.js';

const documents = { 'A.md': '## Why\n\n## Next\n', 'B.md': '## Why\n\n## Next\n' };
async function prepared(t, opts = {}) {
  const fixture = create_heading_env(t, { documents, ...opts });
  await fixture.templates.actions.smart_templates_update_index();
  const key = fixture.templates.discovery_adapters.derived_headings.get_snapshot().visible_keys[0];
  return { ...fixture, item: fixture.templates.get(key) };
}

test('P4-20/22: configured confirmation preserves same item/key/content and transfers discovery ownership', async (t) => {
  const { templates, item, writes, events } = await prepared(t);
  const key = item.key; const content = item.data.content; const provenance = { ...item.data.provenance };
  const adapter = templates.discovery_adapters.derived_headings;
  assert.equal(adapter.owns_item(item), true);
  const result = await run_action_entry(item, 'template_confirm', {});
  assert.equal(result, item); assert.equal(templates.get(key), item); assert.equal(item.data.content, content);
  assert.equal(item.data.transient, false); assert.equal(item.data.provider_key, null);
  assert.deepEqual(item.data.provenance, { ...provenance, origin: 'derived_headings' });
  assert.equal(adapter.owns_item(item), false);
  assert.equal(adapter.get_snapshot().visible_keys.includes(key), false);
  assert.equal(adapter.get_snapshot().records.some((record) => record.key === key), false);
  assert.equal(item._queue_save, true);
  assert.deepEqual(writes, [], 'confirmation queues persistence; it is not a synchronous disk-write receipt');
  assert.equal(events.some(([name, payload]) => name === 'templates:index_changed' && payload.confirmation_queued), true);
});

test('P4-25/26: already-confirmed derived items are idempotent; ordinary durable templates are not confirmable', async (t) => {
  const { templates, item } = await prepared(t);
  item.actions.template_confirm();
  const data = item.data;
  assert.equal(item.actions.template_confirm(), item); assert.equal(item.data, data);
  const ordinary = templates.create_or_update({ key: 'ordinary', content: '## Own' });
  assert.throws(() => ordinary.actions.template_confirm(), { message: /not an inferred candidate/ });
});

test('P4 confirmation: stale references, deleted records, foreign scopes and unloaded catalogs fail before transition', async (t) => {
  const { templates, item } = await prepared(t);
  item.deleted = true;
  assert.throws(() => item.actions.template_confirm(), { message: /no longer available/ });
  item.deleted = false;
  delete templates.items[item.key];
  assert.throws(() => item.actions.template_confirm(), { message: /no longer available/ });
  templates.set(item);
  const other = create_heading_env(t).templates;
  assert.throws(() => other.confirm_template(item), { message: /no longer available/ });
  templates.unload();
  assert.throws(() => item.actions.template_confirm(), { message: /no longer available/ });
  assert.equal(item.data.transient, true);
});

test('P4 confirmation: queue scheduling failure restores ownership and item data before reporting failure', async (t) => {
  const { templates, item } = await prepared(t);
  const data = item.data; const previous_queue = item._queue_save;
  const queue_save = templates.queue_save;
  templates.queue_save = () => { throw new Error('queue failed'); };
  assert.throws(() => item.actions.template_confirm(), { message: 'queue failed' });
  assert.equal(item.data, data); assert.equal(item._queue_save, previous_queue);
  assert.equal(templates.discovery_adapters.derived_headings.owns_item(item), true);
  assert.equal(templates.discovery_adapters.derived_headings.get_snapshot().visible_keys.includes(item.key), true);
  templates.queue_save = queue_save;
});

test('P4-23/24: later empty or same-signature inference neither prunes nor overwrites confirmed content', async (t) => {
  const { templates, blocks, item } = await prepared(t);
  item.actions.template_confirm();
  item.data.content = '## User maintained structure\n';
  const data = item.data;
  await templates.actions.smart_templates_update_index();
  assert.equal(item.data, data); assert.equal(item.data.content, '## User maintained structure\n');
  assert.deepEqual(templates.discovery_adapters.derived_headings.get_snapshot().visible_keys, []);
  blocks.items = {};
  await templates.actions.smart_templates_update_index();
  assert.equal(templates.get(item.key), item); assert.equal(Boolean(item.deleted), false);
});

test('P4 confirmation race: candidate prepared before confirmation is suppressed when reconciled afterward', async (t) => {
  const { templates, item } = await prepared(t);
  const adapter = templates.discovery_adapters.derived_headings;
  const pending_candidate = await adapter.prepare();
  item.actions.template_confirm();
  const data = item.data;
  templates.reconcile_adapter_candidate(adapter, pending_candidate);
  assert.equal(item.data, data); assert.equal(item.data.transient, false);
  assert.deepEqual(adapter.get_snapshot().visible_keys, []);
});

test('P4-18: a durable collision wins, but a different stored derived signature fails rather than overwrites', async (t) => {
  const { templates, blocks } = create_heading_env(t, { documents });
  const result = await blocks.actions.smart_blocks_infer_heading_templates();
  const key = result.templates[0].key;
  const durable = templates.create_or_update({ key, content: '## Existing', transient: false });
  await templates.actions.smart_templates_update_index();
  assert.equal(durable.data.content, '## Existing');
  assert.deepEqual(templates.discovery_adapters.derived_headings.get_snapshot().visible_keys, []);
  durable.data.provenance = { signature: 'different', origin: 'derived_headings' };
  assert.equal((await templates.actions.smart_templates_update_index()).derived.status, 'last_good');
  assert.equal(durable.data.content, '## Existing');
});

test('P4-21: real disk confirmation/reload/compaction persists only the confirmed identity', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'templates-p4-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const resolve = (key) => path.join(root, key);
  const data_fs = {
    sep: '/', exists: async (key) => fs.access(resolve(key)).then(() => true, () => false),
    mkdir: async (key) => fs.mkdir(resolve(key), { recursive: true }),
    read: async (key) => fs.readFile(resolve(key), 'utf8'),
    write: async (key, text) => fs.writeFile(resolve(key), text),
    append: async (key, text) => fs.appendFile(resolve(key), text),
    remove: async (key) => fs.unlink(resolve(key)),
  };
  const { templates, item } = await prepared(t, { data_fs });
  await templates.process_save_queue({ force: true });
  assert.equal(await data_fs.exists(templates.data_adapter.get_item_data_path()), false);
  const content = item.data.content;
  item.actions.template_confirm();
  await templates.process_save_queue();
  await templates.process_save_queue({ force: true });
  const persisted = await data_fs.read(templates.data_adapter.get_item_data_path());
  assert.equal(persisted.includes(item.key), true); assert.equal(persisted.includes('"transient":true'), false);
  assert.equal(persisted.includes('visible_keys'), false); assert.equal(persisted.includes('snapshots'), false);
  const loaded = create_heading_env(t, { data_fs, settings: { template_base: 'Catalog.base' } });
  await loaded.templates.data_adapter.process_load_queue();
  const saved = loaded.templates.get(item.key);
  assert.equal(saved.data.content, content); assert.equal(saved.data.transient, false); assert.equal(saved.data.provider_key, null);
  assert.equal(loaded.templates.get_visible_templates().includes(saved), true);
  assert.equal(saved.actions.template_confirm(), saved);
  const compacted = await data_fs.read(templates.data_adapter.get_item_data_path());
  assert.equal(compacted.split('\n').filter(Boolean).length, 1);
  await loaded.templates.data_adapter.process_load_queue();
  assert.equal(await data_fs.read(templates.data_adapter.get_item_data_path()), compacted);
});

test('P4 placement: native confirmation menu is conditional and no public Tool/extra command is introduced', async (t) => {
  const { item } = await prepared(t);
  const entry = smart_env_config.actions.template_confirm;
  assert.equal(entry.action_scope.type, 'item'); assert.equal(entry.action_scope.collection_key, 'smart_templates');
  assert.ok(!(entry.tool)); assert.ok(!(entry.commands));
  const when = entry.menus['template:action_menu'].when;
  assert.equal(when({ scope: item }), true);
  item.actions.template_confirm();
  assert.equal(when({ scope: item }), true, 'pending confirmation exposes the same-action retry');
  assert.equal(entry.menus['template:action_menu'].title({ scope: item }), 'Retry queued save');
  await item.collection.process_save_queue();
  assert.equal(when({ scope: item }), false);
});

test('P4 configured menu: shared resolver invokes exact template scope, then exposes retry only while saving is pending', async (t) => {
  const { resolve_menu_actions } = await import('obsidian-smart-env/src/utils/menu_actions.js');
  const { env, item } = await prepared(t);
  const placements = resolve_menu_actions(env, 'template:action_menu', item);
  const confirm = placements.find((placement) => placement.action_key === 'template_confirm');
  assert.ok(confirm);
  assert.equal(await confirm.run(), item);
  assert.equal(resolve_menu_actions(env, 'template:action_menu', item).find((placement) => placement.action_key === 'template_confirm').title, 'Retry queued save');
  await item.collection.process_save_queue();
  assert.equal(resolve_menu_actions(env, 'template:action_menu', item).some((placement) => placement.action_key === 'template_confirm'), false);
  assert.equal(resolve_menu_actions(env, 'template:action_menu', item).some((placement) => placement.action_key === 'template_copy_markdown'), true);
});

test('P4 candidate consumption: existing read, prompt building and selection work before confirmation', async (t) => {
  const { templates, item, reads, env } = await prepared(t);
  const read_count = reads.length;
  const content = await item.read();
  assert.equal(content, '## Why\n\n## Next\n');
  const prompt = await item.actions.template_build_prompt({
    ctx: { env, get_text: async () => '<context>Evidence</context>' },
    selected_template_keys: [item.key], user_message: 'Use this structure.',
  });
  assert.match(prompt, /## Why\n\n## Next/); assert.match(prompt, /Evidence/);
  assert.equal(item.data.transient, true);
  assert.equal(reads.length, read_count, 'using an inline candidate starts no corpus reads');
  assert.equal(templates.get_visible_templates().includes(item), true);
});


test('STAB-14: a throwing confirmation observer leaves a successful synchronous transfer and protects it from later inference', async (t) => {
  const { templates, item, env } = await prepared(t);
  env.events.on('templates:index_changed', () => { throw new Error('expected confirmation observer failure'); });
  const data = item.data;
  assert.equal(item.actions.template_confirm(), item);
  assert.equal(item.data.transient, false); assert.equal(item._queue_save, true);
  assert.equal(item.data.content, data.content); assert.equal(templates.get(item.key), item);
  await templates.actions.smart_templates_update_index({ source_keys: [] });
  assert.equal(templates.get(item.key), item); assert.equal(Boolean(item.deleted), false);
});

test('STAB-15: same-action retry only requeues pending persistence; settled confirmation is a no-op', async (t) => {
  const { templates, item } = await prepared(t);
  item.actions.template_confirm();
  const data = item.data; let requeues = 0;
  templates.queue_save = () => { requeues += 1; };
  templates.discovery_adapters.derived_headings.detach_item = () => assert.fail('retry detached ownership again');
  assert.equal(item.actions.template_confirm(), item); assert.equal(item.data, data); assert.equal(requeues, 1);
  item._queue_save = false;
  assert.equal(item.actions.template_confirm(), item); assert.equal(item.data, data); assert.equal(requeues, 1);
  item._queue_save = true;
  templates.queue_save = () => { throw new Error('retry scheduling failed'); };
  assert.throws(() => item.actions.template_confirm(), { message: 'retry scheduling failed' });
  assert.equal(item.data, data); assert.equal(item.data.transient, false); assert.equal(item._queue_save, true);
});

test('STAB-16: inherited append failure leaves pending ownership; explicit retry subsequently persists the same record', async (t) => {
  const { templates, item, env, files } = await prepared(t);
  item.actions.template_confirm(); const data = item.data;
  const append = env.data_fs.append;
  env.data_fs.append = async () => { const error = new Error('expected denied append'); error.code = 'EACCES'; throw error; };
  await templates.process_save_queue();
  assert.equal(item._queue_save, true); assert.equal(item.data.transient, false); assert.equal(item.data, data);
  assert.equal([...files.values()].join('').includes(item.key), false);
  env.data_fs.append = append;
  let requeues = 0; const queue_save = templates.queue_save.bind(templates);
  templates.queue_save = () => { requeues += 1; queue_save(); };
  assert.equal(item.actions.template_confirm(), item); assert.equal(requeues, 1);
  await templates.process_save_queue();
  assert.equal(item._queue_save, false); assert.equal(item.data, data);
  assert.equal([...files.values()].join('').includes(item.key), true);
});
