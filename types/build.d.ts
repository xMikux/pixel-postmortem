export interface BuildInfo {
  commit: string;
  short: string;
  date: string;
}

declare global {
  const __BUILD__: BuildInfo;
  /**
   * 發行版單張圖的對照表（engine/assets.js）：public/assets/ 底下的原路徑 → 雜湊（WebP）、「雜湊.png」或「=內容相同的另一張的原路徑」。
   * 只有開發者的小房間會查的那些（assets/devroom/ 底下）不在這裡，在 __ASSETS_DEVROOM__。
   */
  const __ASSETS__: Record<string, string>;
  /** 發行版小房間展示圖的對照表（features/devroom/ui.js），格式同 __ASSETS__，寫成 JSON 字串；只出現在進小房間前才載的那一包程式裡。 */
  const __ASSETS_DEVROOM__: string;
  /** 發行版合成的內容檔網址（game/content-bundle.js）：開機要讀的 content/ 底下的 JSON，鍵是相對於 content/ 的路徑；進場景前才載的檔只留核心要的欄位。 */
  const __CONTENT__: string;
  /** 發行版進場景前才載的內容（game/content-bundle.js 的 LAZY_CONTENT）：包名 → 那一包的合成檔網址。 */
  const __CONTENT_CHUNKS__: Record<string, string>;
  /** 發行版的圖檔清單（main.js）：assets/manifest.json 的內容，網址已經換成帶雜湊的；開發版沒有，照舊下載。 */
  const __MANIFEST__: Record<string, unknown>;
}
