import {
  calcAngle3Points,
  calcLineTiltFromVertical,
  clamp,
  distPointToSegment,
  distance2D,
} from '../utils/geometry.js';

export const GUIDE_LABELS = {
  shaftPlane: 'シャフトライン',
  elbowPlane: '肩・首ライン',
  buttLine: 'お尻の壁',
  spineGuide: '前傾基準線',
  headBox: '頭ボックス',
  centerAxis: 'センター軸',
  leadWall: '左の壁',
  trailWall: '右の壁',
  ballLine: 'ボール基準線',
};

function clipRayToBox(origin, dir, minX = 0.04, maxX = 0.96, minY = 0.06, maxY = 0.96) {
  let tMin = -Infinity;
  let tMax = Infinity;
  const eps = 1e-6;

  if (Math.abs(dir.x) < eps) {
    if (origin.x < minX || origin.x > maxX) return null;
  } else {
    let t1 = (minX - origin.x) / dir.x;
    let t2 = (maxX - origin.x) / dir.x;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
  }

  if (Math.abs(dir.y) < eps) {
    if (origin.y < minY || origin.y > maxY) return null;
  } else {
    let t1 = (minY - origin.y) / dir.y;
    let t2 = (maxY - origin.y) / dir.y;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
  }

  if (tMin > tMax) return null;
  return { tMin, tMax };
}

function isLegacyPlaceholderBall(ball, grip) {
  if (!ball || !grip) return false;
  return Math.abs(ball.y - 0.85) < 0.002 && Math.abs(ball.x - (grip.x + 0.14)) < 0.015;
}

