// @ts-check
export const messages = {
  'zh-TW': {
    title: '場景擺位編輯器', play: '回到遊戲', room: '房間', layer: '物件層', main: '場景', replay: '重播',
    canvas: '可拖曳的場景預覽', help: '拖中心移動物件，拖標籤調整偏移。方向鍵移動 1 px，按住 Shift 移動 10 px。',
    center: '點選中心', radius: '點選半徑', hit: 'hitRect', foot: 'foot', walk: '可走區域', label: '標籤框',
    inspector: '物件', select: '選取物件', position: '位置', offset: '標籤偏移', empty: '此物件層沒有物件',
    spacing: '間距檢查', rules: '中心 ≥ {gap} px · 鍵盤 ≥ {key}% · 點選 ≥ {tap}%',
    reach: '鍵盤 reach {reach} px · tapRadius {radius} px', passed: '已通過間距檢查',
    keyboard: '鍵盤', tap: '點選', near: '最近中心', noStand: '0 個可站格點',
    pair: '與 {id} 相距 {gap} px，點選範圍重疊', images: '與 {id} 的圖重疊 {pixels} 像素',
    diff: '變更差異', clean: '尚未變更此房間', changed: '{n} 個物件已變更',
    copy: '複製 JSON 片段', download: '下載 scene.json', copied: '已複製 JSON 片段',
    copyFallback: '已選取 JSON，請用系統快捷鍵複製', downloaded: '已匯出場景檔',
  },
  en: {
    title: 'Scene layout editor', play: 'Back to game', room: 'Room', layer: 'Object layer', main: 'Scene', replay: 'Replay',
    canvas: 'Draggable scene preview', help: 'Drag a center to move an object or drag its label to offset it. Arrow keys move 1 px. Hold Shift for 10 px.',
    center: 'Tap center', radius: 'Tap radius', hit: 'hitRect', foot: 'foot', walk: 'Walkable area', label: 'Label box',
    inspector: 'Objects', select: 'Select object', position: 'Position', offset: 'Label offset', empty: 'This layer has no objects',
    spacing: 'Spacing checks', rules: 'Centers ≥ {gap} px · Keyboard ≥ {key}% · Tap ≥ {tap}%',
    reach: 'Keyboard reach {reach} px · tapRadius {radius} px', passed: 'All spacing checks pass',
    keyboard: 'Keyboard', tap: 'Tap', near: 'Nearest center', noStand: '0 walkable samples',
    pair: '{id} is {gap} px away with overlapping tap areas', images: '{id} overlaps by {pixels} image pixels',
    diff: 'Changes', clean: 'This room has no edits', changed: '{n} objects changed',
    copy: 'Copy JSON fragment', download: 'Download scene.json', copied: 'JSON fragment copied',
    copyFallback: 'JSON selected. Use your system shortcut to copy it.', downloaded: 'Scene file exported',
  },
};
