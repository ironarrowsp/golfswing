import { SWING_PROFILES } from '../data/proSwings.js';
import { PHASE_LABELS } from '../utils/format.js';
import { clamp, lerp } from '../utils/geometry.js';
import { getPhaseAtTime, getPoseAtTime } from './kinematicRenderer.js';
import { isUserVideoBusy } from './playbackController.js';

const TASKS_VISION_ESM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm';
const TASKS_VISION_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const FULL_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

const landmarkerPromises = {
  IMAGE: null,
  VIDEO: null,
};
const poseJsonCache = new Map();
let lastVideoTimestampMs = 0;

const JOINT_KEYS = [
  'head',
  'neck',
  'lShoulder',
  'rShoulder',
  'lElbow',
  'rElbow',
  'lWrist',
  'rWrist',
  'pelvis',
  'lHip',
  'rHip',
  'lKnee',
  'rKnee',
  'lAnkle',
  'rAnkle',
  'clubGrip',
];

async function getLandmarker(runningMode = 'IMAGE') {
  const mode = runningMode === 'VIDEO' ? 'VIDEO' : 'IMAGE';
  if (landmarkerPromises[mode]) return landmarkerPromises[mode];

  landmarkerPromises[mode] = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const vision = await import(TASKS_VISION_ESM);
      const fileset = await vision.FilesetResolver.forVisionTasks(TASKS_VISION_WASM);
      for (const delegate of ['GPU', 'CPU']) {
        try {
          const landmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath: FULL_MODEL_URL,
              delegate,
            },
            runningMode: mode,
            numPoses: 1,
            minPoseDetectionConfidence: 0.3,
            minPosePresenceConfidence: 0.3,
            minTrackingConfidence: 0.3,
          });
          return landmarker;
        } catch {
          // Try next delegate
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();

  const resolved = await landmarkerPromises[mode];
  if (!resolved) landmarkerPromises[mode] = null;
  return resolved;
}

function mapMediaPipeLandmarks(lm, includeVis = false) {
  if (!lm || lm.length < 33) return null;
  const avg = (a, b) => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
  const vis = (p) => (typeof p?.visibility === 'number' ? p.visibility : 1);

  const nose = lm[0];
  const lEar = lm[7];
  const rEar = lm[8];
  const earsMid = avg(lEar, rEar);
  const head = {
    x: nose.x * 0.55 + earsMid.x * 0.45,
    y: nose.y * 0.55 + earsMid.y * 0.45,
  };
  const neck = avg(lm[11], lm[12]);
  const pelvis = avg(lm[23], lm[24]);
  const clubGrip = avg(lm[15], lm[16]);

  const joints = {
    head,
    neck,
    lShoulder: { x: lm[11].x, y: lm[11].y },
    rShoulder: { x: lm[12].x, y: lm[12].y },
    lElbow: { x: lm[13].x, y: lm[13].y },
    rElbow: { x: lm[14].x, y: lm[14].y },
    lWrist: { x: lm[15].x, y: lm[15].y },
    rWrist: { x: lm[16].x, y: lm[16].y },
    pelvis,
    lHip: { x: lm[23].x, y: lm[23].y },
    rHip: { x: lm[24].x, y: lm[24].y },
    lKnee: { x: lm[25].x, y: lm[25].y },
    rKnee: { x: lm[26].x, y: lm[26].y },
    lAnkle: { x: lm[27].x, y: lm[27].y },
    rAnkle: { x: lm[28].x, y: lm[28].y },
    clubGrip,
    clubHead: { x: clubGrip.x + 0.14, y: Math.min(0.88, clubGrip.y + 0.24) },
    ball: { x: clubGrip.x + 0.14, y: 0.85 },
  };

  if (!includeVis) return joints;

  const visibility = {
    head: Math.max(vis(nose), Math.min(vis(lEar), vis(rEar))),
    neck: Math.min(vis(lm[11]), vis(lm[12])),
    lShoulder: vis(lm[11]),
    rShoulder: vis(lm[12]),
    lElbow: vis(lm[13]),
    rElbow: vis(lm[14]),
    lWrist: vis(lm[15]),
    rWrist: vis(lm[16]),
    pelvis: Math.min(vis(lm[23]), vis(lm[24])),
    lHip: vis(lm[23]),
    rHip: vis(lm[24]),
    lKnee: vis(lm[25]),
    rKnee: vis(lm[26]),
    lAnkle: vis(lm[27]),
    rAnkle: vis(lm[28]),
    clubGrip: Math.min(vis(lm[15]), vis(lm[16])),
  };
  return { joints, visibility };
}

