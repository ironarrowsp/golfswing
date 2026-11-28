import {
  getAllSwings,
  getStorageEstimate,
  initDB,
  saveSwing,
  seedDemoSwingsIfEmpty,
  updateSwing,
} from './db.js';
import { getActiveSwing, getState, loadSettings, saveSettings, setState, subscribe } from './state.js';
import { mountAiCoachView } from './ui/aiCoachView.js';
import { mountAnalyzeView } from './ui/analyzeView.js';
import { mountCompareView } from './ui/compareView.js';
import { mountLibraryView } from './ui/libraryView.js';
import { ANGLE_LABELS, formatBytes, generateId, toDateKey } from './utils/format.js';

function showToast(message) {
  const region = document.getElementById('toast-region');
  if (!region) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  region.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

async function generateVideoThumbnail(blob) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    const url = URL.createObjectURL(blob);
    video.src = url;

    const cleanup = () => URL.revokeObjectURL(url);
    let captured = false;
    video.onloadeddata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        video.currentTime = 1e6;
      } else {
        video.currentTime = Math.min(0.15, (video.duration || 1) * 0.1);
      }
    };
    video.onseeked = () => {
      if (!captured && (!Number.isFinite(video.duration) || video.currentTime > (video.duration || 0) * 0.9)) {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2.5;
        captured = true;
        video.currentTime = Math.min(0.15, dur * 0.1);
        return;
      }
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 180;
        canvas.height = 225;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? Number(video.duration) : 2.5;
        cleanup();
        resolve({ dataUrl, duration: dur });
      } catch {
        cleanup();
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? Number(video.duration) : 2.5;
        resolve({ dataUrl: '', duration: dur });
      }
    };
    video.onerror = () => {
      cleanup();
      resolve({ dataUrl: '', duration: 2.5 });
    };
  });
}

function updateHeader() {
  const swing = getActiveSwing();
  const subtitle = document.getElementById('header-active-subtitle');
  const angleBadge = document.getElementById('header-angle-badge');
  if (swing) {
    subtitle.textContent = `${swing.title} (${swing.recordedDate})`;
    angleBadge.textContent = ANGLE_LABELS[swing.angle] || swing.angle;
  } else {
    subtitle.textContent = 'スイングを追加してください';
    angleBadge.textContent = '未選択';
  }
}

