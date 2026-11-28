import { SWING_PROFILES } from '../data/proSwings.js';
import { PHASE_LABELS } from '../utils/format.js';
import { clamp, interpolateKeyframes } from '../utils/geometry.js';

/**
 * Determine current swing phase key (P1..P9) for a profile at timestamp `t`.
 */
export function getPhaseAtTime(profile, t) {
  const entries = Object.entries(profile.phases || {}).sort((a, b) => a[1] - b[1]);
  let current = 'P1';
  for (const [phase, pt] of entries) {
    if (t >= pt - 0.03) current = phase;
  }
  return current;
}

/**
 * Compute interpolated pose + baseline P1 pose for any kinematic profile at timestamp `t`.
 */
export function getPoseAtTime(profileId, t) {
  const profile = SWING_PROFILES[profileId] || SWING_PROFILES.rory_dtl;
  const clampedT = clamp(t, 0, profile.duration);
  const joints = interpolateKeyframes(profile.keyframes, clampedT);
  const addressJoints = profile.keyframes[0]?.joints || joints;
  const phaseKey = getPhaseAtTime(profile, clampedT);
  return {
    profile,
    t: clampedT,
    phaseKey,
    phaseLabel: PHASE_LABELS[phaseKey] || phaseKey,
    joints,
    addressJoints,
  };
}

function mapVideoTimeToModelTime(videoTime, refVideo, profile) {
  const phaseOrder = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'];
  const vPts = [];
  const mPts = [];
  for (const key of phaseOrder) {
    if (refVideo.phases?.[key] != null && profile.phases?.[key] != null) {
      vPts.push(refVideo.phases[key]);
      mPts.push(profile.phases[key]);
    }
  }
  const vDur = refVideo.duration || 1.5;
  const mDur = profile.duration || 2.3;
  if (vPts.length === 0) {
    return clamp((videoTime / Math.max(0.1, vDur)) * mDur, 0, mDur);
  }
  if (vPts[vPts.length - 1] < vDur) {
    vPts.push(vDur);
    mPts.push(mDur);
  }
  const t = clamp(videoTime, 0, vDur);
  for (let i = 0; i < vPts.length - 1; i += 1) {
    const v0 = vPts[i];
    const v1 = Math.max(v0 + 0.001, vPts[i + 1]);
    if (t <= v1 || i === vPts.length - 2) {
      const ratio = clamp((t - v0) / (v1 - v0), 0, 1);
      return clamp(mPts[i] + ratio * (mPts[i + 1] - mPts[i]), 0, mDur);
    }
  }
  return clamp(t, 0, mDur);
}

function transformJoints(joints, tf) {
  if (!tf || !joints) return joints;
  const { flipX = false, anchorSrc = { x: 0.5, y: 0.85 }, anchorDst = { x: 0.5, y: 0.85 }, scaleX = 1, scaleY = 1 } = tf;
  const out = {};
  for (const [key, pt] of Object.entries(joints)) {
    if (!pt || typeof pt.x !== 'number') {
      out[key] = pt;
      continue;
    }
    const sx = flipX ? 1 - pt.x : pt.x;
    out[key] = {
      x: anchorDst.x + (sx - anchorSrc.x) * scaleX,
      y: anchorDst.y + (pt.y - anchorSrc.y) * scaleY,
    };
  }
  return out;
}

/**
 * Compute phase-synchronized, spatially aligned pose for a real pro reference video at timestamp `t`.
 */
export function getReferenceVideoPoseAtTime(profileId, t) {
  const profile = SWING_PROFILES[profileId];
  const refVideo = profile?.referenceVideo;
  if (!profile || !refVideo) return null;
  const modelTime = mapVideoTimeToModelTime(t, refVideo, profile);
  const rawPose = getPoseAtTime(profileId, modelTime);
  const tf = refVideo.poseTransform;
  return {
    ...rawPose,
    t,
    joints: transformJoints(rawPose.joints, tf),
    addressJoints: transformJoints(rawPose.addressJoints, tf),
  };
}

/**
 * High-DPI 2D Studio Golfer Renderer for Pro models and Demo swings.
 */
