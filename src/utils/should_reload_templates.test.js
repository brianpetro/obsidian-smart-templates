import test from 'node:test';
import assert from 'node:assert/strict';
import { should_reload_templates } from './should_reload_templates.js';

test('returns false when matcher is unavailable', () => {
	const smart_templates = {
		get_template_matcher: () => null,
	};
	const result = should_reload_templates(smart_templates, {
		smart_sources: {get: () => null},
		payload: {path: 'Templates/Example.md'},
	});
	assert.equal(result, false);
});

test('returns true when smart_sources item matches', () => {
	const smart_templates = {
		get_template_matcher: () => (source_item) => source_item?.key?.endsWith('Template.md'),
	};
	const smart_sources = {
		get: (key) => ({key}),
	};
	const result = should_reload_templates(smart_templates, {
		smart_sources,
		payload: {path: 'Templates/ExampleTemplate.md'},
	});
	assert.equal(result, true);
});

test('returns true when deleted path matches via fallback', () => {
	const smart_templates = {
		get_template_matcher: () => (source_item) => source_item?.key?.includes('/Templates/'),
	};
	const smart_sources = {
		get: () => null,
	};
	const result = should_reload_templates(smart_templates, {
		smart_sources,
		payload: {path: 'Notes/Templates/Old.md'},
	});
	assert.equal(result, true);
});

test('returns true when renamed old_path matches', () => {
	const smart_templates = {
		get_template_matcher: () => (source_item) => source_item?.key?.includes('Templates/'),
	};
	const smart_sources = {
		get: () => null,
	};
	const result = should_reload_templates(smart_templates, {
		smart_sources,
		payload: {old_path: 'Templates/Legacy.md'},
	});
	assert.equal(result, true);
});

test('returns false when no path data is provided', () => {
	const smart_templates = {
		get_template_matcher: () => () => false,
	};
	const result = should_reload_templates(smart_templates, {
		smart_sources: {get: () => null},
		payload: {},
	});
	assert.equal(result, false);
});

test('returns false for partial folder-prefix matches that do not actually match template folders', () => {
	const smart_templates = {
		get_template_matcher: () => (source_item) => {
			const key = source_item?.key || '';
			return key === 'Templates' || key.startsWith('Templates/');
		},
	};
	const smart_sources = {
		get: (key) => ({key}),
	};
	const result = should_reload_templates(smart_templates, {
		smart_sources,
		payload: {path: 'Templates-Archive/Legacy.md'},
	});
	assert.equal(result, false);
});