function median3(a, b, c) {
  if (a > b) [a, b] = [b, a];
  if (b > c) [b, c] = [c, b];
  if (a > b) [a, b] = [b, a];
  return b;
}

/**
 * Visibility-weighted gap fill, 3-point median despike, and light Gaussian smoothing.
 * Input: [{ t, joints, visibility? }, ...]
 */
export function smoothPoseFrames(rawFrames) {
  if (!Array.isArray(rawFrames) || rawFrames.length === 0) return [];
  const n = rawFrames.length;
  const frames = rawFrames.map((fr) => ({
    t: fr.t,
    joints: fr.joints ? structuredClone(fr.joints) : null,
    visibility: fr.visibility ? { ...fr.visibility } : null,
  }));

  // Golf-specific occlusion pair recovery (hands stay together on grip; far arm occluded in DTL)
  for (let i = 0; i < n; i += 1) {
    const j = frames[i].joints;
    const v = frames[i].visibility;
    if (!j || !v) continue;
    for (const [a, b] of [
      ['lWrist', 'rWrist'],
      ['rWrist', 'lWrist'],
    ]) {
      if (j[a] && j[b] && (v[a] ?? 1) < 0.35 && (v[b] ?? 1) >= 0.45) {
        j[a] = { ...j[b] };
        v[a] = Math.max(v[a] ?? 0, 0.5);
      }
    }
    for (const [elA, elB, shA] of [
      ['lElbow', 'rElbow', 'lShoulder'],
      ['rElbow', 'lElbow', 'rShoulder'],
    ]) {
      if (j[elA] && j[elB] && j[shA] && (v[elA] ?? 1) < 0.25 && (v[elB] ?? 1) >= 0.45) {
        j[elA] = {
          x: j[elB].x * 0.85 + j[shA].x * 0.15,
          y: j[elB].y * 0.85 + j[shA].y * 0.15,
        };
        v[elA] = Math.max(v[elA] ?? 0, 0.45);
      }
    }
  }

  const outJoints = Array.from({ length: n }, () => ({}));

  for (const key of JOINT_KEYS) {
    const xs = new Array(n).fill(null);
    const ys = new Array(n).fill(null);
    const vs = new Array(n).fill(0);

    for (let i = 0; i < n; i += 1) {
      const pt = frames[i]?.joints?.[key];
      if (pt && typeof pt.x === 'number' && typeof pt.y === 'number') {
        xs[i] = pt.x;
        ys[i] = pt.y;
        vs[i] = frames[i]?.visibility?.[key] ?? 1;
      }
    }

    let valid = [];
    for (let i = 0; i < n; i += 1) {
      if (xs[i] != null && vs[i] >= 0.35) valid.push(i);
    }
    if (valid.length === 0) {
      for (let i = 0; i < n; i += 1) {
        if (xs[i] != null) valid.push(i);
      }
    }
    if (valid.length === 0) continue;

    // Fill leading & trailing gaps
    const first = valid[0];
    for (let i = 0; i < first; i += 1) {
      xs[i] = xs[first];
      ys[i] = ys[first];
    }
    const last = valid[valid.length - 1];
    for (let i = last + 1; i < n; i += 1) {
      xs[i] = xs[last];
      ys[i] = ys[last];
    }

    // Interpolate interior gaps
    for (let k = 0; k < valid.length - 1; k += 1) {
      const a = valid[k];
      const b = valid[k + 1];
      if (b - a > 1) {
        for (let i = a + 1; i < b; i += 1) {
          const r = (i - a) / (b - a);
          xs[i] = xs[a] + (xs[b] - xs[a]) * r;
          ys[i] = ys[a] + (ys[b] - ys[a]) * r;
        }
      }
    }

    // 3-point median despike + [0.2, 0.6, 0.2] smooth
    const medX = [...xs];
    const medY = [...ys];
    for (let i = 1; i < n - 1; i += 1) {
      medX[i] = median3(xs[i - 1], xs[i], xs[i + 1]);
      medY[i] = median3(ys[i - 1], ys[i], ys[i + 1]);
    }
    for (let i = 0; i < n; i += 1) {
      const sx =
        i > 0 && i < n - 1
          ? 0.2 * medX[i - 1] + 0.6 * medX[i] + 0.2 * medX[i + 1]
          : medX[i];
      const sy =
        i > 0 && i < n - 1
          ? 0.2 * medY[i - 1] + 0.6 * medY[i] + 0.2 * medY[i + 1]
          : medY[i];
      outJoints[i][key] = {
        x: Number(clamp(sx, 0, 1).toFixed(4)),
        y: Number(clamp(sy, 0, 1).toFixed(4)),
      };
    }
  }

  return frames.map((fr, i) => {
    const j = outJoints[i];
    if (j.lShoulder && j.rShoulder) {
      j.neck = {
        x: Number(((j.lShoulder.x + j.rShoulder.x) * 0.5).toFixed(4)),
        y: Number(((j.lShoulder.y + j.rShoulder.y) * 0.5).toFixed(4)),
      };
    }
    if (j.lHip && j.rHip) {
      j.pelvis = {
        x: Number(((j.lHip.x + j.rHip.x) * 0.5).toFixed(4)),
        y: Number(((j.lHip.y + j.rHip.y) * 0.5).toFixed(4)),
      };
    }
    if (j.lWrist && j.rWrist) {
      j.clubGrip = {
        x: Number(((j.lWrist.x + j.rWrist.x) * 0.5).toFixed(4)),
        y: Number(((j.lWrist.y + j.rWrist.y) * 0.5).toFixed(4)),
      };
    }
    const baseClubHead = fr?.joints?.clubHead;
    const baseBall = fr?.joints?.ball;
    if (baseClubHead) j.clubHead = baseClubHead;
    if (baseBall) j.ball = baseBall;
    return { t: fr.t, joints: j };
  });
}