export function createDefaultGuides(angle = 'dtl', joints = null, options = {}) {
  const aspect = Math.max(0.3, Number(options.aspect) || 0.8);
  const club = options.club === 'iron' || options.club === 'wedge' ? 'iron' : 'driver';

  if (angle === 'faceon') {
    const head = joints?.head || { x: 0.51, y: 0.24 };
    const lHip = joints?.lHip || { x: 0.42, y: 0.52 };
    const rHip = joints?.rHip || { x: 0.57, y: 0.52 };
    const grip = joints?.clubGrip || { x: 0.48, y: 0.58 };
    const ankleY =
      joints?.lAnkle && joints?.rAnkle
        ? Math.max(joints.lAnkle.y, joints.rAnkle.y)
        : joints?.lAnkle?.y || joints?.rAnkle?.y || 0.86;
    const rawBall = joints?.ball && !isLegacyPlaceholderBall(joints.ball, grip) ? joints.ball : null;
    const ball = rawBall || { x: grip.x, y: clamp(ankleY + 0.02, 0.72, 0.96) };
    return {
      centerAxis: { a: { x: head.x, y: 0.12 }, b: { x: head.x, y: 0.88 } },
      leadWall: { a: { x: lHip.x - 0.04, y: 0.2 }, b: { x: lHip.x - 0.04, y: 0.88 } },
      trailWall: { a: { x: rHip.x + 0.03, y: 0.2 }, b: { x: rHip.x + 0.03, y: 0.88 } },
      ballLine: { a: { x: ball.x, y: 0.25 }, b: { x: ball.x, y: 0.88 } },
      headBox: { cx: head.x, cy: head.y, r: 0.055 },
    };
  }

  // Down-the-Line (DTL)
  const head = joints?.head || { x: 0.44, y: 0.25 };
  const neck = joints?.neck || { x: 0.41, y: 0.32 };
  const pelvis = joints?.pelvis || { x: 0.30, y: 0.53 };
  const rawGrip = joints?.clubGrip || { x: 0.525, y: 0.575 };
  const ankleY =
    joints?.lAnkle && joints?.rAnkle
      ? Math.max(joints.lAnkle.y, joints.rAnkle.y)
      : joints?.lAnkle?.y || joints?.rAnkle?.y || 0.86;
  const bodyH = clamp(ankleY - head.y, 0.25, 0.8);
  const facing = rawGrip.x - pelvis.x >= -0.01 ? 1 : -1;

  // MediaPipe tracks wrist bone center; actual club grip sits ~3.2% of body height lower in hands.
  // Kinematic demo profiles already encode exact shaft-aligned clubGrip + clubHead.
  const isKinematic = Boolean(joints?.clubHead && joints?.ball && !isLegacyPlaceholderBall(joints.ball, rawGrip));
  const grip = isKinematic
    ? { x: rawGrip.x, y: rawGrip.y }
    : { x: rawGrip.x, y: clamp(rawGrip.y + bodyH * 0.032, 0.1, 0.92) };

  const explicitBall =
    joints?.ball && !isLegacyPlaceholderBall(joints.ball, rawGrip)
      ? { x: joints.ball.x, y: joints.ball.y }
      : null;

  let ball;
  if (explicitBall) {
    ball = explicitBall;
  } else {
    // Aspect-ratio-aware DTL address shaft plane angle (driver ~47deg, iron ~55deg from horizontal)
    const groundY = clamp(ankleY + bodyH * 0.03, grip.y + bodyH * 0.24, 0.96);
    const dy = Math.max(0.08, groundY - grip.y);
    const lieDeg = club === 'iron' ? 53 : 47;
    const dxNorm = dy / Math.tan((lieDeg * Math.PI) / 180) / aspect;
    ball = {
      x: clamp(grip.x + facing * dxNorm, 0.05, 0.95),
      y: groundY,
    };
  }

  // Shaft direction vector from ball through grip upward into backswing space
  const dir = { x: grip.x - ball.x, y: grip.y - ball.y };
  const topYLimit = clamp(head.y - bodyH * 0.22, 0.07, 0.30);
  const shaftClip = clipRayToBox(ball, dir, 0.04, 0.96, topYLimit, Math.min(0.97, ball.y + 0.005));
  const tShaftTop = shaftClip ? clamp(shaftClip.tMax, 1.4, 3.2) : 2.2;
  const shaftTop = {
    x: ball.x + dir.x * tShaftTop,
    y: ball.y + dir.y * tShaftTop,
  };

  // Parallel upper plane (shoulder/neck plane): strictly parallel to shaftPlane, passing near shoulder & neck base at address
  const trailShoulder = facing >= 0 ? joints?.rShoulder || joints?.lShoulder : joints?.lShoulder || joints?.rShoulder;
  let upperAnchor;
  if (trailShoulder && joints?.neck && joints?.head) {
    upperAnchor = {
      x: trailShoulder.x * 0.5 + joints.neck.x * 0.35 + joints.head.x * 0.15,
      y: trailShoulder.y * 0.5 + joints.neck.y * 0.35 + joints.head.y * 0.15,
    };
  } else if (trailShoulder && joints?.neck) {
    upperAnchor = {
      x: trailShoulder.x * 0.55 + joints.neck.x * 0.45,
      y: trailShoulder.y * 0.55 + joints.neck.y * 0.45,
    };
  } else if (joints?.neck && joints?.head) {
    upperAnchor = {
      x: joints.neck.x * 0.8 + joints.head.x * 0.2,
      y: joints.neck.y * 0.8 + joints.head.y * 0.2,
    };
  } else if (trailShoulder) {
    upperAnchor = { x: trailShoulder.x, y: trailShoulder.y };
  } else {
    upperAnchor = { x: neck.x, y: neck.y };
  }

  // Ensure upper plane sits clearly above shaft plane (perpendicular offset in pixel space)
  const cross = (upperAnchor.x - ball.x) * dir.y - (upperAnchor.y - ball.y) * dir.x;
  const signedAbove = facing >= 0 ? cross : -cross;
  if (signedAbove < 0.004) {
    upperAnchor = { x: neck.x, y: clamp(neck.y - bodyH * 0.04, 0.08, 0.7) };
  }

  // Intersect the parallel ray through upperAnchor with the same bottom y (= ball.y) & upper box
  const upperClip = clipRayToBox(upperAnchor, dir, 0.04, 0.96, topYLimit, Math.min(0.97, ball.y));
  let elbowBase;
  let elbowTop;
  if (upperClip && upperClip.tMax > upperClip.tMin + 0.2) {
    elbowBase = {
      x: upperAnchor.x + dir.x * upperClip.tMin,
      y: upperAnchor.y + dir.y * upperClip.tMin,
    };
    elbowTop = {
      x: upperAnchor.x + dir.x * upperClip.tMax,
      y: upperAnchor.y + dir.y * upperClip.tMax,
    };
  } else {
    const sy = upperAnchor.y - grip.y;
    const sx = upperAnchor.x - grip.x;
    elbowBase = { x: clamp(ball.x + sx, 0.04, 0.96), y: clamp(ball.y + sy, 0.06, 0.96) };
    elbowTop = { x: clamp(shaftTop.x + sx, 0.04, 0.96), y: clamp(shaftTop.y + sy, 0.06, 0.96) };
  }

  const buttX = clamp(pelvis.x - facing * Math.max(0.03, bodyH * 0.07), 0.04, 0.96);

  return {
    shaftPlane: { a: ball, b: shaftTop },
    elbowPlane: { a: elbowBase, b: elbowTop },
    buttLine: { a: { x: buttX, y: clamp(head.y - 0.04, 0.12, 0.35) }, b: { x: buttX, y: clamp(ankleY + 0.03, 0.78, 0.95) } },
    spineGuide: { a: pelvis, b: neck },
    headBox: { cx: head.x, cy: head.y, r: clamp(bodyH * 0.095, 0.036, 0.065) },
  };
}

/**
 * Interactive Overlay Canvas managing:
 * 1) One-Touch Reference Guides
 * 2) Body Parts (Head, Upper, Lower, Axis)
 * 3) Custom User Lines, Angles, Circles, Freehand Pen (Galaxy S23 Ultra S Pen & Touch)
 */
export class OverlayCanvas {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.angle = options.angle || 'dtl';
    this.club = options.club || 'driver';
    this.compact = Boolean(options.compact);
    this.interactive = options.interactive !== false;
    this.getContentRect = options.getContentRect || (() => ({ x: 0, y: 0, width: canvas.clientWidth || 360, height: canvas.clientHeight || 450 }));
    this.onDrawingsChange = options.onDrawingsChange || null;
    this.onGuidesChange = options.onGuidesChange || null;
    this.onPointerTypeDetected = options.onPointerTypeDetected || null;
    this.onJointCalibrated = options.onJointCalibrated || null;

