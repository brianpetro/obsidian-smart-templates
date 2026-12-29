import test from 'node:test';
import assert from 'node:assert/strict';
import { build_html, post_process } from './details.js';
import { create_library } from '../../test_support/library.js';
import { element, flush } from '../../test_support/template_dom.js';
import { deferred } from '../../test_support/bases.js';

function shell() {
  const root = element();
  for (const cls of ['status', 'content', 'actions']) root.selectors.set(`.st-template-details__${cls}`, element());
  return root;
}

test('P5 details: provenance counts are explained, keys are not fabricated, source-less items have no Open source', async (t) => {
  const { item } = await create_library(t);
  const html = build_html(item);
  assert.equal(html.includes('not a quality or confidence score'), true);
  assert.equal(html.includes('Supporting source keys were not recorded'), true);
  const root = shell();
  const controller = new AbortController();
  post_process.call({ attach_disposer() {} }, item, root, { signal: controller.signal });
  await flush();
  assert.equal(root.selectors.get('.st-template-details__actions').children.some((button) => button.dataset.detailsAction === 'template_open_source'), false);
  controller.abort();
});

test('P5 details: raw read output is assigned as text, and aborted read cannot write the panel', async (t) => {
  const { item } = await create_library(t);
  const root = shell(); const pending = deferred(); const controller = new AbortController(); let reads = 0;
  item.read = () => { reads += 1; return pending.promise; };
  post_process.call({ attach_disposer() {} }, item, root, { signal: controller.signal });
  assert.equal(reads, 1);
  controller.abort(); pending.resolve('<script>never executed</script>'); await flush();
  assert.equal(root.selectors.get('.st-template-details__content').textContent, '');
  const live = shell(); item.read = async () => '<script>literal</script>';
  post_process.call({ attach_disposer() {} }, item, live, {}); await flush();
  assert.equal(live.selectors.get('.st-template-details__content').textContent, '<script>literal</script>');
});

test('P5 details: existing read failure is surfaced without synthesizing template text', async (t) => {
  const { item } = await create_library(t); const root = shell();
  item.read = async () => { throw new Error('read failed'); };
  post_process.call({ attach_disposer() {} }, item, root, {}); await flush();
  assert.match(root.selectors.get('.st-template-details__status').textContent, /read failed/);
  assert.equal(root.selectors.get('.st-template-details__content').textContent, '');
});


test('UX-L4: Markdown precedes technical identity and details can close while a read is pending', async (t) => {
  const { item } = await create_library(t); const root = shell();
  const pending = deferred(); let closed = false;
  item.read = () => pending.promise;
  const html = build_html(item);
  assert.equal(html.indexOf('st-template-details__content') < html.indexOf('<dt>Identity'), true);
  assert.equal(html.includes('About this template'), true);
  const controller = new AbortController();
  post_process.call({ attach_disposer() {} }, item, root, { signal: controller.signal, on_close() { closed = true; controller.abort(); } });
  const button = element(); button.dataset.detailsAction = 'close';
  await root.dispatch('click', { target: { closest: () => button }, preventDefault() {} });
  assert.equal(closed, true); pending.resolve('Not rendered after closing'); await flush();
  assert.equal(root.querySelector('.st-template-details__content').textContent, '');
});

test('STAB-17: confirmed pending details honor the resolved retry title and retain queued ownership wording', async (t) => {
  const { item } = await create_library(t);
  item.actions.template_confirm();
  const root = shell(); const controller = new AbortController();
  post_process.call({ attach_disposer() {} }, item, root, { signal: controller.signal });
  assert.equal(root.querySelector('.st-template-details__actions').children.find((button) => button.dataset.detailsAction === 'template_confirm').textContent, 'Retry queued save');
  assert.match(build_html(item), /Confirmed inferred/); assert.doesNotMatch(build_html(item), /Saved inferred/);
  controller.abort();
});

test('STAB-18: source edits label a read snapshot without re-reading, including edits during an outstanding read', async (t) => {
  const { templates, env, listeners } = await create_library(t);
  const item = templates.get('Templates/Review.md');
  const root = shell(); const pending = deferred(); const controller = new AbortController(); let reads = 0;
  item.read = () => { reads += 1; return pending.promise; };
  const count = listeners.get('sources:modified').size;
  post_process.call({ attach_disposer() {} }, item, root, { signal: controller.signal });
  env.events.emit('sources:modified', { path: 'Unrelated.md' });
  assert.equal(root.querySelector('.st-template-details__status').textContent, 'Reading template...');
  env.events.emit('sources:modified', { path: 'Templates/Review.md', collection_key: 'smart_sources' });
  pending.resolve('Earlier content'); await flush();
  assert.equal(reads, 1); assert.equal(root.querySelector('.st-template-details__content').textContent, 'Earlier content');
  assert.match(root.querySelector('.st-template-details__status').textContent, /previous read/);
  item.read = async () => { reads += 1; return 'Current content'; };
  const button = element(); button.dataset.detailsAction = 'reload';
  await root.dispatch('click', { target: { closest: () => button }, preventDefault() {} });
  assert.equal(reads, 2); assert.equal(root.querySelector('.st-template-details__content').textContent, 'Current content');
  assert.equal(root.querySelector('.st-template-details__status').textContent, '');
  controller.abort(); assert.equal(listeners.get('sources:modified').size, count);
  env.events.emit('sources:modified', { path: 'Templates/Review.md' });
  assert.equal(root.querySelector('.st-template-details__status').textContent, '');
});

test('TASK-12: inspection-only reuse presents the full inert outline without Use/Keep or another request', async (t) => {
  const { item } = await create_library(t);
  const root = shell(); const controller = new AbortController();
  const html = build_html(item, { inspection_only: true });
  assert.equal(html.indexOf('<h3>Structure</h3>') < html.indexOf('About this template'), true);
  assert.doesNotMatch(html, /data-details-action="close"/);
  post_process.call({ attach_disposer() {} }, item, root, { signal: controller.signal, inspection_only: true });
  await flush();
  assert.equal(root.querySelector('.st-template-details__content').textContent, item.data.content);
  assert.equal(root.querySelector('.st-template-details__actions').children.length, 0);
  controller.abort();
});
