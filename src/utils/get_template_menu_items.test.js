import test from 'node:test';
import assert from 'node:assert/strict';
import { get_template_menu_items } from './get_template_menu_items.js';

test('get_template_menu_items returns normalized sorted items and drops invalid entries', () => {
  const templates = [
    { key: 'z-last' },
    { data: { key: 'b-mid' } },
    { data: { source_key: 'a-first' } },
    null,
  ];

  const result = get_template_menu_items(templates);

  assert.deepEqual(result.map((item) => item.label), ['a-first', 'b-mid', 'z-last']);
  assert.equal(result.length, 3);
});

test('get_template_menu_items deduplicates labels by keeping first seen item', () => {
  const first = { key: 'alpha', id: 1 };
  const second = { data: { key: 'alpha' }, id: 2 };

  const result = get_template_menu_items([second, first]);

  assert.equal(result.length, 1);
  assert.equal(result[0].template_item, second);
});

test('get_template_menu_items deduplicates labels case-insensitively', () => {
  const first = { key: 'Alpha Prompt', id: 1 };
  const second = { data: { key: 'alpha prompt' }, id: 2 };

  const result = get_template_menu_items([first, second]);

  assert.equal(result.length, 1);
  assert.equal(result[0].label, 'Alpha Prompt');
  assert.equal(result[0].template_item, first);
});

test('get_template_menu_items normalizes spaces and falls back to template title', () => {
  const result = get_template_menu_items([
    { data: { source_key: '   a   spaced   key   ' } },
    { metadata: { title: 'Beta title' } },
  ]);

  assert.deepEqual(result.map((item) => item.label), ['a spaced key', 'Beta title']);
});
