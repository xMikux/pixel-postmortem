// @ts-check
import { defaultTreeAdapter, parse, serialize } from 'parse5';

const englishUrl = 'https://pixel-postmortem.pages.dev/en/';
const englishImage = 'https://pixel-postmortem.pages.dev/og-image-en.png';
const description = 'A pixel-art RPG about investigating a cloud breach. Explore room by room, replay events, and collect evidence to piece together what happened.';
const metadata = new Map([
  ['description', description],
  ['og:description', description],
  ['og:url', englishUrl],
  ['og:image', englishImage],
  ['og:image:alt', 'Two pixel characters flank a glowing record fragment in a lantern-lit festival plaza beneath the Pixel Postmortem logo and English subtitle.'],
  ['og:locale', 'en_US'],
  ['og:locale:alternate', 'zh_TW'],
  ['twitter:description', description],
  ['twitter:image', englishImage],
]);

/** 共用遊戲 HTML，產生爬蟲可直接讀取的英文頁。 @param {string} html */
export function englishPage(html) {
  const document = parse(html);
  const root = document.childNodes.filter(defaultTreeAdapter.isElementNode).find((node) => node.tagName === 'html');
  const head = root?.childNodes.filter(defaultTreeAdapter.isElementNode).find((node) => node.tagName === 'head');
  const lang = root?.attrs.find((attr) => attr.name === 'lang');
  if (!head || !lang) throw new Error('遊戲 HTML 缺少 head 或 html[lang]');
  lang.value = 'en';

  for (const node of head.childNodes.filter(defaultTreeAdapter.isElementNode)) {
    if (node.tagName === 'meta') {
      const key = node.attrs.find((attr) => attr.name === 'name' || attr.name === 'property')?.value;
      const value = key && metadata.get(key);
      const content = node.attrs.find((attr) => attr.name === 'content');
      if (content && value) content.value = value;
    } else if (node.tagName === 'link' && node.attrs.some((attr) => attr.name === 'rel' && attr.value === 'canonical')) {
      const href = node.attrs.find((attr) => attr.name === 'href');
      if (href) href.value = englishUrl;
    } else if (node.tagName === 'title') {
      for (const child of [...node.childNodes]) defaultTreeAdapter.detachNode(child);
      defaultTreeAdapter.insertText(node, 'Pixel Postmortem — A Cloud Breach Investigation');
    }
  }
  return serialize(document);
}
