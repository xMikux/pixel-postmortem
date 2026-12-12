// @ts-check
/* global __BUILD__:readonly */

/** @type {import('../../../types/build').BuildInfo} */
export const buildInfo = typeof __BUILD__ === 'undefined'
  ? { commit: '', short: 'dev', date: '' }
  : __BUILD__;
