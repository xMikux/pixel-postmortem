// @ts-check
// 程式分包之後的收尾（scripts/js-chunks.mjs）：找出晚載的入口、改檔名、決定入口頁載哪一個檔。
// 真的打包出來的結果在 build.test.js 驗；這裡用假的 esbuild 輸出把每一種情形走一遍。
import { describe, expect, it } from 'vitest';
import { chunkSetHash, importMain, lazyEntries, nameChunks } from '../../scripts/js-chunks.mjs';

const DIR = '/site';

/**
 * 假的 esbuild 結果。
 * @param {Record<string, { text: string, entryPoint?: string, imports?: [string, 'import-statement' | 'dynamic-import'][] }>} files 檔名（js/ 底下）→ 內容與引用
 */
function fakeBuild(files) {
  const outputs = Object.entries(files).map(([name, { text }]) => ({ path: `${DIR}/js/${name}`, text }));
  /** @type {import('esbuild').Metafile} */
  const metafile = {
    inputs: {},
    outputs: Object.fromEntries(Object.entries(files).map(([name, { entryPoint, imports = [] }]) => [`js/${name}`, {
      bytes: 0, inputs: {}, exports: [], ...(entryPoint ? { entryPoint } : {}),
      imports: imports.map(([path, kind]) => ({ path: `js/${path}`, kind })),
    }])),
  };
  return { outputs, metafile };
}

/** 平常的樣子：主入口只剩一行 import，共用檔裡有晚載那包的網址，晚載那包再載另一包。 */
const usual = () => fakeBuild({
  'main-AAAAAAAA.js': { text: 'import"./chunk-BBBBBBBB.js";\n', entryPoint: 'js/main.js', imports: [['chunk-BBBBBBBB.js', 'import-statement']] },
  'chunk-BBBBBBBB.js': { text: 'var a=1;var load=()=>import("./devroom-CCCCCCCC.js");export{a};', imports: [['devroom-CCCCCCCC.js', 'dynamic-import']] },
  'devroom-CCCCCCCC.js': {
    text: 'import{a}from"./chunk-BBBBBBBB.js";var more=()=>import("./devroom-making-DDDDDDDD.js");export{more as default};',
    entryPoint: 'js/game/features/devroom.js',
    imports: [['chunk-BBBBBBBB.js', 'import-statement'], ['devroom-making-DDDDDDDD.js', 'dynamic-import']],
  },
  'devroom-making-DDDDDDDD.js': {
    text: 'import{a}from"./chunk-BBBBBBBB.js";export var open=a;', entryPoint: 'js/game/features/devroom/devroom-making.js',
    imports: [['chunk-BBBBBBBB.js', 'import-statement']],
  },
});

describe('lazyEntries：哪些模組是 import() 晚載的', () => {
  it('只算動態 import、不算外部網址；路徑換成絕對的', () => {
    /** @type {import('esbuild').Metafile} */
    const metafile = {
      outputs: {},
      inputs: {
        'js/main.js': { bytes: 1, imports: [{ path: 'js/game.js', kind: 'import-statement' }] },
        'js/game.js': {
          bytes: 1,
          imports: [
            { path: 'js/game/features/devroom.js', kind: 'dynamic-import' },
            { path: 'js/game/travel.js', kind: 'import-statement' },
            { path: 'https://example.test/x.js', kind: 'dynamic-import', external: true },
          ],
        },
        'js/game/features/devroom/exhibits.js': { bytes: 1, imports: [{ path: 'js/game/features/devroom/devroom-making.js', kind: 'dynamic-import' }] },
      },
    };
    expect([...lazyEntries(metafile, DIR)].sort()).toEqual([`${DIR}/js/game/features/devroom.js`, `${DIR}/js/game/features/devroom/devroom-making.js`]);
  });

  it('importMain：開頭補一行 import 主入口，原本的內容不動', () => {
    expect(importMain('export default 1;\n', '/site/js/main.js')).toBe('import "/site/js/main.js";\nexport default 1;\n');
  });
});

describe('nameChunks：主入口只剩一行 import（平常的樣子）', () => {
  const { files, script, preloads } = nameChunks(usual().outputs, usual().metafile, { dir: DIR, entry: 'js/main.js' });
  const hash = /** @type {string} */ (/^main-([0-9a-f]{12})\.js$/.exec(script)?.[1]);

  it('不寫主入口；入口頁直接載它 import 的那個檔，叫 main，不用預載別的', () => {
    expect(hash).toMatch(/^[0-9a-f]{12}$/);
    expect(files.map((file) => file.name).sort()).toEqual([`devroom-${hash}.js`, `devroom-making-${hash}.js`, `main-${hash}.js`]);
    expect(preloads).toEqual([]);
  });

  it('檔裡互相引用的檔名都換成新的，其他的字不動', () => {
    const text = Object.fromEntries(files.map((file) => [file.name.replace(`-${hash}`, ''), file.text]));
    expect(text['main.js']).toBe(`var a=1;var load=()=>import("./devroom-${hash}.js");export{a};`);
    expect(text['devroom.js']).toBe(`import{a}from"./main-${hash}.js";var more=()=>import("./devroom-making-${hash}.js");export{more as default};`);
    expect(text['devroom-making.js']).toBe(`import{a}from"./main-${hash}.js";export var open=a;`);
    for (const file of files) expect(file.text).not.toMatch(/-[A-Z2-7]{8}\.js/);
  });

  it('雜湊整組共用，照內容算：哪一個檔的內容變了，全部的檔名都換；內容一樣就一樣', () => {
    const again = nameChunks(usual().outputs, usual().metafile, { dir: DIR, entry: 'js/main.js' });
    expect(again.script).toBe(script);
    const changed = usual();
    changed.outputs[3].text = changed.outputs[3].text.replace('open=a', 'open=a+1'); // 只改製作幕後那一包
    const next = nameChunks(changed.outputs, changed.metafile, { dir: DIR, entry: 'js/main.js' });
    expect(next.script).not.toBe(script);
    const nextHash = /^main-([0-9a-f]{12})\.js$/.exec(next.script)?.[1];
    expect(next.files.map((file) => file.name).sort()).toEqual([`devroom-${nextHash}.js`, `devroom-making-${nextHash}.js`, `main-${nextHash}.js`]);
  });

  it('esbuild 自己的雜湊變了、內容沒變：檔名不變（名字只看內容）', () => {
    const renamed = usual();
    for (const output of renamed.outputs) {
      output.path = output.path.replace('BBBBBBBB', 'ZZZZZZZZ');
      output.text = output.text.replaceAll('BBBBBBBB', 'ZZZZZZZZ');
    }
    renamed.metafile = JSON.parse(JSON.stringify(renamed.metafile).replaceAll('BBBBBBBB', 'ZZZZZZZZ'));
    expect(nameChunks(renamed.outputs, renamed.metafile, { dir: DIR, entry: 'js/main.js' }).script).toBe(script);
  });
});