function estimatePhaseAtProgress(ratio) {
  if (ratio < 0.14) return 'P1';
  if (ratio < 0.28) return 'P2';
  if (ratio < 0.4) return 'P3';
  if (ratio < 0.5) return 'P4';
  if (ratio < 0.56) return 'P5';
  if (ratio < 0.6) return 'P6';
  if (ratio < 0.68) return 'P7';
  if (ratio < 0.84) return 'P8';
  return 'P9';
}

/**
 * Interpolate a pre-extracted or tracked pose timeline at timestamp `t`.
 */
export function interpolatePoseTrack(track, t, phaseLookupProfile = null) {
  const frames = track?.frames;
  if (!Array.isArray(frames) || frames.length === 0) return null;
  const dur = Math.max(0.05, Number(track.duration) || frames[frames.length - 1].t || 1);
  const clampedT = clamp(t, 0, dur);

  let lo = 0;
  let hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= clampedT) lo = mid;
    else hi = mid;
  }

  const f0 = frames[lo];
  const f1 = frames[hi];
  let joints;
  if (lo === hi || Math.abs(f1.t - f0.t) < 1e-5) {
    joints = f0.joints;
  } else {
    const ratio = clamp((clampedT - f0.t) / (f1.t - f0.t), 0, 1);
    joints = {};
    for (const key of Object.keys(f0.joints)) {
      const p0 = f0.joints[key];
      const p1 = f1.joints?.[key];
      if (p0 && p1 && typeof p0.x === 'number' && typeof p1.x === 'number') {
        joints[key] = { x: lerp(p0.x, p1.x, ratio), y: lerp(p0.y, p1.y, ratio) };
      } else {
        joints[key] = p0 || p1;
      }
    }
  }

  const phaseSource = phaseLookupProfile || (track.phases ? { phases: track.phases } : null);
  const phaseKey = phaseSource ? getPhaseAtTime(phaseSource, clampedT) : estimatePhaseAtProgress(clampedT / dur);
  return {
    t: clampedT,
    phaseKey,
    phaseLabel: PHASE_LABELS[phaseKey] || phaseKey,
    joints,
    addressJoints: track.addressJoints || frames[0].joints,
  };
}

/**
 * Fetch and cache a pre-computed pro pose JSON track.
 */
export async function loadPoseTrackJson(url) {
  if (!url) return null;
  if (poseJsonCache.has(url)) return poseJsonCache.get(url);
  const promise = fetch(url)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  poseJsonCache.set(url, promise);
  const data = await promise;
  if (!data) poseJsonCache.delete(url);
  return data;
}

function drawVideoToCanvas(video, canvas, maxSide = 640) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return false;
  const scale = Math.min(1, maxSide / Math.max(vw, vh));
  const w = Math.max(1, Math.round(vw * scale));
  const h = Math.max(1, Math.round(vh * scale));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) return false;
  ctx.drawImage(video, 0, 0, w, h);
  return true;
}

/**
 * Detect pose on the current video frame via MediaPipe IMAGE mode.
 * Does NOT silently fall back to unrelated demo poses unless `allowFallback: true`.
 */