async function bootstrap() {
  await initDB();
  let swings = await seedDemoSwingsIfEmpty(false);
  setState({
    swings,
    activeSwingId: swings[0]?.id || null,
  });

  // Check server health quietly
  fetch('/api/health')
    .then((r) => (r.ok ? r.json() : null))
    .then((health) => {
      if (health) setState({ serverHealth: health });
    })
    .catch(() => {});

  const analyzePane = document.getElementById('view-analyze');
  const comparePane = document.getElementById('view-compare');
  const aiPane = document.getElementById('view-ai');
  const libraryPane = document.getElementById('view-library');

  let views = {};

  function switchTab(tab, opts = {}) {
    views.analyze?.pause();
    views.compare?.pause();

    setState({ activeTab: tab });
    const panes = { analyze: analyzePane, compare: comparePane, ai: aiPane, library: libraryPane };
    for (const [k, el] of Object.entries(panes)) {
      const active = k === tab;
      el.hidden = !active;
      el.classList.toggle('is-active', active);
    }
    document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.tab === tab);
    });

    if (tab === 'analyze') views.analyze.onActivate(opts.jumpTime ?? null);
    else if (tab === 'compare') views.compare.onActivate();
    else if (tab === 'ai') views.ai.onActivate(Boolean(opts.autoRun));
    else if (tab === 'library') views.library.onActivate();
  }

  function onSwingChanged() {
    updateHeader();
    views.analyze?.onSwingChanged();
    views.compare?.onSwingChanged();
    views.ai?.onSwingChanged();
    views.library?.refresh();
  }

  // Import Modal & Guided Camera Recorder
  const importModal = document.getElementById('modal-import');
  const importDate = document.getElementById('import-date');
  const importTitle = document.getElementById('import-title');
  const importAngle = document.getElementById('import-angle');
  const importClub = document.getElementById('import-club');
  const importNotes = document.getElementById('import-notes');
  const importSaveBtn = document.getElementById('btn-save-import');
  const selectedFilePill = document.getElementById('import-selected-file');
  const guidedPanel = document.getElementById('guided-cam-panel');
  const guidedVideo = document.getElementById('guided-cam-video');
  const guidedStatus = document.getElementById('guided-cam-status');
  const guidedRecBadge = document.getElementById('guided-rec-badge');
  const guidedStartBtn = document.getElementById('btn-guided-start');
  const guidedStopBtn = document.getElementById('btn-guided-stop');

  let pendingBlob = null;
  let camStream = null;
  let recorder = null;
  let recChunks = [];
  let facingMode = 'environment';

  function stopCameraStream() {
    if (camStream) {
      camStream.getTracks().forEach((t) => t.stop());
      camStream = null;
    }
    guidedVideo.srcObject = null;
    guidedRecBadge.hidden = true;
    guidedStartBtn.disabled = false;
    guidedStopBtn.disabled = true;
  }

  async function startGuidedCamera() {
    stopCameraStream();
    try {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } },
        audio: false,
      });
      guidedVideo.srcObject = camStream;
      guidedStatus.textContent = 'ガイド線に姿勢を合わせて「録画開始」を押してください';
    } catch {
      guidedStatus.textContent = 'ブラウザカメラを起動できませんでした。「カメラで撮影」をお使いください。';
    }
  }

  function openImportModal() {
    pendingBlob = null;
    importSaveBtn.disabled = true;
    selectedFilePill.hidden = true;
    guidedPanel.hidden = true;
    stopCameraStream();
    importDate.value = toDateKey();
    importTitle.value = '';
    importNotes.value = '';
    importModal.showModal();
  }

  function handleSelectedBlob(blob, label) {
    pendingBlob = blob;
    selectedFilePill.textContent = `選択済み: ${label} (${formatBytes(blob.size)})`;
    selectedFilePill.hidden = false;
    importSaveBtn.disabled = false;
    if (!importTitle.value.trim()) {
      importTitle.value = `練習スイング (${ANGLE_LABELS[importAngle.value] || '後方'})`;
    }
  }

  document.getElementById('input-camera-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleSelectedBlob(file, file.name || 'カメラ動画');
    e.target.value = '';
  });
  document.getElementById('input-gallery-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleSelectedBlob(file, file.name || 'ギャラリー動画');
    e.target.value = '';
  });

  document.getElementById('btn-toggle-guided-cam').addEventListener('click', () => {
    guidedPanel.hidden = !guidedPanel.hidden;
    if (!guidedPanel.hidden) startGuidedCamera();
    else stopCameraStream();
  });

  document.getElementById('btn-guided-flip').addEventListener('click', () => {
    facingMode = facingMode === 'environment' ? 'user' : 'environment';
    startGuidedCamera();
  });

  guidedStartBtn.addEventListener('click', () => {
    if (!camStream || typeof MediaRecorder === 'undefined') return;
    recChunks = [];
    const mimeCandidates = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
    recorder = mime ? new MediaRecorder(camStream, { mimeType: mime }) : new MediaRecorder(camStream);
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) recChunks.push(ev.data);
    };
    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mime || 'video/webm';
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(recChunks, { type: actualMime });
      handleSelectedBlob(blob, `ガイド撮影スイング.${ext}`);
      guidedRecBadge.hidden = true;
      guidedStartBtn.disabled = false;
      guidedStopBtn.disabled = true;
    };
    recorder.start();
    guidedRecBadge.hidden = false;
    guidedStartBtn.disabled = true;
    guidedStopBtn.disabled = false;
  });

  guidedStopBtn.addEventListener('click', () => {
    if (recorder && recorder.state === 'recording') recorder.stop();
  });

  document.getElementById('form-import').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!pendingBlob) return;
    const { dataUrl, duration } = await generateVideoThumbnail(pendingBlob);
    const id = generateId('swing');
    const record = {
      id,
      title: importTitle.value.trim() || `練習スイング (${ANGLE_LABELS[importAngle.value]})`,
      recordedDate: importDate.value || toDateKey(),
      createdAt: Date.now(),
      angle: importAngle.value,
      club: importClub.value,
      fps: getState().settings.defaultFps || 60,
      duration,
      anchorTime: 0.35,
      isDemo: false,
      videoBlob: pendingBlob,
      thumbnailDataUrl: dataUrl,
      notes: importNotes.value.trim(),
      drawings: [],
      guides: null,
      aiReport: null,
    };
    await saveSwing(record);
    swings = await getAllSwings();
    setState({ swings, activeSwingId: id });
    stopCameraStream();
    importModal.close();
    onSwingChanged();
    switchTab('analyze');
    showToast('スイング動画を保存しました');
  });

  // Edit Modal
  const editModal = document.getElementById('modal-edit-swing');
  function openEditModal(id) {
    const s = getState().swings.find((x) => x.id === id);
    if (!s) return;
    document.getElementById('edit-swing-id').value = s.id;
    document.getElementById('edit-swing-title').value = s.title;
    document.getElementById('edit-swing-date').value = s.recordedDate;
    document.getElementById('edit-swing-angle').value = s.angle;
    document.getElementById('edit-swing-club').value = s.club;
    document.getElementById('edit-swing-notes').value = s.notes || '';
    editModal.showModal();
  }

  document.getElementById('form-edit-swing').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = document.getElementById('edit-swing-id').value;
    const patch = {
      title: document.getElementById('edit-swing-title').value.trim(),
      recordedDate: document.getElementById('edit-swing-date').value,
      angle: document.getElementById('edit-swing-angle').value,
      club: document.getElementById('edit-swing-club').value,
      notes: document.getElementById('edit-swing-notes').value.trim(),
    };
    await updateSwing(id, patch);
    setState({ swings: await getAllSwings() });
    editModal.close();
    onSwingChanged();
    showToast('スイング情報を更新しました');
  });

  // Settings Modal
  const settingsModal = document.getElementById('modal-settings');
  const offlineStatusBox = document.getElementById('settings-offline-status');
  const precacheBtn = document.getElementById('btn-offline-precache');
  const forceUpdateBtn = document.getElementById('btn-force-update');

  const PRO_OFFLINE_VIDEOS = [
    './assets/pro/rory_dtl_driver.mp4',
    './assets/pro/rory_faceon_driver.mp4',
    './assets/pro/rory_dtl_iron.mp4',
    './assets/pro/rory_faceon_iron.mp4',
  ];
  const PRO_OFFLINE_POSES = [
    './assets/pro/rory_dtl_driver_poses.json',
    './assets/pro/rory_faceon_driver_poses.json',
    './assets/pro/rory_dtl_iron_poses.json',
    './assets/pro/rory_faceon_iron_poses.json',
  ];

  async function refreshOfflineStatus() {
    if (!offlineStatusBox) return;
    const netLabel = navigator.onLine ? 'オンライン' : 'オフライン';
    if (!('caches' in window)) {
      offlineStatusBox.textContent = `通信: ${netLabel} ／ キャッシュAPI非対応ブラウザ`;
      return;
    }
    let cachedCount = 0;
    for (const url of PRO_OFFLINE_VIDEOS) {
      const hit = await caches.match(url);
      if (hit) cachedCount += 1;
    }
    const readyLabel =
      cachedCount === PRO_OFFLINE_VIDEOS.length
        ? `準備完了（プロ動画 ${cachedCount}/${PRO_OFFLINE_VIDEOS.length}本キャッシュ済）`
        : `未完了（プロ動画 ${cachedCount}/${PRO_OFFLINE_VIDEOS.length}本）— Wi-Fiで下の保存ボタンを押してください`;
    offlineStatusBox.textContent = `通信: ${netLabel} ／ オフライン保存: ${readyLabel}`;
  }

  async function openSettingsModal() {
    const s = loadSettings();
    document.getElementById('settings-gemini-key').value = s.geminiApiKey;
    document.getElementById('settings-gemini-model').value = s.geminiModel;
    document.getElementById('settings-default-fps').value = String(s.defaultFps);
    const est = await getStorageEstimate();
    const infoBox = document.getElementById('settings-storage-info');
    infoBox.textContent = est
      ? `端末ストレージ使用量: ${formatBytes(est.usage || 0)} / 上限目安 ${formatBytes(est.quota || 0)}（保存動画数: ${getState().swings.length}本）`
      : `保存動画数: ${getState().swings.length}本`;
    await refreshOfflineStatus();
    settingsModal.showModal();
  }

  precacheBtn?.addEventListener('click', async () => {
    if (!('caches' in window)) {
      showToast('このブラウザはオフラインキャッシュに対応していません');
      return;
    }
    precacheBtn.disabled = true;
    const origLabel = precacheBtn.textContent;
    try {
      const keys = await caches.keys();
      const targetKey = keys.find((k) => k.startsWith('golfswing-')) || 'golfswing-offline';
      const cache = await caches.open(targetKey);
      const allAssets = [...PRO_OFFLINE_VIDEOS, ...PRO_OFFLINE_POSES];
      let done = 0;
      for (const url of allAssets) {
        done += 1;
        precacheBtn.textContent = `保存中 (${done}/${allAssets.length})...`;
        const hit = await cache.match(url);
        if (!hit) {
          const resp = await fetch(url, { cache: 'reload' });
          if (resp.ok) {
            await cache.put(url, resp.clone());
          }
        }
      }
      await refreshOfflineStatus();
      showToast('練習場・ラウンド用のオフライン保存が完了しました（プロ動画4/4本）');
    } catch {
      showToast('オフライン保存に失敗しました。通信環境を確認してください');
    } finally {
      precacheBtn.disabled = false;
      precacheBtn.textContent = origLabel;
    }
  });

  forceUpdateBtn?.addEventListener('click', async () => {
    forceUpdateBtn.disabled = true;
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting) {
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          }
        }
      }
      showToast('最新版を読み込みます...');
      setTimeout(() => window.location.reload(), 300);
    } catch {
      forceUpdateBtn.disabled = false;
      showToast('更新確認に失敗しました（オフラインの可能性があります）');
    }
  });

  document.getElementById('form-settings').addEventListener('submit', (e) => {
    e.preventDefault();
    const next = {
      geminiApiKey: document.getElementById('settings-gemini-key').value.trim(),
      geminiModel: document.getElementById('settings-gemini-model').value,
      defaultFps: Number(document.getElementById('settings-default-fps').value) || 60,
    };
    saveSettings(next);
    setState({ settings: next });
    settingsModal.close();
    views.ai?.onSwingChanged();
    showToast('設定を保存しました');
  });

  document.getElementById('btn-reseed-demos').addEventListener('click', async () => {
    const updated = await seedDemoSwingsIfEmpty(true);
    setState({ swings: updated, activeSwingId: updated[0]?.id || null });
    settingsModal.close();
    onSwingChanged();
    showToast('デモスイングを再生成しました');
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.closeModal;
      if (id === 'modal-import') stopCameraStream();
      document.getElementById(id)?.close();
    });
  });

  document.getElementById('btn-open-import').addEventListener('click', openImportModal);
  document.getElementById('btn-open-settings').addEventListener('click', openSettingsModal);

  const callbacks = {
    switchTab,
    onSwingChanged,
    openImportModal,
    openEditModal,
    showToast,
    getAnalyzeAdapter: () => views.analyze?.getMediaAdapter(),
    jumpToAnalyzeTime: (t) => switchTab('analyze', { jumpTime: t }),
  };

  views = {
    analyze: mountAnalyzeView(analyzePane, callbacks),
    compare: mountCompareView(comparePane, callbacks),
    ai: mountAiCoachView(aiPane, callbacks),
    library: mountLibraryView(libraryPane, callbacks),
  };

  document.querySelectorAll('.bottom-nav .nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  subscribe(updateHeader);
  updateHeader();
  switchTab('analyze');

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bootstrap();
