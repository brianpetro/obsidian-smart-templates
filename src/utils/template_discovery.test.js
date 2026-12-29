import test from 'node:test';
import assert from 'node:assert/strict';
import {
  build_template_matcher, parse_template_folders, resolve_template_folders,
  parse_template_headings, filter_blocks_by_headings,
  collect_template_folder_candidates, collect_block_heading_candidates,
} from './template_discovery.js';

test('P2: folder normalization preserves path boundaries and native fallback', () => {
  assert.deepEqual(parse_template_folders({ template_folder: 'B/, A, B' }), ['A', 'B']);
  assert.deepEqual(resolve_template_folders({}, 'Native/'), ['Native']);
  assert.deepEqual(resolve_template_folders({ template_folder: 'Custom' }, 'Native'), ['Custom']);
});

test('P2: legacy folder matcher excludes partial-prefix sibling folders', () => {
  const match = build_template_matcher({ template_folders: ['Templates'] });
  assert.equal(match({ key: 'Templates/A.md' }), true);
  assert.equal(match({ key: 'Templates-Archive/A.md' }), false);
});

test('P2: existing filename and frontmatter matching are preserved', () => {
  const match = build_template_matcher({ template_name: 'Form' });
  assert.equal(match({ key: 'Folder/Form.md' }), true);
  assert.equal(match({ key: 'Other.md', metadata: { 'smart template': true } }), true);
  assert.equal(match({ key: 'Other.md' }), false);
});

test('P2: heading selection retains exact terminal headings and deduplicated config', () => {
  const headings = parse_template_headings({ template_headings: ' Form, Summary, Form ' });
  assert.deepEqual(headings, ['Form', 'Summary']);
  const blocks = ['A.md#Parent#Form', 'A.md#Summary', 'A.md#Format'].map((key) => ({ key }));
  assert.deepEqual(filter_blocks_by_headings(blocks, headings), blocks.slice(0, 2));
});

test('P2: folder and heading chooser candidates remain stable sorted lists', () => {
  assert.deepEqual(collect_template_folder_candidates([{ key: 'B/A.md' }, { key: 'A/B.md' }]), ['A', 'B']);
  assert.deepEqual(collect_block_heading_candidates([{ key: 'A.md#Z' }, { key: 'B.md#A' }]), ['A', 'Z']);
});

test('P2: an empty matcher has no implicit all-vault fallback', () => {
  assert.equal(build_template_matcher()({ key: 'A.md' }), false);
  assert.deepEqual(filter_blocks_by_headings([{ key: 'A.md#Form' }], []), []);
});
