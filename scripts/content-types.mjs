// 用 public/content/schema/ 的 JSON Schema 產生 types/content.d.ts（Task RF5）。
//   node scripts/content-types.mjs          重新產生
//   node scripts/content-types.mjs --check  只比對，不一樣就以結束碼 1 結束（test/content/schema.test.js 也會比對）
// 產生的檔只有內容檔「寫在 JSON 裡」的欄位；執行中才加上去的欄位、合併後的 Content 寫在 types/content-runtime.d.ts。
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from 'json-schema-to-typescript';

export const CONTENT_DIR = new URL('../public/content/', import.meta.url);
export const SCHEMA_DIR = new URL('schema/', CONTENT_DIR);
export const TYPES_FILE = new URL('../types/content.d.ts', import.meta.url);

const BANNER = `// 這個檔是產生的，不要手改：改 public/content/schema/ 的 JSON Schema，再跑 \`node scripts/content-types.mjs\`。
// 內容檔（public/content/）寫在 JSON 裡的欄位。執行中才加上去的欄位、合併之後的 Content 在 types/content-runtime.d.ts。
// 只給 tsc 看（\`npm run check\`），不會部署。`;

const isObject = (/** @type {unknown} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * 把 schema 資料夾打包成一份沒有外部 $ref 的 schema，再交給 json-schema-to-typescript。
 * 直接讓它解外部 $ref 的話，同一個 Vec 被不同檔引用會變成 Vec1、Vec2…，`$ref` 旁邊寫了說明也會多生一個型別。
 * - 有 `title` 的定義（Scene、SceneObject、Vec…）放進 `definitions`，`$ref` 改成本地的 `#/definitions/<title>`，只宣告一次。
 * - 沒有 `title` 的（例如 `scene/devroom.schema.json` 的 `exhibit`：一個字串）直接展開在用到的地方，說明也跟著搬過去。
 * - `$ref` 旁邊的說明：展開的會留著；指向有 title 的定義時拿掉（型別的說明寫在定義上）。
 */
function bundle() {
  /** @type {Map<string, any>} 檔案網址 → schema */
  const files = new Map();
  const load = (/** @type {string} */ href) => {
    if (!files.has(href)) files.set(href, JSON.parse(readFileSync(new URL(href), 'utf8')));
    return files.get(href);
  };
  /** @type {Record<string, any>} */
  const definitions = {};
  /** @type {Map<string, string>} 「檔案#指標」→ definitions 的鍵 */
  const named = new Map();

  /** @param {string} ref @param {string} base 引用它的檔案網址 */
  function resolve(ref, base) {
    const url = new URL(ref, base);
    const pointer = decodeURIComponent(url.hash.slice(1));
    url.hash = '';
    let node = load(url.href);
    for (const part of pointer.split('/').filter(Boolean)) node = node[part];
    if (!node) throw new Error(`找不到 $ref ${ref}（${base}）`);
    return { key: `${url.href}#${pointer}`, node, file: url.href };
  }

  /** 改寫一個 schema 節點（遞迴）。 @param {any} node @param {string} file */
  function rewrite(node, file) {
    if (Array.isArray(node)) return node.map((item) => rewrite(item, file));
    if (!isObject(node)) return node;
    if (typeof node.$ref === 'string') {
      const { $ref, ...siblings } = node;
      const target = resolve($ref, file);
      if (!target.node.title) return rewrite({ ...target.node, ...siblings }, target.file);
      return { $ref: `#/definitions/${define(target)}` };
    }
    /** @type {Record<string, any>} */
    const out = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === '$schema' || key === 'definitions') continue;
      out[key] = key === 'properties' || key === 'patternProperties'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v, file)]))
        : rewrite(value, file);
    }
    return out;
  }

  /** @param {{ key: string, node: any, file: string }} target @returns {string} */
  function define(target) {
    const existing = named.get(target.key);
    if (existing) return existing;
    const name = target.node.title;
    if (Object.hasOwn(definitions, name)) throw new Error(`schema 的 title 重複：${name}`);
    named.set(target.key, name);
    definitions[name] = {}; // 先佔位，遞迴引用自己（SceneObject → ReplayDef → SceneObject）時才不會繞圈
    definitions[name] = rewrite(target.node, target.file);
    return name;
  }

  const ref = (/** @type {string} */ path) => ({ $ref: `#/definitions/${define(resolve(path, SCHEMA_DIR.href))}` });
  const data = readdirSync(new URL('data/', SCHEMA_DIR)).filter((f) => f.endsWith('.schema.json')).sort()
    .map((f) => f.slice(0, -'.schema.json'.length));
  const root = {
    title: 'ContentFiles',
    description: '每一種內容檔對應的型別（`content/<檔>.json` → 型別）。',
    type: 'object',
    additionalProperties: false,
    required: ['index', 'scene', 'credits', 'i18n', 'data'],
    properties: {
      index: ref('index.schema.json'),
      scene: ref('scene.schema.json'),
      credits: ref('credits.schema.json'),
      i18n: ref('i18n.schema.json'),
      data: {
        type: 'object',
        additionalProperties: false,
        required: data,
        properties: Object.fromEntries(data.map((name) => [name, ref(`data/${name}.schema.json`)])),
      },
    },
  };
  // 沒有被任何內容檔的根引用、但寫成具名定義的型別（例如 Door）也照樣產生
  for (const file of readdirSync(SCHEMA_DIR, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.schema.json')).sort()) {
    const href = new URL(file.replaceAll('\\', '/'), SCHEMA_DIR).href;
    for (const [key, def] of Object.entries(load(href).definitions ?? {})) {
      if (isObject(def) && def.title) define({ key: `${href}#/definitions/${key}`, node: def, file: href });
    }
  }
  return { ...root, definitions };
}

/** @returns {Promise<string>} types/content.d.ts 應該有的內容 */
export async function generateContentTypes() {
  const ts = await compile(/** @type {any} */ (bundle()), 'ContentFiles', {
    bannerComment: BANNER,
    additionalProperties: false,
    declareExternallyReferenced: true,
    unreachableDefinitions: true,
    format: true,
    style: { singleQuote: true, printWidth: 120 },
  });
  return ts.endsWith('\n') ? ts : `${ts}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const expected = await generateContentTypes();
  if (process.argv.includes('--check')) {
    const same = readFileSync(TYPES_FILE, 'utf8') === expected;
    console.log(same ? 'types/content.d.ts 是最新的' : 'types/content.d.ts 跟 schema 對不上，請跑 node scripts/content-types.mjs');
    process.exit(same ? 0 : 1);
  }
  writeFileSync(TYPES_FILE, expected);
  console.log('已更新 types/content.d.ts');
}
