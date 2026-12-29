# Request integrity: complete selections or an explicit failure

## Contract

Every selected template must contribute readable, non-empty structure. A request must not quietly degrade into instructions/context plus only the templates that happened to read successfully. An empty template, a missing source, a failed source/block read, or a selected catalog item removed/replaced during assembly rejects the request with the affected key.

Preview and copy use the same configured `template_build_prompt` action. Copy still rebuilds the request independently; preview is not an approval lock or a cached output to reuse. Assembly failure happens before the clipboard helper or Templates success events. Repairing the file or changing the selection allows a normal retry.

## Implementation boundary

`SmartTemplate.read(params)` forwards reader options. `get_template(params)` forwards those options and propagates source errors only when `throw_on_error` is requested. It also rejects a deleted source in that strict path. Default raw reads retain their previous string/null and block-compatibility behavior.

`get_merged_template_text(items, { strict: true })` asks each selected template for strict reads and rejects empty or unavailable results. Without `strict`, its existing permissive behavior is retained. No content-string heuristics are used: legitimate Markdown containing “BLOCK NOT FOUND” remains valid text.

`template_build_prompt` resolves the full selection before reading, checks that the same items still occupy their catalog keys after context reading and after template reading, and uses the strict merge. It preserves selection order, deduplication, frontmatter cleanup, instructions and `{{vault_tags}}` expansion.

`TemplateContextModal` validates the complete selection before selecting a preview/copy action owner. A missing-only selection can no longer bypass strict validation through a permissive display helper. The request panel keeps missing identities visible and clearable and refreshes its display after catalog deletion/restoration, using the existing state-preserving panel lifecycle.

This is not a transactional snapshot of the vault. It does not lock source files, detect every concurrent content edit, or change the Smart Context read contract. The guarantee concerns complete selected template reads and selected catalog identity across the action's await boundaries.

No shared `jsbrains` code, source importer, collection persistence, discovery adapter, action registration, generation path, or version is changed.

## Tests

From the Core package with its local workspace dependencies available:

```sh
npm run test:request-integrity
```

The first 15 of the 24 Node tests use actual `Collection`, `SmartTemplate`, action proxies, and shared Source/Block reader methods. Environment/source I/O and clipboard access are fixtures. They cover blank/control-only templates, missing sources/blocks, read failures and causes, deletion/replacement during awaits, complete ordered requests, default compatibility, and exact configured-builder copy behavior. Nine additional tests exercise the real modal methods and request-panel HTML for missing/deleted selections, error identity, Clear, same-modal recovery, and unchanged valid dispatch. Their native parent and stylesheet imports are test fixtures; they do not stand in for desktop acceptance.

From the combined workspace, after a normal Core build:

```sh
node tools/obsidian/cli.mjs start \
  --app /absolute/path/Obsidian-1.13.7.AppImage \
  --profile tools/obsidian/profiles/templates-workflow.mjs \
  --session /absolute/path/new-test-session

node tools/obsidian/cli.mjs run \
  --session /absolute/path/new-test-session \
  --task tools/obsidian/tasks/templates-workflow.mjs
```

Use `--no-sandbox` only for a root container, as documented by the shared tool. The workflow task resets its synthetic Empty and Repair templates, opens through the real command, reuses an unchanged vault template with different context, adds evidence through the picker, checks clipboard preservation for empty and removed selections, repairs actual files, retries in the same modal, and verifies a full-app restart. Relative context timestamps may advance between preview and copy, so it validates structure and evidence rather than requiring identical timestamps. Captures are evidence; task assertions establish the result.

## Validation limits of this uploaded snapshot

The regular `npm run build` could not run in the development environment because esbuild was absent and the npm registry was unreachable. The upload also omits the `src/test_support` modules imported by many existing AVA tests. No full-source build or full AVA-suite pass is claimed.

For a bounded desktop check, `tools/obsidian/validation/build-templates-delta.mjs` replaces exactly the five edited source regions in the supplied unminified distribution, using the existing bundled import aliases. It hash-checks that exact baseline and records source/output hashes. This is an **offline validation artifact, not a replacement build system or release artifact**. It does not prove full dependency/config/bundler equivalence. Rebuild normally before shipping.

The initial supplied baseline fails the native empty-template regression. The earlier three-module validation artifact passes empty-template repair but fails the new missing-only selection replay: a panel redraw hides Clear and disables preview/copy. The five-module artifact passes the full workflow, including both repair paths and restart, twice. A separate cold-start control with the untouched baseline also fails native `plugin:reload` with an undefined `app` access. That pre-existing reload issue is not fixed by this request-integrity change.
