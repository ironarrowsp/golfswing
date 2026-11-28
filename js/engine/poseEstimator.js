import { SWING_PROFILES } from '../data/proSwings.js';
import { getPoseAtTime } from './kinematicRenderer.js';

let poseLandmarkerPromise = null;

async function getLandmarker() {
  if (poseLandmarkerPromise) return poseLandmarkerPromise;
  poseLandmarkerPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
      );
      const landmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
          delegate: 'GPU',
        },
        runningMode: 'IMAGE',
        numPoses: 1,
      });
      return landmarker;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();
  return poseLandmarkerPromise;
}

function mapMediaPipeLandmarks(lm) {
  if (!lm || lm.length < 33) return null;
  const avg = (a, b) => ({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 });
  const neck = avg(lm[11], lm[12]);
  const pelvis = avg(lm[23], lm[24]);
  const clubGrip = avg(lm[15], lm[16]);
  return {
    head: { x: lm[0].x, y: lm[0].y },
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
}

/**
 * Detect pose on the current video frame via MediaPipe, falling back cleanly
 * to an angle-matched editable skeleton if offline or no body is detected.
 */
export async function detectPoseOnVideoFrame(videoEl, angle = 'dtl', progressRatio = 0) {
  try {
    const landmarker = await getLandmarker();
    if (landmarker && videoEl && videoEl.videoWidth > 0) {
      const res = landmarker.detect(videoEl);
      const lm = res?.landmarks?.[0];
      const mapped = mapMediaPipeLandmarks(lm);
      if (mapped) {
        return { source: 'mediapipe', joints: mapped };
      }
    }
  } catch {
    // Fall back cleanly below
  }

  const fallbackProfileId = angle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl';
  const profile = SWING_PROFILES[fallbackProfileId];
  const pose = getPoseAtTime(fallbackProfileId, progressRatio * profile.duration);
  return { source: 'manual', joints: pose.joints };
}

/**
 * Sample pose timeline + JPEG thumbnails across key swing phases for AI Analysis.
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

  // Real recorded video: sample 6 timestamps evenly across duration (or around anchor)
  const duration = Math.max(0.8, mediaAdapter?.getDuration() || swing.duration || 2.2);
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
  const videoEl = document.querySelector('#analyze-video');
  const prevTime = mediaAdapter?.getTime() || 0;

  for (const item of ratioMap) {
    const t = duration * item.ratio;
    if (mediaAdapter && videoEl && videoEl.videoWidth > 0) {
      mediaAdapter.seek(t);
      await new Promise((r) => setTimeout(r, 45));
      const det = await detectPoseOnVideoFrame(videoEl, swing.angle, item.ratio);
      timeline.push({ phase: item.phase, t, joints: det.joints });
      if (['P1', 'P4', 'P6', 'P7'].includes(item.phase)) {
        keyframes.push({ label: item.phase, dataUrl: mediaAdapter.captureFrameDataUrl(320) });
      }
    } else {
      const fallback = getPoseAtTime(
        swing.angle === 'faceon' ? 'demo_amateur_faceon' : 'demo_amateur_dtl',
        item.ratio * 2.35,
      );
      timeline.push({ phase: item.phase, t, joints: fallback.joints });
    }
  }
  if (mediaAdapter) mediaAdapter.seek(prevTime);

  return { source: 'video', profile: null, timeline, keyframes };
}
