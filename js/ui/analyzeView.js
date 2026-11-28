import { SWING_PROFILES } from '../data/proSwings.js';
import { updateSwing } from '../db.js';
import { GUIDE_LABELS, OverlayCanvas } from '../engine/overlayCanvas.js';
import { createMediaAdapter } from '../engine/playbackController.js';
import {
  buildVideoPoseTrack,
  detectPoseOnVideoFrame,
  interpolatePoseTrack,
} from '../engine/poseEstimator.js';
import { getActiveSwing, getState, setState, updateOverlayConfig } from '../state.js';
import { ANGLE_LABELS, escapeHtml, formatTimecode } from '../utils/format.js';

const COLORS = ['#facc15', '#38bdf8', '#22c55e', '#f43f5e', '#f97316', '#ffffff'];
const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1.0];

export function mountAnalyzeView(container, callbacks) {
  let adapter = null;
  let overlay = null;
  let loadedSwingId = null;
  let manualPoseJoints = null;
  let activePoseTrack = null;
  let trackGen = 0;
  let loopA = null;
  let loopB = null;
  let scrubberDragging = false;
  let jogDragging = false;
  let jogLastX = 0;

  container.innerHTML = `
    <div class="panel">
      <div class="panel-row" style="flex-wrap: nowrap;">
        <select id="analyze-swing-select" class="btn btn-sm swing-select"></select>
        <div class="segmented" id="analyze-angle-switch" style="flex-shrink: 0;">
          <button type="button" data-angle="dtl">後方 DTL</button>
          <button type="button" data-angle="faceon">正面</button>
        </div>
      </div>
    </div>

    <div class="analyze-desktop-grid">
      <div class="stage-card">
        <div class="stage-viewport" id="analyze-stage-viewport">
          <video id="analyze-video" class="stage-media" playsinline muted hidden></video>
          <canvas id="analyze-kinematic-canvas" class="stage-media"></canvas>
          <canvas id="analyze-overlay-canvas" class="stage-overlay-canvas"></canvas>
          <div class="stage-hud-top">
            <span id="analyze-phase-pill" class="hud-pill">P1 アドレス</span>
            <span id="analyze-time-pill" class="hud-pill">0.00s (0f)</span>
          </div>
        </div>

        <div class="panel" style="border: 0; border-top: 1px solid var(--border); border-radius: 0;">
          <div class="scrubber-wrap">
            <input type="range" id="analyze-scrubber" class="scrubber-range" min="0" max="2.35" step="0.005" value="0">
            <div class="phase-jump-row" id="analyze-phase-pills"></div>
          </div>

          <div id="analyze-jog-wheel" class="jog-wheel" title="左右にドラッグして精密コマ送り">
            <span class="jog-wheel-label">◀ 精密ジョグ（左右スワイプ） ▶</span>
          </div>

          <div class="transport-row">
            <div class="transport-buttons">
              <button type="button" id="btn-analyze-start" class="btn btn-sm" title="先頭へ">⏮</button>
              <button type="button" id="btn-analyze-rewind" class="btn btn-sm" title="0.5秒巻き戻し">⏪</button>
              <button type="button" id="btn-analyze-prevf" class="btn btn-sm">-1f</button>
              <button type="button" id="btn-analyze-play" class="btn btn-primary btn-sm">▶ 再生</button>
              <button type="button" id="btn-analyze-nextf" class="btn btn-sm">+1f</button>
              <button type="button" id="btn-analyze-ab" class="btn btn-sm" title="A-B区間ループ">A-B</button>
            </div>
            <div class="speed-pills" id="analyze-speed-pills"></div>
          </div>
        </div>
      </div>

      <div class="dock-panel" id="analyze-tool-dock">
        <div class="dock-tabs" id="analyze-dock-tabs">
          <button type="button" class="dock-tab is-active" data-dock="guides">📐 基準・軸</button>
          <button type="button" class="dock-tab" data-dock="draw">✏️ 描画・角度</button>
          <button type="button" class="dock-tab" data-dock="actions">⚡ 比較・AI</button>
        </div>

        <!-- Dock 1: ワンタッチ基準線 & 身体・軸ライン -->
        <div class="dock-body" data-dock-panel="guides">
          <div class="panel-row">
            <div style="display: flex; gap: 4px; flex-wrap: wrap;">
              <button type="button" id="btn-toggle-guides" class="chip is-active">📏 基準線 ON</button>
              <button type="button" id="btn-toggle-labels" class="chip is-active">🏷 数値 ON</button>
              <button type="button" id="btn-autofit-guides" class="btn btn-sm">自動フィット</button>
              <button type="button" id="btn-detect-pose" class="chip">🪄 AI姿勢</button>
            </div>
          </div>
          <div class="chip-strip" id="analyze-guide-chips"></div>
          <div class="chip-strip" id="analyze-bodypart-chips">
            <button type="button" class="chip is-active" data-part="head"><span class="part-dot" style="background:var(--part-head)"></span>頭</button>
            <button type="button" class="chip is-active" data-part="upper"><span class="part-dot" style="background:var(--part-upper)"></span>上半身</button>
            <button type="button" class="chip is-active" data-part="lower"><span class="part-dot" style="background:var(--part-lower)"></span>下半身</button>
            <button type="button" class="chip is-active" data-part="axis"><span class="part-dot" style="background:var(--part-axis)"></span>軸ライン</button>
          </div>
        </div>

        <!-- Dock 2: 描画・角度計測ツールバー -->
        <div class="dock-body" data-dock-panel="draw" hidden>
          <div class="chip-strip" id="analyze-draw-tools">
            <button type="button" class="chip is-active" data-tool="select">✋ 選択</button>
            <button type="button" class="chip" data-tool="line">╱ 直線</button>
            <button type="button" class="chip" data-tool="angle">∠ 角度(3点)</button>
            <button type="button" class="chip" data-tool="circle">◯ 円</button>
            <button type="button" class="chip" data-tool="pen">✏ ペン</button>
            <button type="button" class="chip" data-tool="calibrate">📍 関節調整</button>
          </div>
          <div class="panel-row">
            <div class="swatch-row" id="analyze-swatches"></div>
            <span id="analyze-spen-badge" class="badge badge-spen" hidden>✒ S Pen</span>
            <div style="display: flex; gap: 4px;">
              <button type="button" id="btn-draw-undo" class="btn btn-sm">↩</button>
              <button type="button" id="btn-draw-redo" class="btn btn-sm">↪</button>
              <button type="button" id="btn-draw-clear" class="btn btn-sm">🗑 消去</button>
            </div>
          </div>
        </div>

        <!-- Dock 3: クイック連携 -->
        <div class="dock-body" data-dock-panel="actions" hidden>
          <div class="panel-row">
            <button type="button" id="btn-goto-compare" class="btn btn-secondary" style="flex:1;">⚔️ プロと比較する</button>
            <button type="button" id="btn-goto-ai" class="btn btn-primary" style="flex:1;">🧠 AIスイング診断</button>
          </div>
          <p class="helper-text">現在のスイングをそのままプロ比較またはAI診断へ引き継ぎます。</p>
        </div>
      </div>
    </div>
  `;

  const videoEl = container.querySelector('#analyze-video');
  const kinCanvas = container.querySelector('#analyze-kinematic-canvas');
  const ovCanvas = container.querySelector('#analyze-overlay-canvas');
  const swingSelect = container.querySelector('#analyze-swing-select');
  const scrubber = container.querySelector('#analyze-scrubber');
  const phasePill = container.querySelector('#analyze-phase-pill');
  const timePill = container.querySelector('#analyze-time-pill');
  const playBtn = container.querySelector('#btn-analyze-play');
  const spenBadge = container.querySelector('#analyze-spen-badge');
  const abBtn = container.querySelector('#btn-analyze-ab');

  overlay = new OverlayCanvas(ovCanvas, {
    getContentRect: () => adapter?.getContentRect(),
    onPointerTypeDetected: (pt) => {
      spenBadge.hidden = pt !== 'pen';
    },
    onDrawingsChange: async (drawings) => {
      const swing = getActiveSwing();
      if (swing) {
        swing.drawings = drawings;
        await updateSwing(swing.id, { drawings });
      }
    },
    onGuidesChange: async (guides) => {
      const swing = getActiveSwing();
      if (swing) {
        swing.guides = guides;
        await updateSwing(swing.id, { guides });
      }
    },
    onJointCalibrated: (key, pt) => {
      if (manualPoseJoints) manualPoseJoints[key] = pt;
      if (activePoseTrack?.frames?.length) {
        const curT = adapter?.getTime() || 0;
        let best = activePoseTrack.frames[0];
        let bestDiff = Math.abs(best.t - curT);
        for (const fr of activePoseTrack.frames) {
          const d = Math.abs(fr.t - curT);
          if (d < bestDiff) {
            best = fr;
            bestDiff = d;
          }
        }
        if (best?.joints) best.joints[key] = pt;
        if (curT < 0.25 && activePoseTrack.addressJoints) {
          activePoseTrack.addressJoints[key] = pt;
        }
      }
    },
  });

  function renderSwatches() {
    const { drawColor } = getState();
    const wrap = container.querySelector('#analyze-swatches');
    wrap.innerHTML = COLORS.map(
      (c) =>
        `<button type="button" class="swatch ${c === drawColor ? 'is-active' : ''}" data-color="${c}" style="background:${c}" aria-label="色 ${c}"></button>`,
    ).join('');
  }

  function renderSpeedPills() {
    const { playbackRate } = getState();
    const wrap = container.querySelector('#analyze-speed-pills');
    wrap.innerHTML = SPEEDS.map(
      (s) => `<button type="button" class="speed-pill ${s === playbackRate ? 'is-active' : ''}" data-speed="${s}">${s}x</button>`,
    ).join('');
  }

  function renderGuideChips() {
    const swing = getActiveSwing();
    const angle = swing?.angle || 'dtl';
    const { overlayConfig } = getState();
    const keys =
      angle === 'faceon'
        ? ['centerAxis', 'leadWall', 'trailWall', 'ballLine', 'headBox']
        : ['shaftPlane', 'elbowPlane', 'buttLine', 'spineGuide', 'headBox'];

    const wrap = container.querySelector('#analyze-guide-chips');
    wrap.innerHTML = keys
      .map((k) => {
        const active = overlayConfig.activeGuides[k];
        return `<button type="button" class="chip ${active ? 'is-active' : ''}" data-guide="${k}">${escapeHtml(GUIDE_LABELS[k])}</button>`;
      })
      .join('');

    const toggleBtn = container.querySelector('#btn-toggle-guides');
    toggleBtn.classList.toggle('is-active', overlayConfig.guidesEnabled);
    toggleBtn.textContent = overlayConfig.guidesEnabled ? '📏 基準線 ON' : '📏 基準線 OFF';

    const labelBtn = container.querySelector('#btn-toggle-labels');
    if (labelBtn) {
      const show = overlayConfig.showLabels !== false;
      labelBtn.classList.toggle('is-active', show);
      labelBtn.textContent = show ? '🏷 数値 ON' : '🏷 数値 OFF';
    }
  }

  function renderPhasePills() {
    const swing = getActiveSwing();
    const profile = swing?.kinematicProfileId ? SWING_PROFILES[swing.kinematicProfileId] : null;
    const dur = adapter?.getDuration() || swing?.duration || 2.35;
    const phases = profile?.phases || {
      P1: 0,
      P2: dur * 0.19,
      P4: dur * 0.46,
      P6: dur * 0.56,
      P7: dur * 0.61,
      P9: dur * 0.88,
    };
    const wrap = container.querySelector('#analyze-phase-pills');
    wrap.innerHTML = ['P1', 'P2', 'P4', 'P6', 'P7', 'P9']
      .map((p) => `<button type="button" class="phase-pill" data-phase-time="${phases[p] ?? 0}">${p}</button>`)
      .join('');
  }

  function refreshSwingSelect() {
    const { swings, activeSwingId } = getState();
    swingSelect.innerHTML = swings
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}" ${s.id === activeSwingId ? 'selected' : ''}>${escapeHtml(s.title)}</option>`,
      )
      .join('');
    const active = getActiveSwing();
    container.querySelectorAll('#analyze-angle-switch button').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.angle === (active?.angle || 'dtl'));
    });
  }

  function syncPoseOverlay() {
    if (!adapter || !overlay) return;
    const pose = adapter.getPose();
    if (pose) {
      overlay.setPose(pose);
      phasePill.textContent = pose.phaseLabel;
    } else if (manualPoseJoints) {
      overlay.setPose({
        joints: manualPoseJoints,
        addressJoints: manualPoseJoints,
        phaseLabel: 'AI/手動骨格',
      });
    } else {
      overlay.setPose(null);
      phasePill.textContent = ANGLE_LABELS[getActiveSwing()?.angle || 'dtl'];
    }
  }

  function loadActiveSwing() {
    const swing = getActiveSwing();
    if (!swing) return;
    refreshSwingSelect();
    renderGuideChips();

    if (loadedSwingId === swing.id && adapter) {
      overlay.setAngle(swing.angle, overlay.pose?.addressJoints, { club: swing.club });
      renderPhasePills();
      return;
    }

    loadedSwingId = swing.id;
    trackGen += 1;
    const myGen = trackGen;
    manualPoseJoints = null;
    activePoseTrack = swing.poseTrack?.frames?.length ? swing.poseTrack : null;
    loopA = null;
    loopB = null;
    abBtn.textContent = 'A-B';
    abBtn.classList.remove('is-active');

    if (adapter) {
      adapter.destroy();
      adapter = null;
    }

    const isVideo = Boolean(swing.videoBlob);
    videoEl.hidden = !isVideo;
    kinCanvas.hidden = isVideo;

    const onTime = (t, dur) => {
      const nextMax = String(dur || 2.35);
      if (scrubber.max !== nextMax) scrubber.max = nextMax;
      if (!scrubberDragging) scrubber.value = String(t);
      timePill.textContent = formatTimecode(t, swing.fps || 60);
      playBtn.textContent = adapter?.isPlaying() ? '⏸ 一時停止' : '▶ 再生';
      syncPoseOverlay();
    };

    videoEl.onloadeddata = null;
    if (isVideo) {
      let poseTrackRequested = false;
      adapter = createMediaAdapter({
        type: 'video',
        videoEl,
        scrubCanvasEl: kinCanvas,
        enableScrubCache: true,
        blob: swing.videoBlob,
        fps: swing.fps || getState().settings.defaultFps || 60,
        poseProvider: (t) => {
          if (activePoseTrack) return interpolatePoseTrack(activePoseTrack, t);
          if (manualPoseJoints) {
            return { joints: manualPoseJoints, addressJoints: manualPoseJoints, phaseLabel: 'AI/手動骨格' };
          }
          return null;
        },
        onTimeUpdate: onTime,
      });
      videoEl.onloadeddata = async () => {
        const nextMax = String(adapter.getDuration());
        if (scrubber.max !== nextMax) scrubber.max = nextMax;
        if (poseTrackRequested) return;
        poseTrackRequested = true;
        if (activePoseTrack?.frames?.length) {
          if (!swing.guides && activePoseTrack.addressJoints) {
            overlay.setAngle(swing.angle, activePoseTrack.addressJoints, { club: swing.club });
          }
          syncPoseOverlay();
          return;
        }
        const track = await buildVideoPoseTrack(swing.videoBlob);
        if (myGen !== trackGen || loadedSwingId !== swing.id) return;
        if (track) {
          activePoseTrack = track;
          swing.poseTrack = track;
          await updateSwing(swing.id, { poseTrack: track });
          if (!swing.guides && track.addressJoints) {
            overlay.setAngle(swing.angle, track.addressJoints, { club: swing.club });
          }
          syncPoseOverlay();
        } else {
          const det = await detectPoseOnVideoFrame(videoEl, swing.angle, 0, { allowFallback: false });
          if (myGen !== trackGen || loadedSwingId !== swing.id) return;
          if (det.joints) {
            manualPoseJoints = det.joints;
            if (!swing.guides) overlay.setAngle(swing.angle, det.joints, { club: swing.club });
            syncPoseOverlay();
          }
        }
      };
    } else {
      const profileId =
        swing.kinematicProfileId || (swing.angle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl');
      adapter = createMediaAdapter({
        type: 'kinematic',
        canvasEl: kinCanvas,
        profileId,
        fps: 60,
        onTimeUpdate: onTime,
      });
    }

    adapter.setRate(getState().playbackRate);
    overlay.setAngle(swing.angle, activePoseTrack?.addressJoints || adapter.getPose()?.addressJoints, {
      club: swing.club,
    });
    if (swing.guides) overlay.setGuides(swing.guides);
    overlay.loadDrawings(swing.drawings || []);
    overlay.setConfig(getState().overlayConfig);
    renderPhasePills();
    onTime(0, adapter.getDuration());
  }

  // Event wiring
  swingSelect.addEventListener('change', () => {
    setState({ activeSwingId: swingSelect.value });
    callbacks.onSwingChanged();
  });

  container.querySelector('#analyze-angle-switch').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-angle]');
    if (!btn) return;
    const swing = getActiveSwing();
    if (!swing || swing.angle === btn.dataset.angle) return;
    const nextAngle = btn.dataset.angle;
    const patch = { angle: nextAngle, guides: null };
    if (swing.isDemo) {
      patch.kinematicProfileId = nextAngle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl';
    }
    Object.assign(swing, patch);
    await updateSwing(swing.id, patch);
    loadedSwingId = null;
    loadActiveSwing();
    callbacks.onSwingChanged();
  });

  const beginScrub = () => {
    scrubberDragging = true;
    adapter?.pause();
    adapter?.setScrubbing?.(true);
  };
  const endScrub = () => {
    if (!scrubberDragging) return;
    scrubberDragging = false;
    adapter?.setScrubbing?.(false);
  };
  scrubber.addEventListener('pointerdown', beginScrub);
  scrubber.addEventListener('touchstart', beginScrub, { passive: true });
  scrubber.addEventListener('pointerup', endScrub);
  scrubber.addEventListener('pointercancel', endScrub);
  scrubber.addEventListener('touchend', endScrub);
  scrubber.addEventListener('change', endScrub);
  window.addEventListener('pointerup', endScrub);
  window.addEventListener('touchend', endScrub);
  window.addEventListener('pointercancel', endScrub);
  scrubber.addEventListener('input', () => {
    if (!scrubberDragging) beginScrub();
    adapter?.seek(Number(scrubber.value));
  });

  container.querySelector('#analyze-phase-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-phase-time]');
    if (!btn) return;
    adapter?.pause();
    adapter?.seek(Number(btn.dataset.phaseTime));
  });

  const jogEl = container.querySelector('#analyze-jog-wheel');
  jogEl.addEventListener('pointerdown', (e) => {
    jogDragging = true;
    jogLastX = e.clientX;
    jogEl.setPointerCapture(e.pointerId);
    adapter?.pause();
    adapter?.setScrubbing?.(true);
  });
  jogEl.addEventListener('pointermove', (e) => {
    if (!jogDragging || !adapter) return;
    const dx = e.clientX - jogLastX;
    jogLastX = e.clientX;
    adapter.seek(adapter.getTime() + dx * 0.004);
  });
  jogEl.addEventListener('pointerup', () => {
    jogDragging = false;
    adapter?.setScrubbing?.(false);
  });
  jogEl.addEventListener('pointercancel', () => {
    jogDragging = false;
    adapter?.setScrubbing?.(false);
  });

  container.querySelector('#btn-analyze-start').addEventListener('click', () => {
    adapter?.pause();
    adapter?.seek(0);
  });
  container.querySelector('#btn-analyze-rewind').addEventListener('click', () => {
    adapter?.pause();
    adapter?.rewind(0.5);
  });
  container.querySelector('#btn-analyze-prevf').addEventListener('click', () => adapter?.stepFrame(-1));
  container.querySelector('#btn-analyze-nextf').addEventListener('click', () => adapter?.stepFrame(1));
  playBtn.addEventListener('click', () => {
    const playing = adapter?.togglePlay();
    playBtn.textContent = playing ? '⏸ 一時停止' : '▶ 再生';
  });

  abBtn.addEventListener('click', () => {
    if (!adapter) return;
    if (loopA == null) {
      loopA = adapter.getTime();
      abBtn.textContent = 'A設定済→B';
      abBtn.classList.add('is-active');
      callbacks.showToast('開始点 A を設定しました。終了点でもう一度押してください');
    } else if (loopB == null) {
      loopB = Math.max(loopA + 0.15, adapter.getTime());
      adapter.setLoop(true, loopA, loopB);
      abBtn.textContent = 'A-B ループ中';
      callbacks.showToast('A-B区間ループを開始しました');
    } else {
      loopA = null;
      loopB = null;
      adapter.setLoop(true, null, null);
      abBtn.textContent = 'A-B';
      abBtn.classList.remove('is-active');
    }
  });

  container.querySelector('#analyze-speed-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-speed]');
    if (!btn) return;
    const speed = Number(btn.dataset.speed);
    setState({ playbackRate: speed });
    adapter?.setRate(speed);
    renderSpeedPills();
  });

  container.querySelector('#btn-toggle-guides').addEventListener('click', () => {
    const next = !getState().overlayConfig.guidesEnabled;
    updateOverlayConfig({ guidesEnabled: next });
    overlay.setConfig(getState().overlayConfig);
    renderGuideChips();
  });

  container.querySelector('#btn-toggle-labels').addEventListener('click', () => {
    const next = getState().overlayConfig.showLabels === false;
    updateOverlayConfig({ showLabels: next });
    overlay.setConfig(getState().overlayConfig);
    renderGuideChips();
  });

  container.querySelector('#btn-autofit-guides').addEventListener('click', async () => {
    const fitted = overlay.autoFitGuidesToPose();
    const swing = getActiveSwing();
    if (swing) {
      swing.guides = fitted;
      await updateSwing(swing.id, { guides: fitted });
    }
    callbacks.showToast('基準線を現在のアドレス姿勢に自動フィットしました');
  });

  container.querySelector('#analyze-guide-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-guide]');
    if (!btn) return;
    const k = btn.dataset.guide;
    const prev = getState().overlayConfig.activeGuides[k];
    updateOverlayConfig({ activeGuides: { [k]: !prev } });
    overlay.setConfig(getState().overlayConfig);
    renderGuideChips();
  });

  // Dock tab switching for zero-scroll mobile cockpit
  container.querySelector('#analyze-dock-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('button[data-dock]');
    if (!tab) return;
    const key = tab.dataset.dock;
    container.querySelectorAll('#analyze-dock-tabs .dock-tab').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.dock === key);
    });
    container.querySelectorAll('#analyze-tool-dock [data-dock-panel]').forEach((p) => {
      p.hidden = p.dataset.dockPanel !== key;
    });
  });

  container.querySelector('#btn-detect-pose').addEventListener('click', async () => {
    const swing = getActiveSwing();
    if (!swing) return;
    if (adapter?.type === 'kinematic') {
      callbacks.showToast('デモモデルは60fps精密骨格を自動追跡しています');
      return;
    }
    const myGen = trackGen;
    callbacks.showToast('動画全体の腕・骨格をAI解析中...');
    const track = await buildVideoPoseTrack(swing.videoBlob);
    if (myGen !== trackGen || loadedSwingId !== swing.id) return;
    if (track) {
      activePoseTrack = track;
      manualPoseJoints = null;
      swing.poseTrack = track;
      await updateSwing(swing.id, { poseTrack: track });
      if (!swing.guides && track.addressJoints) {
        overlay.setAngle(swing.angle, track.addressJoints, { club: swing.club });
      }
      syncPoseOverlay();
      callbacks.showToast('動画全体のAI骨格トレースを更新しました');
      return;
    }
    const ratio = (adapter?.getTime() || 0) / Math.max(0.1, adapter?.getDuration() || 1);
    const res = await detectPoseOnVideoFrame(videoEl, swing.angle, ratio, { allowFallback: true });
    manualPoseJoints = res.joints;
    syncPoseOverlay();
    callbacks.showToast(
      res.source === 'mediapipe'
        ? 'AI骨格を検出しました（「描画・角度」の関節調整で微修正可能）'
        : 'オフライン骨格テンプレートを表示しました（「関節調整」で位置合わせできます）',
    );
  });

  container.querySelector('#analyze-bodypart-chips').addEventListener('click', (e) => {
    const partBtn = e.target.closest('button[data-part]');
    if (partBtn) {
      const part = partBtn.dataset.part;
      const prev = getState().overlayConfig.bodyParts[part];
      updateOverlayConfig({ bodyParts: { [part]: !prev } });
      partBtn.classList.toggle('is-active', !prev);
      overlay.setConfig(getState().overlayConfig);
    }
  });

  container.querySelector('#analyze-draw-tools').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-tool]');
    if (!btn) return;
    const tool = btn.dataset.tool;
    setState({ drawTool: tool });
    overlay.setTool(tool);
    container.querySelectorAll('#analyze-draw-tools button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.tool === tool);
    });
  });

  container.querySelector('#analyze-swatches').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-color]');
    if (!btn) return;
    setState({ drawColor: btn.dataset.color });
    overlay.setColor(btn.dataset.color);
    renderSwatches();
  });

  container.querySelector('#btn-draw-undo').addEventListener('click', () => overlay.undo());
  container.querySelector('#btn-draw-redo').addEventListener('click', () => overlay.redo());
  container.querySelector('#btn-draw-clear').addEventListener('click', () => overlay.clearDrawings());

  container.querySelector('#btn-goto-compare').addEventListener('click', () => callbacks.switchTab('compare'));
  container.querySelector('#btn-goto-ai').addEventListener('click', () => callbacks.switchTab('ai', { autoRun: true }));

  renderSwatches();
  renderSpeedPills();

  return {
    onActivate(jumpTime = null) {
      loadActiveSwing();
      renderSwatches();
      renderSpeedPills();
      if (jumpTime != null && adapter) {
        adapter.pause();
        adapter.seek(jumpTime);
      }
      overlay?.render();
    },
    onSwingChanged() {
      loadedSwingId = null;
      loadActiveSwing();
    },
    pause() {
      adapter?.pause();
    },
    getMediaAdapter: () => adapter,
  };
}
