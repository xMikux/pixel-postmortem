// @ts-check
// 從 zeabur-rpg 的 public/js/sprites.js 原樣複製。Task RF9 加上合圖（atlas）：manifest 的條目有 atlas、frame 時，
// 從 public/assets/atlas/<名字>.json（TexturePacker／Aseprite 的 JSON Hash）找格子，切成跟原本單張圖一樣大小的 canvas。
/**
 * @param {unknown} value @returns {string | undefined}
 */
function filename(value) {
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * @typedef {{ file?: string, frames: number, fps: number, headTop?: number[], atlas?: string, frame?: string }} SpriteMeta
 * @typedef {{ x: number, y: number, w: number, h: number }} AtlasRect
 * @typedef {{ frame: AtlasRect, spriteSourceSize?: AtlasRect, sourceSize: { w: number, h: number } }} AtlasCell
 * @typedef {{ frames?: Record<string, AtlasCell>, meta?: { image?: string } }} AtlasData
 * @typedef {{ sx: number, sy: number, sw: number, sh: number, frame: number }} FrameRect
 * @typedef {{ sx: number, sy: number, sw: number, sh: number, frame: number, done: boolean }} OneShotRect
 */

/**
 * Parse one manifest.json value: a filename string or an object with optional frame and head position metadata.
 * Objects may also name an atlas (`atlas`: path of the atlas JSON, `frame`: frame name, defaults to the manifest key).
 * @param {unknown} entry
 * @returns {SpriteMeta | null}
 */
export function parseManifestEntry(entry) {
  if (typeof entry === 'string' && entry.length > 0) {
    return { file: entry, frames: 1, fps: 0 };
  }
  if (entry && typeof entry === 'object') {
    const e = /** @type {{ file?: unknown, frames?: number, fps?: number, headTop?: number[], atlas?: unknown, frame?: unknown }} */ (entry);
    const file = filename(e.file);
    const atlas = filename(e.atlas);
    if (!file && !atlas) return null;
    const frames = Math.max(1, Math.floor(Number(e.frames) || 1));
    const fps = frames > 1 ? (Number(e.fps) > 0 ? Number(e.fps) : 6) : 0;
    const headTop = e.headTop;
    return {
      ...(file && { file }),
      frames, fps,
      ...(Array.isArray(headTop) && headTop.length === frames
        && headTop.every((y) => Number.isInteger(y) && y >= 0) && { headTop }),
      ...(atlas && { atlas }),
      ...(atlas && typeof e.frame === 'string' && e.frame && { frame: e.frame }),
    };
  }
  return null;
}

/**
 * Compute the source slice for a single image or horizontal animation strip.
 * @param {number} width
 * @param {number} height
 * @param {SpriteMeta | null | undefined} meta
 * @param {number} now Server timestamp in ms.
 * @returns {FrameRect}
 */
export function frameRect(width, height, meta, now) {
  const frames = meta && meta.frames > 1 ? meta.frames : 1;
  const sw = Math.floor(width / frames);
  const sh = height;
  if (frames <= 1 || !meta?.fps) {
    return { sx: 0, sy: 0, sw, sh, frame: 0 };
  }
  const frame = Math.floor((Math.max(0, now) * meta.fps) / 1000) % frames;
  return { sx: frame * sw, sy: 0, sw, sh, frame };
}

/**
 * Compute the source slice for a non-looping one-shot animation strip (e.g. hitAnim).
 * Returns `done: true` once all frames have elapsed (or before `startMs`).
 * @param {number} width
 * @param {number} height
 * @param {SpriteMeta | null | undefined} meta
 * @param {number} startMs Server timestamp when the one-shot started.
 * @param {number} now Current server timestamp in ms.
 * @returns {OneShotRect}
 */
export function oneShotFrameRect(width, height, meta, startMs, now) {
  const frames = meta && meta.frames > 1 ? meta.frames : 1;
  const sw = Math.floor(width / frames);
  const sh = height;
  const fps = meta && meta.fps > 0 ? meta.fps : 8;
  const elapsed = now - startMs;
  if (elapsed < 0) {
    return { sx: 0, sy: 0, sw, sh, frame: 0, done: true };
  }
  const idx = Math.floor((elapsed * fps) / 1000);
  if (idx >= frames) {
    return { sx: (frames - 1) * sw, sy: 0, sw, sh, frame: frames - 1, done: true };
  }
  return { sx: idx * sw, sy: 0, sw, sh, frame: idx, done: false };
}

/**
 * @param {number} r 0..255
 * @param {number} g 0..255
 * @param {number} b 0..255
 * @returns {[number, number, number]} [h (0..360), s (0..1), l (0..1)]
 */
export function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) return [0, 0, l];

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;

  return [h * 60, s, l];
}

