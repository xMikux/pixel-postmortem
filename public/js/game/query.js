// @ts-check

/** 網址可帶同名參數，只要其中一個符合就算。 @param {URLSearchParams} params @param {string} key @param {string} value */
export function hasQueryValue(params, key, value) {
  return params.getAll(key).includes(value);
}

/** 測試網址停用遊戲事件和即時統計。 @param {string} search */
export function trackingDisabled(search) {
  const params = new URLSearchParams(search);
  return hasQueryValue(params, 'track', '0') || ['mute', 'test', 'edit'].some((key) => hasQueryValue(params, key, '1'));
}
