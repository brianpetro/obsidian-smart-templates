import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// Real request state/HTML; native UI, focus, layout and clipboard are replayed
// separately by tools/obsidian/tasks/templates-ux.mjs. No new dependencies.
const hooks = registerHooks({
  resolve(specifier, context, next_resolve) {
    if (specifier === 'obsidian-smart-env/src/modals/context_selector.js') {
      return { url: 'data:text/javascript,export class ContextModal {}', shortCircuit: true };
    }
    return next_resolve(specifier, context);
  },
  load(url, context, next_load) {
    if (url.endsWith('.css')) return { format: 'module', source: 'export default "";', shortCircuit: true };
    return next_load(url, context);
  },
});
const { TemplateContextModal } = await import('../src/modals/template_context_modal.js');
const { build_html, post_process } = await import('../src/components/template/request_panel.js');
const { build_html: preview_html } = await import('../src/components/template/request_preview.js');
hooks.deregister();

function create_modal(keys = ['Templates/Decision.md']) {
  const modal = Object.create(TemplateContextModal.prototype);
  const items = new Map();
  const calls = [];
  Object.assign(modal, {
    env: { smart_templates: { get: (key) => items.get(key) }, events: { emit() {} } },
    smart_context: { key: 'review', data: { context_items: { 'Review.md': { at: 1 } } } },
    request_state: { selected_template_keys: [...keys], user_message: 'Recommend a next step.' },
    params: {}, closed: false, copy_pending: false, copy_status: 'idle', request_revision: 0,
    preview_request_id: 0, preview_text: null, preview_status: 'empty', user_message_touched: true,
    refresh_request_panel() {}, sync_picker() {},
    request_controls_refresh() { calls.push([this.copy_pending, this.copy_status]); },
  });
  for (const key of keys) items.set(key, { key, data: { source_key: key }, actions: {
    async template_copy_with_context() { return 'COPIED REQUEST'; },
    async template_build_prompt() { return 'PREVIEW REQUEST'; },
  } });
  return { modal, items, calls };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

test('UI empty state explains the disabled action and optional instructions', () => {
  const { modal } = create_modal([]);
  const html = build_html(modal);
  assert.match(html, /Choose a template to enable preview and copy/);
  assert.match(html, /Optional/);
  assert.match(html, /placeholder="What should this request accomplish/);
  assert.match(html, /data-template-action="run-primary" disabled/);
});

test('UI picker slots are inside their own Context and Templates sections', () => {
  const { modal } = create_modal();
  const html = build_html(modal);
  assert.match(html, /aria-label="Request context">[\s\S]*?data-template-picker-slot="context"><\/div>\s*<\/section>/);
  assert.match(html, /aria-label="Selected structure">[\s\S]*?data-template-picker-slot="template"/);
  assert.ok(html.indexOf('data-template-picker-slot="template"') < html.indexOf('<textarea'));
});

test('UI preview belongs before the final copy action, with one copy control', () => {
  const { modal } = create_modal();
  const html = build_html(modal);
  assert.ok(html.indexOf('__preview-slot') < html.indexOf('<footer'));
  assert.equal((html.match(/data-template-action="run-primary"/g) || []).length, 1);
  assert.match(html, /aria-keyshortcuts="Control\+Enter Meta\+Enter"/);
  assert.match(html, /__copy-status" role="status" aria-live="polite" aria-atomic="true"/);
});

test('UI each selected identity has a removal control in selection order', () => {
  const { modal } = create_modal(['Templates/Second.md', 'Templates/First.md']);
  const html = build_html(modal);
  assert.match(html, /<ol class="st-template-request-panel__selected-templates">/);
  assert.match(html, /2 selected/);
  assert.equal((html.match(/data-template-action="remove-template"/g) || []).length, 2);
  assert.ok(html.indexOf('data-template-key="Templates/Second.md"') < html.indexOf('data-template-key="Templates/First.md"'));
  assert.match(html, />Add templates<\/button>/);
});

test('UI mixed available/missing selections identify the missing item inline', () => {
  const { modal, items } = create_modal(['Templates/Valid.md', 'Templates/<missing>.md']);
  items.delete('Templates/<missing>.md');
  const html = build_html(modal);
  assert.match(html, /Unavailable: Templates\/&lt;missing&gt;\.md/);
  assert.match(html, /data-template-key="Templates\/&lt;missing&gt;\.md"/);
  assert.match(html, /Restore this template, or remove it/);
  assert.doesNotMatch(html, /<missing>/);
});

test('UI selected names and paths cannot inject HTML or button attributes', () => {
  const key = 'Templates/" onclick="attack.md';
  const { modal, items } = create_modal([key]);
  items.get(key).data.name = '<img src=x onerror=attack()>';
  const html = build_html(modal);
  assert.match(html, /&lt;img src=x onerror=attack\(\)&gt;/);
  assert.doesNotMatch(html, /<img|data-template-key="Templates\/" onclick=/);
});

test('UI per-template removal retains context, explicit instructions and remaining order', () => {
  const { modal } = create_modal(['A.md', 'B.md', 'C.md']);
  const context = modal.smart_context;
  modal.copy_status = 'copied';
  modal.remove_selected_template_key('B.md');
  assert.deepEqual(modal.get_selected_template_keys(), ['A.md', 'C.md']);
  assert.equal(modal.smart_context, context);
  assert.equal(modal.request_state.user_message, 'Recommend a next step.');
  assert.equal(modal.copy_status, 'idle');
});

test('UI copy reports pending then copied only after the action resolves', async () => {
  const { modal, items, calls } = create_modal();
  const pending = deferred();
  items.values().next().value.actions.template_copy_with_context = () => pending.promise;
  const action = modal.run_copy_prompt_action();
  assert.equal(modal.copy_pending, true);
  assert.equal(modal.copy_status, 'idle');
  assert.deepEqual(calls, [[true, 'idle']]);
  pending.resolve('COPIED REQUEST');
  assert.equal(await action, 'COPIED REQUEST');
  assert.equal(modal.copy_pending, false);
  assert.equal(modal.copy_status, 'copied');
  assert.deepEqual(calls.at(-1), [false, 'copied']);
});

test('UI failed copy never reports success and clears its busy state', async () => {
  const { modal, items, calls } = create_modal();
  items.values().next().value.actions.template_copy_with_context = async () => { throw new Error('Clipboard denied'); };
  await assert.rejects(modal.run_copy_prompt_action(), /Clipboard denied/);
  assert.equal(modal.copy_status, 'idle');
  assert.deepEqual(calls.at(-1), [false, 'idle']);
});

test('UI copy distinguishes an earlier request when inputs change during the operation', async () => {
  const { modal, items } = create_modal();
  const pending = deferred();
  items.values().next().value.actions.template_copy_with_context = () => pending.promise;
  const action = modal.run_copy_prompt_action();
  modal.set_user_message('New inputs after copying started');
  pending.resolve('OLDER REQUEST');
  await action;
  assert.equal(modal.copy_status, 'changed');
  modal.set_user_message('Another revision');
  assert.equal(modal.copy_status, 'idle');
});

test('UI preview refresh does not falsely make a concurrent copy refer to changed inputs', async () => {
  const { modal, items } = create_modal();
  const pending = deferred();
  items.values().next().value.actions.template_copy_with_context = () => pending.promise;
  const action = modal.run_copy_prompt_action();
  await modal.build_request_preview();
  pending.resolve('COPIED REQUEST');
  await action;
  assert.equal(modal.copy_status, 'copied');
});

test('UI concurrent click/shortcut retains one copy effect', async () => {
  const { modal, items } = create_modal();
  const pending = deferred();
  let effects = 0;
  items.values().next().value.actions.template_copy_with_context = () => { effects += 1; return pending.promise; };
  const action = modal.run_copy_prompt_action();
  await modal.run_copy_prompt_action();
  assert.equal(effects, 1);
  pending.resolve('COPIED REQUEST');
  await action;
  assert.equal(modal.copy_status, 'copied');
});

test('UI late completion after close cannot restore a copied success state', async () => {
  const { modal, items, calls } = create_modal();
  const pending = deferred();
  items.values().next().value.actions.template_copy_with_context = () => pending.promise;
  const action = modal.run_copy_prompt_action();
  modal.closed = true;
  pending.resolve('COPIED REQUEST');
  await action;
  assert.equal(modal.copy_status, 'idle');
  assert.equal(calls.length, 1);
});

test('UI nested picker keyboard events are left to the native owner', async () => {
  const handlers = new Map();
  const root = { querySelector() {}, addEventListener: (key, fn) => handlers.set(key, fn) };
  let copied = 0;
  const modal = { env: {}, picker_el: { contains: () => true }, async run_primary_action() { copied += 1; } };
  post_process.call({}, modal, root);
  await handlers.get('keydown')({ key: 'Enter', ctrlKey: true, target: {},
    stopPropagation() { assert.fail('Picker keys must reach their native owner'); },
    preventDefault() { assert.fail('Picker keys must reach their native owner'); },
  });
  assert.equal(copied, 0);
});

test('UI preview error/status is an explicit focus target with literal request text', () => {
  const html = preview_html();
  assert.match(html, /role="status" tabindex="-1" aria-atomic="true"/);
  assert.match(html, /<pre tabindex="0" aria-label="Assembled request snapshot">/);
});

test('UI editing the request dismisses feedback about the earlier inputs', () => {
  const { modal } = create_modal();
  const feedback = { textContent: 'Earlier selection was unavailable' };
  modal.request_feedback = feedback.textContent;
  modal.request_panel_el = { querySelector: () => feedback };
  modal.set_user_message('A corrected request');
  assert.equal(modal.request_feedback, '');
  assert.equal(feedback.textContent, '');
});

test('UI request has a visible, named close control', () => {
  const { modal } = create_modal();
  assert.match(build_html(modal), /data-template-action="close-request" aria-label="Close template request"/);
});
