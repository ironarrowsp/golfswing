import {
  calcAngle3Points,
  calcLineTiltFromVertical,
  clamp,
  distPointToSegment,
  distance2D,
} from '../utils/geometry.js';

export const GUIDE_LABELS = {
  shaftPlane: 'シャフトライン',
  elbowPlane: 'エルボーライン',
  buttLine: 'お尻の壁',
  spineGuide: '前傾基準線',
  headBox: '頭ボックス',
  centerAxis: 'センター軸',
  leadWall: '左の壁',
  trailWall: '右の壁',
  ballLine: 'ボール基準線',
};

export function createDefaultGuides(angle = 'dtl', joints = null) {
  if (angle === 'faceon') {
    const head = joints?.head || { x: 0.51, y: 0.24 };
    const lHip = joints?.lHip || { x: 0.42, y: 0.52 };
    const rHip = joints?.rHip || { x: 0.57, y: 0.52 };
    const ball = joints?.ball || { x: 0.42, y: 0.85 };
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
  const grip = joints?.clubGrip || { x: 0.525, y: 0.575 };
  const ball = joints?.ball || { x: 0.74, y: 0.85 };

  // Extend shaft plane from ball through grip up into backswing space
  const dx = grip.x - ball.x;
  const dy = grip.y - ball.y;
  const shaftTop = { x: ball.x + dx * 2.4, y: ball.y + dy * 2.4 };
  const elbowTop = { x: shaftTop.x, y: shaftTop.y - 0.11 };
  const elbowBase = { x: ball.x, y: ball.y - 0.11 };

  return {
    shaftPlane: { a: ball, b: shaftTop },
    elbowPlane: { a: elbowBase, b: elbowTop },
    buttLine: { a: { x: pelvis.x - 0.04, y: 0.22 }, b: { x: pelvis.x - 0.04, y: 0.88 } },
    spineGuide: { a: pelvis, b: neck },
    headBox: { cx: head.x, cy: head.y, r: 0.052 },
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
    this.compact = Boolean(options.compact);
    this.interactive = options.interactive !== false;
    this.getContentRect = options.getContentRect || (() => ({ x: 0, y: 0, width: canvas.clientWidth || 360, height: canvas.clientHeight || 450 }));
    this.onDrawingsChange = options.onDrawingsChange || null;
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

  setAngle(angle, joints = null) {
    this.angle = angle;
    this.guides = createDefaultGuides(angle, joints);
    this.render();
  }

  setGuides(guides) {
    if (guides) {
      this.guides = structuredClone(guides);
    } else {
      this.guides = createDefaultGuides(this.angle, this.pose?.addressJoints || this.pose?.joints);
    }
    this.render();
  }

  autoFitGuidesToPose() {
    const joints = this.pose?.addressJoints || this.pose?.joints;
    this.guides = createDefaultGuides(this.angle, joints);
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
      this.guides[hit.gKey][hit.prop] = pt;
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
      this._notifyChange();
    }
    this.touchReticle = null;
    this.render();
  }

  _drawPillLabel(ctx, x, y, text, color, bg = 'rgba(9, 14, 19, 0.76)', placedBoxes = null) {
    ctx.save();
    const isSmall = this.compact || this.cssWidth < 260;
    const fontSize = isSmall ? 9.5 : 10.5;
    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const padX = isSmall ? 4.5 : 5.5;
    const metrics = ctx.measureText(text);
    const w = metrics.width + padX * 2;
    const h = isSmall ? 15 : 17;
    let rx = clamp(x - w / 2, 4, this.cssWidth - w - 4);
    let ry = clamp(y - h / 2, 32, this.cssHeight - h - 4);

    if (placedBoxes) {
      const overlaps = (bx, by) =>
        placedBoxes.some((b) => bx < b.x + b.w + 3 && bx + w + 3 > b.x && by < b.y + b.h + 2 && by + h + 2 > b.y);
      let tries = 0;
      while (overlaps(rx, ry) && tries < 6) {
        ry = clamp(ry + (tries % 2 === 0 ? -(h + 3) : (h + 3) * Math.ceil((tries + 1) / 2)), 32, this.cssHeight - h - 4);
        tries += 1;
      }
      placedBoxes.push({ x: rx, y: ry, w, h });
    }

    ctx.fillStyle = bg;
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.roundRect(rx, ry, w, h, h / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rx + padX, ry + h / 2 + 0.5);
    ctx.restore();
  }

  _renderTelemetryBar(ctx, items) {
    if (this.overlayConfig.showLabels === false || !items || items.length === 0) return;
    ctx.save();
    const isSmall = this.compact || this.cssWidth < 260;
    const fontSize = isSmall ? 9.5 : 10.5;
    const padX = isSmall ? 4.5 : 6;
    const chipH = isSmall ? 15 : 17;
    const gap = 4;
    const marginX = 6;
    const marginBottom = 6;
    const maxW = Math.max(40, this.cssWidth - marginX * 2);

    ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;

    // Measure & wrap into rows (drawn upward from bottom edge so body stays clear)
    const rows = [[]];
    let rowW = 0;
    for (const item of items) {
      const text = isSmall && item.short ? item.short : item.text;
      const w = Math.ceil(ctx.measureText(text).width + padX * 2);
      if (rows[rows.length - 1].length > 0 && rowW + gap + w > maxW) {
        rows.push([]);
        rowW = 0;
      }
      rows[rows.length - 1].push({ text, color: item.color, w });
      rowW += (rowW > 0 ? gap : 0) + w;
    }

    const totalH = rows.length * chipH + (rows.length - 1) * gap;
    let curY = this.cssHeight - marginBottom - totalH;

    for (const row of rows) {
      let curX = marginX;
      for (const chip of row) {
        ctx.fillStyle = 'rgba(9, 14, 19, 0.72)';
        ctx.strokeStyle = chip.color;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.roundRect(curX, curY, chip.w, chipH, chipH / 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = chip.color;
        ctx.textBaseline = 'middle';
        ctx.fillText(chip.text, curX + padX, curY + chipH / 2 + 0.5);
        curX += chip.w + gap;
      }
      curY += chipH + gap;
    }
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
    const telemetry = [];
    const placedBoxes = [];

    // Layer 1: One-Touch Reference Guides
    if (this.overlayConfig.guidesEnabled) {
      this._renderGuides(ctx, aspect, telemetry, placedBoxes);
    }

    // Layer 2: Head / Upper / Lower / Axis Body Lines
    if (this.pose?.joints) {
      this._renderBodyParts(ctx, aspect, telemetry);
    }

    // Layer 3: Custom User Lines, Angles, Circles, Freehand
    this._renderCustomDrawings(ctx, aspect, placedBoxes);

    // Layer 4: Non-intrusive bottom-edge telemetry chips (avoids overlapping body)
    this._renderTelemetryBar(ctx, telemetry);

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

  _renderGuides(ctx, aspect, telemetry, placedBoxes) {
    const active = this.overlayConfig.activeGuides || {};
    const styleMap = {
      shaftPlane: { color: '#a3e635', dash: [6, 5], label: 'シャフト' },
      elbowPlane: { color: '#38bdf8', dash: [5, 5], label: 'エルボー' },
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
          if (!this.pose?.joints || !this.overlayConfig.bodyParts?.axis) {
            telemetry.push({ text: `前傾基準 ${deg}°`, short: `前傾${deg}°`, color: st.color });
          }
          if (isDraggingThis) {
            ctx.globalAlpha = 1;
            this._drawPillLabel(ctx, pb.x + 28, pb.y - 10, `${st.label} ${deg}°`, st.color, undefined, placedBoxes);
          }
        } else if (isDraggingThis) {
          ctx.globalAlpha = 1;
          this._drawPillLabel(ctx, pb.x, pb.y - 14, st.label, st.color, undefined, placedBoxes);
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

  _renderBodyParts(ctx, aspect, telemetry) {
    const parts = this.overlayConfig.bodyParts || {};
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
      const kneeAngle = Math.round(calcAngle3Points(j.lHip, j.lKnee, j.lAnkle, aspect));
      telemetry.push({ text: `膝 ${kneeAngle}°`, short: `膝${kneeAngle}°`, color: c });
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
      const leadArm = Math.round(calcAngle3Points(j.lShoulder, j.lElbow, j.lWrist, aspect));
      telemetry.push({ text: `左腕 ${leadArm}°`, short: `腕${leadArm}°`, color: c });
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

      const driftCm = (distance2D(base.head || j.head, j.head, aspect) * 175).toFixed(1);
      telemetry.push({ text: `頭ブレ ${driftCm}cm`, short: `頭${driftCm}cm`, color: c });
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

      const spineDeg = Math.round(calcLineTiltFromVertical(j.pelvis, j.neck, aspect));
      telemetry.push({ text: `軸 ${spineDeg}°`, short: `軸${spineDeg}°`, color: c });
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
