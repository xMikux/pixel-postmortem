// ESLint（flat config）：建議規則＋尺寸規則。尺寸（行數、複雜度）只警告，抓得到「太大」但不擋。
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'dist/**', 'art/**', 'docs/**', 'types/**', '.wrangler/**', 'public/assets/**', 'test/e2e/out/**'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true, caughtErrors: 'none' }],
      'max-lines': ['warn', { max: 600, skipBlankLines: true, skipComments: true }],
      complexity: ['warn', 20],
    },
  },
  {
    // 功能模組裡寫死的全形括號、引號、頓號：英文路徑會出現全形標點。字要放 i18n（console 與錯誤訊息除外）。
    files: ['public/js/game/features/**/*.js'],
    rules: {
      'no-restricted-syntax': ['error',
        {
          selector: 'Literal[raw=/^[\'"].*[（）「」、]/]:not(CallExpression[callee.object.name=\'console\'] > Literal, NewExpression[callee.name=/Error$/] > Literal)',
          message: '字串裡不要寫死全形括號、引號、頓號：放進 i18n（英文要用半形）。',
        },
        {
          selector: 'TemplateElement[value.raw=/[（）「」、]/]:not(CallExpression[callee.object.name=\'console\'] TemplateElement, NewExpression[callee.name=/Error$/] TemplateElement)',
          message: '樣板字串裡不要寫死全形括號、引號、頓號：放進 i18n（英文要用半形）。',
        },
      ],
    },
  },
  { files: ['public/**/*.js'], languageOptions: { globals: { ...globals.browser } } },
  { files: ['test/**/*.js', 'scripts/**/*.mjs', 'vitest.config.js', 'eslint.config.js'], languageOptions: { globals: { ...globals.node } } },
  { files: ['test/**/*.js'], languageOptions: { globals: { ...globals.browser } } },
];