/**
 * @param {number} h Degrees
 * @param {number} s 0..1
 * @param {number} l 0..1
 * @returns {[number, number, number]} [r, g, b] 0..255
 */
export function hslToRgb(h, s, l) {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hn = (((h % 360) + 360) % 360) / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  /** @param {number} t */
  const hue2rgb = (t) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [
    Math.round(hue2rgb(hn + 1 / 3) * 255),
    Math.round(hue2rgb(hn) * 255),
    Math.round(hue2rgb(hn - 1 / 3) * 255),
  ];
}

/**
 * Per-pixel HSL hue shift in place. Transparent pixels and dark outlines (L < 0.12) stay untouched.
 * Never uses ctx.filter (unsupported on Safari).
 * @param {Uint8ClampedArray} data RGBA pixel buffer
 * @param {number} hueDeg Hue shift in degrees
 */
export function shiftPixelsHue(data, hueDeg) {
  const shift = ((hueDeg % 360) + 360) % 360;
  if (shift === 0) return;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    if (l < 0.12) continue;
    const [r, g, b] = hslToRgb(h + shift, s, l);
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

/**
 * Render an image onto an offscreen canvas with optional per-pixel hue shift.
 * Canvas dimensions are read from the image itself.
 * @param {any} img
 * @param {number} hueDeg
 * @returns {any}
 */
function buildHueCanvas(img, hueDeg) {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = globalThis.document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);

  const shift = ((hueDeg % 360) + 360) % 360;
  if (shift !== 0 && w > 0 && h > 0) {
    const imgData = ctx.getImageData(0, 0, w, h);
    shiftPixelsHue(imgData.data, shift);
    ctx.putImageData(imgData, 0, 0);
  }
  return canvas;
}

/**
 * Create a fallback colored canvas if a character sprite is missing from manifest.
 * @param {number} hueDeg
 * @returns {any}
 */
function buildFallbackCharCanvas(hueDeg) {
  if (!globalThis.document?.createElement) return null;
  const canvas = globalThis.document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const [r, g, b] = hslToRgb(hueDeg, 0.7, 0.6);
  ctx.fillStyle = '#1a1c2c';
  ctx.fillRect(6, 4, 20, 26);
  ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
  ctx.fillRect(8, 6, 16, 22);
  return canvas;
}

/**
 * Build a sprites facade from already-parsed metadata and loaded image objects.
 * @param {Record<string, SpriteMeta>} metas
 * @param {Map<string, any>} images
 * @param {(img: any, hue: number) => any} [makeHueCanvas]
 */
