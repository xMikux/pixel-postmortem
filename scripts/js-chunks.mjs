// @ts-check
// 程式分包（esbuild 的 splitting）之後的收尾，scripts/build.mjs 用：
// 找出哪些模組是 import() 晚載的、把 esbuild 的輸出改成這個專案的檔名、決定入口頁的 <script> 指哪一個檔；
// 另外把單張圖的對照表分成主程式要的與跟著晚載那一包走的（splitAssets）。
import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';

/** esbuild 加在檔名後面的雜湊（8 個 base32 字元）。 */
const ESBUILD_HASH = /-[A-Z2-7]{8}$/;

/**
 * 程式裡用 import() 載的模組（晚載的入口）。
 * @param {import('esbuild').Metafile} metafile @param {string} dir metafile 裡的路徑相對於哪裡（esbuild 的 absWorkingDir）
 * @returns {Set<string>} 絕對路徑
 */
export function lazyEntries(metafile, dir) {
  /** @type {Set<string>} */
  const lazy = new Set();
  for (const input of Object.values(metafile.inputs)) {
    for (const item of input.imports) if (item.kind === 'dynamic-import' && !item.external) lazy.add(resolve(dir, item.path));
  }
  return lazy;
}

/**
 * 晚載的入口開頭補一行「import 主入口」。主入口的模組本來只有主入口到得了，晚載的那包跟它共用的模組 esbuild 會另外抽成一個檔，
 * 開機就多一個請求；補了這一行，主入口到得了的模組每個入口都到得了，全部落在同一個共用檔，主入口自己只剩一行 import（見 nameChunks）。
 * 執行時沒有差別：晚載的那包載進來的時候，主入口早就跑過了。
 * @param {string} text 模組原始碼 @param {string} main 主入口的絕對路徑
 */
export const importMain = (text, main) => `import ${JSON.stringify(main)};\n${text}`;

/**
 * 一組程式檔共用的雜湊。這些檔互相引用成一圈（主程式裡有晚載那包的網址，晚載那包又 import 主程式匯出的東西），
 * 所以沒有哪一個檔的名字能只算自己的內容：內容裡有對方的名字，對方的名字又要看這個檔。
 * 改成整組共用一個：把每個檔裡互相引用的檔名換成不含雜湊的名字，全部照名字排好一起算。任何一個檔的內容變了，整組的檔名都換。
 * @param {{ name: string, text: string }[]} files name：不含雜湊的檔名；text：互相引用的檔名已經換成不含雜湊的
 * @returns {string} 12 個十六進位字元
 */
