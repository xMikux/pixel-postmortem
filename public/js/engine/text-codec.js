// @ts-check
const prefix = '~px1:';
const mask = 0xa7;

/** @param {string} text */
export function encodeText(text) {
  const bytes = new TextEncoder().encode(text);
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte ^ mask)).join('');
  return prefix + btoa(binary);
}

/** @param {string} text */
export function decodeText(text) {
  if (!text.startsWith(prefix)) return text;
  const bytes = Uint8Array.from(atob(text.slice(prefix.length)), (char) => char.charCodeAt(0) ^ mask);
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
}