export function createSpritesFromLoaded(metas, images, makeHueCanvas = buildHueCanvas) {
  /** @type {Map<string, any>} */
  const charCache = new Map();
  /** @type {Map<string, string>} */
  const imageUrls = new Map();

  /** @param {string} kind */
  function resolveBaseKey(kind) {
    const prefixed = `char-${kind}`;
    if (images.has(prefixed)) return prefixed;
    if (images.has(kind)) return kind;
    return prefixed;
  }

  /** @param {string} baseKey */
  function resolveWalkKey(baseKey) {
    const walkKey = `${baseKey}-walk`;
    return images.has(walkKey) ? walkKey : null;
  }

  /** @param {string} key @param {number} hue */
  function tintedCanvas(key, hue) {
    const normHue = ((Math.round(hue) % 360) + 360) % 360;
    const cacheKey = `${key}:${normHue}`;
    if (charCache.has(cacheKey)) return charCache.get(cacheKey);
    const img = images.get(key);
    const canvas = img ? makeHueCanvas(img, normHue) : buildFallbackCharCanvas(normHue);
    charCache.set(cacheKey, canvas);
    return canvas;
  }

  return {
    /** @param {string} name */
    image(name) {
      return images.get(name) ?? null;
    },

    /** DOM and CSS use the same pixels as the canvas renderer. @param {string} name */
    imageUrl(name) {
      if (!imageUrls.has(name)) {
        const image = images.get(name);
        if (image) imageUrls.set(name, image.src ?? image.toDataURL());
      }
      return imageUrls.get(name) ?? '';
    },

    /** @param {string} name */
    meta(name) {
      return metas[name] ?? null;
    },

    /** @param {string} name */
    has(name) {
      return images.has(name);
    },

    /**
     * Get the current source image and crop rect for any manifest sprite.
     * @param {string} name
     * @param {number} [now]
     */
    frame(name, now = 0) {
      const img = images.get(name);
      if (!img) return null;
      const meta = metas[name];
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const rect = frameRect(w, h, meta, now);
      return { img, ...rect, frames: meta?.frames ?? 1 };
    },

    /**
     * Get the active frame for a non-looping one-shot animation, or null once finished.
     * @param {string} name
     * @param {number} startMs
     * @param {number} now
     */
    oneShot(name, startMs, now) {
      const img = images.get(name);
      if (!img) return null;
      const meta = metas[name];
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      const rect = oneShotFrameRect(w, h, meta, startMs, now);
      if (rect.done) return null;
      return { img, ...rect, frames: meta?.frames ?? 1 };
    },

    /**
     * Get cached hue-shifted canvas for a character kind.
     * @param {string} kind
     * @param {number} [hue]
     */
    char(kind, hue = 0) {
      const baseKey = resolveBaseKey(kind);
      return tintedCanvas(baseKey, hue);
    },

    /** @param {string} kind */
    hasWalk(kind) {
      const baseKey = resolveBaseKey(kind);
      return resolveWalkKey(baseKey) !== null;
    },

    /**
     * Get the hue-shifted canvas and frame rect for a character, choosing `<key>-walk` while moving if present.
     * @param {string} kind
     * @param {number} hue
     * @param {{ moving?: boolean, now?: number }} [opts]
     */
    charFrame(kind, hue, opts = {}) {
      const { moving = false, now = 0 } = opts;
      const baseKey = resolveBaseKey(kind);
      const walkKey = moving ? resolveWalkKey(baseKey) : null;
      const activeKey = walkKey ?? baseKey;
      const canvas = tintedCanvas(activeKey, hue);
      if (!canvas) return null;
      const meta = metas[activeKey];
      const w = canvas.width || canvas.naturalWidth;
      const h = canvas.height || canvas.naturalHeight;
      const rect = frameRect(w, h, meta, now);
      return { img: canvas, ...rect, isWalk: walkKey !== null, headTop: meta?.headTop?.[rect.frame] ?? 0 };
    },
  };
}

/**
 * The atlas cells of one manifest sprite, in strip order: a single image is the frame named `name`,
 * an N-frame strip is `name#0` … `name#(N-1)`. Returns null when a cell is missing or the cells differ in size.
 * @param {AtlasData | null | undefined} atlas
 * @param {string} name
 * @param {number} frames
 * @returns {AtlasCell[] | null}
 */
export function atlasCells(atlas, name, frames) {
  const table = atlas?.frames;
  if (!table) return null;
  /** @type {AtlasCell[]} */
  const cells = [];
  for (let i = 0; i < frames; i++) {
    const cell = table[frames > 1 ? `${name}#${i}` : name];
    if (!cell?.frame || !cell.sourceSize) return null;
    if (cells.length && (cell.sourceSize.w !== cells[0].sourceSize.w || cell.sourceSize.h !== cells[0].sourceSize.h)) return null;
    cells.push(cell);
  }
  return cells.length ? cells : null;
}

/**
 * Rebuild the original image (or horizontal strip) of one sprite from its atlas cells, so the rest of the game
 * sees the same size and pixels as the single PNG it used to load.
 * @param {any} sheet Loaded atlas image.
 * @param {AtlasCell[]} cells
 * @returns {any} A canvas.
 */