describe('nameChunks：其他情形', () => {
  it('主入口還有自己的程式：照樣寫出來，它靜態 import 到得了的檔都列進 preloads', () => {
    const { outputs, metafile } = fakeBuild({
      'main-AAAAAAAA.js': {
        text: 'import{a}from"./chunk-BBBBBBBB.js";console.log(a);import("./devroom-CCCCCCCC.js");', entryPoint: 'js/main.js',
        imports: [['chunk-BBBBBBBB.js', 'import-statement'], ['devroom-CCCCCCCC.js', 'dynamic-import']],
      },
      'chunk-BBBBBBBB.js': { text: 'import{b}from"./chunk-EEEEEEEE.js";export var a=b;', imports: [['chunk-EEEEEEEE.js', 'import-statement']] },
      'chunk-EEEEEEEE.js': { text: 'export var b=1;' },
      'devroom-CCCCCCCC.js': { text: 'import{a}from"./chunk-BBBBBBBB.js";export default a;', entryPoint: 'js/game/features/devroom.js', imports: [['chunk-BBBBBBBB.js', 'import-statement']] },
    });
    const { files, script, preloads } = nameChunks(outputs, metafile, { dir: DIR, entry: 'js/main.js' });
    const hash = /^main-([0-9a-f]{12})\.js$/.exec(script)?.[1];
    expect(hash).toMatch(/^[0-9a-f]{12}$/);
    // 兩個共用檔原本都叫 chunk：第二個往後編號
    expect(files.map((file) => file.name).sort()).toEqual([`chunk-${hash}.js`, `chunk2-${hash}.js`, `devroom-${hash}.js`, `main-${hash}.js`]);
    expect(preloads).toEqual([`chunk-${hash}.js`, `chunk2-${hash}.js`]);
    const main = files.find((file) => file.name === script)?.text;
    expect(main).toBe(`import{a}from"./chunk-${hash}.js";console.log(a);import("./devroom-${hash}.js");`);
    expect(files.find((file) => file.name === `chunk-${hash}.js`)?.text).toBe(`import{b}from"./chunk2-${hash}.js";export var a=b;`);
  });

  it('找不到主入口、引用的檔不在輸出裡、還有檔引用不寫出來的主入口：丟出看得懂的錯', () => {
    const { outputs, metafile } = usual();
    expect(() => nameChunks(outputs, metafile, { dir: DIR, entry: 'js/other.js' })).toThrow('找不到主入口 js/other.js');
    expect(() => nameChunks(outputs.filter((file) => !file.path.includes('devroom-making')), metafile, { dir: DIR, entry: 'js/main.js' }))
      .toThrow('devroom-CCCCCCCC.js 引用的 devroom-making-DDDDDDDD.js 不在輸出裡');
    const looped = usual();
    looped.outputs[2].text += 'import"./main-AAAAAAAA.js";';
    expect(() => nameChunks(looped.outputs, looped.metafile, { dir: DIR, entry: 'js/main.js' })).toThrow('還在引用不寫出來的主入口');
  });
});

describe('chunkSetHash', () => {
  it('跟檔的順序無關；名字或內容不同就不同', () => {
    const a = { name: 'main.js', text: 'var a=1;' };
    const b = { name: 'devroom.js', text: 'var b=2;' };
    expect(chunkSetHash([a, b])).toBe(chunkSetHash([b, a]));
    expect(chunkSetHash([a, b])).toMatch(/^[0-9a-f]{12}$/);
    expect(chunkSetHash([a, { ...b, text: 'var b=3;' }])).not.toBe(chunkSetHash([a, b]));
    expect(chunkSetHash([a, { ...b, name: 'other.js' }])).not.toBe(chunkSetHash([a, b]));
    // 內容接在一起一樣、但切在不同的檔：不同
    expect(chunkSetHash([{ name: 'a.js', text: 'xy' }, { name: 'b.js', text: '' }])).not.toBe(chunkSetHash([{ name: 'a.js', text: 'x' }, { name: 'b.js', text: 'y' }]));
  });
});
