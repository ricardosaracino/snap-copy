// @ts-check
const eslint = require('@eslint/js');
const angular = require('angular-eslint');
const tailwind = require('eslint-plugin-better-tailwindcss');
const {defineConfig, globalIgnores} = require('eslint/config');
const tseslint = require('typescript-eslint');

module.exports = defineConfig([
  globalIgnores(['.angular/**', 'coverage/**', 'dist/**', 'out-tsc/**']),
  {
    files: ['**/*.ts', '**/*.html'],
    extends: [tailwind.configs.correctness],
    settings: {
      'better-tailwindcss': {
        cwd: __dirname,
        entryPoint: 'src/tailwind.css',
      },
    },
    rules: {
      // Component SCSS classes are defined outside the Tailwind entry point.
      'better-tailwindcss/no-unknown-classes': 'off',
    },
  },
  {
    files: ['**/*.ts'],
    extends: [
      eslint.configs.recommended,
      tseslint.configs.recommended,
      angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      '@angular-eslint/directive-selector': [
        'error',
        {
          type: 'attribute',
          prefix: 'app',
          style: 'camelCase',
        },
      ],
      '@angular-eslint/component-selector': [
        'error',
        {
          type: 'element',
          prefix: 'app',
          style: 'kebab-case',
        },
      ],
    },
  },
  {
    files: ['**/*.html'],
    extends: [angular.configs.templateRecommended, angular.configs.templateAccessibility],
  },
]);