export async function detectPoseOnVideoFrame(videoEl, angle = 'dtl', progressRatio = 0, options = {}) {
  const { allowFallback = false } = options;
  try {
    const landmarker = await getLandmarker('IMAGE');
    if (landmarker && videoEl && videoEl.videoWidth > 0) {
      const canvas = document.createElement('canvas');
      if (drawVideoToCanvas(videoEl, canvas)) {
        const res = landmarker.detect(canvas);
        const lm = res?.landmarks?.[0];
        const mapped = mapMediaPipeLandmarks(lm);
        if (mapped) {
          return { source: 'mediapipe', joints: mapped };
        }
      }
    }
  } catch {
    // Fall through below
  }

  if (!allowFallback) {
    return { source: 'none', joints: null };
  }

  const fallbackProfileId = angle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl';
  const profile = SWING_PROFILES[fallbackProfileId];
  const pose = getPoseAtTime(fallbackProfileId, progressRatio * profile.duration);
  return { source: 'manual', joints: pose.joints };
}

function seekOffscreenVideo(video, t) {
  return new Promise((resolve) => {
    if (Math.abs((video.currentTime || 0) - t) < 0.001 && video.readyState >= 2) {
      requestAnimationFrame(() => resolve());
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      requestAnimationFrame(() => resolve());
    };
    video.addEventListener('seeked', done, { once: true });
    video.currentTime = t;
    setTimeout(done, 1200);
  });
}

function waitForUserIdle() {
  return new Promise((resolve) => {
    const check = () => {
      if (!isUserVideoBusy()) {
        resolve();
        return;
      }
      setTimeout(check, 90);
    };
    check();
  });
}

/**
 * Track full-body pose across an entire user/custom video using MediaPipe VIDEO mode
 * on a detached offscreen <video>, returning a smoothed, interpolatable poseTrack.
 */
