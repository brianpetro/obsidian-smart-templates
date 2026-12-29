import { CollectionItem } from 'smart-collections';
import { clean_frontmatter } from '../utils/clean_frontmatter.js';
import { parse_frontmatter } from 'smart-sources/utils/parse_frontmatter.js';

const TEMPLATE_ONLY_FRONTMATTER_KEYS = Object.freeze([
  'smart template',
]);

/**
 * @class SmartTemplate
 * @extends CollectionItem
 */
export class SmartTemplate extends CollectionItem {
  static get defaults() {
    return {
      data: {
        source_key: null,
      },
    };
  }

  get_key() {
    return this.data.key || this.data.source_key || super.get_key();
  }

  get source() {
    if (!this.data.source_key) return null;
    return this.data.source_key.includes('#')
      ? this.env.smart_blocks.get(this.data.source_key)
      : this.env.smart_sources.get(this.data.source_key)
    ;
  }

  /** Preserve permissive reads by default; request assembly opts into errors. */
  async read(params = {}) {
    if (this.data.content) return this.data.content;
    return await this.source?.read(params) || null;
  }

  async get_template(params = {}) {
    if (params.throw_on_error && this.source?.deleted) {
      throw new Error(`Template source is deleted: ${this.data.source_key}`);
    }
    if (!this.source && !this.data.content) {
      console.warn(`SmartTemplate: Source item not found for key: ${this.data.source_key}`);
      return null;
    }

    let content;
    try {
      content = await this.read(params);
    } catch (error) {
      if (params.throw_on_error) throw error;
      console.warn(`SmartTemplate: Error reading template source item: ${this.data.source_key}`, error);
      return null;
    }

    if (!content) return null;

    content = clean_frontmatter(content, TEMPLATE_ONLY_FRONTMATTER_KEYS);
    return content.trim();
  }

  get metadata() {
    if (this.source) return this.source.metadata;
    if (typeof this.data.content !== 'string') return {};
    const { frontmatter } = parse_frontmatter(this.data.content);
    return frontmatter || {};
  }
}
