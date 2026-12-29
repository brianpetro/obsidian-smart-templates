export * from '../../../obsidian-smart-env/test/_obsidian.mjs';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(id, context, next) {
    if (id === 'obsidian') return { shortCircuit: true, url: import.meta.url };
    if (id === 'obsidian-smart-env') id += '/index.js';
    if (id.startsWith('obsidian-smart-env/') || id.startsWith('obsidian-smart-env-pro/')) {
      return next(new URL('../../../' + id, import.meta.url).href, context);
    }
    return next(id, context);
  },
  load(url, context, next) {
    if (!url.endsWith('.md')) return next(url, context);
    const text = readFileSync(new URL(url), 'utf8');
    return { shortCircuit: true, format: 'module', source: 'export default ' + JSON.stringify(text) };
  },
});

export class FuzzySuggestModal {
  scope = { register() {} };
  setInstructions() {}
  updateSuggestions() {}
  open() {}
  onClose() {}
}
