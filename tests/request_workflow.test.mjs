import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// Unit boundary: use the real Templates modal methods and panel HTML. Only the
// native Obsidian parent and stylesheet imports are omitted; native replay tests
// exercise the complete parent, actual DOM, vault, command, and clipboard.
const hooks = registerHooks({
  resolve(specifier, context, next_resolve) {
    if (specifier === 'obsidian-smart-env/src/modals/context_selector.js') {
      return { url: 'data:text/javascript,export class ContextModal {}', shortCircuit: true };
    }
    return next_resolve(specifier, context);
  },
  load(url, context, next_load) {
    if (url.endsWith('.css')) {
      return { format: 'module', source: 'export default "";', shortCircuit: true };
    }
    return next_load(url, context);
  },
});
const { TemplateContextModal } = await import('../src/modals/template_context_modal.js');
const { build_html } = await import('../src/components/template/request_panel.js');
hooks.deregister();

function create_modal(keys = ['Templates/Missing.md']) {
  const items = new Map();
  const calls = [];
  const modal = Object.create(TemplateContextModal.prototype);
  Object.assign(modal, {
    env: {
      smart_templates: { get: (key) => items.get(key) },
      events: { emit: (...args) => calls.push(['event', ...args]) },
    },
    smart_context: { key: 'context-for-this-request', data: { context_items: {} } },
    request_state: { selected_template_keys: [...keys], user_message: 'Use this context only.' },
    closed: false, copy_pending: false, preview_request_id: 0,
    preview_status: 'empty', preview_text: null, preview_error: '',
    params: {}, user_message_touched: true,
    refresh_request_panel() {}, sync_picker() {},
  });
  const restore = (key, text = 'RESTORED REQUEST') => {
    const item = { key, data: { source_key: key }, actions: {
      async template_build_prompt(params) { calls.push(['build', params]); return text; },
      async template_copy_with_context(params) { calls.push(['copy', params]); return text; },
    } };
    items.set(key, item);
    return item;
  };
  return { modal, items, calls, restore };
}

test('a sole unresolved selection reports its identity before clipboard dispatch', async () => {
  const { modal, calls } = create_modal();
  await assert.rejects(modal.run_copy_prompt_action(), /Templates\/Missing\.md/);
  assert.equal(modal.copy_pending, false);
  assert.deepEqual(calls, []);
});

test('a mixed selection is validated before dispatching through the first available item', async () => {
  const { modal, calls, restore } = create_modal(['Templates/Valid.md', 'Templates/Missing.md']);
  restore('Templates/Valid.md');
  await assert.rejects(modal.run_copy_prompt_action(), /Templates\/Missing\.md/);
  assert.deepEqual(calls, []);
});

test('preview identifies the unavailable selected template rather than asking for a new selection', async () => {
  const { modal, calls } = create_modal();
  await modal.build_request_preview();
  assert.equal(modal.preview_status, 'error');
  assert.match(modal.preview_error, /Templates\/Missing\.md/);
  assert.equal(modal.preview_text, null);
  assert.deepEqual(calls, []);
});

test('deleted records cannot become either the preview or copy dispatch owner', async () => {
  const { modal, restore, calls } = create_modal();
  restore('Templates/Missing.md').deleted = true;
  await modal.build_request_preview();
  await assert.rejects(modal.run_copy_prompt_action(), /Templates\/Missing\.md/);
  assert.match(modal.preview_error, /Templates\/Missing\.md/);
  assert.deepEqual(calls, []);
});

test('restoring the same selected identity recovers preview and copy in the same modal', async () => {
  const { modal, restore, calls } = create_modal();
  await modal.build_request_preview();
  assert.equal(modal.preview_status, 'error');
  restore('Templates/Missing.md');
  await modal.build_request_preview();
  assert.equal(modal.preview_status, 'ready');
  assert.equal(modal.preview_text, 'RESTORED REQUEST');
  assert.equal(await modal.run_copy_prompt_action(), 'RESTORED REQUEST');
  assert.deepEqual(modal.get_selected_template_keys(), ['Templates/Missing.md']);
  assert.deepEqual(calls.map(([kind]) => kind), ['build', 'copy']);
  assert.equal(modal.copy_pending, false);
});

test('unavailable selections retain an escaped identity, Clear, and actionable preview/copy controls', () => {
  const { modal } = create_modal(['Templates/<missing>.md']);
  const html = build_html(modal);
  assert.match(html, /Unavailable: Templates\/&lt;missing&gt;\.md/);
  assert.match(html, /data-template-action="clear-template"/);
  assert.doesNotMatch(html, /data-template-action="(?:run-primary|preview-request)"[^>]*disabled/);
  assert.doesNotMatch(html, /<missing>|<details/);
});

test('Clear removes unavailable selections without changing context or explicit instructions', () => {
  const { modal } = create_modal();
  const context = modal.smart_context;
  modal.clear_selected_template();
  assert.deepEqual(modal.get_selected_template_keys(), []);
  assert.equal(modal.smart_context, context);
  assert.equal(modal.request_state.user_message, 'Use this context only.');
  const html = build_html(modal);
  assert.match(html, /No template selected/);
  assert.match(html, /data-template-action="preview-request" disabled/);
  assert.match(html, /data-template-action="run-primary" disabled/);
});

test('a valid request preserves ordered selection, exact context, and independent preview/copy calls', async () => {
  const { modal, calls, restore } = create_modal(['B.md', 'A.md']);
  restore('B.md'); restore('A.md');
  await modal.build_request_preview();
  await modal.run_copy_prompt_action();
  assert.deepEqual(calls.map(([kind]) => kind), ['build', 'copy']);
  for (const [, params] of calls) {
    assert.equal(params.ctx, modal.smart_context);
    assert.deepEqual(params.selected_template_keys, ['B.md', 'A.md']);
    assert.equal(params.user_message, 'Use this context only.');
  }
  const html = build_html(modal);
  assert.match(html, /Inspect structure/);
  assert.doesNotMatch(html, /Unavailable:/);
});

test('a genuinely empty selection still requests selection and cannot copy', async () => {
  const { modal, calls } = create_modal([]);
  await modal.run_copy_prompt_action();
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1], 'templates:selection_required');
  assert.equal(modal.copy_pending, false);
});
