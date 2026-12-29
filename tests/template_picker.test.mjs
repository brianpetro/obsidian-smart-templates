import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { get_template_picker_purpose, get_template_picker_structure } from '../src/utils/template_picker.js';

const hooks = registerHooks({
  resolve(specifier, context, next_resolve) {
    if (specifier === 'obsidian-smart-env/src/modals/context_selector.js') return {
      url: 'data:text/javascript,export class ContextModal { getItemText(item) { return item.display; } renderSuggestion() { return "inherited"; } onChooseSuggestion() { return "inherited"; } }', shortCircuit: true,
    };
    return next_resolve(specifier, context);
  },
});
const { TemplateContextModal } = await import('../src/modals/template_context_modal.js');
hooks.deregister();

test('authored purpose has explicit precedence and never reads template content', () => {
  const item = { metadata: { description: 'Compare\n options.', prompt: 'Ignored instructions.' }, data: { description: 'Ignored fallback.' }, read() { throw new Error('No picker list reads'); } };
  assert.deepEqual(get_template_picker_purpose(item), { label: 'Purpose', text: 'Compare options.', provided: true });
});
test('data descriptions and prompt fallbacks retain their actual meaning', () => {
  assert.deepEqual(get_template_picker_purpose({ data: { description: 'Meeting follow-up' } }), { label: 'Purpose', text: 'Meeting follow-up', provided: true });
  assert.deepEqual(get_template_picker_purpose({ metadata: { prompt: 'Return an outline.' } }), { label: 'Template instructions', text: 'Return an outline.', provided: true });
});
test('missing or non-text metadata cannot invent purpose from a name or source path', () => {
  const purpose = get_template_picker_purpose({ key: 'BEST.md', metadata: { description: true, prompt: { nested: 'ignored' } }, data: { description: [] } });
  assert.equal(purpose.provided, false);
  assert.match(purpose.text, /No description/);
  assert.doesNotMatch(purpose.text, /BEST|nested/);
});
test('outline strips frontmatter, fenced examples and comments while preserving hierarchy', () => {
  const result = get_template_picker_structure('---\ndescription: Example\n---\n# Decision\n## Options\n```md\n# Not a section\n```\n~~~\n## Not this either\n~~~\n<!--\n# Comment\n-->\n### Tradeoffs\n');
  assert.equal(result.kind, 'outline');
  assert.equal(result.text, '# Decision\n## Options\n### Tradeoffs');
  assert.match(result.status, /^3 headings/);
});
test('setext headings are recognized without treating list rules as headings', () => {
  assert.equal(get_template_picker_structure('Title\n===\n\nDetails\n---\n\n- List item\n---\n').text, '# Title\n## Details');
});
test('inline heading hashes survive but closing hash decoration is omitted', () => {
  assert.equal(get_template_picker_structure('## C# and flags ###\n').text, '## C# and flags');
});
test('heading-free content is a literal excerpt, with no variables or HTML execution', () => {
  const text = '{{context}}\n<img src=x onerror=attack()>\n- Action\n- Owner';
  const result = get_template_picker_structure(text);
  assert.equal(result.kind, 'excerpt');
  assert.equal(result.text, text);
  assert.match(result.status, /Literal template text/);
});
test('empty and unavailable reads are not presented as valid outlines', () => {
  assert.equal(get_template_picker_structure(null).kind, 'unavailable');
  assert.equal(get_template_picker_structure('---\nprompt: Something\n---\n').kind, 'empty');
  assert.equal(get_template_picker_structure(' \n\t').kind, 'empty');
});
test('long outlines and excerpts declare truncation and stay bounded', () => {
  const outline = get_template_picker_structure(Array.from({ length: 20 }, (_, index) => `## Part ${index}`).join('\n'));
  assert.equal(outline.text.split('\n').length, 12);
  assert.match(outline.status, /20 headings; showing the first 12/);
  const excerpt = get_template_picker_structure('x'.repeat(100000));
  assert.equal(excerpt.text.length, 900);
  assert.match(excerpt.status, /first 64,000 characters/);
  assert.match(excerpt.status, /Partial literal excerpt/);
});
test('indented and quoted examples do not advertise headings', () => {
  const result = get_template_picker_structure('    # Indented\n> ## Quoted\n## Actual\n');
  assert.equal(result.text, '## Actual');
});

