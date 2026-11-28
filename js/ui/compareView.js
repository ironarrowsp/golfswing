import { PRO_CATALOG, SWING_PROFILES, getProProfile, normalizeClubCategory } from '../data/proSwings.js';
import { deleteCustomProVideo, getCustomProVideo, saveCustomProVideo, updateSwing } from '../db.js';
import { getReferenceVideoPoseAtTime } from '../engine/kinematicRenderer.js';
import { OverlayCanvas } from '../engine/overlayCanvas.js';
import { createMediaAdapter } from '../engine/playbackController.js';
import { buildVideoPoseTrack, interpolatePoseTrack, loadPoseTrackJson } from '../engine/poseEstimator.js';
import { SyncController } from '../engine/syncController.js';
import { getActiveSwing, getState, setState } from '../state.js';
import { ANGLE_LABELS, escapeHtml, formatTimecode } from '../utils/format.js';

const SPEEDS = [0.1, 0.25, 0.5, 0.75, 1.0];

export function mountCompareView(container, callbacks) {
  let userAdapter = null;
  let proAdapter = null;
  let userOverlay = null;
  let proOverlay = null;
  let loadedUserId = null;
  let loadedProSlot = null;
  let activeProRefVideo = null;
  let userTrackGen = 0;
  let proTrackGen = 0;
  let mainScrubbing = false;
  let userScrubbing = false;
  let proScrubbing = false;
  const sync = new SyncController();

  container.innerHTML = `
    <div class="panel" style="gap: 4px; padding: 6px 8px;">
      <div class="panel-row" style="flex-wrap: nowrap;">
        <select id="compare-user-swing-select" class="btn btn-sm swing-select" aria-label="比較する自分のスイング"></select>
        <div class="segmented" id="compare-angle-switch" style="flex-shrink: 0;">
          <button type="button" data-angle="dtl" class="is-active">後方</button>
          <button type="button" data-angle="faceon">正面</button>
        </div>
      </div>

      <div class="panel-row" style="gap: 4px;">
        <div class="segmented" id="compare-pro-switch">
          <button type="button" data-pro="rory" class="is-active">マキロイ</button>
          <button type="button" data-pro="nelly">コルダ</button>
        </div>
        <div class="segmented" id="compare-club-switch">
          <button type="button" data-club="driver" class="is-active">1W</button>
          <button type="button" data-club="iron">7I</button>
        </div>
        <div class="segmented" id="compare-layout-switch">
          <button type="button" data-layout="side" class="is-active">左右</button>
          <button type="button" data-layout="stack">上下</button>
          <button type="button" data-layout="ghost">重ね</button>
        </div>
        <label class="btn btn-sm" title="お手持ちのプロ比較動画を読み込む" style="padding: 3px 6px;">
          <input type="file" id="input-custom-pro-video" accept="video/*" hidden>
          📹
        </label>
        <button type="button" id="btn-reset-pro-model" class="btn btn-ghost btn-sm" hidden>戻す</button>
      </div>

      <div id="compare-ghost-slider-row" class="panel-row" hidden>
        <span class="helper-text">重ね透明度</span>
        <input type="range" id="compare-ghost-opacity" min="0.2" max="0.9" step="0.05" value="0.52" style="flex:1; accent-color: var(--accent);">
      </div>
    </div>

    <div id="compare-stages" class="compare-stages layout-side">
      <div class="stage-card compare-user-card">
        <div class="stage-viewport">
          <video id="cmp-user-video" class="stage-media" playsinline muted hidden></video>
          <canvas id="cmp-user-canvas" class="stage-media"></canvas>
          <canvas id="cmp-user-overlay" class="stage-overlay-canvas"></canvas>
          <div class="stage-hud-top">
            <span class="hud-pill" style="color:#6ee7b7">あなた</span>
            <span id="cmp-user-time" class="hud-pill">0.00s</span>
          </div>
        </div>
      </div>

      <div class="stage-card compare-pro-card">
        <div class="stage-viewport">
          <video id="cmp-pro-video" class="stage-media" playsinline muted hidden></video>
          <canvas id="cmp-pro-canvas" class="stage-media"></canvas>
          <canvas id="cmp-pro-overlay" class="stage-overlay-canvas"></canvas>
          <div class="stage-hud-top">
            <span id="cmp-pro-label" class="hud-pill" style="color:#7dd3fc">R.マキロイ</span>
            <span id="cmp-pro-time" class="hud-pill">0.00s</span>
          </div>
        </div>
      </div>
    </div>

    <!-- あなた / プロ 別々再生・シーク用 個別デッキ -->
    <div id="compare-individual-decks" class="compare-decks">
      <div class="compare-deck deck-user">
        <div class="deck-header">
          <span class="deck-name" style="color:#6ee7b7">あなた（個別）</span>
          <span id="cmp-deck-user-time" class="deck-time">0.00s</span>
        </div>
        <input type="range" id="cmp-user-scrubber" class="scrubber-range" min="0" max="2.35" step="0.005" value="0" aria-label="自分の動画シーク">
        <div class="deck-controls">
          <button type="button" id="btn-cmp-user-rew" class="btn btn-sm" title="自分 0.4秒戻す">⏪</button>
          <button type="button" id="btn-cmp-user-prev" class="btn btn-sm" title="自分 -1フレーム">-1f</button>
          <button type="button" id="btn-cmp-user-play" class="btn btn-primary btn-sm" title="自分の動画だけ再生/停止">▶</button>
          <button type="button" id="btn-cmp-user-next" class="btn btn-sm" title="自分 +1フレーム">+1f</button>
        </div>
      </div>

      <div class="compare-deck deck-pro">
        <div class="deck-header">
          <span id="cmp-deck-pro-name" class="deck-name" style="color:#7dd3fc">R.マキロイ（個別）</span>
          <span id="cmp-deck-pro-time" class="deck-time">0.00s</span>
        </div>
        <input type="range" id="cmp-pro-scrubber" class="scrubber-range" min="0" max="2.3" step="0.005" value="0" aria-label="プロの動画シーク">
        <div class="deck-controls">
          <button type="button" id="btn-cmp-pro-rew" class="btn btn-sm" title="プロ 0.4秒戻す">⏪</button>
          <button type="button" id="btn-cmp-pro-prev" class="btn btn-sm" title="プロ -1フレーム">-1f</button>
          <button type="button" id="btn-cmp-pro-play" class="btn btn-info btn-sm" title="プロの動画だけ再生/停止">▶</button>
          <button type="button" id="btn-cmp-pro-next" class="btn btn-sm" title="プロ +1フレーム">+1f</button>
        </div>
      </div>
    </div>

    <!-- 同時再生・速度・表示バー（常に画面内に常駐） -->
    <div class="panel" style="gap: 5px; padding: 6px 8px;">
      <input type="range" id="compare-scrubber" class="scrubber-range" min="0" max="2.35" step="0.005" value="0">
      <div class="transport-row">
        <div class="transport-buttons">
          <button type="button" id="btn-cmp-rewind" class="btn btn-sm" title="両方0.4秒戻す">⏪</button>
          <button type="button" id="btn-cmp-prevf" class="btn btn-sm">-1f</button>
          <button type="button" id="btn-cmp-nextf" class="btn btn-sm">+1f</button>
          <button type="button" id="btn-cmp-play" class="btn btn-primary btn-sm">▶ 同時再生</button>
          <button type="button" id="btn-sync-lock" class="chip is-active" title="同期ロック / 個別再生モード切替" style="min-height:26px; padding:3px 7px; font-size:11px;">🔗 同期ロック</button>
        </div>
        <div class="speed-pills" id="compare-speed-pills"></div>
      </div>
    </div>

    <!-- 起点ズレ修正 / プロ特徴・線表示 切替ドック（スクロール不要） -->
    <div class="dock-panel" id="compare-bottom-dock">
      <div class="dock-tabs" id="compare-dock-tabs">
        <button type="button" class="dock-tab is-active" data-dock="sync">🔗 起点ズレ修正</button>
        <button type="button" class="dock-tab" data-dock="lines">📐 基準線・軸</button>
        <button type="button" class="dock-tab" data-dock="notes">📋 プロ基準</button>
      </div>

      <div class="dock-body sync-panel" data-dock-panel="sync" style="border:0;">
        <div class="panel-row">
          <div class="segmented" id="compare-sync-mode">
            <button type="button" data-mode="offset" class="is-active">オフセット</button>
            <button type="button" data-mode="warp">3点同期</button>
          </div>
          <span id="cmp-loop-readout" class="helper-text" style="font-size:10px; color:var(--info);" hidden></span>
          <button type="button" id="btn-align-now" class="btn btn-primary btn-sm">この位置で一致</button>
        </div>

        <div id="compare-unlock-target-row" class="panel-row" hidden>
          <span class="helper-text" style="font-size:11px;">🔓 個別再生中 — 合わせて「一致」でロック</span>
        </div>

        <div class="panel-row">
          <span class="sync-offset-readout" id="cmp-offset-readout" style="font-size:11px;">ズレ: +0.00s (0f)</span>
          <div style="display:flex; gap:3px;">
            <button type="button" class="btn btn-sm" data-nudge="-0.1">-0.1s</button>
            <button type="button" class="btn btn-sm" data-nudge="-0.0167">-1f</button>
            <button type="button" class="btn btn-sm" data-nudge="0.0167">+1f</button>
            <button type="button" class="btn btn-sm" data-nudge="0.1">+0.1s</button>
          </div>
        </div>

        <div class="chip-strip" id="compare-pro-phase-snaps">
          <span class="helper-text" style="font-size:10px;">プロ基準:</span>
          <button type="button" class="phase-pill" data-snap-phase="P1">P1</button>
          <button type="button" class="phase-pill" data-snap-phase="P2">P2 始動</button>
          <button type="button" class="phase-pill" data-snap-phase="P4">P4 トップ</button>
          <button type="button" class="phase-pill" data-snap-phase="P7">P7 インパクト</button>
        </div>
      </div>

      <div class="dock-body" data-dock-panel="lines" hidden>
        <div class="chip-strip">
          <button type="button" id="btn-cmp-toggle-lines" class="chip is-active">基準線・軸ライン表示</button>
          <button type="button" id="btn-cmp-toggle-labels" class="chip is-active">🏷 数値</button>
          <button type="button" id="btn-cmp-part-head" class="chip is-active"><span class="part-dot" style="background:var(--part-head)"></span>頭</button>
          <button type="button" id="btn-cmp-part-upper" class="chip is-active"><span class="part-dot" style="background:var(--part-upper)"></span>腕</button>
          <button type="button" id="btn-cmp-part-lower" class="chip is-active"><span class="part-dot" style="background:var(--part-lower)"></span>膝</button>
          <button type="button" id="btn-cmp-part-axis" class="chip is-active"><span class="part-dot" style="background:var(--part-axis)"></span>軸</button>
        </div>
      </div>

      <div class="dock-body" data-dock-panel="notes" hidden>
        <div id="compare-pro-notes-card" style="display:flex; flex-direction:column; gap:5px;"></div>
      </div>
    </div>
  `;

  const userVideo = container.querySelector('#cmp-user-video');
  const userCanvas = container.querySelector('#cmp-user-canvas');
  const userOvCanvas = container.querySelector('#cmp-user-overlay');
  const proVideo = container.querySelector('#cmp-pro-video');
  const proCanvas = container.querySelector('#cmp-pro-canvas');
  const proOvCanvas = container.querySelector('#cmp-pro-overlay');
  const scrubber = container.querySelector('#compare-scrubber');
  const playBtn = container.querySelector('#btn-cmp-play');
  const offsetReadout = container.querySelector('#cmp-offset-readout');
  const loopReadout = container.querySelector('#cmp-loop-readout');
  const lockBtn = container.querySelector('#btn-sync-lock');
  const unlockRow = container.querySelector('#compare-unlock-target-row');
  const resetProBtn = container.querySelector('#btn-reset-pro-model');
  const userScrubber = container.querySelector('#cmp-user-scrubber');
  const proScrubber = container.querySelector('#cmp-pro-scrubber');
  const userDeckPlayBtn = container.querySelector('#btn-cmp-user-play');
  const proDeckPlayBtn = container.querySelector('#btn-cmp-pro-play');
  const userSwingSelect = container.querySelector('#compare-user-swing-select');

  function refreshUserSwingSelect() {
    const { swings, activeSwingId } = getState();
    userSwingSelect.innerHTML = swings
      .map(
        (s) =>
          `<option value="${escapeHtml(s.id)}" ${s.id === activeSwingId ? 'selected' : ''}>${escapeHtml(s.title)}</option>`,
      )
      .join('');
  }

  userOverlay = new OverlayCanvas(userOvCanvas, {
    getContentRect: () => userAdapter?.getContentRect(),
    compact: true,
    interactive: false,
  });
  proOverlay = new OverlayCanvas(proOvCanvas, {
    getContentRect: () => proAdapter?.getContentRect(),
    compact: true,
    interactive: false,
  });

  function syncPlayButtons() {
    const userPlaying = Boolean(userAdapter?.isPlaying());
    const proPlaying = Boolean(proAdapter?.isPlaying());
    const bothPlaying = sync.isAnyPlaying();
    userDeckPlayBtn.textContent = userPlaying ? '⏸' : '▶';
    proDeckPlayBtn.textContent = proPlaying ? '⏸' : '▶';
    playBtn.textContent = bothPlaying ? '⏸ 停止' : '▶ 同時再生';
  }

  function notifyAutoUnlock(unlockedNow) {
    if (unlockedNow) {
      callbacks.showToast('個別再生モードに切り替えました（同期ロック解除）');
    }
  }

  function updateSyncUI() {
    const delta = sync.getOffsetDelta();
    const frames = Math.round(delta * 60);
    const sign = delta >= 0 ? '+' : '';
    offsetReadout.textContent = `起点ズレ補正: ${sign}${delta.toFixed(2)}s (${sign}${frames}f)`;
    lockBtn.textContent = sync.syncLocked ? '🔗 同期ロック' : '🔓 個別再生';
    lockBtn.classList.toggle('is-active', sync.syncLocked);
    unlockRow.hidden = sync.syncLocked;

    if (loopReadout) {
      if (sync.lockedLoop && sync.isAnyPlaying()) {
        loopReadout.hidden = false;
        loopReadout.textContent = `🔁 ${sync.lockedLoop.userStart.toFixed(2)}s〜${sync.lockedLoop.userEnd.toFixed(2)}s`;
      } else {
        loopReadout.hidden = true;
      }
    }

    container.querySelectorAll('#compare-sync-mode button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.mode === sync.syncMode);
    });
    syncPlayButtons();
  }

  sync.onChange = updateSyncUI;

  function renderProNotesCard() {
    const { compareProId, compareAngle, compareClub } = getState();
    const pro = PRO_CATALOG[compareProId] || PRO_CATALOG.rory;
    const prof = getProProfile(pro.id, compareAngle, compareClub);
    const clubName = compareClub === 'iron' ? 'アイアン (7I)' : 'ドライバー (1W)';
    const card = container.querySelector('#compare-pro-notes-card');
    card.innerHTML = `
      <div class="panel-row">
        <strong>${escapeHtml(pro.name)}（${escapeHtml(clubName)}）の特徴</strong>
        <span class="badge">${compareAngle === 'dtl' ? '後方 DTL' : '正面 Face-On'} ・ ${escapeHtml(clubName)}</span>
      </div>
      <p class="helper-text">${escapeHtml(pro.tagline)}</p>
      <ul style="margin:0; padding-left:18px; font-size:12px; color:var(--text-secondary);">
        ${pro.traits.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
      </ul>
      <div class="helper-text">
        基準値 (${escapeHtml(clubName)}): アドレス前傾 ${prof.benchmarks.spineAddressDeg}° / 前傾変化 ${prof.benchmarks.spineChangeDeg}° / 頭上下ブレ ${prof.benchmarks.headVerticalCm}cm / テンポ ${prof.benchmarks.tempoRatio}:1
      </div>
      ${
        prof.referenceVideo?.url
          ? `<div class="helper-text" style="color:var(--info);">📹 参考実写動画搭載済み（${escapeHtml(prof.referenceVideo.sourceRange || '')} / ${prof.referenceVideo.fps || 50}fps ワンショット）</div>`
          : ''
      }
    `;
  }

  function applyLayout() {
    const { compareLayout, ghostOpacity } = getState();
    const stages = container.querySelector('#compare-stages');
    stages.className = `compare-stages layout-${compareLayout}`;
    container.querySelector('#compare-ghost-slider-row').hidden = compareLayout !== 'ghost';
    container.querySelectorAll('#compare-layout-switch button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.layout === compareLayout);
    });
    if (proAdapter?.type === 'kinematic') {
      proAdapter.setTransparentBg(compareLayout === 'ghost', ghostOpacity);
    }
    proVideo.style.opacity = compareLayout === 'ghost' ? String(ghostOpacity) : '1';
    if (proAdapter?.type === 'video') {
      proCanvas.style.opacity = compareLayout === 'ghost' ? String(ghostOpacity) : '1';
    } else {
      proCanvas.style.opacity = '1';
    }
    userOverlay.render();
    proOverlay.render();
  }

  function applyOverlayState() {
    const { showProLines, showLabels, bodyParts, guidesEnabled, activeGuides } = getState().overlayConfig;
    const cfg = {
      guidesEnabled: showProLines && guidesEnabled,
      showLabels: showProLines && showLabels !== false,
      activeGuides,
      bodyParts: showProLines ? bodyParts : { head: false, upper: false, lower: false, axis: false },
    };
    userOverlay.setConfig(cfg);
    proOverlay.setConfig(cfg);
    const labelBtn = container.querySelector('#btn-cmp-toggle-labels');
    if (labelBtn) labelBtn.classList.toggle('is-active', showLabels !== false);
  }

  async function loadUserSide() {
    const swing = getActiveSwing();
    if (!swing) return;
    if (loadedUserId === swing.id && userAdapter) return;
    loadedUserId = swing.id;

    if (userAdapter) userAdapter.destroy();
    userTrackGen += 1;
    const myUserGen = userTrackGen;
    const isVideo = Boolean(swing.videoBlob);
    userVideo.hidden = !isVideo;
    userCanvas.hidden = isVideo;

    let userPoseTrack = swing.poseTrack?.frames?.length ? swing.poseTrack : null;

    const onTime = (t, dur) => {
      const nextMax = String(dur || 2.35);
      if (scrubber.max !== nextMax) scrubber.max = nextMax;
      if (!mainScrubbing) scrubber.value = String(t);
      if (userScrubber.max !== nextMax) userScrubber.max = nextMax;
      if (!userScrubbing) userScrubber.value = String(t);
      const tc = formatTimecode(t, swing.fps || 60);
      container.querySelector('#cmp-user-time').textContent = tc;
      container.querySelector('#cmp-deck-user-time').textContent = `${t.toFixed(2)}s`;
      syncPlayButtons();
      const pose = userAdapter?.getPose();
      if (pose) userOverlay.setPose(pose);
    };

    if (isVideo) {
      userAdapter = createMediaAdapter({
        type: 'video',
        videoEl: userVideo,
        scrubCanvasEl: userCanvas,
        enableScrubCache: true,
        blob: swing.videoBlob,
        fps: swing.fps || 60,
        poseProvider: (t) => (userPoseTrack ? interpolatePoseTrack(userPoseTrack, t) : null),
        onTimeUpdate: onTime,
        onEnded: syncPlayButtons,
      });
      if (!userPoseTrack) {
        buildVideoPoseTrack(swing.videoBlob).then(async (track) => {
          if (!track || myUserGen !== userTrackGen || loadedUserId !== swing.id) return;
          userPoseTrack = track;
          swing.poseTrack = track;
          await updateSwing(swing.id, { poseTrack: track });
          if (!swing.guides && track.addressJoints) {
            userOverlay.setAngle(swing.angle, track.addressJoints, { club: swing.club });
          }
          const p = userAdapter?.getPose();
          if (p) userOverlay.setPose(p);
        });
      }
    } else {
      const profileId =
        swing.kinematicProfileId || (swing.angle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl');
      userAdapter = createMediaAdapter({
        type: 'kinematic',
        canvasEl: userCanvas,
        profileId,
        fps: 60,
        onTimeUpdate: onTime,
        onEnded: syncPlayButtons,
      });
    }

    userAdapter.setRate(getState().playbackRate);
    const initialUserPose = userAdapter.getPose();
    userOverlay.setAngle(swing.angle, userPoseTrack?.addressJoints || initialUserPose?.addressJoints, {
      club: swing.club,
    });
    if (isVideo) {
      userVideo.addEventListener(
        'loadedmetadata',
        () => {
          if (!swing.guides) {
            userOverlay.setAngle(swing.angle, userPoseTrack?.addressJoints || userAdapter?.getPose()?.addressJoints, {
              club: swing.club,
            });
          }
        },
        { once: true },
      );
    }
    if (initialUserPose) userOverlay.setPose(initialUserPose);
    if (swing.guides) userOverlay.setGuides(swing.guides);
  }

  async function loadProSide() {
    const { compareProId, compareAngle, compareClub, compareLayout, ghostOpacity } = getState();
    const slotKey = `${compareProId}_${compareAngle}_${compareClub}`;
    if (loadedProSlot === slotKey && proAdapter) return;
    loadedProSlot = slotKey;

    if (proAdapter) proAdapter.destroy();
    proTrackGen += 1;
    const myProGen = proTrackGen;

    const custom = await getCustomProVideo(slotKey);
    if (myProGen !== proTrackGen) return;
    const hasCustom = Boolean(custom?.blob);
    const proMeta = PRO_CATALOG[compareProId] || PRO_CATALOG.rory;
    const proProf = getProProfile(compareProId, compareAngle, compareClub);
    const refVideo = !hasCustom && proProf.referenceVideo?.url ? proProf.referenceVideo : null;
    const isVideoPro = hasCustom || Boolean(refVideo);
    activeProRefVideo = refVideo;

    let proPoseTrack = refVideo?.poseTrackUrl ? await loadPoseTrackJson(refVideo.poseTrackUrl) : null;
    if (myProGen !== proTrackGen) return;
    let customPoseTrack = hasCustom && custom.poseTrack?.frames?.length ? custom.poseTrack : null;

    resetProBtn.hidden = !hasCustom;
    proVideo.hidden = !isVideoPro;
    proCanvas.hidden = isVideoPro;

    const clubShort = compareClub === 'iron' ? '7I' : '1W';
    const proFps = refVideo?.fps || 60;
    const proDefaultDur = refVideo?.duration || proProf.duration || 2.3;
    container.querySelector('#cmp-pro-label').textContent = `${proMeta.name} (${clubShort})`;
    container.querySelector('#cmp-deck-pro-name').textContent = `${proMeta.name} (${clubShort})`;

    const onProTime = (t, dur) => {
      const nextMax = String(dur || proDefaultDur);
      if (proScrubber.max !== nextMax) proScrubber.max = nextMax;
      if (!proScrubbing) proScrubber.value = String(t);
      container.querySelector('#cmp-pro-time').textContent = formatTimecode(t, proFps);
      container.querySelector('#cmp-deck-pro-time').textContent = `${t.toFixed(2)}s`;
      syncPlayButtons();
      const pose = proAdapter?.getPose();
      if (pose) proOverlay.setPose(pose);
    };

    if (hasCustom) {
      proAdapter = createMediaAdapter({
        type: 'video',
        videoEl: proVideo,
        scrubCanvasEl: proCanvas,
        enableScrubCache: true,
        blob: custom.blob,
        fps: 60,
        poseProvider: (t) => (customPoseTrack ? interpolatePoseTrack(customPoseTrack, t) : null),
        onTimeUpdate: onProTime,
        onEnded: syncPlayButtons,
      });
      proVideo.addEventListener('loadedmetadata', () => proOverlay.render(), { once: true });
      if (!customPoseTrack) {
        buildVideoPoseTrack(custom.blob).then(async (track) => {
          if (!track || myProGen !== proTrackGen || loadedProSlot !== slotKey) return;
          customPoseTrack = track;
          await saveCustomProVideo(slotKey, custom.blob, { name: custom.name, poseTrack: track });
          if (track.addressJoints) proOverlay.setAngle(compareAngle, track.addressJoints);
          const p = proAdapter?.getPose();
          if (p) proOverlay.setPose(p);
        });
      }
    } else if (refVideo) {
      proAdapter = createMediaAdapter({
        type: 'video',
        videoEl: proVideo,
        src: refVideo.url,
        duration: refVideo.duration,
        poseProvider: (t) =>
          proPoseTrack ? interpolatePoseTrack(proPoseTrack, t, proProf) : getReferenceVideoPoseAtTime(proProf.id, t),
        fps: proFps,
        onTimeUpdate: onProTime,
        onEnded: syncPlayButtons,
      });
      proVideo.addEventListener(
        'loadedmetadata',
        () => {
          const p = proAdapter?.getPose();
          if (p) proOverlay.setPose(p);
          const refAddr = proPoseTrack?.addressJoints
            ? {
                ...(refVideo?.addressJoints || {}),
                ...proPoseTrack.addressJoints,
                ball: refVideo?.addressJoints?.ball || proPoseTrack.addressJoints?.ball,
              }
            : refVideo?.addressJoints;
          proOverlay.setAngle(compareAngle, refAddr || p?.addressJoints, { club: compareClub });
        },
        { once: true },
      );
    } else {
      proAdapter = createMediaAdapter({
        type: 'kinematic',
        canvasEl: proCanvas,
        profileId: proProf.id,
        fps: 60,
        transparentBg: compareLayout === 'ghost',
        opacity: compareLayout === 'ghost' ? ghostOpacity : 1,
        onTimeUpdate: onProTime,
        onEnded: syncPlayButtons,
      });
    }

    proAdapter.setRate(getState().playbackRate);
    const initialPose = proAdapter.getPose();
    const refAddress = proPoseTrack?.addressJoints
      ? {
          ...(refVideo?.addressJoints || {}),
          ...proPoseTrack.addressJoints,
          ball: refVideo?.addressJoints?.ball || proPoseTrack.addressJoints?.ball,
        }
      : customPoseTrack?.addressJoints || refVideo?.addressJoints;
    proOverlay.setAngle(compareAngle, refAddress || initialPose?.addressJoints, { club: compareClub });
    proOverlay.setPose(initialPose);
    renderProNotesCard();
  }

  async function refreshBoth(resetAnchors = true) {
    const active = getActiveSwing();
    await loadUserSide();
    await loadProSide();

    const { compareProId, compareAngle, compareClub } = getState();
    const proProf = getProProfile(compareProId, compareAngle, compareClub);
    const proPhases = activeProRefVideo?.phases || proProf.phases;
    const proDefaultAnchor = activeProRefVideo?.defaultAnchorTime ?? proProf.defaultAnchorTime;
    const userProf = active?.kinematicProfileId ? SWING_PROFILES[active.kinematicProfileId] : null;

    sync.attach(userAdapter, proAdapter, {
      userAnchor: resetAnchors ? (active?.anchorTime ?? userProf?.defaultAnchorTime ?? 0.45) : sync.userAnchor,
      proAnchor: resetAnchors ? proDefaultAnchor : sync.proAnchor,
      userMarkers: userProf
        ? { p2: userProf.phases.P2, p4: userProf.phases.P4, p7: userProf.phases.P7 }
        : { p2: 0.45, p4: 1.05, p7: 1.38 },
      proMarkers: { p2: proPhases.P2, p4: proPhases.P4, p7: proPhases.P7 },
    });
    applyLayout();
    applyOverlayState();
    updateSyncUI();
  }

  function renderSpeedPills() {
    const { playbackRate } = getState();
    container.querySelector('#compare-speed-pills').innerHTML = SPEEDS.map(
      (s) => `<button type="button" class="speed-pill ${s === playbackRate ? 'is-active' : ''}" data-speed="${s}">${s}x</button>`,
    ).join('');
  }

  container.querySelector('#compare-dock-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('button[data-dock]');
    if (!tab) return;
    const key = tab.dataset.dock;
    container.querySelectorAll('#compare-dock-tabs .dock-tab').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.dock === key);
    });
    container.querySelectorAll('#compare-bottom-dock [data-dock-panel]').forEach((p) => {
      p.hidden = p.dataset.dockPanel !== key;
    });
  });

  // Events
  userSwingSelect.addEventListener('change', async () => {
    const nextId = userSwingSelect.value;
    const target = getState().swings.find((s) => s.id === nextId);
    if (!target) return;
    const nextClub = normalizeClubCategory(target.club);
    setState({ activeSwingId: target.id, compareAngle: target.angle, compareClub: nextClub });
    container.querySelectorAll('#compare-angle-switch button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.angle === target.angle);
    });
    container.querySelectorAll('#compare-club-switch button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.club === nextClub);
    });
    loadedUserId = null;
    loadedProSlot = null;
    callbacks.onSwingChanged();
    await refreshBoth(true);
  });

  container.querySelector('#compare-pro-switch').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-pro]');
    if (!btn) return;
    setState({ compareProId: btn.dataset.pro });
    container.querySelectorAll('#compare-pro-switch button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.pro === btn.dataset.pro);
    });
    loadedProSlot = null;
    await refreshBoth(true);
  });

  container.querySelector('#compare-club-switch').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-club]');
    if (!btn) return;
    const nextClub = btn.dataset.club;
    const { swings, compareAngle } = getState();
    const active = getActiveSwing();

    setState({ compareClub: nextClub });
    container.querySelectorAll('#compare-club-switch button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.club === nextClub);
    });

    if (active && normalizeClubCategory(active.club) !== nextClub) {
      const exactMatch = swings.find(
        (s) => s.angle === compareAngle && normalizeClubCategory(s.club) === nextClub,
      );
      if (exactMatch) {
        setState({ activeSwingId: exactMatch.id });
        loadedUserId = null;
        callbacks.onSwingChanged();
      } else if (active.isDemo) {
        const suffix = nextClub === 'iron' ? '_iron' : '';
        const baseId = compareAngle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl';
        const patch = { club: nextClub, kinematicProfileId: `${baseId}${suffix}` };
        Object.assign(active, patch);
        await updateSwing(active.id, patch);
        loadedUserId = null;
        callbacks.onSwingChanged();
      }
    }

    refreshUserSwingSelect();
    loadedProSlot = null;
    await refreshBoth(true);
  });

  container.querySelector('#compare-angle-switch').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-angle]');
    if (!btn) return;
    const nextAngle = btn.dataset.angle;
    const { swings } = getState();
    const active = getActiveSwing();

    setState({ compareAngle: nextAngle });
    container.querySelectorAll('#compare-angle-switch button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.angle === nextAngle);
    });

    // Also switch the user side to a swing matching the chosen angle
    if (active && active.angle !== nextAngle) {
      const sameDateMatch = swings.find(
        (s) => s.angle === nextAngle && s.recordedDate === active.recordedDate,
      );
      const anyMatch = sameDateMatch || swings.find((s) => s.angle === nextAngle);

      if (anyMatch) {
        setState({ activeSwingId: anyMatch.id });
        loadedUserId = null;
        callbacks.onSwingChanged();
      } else if (active.isDemo) {
        const patch = {
          angle: nextAngle,
          guides: null,
          kinematicProfileId: nextAngle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl',
        };
        Object.assign(active, patch);
        await updateSwing(active.id, patch);
        loadedUserId = null;
        callbacks.onSwingChanged();
      } else {
        userOverlay.setAngle(nextAngle);
        callbacks.showToast(
          `${ANGLE_LABELS[nextAngle]} の保存動画が見つからないため、ガイドのみ切り替えました（＋撮影/追加から追加できます）`,
        );
      }
    }

    refreshUserSwingSelect();
    loadedProSlot = null;
    await refreshBoth(true);
  });

  container.querySelector('#compare-layout-switch').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-layout]');
    if (!btn) return;
    setState({ compareLayout: btn.dataset.layout });
    applyLayout();
  });

  container.querySelector('#compare-ghost-opacity').addEventListener('input', (e) => {
    setState({ ghostOpacity: Number(e.target.value) });
    applyLayout();
  });

  container.querySelector('#input-custom-pro-video').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const { compareProId, compareAngle, compareClub } = getState();
    const slotKey = `${compareProId}_${compareAngle}_${compareClub}`;
    await saveCustomProVideo(slotKey, file, { name: file.name });
    loadedProSlot = null;
    await refreshBoth(true);
    callbacks.showToast('カスタムプロ動画を読み込みました');
    e.target.value = '';
  });

  resetProBtn.addEventListener('click', async () => {
    const { compareProId, compareAngle, compareClub } = getState();
    const proProf = getProProfile(compareProId, compareAngle, compareClub);
    await deleteCustomProVideo(`${compareProId}_${compareAngle}_${compareClub}`);
    loadedProSlot = null;
    await refreshBoth(true);
    callbacks.showToast(proProf.referenceVideo?.url ? '内蔵プロ参考動画に戻しました' : '内蔵プロモデルに戻しました');
  });

  lockBtn.addEventListener('click', () => {
    sync.pauseBoth();
    sync.setLocked(!sync.syncLocked);
  });

  container.querySelector('#compare-sync-mode').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn) return;
    setState({ syncMode: btn.dataset.mode });
    sync.setSyncMode(btn.dataset.mode);
  });

  container.querySelector('#btn-align-now').addEventListener('click', () => {
    sync.alignCurrentFrames();
    callbacks.showToast('現在のフレームで自分とプロの起点を一致させました');
  });

  // Individual User Deck Controls
  const beginUserScrub = () => {
    userScrubbing = true;
    userAdapter?.setScrubbing?.(true);
  };
  const endUserScrub = () => {
    if (!userScrubbing) return;
    userScrubbing = false;
    userAdapter?.setScrubbing?.(false);
  };
  userScrubber.addEventListener('pointerdown', beginUserScrub);
  userScrubber.addEventListener('touchstart', beginUserScrub, { passive: true });
  userScrubber.addEventListener('pointerup', endUserScrub);
  userScrubber.addEventListener('pointercancel', endUserScrub);
  userScrubber.addEventListener('touchend', endUserScrub);
  userScrubber.addEventListener('change', endUserScrub);
  userScrubber.addEventListener('input', () => {
    if (!userScrubbing) beginUserScrub();
    notifyAutoUnlock(sync.seekUser(Number(userScrubber.value)));
    syncPlayButtons();
  });
  userDeckPlayBtn.addEventListener('click', () => {
    const { unlockedNow } = sync.togglePlayUser();
    notifyAutoUnlock(unlockedNow);
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-user-rew').addEventListener('click', () => {
    notifyAutoUnlock(sync.rewindUser(0.4));
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-user-prev').addEventListener('click', () => {
    notifyAutoUnlock(sync.stepUser(-1));
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-user-next').addEventListener('click', () => {
    notifyAutoUnlock(sync.stepUser(1));
    syncPlayButtons();
  });

  // Individual Pro Deck Controls
  const beginProScrub = () => {
    proScrubbing = true;
    proAdapter?.setScrubbing?.(true);
  };
  const endProScrub = () => {
    if (!proScrubbing) return;
    proScrubbing = false;
    proAdapter?.setScrubbing?.(false);
  };
  proScrubber.addEventListener('pointerdown', beginProScrub);
  proScrubber.addEventListener('touchstart', beginProScrub, { passive: true });
  proScrubber.addEventListener('pointerup', endProScrub);
  proScrubber.addEventListener('pointercancel', endProScrub);
  proScrubber.addEventListener('touchend', endProScrub);
  proScrubber.addEventListener('change', endProScrub);
  proScrubber.addEventListener('input', () => {
    if (!proScrubbing) beginProScrub();
    notifyAutoUnlock(sync.seekPro(Number(proScrubber.value)));
    syncPlayButtons();
  });
  proDeckPlayBtn.addEventListener('click', () => {
    const { unlockedNow } = sync.togglePlayPro();
    notifyAutoUnlock(unlockedNow);
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-pro-rew').addEventListener('click', () => {
    notifyAutoUnlock(sync.rewindPro(0.4));
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-pro-prev').addEventListener('click', () => {
    notifyAutoUnlock(sync.stepPro(-1));
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-pro-next').addEventListener('click', () => {
    notifyAutoUnlock(sync.stepPro(1));
    syncPlayButtons();
  });

  container.addEventListener('click', (e) => {
    const nudgeBtn = e.target.closest('button[data-nudge]');
    if (nudgeBtn) {
      sync.pauseBoth();
      sync.nudgeProOffset(Number(nudgeBtn.dataset.nudge));
      return;
    }
    const snapBtn = e.target.closest('button[data-snap-phase]');
    if (snapBtn) {
      const { compareProId, compareAngle, compareClub } = getState();
      const prof = getProProfile(compareProId, compareAngle, compareClub);
      const phases = activeProRefVideo?.phases || prof.phases;
      const t = phases[snapBtn.dataset.snapPhase] ?? 0;
      sync.snapProAnchorToTime(t);
      callbacks.showToast(`プロ基準点を ${snapBtn.dataset.snapPhase} に合わせました`);
    }
  });

  const beginMainScrub = () => {
    mainScrubbing = true;
    sync.pauseBoth();
    userAdapter?.setScrubbing?.(true);
    if (sync.syncLocked) proAdapter?.setScrubbing?.(true);
  };
  const endMainScrub = () => {
    if (!mainScrubbing) return;
    mainScrubbing = false;
    userAdapter?.setScrubbing?.(false);
    proAdapter?.setScrubbing?.(false);
  };
  scrubber.addEventListener('pointerdown', beginMainScrub);
  scrubber.addEventListener('touchstart', beginMainScrub, { passive: true });
  scrubber.addEventListener('pointerup', endMainScrub);
  scrubber.addEventListener('pointercancel', endMainScrub);
  scrubber.addEventListener('touchend', endMainScrub);
  scrubber.addEventListener('change', endMainScrub);
  const endAllScrubs = () => {
    endMainScrub();
    endUserScrub();
    endProScrub();
  };
  window.addEventListener('pointerup', endAllScrubs);
  window.addEventListener('touchend', endAllScrubs);
  window.addEventListener('pointercancel', endAllScrubs);
  scrubber.addEventListener('input', () => {
    if (!mainScrubbing) beginMainScrub();
    const val = Number(scrubber.value);
    userAdapter?.seek(val);
    syncPlayButtons();
  });

  container.querySelector('#btn-cmp-play').addEventListener('click', () => {
    sync.togglePlayBoth();
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-rewind').addEventListener('click', () => {
    sync.pauseBoth();
    sync.rewindBoth(0.4);
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-prevf').addEventListener('click', () => {
    sync.stepBoth(-1);
    syncPlayButtons();
  });
  container.querySelector('#btn-cmp-nextf').addEventListener('click', () => {
    sync.stepBoth(1);
    syncPlayButtons();
  });

  container.querySelector('#compare-speed-pills').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-speed]');
    if (!btn) return;
    const rate = Number(btn.dataset.speed);
    setState({ playbackRate: rate });
    sync.setRate(rate);
    renderSpeedPills();
  });

  container.querySelector('#btn-cmp-toggle-lines').addEventListener('click', (e) => {
    const cfg = getState().overlayConfig;
    cfg.showProLines = !cfg.showProLines;
    e.currentTarget.classList.toggle('is-active', cfg.showProLines);
    applyOverlayState();
  });

  container.querySelector('#btn-cmp-toggle-labels').addEventListener('click', (e) => {
    const cfg = getState().overlayConfig;
    cfg.showLabels = cfg.showLabels === false;
    e.currentTarget.classList.toggle('is-active', cfg.showLabels);
    applyOverlayState();
  });

  container.querySelector('#btn-cmp-part-head').addEventListener('click', (e) => {
    const bp = getState().overlayConfig.bodyParts;
    bp.head = !bp.head;
    e.currentTarget.classList.toggle('is-active', bp.head);
    applyOverlayState();
  });

  container.querySelector('#btn-cmp-part-upper').addEventListener('click', (e) => {
    const bp = getState().overlayConfig.bodyParts;
    bp.upper = !bp.upper;
    e.currentTarget.classList.toggle('is-active', bp.upper);
    applyOverlayState();
  });

  container.querySelector('#btn-cmp-part-lower').addEventListener('click', (e) => {
    const bp = getState().overlayConfig.bodyParts;
    bp.lower = !bp.lower;
    e.currentTarget.classList.toggle('is-active', bp.lower);
    applyOverlayState();
  });

  container.querySelector('#btn-cmp-part-axis').addEventListener('click', (e) => {
    const bp = getState().overlayConfig.bodyParts;
    bp.axis = !bp.axis;
    e.currentTarget.classList.toggle('is-active', bp.axis);
    applyOverlayState();
  });

  renderSpeedPills();

  return {
    async onActivate() {
      const active = getActiveSwing();
      if (active) {
        const nextClub = normalizeClubCategory(active.club);
        setState({ compareAngle: active.angle, compareClub: nextClub });
        container.querySelectorAll('#compare-angle-switch button').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.angle === active.angle);
        });
        container.querySelectorAll('#compare-club-switch button').forEach((b) => {
          b.classList.toggle('is-active', b.dataset.club === nextClub);
        });
      }
      refreshUserSwingSelect();
      renderSpeedPills();
      await refreshBoth(true);
    },
    onSwingChanged() {
      loadedUserId = null;
      loadedProSlot = null;
      refreshUserSwingSelect();
    },
    pause() {
      sync.pauseBoth();
    },
  };
}