export async function buildVideoPoseTrack(blobOrUrl, { fps = 20, maxSamples = 52, onProgress = null } = {}) {
  if (!blobOrUrl) return null;
  const landmarker = await getLandmarker('VIDEO');
  if (!landmarker) return null;

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  let objectUrl = null;
  try {
    if (typeof blobOrUrl === 'string') {
      video.src = blobOrUrl;
    } else {
      objectUrl = URL.createObjectURL(blobOrUrl);
      video.src = objectUrl;
    }

    const loaded = await new Promise((resolve) => {
      video.onloadeddata = () => resolve(true);
      video.onerror = () => resolve(false);
      setTimeout(() => resolve(false), 8000);
    });
    if (!loaded || !video.videoWidth) {
      return null;
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      await seekOffscreenVideo(video, 1e6);
      await seekOffscreenVideo(video, 0);
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0.05) {
      return null;
    }

    const duration = video.duration;
    const count = Math.round(clamp(duration * fps, 12, maxSamples));
    const canvas = document.createElement('canvas');

    // Warmup decoder + VIDEO tracker on frame 0 via explicit canvas rasterization
    await waitForUserIdle();
    await seekOffscreenVideo(video, 0);
    drawVideoToCanvas(video, canvas);
    lastVideoTimestampMs = Math.max(lastVideoTimestampMs + 500, performance.now());
    landmarker.detectForVideo(canvas, Math.round(lastVideoTimestampMs));
    lastVideoTimestampMs += 33;
    landmarker.detectForVideo(canvas, Math.round(lastVideoTimestampMs));

    const rawFrames = [];
    let detectedCount = 0;
    for (let i = 0; i < count; i += 1) {
      // Always yield decoder & main thread whenever user is scrubbing or playing video
      await waitForUserIdle();
      const t = count === 1 ? 0 : (duration * i) / (count - 1);
      await seekOffscreenVideo(video, Math.min(duration - 0.002, t));
      drawVideoToCanvas(video, canvas);
      lastVideoTimestampMs += Math.max(16, Math.round((duration * 1000) / Math.max(1, count - 1)));
      const res = landmarker.detectForVideo(canvas, Math.round(lastVideoTimestampMs));
      const lm = res?.landmarks?.[0];
      const mapped = mapMediaPipeLandmarks(lm, true);
      if (mapped) {
        detectedCount += 1;
        rawFrames.push({ t: Number(t.toFixed(4)), joints: mapped.joints, visibility: mapped.visibility });
      } else {
        rawFrames.push({ t: Number(t.toFixed(4)), joints: null, visibility: null });
      }
      if (onProgress) onProgress((i + 1) / count);
      await new Promise((r) => setTimeout(r, 16));
    }

    if (detectedCount < 3) return null;

    const frames = smoothPoseFrames(rawFrames);
    return {
      version: 1,
      source: 'mediapipe',
      duration: Number(duration.toFixed(4)),
      addressJoints: frames[0].joints,
      frames,
    };
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Sample pose timeline + JPEG thumbnails across key swing phases for AI Analysis.
 * Uses a dedicated offscreen <video> for real recordings so the live scrubber/video is never disturbed.
 */
export async function extractSwingTimeline(swing, mediaAdapter) {
  if (swing.kinematicProfileId && SWING_PROFILES[swing.kinematicProfileId]) {
    const profile = SWING_PROFILES[swing.kinematicProfileId];
    const phaseKeys = ['P1', 'P2', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'];
    const timeline = phaseKeys.map((phase) => {
      const t = profile.phases[phase] ?? 0;
      const pose = getPoseAtTime(profile.id, t);
      return { phase, t, joints: pose.joints };
    });
    const keyframes = [];
    if (mediaAdapter && mediaAdapter.type === 'kinematic') {
      const prevT = mediaAdapter.getTime();
      for (const phase of ['P1', 'P4', 'P6', 'P7']) {
        mediaAdapter.seek(profile.phases[phase] ?? 0);
        keyframes.push({ label: phase, dataUrl: mediaAdapter.captureFrameDataUrl(320) });
      }
      mediaAdapter.seek(prevT);
    }
    return { source: 'kinematic', profile, timeline, keyframes };
  }

  // Real recorded video: sample 8 timestamps across duration using a detached offscreen <video>
  const ratioMap = [
    { phase: 'P1', ratio: 0.06 },
    { phase: 'P2', ratio: 0.2 },
    { phase: 'P4', ratio: 0.46 },
    { phase: 'P5', ratio: 0.53 },
    { phase: 'P6', ratio: 0.58 },
    { phase: 'P7', ratio: 0.63 },
    { phase: 'P8', ratio: 0.74 },
    { phase: 'P9', ratio: 0.9 },
  ];

  const timeline = [];
  const keyframes = [];
  let duration = Math.max(0.8, mediaAdapter?.getDuration() || swing.duration || 2.2);

  let offVideo = null;
  let offUrl = null;
  const captureCanvas = document.createElement('canvas');

  if (swing.videoBlob) {
    offVideo = document.createElement('video');
    offVideo.muted = true;
    offVideo.playsInline = true;
    offVideo.preload = 'auto';
    offUrl = URL.createObjectURL(swing.videoBlob);
    offVideo.src = offUrl;
    const ok = await new Promise((resolve) => {
      offVideo.onloadeddata = () => resolve(true);
      offVideo.onerror = () => resolve(false);
      setTimeout(() => resolve(false), 6000);
    });
    if (ok && offVideo.videoWidth > 0) {
      if (Number.isFinite(offVideo.duration) && offVideo.duration > 0.2) {
        duration = offVideo.duration;
      }
    } else {
      offVideo.removeAttribute('src');
      offVideo.load();
      URL.revokeObjectURL(offUrl);
      offVideo = null;
      offUrl = null;
    }
  }

  try {
    for (const item of ratioMap) {
      const t = duration * item.ratio;
      const tracked = swing.poseTrack ? interpolatePoseTrack(swing.poseTrack, t) : null;
      const needFrame = ['P1', 'P4', 'P6', 'P7'].includes(item.phase) || !tracked?.joints;

      if (offVideo && needFrame) {
        await seekOffscreenVideo(offVideo, Math.min(duration - 0.005, t));
      }

      if (tracked?.joints) {
        timeline.push({ phase: item.phase, t, joints: tracked.joints });
      } else if (offVideo) {
        const det = await detectPoseOnVideoFrame(offVideo, swing.angle, item.ratio, { allowFallback: true });
        timeline.push({ phase: item.phase, t, joints: det.joints });
      } else {
        const fallback = getPoseAtTime(
          swing.angle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl',
          item.ratio * 2.35,
        );
        timeline.push({ phase: item.phase, t, joints: fallback.joints });
      }

      if (offVideo && ['P1', 'P4', 'P6', 'P7'].includes(item.phase)) {
        if (drawVideoToCanvas(offVideo, captureCanvas, 320)) {
          keyframes.push({ label: item.phase, dataUrl: captureCanvas.toDataURL('image/jpeg', 0.78) });
        }
      }
    }
  } finally {
    if (offVideo) {
      offVideo.removeAttribute('src');
      offVideo.load();
    }
    if (offUrl) URL.revokeObjectURL(offUrl);
  }

  return { source: 'video', profile: null, timeline, keyframes };
}