// Minimal DOM for state/event tests only. Native focus, click dispatch, clipboard
// and real layout are checked in tools/obsidian/tasks/templates-picker.mjs.
class Element {
  constructor(doc, tag = 'div') {
    this.ownerDocument = doc; this.tagName = tag; this.children = []; this.dataset = {}; this.attrs = {};
    this.className = ''; this.textContent = ''; this.handlers = {};
    this.classList = { add: (name) => { this.className += ` ${name}`; } };
  }
  set innerHTML(value) { throw new Error(`Unsafe HTML write: ${value}`); }
  appendChild(child) { child.parentElement = this; this.children.push(child); return child; }
  append(...children) { children.forEach((child) => this.appendChild(child)); }
  insertBefore(child) { this.appendChild(child); }
  setAttribute(key, value) { this.attrs[key] = value; }
  addEventListener(key, handler) { this.handlers[key] = handler; }
  remove() { this.removed = true; if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((child) => child !== this); }
  focus() { this.ownerDocument.activeElement = this; }
  scrollIntoView() {}
  querySelectorAll(selector) {
    const descendants = this.children.flatMap((child) => [child, ...child.querySelectorAll('*')]);
    if (selector === '*') return descendants;
    if (selector === '[data-template-picker="inspect"]') return descendants.filter((child) => child.dataset.templatePicker === 'inspect');
    return [];
  }
  querySelector() { return null; }
}
function fixture() {
  const doc = { createElement: (tag) => new Element(doc, tag) };
  const items = new Map();
  const modal = Object.create(TemplateContextModal.prototype);
  Object.assign(modal, {
    env: { smart_templates: { get: (key) => items.get(key) } }, closed: false,
    picker_open: true, is_template_suggest_mode: true, picker_inspection_id: 0,
    picker_el: new Element(doc), inputEl: new Element(doc, 'input'),
    request_state: { selected_template_keys: ['Existing.md'], user_message: 'Keep this instruction.' },
  });
  const item = { key: 'Templates/Brief.md', data: { source_key: 'Templates/Brief.md' }, metadata: { description: 'Compare options.' }, async read(params) { assert.equal(params.throw_on_error, true); return '# Decision\n## Options'; } };
  items.set(item.key, item);
  return { modal, item, items, doc };
}
function deferred() {
  let resolve; let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
test('search includes authored purpose and provenance without changing context search', () => {
  const { modal, item } = fixture();
  assert.equal(modal.getItemText({ display: 'Brief', item }), 'Brief Compare options. Templates/Brief.md');
  modal.is_template_suggest_mode = false;
  assert.equal(modal.getItemText({ display: 'Context', item }), 'Context');
});
test('rendered rows use text-only values, full source identity and selected position', () => {
  const { modal, item, doc } = fixture();
  item.metadata.description = '<img src=x onerror=attack()> "quoted"';
  modal.request_state.selected_template_keys.push(item.key);
  const el = new Element(doc);
  modal.renderSuggestion({ item: { display: 'Brief', item } }, el);
  const descendants = el.querySelectorAll('*');
  assert.ok(descendants.some((child) => child.textContent === 'Selected 2'));
  assert.ok(descendants.some((child) => child.textContent.includes(item.data.source_key)));
  assert.ok(descendants.some((child) => child.textContent.includes('<img src=x')));
  assert.equal(el.dataset.templateKey, item.key);
  assert.deepEqual(modal.get_selected_template_keys(), ['Existing.md', item.key]);
});
test('non-template suggestions continue to use the inherited renderer', () => {
  const { modal, doc } = fixture();
  assert.equal(modal.renderSuggestion({ item: { display: 'No templates found' } }, new Element(doc)), 'inherited');
});
test('inspection uses a strict single-template read without changing request state', async () => {
  const { modal, item } = fixture();
  const before = JSON.stringify(modal.request_state);
  await modal.inspect_picker_template(item);
  assert.equal(modal.picker_inspection.container.dataset.state, 'outline');
  assert.equal(modal.picker_inspection.content.textContent, '# Decision\n## Options');
  assert.equal(JSON.stringify(modal.request_state), before);
});
test('slower candidate A cannot overwrite candidate B', async () => {
  const { modal, item, items } = fixture();
  const slow = deferred(); item.read = () => slow.promise;
  const a = modal.inspect_picker_template(item);
  const second = { ...item, key: 'B.md', async read() { return '## B'; } };
  items.set(second.key, second);
  await modal.inspect_picker_template(second);
  slow.resolve('## A'); await a;
  assert.equal(modal.picker_inspection.key, 'B.md');
  assert.equal(modal.picker_inspection.content.textContent, '## B');
});
test('closing an in-flight inspection drops late success and failure', async () => {
  for (const fail of [false, true]) {
    const { modal, item } = fixture();
    const pending = deferred(); item.read = () => pending.promise;
    const read = modal.inspect_picker_template(item);
    const container = modal.picker_inspection.container;
    modal.close_picker_inspection();
    if (fail) pending.reject(new Error('late read')); else pending.resolve('## Late');
    await read;
    assert.equal(modal.picker_inspection, null);
    assert.equal(container.removed, true);
  }
});
test('source invalidation prevents stale async publication and offers reload', async () => {
  const { modal, item } = fixture();
  const pending = deferred(); item.read = () => pending.promise;
  const read = modal.inspect_picker_template(item);
  modal.invalidate_picker_inspection();
  pending.resolve('## Old'); await read;
  assert.equal(modal.picker_inspection.container.dataset.state, 'stale');
  assert.equal(modal.picker_inspection.content.textContent, '');
  assert.equal(modal.picker_inspection.retry.hidden, false);
});
test('deleted or replaced catalog identity cannot publish a successful outline', async () => {
  const { modal, item, items } = fixture();
  const pending = deferred(); item.read = () => pending.promise;
  const read = modal.inspect_picker_template(item);
  items.set(item.key, { ...item }); pending.resolve('## Old'); await read;
  assert.equal(modal.picker_inspection.container.dataset.state, 'error');
  assert.match(modal.picker_inspection.status.textContent, /no longer available/);
});
test('read failures stay in inspection with retry and do not mutate selections', async () => {
  const { modal, item } = fixture();
  item.read = async () => { throw new Error('Source permission denied'); };
  await modal.inspect_picker_template(item);
  assert.equal(modal.picker_inspection.container.dataset.state, 'error');
  assert.match(modal.picker_inspection.status.textContent, /permission denied/);
  assert.equal(modal.picker_inspection.retry.hidden, false);
  assert.deepEqual(modal.get_selected_template_keys(), ['Existing.md']);
});
test('keyboard control Enter is dispatched once even when native scope already prevented default', () => {
  const { modal } = fixture();
  let clicked = 0;
  const control = { click() { clicked += 1; } };
  const event = { key: 'Enter', defaultPrevented: true, target: { closest: () => control }, preventDefault() {} };
  modal.use_mod_select = true;
  assert.equal(modal.handle_picker_control_event(event), true);
  assert.equal(modal.handle_picker_control_event(event), true);
  assert.equal(clicked, 1);
  assert.equal(modal.use_mod_select, false);
});
test('native chooser inspection vetoes close without selecting or copying', () => {
  const { modal } = fixture();
  const event = { target: { closest: () => ({}) }, key: 'Enter', ctrlKey: true };
  modal.onChooseSuggestion({ item: {} }, event);
  assert.equal(modal.prevent_close, true);
  assert.deepEqual(modal.get_selected_template_keys(), ['Existing.md']);
});
test('normal chooser events are delegated and closed pickers never inspect', async () => {
  const { modal, item } = fixture();
  assert.equal(modal.onChooseSuggestion({}, { target: { closest: () => null } }), 'inherited');
  modal.closed = true;
  await modal.inspect_picker_template(item);
  assert.equal(modal.picker_inspection, undefined);
});

test('inferred inspection retains origin, support and supporting sources without confirmation', async () => {
  const { modal, item } = fixture();
  item.data = { transient: true, provider_key: 'derived_headings', provenance: { origin: 'derived_headings', support: 3, coverage: 0.5, source_keys: ['Research/A.md', 'Research/B.md'] } };
  const before = JSON.stringify(item.data);
  await modal.inspect_picker_template(item);
  const text = modal.picker_inspection.container.querySelectorAll('*').map((el) => el.textContent).join('\n');
  assert.match(text, /Suggested/);
  assert.match(text, /3 supporting sources/);
  assert.match(text, /Recurrence is not a quality or confidence score/);
  assert.match(text, /Research\/A.md, Research\/B.md/);
  assert.equal(JSON.stringify(item.data), before);
});
test('inspection preserves the raw indentation of a leading code example', async () => {
  const { modal, item } = fixture();
  item.read = async () => '    # Not a section\n\n## Actual structure\n';
  await modal.inspect_picker_template(item);
  assert.equal(modal.picker_inspection.content.textContent, '## Actual structure');
});
