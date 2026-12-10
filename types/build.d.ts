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
}
