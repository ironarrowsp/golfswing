/**
 * Aspect-ratio-aware 2D geometry and pose interpolation helpers.
 * All normalized coordinates are in [0..1] relative to the video content box.
 * Passing `aspect = width / height` prevents angle distortion on non-square canvases.
 */

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export function toAspectSpace(pt, aspect = 1) {
  return { x: pt.x * aspect, y: pt.y };
}

export function distance2D(a, b, aspect = 1) {
  const dx = (b.x - a.x) * aspect;
  const dy = b.y - a.y;
  return Math.hypot(dx, dy);
}

/**
 * Interior angle at vertex `b` formed by segments b->a and b->c, in degrees [0..180].
 */
export function calcAngle3Points(a, b, c, aspect = 1) {
  const v1x = (a.x - b.x) * aspect;
  const v1y = a.y - b.y;
  const v2x = (c.x - b.x) * aspect;
  const v2y = c.y - b.y;

  const mag1 = Math.hypot(v1x, v1y);
  const mag2 = Math.hypot(v2x, v2y);
  if (mag1 < 1e-6 || mag2 < 1e-6) return 0;

  const dot = (v1x * v2x + v1y * v2y) / (mag1 * mag2);
  return (Math.acos(clamp(dot, -1, 1)) * 180) / Math.PI;
}

/**
 * Tilt angle from horizontal axis in degrees [-180..180].
 */
export function calcLineTiltFromHorizontal(a, b, aspect = 1) {
  const dx = (b.x - a.x) * aspect;
  const dy = b.y - a.y;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

/**
 * Absolute tilt angle from vertical plumb line in degrees [0..90].
 * Ideal for spine posture / forward bend / axis lean readouts.
 */
export function calcLineTiltFromVertical(a, b, aspect = 1) {
  const dx = Math.abs((b.x - a.x) * aspect);
  const dy = Math.abs(b.y - a.y);
  if (dx < 1e-6 && dy < 1e-6) return 0;
  return (Math.atan2(dx, dy) * 180) / Math.PI;
}

/**
 * Signed angle from vertical up vector (0 = straight up, positive = leaning right).
 */
export function calcSignedVerticalTilt(bottom, top, aspect = 1) {
  const dx = (top.x - bottom.x) * aspect;
  const dy = bottom.y - top.y;
  return (Math.atan2(dx, Math.max(1e-5, dy)) * 180) / Math.PI;
}

/**
 * Distance from point `p` to segment `a`-`b` in aspect-corrected space.
 */
export function distPointToSegment(p, a, b, aspect = 1) {
  const px = p.x * aspect;
  const py = p.y;
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;

  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-9) return Math.hypot(px - ax, py - ay);

  const proj = clamp(((px - ax) * vx + (py - ay) * vy) / lenSq, 0, 1);
  return Math.hypot(px - (ax + proj * vx), py - (ay + proj * vy));
}

function catmullRom1D(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/**
 * Smoothly interpolate joint maps across time-ordered keyframes.
 */
export function interpolateKeyframes(keyframes, t) {
  if (!keyframes || keyframes.length === 0) return {};
  if (t <= keyframes[0].t) return structuredClone(keyframes[0].joints);
  const lastIdx = keyframes.length - 1;
  if (t >= keyframes[lastIdx].t) return structuredClone(keyframes[lastIdx].joints);

  let idx = 0;
  for (let i = 0; i < lastIdx; i += 1) {
    if (t >= keyframes[i].t && t <= keyframes[i + 1].t) {
      idx = i;
      break;
    }
  }

  const k0 = keyframes[Math.max(0, idx - 1)];
  const k1 = keyframes[idx];
  const k2 = keyframes[idx + 1];
  const k3 = keyframes[Math.min(lastIdx, idx + 2)];

  const span = Math.max(1e-5, k2.t - k1.t);
  const localT = clamp((t - k1.t) / span, 0, 1);

  const result = {};
  const jointNames = Object.keys(k1.joints);
  for (const name of jointNames) {
    const j1 = k1.joints[name];
    const j2 = k2.joints[name] || j1;
    const j0 = k0.joints[name] || j1;
    const j3 = k3.joints[name] || j2;

    // Clamp Catmull-Rom between neighbor bounds to prevent overshoot on static anchors like ball/ankles
    const minX = Math.min(j1.x, j2.x) - 0.035;
    const maxX = Math.max(j1.x, j2.x) + 0.035;
    const minY = Math.min(j1.y, j2.y) - 0.035;
    const maxY = Math.max(j1.y, j2.y) + 0.035;

    result[name] = {
      x: clamp(catmullRom1D(j0.x, j1.x, j2.x, j3.x, localT), minX, maxX),
      y: clamp(catmullRom1D(j0.y, j1.y, j2.y, j3.y, localT), minY, maxY),
    };
  }
  return result;
}
