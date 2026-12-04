// @ts-check
import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import prettier from 'eslint-config-prettier/flat';

export default tseslint.config(
  {
    // Build output, dependencies, and generated artifacts are never linted.
    ignores: ['.vite/**', 'out/**', 'dist/**', 'node_modules/**', 'coverage/**'],
  },

  js.configs.recommended,
  tseslint.configs.recommended,

  {
    // Main process, preload, tests, and build config files run on Node.
    files: ['src/main/**/*.ts', 'src/preload/**/*.ts', 'tests/**/*.{ts,tsx}', '*.mts', '*.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },

  {
    // Renderer code runs in the browser and may not reach for Node APIs.
    files: ['src/renderer/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat['recommended-latest']],
    languageOptions: {
      globals: globals.browser,
    },
  },

  {
    files: ['**/*.{ts,tsx,mts}'],
    rules: {
      // Unused values are errors, but an underscore prefix marks a deliberate discard.
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      eqeqeq: ['error', 'always'],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },

  // Must stay last: switches off every rule Prettier owns.
  prettier,
);
