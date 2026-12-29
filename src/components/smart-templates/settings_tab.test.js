import test from 'node:test';
import assert from 'node:assert/strict';
import { build_html, wire_base_controls, get_effective_settings, get_source_summary } from './settings_tab.js';
import { create_base_env, deferred } from '../../test_support/bases.js';
import { element } from '../../test_support/template_dom.js';
import { smart_env_config } from '../../default.config.js';

function controls(t) {
  const fixture = create_base_env(t, { actions: smart_env_config.actions });
  fixture.add_base();
  const container = element();
  const fields = Object.fromEntries(['template_base', 'template_base_view', 'template_base_scopes'].map((key) => {
    const field = element(); field.value = fixture.templates.settings[key] || '';
    container.selectors.set(`[data-base-setting="${key}"]`, field);
    return [key, field];
  }));
  for (const name of ['error', 'draft', 'source', 'view']) container.selectors.set(`.st-template-base-settings__${name}`, element());
  const rules = element(); container.selectors.set('.st-template-settings__rules', rules);
  const buttons = Object.fromEntries(['apply', 'discard', 'refresh', 'open', 'create'].map((name) => {
    const button = element(); button.setAttribute('data-template-setting', name);
    return [name, button];
  }));
  container.querySelectorAll = () => Object.values(buttons);
  const controller = new AbortController();
  const changes = [];
  wire_base_controls.call({ attach_disposer() {} }, fixture.templates, container, {
    scope_source_key: 'A.md', signal: controller.signal, on_change: () => changes.push(get_effective_settings(fixture.templates)),
  });
  const input = async (key, value) => { fields[key].value = value; await container.dispatch('input'); };
  const click = (name) => container.dispatch('click', { target: { closest: () => buttons[name] }, preventDefault() {} });
  return { ...fixture, fields, rules, buttons, changes, input, click, container, controller,
    error: container.querySelector('.st-template-base-settings__error') };
}

test('P3 settings: invalid drafts do not publish or read; valid Save prepares without inference', async (t) => {
  const fixture = controls(t);
  await fixture.input('template_base', '../invalid.base');
  await fixture.click('apply');
  assert.equal(fixture.templates.settings.template_base, 'Templates/Catalog.base');
  assert.match(fixture.error.textContent, /exact/);
  assert.equal(fixture.reads.length, 0);
  await fixture.input('template_base', 'Templates/Catalog.base');
  await fixture.input('template_base_view', 'Templates');
  await fixture.click('apply');
  assert.equal(fixture.reads.length, 1);
  assert.equal(fixture.reads[0].params.this_file, 'A.md');
  assert.equal(fixture.error.textContent, '');
  assert.equal(fixture.buttons.apply.hidden, true);
});

test('P3 settings: authored configuration is escaped and disposed controls cannot execute', async (t) => {
  const fixture = controls(t);
  const html = build_html({ env: { smart_templates: { settings: { template_base: '"><script>bad</script>' } } } });
  assert.equal(html.includes('<script>'), false); assert.equal(html.includes('&lt;script&gt;'), true);
  fixture.controller.abort(); await fixture.click('refresh');
  assert.equal(fixture.reads.length, 0);
});

test('P4 settings: clearing Base configuration never invokes corpus inference or deletes stored folder rules', async (t) => {
  const fixture = controls(t);
  fixture.templates.settings.template_folder = 'Existing';
  fixture.templates.discovery_adapters.derived_headings.prepare = () => assert.fail('Save ran inference');
  await fixture.input('template_base', '');
  await fixture.input('template_base_view', '');
  await fixture.input('template_base_scopes', '');
  await fixture.click('apply');
  assert.equal(fixture.templates.active_discovery_adapter.key, 'legacy');
  assert.equal(fixture.templates.discovery_adapters.derived_headings.get_snapshot().revision, 0);
  assert.equal(fixture.templates.settings.template_folder, 'Existing');
  assert.equal(fixture.buttons.open.hidden, true); assert.equal(fixture.buttons.create.hidden, false);
});

