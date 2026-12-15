// @ts-check
// 水晶球製作紀錄的第三屏（devroom-making.js：模型、費用、價格來源、改版）畫出來的 DOM。
// 用會記下每個屬性的假 DOM，把整屏轉成文字比對。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from '../../public/js/engine/i18n.js';
import { openMakingPanel } from '../../public/js/game/features/devroom-making.js';
import { content, dicts } from '../helpers/content.js';
import { fakeDocument, tree } from '../helpers/dom-tree.js';

/** @type {any} */
let doc;
/** @type {any} */
let saved;
beforeEach(() => {
  saved = globalThis.document;
  doc = fakeDocument();
  globalThis.document = doc;
  vi.stubGlobal('addEventListener', () => {});
  vi.stubGlobal('removeEventListener', () => {});
});
afterEach(() => {
  globalThis.document = saved;
  vi.unstubAllGlobals();
});

describe('製作紀錄的第三屏（模型與費用）', () => {
  /** @param {any} data @param {string} [lang] */
  const screen = (data, lang = 'zh-TW') => {
    const i18n = createI18n(dicts, lang);
    /** @type {any} */
    let panel = null;
    const ctx = /** @type {any} */ ({
      content: data, i18n, t: i18n.t, reduced: () => false,
      sheet: { showPanel: (/** @type {any} */ opts) => { panel = opts; }, dismiss() {}, kind: 'devroom-making' },
    });
    expect(openMakingPanel(ctx, { start: 2 })).toBe(true);
    const page = panel.nodes[0].children.find((/** @type {any} */ c) => c.className === 'slide-page');
    const text = tree(page);
    panel.onRemoved();
    return text;
  };

  it('有費用、有 PixelLab 實付、有價格來源、有改版紀錄', () => {
    expect(screen({ making: content.making, devroom: { making: content.devroom.making } })).toMatchInlineSnapshot(`
      "<div className="slide-page">
        <div className="dm-models-head" [aria-hidden]="true">
          <span>
          <span>
          <span>
            "token"
          <span>
            "預估成本"
        <ol className="dm-models">
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-opus-5-5">
            <span className="dm-model-name">
              "Claude Opus 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "26.5 億"
            <span className="dm-model-cost">
              "US$1,056"
          <li className="dm-model dm-rise" data-agent="codex" data-model="gpt-6.2-sol">
            <span className="dm-model-name">
              "GPT-6.2 Sol（Codex）"
            <span className="dm-bar is-cyan">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "8.59 億"
            <span className="dm-model-cost">
              "US$331"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-fable-5-2">
            <span className="dm-model-name">
              "Claude Fable 5.2"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "7.17 億"
            <span className="dm-model-cost">
              "US$560"
          <li className="dm-model dm-rise" data-agent="gemini" data-model="gemini-4-neon">
            <span className="dm-model-name">
              "Gemini 4 Neon（Antigravity）"
            <span className="dm-bar is-lime">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "2.86 億"
            <span className="dm-model-cost">
              "US$112"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-sonnet-5-5">
            <span className="dm-model-name">
              "Claude Sonnet 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "2.56 億"
            <span className="dm-model-cost">
              "US$59.68"
          <li className="dm-model dm-rise" data-agent="codex" data-model="gpt-6.3-astra">
            <span className="dm-model-name">
              "GPT-6.3 Astra（Codex）"
            <span className="dm-bar is-cyan">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "3834 萬"
            <span className="dm-model-cost">
              "US$50.37"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-haiku-5-5">
            <span className="dm-model-name">
              "Claude Haiku 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "40.2 萬"
            <span className="dm-model-cost">
              "US$0.12"
        <section className="dm-cost">
          <p className="dm-cost-row is-estimate">
            <span>
              "全部 AI agent 的預估成本"
            <strong>
              "US$2,169"
          <p className="dm-cost-row is-actual">
            <span>
              "PixelLab 美術生成（實際付費）"
              <small className="dm-cost-sub">
                "PixelLab 生成 1,965 次（含 40 次試用，2026-12-12 查詢）"
            <strong>
              "US$12.60"
          <p className="dm-cost-total">
            <span>
              "合計（預估＋實付）"
            <strong>
              "US$2,182"
          <p className="dm-caveat">
            "AI 對話的美元是照各家 API 定價換算的預估，不是實際帳單；實際用的是各自的訂閱方案。PixelLab 的美術生成費用則是實際付的錢。"
          <p className="sheet-note dm-sources">
            "價格來源："
            <a href="https://platform.claude.com/docs/en/about-claude/pricing" rel="noopener noreferrer" target="_blank">
              "Anthropic"
            "、"
            <a href="https://developers.openai.com/api/docs/pricing" rel="noopener noreferrer" target="_blank">
              "OpenAI"
            "、"
            <a href="https://aistudio.google.com/docs/pricing" rel="noopener noreferrer" target="_blank">
              "Google"
            "（2026-12-12 查詢）"
        <p className="dm-revs">
          "謝幕上的製作數字，12/8 那天改了 11 次 （先後寫過的時數：46 → 49 → 52 → 42+ → 51+ → 52+ → 55+ → 56+） 這裡的數字，停在公開前的最後一次重算。""
    `);
  });

  it('英文、沒有費用', () => {
    expect(screen({ making: content.making, devroom: { making: { ...content.devroom.making, showCost: false } } }, 'en')).toMatchInlineSnapshot(`
      "<div className="slide-page">
        <div className="dm-models-head is-nocost" [aria-hidden]="true">
          <span>
          <span>
          <span>
            "Tokens"
        <ol className="dm-models is-nocost">
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-opus-5-5">
            <span className="dm-model-name">
              "Claude Opus 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "2.65B"
          <li className="dm-model dm-rise" data-agent="codex" data-model="gpt-6.2-sol">
            <span className="dm-model-name">
              "GPT-6.2 Sol (Codex)"
            <span className="dm-bar is-cyan">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "859M"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-fable-5-2">
            <span className="dm-model-name">
              "Claude Fable 5.2"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "717M"
          <li className="dm-model dm-rise" data-agent="gemini" data-model="gemini-4-neon">
            <span className="dm-model-name">
              "Gemini 4 Neon (Antigravity)"
            <span className="dm-bar is-lime">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "286M"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-sonnet-5-5">
            <span className="dm-model-name">
              "Claude Sonnet 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "256M"
          <li className="dm-model dm-rise" data-agent="codex" data-model="gpt-6.3-astra">
            <span className="dm-model-name">
              "GPT-6.3 Astra (Codex)"
            <span className="dm-bar is-cyan">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "38.3M"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-haiku-5-5">
            <span className="dm-model-name">
              "Claude Haiku 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "402K"
        <p className="dm-revs">
          "The development numbers in the credits changed 11 times on show day (as revised: 46 → 49 → 52 → 42+ → 51+ → 52+ → 55+ → 56+) The numbers here stop at the last recount before the game went public.""
    `);
  });

  it('只有總費用：沒有實付、沒有價格來源、沒有改版紀錄', () => {
    const making = { ...content.making, costUsd: { all: 10 }, pricing: undefined };
    expect(screen({ making, devroom: { making: { showCost: true } } })).toMatchInlineSnapshot(`
      "<div className="slide-page">
        <div className="dm-models-head" [aria-hidden]="true">
          <span>
          <span>
          <span>
            "token"
          <span>
            "預估成本"
        <ol className="dm-models">
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-opus-5-5">
            <span className="dm-model-name">
              "Claude Opus 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "26.5 億"
            <span className="dm-model-cost">
              "US$1,056"
          <li className="dm-model dm-rise" data-agent="codex" data-model="gpt-6.2-sol">
            <span className="dm-model-name">
              "GPT-6.2 Sol（Codex）"
            <span className="dm-bar is-cyan">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "8.59 億"
            <span className="dm-model-cost">
              "US$331"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-fable-5-2">
            <span className="dm-model-name">
              "Claude Fable 5.2"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "7.17 億"
            <span className="dm-model-cost">
              "US$560"
          <li className="dm-model dm-rise" data-agent="gemini" data-model="gemini-4-neon">
            <span className="dm-model-name">
              "Gemini 4 Neon（Antigravity）"
            <span className="dm-bar is-lime">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "2.86 億"
            <span className="dm-model-cost">
              "US$112"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-sonnet-5-5">
            <span className="dm-model-name">
              "Claude Sonnet 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "2.56 億"
            <span className="dm-model-cost">
              "US$59.68"
          <li className="dm-model dm-rise" data-agent="codex" data-model="gpt-6.3-astra">
            <span className="dm-model-name">
              "GPT-6.3 Astra（Codex）"
            <span className="dm-bar is-cyan">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "3834 萬"
            <span className="dm-model-cost">
              "US$50.37"
          <li className="dm-model dm-rise" data-agent="claude" data-model="claude-haiku-5-5">
            <span className="dm-model-name">
              "Claude Haiku 5.5"
            <span className="dm-bar is-gold">
              <span className="dm-bar-fill">
            <span className="dm-model-tokens">
              "40.2 萬"
            <span className="dm-model-cost">
              "US$0.12"
        <section className="dm-cost">
          <p className="dm-cost-total">
            <span>
              "全部 AI agent 的預估成本"
            <strong>
              "US$10.00"
          <p className="dm-caveat">
            "美元是照各家 API 定價換算的預估，不是實際帳單；實際用的是各自的訂閱方案。"
          <p className="sheet-note dm-sources">
            "（2026-12-12 查詢）""
    `);
  });

  it('什麼都沒有：只有一句說明', () => {
    expect(screen({ making: { version: 1 }, devroom: { making: {} } })).toMatchInlineSnapshot(`
      "<div className="slide-page">
        <p className="sheet-note">
          "水晶球裡一片霧，還看不到數字。""
    `);
  });
});
