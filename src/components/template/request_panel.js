import styles from './request_panel.css';
import { escape_html } from 'smart-utils/escape_html.js';
import { attach_template_disposer } from '../../utils/template_component.js';
import {
  format_selected_templates_label,
  format_selected_templates_meta,
} from '../../utils/selected_templates.js';

const REQUEST_PANEL_CLASS = 'st-template-request-panel';

/** Display selected inputs only. Do not hydrate rules, read sources or invent provenance. */
export function get_context_summary(ctx) {
  return Object.entries(ctx?.data?.context_items || {})
    .filter(([, data]) => !data.exclude)
    .sort(([, left], [, right]) => (left.at || 0) - (right.at || 0))
    .map(([key, data]) => {
      const text = data.kind === 'text' || key.startsWith('selection:') || key.startsWith('inline:');
      const label = text ? 'Selected text' : data.named_context ? `Named context: ${data.name || key}`
        : data.folder ? `Folder: ${data.source_path || key}` : data.title || data.name || key;
      return { label, excerpt: text && typeof data.content === 'string'
        ? data.content.replace(/\s+/g, ' ').slice(0, 160) : '' };
    });
}

function context_html(ctx) {
  const items = get_context_summary(ctx);
  if (!items.length) return '<p>No context selected. Add context to ground this request.</p>';
  return `<ul>${items.slice(0, 4).map(({ label, excerpt }) => `<li>${escape_html(label)}${excerpt ? `<span>${escape_html(excerpt)}</span>` : ''}</li>`).join('')}</ul>`
    + (items.length > 4 ? `<p>${items.length - 4} more selected inputs. Review context to inspect them.</p>` : '')
    + '<small>Selected inputs. Review context to inspect expanded content and exclusions.</small>';
}

/** Selected identities stay ordered and individually removable, including missing ones. */
function selected_templates_html(selected_keys, selected_templates) {
  if (!selected_keys.length) return '<p class="st-template-request-panel__template-name">No template selected</p>';
  const items = new Map(selected_templates.map((item) => [item.key, item]));
  return `<ol class="st-template-request-panel__selected-templates">${selected_keys.map((key) => {
    const item = items.get(key);
    const name = item ? format_selected_templates_label([item]) : `Unavailable: ${key}`;
    const meta = item ? item.data?.source_key || format_selected_templates_meta([item])
      : 'Restore this template, or remove it to continue with the others.';
    return `<li class="st-template-request-panel__selected-template${item ? '' : ' is-unavailable'}">
      <div><span class="st-template-request-panel__template-name">${escape_html(name)}</span>
        <span class="st-template-request-panel__template-meta">${escape_html(meta)}</span></div>
      <button type="button" data-template-action="remove-template" data-template-key="${escape_html(key)}" aria-label="${escape_html(`Remove template: ${name}`)}">Remove</button>
    </li>`;
  }).join('')}</ol>`;
}

