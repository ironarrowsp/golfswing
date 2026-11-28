/**
 * Formatting, label constants, and HTML escaping helpers.
 */

export const CLUB_LABELS = {
  driver: 'ドライバー',
  wood: 'FW / UT',
  iron: 'アイアン',
  wedge: 'ウェッジ',
  putter: 'パター',
};

export const ANGLE_LABELS = {
  dtl: '後方 (DTL)',
  faceon: '正面 (Face-On)',
};

export const PHASE_LABELS = {
  P1: 'P1 アドレス',
  P2: 'P2 始動',
  P3: 'P3 ハーフバック',
  P4: 'P4 トップ',
  P5: 'P5 切り返し',
  P6: 'P6 ダウン',
  P7: 'P7 インパクト',
  P8: 'P8 フォロー',
  P9: 'P9 フィニッシュ',
};

const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

export function toDateKey(input = Date.now()) {
  const d = input instanceof Date ? input : new Date(input);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatJapaneseDate(dateKey) {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey || '';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = WEEKDAYS_JA[dt.getDay()];
  return `${y}年${m}月${d}日 (${dow})`;
}

export function formatTimeOfDay(ms) {
  const dt = new Date(ms);
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

export function formatTimecode(seconds, fps = 60) {
  const s = Math.max(0, Number(seconds) || 0);
  const frame = Math.round(s * fps);
  return `${s.toFixed(2)}s (${frame}f)`;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.round(bytes / 1024)} KB`;
  return `${mb.toFixed(1)} MB`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateId(prefix = 'swing') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}