test('UX-S1: effective settings hide inactive folder/name rules, but keep member-heading selection', (t) => {
  const { templates } = controls(t);
  const config = templates.settings_config;
  assert.deepEqual(Object.keys(get_effective_settings(templates)), ['template_headings']);
  assert.equal(get_effective_settings(templates).template_headings.name, 'Sections within Base results');
  assert.equal(templates.settings_config.template_headings.name, config.template_headings.name);
  templates.set_base_settings({ template_base: '', template_base_scopes: '' });
  assert.deepEqual(Object.keys(get_effective_settings(templates)), ['template_folder', 'template_name', 'template_headings']);
  templates.set_base_settings({ template_base_scopes: 'Projects | Scoped.base' });
  assert.deepEqual(Object.keys(get_effective_settings(templates)), ['template_headings']);
});

test('UX-S2: source summary resolves saved longest-folder mapping and native folder fallback without reads', (t) => {
  const { templates, env, reads } = controls(t);
  templates.set_base_settings({ template_base_scopes: 'Projects | Scoped.base | Project view' });
  assert.match(get_source_summary(templates, { scope_source_key: 'Projects/A.md' }), /Scoped.base \/ Project view/);
  assert.match(get_source_summary(templates, { scope_source_key: 'Projects-Archive/A.md' }), /Templates\/Catalog.base/);
  templates.set_base_settings({ template_base: '' });
  assert.match(get_source_summary(templates, { scope_source_key: 'Elsewhere.md' }), /none applies/);
  templates.set_base_settings({ template_base_scopes: '' });
  env.plugin = { app: { internalPlugins: { plugins: { templates: { instance: { options: { folder: 'Native templates' } } } } } } };
  assert.match(get_source_summary(templates), /Native templates/);
  assert.equal(reads.length, 0);
});

test('UX-S3: dirty draft disables maintenance and effective-rule controls; Discard restores without effects', async (t) => {
  const fixture = controls(t);
  assert.equal(fixture.buttons.apply.hidden, true); assert.equal(fixture.buttons.open.hidden, false); assert.equal(fixture.buttons.create.hidden, true);
  await fixture.input('template_base', 'Other.base');
  assert.equal(fixture.buttons.apply.hidden, false); assert.equal(fixture.buttons.refresh.disabled, true);
  assert.equal(fixture.buttons.open.disabled, true); assert.equal(fixture.rules.disabled, true);
  await fixture.click('refresh'); await fixture.click('open');
  assert.equal(fixture.reads.length, 0); assert.equal(fixture.templates.settings.template_base, 'Templates/Catalog.base');
  await fixture.click('discard');
  assert.equal(fixture.fields.template_base.value, 'Templates/Catalog.base');
  assert.equal(fixture.buttons.apply.hidden, true); assert.equal(fixture.rules.disabled, false);
  assert.equal(fixture.reads.length, 0);
});

test('UX-S4: pending maintenance disables fields and duplicate invocations until completion', async (t) => {
  const fixture = controls(t); const pending = deferred(); let calls = 0;
  // Override the exact configured action before rebuilding the collection proxy.
  fixture.env.config.actions.smart_templates_update_index = { action() { calls += 1; return pending.promise; } };
  fixture.templates.refresh_actions();
  const operation = fixture.click('refresh');
  assert.equal(fixture.fields.template_base.disabled, true);
  await fixture.click('refresh'); assert.equal(calls, 1);
  pending.resolve(); await operation;
  assert.equal(fixture.fields.template_base.disabled, false); assert.equal(fixture.buttons.refresh.disabled, false);
});

test('TASK-11: configuration leads, scans do not become settings, and heading labels reflect different policies', (t) => {
  const { templates } = controls(t);
  const html = build_html({ env: { smart_templates: templates } });
  assert.equal(html.indexOf('st-template-settings__rules') < html.indexOf('Advanced discovery'), true);
  assert.doesNotMatch(html, /suggestions available|Find recurring structures|Update index/);
  assert.equal(get_effective_settings(templates).template_headings.name, 'Sections within Base results');
  templates.set_base_settings({ template_base: '', template_base_view: '', template_base_scopes: '' });
  assert.equal(get_effective_settings(templates).template_headings.name, 'Matching headings');
  assert.equal(templates.settings_config.template_headings.name, 'Template headings');
});
