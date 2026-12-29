import test from 'node:test';
import assert from 'node:assert/strict';
import {
  context_copy_with_template,
  menus,
} from './copy_with_template.js';

test('P1-10: context_copy_with_template prepares then opens the existing context', async () => {
  const calls = [];
  class ModalClass {
    static open(ctx) {
      calls.push(ctx);
    }
  }
  const ctx = {
    env: {
      smart_templates: { async prepare_templates() { calls.push('prepared'); } },
      config: {
        modals: {
          template_context: {
            class: ModalClass,
          },
        },
      },
    },
  };

  assert.equal(await context_copy_with_template.call(ctx), true);
  assert.deepEqual(calls, ['prepared', ctx]);
});

test('copy-with-template menu metadata targets Smart Context copy menu', () => {
  const spec = menus['smart_context:copy_menu'];

  assert.equal(spec.title, 'Copy with Template');
  assert.equal(spec.icon, 'file-plus');
  assert.equal(spec.order, 2);
  assert.equal(spec.when.call({ scope: { item_count: 0 } }), false);
  assert.equal(spec.when.call({ scope: { item_count: 1 } }), true);
});
