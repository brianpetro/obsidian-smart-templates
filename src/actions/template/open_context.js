/**
 * Open the shared Smart Templates context modal.
 *
 * @this {object} Smart Environment scope
 * @param {object} [params={}]
 * @param {object} [params.plugin]
 * @returns {Promise<object>|object|boolean}
 */
export function template_open_context(params = {}) {
  const plugin = params.plugin || this?.smart_templates_plugin;
  if (typeof plugin?.open_template_context_modal !== 'function') return false;

  const { plugin: _plugin, ...request_params } = params;
  return plugin.open_template_context_modal(request_params);
}

export const display_name = 'Open template context';

// Capture the editor before a first invocation waits for the environment.
function get_context_params({ plugin, checking }) {
  if (checking || !plugin.get_default_context_items) return { plugin };
  return {
    plugin,
    context_items: plugin.get_default_context_items(),
    scope_source_key: plugin.get_active_file()?.path ?? null,
  };
}

export const commands = {
  'open-template-context': {
    name: 'Open template context',
    icon: 'file-plus',

    register_when({ plugin }) {
      return plugin.manifest.id === 'smart-templates';
    },

    params: get_context_params,

    get_scope({ env }) {
      return env;
    },

    when({ scope }) {
      return Boolean(scope.smart_templates && scope.smart_contexts);
    },
  },
};

export const ribbon_icons = {
  open_template_context: {
    icon_name: 'file-plus',
    description: 'Smart Templates: Open template context',

    register_when({ plugin }) {
      return plugin.manifest.id === 'smart-templates';
    },

    params: get_context_params,

    get_scope({ env }) {
      return env;
    },
  },
};


// A physical item menu may compose this Environment-scoped request placement
// with template:action_menu. The selected item never becomes this action's scope.
export const menus = {
  'obsidian:file-menu': {
    title: display_name,
    icon: 'file-plus',
    event_source: 'smart_templates.file_menu',
    params({ plugin, native }) {
      return { plugin, source_key: native.file?.path, ignore_selection: true };
    },
    when({ native }) {
      return native.file?.extension === 'md' || native.file?.extension === 'txt';
    },
    on_error(error, { env }) {
      env.events.emit('templates:open_failed', {
        level: 'error',
        message: 'Unable to open template context.',
        details: error.message,
      });
    },
  },
  'templates:request_menu': {
    title: 'Use template', icon: 'file-plus', order: 10,
    when({ scope, params }) {
      return Boolean(scope.smart_templates && scope.smart_contexts && params.selected_template_keys?.length);
    },
  },
};
