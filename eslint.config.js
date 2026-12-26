import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules', '.data'] },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      // O Fastify aceita rotas e ganchos assíncronos sem await.
      '@typescript-eslint/require-await': 'off',
    },
  },
  {
    // Os testes leem JSON de respostas HTTP; os tipos deles não agregam.
    files: ['tests/**/*.ts'],
    rules: Object.fromEntries(
      [
        'no-explicit-any',
        'no-unsafe-assignment',
        'no-unsafe-call',
        'no-unsafe-member-access',
        'no-unsafe-argument',
        'no-unsafe-return',
      ].map((r) => [`@typescript-eslint/${r}`, 'off']),
    ),
  },
  { files: ['scripts/**/*.mjs', '*.config.js'], languageOptions: { globals: globals.node } },
  { files: ['web/**/*.js'], languageOptions: { globals: { ...globals.browser, L: 'readonly' } } },
  prettier,
);
