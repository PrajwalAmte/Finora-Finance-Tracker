import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const CODE = /^\s*(import .+ from |export |const |let |var |return\b.*;|if \(|for \(|await |<\/?[A-Z]\w*)|[;{}]\s*$|=>\s*[{(]?\s*$/;
const DIVIDER = /^[\s*]*[─━═=#-]{2,}/m;

/** Comments say why. Old code belongs in git, and a file that needs dividers is better split. */
const noStaleComments = {
  create: context => ({
    Program() {
      for (const comment of context.sourceCode.getAllComments()) {
        if (comment.type === 'Line' && CODE.test(comment.value)) context.report({ loc: comment.loc, message: 'Commented-out code. Delete it; git remembers.' });
        if (DIVIDER.test(comment.value)) context.report({ loc: comment.loc, message: 'Divider comment. Delete it.' });
      }
    },
  }),
};

export default tseslint.config(
  { ignores: ['dist', 'tools/out', 'test-results', 'playwright-report'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      globals: globals.browser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { 'react-hooks': reactHooks, finora: { rules: { 'no-stale-comments': noStaleComments } } },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'finora/no-stale-comments': 'error',
      'no-warning-comments': 'error',
      'no-console': 'error',
      eqeqeq: 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { attributes: false } }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['**/*.test.ts'],
    rules: {
      '@typescript-eslint/require-await': 'off',
      '@typescript-eslint/no-base-to-string': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
    },
  },
  // These run in a terminal.
  { files: ['tools/**/*.ts'], rules: { 'no-console': 'off' } },
);
