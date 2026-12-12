// ESLint（flat config）：建議規則＋尺寸與複雜度規則。超過門檻一律是 error，`npm run lint` 也不放過任何 warning。
import js from '@eslint/js';
import globals from 'globals';
import sonarjs from 'eslint-plugin-sonarjs';

export default [
  { ignores: ['node_modules/**', 'dist/**', 'art/**', 'docs/**', 'types/**', '.wrangler/**', 'public/assets/**', 'test/e2e/out/**'] },
  js.configs.recommended,
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true, caughtErrors: 'none' }],
      // 尺寸與複雜度：檔案行數、分支數、巢狀層數，全 repo 都管（測試的 helper 一樣會長歪）
      'max-lines': ['error', { max: 600, skipBlankLines: true, skipComments: true }],
      complexity: ['error', 20],
      'max-depth': ['error', 4],
    },
  },
  {
    // 產品程式與建置腳本另外管參數數、單一函式自己的敘述數、callback 巢狀、認知複雜度。
    // 測試的 describe／it 天生就長、callback 深，不套這幾條。外掛只拿認知複雜度這一條。
    files: ['public/js/**/*.js', 'scripts/**/*.mjs'],
    plugins: { sonarjs },
    rules: {
      'max-params': ['error', 7],
      'max-statements': ['error', 50],
      'max-nested-callbacks': ['error', 4],
      'sonarjs/cognitive-complexity': ['error', 25],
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