export function chunkSetHash(files) {
  const hash = createHash('sha256');
  for (const { name, text } of [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    hash.update(`${name}\n${Buffer.byteLength(text)}\n${text}\n`);
  }
  return hash.digest('hex').slice(0, 12);
}

/**
 * 單張圖的對照表（engine/assets.js 的格式：原路徑 →「雜湊」、「雜湊.副檔名」或「=另一張的原路徑」）分成兩份：
 * 原路徑在 prefix 底下的只有晚載的那一包會查，跟著那一包走；其他的留在主程式。
 * 「=另一張」指到另一份裡的圖時，被指到的那一筆兩邊都留，所以兩份各自查得出結果，跟查整張表一樣。
 * @param {Record<string, string>} table @param {string} prefix 例如 `devroom/`
 * @returns {{ core: Record<string, string>, late: Record<string, string> }}
 */
export function splitAssets(table, prefix) {
  /** @type {Record<string, string>} */
  const core = {};
  /** @type {Record<string, string>} */
  const late = {};
  for (const path of Object.keys(table)) {
    const into = path.startsWith(prefix) ? late : core;
    // 這一筆，以及它一路指過去的那幾筆
    for (let at = path; Object.hasOwn(table, at) && !Object.hasOwn(into, at);) {
      const entry = table[at];
      into[at] = entry;
      at = entry.startsWith('=') ? entry.slice(1) : '';
    }
  }
  return { core, late };
}

/**
 * 輸出檔 → 不含雜湊的名字：入口頁載的那個叫 main，其他的照 esbuild 取的名字（晚載的入口是原始檔名）去掉它的雜湊；撞名的往後編號。
 * @param {string[]} paths 要寫出去的輸出檔（絕對路徑） @param {string} script 入口頁載的那一個
 * @returns {Map<string, string>}
 */
function plainNames(paths, script) {
  /** @type {Map<string, string>} */
  const names = new Map();
  /** @param {string} path @param {string} name */
  const take = (path, name) => {
    let unique = name;
    for (let n = 2; [...names.values()].includes(unique); n++) unique = `${name}${n}`;
    names.set(path, unique);
  };
  take(script, 'main');
  for (const path of [...paths].sort()) if (!names.has(path)) take(path, basename(path, '.js').replace(ESBUILD_HASH, ''));
  return names;
}

/**
 * 從幾個檔出發，靜態 import 一路到得了的檔（含出發的那幾個），照走到的順序。
 * @param {string[]} from @param {(path: string) => string[]} statics
 */
function reachable(from, statics) {
  /** @type {string[]} */
  const seen = [];
  const queue = [...from];
  for (const path of queue) {
    if (seen.includes(path)) continue;
    seen.push(path);
    queue.push(...statics(path));
  }
  return seen;
}

/**
 * esbuild 分包後的輸出 → 要寫出去的檔。
 * - 主入口只剩一行 import（平常都是，見 importMain）：不寫它，入口頁的 <script> 直接指它 import 的那個檔，開機還是只抓一個程式檔。
 * - 主入口還有自己的程式（有 importMain 補不到的入口）：照樣寫出來，它靜態 import 的檔列在 preloads，
 *   入口頁用 modulepreload 讓它們跟主入口同時開始下載。
 * - 檔名一律是「名字-雜湊.js」（名字見 plainNames），雜湊整組共用（見 chunkSetHash）。
 * @param {{ path: string, text: string }[]} outputs esbuild 的 outputFiles（絕對路徑；都在同一個資料夾）
 * @param {import('esbuild').Metafile} metafile
 * @param {{ dir: string, entry: string }} o dir：metafile 裡的路徑相對於哪裡；entry：主入口的原始檔（相對於 dir）
 * @returns {{ files: { name: string, text: string }[], script: string, preloads: string[] }} 都是檔名，不含資料夾
 */
export function nameChunks(outputs, metafile, { dir, entry }) {
  const meta = new Map(Object.entries(metafile.outputs).map(([path, info]) => [resolve(dir, path), info]));
  const texts = new Map(outputs.map((file) => [file.path, file.text]));
  /** @param {string} path @param {(kind: string) => boolean} [wanted] */
  const imports = (path, wanted = () => true) => (meta.get(path)?.imports ?? [])
    .filter((item) => !item.external && wanted(item.kind)).map((item) => resolve(dir, item.path));
  /** @param {string} path */
  const statics = (path) => imports(path, (kind) => kind === 'import-statement');
  const main = [...meta].find(([, info]) => info.entryPoint === entry)?.[0] ?? '';
  const mainText = texts.get(main);
  if (mainText === undefined) throw new Error(`程式分包：找不到主入口 ${entry}`);

  const hollow = statics(main).length === 1 && /^import"\.\/[^"]+";\s*$/.test(mainText);
  const script = hollow ? statics(main)[0] : main;
  if (hollow) texts.delete(main);
  const names = plainNames([...texts.keys()], script);
  for (const [path, text] of texts) {
    const missing = imports(path).find((target) => !texts.has(target));
    if (missing || !names.has(script)) throw new Error(`程式分包：${basename(path)} 引用的 ${basename(missing ?? script)} 不在輸出裡`);
    if (hollow && text.includes(basename(main))) throw new Error(`程式分包：${basename(path)} 還在引用不寫出來的主入口`);
  }

  // 檔裡互相引用的只有 esbuild 取的檔名（./名字-雜湊.js）；一次換完，不會換到別的字。
  const byFile = new Map([...names].map(([path, name]) => [basename(path), name]));
  const pattern = new RegExp([...byFile.keys()].map((file) => file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  /** @param {string} text @param {(name: string) => string} to */
  const rename = (text, to) => text.replace(pattern, (file) => to(/** @type {string} */ (byFile.get(file))));
  const hash = chunkSetHash([...texts].map(([path, text]) => ({ name: `${names.get(path)}.js`, text: rename(text, (name) => `${name}.js`) })));
  /** @param {string} path 輸出檔 → 寫出去的檔名 */
  const final = (path) => `${names.get(path)}-${hash}.js`;
  return {
    files: [...texts].map(([path, text]) => ({ name: final(path), text: rename(text, (name) => `${name}-${hash}.js`) })),
    script: final(script),
    preloads: hollow ? [] : reachable(statics(main), statics).map(final),
  };
}
