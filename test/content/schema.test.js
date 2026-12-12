// 內容檔的 JSON Schema：public/content/ 底下每個 JSON 第一行的 "$schema" 指向 public/content/schema/ 的 schema，
// 這裡用 Ajv 驗證全部的內容檔。schema 都是 additionalProperties: false，拼錯的欄位名（例如 hitrect）會直接報錯。
// 另外確認 types/content.d.ts 是用目前的 schema 產生的（改了 schema 要跑 `node scripts/content-types.mjs`）。
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Ajv from 'ajv';
import { feedbackDeadline } from '../../public/js/game/feedback.js';
import { CONTENT_DIR, SCHEMA_DIR, generateContentTypes, TYPES_FILE } from '../../scripts/content-types.mjs';

/** 資料夾底下所有 .json（含子資料夾），回傳相對路徑。 @param {URL} dir @returns {string[]} */
function jsonFiles(dir) {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.json')).map((f) => f.replaceAll('\\', '/')).sort();
}
const readJson = (/** @type {URL} */ url) => JSON.parse(readFileSync(url, 'utf8'));

const schemaFiles = jsonFiles(SCHEMA_DIR);
const contentFiles = jsonFiles(CONTENT_DIR).filter((f) => !f.startsWith('schema/'));
const scenePath = /^rooms\/[^/]+\/scene\.json$/;
const dictPath = /^(?:shared\/i18n\/|rooms\/[^/]+\/(?:zh-TW|en)\.json$)/;
const dataPaths = contentFiles.filter((f) => /^shared\/data\//.test(f) || (f.startsWith('rooms/') && !scenePath.test(f) && !dictPath.test(f)));

/** 每個 schema 的 $id 用它的檔案網址，這樣檔案之間的相對 $ref（`../common.schema.json#/…`）跟編輯器解析的一樣。 */
function createAjv() {
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
  ajv.addFormat('date-time', (value) => Number.isFinite(feedbackDeadline(value)));
  for (const file of schemaFiles) ajv.addSchema({ ...readJson(new URL(file, SCHEMA_DIR)), $id: new URL(file, SCHEMA_DIR).href });
  return ajv;
}
const ajv = createAjv();

/** 內容檔應該指向哪個 schema（相對於 public/content/schema/）。 @param {string} file 相對於 public/content/ */
function expectedSchema(file) {
  if (scenePath.test(file)) return 'scene.schema.json';
  if (dictPath.test(file)) return 'i18n.schema.json';
  const name = file.slice(file.lastIndexOf('/') + 1, -5);
  return dataPaths.includes(file) ? `data/${name}.schema.json` : `${name}.schema.json`;
}

/** @param {import('ajv').ErrorObject[] | null | undefined} errors */
function describeErrors(errors) {
  return (errors ?? []).map((e) => `${e.instancePath || '/'} ${e.message}${e.params?.additionalProperty ? `：${e.params.additionalProperty}` : ''}`);
}

describe('內容檔的 JSON Schema', () => {
  it('每個 schema 本身都合法（strict 模式編得過）', () => {
    for (const file of schemaFiles) expect(() => ajv.getSchema(new URL(file, SCHEMA_DIR).href), file).not.toThrow();
  });

  it('內容檔有找到（場景、data、i18n、index、credits）', () => {
    expect(contentFiles.filter((f) => scenePath.test(f)).length).toBeGreaterThan(10);
    expect(dataPaths.length).toBeGreaterThan(10);
    expect(contentFiles.filter((f) => dictPath.test(f)).length).toBeGreaterThan(20);
    expect(contentFiles).toContain('index.json');
    expect(contentFiles).toContain('shared/credits.json');
  });

  it.each(contentFiles)('%s 第一行的 $schema 指向對的 schema', (file) => {
    const url = new URL(file, CONTENT_DIR);
    const text = readFileSync(url, 'utf8');
    expect(text.split('\n')[1]?.trim().startsWith('"$schema"'), '"$schema" 要寫在第一個欄位').toBe(true);
    const target = new URL(readJson(url).$schema, url);
    expect(target.href).toBe(new URL(expectedSchema(file), SCHEMA_DIR).href);
  });

  it.each(contentFiles)('%s 符合 schema', (file) => {
    const url = new URL(file, CONTENT_DIR);
    const validate = ajv.getSchema(new URL(expectedSchema(file), SCHEMA_DIR).href);
    expect(validate, `找不到 ${expectedSchema(file)}`).toBeTruthy();
    const ok = validate?.(readJson(url));
    expect(describeErrors(validate?.errors), file).toEqual([]);
    expect(ok).toBe(true);
  });

  it('每個資料檔都有對應的 schema，schema/data/ 也沒有多出來的', () => {
    const schemas = schemaFiles.filter((f) => f.startsWith('data/'));
    expect(schemas).toEqual([...new Set(dataPaths.map(expectedSchema))].sort());
  });
});

describe('schema 抓得到拼錯的欄位', () => {
  const scene = readJson(new URL('rooms/lobby/scene.json', CONTENT_DIR));
  const validateScene = ajv.getSchema(new URL('scene.schema.json', SCHEMA_DIR).href);

  /** 改一份複本再驗證，回傳錯誤訊息。 @param {(s: any) => void} edit */
  function errorsAfter(edit) {
    const copy = structuredClone(scene);
    edit(copy);
    validateScene?.(copy);
    return describeErrors(validateScene?.errors);
  }

  it('原本的大廳沒有錯', () => {
    expect(errorsAfter(() => {})).toEqual([]);
  });

  it('物件上的未知欄位（hitrect 寫成小寫）', () => {
    expect(errorsAfter((s) => { s.objects[0].hitrect = [0, 0, 10, 10]; })).toEqual([expect.stringContaining('hitrect')]);
  });

  it('功能模組的子 schema 也檢查：toy、hl、門', () => {
    expect(errorsAfter((s) => { s.objects.find((o) => o.toy).toy.emoji = 'star'; })).toEqual([expect.stringContaining('emoji')]);
    expect(errorsAfter((s) => { s.objects[0].hl = { rect: [0, 0, 1, 1], mode: 'shine' }; }).join()).toContain('allowed values');
    expect(errorsAfter((s) => { s.objects.find((o) => o.door).door.too = 'lobby'; }).join()).toContain('too');
  });

  it('座標的長度不對、場景少了必填欄位', () => {
    expect(errorsAfter((s) => { s.entry = [1, 2, 3]; }).length).toBeGreaterThan(0);
    expect(errorsAfter((s) => { delete s.bg; }).join()).toContain('bg');
  });

  it('檢查背景光效的區域、亮度和光帶必填參數', () => {
    const { bgFx } = readJson(new URL('rooms/platformdb/scene.json', CONTENT_DIR));
    expect(errorsAfter((s) => { s.bgFx = bgFx; })).toEqual([]);
    expect(errorsAfter((s) => { s.bgFx = [{ ...bgFx[0], rect: [0.5, 0, 0, 1], alpha: 0.2 }]; }).join()).toContain('/bgFx/0/rect/0');
    expect(errorsAfter((s) => { s.bgFx = [{ ...bgFx[0], alpha: 0.2 }]; }).join()).toContain('/bgFx/0/alpha');
    expect(errorsAfter((s) => { s.bgFx = [{ ...bgFx[0], kind: 'flow' }]; }).join()).toContain("'flow'");
    expect(errorsAfter((s) => { s.bgFx = [{ ...bgFx[0], flow: { direction: 'down', span: 3 } }]; }).length).toBeGreaterThan(0);
  });

  it('data 檔、i18n 檔也會報錯', () => {
    const eggs = readJson(new URL('shared/data/eggs.json', CONTENT_DIR));
    eggs.eggs.list[0].scnee = 'lobby';
    const validateEggs = ajv.getSchema(new URL('data/eggs.schema.json', SCHEMA_DIR).href);
    expect(validateEggs?.(eggs)).toBe(false);
    expect(describeErrors(validateEggs?.errors).join()).toContain('scnee');
    const validateI18n = ajv.getSchema(new URL('i18n.schema.json', SCHEMA_DIR).href);
    expect(validateI18n?.({ ui: { start: '開始', n: 3 } })).toBe(false);
    expect(validateI18n?.({ ui: { start: '開始', list: ['a'] } })).toBe(false);
    expect(validateI18n?.({ $schema: '../../schema/i18n.schema.json', ui: { start: '開始', deep: { x: 'y' } } })).toBe(true);
  });
});

describe('credits.json 的意見回饋設定', () => {
  const validate = ajv.getSchema(new URL('credits.schema.json', SCHEMA_DIR).href);
  const { feedback, ...credits } = readJson(new URL('shared/credits.json', CONTENT_DIR));

  it('可以省略整份設定，有設定時要提供兩種語言和截止時間', () => {
    expect(validate(credits)).toBe(true);
    expect(validate({ ...credits, feedback: { forms: feedback.forms } })).toBe(false);
    expect(validate({ ...credits, feedback: { ...feedback, forms: { en: 'abc' } } })).toBe(false);
  });

  it('只收英數字的表單 ID 和含時區的有效時間', () => {
    for (const forms of [{ ...feedback.forms, en: '' }, { ...feedback.forms, 'zh-TW': 'abc?x' }]) {
      expect(validate({ ...credits, feedback: { ...feedback, forms } })).toBe(false);
    }
    for (const closesAt of ['2027-01-31T23:59:00', '2027-02-29T10:00:00Z', 'invalid']) {
      expect(validate({ ...credits, feedback: { ...feedback, closesAt } })).toBe(false);
    }
  });
});

describe('types/content.d.ts', () => {
  it('是用目前的 schema 產生的（改了 schema 要跑 node scripts/content-types.mjs）', async () => {
    const expected = await generateContentTypes();
    expect(readFileSync(TYPES_FILE, 'utf8')).toBe(expected);
  }, 30000);

  it('SCHEMA_DIR 與 CONTENT_DIR 指向 public/content/', () => {
    expect(fileURLToPath(CONTENT_DIR).replaceAll('\\', '/')).toMatch(/public\/content\/$/);
    expect(SCHEMA_DIR.href).toBe(new URL('schema/', CONTENT_DIR).href);
    expect(pathToFileURL(fileURLToPath(TYPES_FILE)).href).toMatch(/types\/content\.d\.ts$/);
  });
});