/** The request's inputs stay visible; catalog maintenance belongs in the library. */
export function build_html(modal) {
  const selected_templates = modal.get_selected_templates?.() || [];
  const has_templates = selected_templates.length > 0;
  // Missing selections are still request inputs. Keep them visible and clearable
  // so preview/copy can report the exact invalid identity instead of hiding it.
  const selected_keys = modal.get_selected_template_keys?.() || selected_templates.map((item) => item.key);
  const has_selection = selected_keys.length > 0;
  const user_message = typeof modal.request_state?.user_message === 'string' ? modal.request_state.user_message : '';
  const primary_label = modal.get_primary_action_label?.() || 'Copy prompt';
  return `<div class="${REQUEST_PANEL_CLASS}">
    <header class="st-template-request-panel__header">
      <div class="st-template-request-panel__heading-row"><h2 class="st-template-request-panel__title">Template request</h2>
        <button type="button" data-template-action="close-request" aria-label="Close template request" title="Close (Esc)">Close</button></div>
      <p>Combine your context and a reusable structure. Copy the request to your AI app.</p>
    </header>
    <section class="st-template-request-panel__context" aria-label="Request context">
      <div class="st-template-request-panel__section-heading"><strong>Context</strong>
        <div class="st-template-request-panel__template-actions">
          <button type="button" data-template-action="review-context">Review context</button>
          <button type="button" data-template-action="open-context" aria-expanded="${Boolean(modal.picker_open && !modal.is_template_suggest_mode)}">Add context</button>
        </div>
      </div>
      <div class="st-template-request-panel__context-summary">${context_html(modal.smart_context)}</div>
      <div data-template-picker-slot="context"></div>
    </section>
    <section class="st-template-request-panel__template" aria-label="Selected structure">
      <div class="st-template-request-panel__section-heading"><strong>Templates${has_selection ? ` <span class="st-template-request-panel__count">${selected_keys.length} selected</span>` : ''}</strong>
        <div class="st-template-request-panel__template-actions">
          <button type="button" data-template-action="select-template" aria-expanded="${Boolean(modal.picker_open && modal.is_template_suggest_mode)}">${has_selection ? 'Add templates' : 'Choose templates'}</button>
          ${has_selection ? '<button type="button" data-template-action="clear-template">Clear all</button>' : ''}
        </div>
      </div>
      ${selected_templates_html(selected_keys, selected_templates)}
      <p class="st-template-request-panel__template-help">${has_selection ? 'Included in the order shown.' : 'Choose a built-in template or a Markdown template from your vault.'}</p>
      <p class="st-template-request-panel__availability" role="status" hidden></p>
      <div data-template-picker-slot="template"></div>
      ${has_templates ? `<details class="st-template-request-panel__structure" ${modal.structure_open ? 'open' : ''}>
        <summary>Inspect structure</summary><div class="st-template-request-panel__structure-content"></div>
      </details>` : ''}
    </section>
    <label class="st-template-request-panel__row"><span><strong>Instructions</strong> <span class="st-template-request-panel__optional">Optional</span></span>
      <textarea class="st-template-request-panel__textarea" rows="3" placeholder="What should this request accomplish? For example: compare the options and recommend a next step.">${escape_html(user_message)}</textarea>
    </label>
    <div class="st-template-request-panel__preview-slot"></div>
    <footer class="st-template-request-panel__footer">
      <p class="st-template-request-panel__feedback" role="alert">${escape_html(modal.request_feedback || '')}</p>
      <p class="st-template-request-panel__copy-status" role="status" aria-live="polite" aria-atomic="true"></p>
      <div class="st-template-request-panel__actions">
        <p class="st-template-request-panel__hint">${has_selection ? 'Copy to clipboard, then paste into your AI app.' : 'Choose a template to enable preview and copy.'}</p>
        <button type="button" data-template-action="preview-request" ${has_selection ? '' : 'disabled'}>Preview request</button>
        <button type="button" class="st-template-request-panel__action-btn mod-cta" data-template-action="run-primary" ${has_selection ? '' : 'disabled'} aria-keyshortcuts="Control+Enter Meta+Enter" title="Copy prompt (Ctrl/Cmd+Enter)">${escape_html(primary_label)}</button>
      </div>
    </footer>
  </div>`;
}

export async function render(modal, params = {}) {
  this.apply_style_sheet(styles);
  const container = this.create_doc_fragment(build_html(modal)).firstElementChild;
  post_process.call(this, modal, container, params);
  if (params.signal?.aborted) return container;
  const preview = await modal.env.smart_components.render_component('template_request_preview', modal, params);
  if (preview) container.querySelector('.st-template-request-panel__preview-slot').appendChild(preview);
  return container;
}

