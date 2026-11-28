import { toDateKey } from './utils/format.js';

const DB_NAME = 'GolfSwingStudioDB';
const DB_VERSION = 1;
const STORE_SWINGS = 'swings';
const STORE_CUSTOM_PRO = 'customProVideos';

let dbPromise = null;

export function initDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_SWINGS)) {
        const store = db.createObjectStore(STORE_SWINGS, { keyPath: 'id' });
        store.createIndex('byDate', 'recordedDate', { unique: false });
        store.createIndex('byCreatedAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CUSTOM_PRO)) {
        db.createObjectStore(STORE_CUSTOM_PRO, { keyPath: 'slotKey' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function runTx(storeName, mode, operation) {
  return initDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = operation(store);
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error || req?.error);
      }),
  );
}

export async function getAllSwings() {
  const list = await runTx(STORE_SWINGS, 'readonly', (store) => store.getAll());
  return (list || []).sort((a, b) => (b.recordedDate || '').localeCompare(a.recordedDate || '') || b.createdAt - a.createdAt);
}

export function getSwing(id) {
  return runTx(STORE_SWINGS, 'readonly', (store) => store.get(id));
}

export function saveSwing(record) {
  return runTx(STORE_SWINGS, 'readwrite', (store) => store.put(record));
}

export async function updateSwing(id, patch) {
  const existing = await getSwing(id);
  if (!existing) return null;
  const updated = { ...existing, ...patch, updatedAt: Date.now() };
  await saveSwing(updated);
  return updated;
}

export function deleteSwing(id) {
  return runTx(STORE_SWINGS, 'readwrite', (store) => store.delete(id));
}

export function getCustomProVideo(slotKey) {
  return runTx(STORE_CUSTOM_PRO, 'readonly', (store) => store.get(slotKey));
}

export function saveCustomProVideo(slotKey, blob, meta = {}) {
  return runTx(STORE_CUSTOM_PRO, 'readwrite', (store) =>
    store.put({
      slotKey,
      blob,
      updatedAt: Date.now(),
      ...meta,
    }),
  );
}

export function deleteCustomProVideo(slotKey) {
  return runTx(STORE_CUSTOM_PRO, 'readwrite', (store) => store.delete(slotKey));
}

export async function getStorageEstimate() {
  if (navigator.storage && navigator.storage.estimate) {
    try {
      return await navigator.storage.estimate();
    } catch {
      return null;
    }
  }
  return null;
}

function createDemoThumbnailDataUrl(angle) {
  const canvas = document.createElement('canvas');
  canvas.width = 180;
  canvas.height = 225;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const grad = ctx.createLinearGradient(0, 0, 0, 225);
  grad.addColorStop(0, '#0f1c29');
  grad.addColorStop(1, '#070c12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 180, 225);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(90, 24);
  ctx.lineTo(90, 200);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (angle === 'dtl') {
    ctx.arc(78, 66, 11, 0, Math.PI * 2);
    ctx.moveTo(78, 78);
    ctx.lineTo(66, 134);
    ctx.lineTo(74, 188);
    ctx.moveTo(78, 92);
    ctx.lineTo(122, 178);
  } else {
    ctx.arc(92, 62, 11, 0, Math.PI * 2);
    ctx.moveTo(92, 74);
    ctx.lineTo(88, 132);
    ctx.moveTo(88, 132);
    ctx.lineTo(68, 190);
    ctx.moveTo(88, 132);
    ctx.lineTo(110, 190);
  }
  ctx.stroke();

  ctx.fillStyle = '#10b981';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(angle === 'dtl' ? '後方 DTL' : '正面 Face-On', 12, 22);
  return canvas.toDataURL('image/png');
}

export async function seedDemoSwingsIfEmpty(force = false) {
  const existing = await getAllSwings();
  if (!force && existing.length > 0) return existing;

  const today = toDateKey();
  const yesterday = toDateKey(Date.now() - 86400000);
  const now = Date.now();

  const demos = [
    {
      id: 'demo_user_dtl',
      title: 'サンプル練習スイング（後方 DTL）',
      recordedDate: today,
      createdAt: now,
      angle: 'dtl',
      club: 'driver',
      fps: 60,
      duration: 2.35,
      anchorTime: 0.45,
      isDemo: true,
      kinematicProfileId: 'demo_amateur_dtl',
      thumbnailDataUrl: createDemoThumbnailDataUrl('dtl'),
      notes: 'アーリーエクステンションとアウトサイドイン傾向を体感できるサンプル',
      drawings: [],
      guides: null,
      poseCache: null,
      aiReport: null,
    },
    {
      id: 'demo_user_faceon',
      title: 'サンプル練習スイング（正面 Face-On）',
      recordedDate: yesterday,
      createdAt: now - 86400000,
      angle: 'faceon',
      club: 'iron',
      fps: 60,
      duration: 2.35,
      anchorTime: 0.45,
      isDemo: true,
      kinematicProfileId: 'demo_amateur_faceon_iron',
      thumbnailDataUrl: createDemoThumbnailDataUrl('faceon'),
      notes: 'スウェイとアーリーリリースを解析できる正面サンプル',
      drawings: [],
      guides: null,
      poseCache: null,
      aiReport: null,
    },
  ];

  for (const item of demos) {
    await saveSwing(item);
  }
  return getAllSwings();
}
