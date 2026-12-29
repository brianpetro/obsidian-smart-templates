import { create_env } from './templates.js';

export const deferred = () => Promise.withResolvers();

export function create_base_env(t, opts = {}) {
  const fixture = create_env(t, {
    ...opts,
    settings: { template_base: 'Templates/Catalog.base', ...opts.settings },
  });
  const { env } = fixture;
  fixture.templates.init();
  const reads = [];
  const imports = [];

  function add_source(key, blocks = []) {
    const source = { key, data: { blocks: {} }, blocks };
    env.smart_sources.items[key] = source;
    for (const block of blocks) {
      source.data.blocks[block.key.slice(key.length)] = block.lines;
      env.smart_blocks.items[block.key] = block;
    }
    return source;
  }

  function add_base(key = 'Templates/Catalog.base', views = ['Templates'], query = () => []) {
    const source = add_source(key, views.map((view_name, i) => ({
      key: key + '#' + view_name,
      data: { view_name },
      lines: [i, i],
      async read(params) {
        reads.push({ key, view_name, params });
        return query(params);
      },
    })));
    source.data.last_import = { at: 1 };
    source.import = async () => {
      imports.push(key);
      source.data.last_import = { at: source.data.last_import.at + 1 };
    };
    return source;
  }

  return { ...fixture, add_source, add_base, reads, imports };
}