function drawCells(sheet, cells) {
  const { w, h } = cells[0].sourceSize;
  const canvas = globalThis.document.createElement('canvas');
  canvas.width = w * cells.length;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;
  cells.forEach((cell, i) => {
    const f = cell.frame;
    const at = cell.spriteSourceSize ?? { x: 0, y: 0 };
    if (f.w > 0 && f.h > 0) ctx.drawImage(sheet, f.x, f.y, f.w, f.h, i * w + at.x, at.y, f.w, f.h);
  });
  return canvas;
}

/**
 * Load a single image in the browser, retrying once on transient failure.
 * Resolves to null on permanent failure instead of rejecting the batch.
 * @param {string} src
 * @param {number} [retries]
 * @returns {Promise<any>}
 */
function loadImage(src, retries = 1) {
  return new Promise((resolve) => {
    const img = new globalThis.Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => {
      if (retries > 0) {
        setTimeout(() => {
          loadImage(src, retries - 1).then(resolve);
        }, 150);
      } else {
        resolve(null);
      }
    };
    img.src = src;
  });
}

/**
 * Compute base directory URL for a manifest URL (e.g. '/assets/manifest.json' -> '/assets/').
 * @param {string} manifestUrl
 * @returns {string}
 */
function baseDirOf(manifestUrl) {
  const slash = manifestUrl.lastIndexOf('/');
  return slash >= 0 ? manifestUrl.slice(0, slash + 1) : '';
}

/**
 * Fetch manifest.json and preload all listed sprite assets.
 * Supports both string filenames and `{ file, frames, fps }` animated strip entries.
 * Entries with `atlas` load once per atlas (JSON + one PNG) and are cut back into per-sprite canvases;
 * legacy entries can still fall back to a single `file`.
 * Uses bounded concurrency so classroom Wi-Fi and local dev servers are not flooded.
 * @param {string} [manifestUrl]
 */
export async function loadSprites(manifestUrl = '/assets/manifest.json') {
  const res = await fetch(manifestUrl);
  if (!res.ok) {
    throw new Error(`Failed to load manifest: ${manifestUrl} (${res.status})`);
  }
  const raw = await res.json();
  const baseDir = baseDirOf(manifestUrl);
  /** @param {string} file */
  const urlOf = (file) => (file.startsWith('/') ? file : `${baseDir}${file}`);

  /** @type {Record<string, SpriteMeta>} */
  const metas = {};
  /** @type {Map<string, any>} */
  const images = new Map();
  /** @type {Map<string, string[]>} atlas JSON 網址 → 用到它的鍵 */
  const atlases = new Map();
  /** @type {(() => Promise<void>)[]} */
  const queue = [];

  /** @param {string} key */
  const loadSingle = async (key) => {
    const file = metas[key].file;
    if (!file) return;
    const img = await loadImage(urlOf(file));
    if (img) images.set(key, img);
  };

  for (const [key, value] of Object.entries(raw ?? {})) {
    const meta = parseManifestEntry(value);
    if (!meta) continue;
    metas[key] = meta;
    if (meta.atlas) {
      const url = urlOf(meta.atlas);
      atlases.set(url, [...(atlases.get(url) ?? []), key]);
    } else {
      queue.push(() => loadSingle(key));
    }
  }
  for (const [url, keys] of atlases) {
    queue.unshift(async () => {
      /** @type {AtlasData | null} */
      const data = await fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      const sheet = data?.meta?.image ? await loadImage(`${baseDirOf(url)}${data.meta.image}`) : null;
      for (const key of keys) {
        const meta = metas[key];
        const cells = sheet ? atlasCells(data, meta.frame ?? key, meta.frames) : null;
        if (cells) images.set(key, drawCells(sheet, cells));
        else await loadSingle(key);
      }
    });
  }

  let cursor = 0;
  const concurrency = Math.min(12, Math.max(1, queue.length));
  async function worker() {
    while (cursor < queue.length) {
      const idx = cursor++;
      await queue[idx]();
    }
  }

  await Promise.all(Array.from({ length: concurrency }, worker));
  return createSpritesFromLoaded(metas, images);
}
