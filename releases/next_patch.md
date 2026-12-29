Refactor onload method to register ribbon actions before initializing (resolved: preserve ribbon icon ordering)


Add comprehensive test suites for request integrity, UX, workflow, and template picker

- Introduced `request_integrity.test.mjs` to validate template actions and error handling.
- Created `request_ux.test.mjs` to ensure UI components behave correctly under various scenarios.
- Developed `request_workflow.test.mjs` to test the interaction of templates and context in workflows.
- Implemented `template_picker.test.mjs` to verify the functionality of the template picker and its integration with the UI.
