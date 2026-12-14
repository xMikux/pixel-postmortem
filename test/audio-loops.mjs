// Run with node test/audio-loops.mjs. Uses local Chrome and the Playwright WebKit build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { webkit } from 'playwright-core';
import { startBrowser } from './e2e/harness.js';

const root = new URL('../', import.meta.url);
const { audio } = JSON.parse(readFileSync(new URL('public/content/shared/data/audio.json', root)));
const maxSampleDrift = 1; // At most one resampling rounding sample (< 23 μs).
const maxJumpError = 0.004; // Added single-sample step below −47 dBFS.
const maxWindowError = 0.02; // Each 2 ms side must match the source within −34 dBFS RMS.

async function compare(page, originalBytes, encodedBytes, explicitBounds) {
  return page.evaluate(async ({ originalBytes, encodedBytes, explicitBounds }) => {
    const bytes = (base64) => Uint8Array.from(globalThis.atob(base64), (c) => c.charCodeAt(0)).buffer;
    const analyze = async (sampleRate) => {
      const edge = Math.round(sampleRate * 0.002);
      async function renderSeam(data) {
        const ctx = new globalThis.OfflineAudioContext(1, 2 * edge, sampleRate);
        const buffer = await ctx.decodeAudioData(bytes(data));
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        if (explicitBounds) source.loopEnd = buffer.duration;
        source.connect(ctx.destination);
        source.start(0, (buffer.length - edge) / sampleRate);
        const seam = (await ctx.startRendering()).getChannelData(0);
        return { samples: buffer.length, seam };
      }
      const before = await renderSeam(originalBytes);
      const after = await renderSeam(encodedBytes);
      const jump = (seam) => seam[edge] - seam[edge - 1];
      const error = after.seam.map((value, i) => (value - before.seam[i]) ** 2);
      const rms = (side) => Math.sqrt(side.reduce((sum, value) => sum + value, 0) / edge);
      return {
        sampleRate, before: before.samples, after: after.samples,
        originalJump: jump(before.seam), encodedJump: jump(after.seam),
        tailRmsError: rms(error.subarray(0, edge)), headRmsError: rms(error.subarray(edge)),
      };
    };
    return Promise.all([44100, 48000].map(analyze));
  }, { originalBytes, encodedBytes, explicitBounds });
}

async function verify(browser, name, wavs) {
  const page = await browser.newPage();
  const row = (number) => number.toFixed(6);
  console.log(`${name} ${browser.version()}`);
  console.log('File | Hz | source samples | decoded samples | source jump | decoded jump | tail RMS error | head RMS error');
  for (const [stem, files, explicitBounds] of [
    ['devroom-candle', audio.tracks.devroomCandle, true],
    ['travel-loop', audio.cues.travelLoop, false],
  ]) {
    const original = readFileSync(join(wavs, `${stem}.wav`), 'base64');
    for (const file of files) {
      const encoded = readFileSync(new URL(`public${file}`, root), 'base64');
      for (const result of await compare(page, original, encoded, explicitBounds)) {
        const { sampleRate, before, after, originalJump, encodedJump, tailRmsError, headRmsError } = result;
        const label = `${name} ${file} ${sampleRate} Hz`;
        console.log([file.split('/').at(-1), sampleRate, before, after, row(originalJump), row(encodedJump),
          row(tailRmsError), row(headRmsError)].join(' | '));
        assert.ok(Math.abs(after - before) <= maxSampleDrift, `${label}: decoded sample count`);
        assert.ok(Math.abs(encodedJump - originalJump) <= maxJumpError, `${label}: added step at the seam`);
        assert.ok(Math.max(tailRmsError, headRmsError) <= maxWindowError, `${label}: waveform around the seam`);
      }
    }
  }
}

const wavs = mkdtempSync(join(tmpdir(), 'pixel-postmortem-audio-loops-'));
try {
  execFileSync('node', [fileURLToPath(new URL('scripts/chiptune.mjs', root)), wavs]);
  const chrome = await startBrowser();
  try { await verify(chrome.browser, 'Chrome', wavs); } finally { await chrome.stop(); }
  const safari = await webkit.launch();
  try { await verify(safari, 'WebKit', wavs); } finally { await safari.close(); }
} finally {
  rmSync(wavs, { recursive: true, force: true });
}