    this.tool = 'select';
    this.color = '#facc15';
    this.lineWidth = 3;

    this.overlayConfig = {
      guidesEnabled: true,
      showLabels: true,
      activeGuides: {
        shaftPlane: true,
        elbowPlane: true,
        buttLine: true,
        spineGuide: true,
        headBox: true,
        centerAxis: true,
        leadWall: true,
        trailWall: true,
        ballLine: true,
      },
      bodyParts: { head: true, upper: true, lower: true, axis: true },
    };

    this.guides = createDefaultGuides(this.angle);
    this.pose = null; // { joints, addressJoints, phaseLabel }
    this.drawings = [];
    this.undoStack = [];
    this.redoStack = [];

    this.activeInteraction = null;
    this.pendingAnglePoints = [];
    this.touchReticle = null;
    this.contentRect = { x: 0, y: 0, width: 360, height: 450 };

    this._bindEvents();
    this._syncSize();
  }

  _bindEvents() {
    this._resizeObserver = new ResizeObserver(() => {
      this._syncSize();
      this.render();
    });
    this._resizeObserver.observe(this.canvas);

    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    this.canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
    this.canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this._onPointerUp(e));
  }

  destroy() {
    this._resizeObserver?.disconnect();
  }

  _syncSize() {
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width || this.canvas.clientWidth || 360));
    const h = Math.max(1, Math.round(rect.height || this.canvas.clientHeight || 450));
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
    }
    this.cssWidth = w;
    this.cssHeight = h;
    this.dpr = dpr;
    this.contentRect = this.getContentRect() || { x: 0, y: 0, width: w, height: h };
  }

  setAngle(angle, joints = null, options = {}) {
    this.angle = angle;
    if (options.club) this.club = options.club;
    this._syncSize();
    this.guides = createDefaultGuides(angle, joints, {
      aspect: this._getAspect(),
      club: this.club,
    });
    this.render();
  }

  setGuides(guides) {
    if (guides) {
      this.guides = structuredClone(guides);
    } else {
      this._syncSize();
      this.guides = createDefaultGuides(this.angle, this.pose?.addressJoints || this.pose?.joints, {
        aspect: this._getAspect(),
        club: this.club,
      });
    }
    this.render();
  }

  autoFitGuidesToPose() {
    this._syncSize();
    // Prefer currently displayed frame pose so user can scrub to exact address frame and tap Auto-Fit
    const joints = this.pose?.joints || this.pose?.addressJoints;
    this.guides = createDefaultGuides(this.angle, joints, {
      aspect: this._getAspect(),
      club: this.club,
    });
    this.render();
    return structuredClone(this.guides);
  }

  setPose(pose) {
    this.pose = pose;
    this.render();
  }

  setConfig(config) {
    this.overlayConfig = {
      ...this.overlayConfig,
      ...config,
      activeGuides: {
        ...this.overlayConfig.activeGuides,
        ...(config.activeGuides || {}),
      },
      bodyParts: {
        ...this.overlayConfig.bodyParts,
        ...(config.bodyParts || {}),
      },
    };
    this.render();
  }

  setTool(tool) {
    this.tool = tool;
    this.pendingAnglePoints = [];
    this.activeInteraction = null;
    this.render();
  }

  setColor(color) {
    this.color = color;
  }

  loadDrawings(drawings = []) {
    this.drawings = structuredClone(drawings || []);
    this.undoStack = [];
    this.redoStack = [];
    this.render();
  }

  serializeDrawings() {
    return structuredClone(this.drawings);
  }

  _pushUndo() {
    this.undoStack.push(structuredClone(this.drawings));
    if (this.undoStack.length > 40) this.undoStack.shift();
    this.redoStack = [];
  }

  undo() {
    if (this.pendingAnglePoints.length > 0) {
      this.pendingAnglePoints.pop();
      this.render();
      return;
    }
    if (this.undoStack.length === 0) return;
    this.redoStack.push(structuredClone(this.drawings));
    this.drawings = this.undoStack.pop();
    this._notifyChange();
    this.render();
  }

  redo() {
    if (this.redoStack.length === 0) return;
    this.undoStack.push(structuredClone(this.drawings));
    this.drawings = this.redoStack.pop();
    this._notifyChange();
    this.render();
  }

  clearDrawings() {
    if (this.drawings.length === 0 && this.pendingAnglePoints.length === 0) return;
    this._pushUndo();
    this.drawings = [];
    this.pendingAnglePoints = [];
    this._notifyChange();
    this.render();
  }

  _notifyChange() {
    if (this.onDrawingsChange) {
      this.onDrawingsChange(this.serializeDrawings());
    }
  }

  _clientToNorm(e, useTouchOffset = false) {
    const rect = this.canvas.getBoundingClientRect();
    this.contentRect = this.getContentRect() || { x: 0, y: 0, width: rect.width, height: rect.height };
    const yOffset = useTouchOffset && e.pointerType === 'touch' ? -28 : 0;
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top + yOffset;
    return {
      x: clamp((cx - this.contentRect.x) / Math.max(1, this.contentRect.width), -0.05, 1.05),
      y: clamp((cy - this.contentRect.y) / Math.max(1, this.contentRect.height), -0.05, 1.05),
    };
  }

  _normToPx(pt) {
    return {
      x: this.contentRect.x + pt.x * this.contentRect.width,
      y: this.contentRect.y + pt.y * this.contentRect.height,
    };
  }

  _getAspect() {
    return Math.max(0.2, this.contentRect.width / Math.max(1, this.contentRect.height));
  }

  _hitTestHandles(pt) {
    const aspect = this._getAspect();
    const thresh = 0.045;

    // 1) Calibration joint pins if calibrate mode
    if (this.tool === 'calibrate' && this.pose?.joints) {
      for (const [key, jPt] of Object.entries(this.pose.joints)) {
        if (distance2D(pt, jPt, aspect) < thresh) {
          return { kind: 'joint', key };
        }
      }
      return null;
    }

    // 2) Custom drawing endpoints
    for (let i = this.drawings.length - 1; i >= 0; i -= 1) {
      const item = this.drawings[i];
      if (item.type === 'line') {
        if (distance2D(pt, item.a, aspect) < thresh) return { kind: 'drawing-pt', index: i, prop: 'a' };
        if (distance2D(pt, item.b, aspect) < thresh) return { kind: 'drawing-pt', index: i, prop: 'b' };
        if (distPointToSegment(pt, item.a, item.b, aspect) < thresh * 0.7) {
          return { kind: 'drawing-move', index: i, startPt: pt, orig: structuredClone(item) };
        }
      } else if (item.type === 'angle') {
        for (const prop of ['a', 'b', 'c']) {
          if (distance2D(pt, item[prop], aspect) < thresh) {
            return { kind: 'drawing-pt', index: i, prop };
          }
        }
      } else if (item.type === 'circle') {
        if (distance2D(pt, item.center, aspect) < thresh) {
          return { kind: 'drawing-pt', index: i, prop: 'center' };
        }
      }
    }

    // 3) Reference guide handles
    if (this.overlayConfig.guidesEnabled) {
      for (const [gKey, guide] of Object.entries(this.guides)) {
        if (!this.overlayConfig.activeGuides[gKey]) continue;
        if (guide.a && guide.b) {
          if (distance2D(pt, guide.a, aspect) < thresh) return { kind: 'guide-pt', gKey, prop: 'a' };
          if (distance2D(pt, guide.b, aspect) < thresh) return { kind: 'guide-pt', gKey, prop: 'b' };
        } else if (guide.cx != null) {
          if (distance2D(pt, { x: guide.cx, y: guide.cy }, aspect) < thresh * 1.2) {
            return { kind: 'guide-circle', gKey };
          }
        }
      }
    }
    return null;
  }

  _onPointerDown(e) {
    if (!this.interactive) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.onPointerTypeDetected) {
      this.onPointerTypeDetected(e.pointerType);
    }

    this.canvas.setPointerCapture(e.pointerId);
    const useOffset = this.tool !== 'select' && this.tool !== 'pen';
    const pt = this._clientToNorm(e, useOffset);
    if (e.pointerType === 'touch' && this.tool !== 'select') {
      this.touchReticle = pt;
    }

    if (this.tool === 'select' || this.tool === 'calibrate') {
      const hit = this._hitTestHandles(this._clientToNorm(e, false));
      if (hit) {
        if (hit.kind.startsWith('drawing')) this._pushUndo();
        this.activeInteraction = { pointerId: e.pointerId, hit };
      }
      this.render();
      return;
    }

    if (this.tool === 'angle') {
      this.pendingAnglePoints.push(pt);
      if (this.pendingAnglePoints.length === 3) {
        this._pushUndo();
        this.drawings.push({
          id: `d_${Date.now()}`,
          type: 'angle',
          color: this.color,
          width: this.lineWidth,
          a: this.pendingAnglePoints[0],
          b: this.pendingAnglePoints[1],
          c: this.pendingAnglePoints[2],
        });
        this.pendingAnglePoints = [];
        this._notifyChange();
      }
      this.render();
      return;
    }

    this._pushUndo();
    if (this.tool === 'line') {
      const item = { id: `d_${Date.now()}`, type: 'line', color: this.color, width: this.lineWidth, a: pt, b: pt };
      this.drawings.push(item);
      this.activeInteraction = { pointerId: e.pointerId, hit: { kind: 'creating', index: this.drawings.length - 1 } };
    } else if (this.tool === 'circle') {
      const item = { id: `d_${Date.now()}`, type: 'circle', color: this.color, width: this.lineWidth, center: pt, r: 0.01 };
      this.drawings.push(item);
      this.activeInteraction = { pointerId: e.pointerId, hit: { kind: 'creating-circle', index: this.drawings.length - 1 } };
    } else if (this.tool === 'pen') {
      const pressureScale = e.pointerType === 'pen' && e.pressure > 0 ? 0.65 + e.pressure * 0.9 : 1;
      const item = {
        id: `d_${Date.now()}`,
        type: 'pen',
        color: this.color,
        width: Math.max(2, this.lineWidth * pressureScale),
        points: [pt],
      };
      this.drawings.push(item);
      this.activeInteraction = { pointerId: e.pointerId, hit: { kind: 'creating-pen', index: this.drawings.length - 1 } };
    }
    this.render();
  }

  _onPointerMove(e) {
    if (!this.activeInteraction || this.activeInteraction.pointerId !== e.pointerId) return;
    const useOffset = this.tool !== 'select' && this.tool !== 'pen';
    const pt = this._clientToNorm(e, useOffset);
    if (e.pointerType === 'touch' && this.tool !== 'select') {
      this.touchReticle = pt;
    }

    const { hit } = this.activeInteraction;
    const aspect = this._getAspect();

    if (hit.kind === 'creating') {
      this.drawings[hit.index].b = pt;
    } else if (hit.kind === 'creating-circle') {
      const item = this.drawings[hit.index];
      item.r = Math.max(0.015, distance2D(item.center, pt, aspect));
    } else if (hit.kind === 'creating-pen') {
      const pts = this.drawings[hit.index].points;
      const last = pts[pts.length - 1];
      if (!last || distance2D(last, pt, aspect) > 0.004) {
        pts.push(pt);
      }
    } else if (hit.kind === 'drawing-pt') {
      this.drawings[hit.index][hit.prop] = pt;
    } else if (hit.kind === 'drawing-move') {
      const dx = pt.x - hit.startPt.x;
      const dy = pt.y - hit.startPt.y;
      this.drawings[hit.index].a = { x: hit.orig.a.x + dx, y: hit.orig.a.y + dy };
      this.drawings[hit.index].b = { x: hit.orig.b.x + dx, y: hit.orig.b.y + dy };
    } else if (hit.kind === 'guide-pt') {
      const prevGuide = structuredClone(this.guides[hit.gKey]);
      this.guides[hit.gKey][hit.prop] = pt;
      // Keep elbowPlane strictly parallel when user adjusts shaftPlane
      if (hit.gKey === 'shaftPlane' && this.guides.elbowPlane?.a && this.guides.elbowPlane?.b) {
        const sp = this.guides.shaftPlane;
        const ep = this.guides.elbowPlane;
        const oldDx = prevGuide.b.x - prevGuide.a.x;
        const oldDy = prevGuide.b.y - prevGuide.a.y;
        const oldLen = Math.hypot(oldDx * aspect, oldDy);
        const newDx = sp.b.x - sp.a.x;
        const newDy = sp.b.y - sp.a.y;
        const newLen = Math.hypot(newDx * aspect, newDy);
        if (oldLen > 0.02 && newLen > 0.02) {
          // Preserve signed perpendicular distance (in pixel space) of elbowPlane midpoint from shaftPlane
          const eMid = { x: (ep.a.x + ep.b.x) * 0.5, y: (ep.a.y + ep.b.y) * 0.5 };
          const oldNx = -oldDy / oldLen;
          const oldNy = (oldDx * aspect) / oldLen;
          const perpDist = (eMid.x - prevGuide.a.x) * aspect * oldNx + (eMid.y - prevGuide.a.y) * oldNy;
          const newNx = -newDy / newLen;
          const newNy = (newDx * aspect) / newLen;
          const shiftX = (newNx * perpDist) / aspect;
          const shiftY = newNy * perpDist;
          this.guides.elbowPlane = {
            a: { x: sp.a.x + shiftX, y: sp.a.y + shiftY },
            b: { x: sp.b.x + shiftX, y: sp.b.y + shiftY },
          };
        }
      }
    } else if (hit.kind === 'guide-circle') {
      this.guides[hit.gKey].cx = pt.x;
      this.guides[hit.gKey].cy = pt.y;
    } else if (hit.kind === 'joint' && this.pose?.joints?.[hit.key]) {
      this.pose.joints[hit.key] = pt;
      if (this.onJointCalibrated) this.onJointCalibrated(hit.key, pt);
    }

    this.render();
  }

  _onPointerUp(e) {
    if (this.activeInteraction && this.activeInteraction.pointerId === e.pointerId) {
      const { hit } = this.activeInteraction;
      // Remove accidental 0-length line taps
      if (hit.kind === 'creating') {
        const item = this.drawings[hit.index];
        if (item && distance2D(item.a, item.b, this._getAspect()) < 0.012) {
          this.drawings.pop();
        }
      }
      this.activeInteraction = null;
      if (hit.kind === 'guide-pt' || hit.kind === 'guide-circle') {
        if (this.onGuidesChange) {
          this.onGuidesChange(structuredClone(this.guides));
        }
      } else {
        this._notifyChange();
      }
    }
    this.touchReticle = null;
    this.render();
  }

  _drawPillLabel(ctx, x, y, text, color, bg = 'rgba(9, 14, 19, 0.62)', placedBoxes = null) {
    ctx.save();
    const isSmall = this.compact || this.cssWidth < 260;
    const fontSize = isSmall ? 8 : 9;
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const padX = isSmall ? 3 : 4;
    const metrics = ctx.measureText(text);
    const w = metrics.width + padX * 2;
    const h = isSmall ? 12 : 13.5;
    let rx = clamp(x - w / 2, 3, this.cssWidth - w - 3);
    let ry = clamp(y - h / 2, 28, this.cssHeight - h - 3);

    if (placedBoxes) {
      const overlaps = (bx, by) =>
        placedBoxes.some((b) => bx < b.x + b.w + 2 && bx + w + 2 > b.x && by < b.y + b.h + 2 && by + h + 2 > b.y);
      let tries = 0;
      while (overlaps(rx, ry) && tries < 6) {
        ry = clamp(ry + (tries % 2 === 0 ? -(h + 2) : (h + 2) * Math.ceil((tries + 1) / 2)), 28, this.cssHeight - h - 3);
        tries += 1;
      }
      placedBoxes.push({ x: rx, y: ry, w, h });
    }

    ctx.fillStyle = bg;
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.75;
    ctx.beginPath();
    ctx.roundRect(rx, ry, w, h, h / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + padX, ry + h / 2 + 0.5);
    ctx.restore();
  }

  render() {
    this._syncSize();
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(this.dpr, this.dpr);
    ctx.clearRect(0, 0, this.cssWidth, this.cssHeight);

    const aspect = this._getAspect();
    const placedBoxes = [];

    // Layer 1: One-Touch Reference Guides
    if (this.overlayConfig.guidesEnabled) {
      this._renderGuides(ctx, aspect, placedBoxes);
    }

    // Layer 2: Head / Upper / Lower / Axis Body Lines
    if (this.pose?.joints) {
      this._renderBodyParts(ctx, aspect, placedBoxes);
    }

    // Layer 3: Custom User Lines, Angles, Circles, Freehand
    this._renderCustomDrawings(ctx, aspect, placedBoxes);

    // Pending 3-point angle points
    if (this.pendingAnglePoints.length > 0) {
      ctx.save();
      ctx.strokeStyle = this.color;
      ctx.fillStyle = this.color;
      ctx.lineWidth = 2;
      const pts = this.pendingAnglePoints.map((p) => this._normToPx(p));
      if (pts.length === 2) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        ctx.lineTo(pts[1].x, pts[1].y);
        ctx.stroke();
      }
      for (const p of pts) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Touch Targeting Reticle (-28px lifted precision crosshair for Galaxy finger use)
    if (this.touchReticle) {
      const rp = this._normToPx(this.touchReticle);
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, 14, 0, Math.PI * 2);
      ctx.moveTo(rp.x - 19, rp.y);
      ctx.lineTo(rp.x + 19, rp.y);
      ctx.moveTo(rp.x, rp.y - 19);
      ctx.lineTo(rp.x, rp.y + 19);
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  _renderGuides(ctx, aspect, placedBoxes) {
    const active = this.overlayConfig.activeGuides || {};
    const showLabels = this.overlayConfig.showLabels !== false;
    const styleMap = {
      shaftPlane: { color: '#a3e635', dash: [6, 5], label: 'シャフト' },
      elbowPlane: { color: '#38bdf8', dash: [5, 5], label: '肩・首' },
      buttLine: { color: '#fb923c', dash: [5, 4], label: 'お尻の壁' },
      spineGuide: { color: '#f43f5e', dash: [4, 4], label: '前傾基準' },
      headBox: { color: '#38bdf8', dash: [4, 4], label: '頭枠' },
      centerAxis: { color: '#f43f5e', dash: [5, 4], label: 'センター軸' },
      leadWall: { color: '#22c55e', dash: [5, 4], label: '左の壁' },
      trailWall: { color: '#fb923c', dash: [5, 4], label: '右の壁' },
      ballLine: { color: '#a3e635', dash: [5, 5], label: 'ボール線' },
    };

    const allowedKeys =
      this.angle === 'faceon'
        ? ['centerAxis', 'leadWall', 'trailWall', 'ballLine', 'headBox']
        : ['shaftPlane', 'elbowPlane', 'buttLine', 'spineGuide', 'headBox'];

    const activeGuideKey =
      this.activeInteraction?.hit?.kind === 'guide-pt' || this.activeInteraction?.hit?.kind === 'guide-circle'
        ? this.activeInteraction.hit.gKey
        : null;
    const isSmall = this.compact || this.cssWidth < 260;

    for (const key of allowedKeys) {
      if (!active[key] || !this.guides[key]) continue;
      const g = this.guides[key];
      const st = styleMap[key];
      const isDraggingThis = activeGuideKey === key;
      ctx.save();
      ctx.globalAlpha = isDraggingThis ? 0.95 : 0.62;
      ctx.strokeStyle = st.color;
      ctx.lineWidth = isDraggingThis ? 2 : isSmall ? 1.2 : 1.5;
      ctx.setLineDash(st.dash);

      if (g.a && g.b) {
        const pa = this._normToPx(g.a);
        const pb = this._normToPx(g.b);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();
        ctx.setLineDash([]);

        if (key === 'spineGuide') {
          const deg = Math.round(calcLineTiltFromVertical(g.a, g.b, aspect));
          const hasLiveAxis = Boolean(this.pose?.joints && this.overlayConfig.bodyParts?.axis);
          if (isDraggingThis || (showLabels && !hasLiveAxis)) {
            ctx.globalAlpha = 1;
            const labelText = isDraggingThis ? `${st.label} ${deg}°` : `前傾 ${deg}°`;
            this._drawPillLabel(ctx, pb.x + (isSmall ? 18 : 24), pb.y - 6, labelText, st.color, undefined, placedBoxes);
          }
        } else if (isDraggingThis) {
          ctx.globalAlpha = 1;
          this._drawPillLabel(ctx, pb.x, pb.y - 12, st.label, st.color, undefined, placedBoxes);
        }

        if (this.interactive && this.tool === 'select') {
          ctx.globalAlpha = isDraggingThis ? 0.95 : 0.55;
          ctx.fillStyle = 'rgba(9, 14, 19, 0.7)';
          ctx.strokeStyle = st.color;
          ctx.lineWidth = 1.4;
          for (const hp of [pa, pb]) {
            ctx.beginPath();
            ctx.arc(hp.x, hp.y, isDraggingThis ? 4.5 : 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }
      } else if (g.cx != null) {
        const pc = this._normToPx({ x: g.cx, y: g.cy });
        const rPx = g.r * this.contentRect.height;
        ctx.beginPath();
        ctx.arc(pc.x, pc.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        if (isDraggingThis) {
          ctx.globalAlpha = 1;
          this._drawPillLabel(ctx, pc.x, pc.y - rPx - 12, st.label, st.color, undefined, placedBoxes);
        }
      }
      ctx.restore();
    }
  }

  _renderBodyParts(ctx, aspect, placedBoxes) {
    const parts = this.overlayConfig.bodyParts || {};
    const showLabels = this.overlayConfig.showLabels !== false;
    const j = this.pose.joints;
    const base = this.pose.addressJoints || j;
    const isSmall = this.compact || this.cssWidth < 260;
    const wScale = isSmall ? 0.72 : 0.85;

    const drawSeg = (a, b, color, width = 2.6, glow = false, alpha = 0.76) => {
      if (!a || !b) return;
      const pa = this._normToPx(a);
      const pb = this._normToPx(b);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.2, width * wScale);
      ctx.lineCap = 'round';
      if (glow) {
        ctx.shadowColor = color;
        ctx.shadowBlur = isSmall ? 2 : 4;
      }
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
      ctx.restore();
    };

    const drawNode = (pt, color, r = 3) => {
      if (!pt) return;
      const p = this._normToPx(pt);
      ctx.save();
      ctx.globalAlpha = 0.8;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2, r * wScale), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    // 1. 下半身 (Lower Body — Emerald #22c55e)
    if (parts.lower) {
      const c = '#22c55e';
      drawSeg(j.lHip, j.rHip, c, 2.8);
      drawSeg(j.lHip, j.lKnee, c, 2.4);
      drawSeg(j.lKnee, j.lAnkle, c, 2.4);
      drawSeg(j.rHip, j.rKnee, c, 2.4);
      drawSeg(j.rKnee, j.rAnkle, c, 2.4);
      drawNode(j.lHip, c);
      drawNode(j.rHip, c);
      drawNode(j.lKnee, c);
      drawNode(j.rKnee, c);
      if (showLabels) {
        const kneeAngle = Math.round(calcAngle3Points(j.lHip, j.lKnee, j.lAnkle, aspect));
        const kp = this._normToPx(j.lKnee);
        this._drawPillLabel(ctx, kp.x - (isSmall ? 18 : 22), kp.y, `膝 ${kneeAngle}°`, c, undefined, placedBoxes);
      }
    }

    // 2. 上半身 (Upper Body — Amber #f59e0b)
    if (parts.upper) {
      const c = '#f59e0b';
      drawSeg(j.lShoulder, j.rShoulder, c, 2.8);
      drawSeg(j.lShoulder, j.lElbow, c, 2.2);
      drawSeg(j.lElbow, j.lWrist, c, 2.2);
      drawSeg(j.rShoulder, j.rElbow, c, 2.2);
      drawSeg(j.rElbow, j.rWrist, c, 2.2);
      drawSeg(j.lShoulder, j.lHip, 'rgba(245, 158, 11, 0.4)', 1.6);
      drawSeg(j.rShoulder, j.rHip, 'rgba(245, 158, 11, 0.4)', 1.6);
      drawNode(j.lShoulder, c);
      drawNode(j.rShoulder, c);
      drawNode(j.lElbow, c);
      drawNode(j.rElbow, c);
      if (showLabels && j.lElbow) {
        const ep = this._normToPx(j.lElbow);
        const pelPx = j.pelvis ? this._normToPx(j.pelvis) : ep;
        const dirX = ep.x >= pelPx.x ? 1 : -1;
        const leadArm = Math.round(calcAngle3Points(j.lShoulder, j.lElbow, j.lWrist, aspect));
        this._drawPillLabel(
          ctx,
          ep.x + dirX * (isSmall ? 18 : 22),
          ep.y - 6,
          `腕 ${leadArm}°`,
          c,
          undefined,
          placedBoxes,
        );
      }
    }

    // 3. 頭 (Head — Sky Blue #38bdf8)
    if (parts.head && j.head) {
      const c = '#38bdf8';
      const hp = this._normToPx(j.head);
      const bp = this._normToPx(base.head || j.head);
      ctx.save();
      ctx.globalAlpha = 0.72;
      ctx.strokeStyle = c;
      ctx.lineWidth = isSmall ? 1.5 : 1.9;
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, isSmall ? 8.5 : 11, 0, Math.PI * 2);
      ctx.stroke();

      // Address head origin cross + drift vector
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(bp.x - 5, bp.y);
      ctx.lineTo(bp.x + 5, bp.y);
      ctx.moveTo(bp.x, bp.y - 5);
      ctx.lineTo(bp.x, bp.y + 5);
      ctx.moveTo(bp.x, bp.y);
      ctx.lineTo(hp.x, hp.y);
      ctx.stroke();
      ctx.restore();

      if (showLabels) {
        const driftCm = (distance2D(base.head || j.head, j.head, aspect) * 175).toFixed(1);
        this._drawPillLabel(ctx, hp.x, hp.y - (isSmall ? 16 : 20), `頭 ${driftCm}cm`, c, undefined, placedBoxes);
      }
    }

    // 4. 軸ライン (Spine Axis — Rose Red #f43f5e)
    if (parts.axis && j.neck && j.pelvis) {
      const c = '#f43f5e';
      const pelPx = this._normToPx(j.pelvis);
      const neckPx = this._normToPx(j.neck);
      ctx.save();
      ctx.strokeStyle = 'rgba(244, 63, 94, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(pelPx.x, pelPx.y + 14);
      ctx.lineTo(pelPx.x, neckPx.y - 20);
      ctx.stroke();
      ctx.restore();

      const extNeck = {
        x: j.neck.x + (j.neck.x - j.pelvis.x) * 0.28,
        y: j.neck.y + (j.neck.y - j.pelvis.y) * 0.28,
      };
      drawSeg(j.pelvis, extNeck, c, 3.0, true, 0.8);
      drawNode(j.pelvis, c, 3.6);
      drawNode(j.neck, c, 3.6);

      if (showLabels) {
        const spineDeg = Math.round(calcLineTiltFromVertical(j.pelvis, j.neck, aspect));
        this._drawPillLabel(
          ctx,
          (pelPx.x + neckPx.x) * 0.5 - (isSmall ? 20 : 26),
          (pelPx.y + neckPx.y) * 0.5,
          `軸 ${spineDeg}°`,
          c,
          undefined,
          placedBoxes,
        );
      }
    }

    // Calibrate handles
    if (this.interactive && this.tool === 'calibrate') {
      for (const pt of Object.values(j)) {
        const p = this._normToPx(pt);
        ctx.save();
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  _renderCustomDrawings(ctx, aspect, placedBoxes) {
    const showLabels = this.overlayConfig.showLabels !== false;
    for (const item of this.drawings) {
      ctx.save();
      ctx.strokeStyle = item.color || '#facc15';
      ctx.fillStyle = item.color || '#facc15';
      ctx.lineWidth = item.width || 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (item.type === 'line') {
        const pa = this._normToPx(item.a);
        const pb = this._normToPx(item.b);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.stroke();

        if (showLabels) {
          const tiltV = Math.round(calcLineTiltFromVertical(item.a, item.b, aspect));
          const dx = pb.x - pa.x;
          const dy = pb.y - pa.y;
          const len = Math.max(1, Math.hypot(dx, dy));
          // Offset label along line normal away from the stroke itself
          const nx = -dy / len;
          const ny = dx / len;
          const lx = (pa.x + pb.x) / 2 + nx * 16;
          const ly = (pa.y + pb.y) / 2 + ny * 16;
          this._drawPillLabel(ctx, lx, ly, `${tiltV}°`, item.color, undefined, placedBoxes);
        }

        if (this.interactive && this.tool === 'select') {
          for (const hp of [pa, pb]) {
            ctx.beginPath();
            ctx.arc(hp.x, hp.y, 4.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (item.type === 'angle') {
        const pa = this._normToPx(item.a);
        const pb = this._normToPx(item.b);
        const pc = this._normToPx(item.c);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.lineTo(pc.x, pc.y);
        ctx.stroke();

        const a1 = Math.atan2(pa.y - pb.y, pa.x - pb.x);
        const a2 = Math.atan2(pc.y - pb.y, pc.x - pb.x);
        let diff = a2 - a1;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(pb.x, pb.y);
        ctx.arc(pb.x, pb.y, 20, a1, a1 + diff, diff < 0);
        ctx.closePath();
        ctx.globalAlpha = 0.2;
        ctx.fill();
        ctx.globalAlpha = 1;

        if (showLabels) {
          const deg = calcAngle3Points(item.a, item.b, item.c, aspect);
          // Place angle label along the exterior bisector so it never covers the joint or legs
          const bisector = a1 + diff * 0.5 + Math.PI;
          const offsetDist = 28;
          const lx = pb.x + Math.cos(bisector) * offsetDist;
          const ly = pb.y + Math.sin(bisector) * offsetDist;
          this._drawPillLabel(ctx, lx, ly, `${deg.toFixed(1)}°`, item.color, undefined, placedBoxes);
        }

        if (this.interactive) {
          for (const hp of [pa, pb, pc]) {
            ctx.beginPath();
            ctx.arc(hp.x, hp.y, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (item.type === 'circle') {
        const pc = this._normToPx(item.center);
        const rPx = item.r * this.contentRect.height;
        ctx.beginPath();
        ctx.arc(pc.x, pc.y, rPx, 0, Math.PI * 2);
        ctx.stroke();
      } else if (item.type === 'pen' && item.points?.length > 1) {
        const pts = item.points.map((p) => this._normToPx(p));
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i += 1) {
          const midX = (pts[i].x + pts[i + 1].x) * 0.5;
          const midY = (pts[i].y + pts[i + 1].y) * 0.5;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