export class KinematicRenderer {
  constructor(canvas, profileId, options = {}) {
    this.canvas = canvas;
    this.profileId = profileId;
    this.transparentBg = Boolean(options.transparentBg);
    this.opacity = options.opacity ?? 1;
    this.showClubTrail = options.showClubTrail ?? true;
    this.lastRenderedTime = 0;
    this.trailSamples = [];
    this._buildTrail();
    if (typeof ResizeObserver !== 'undefined' && this.canvas) {
      this._resizeObserver = new ResizeObserver(() => {
        if (this.canvas.clientWidth > 0 && this.canvas.clientHeight > 0) {
          this.render(this.lastRenderedTime);
        }
      });
      this._resizeObserver.observe(this.canvas);
    }
  }

  setProfile(profileId) {
    if (this.profileId !== profileId) {
      this.profileId = profileId;
      this._buildTrail();
    }
  }

  setTransparentBg(flag, opacity = 1) {
    this.transparentBg = Boolean(flag);
    this.opacity = opacity;
  }

  _buildTrail() {
    const profile = SWING_PROFILES[this.profileId] || SWING_PROFILES.rory_dtl;
    const samples = [];
    const steps = 64;
    for (let i = 0; i <= steps; i += 1) {
      const t = (profile.duration * i) / steps;
      const joints = interpolateKeyframes(profile.keyframes, t);
      if (joints.clubHead) {
        samples.push({
          t,
          x: joints.clubHead.x,
          y: joints.clubHead.y,
          isDownswing: t >= (profile.phases?.P4 || 1.0) && t <= (profile.phases?.P7 || 1.45),
        });
      }
    }
    this.trailSamples = samples;
  }

  render(t) {
    this.lastRenderedTime = t;
    const canvas = this.canvas;
    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, Math.round(rect.width || canvas.clientWidth || 360));
    const cssH = Math.max(300, Math.round(rect.height || canvas.clientHeight || 450));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    // Maintain a consistent 4:5 studio coordinate box centered inside canvas
    const targetAspect = 4 / 5;
    const boxAspect = cssW / cssH;
    let drawW = cssW;
    let drawH = cssH;
    let offX = 0;
    let offY = 0;
    if (boxAspect > targetAspect) {
      drawW = cssH * targetAspect;
      offX = (cssW - drawW) / 2;
    } else {
      drawH = cssW / targetAspect;
      offY = (cssH - drawH) / 2;
    }

    const toPx = (pt) => ({
      x: offX + pt.x * drawW,
      y: offY + pt.y * drawH,
    });

    if (!this.transparentBg) {
      const bg = ctx.createLinearGradient(0, 0, 0, cssH);
      bg.addColorStop(0, '#0b1622');
      bg.addColorStop(0.75, '#070f17');
      bg.addColorStop(1, '#0b1e16');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cssW, cssH);

      // Subtle studio floor horizon & mat
      const groundY = offY + 0.855 * drawH;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
      ctx.fillRect(0, groundY, cssW, cssH - groundY);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 1;
      for (let gx = 0.2; gx <= 0.85; gx += 0.2) {
        ctx.beginPath();
        ctx.moveTo(offX + gx * drawW, offY + 0.1 * drawH);
        ctx.lineTo(offX + gx * drawW, groundY);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(offX + 0.08 * drawW, groundY);
      ctx.lineTo(offX + 0.92 * drawW, groundY);
      ctx.stroke();
    }

    const pose = getPoseAtTime(this.profileId, t);
    const { joints, profile } = pose;
    ctx.globalAlpha = this.opacity;

    // Draw clubhead trail up to current time
    if (this.showClubTrail && this.trailSamples.length > 1) {
      for (let i = 1; i < this.trailSamples.length; i += 1) {
        const prev = this.trailSamples[i - 1];
        const curr = this.trailSamples[i];
        if (curr.t > t + 0.01) break;
        const p1 = toPx(prev);
        const p2 = toPx(curr);
        ctx.strokeStyle = curr.isDownswing
          ? 'rgba(34, 197, 94, 0.72)'
          : 'rgba(56, 189, 248, 0.48)';
        ctx.lineWidth = curr.isDownswing ? 3 : 2;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
    }

    // Golf ball (tee up for driver, on turf for iron)
    const isIron = profile.club === 'iron';
    if (joints.ball) {
      const b = toPx(joints.ball);
      if (!isIron) {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y + 3);
        ctx.lineTo(b.x, b.y + 13);
        ctx.stroke();
      }

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(b.x, b.y, Math.max(4.5, drawW * 0.014), 0, Math.PI * 2);
      ctx.fill();
    }

