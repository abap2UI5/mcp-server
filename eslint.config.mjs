/*
 * ESLint - the static gate over the code (`npm run lint`, the `lint` job of
 * ci.yml).
 *
 * Small on purpose. The rules are ESLint's recommended set - the ones that
 * find a defect rather than a taste: a name that is not defined, an import
 * or a binding nobody reads, a duplicate key or case, unreachable code -
 * plus eqeqeq, which lib/viewxml.mjs already carries directives for (it is
 * vendored by the VS Code extension, whose lint asks for it). No formatting
 * rules: the layout of this code is not ESLint's to decide.
 *
 * Why it exists: the code was clean without it, and nothing kept it so. The
 * handlers moved out of server.mjs into a dozen modules with their own
 * imports - exactly the kind of change where a missing or a left-over import
 * appears, and `node --test` only finds the missing one when a test happens
 * to run that line.
 */
import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    // lib/vendor is generated from abap2UI5/protocol (scripts/vendor-adaptive-cards.mjs);
    // bench/ is a package of its own with its own gate; the fixtures are data
    ignores: ['node_modules/**', 'lib/vendor/**', 'bench/**', 'test/fixtures/**'],
  },
  js.configs.recommended,
  {
    files: ['**/*.mjs'],
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      /* Node's globals, and the browser's beside them: lib/browser.mjs,
       * lib/a11y.mjs and others hand callbacks to Playwright's evaluate(),
       * which run in the page, and lib/static-site/ and lib/mcp-app-view.mjs
       * are page code as a whole. `sap` and `jQuery` are UI5's, `abap` the
       * transpiled runtime's, `__A2UI5_STATIC__` the static build's define. */
      globals: { ...globals.node, ...globals.browser, sap: 'readonly', jQuery: 'readonly', abap: 'readonly', __A2UI5_STATIC__: 'readonly' },
    },
    rules: {
      eqeqeq: ['error', 'always'],
      // an argument a callback does not read documents its shape; a caught
      // error that is deliberately dropped is written `catch {` here anyway;
      // `const { a, ...rest } = x` is how a key is left out of a copy
      'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }],
      /* Off, each a matter of taste rather than a defect here: a variable
       * initialised before the branches that set it reads better than one
       * left undefined; an Error rethrown as a sentence for the agent is the
       * point of half the catch blocks (the cause would be a stack trace in
       * a tool answer); and the regexes over ABAP and YAML count their
       * blanks on purpose, as the text they match is laid out. */
      'no-useless-assignment': 'off',
      'preserve-caught-error': 'off',
      'no-regex-spaces': 'off',
    },
  },
  {
    // the one CommonJS file: esbuild injects it into the static site's bundle
    files: ['**/*.cjs'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
  },
];
