import { defineConfig } from 'vitest/config';

// test/unit：程式的規則與行為（不開瀏覽器）；test/content：內容、schema、i18n、manifest 的檢查。
// test/e2e 是瀏覽器走查，用 `npm run e2e` 跑，不在這裡。
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/unit/**/*.test.js', 'test/content/**/*.test.js'],
  },
});
