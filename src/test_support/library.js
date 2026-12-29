import { resolve_menu_actions } from 'obsidian-smart-env/src/utils/menu_actions.js';
import { TemplatesListView } from '../views/templates_list_view.js';
import { create_heading_env } from './heading_inference.js';
import { element } from './template_dom.js';

export async function create_library(t) {
  const fixture = create_heading_env(t, {
    documents: {
      'A.md': '## Why\n\n## Next\n',
      'B.md': '## Why\n\n## Next\n',
      'Templates/Review.md': '## Review\n',
    },
  });
  const { templates, env } = fixture;
  const plugin = env.smart_templates_plugin = env.plugin;
  plugin.manifest = { id: 'smart-templates' };
  plugin.env = env;
  let active_path = 'A.md';
  plugin.app.workspace = { getActiveFile: () => ({ path: active_path }) };
  env.resolve_menu_actions = (...args) => resolve_menu_actions(env, ...args);

  templates.settings.template_folder = 'Templates';
  templates.init();
  const { derived } = await templates.actions.smart_templates_update_index();
  const item = templates.get(derived.visible_keys[0]);

  const container = element();
  const leaf = { containerEl: element(), register: callback => t.after(callback) };
  leaf.containerEl.replaceChildren(element(), container);
  const view = new TemplatesListView(leaf, plugin);
  view.apply_state({ scope_source_key: active_path });
  return { ...fixture, plugin, item, view, container, set_active_path(path) { active_path = path; } };
}
