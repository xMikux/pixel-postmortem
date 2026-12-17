// @ts-check
// 共用的小工具（值的檢查與數字夾範圍）。需要新的就加在這裡，不要在模組裡再寫一份。

/** 是不是物件（不是 null、不是陣列）；Date、類別實例也算，不只純物件：讀存檔與資料檔時先擋掉壞掉的值。 @param {unknown} value @returns {value is Record<string, unknown>} */
export const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** 存檔裡讀到的值當成物件看欄位：不是物件（含陣列）就當空物件。 @param {unknown} value @returns {Record<string, unknown>} */
export const asObject = (value) => (isObject(value) ? value : {});

/** 把數字夾進 [lo, hi]（預設 0..1）。 @param {number} value @param {number} [lo] @param {number} [hi] */
export const clamp = (value, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, value));
