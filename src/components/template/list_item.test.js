import test from 'node:test';
import assert from 'node:assert/strict';
import { build_html, post_process } from './list_item.js';
import { create_library } from '../../test_support/library.js';
import { element } from '../../test_support/template_dom.js';

test('P5 row: readable labels, direct Use, inspection-owned Keep and inline retry and escaped authored text', async (t) => {
  const { item } = await create_library(t);
  item.data.name = '<script>not executable</script>';
  let html = build_html(item, { selected: true, selection_order: 2 });
  assert.equal(html.includes('&lt;script&gt;not executable&lt;/script&gt;'), true);
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('template_confirm'), false); assert.equal(html.includes('checkbox'), false);
  assert.equal(html.includes('Use template'), true); assert.equal(html.includes('Keep template'), false);  
  item.actions.template_confirm(); html = build_html(item);
  assert.equal(html.includes('Retry queued save'), true);
  assert.equal(html.includes('Saved inferred'), false);
  await item.collection.process_save_queue();
  html = build_html(item);
  assert.equal(html.includes('data-row-action="template_confirm"'), false);
  assert.equal(html.includes('Saved inferred'), false);
});

test('P5 row: inspection and Use remain separate, and aborted rows no longer invoke controls', async (t) => {
  const { item } = await create_library(t);
  const root = element();
  const controller = new AbortController(); const calls = [];
  post_process.call({ attach_disposer() {} }, item, root, { signal: controller.signal,
    on_focus: (value) => calls.push(['focus', value]), on_use: (value) => calls.push(['use', value]), on_menu() {}, on_action() {},
  });
  const button = element(); button.classList.add('st-template-row__inspect');
  await root.dispatch('click', { target: { closest: () => button }, preventDefault() {} });
  assert.deepEqual(calls, [['focus', item]]);
  button.classList.remove('st-template-row__inspect'); button.classList.add('st-template-row__use');
  await root.dispatch('click', { target: { closest: () => button }, preventDefault() {} });
  assert.deepEqual(calls[1], ['use', item]);
  controller.abort(); await root.dispatch('click', { target: { closest: () => button } }); assert.equal(calls.length, 2);
});

test('TASK-13: recurring rows show last-scan recurrence without coverage badges or repeated Keep controls', async (t) => {
  const { item } = await create_library(t);
  const html = build_html(item);
  assert.match(html, /Found in 2 notes during the last scan/);
  assert.doesNotMatch(html, /% of eligible|st-template-row__origin|data-row-action="template_confirm"/);
  assert.match(html, /Use template/);
  item.actions.template_confirm();
  const pending = build_html(item, { feedback: 'Added <this> to your templates.' });
  assert.match(pending, /Retry queued save|Saving queued/);
  assert.match(pending, /Added &lt;this&gt;/); assert.doesNotMatch(pending, /Saved inferred/);
});
