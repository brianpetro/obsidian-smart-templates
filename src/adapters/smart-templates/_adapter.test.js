import test from 'node:test';
import assert from 'node:assert/strict';
import { create_env, CandidateFixtureAdapter, fixture_candidate } from '../../test_support/templates.js';

test('P2-01/14/15: candidate is uncommitted; success/failure preserves last-good revision and data', (t) => {
  const { templates } = create_env(t);
  const adapter = new CandidateFixtureAdapter(templates);
  assert.equal(adapter.get_snapshot().status, 'unprepared');
  adapter.fail({}, new Error('offline'));
  assert.equal(adapter.get_snapshot().status, 'unavailable');
  assert.equal(adapter.get_snapshot().revision, 0);
  const candidate = fixture_candidate(adapter, ['candidate:A']);
  assert.deepEqual(Object.keys(templates.items), []);
  assert.deepEqual(adapter.get_snapshot().visible_keys, []);
  adapter.commit(candidate);
  adapter.invalidate();
  assert.equal(adapter.get_snapshot().status, 'stale');
  adapter.fail({}, new Error('later failure'));
  assert.equal(adapter.get_snapshot().status, 'last_good');
  assert.equal(adapter.get_snapshot().revision, 1);
  assert.deepEqual(adapter.get_snapshot().visible_keys, ['candidate:A']);
});

test('P2-03: invalidation performs bookkeeping only and stale candidates cannot commit', (t) => {
  const { templates, writes } = create_env(t);
  const adapter = new CandidateFixtureAdapter(templates);
  const candidate = fixture_candidate(adapter, ['candidate:A']);
  adapter.invalidate({ path: 'note.md' });
  assert.equal(adapter.is_current(candidate), false);
  assert.throws(() => adapter.commit(candidate), { message: /invalidated/ });
  assert.deepEqual(writes, []);
  assert.deepEqual(Object.keys(templates.items), []);
  adapter.unload();
  assert.equal(adapter.is_current(candidate), false);
});
