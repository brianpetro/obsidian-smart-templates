import { SmartBlock } from 'smart-blocks/smart_block.js';
import { SmartSource } from 'smart-sources/smart_source.js';
import { parse_markdown_blocks } from 'smart-blocks/parsers/markdown.js';
import { create_env } from './templates.js';

export function heading_observation(source_key, rows) {
  const parents = [];
  const headings = rows.map(([level, title, confidence = 1], i) => {
    while (parents.at(-1)?.level >= level) parents.pop();
    const heading = {
      block_key: source_key + '#' + i, level, title, confidence,
      line_start: i + 1, line_end: i + 1, parent_key: parents.at(-1)?.block_key ?? null,
    };
    parents.push(heading);
    return heading;
  });
  return { source_key, headings, issues: [] };
}

export function create_heading_env(t, { documents = {}, BlockClass = SmartBlock, ...opts } = {}) {
  const fixture = create_env(t, opts);
  const { smart_sources: sources, smart_blocks: blocks } = fixture.env;
  const reads = [];
  const content = new Map(Object.entries(documents));
  for (const [key, text] of content) {
    const parsed = parse_markdown_blocks(text).blocks;
    const source = sources.items[key] = {
      key, data: { blocks: parsed }, blocks: [],
      read: SmartSource.prototype.read,
      async use_source_adapter() {
        reads.push(key);
        return content.get(key);
      },
    };
    for (const [suffix, lines] of Object.entries(parsed)) {
      const block = new BlockClass(fixture.env);
      block.data = { key: key + suffix, lines };
      blocks.items[block.key] = block;
      source.blocks.push(block);
    }
  }
  return { ...fixture, reads, blocks, content };
}
