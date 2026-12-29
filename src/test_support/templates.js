import { SmartBlocks } from 'smart-blocks';
import { smart_env_config } from '../../smart_env.config.js';
import { SmartTemplatesAdapter } from '../adapters/smart-templates/_adapter.js';

// Exercise the real catalog, scoped Actions and AJSON adapter without a vault.
export function create_env(t, { actions, settings, sources = {}, blocks = {}, data_fs } = {}) {
  const files = new Map();
  const writes = [];
  const listeners = new Map();
  const events = [];
  const config = { ...smart_env_config, actions: { ...smart_env_config.actions, ...actions } };
  const env = {
    config, opts: { collections: config.collections, items: {} }, settings: {}, plugin: { app: {} },
    create_env_getter(scope) { scope.env = this; },
    collections: { smart_sources: 'loaded', smart_blocks: 'loaded', smart_templates: 'loaded' },
    smart_sources: { items: sources, sources_re_import_queue: {}, get(key) { return this.items[key]; } },
    data_fs: data_fs || {
      sep: '/',
      async exists(path) { return files.has(path); },
      async mkdir() {},
      async read(path) { return files.get(path); },
      async append(path, text) {
        writes.push([path, text]);
        files.set(path, (files.get(path) || '') + text);
      },
      async write(path, text) {
        writes.push([path, text]);
        files.set(path, text);
      },
    },
    events: {
      on(key, callback) {
        if (!listeners.has(key)) listeners.set(key, new Set());
        const callbacks = listeners.get(key);
        callbacks.add(callback);
        return () => callbacks.delete(callback);
      },
      emit(key, event) {
        events.push([key, event]);
        for (const callback of listeners.get(key) || []) callback(event);
      },
    },
  };
  const smart_blocks = new SmartBlocks(env);
  smart_blocks.items = blocks;
  const opts = config.collections.smart_templates;
  const templates = new opts.class(env, opts);
  Object.assign(templates.settings, settings);
  t.after(() => templates.unload());
  return { env, templates, files, writes, listeners, events };
}

export class CandidateFixtureAdapter extends SmartTemplatesAdapter {
  get key() { return 'candidate_fixture'; }
  get reconcile_mode() { return 'authoritative'; }
  owns_item(item) { return item.data.transient === true && item.data.provider_key === this.key; }
}

export function fixture_candidate(adapter, keys = []) {
  const candidate = adapter.create_candidate();
  candidate.visible_keys = [...keys];
  candidate.records = keys.map(key => ({
    key, data: { content: key, transient: true, provider_key: adapter.key, provenance: { signature: key } },
  }));
  return candidate;
}
