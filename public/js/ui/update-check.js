// @ts-check
import { $ } from '../engine/dom.js';
/** @import { BuildInfo } from '../../../types/build' */
/** @typedef {Pick<BuildInfo, 'commit' | 'notice' | 'zh' | 'en'>} UpdateVersion */

const CHECK_INTERVAL_MS = 10 * 60 * 1000;

/** @param {typeof fetch} fetcher @returns {Promise<UpdateVersion | undefined>} */
async function fetchVersion(fetcher) {
  try {
    const response = await fetcher('/version.json', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    if (typeof data?.commit !== 'string' || !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(data.commit)) return;
    if (typeof data.notice !== 'boolean' || typeof data.zh !== 'string' || typeof data.en !== 'string') return;
    return data;
  } catch {
    // 網路或版本資料暫時無法使用，下次再檢查。
  }
}

/** @param {string} currentCommit @param {(version: UpdateVersion) => void} show @param {typeof fetch} [fetcher] */
export function createUpdateCheck(currentCommit, show, fetcher = fetch) {
  const seen = new Set([currentCommit]);
  let checking = false;

  return async function check() {
    if (checking) return;
    checking = true;
    const version = await fetchVersion(fetcher);
    checking = false;
    if (!version || seen.has(version.commit)) return;
    seen.add(version.commit);
    if (version.notice) show(version);
  };
}

/** @param {BuildInfo} build @param {(version: UpdateVersion) => void} show */
export function watchForUpdates(build, show) {
  const { hostname, search } = location;
  if (build.short === 'dev' || navigator.webdriver || hostname === 'localhost' || hostname === '127.0.0.1') return;
  const params = new URLSearchParams(search);
  if (['mute', 'test', 'edit'].some((key) => params.getAll(key).includes('1'))) return;

  const check = createUpdateCheck(build.commit, show);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void check();
  });
  setInterval(check, CHECK_INTERVAL_MS);
}

/** @param {ReturnType<typeof import('../engine/i18n.js').createI18n>} i18n @param {() => boolean} save */
export function createUpdateNotice(i18n, save) {
  const root = $('update-notice');
  const title = $('update-heading');
  const detail = $('update-detail');
  const reload = $('update-reload');
  const close = $('update-close');
  const status = $('update-status');
  /** @type {UpdateVersion | undefined} */
  let version;
  let saveFailed = false;

  function render() {
    if (!version) return;
    const { t, lang } = i18n;
    const summary = lang === 'en' ? version.en : version.zh;
    title.textContent = summary ? t('update.title', { summary }) : t('update.available');
    title.title = title.textContent;
    detail.textContent = t(saveFailed ? 'update.saveFailed' : 'update.detail');
    reload.textContent = t('update.reload');
    close.setAttribute('aria-label', t('update.close'));
  }

  reload.addEventListener('click', () => {
    if (save()) {
      location.reload();
      return;
    }
    saveFailed = true;
    render();
    status.textContent = detail.textContent;
  });
  close.addEventListener('click', () => {
    root.hidden = true;
    version = undefined;
    status.textContent = '';
  });

  return {
    render,
    /** @param {UpdateVersion} next */
    show(next) {
      version = next;
      saveFailed = false;
      render();
      root.hidden = false;
      status.textContent = title.textContent;
    },
  };
}
