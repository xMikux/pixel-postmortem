export interface BuildInfo {
  commit: string;
  short: string;
  date: string;
  notice: boolean;
  zh: string;
  en: string;
}

declare global {
  const __BUILD__: BuildInfo;
  /** 發行版單張圖的對照表（engine/assets.js）：public/assets/ 底下的原路徑 → 雜湊（WebP）或「雜湊.png」。 */
  const __ASSETS__: Record<string, string>;
}