/** Controls invoke the same modal/Context/action owners; no new request lifetime. */
export function post_process(modal, container, params = {}) {
  let disposed = false;
  let structure_controller = null;
  const textarea = container.querySelector('.st-template-request-panel__textarea');
  const summary = container.querySelector('.st-template-request-panel__context-summary');
  const structure = container.querySelector('.st-template-request-panel__structure');
  const availability = container.querySelector('.st-template-request-panel__availability');
  const refresh_controls = () => {
    if (disposed) return;
    const primary = container.querySelector('[data-template-action="run-primary"]');
    const preview = container.querySelector('[data-template-action="preview-request"]');
    const status = container.querySelector('.st-template-request-panel__copy-status');
    const has_selection = Boolean(modal.get_selected_template_keys?.().length || modal.get_selected_templates?.().length);
    if (primary) {
      primary.disabled = !has_selection || Boolean(modal.copy_pending);
      primary.textContent = modal.copy_pending ? 'Copying...' : modal.copy_status === 'copied' ? 'Copied' : modal.get_primary_action_label?.() || 'Copy prompt';
      primary.setAttribute('aria-busy', String(Boolean(modal.copy_pending)));
    }
    if (preview) {
      preview.disabled = !has_selection || Boolean(modal.copy_pending) || modal.preview_status === 'loading';
      preview.textContent = modal.preview_status === 'loading' ? 'Building preview...' : 'Preview request';
    }
    if (status) status.textContent = modal.copy_pending ? 'Building and copying your request...'
      : modal.copy_status === 'copied' ? 'Copied. Paste it into your AI app.'
        : modal.copy_status === 'changed' ? 'Copied the earlier request. Inputs changed; copy again for the latest version.' : '';
    const hint = container.querySelector('.st-template-request-panel__hint');
    if (hint) hint.hidden = Boolean(status?.textContent);
  };
  const refresh_context = () => {
    if (disposed || !summary) return;
    // All authored values are escaped by context_html; no Markdown/HTML execution.
    const fragment = this.create_doc_fragment(context_html(modal.smart_context));
    summary.replaceChildren(fragment);
  };
  const refresh_availability = () => {
    if (disposed || !availability) return;
    const templates = modal.env.smart_templates;
    const keys = modal.get_selected_template_keys?.() || [];
    const visible = new Set(templates?.get_visible_templates?.(modal.params).map((item) => item.key) || []);
    const missing = keys.filter((key) => !visible.has(key));
    const state = templates?.get_discovery_state(modal.params);
    availability.textContent = missing.length ? `Selected template unavailable: ${missing.join(', ')}. Restore it, or clear the selection and choose another template.`
      : state?.adapter_key === 'bases' && ['last_good', 'unavailable', 'stale'].includes(state.status)
        ? 'Template choices may be outdated or unavailable. Check Base results in the Templates library.' : '';
    availability.hidden = !availability.textContent;
  };
  const inspect = async () => {
    if (disposed) return;
    modal.structure_open = structure.open;
    structure_controller?.abort();
    const target = structure.querySelector('.st-template-request-panel__structure-content');
    target.replaceChildren();
    if (!structure.open || disposed) return;
    const controller = new AbortController(); structure_controller = controller;
    try {
      for (const item of modal.get_selected_templates()) {
        const details = await modal.env.smart_components.render_component('template_details', item, {
          signal: controller.signal, inspection_only: true,
        });
        if (disposed || controller.signal.aborted) return;
        if (details) target.appendChild(details);
      }
    } catch (error) {
      if (!disposed && !controller.signal.aborted) target.textContent = `Unable to inspect structure: ${error.message}`;
    }
  };
  structure?.addEventListener('toggle', inspect);
  const clear_feedback = () => {
    modal.request_feedback = '';
    const feedback = container.querySelector('.st-template-request-panel__feedback');
    if (feedback) feedback.textContent = '';
  };
  const on_click = async (event) => {
    const button = event.target.closest('[data-template-action]');
    if (!button || button.disabled || modal.closed || disposed) return;
    event.preventDefault(); event.stopPropagation();
    const action = button.getAttribute('data-template-action');
    if (action === 'run-primary' || action === 'preview-request') clear_feedback();
    try {
      if (action === 'close-request') modal.close();
      else if (action === 'review-context') {
        modal.finish_picker?.();
        modal.smart_context.emit_event('context_selector:open');
      } else if (action === 'open-context') modal.open_context_suggest?.();
      else if (action === 'select-template') modal.open_template_suggest?.();
      else if (action === 'clear-template') {
        modal.request_focus_action = 'select-template';
        modal.clear_selected_template?.();
      }
      else if (action === 'remove-template') {
        const key = button.getAttribute('data-template-key');
        const keys = modal.get_selected_template_keys();
        const index = keys.indexOf(key);
        // Restore keyboard focus to the next remaining control after the redraw.
        modal.request_focus_key = keys[index + 1] || keys[index - 1] || null;
        modal.request_focus_action = modal.request_focus_key ? 'remove-template' : 'select-template';
        modal.remove_selected_template_key?.(key);
      } else if (action === 'preview-request') {
        await modal.build_request_preview();
        const preview = container.querySelector('.st-template-request-preview');
        preview?.scrollIntoView({ block: 'nearest' });
        preview?.querySelector(modal.preview_status === 'error' ? '[role="status"]' : 'pre')?.focus({ preventScroll: true });
      }
      else if (action === 'run-primary') {
        button.disabled = true;
        await modal.run_primary_action?.();
      }
    } catch (error) { if (!disposed) modal.handle_primary_action_error(error); }
    finally {
      if (!disposed) {
        button.disabled = false;
        refresh_controls();
      }
    }
  };
  const on_keydown = async (event) => {
    // The nested native picker owns its own keys and selection/copy shortcuts.
    if (modal.picker_el?.contains(event.target)) return;
    // Request fields/buttons are not fuzzy-picker operands.
    event.stopPropagation();
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
    event.preventDefault();
    if (modal.request_shortcut_event === event) return;
    modal.request_shortcut_event = event;
    clear_feedback();
    try { await modal.run_primary_action?.(); }
    catch (error) { if (!disposed) modal.handle_primary_action_error(error); }
  };
  const on_input = (event) => modal.set_user_message(event.target.value);
  container.addEventListener('click', on_click);
  container.addEventListener('keydown', on_keydown);
  textarea?.addEventListener('input', on_input);
  modal.context_summary_refresh = refresh_context;
  modal.request_controls_refresh = refresh_controls;
  const unsubscribe = modal.env.events?.on('templates:index_changed', () => {
    refresh_availability();
    // Reconcile display after deletion/restoration without losing request state.
    modal.refresh_request_panel?.();
  });
  refresh_availability();
  refresh_controls();
  if (this?.attach_disposer) attach_template_disposer(this, container, () => {
    disposed = true; structure_controller?.abort(); unsubscribe?.();
    if (modal.context_summary_refresh === refresh_context) modal.context_summary_refresh = null;
    if (modal.request_controls_refresh === refresh_controls) modal.request_controls_refresh = null;
    structure?.removeEventListener('toggle', inspect);
    container.removeEventListener('click', on_click);
    container.removeEventListener('keydown', on_keydown);
    textarea?.removeEventListener('input', on_input);
  }, params.signal);
  return container;
}

export const version = '2.0.0';
render.version = 2.0;