    const strokeLimb = (aName, bName, widthFactor, color) => {
      const a = toPx(joints[aName]);
      const b = toPx(joints[bName]);
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(4, drawW * widthFactor);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    };

    const jersey = profile.jerseyColor || '#10b981';
    const pants = '#1e293b';
    const skin = '#e2c5a8';

    // Back leg / Front leg
    strokeLimb('rHip', 'rKnee', 0.042, pants);
    strokeLimb('rKnee', 'rAnkle', 0.036, pants);
    strokeLimb('lHip', 'lKnee', 0.044, '#334155');
    strokeLimb('lKnee', 'lAnkle', 0.038, '#334155');

    // Shoes
    for (const ankleKey of ['rAnkle', 'lAnkle']) {
      const ak = toPx(joints[ankleKey]);
      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.ellipse(ak.x + 5, ak.y + 2, drawW * 0.028, drawW * 0.013, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Torso polygon
    const lS = toPx(joints.lShoulder);
    const rS = toPx(joints.rShoulder);
    const lH = toPx(joints.lHip);
    const rH = toPx(joints.rHip);

    ctx.fillStyle = jersey;
    ctx.beginPath();
    ctx.moveTo(lS.x, lS.y);
    ctx.lineTo(rS.x, rS.y);
    ctx.lineTo(rH.x, rH.y);
    ctx.lineTo(lH.x, lH.y);
    ctx.closePath();
    ctx.fill();

    // Shoulder bridge & pelvis belt
    strokeLimb('lShoulder', 'rShoulder', 0.034, jersey);
    strokeLimb('lHip', 'rHip', 0.03, '#0f172a');

    // Back arm & Lead arm
    strokeLimb('rShoulder', 'rElbow', 0.028, jersey);
    strokeLimb('rElbow', 'rWrist', 0.022, skin);
    strokeLimb('lShoulder', 'lElbow', 0.03, jersey);
    strokeLimb('lElbow', 'lWrist', 0.024, skin);

    // Club shaft + driver head
    const grip = toPx(joints.clubGrip);
    const cHead = toPx(joints.clubHead);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = Math.max(2.4, drawW * 0.0085);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(grip.x, grip.y);
    ctx.lineTo(cHead.x, cHead.y);
    ctx.stroke();

    // Grip highlight
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(grip.x, grip.y, Math.max(4, drawW * 0.014), 0, Math.PI * 2);
    ctx.fill();

    // Clubhead (Driver wood head vs Iron blade head)
    const angle = Math.atan2(cHead.y - grip.y, cHead.x - grip.x);
    ctx.save();
    ctx.translate(cHead.x, cHead.y);
    ctx.rotate(angle);
    if (isIron) {
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.4;
      const bw = Math.max(6, drawW * 0.018);
      const bh = Math.max(9, drawW * 0.028);
      ctx.beginPath();
      ctx.roundRect(-bw * 0.5, -bh * 0.35, bw, bh, 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(7.5, drawW * 0.026), Math.max(4.8, drawW * 0.016), 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Neck & Head with cap visor
    strokeLimb('neck', 'head', 0.024, skin);
    const hd = toPx(joints.head);
    const headR = Math.max(10, drawW * 0.038);
    ctx.fillStyle = skin;
    ctx.beginPath();
    ctx.arc(hd.x, hd.y, headR, 0, Math.PI * 2);
    ctx.fill();

    // Golf cap
    ctx.fillStyle = profile.proId === 'nelly' ? '#f8fafc' : '#0f172a';
    ctx.beginPath();
    ctx.arc(hd.x, hd.y - headR * 0.14, headR * 1.03, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = jersey;
    ctx.lineWidth = 3;
    ctx.beginPath();
    const visorDir = profile.angle === 'dtl' ? 1 : 0.25;
    ctx.moveTo(hd.x - headR * 0.4, hd.y - headR * 0.15);
    ctx.lineTo(hd.x + headR * (1.25 * visorDir), hd.y - headR * 0.05);
    ctx.stroke();

    ctx.restore();
    return {
      pose,
      contentRect: { x: offX, y: offY, width: drawW, height: drawH },
    };
  }
}
