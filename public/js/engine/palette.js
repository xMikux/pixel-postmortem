// @ts-check
// 共用的調色盤：Sweetie 16 裡遊戲用到的那幾個色，跟 css/tokens.css 的 :root 變數是同一套
// （test/unit/shared-utils.test.js 會比對兩邊的值）。畫 Canvas 時用 COLORS.xxx，不要在模組裡再寫一份或寫死色碼。
// 只有某個模組用的特殊色（半透明的底、某個場景的暗色）留在那個模組，不要加進來。

/** @satisfies {Record<string, `#${string}`>} */
export const COLORS = {
  ink: '#1a1c2c',      // 底色、外框
  slate: '#333c57',    // 次一層的面
  steel: '#566c86',    // 線、停用
  mist: '#94b0c2',     // 次要文字
  paper: '#f4f4f4',    // 主要文字、對話框內框
  gold: '#ffcd75',     // 找到、進度、主要按鈕
  goldDark: '#b9893f',
  lime: '#a7f070',     // 安全、自己、血量
  green: '#38b764',    // 深一階的綠：已清除的防守格
  cyan: '#73eff7',     // 連結、工具名稱、補充說明
  navy: '#29366f',     // 強調的面
  blue: '#3b5dc9',     // 中間的藍：謊言氣泡裡的真話
  red: '#b13e53',      // 只用在偵測：掃描、警告
  redDark: '#7d2a3c',
  orange: '#ef7d57',   // 只用在偵測：亮起的偵測器光暈
  white: '#ffffff',    // tokens.css 沒有的純白（Canvas 上的高光）
};

/** 壓在畫面上的深色底（墨色 85%）：倒數字牌、沒亮的標籤、提示字的底。只有數值剛好一樣的地方共用這個。 */
export const INK_SCRIM = 'rgba(26, 28, 44, 0.85)';
