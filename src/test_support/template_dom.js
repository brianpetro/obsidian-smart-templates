import { setImmediate } from 'node:timers/promises';

export const flush = () => setImmediate();

// Tests supply selector targets explicitly. Child controls use the same document.
export function element(doc = new EventTarget()) {
  doc.createElement ??= () => element(doc);
  doc.createDocumentFragment ??= () => element(doc);
  const handlers = new Map();
  const attributes = new Map();
  const classes = new Set();
  return {
    ownerDocument: doc,
    selectors: new Map(),
    children: [],
    dataset: {},
    textContent: '',
    classList: {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      contains: name => classes.has(name),
    },
    setAttribute(key, value) { attributes.set(key, value); },
    getAttribute(key) { return attributes.get(key) ?? null; },
    querySelector(key) { return this.selectors.get(key) ?? null; },
    querySelectorAll(key) { return this.selectors.has(key) ? [this.selectors.get(key)] : []; },
    appendChild(child) { this.children.push(child); return child; },
    replaceChildren(...children) { this.children = children; },
    focus() { doc.activeElement = this; this.focused = true; },
    onWindowMigrated() { return () => {}; },
    addEventListener(name, listener) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(listener);
    },
    removeEventListener(name, listener) { handlers.get(name)?.delete(listener); },
    async dispatch(name, event = {}) {
      for (const listener of handlers.get(name) || []) await listener(event);
    },
  };
}
