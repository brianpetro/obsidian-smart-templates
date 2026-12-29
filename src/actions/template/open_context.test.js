import test from 'node:test';
import assert from 'node:assert/strict';
import { template_open_context, commands, ribbon_icons } from './open_context.js';

test('P1-10: command and ribbon preserve environment scope and forward semantic params', async () => {
  const env = { smart_templates: {}, smart_contexts: {} };
  const requests = [];
  const plugin = { manifest: { id: 'smart-templates' }, open_template_context_modal(params) { requests.push(params); return 'modal'; } };
  for (const placement of [commands['open-template-context'], ribbon_icons.open_template_context]) {
    assert.equal(placement.register_when({ plugin }), true);
    assert.equal(placement.get_scope({ env }), env);
    const params = { ...placement.params({ plugin }), source_key: 'Clicked.md', context_items: [], selected_template_keys: ['A'], user_message: '' };
    assert.equal(await template_open_context.call(env, params), 'modal');
  }
  assert.deepEqual(requests[0], { source_key: 'Clicked.md', context_items: [], selected_template_keys: ['A'], user_message: '' });
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(template_open_context.call(env), false);
});
