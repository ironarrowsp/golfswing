import { SWING_PROFILES } from '../data/proSwings.js';
import { clamp } from '../utils/geometry.js';
import { KinematicRenderer, getPoseAtTime } from './kinematicRenderer.js';

/**
 * Unified playback adapter for both HTMLVideoElement and KinematicRenderer.
 */
export function createMediaAdapter(options) {
  const {
    type, // 'video' | 'kinematic'
    videoEl = null,
    canvasEl = null,
    profileId = 'rory_dtl',
    blob = null,
    src = null,
    duration: initialDuration = null,
    poseProvider = null,
    fps = 60,
    transparentBg = false,
    opacity = 1,
    onTimeUpdate = null,
    onEnded = null,
  } = options;

  let destroyed = false;
  let playing = false;
  let rate = 0.5;
  let loopEnabled = true;
  let loopStart = null;
  let loopEnd = null;
  let currentTime = 0;
  let duration = Number(initialDuration) > 0 ? Number(initialDuration) : 2.3;
  let rafId = null;
  let lastTs = null;
  let objectUrl = null;
  let renderer = null;
  let pendingSeekTime = null;
  const listeners = new Set();
  if (onTimeUpdate) listeners.add(onTimeUpdate);

  const emitTime = (t) => {
    for (const fn of listeners) {
      fn(t, duration);
    }
  };

  if (type === 'kinematic') {
    const profile = SWING_PROFILES[profileId] || SWING_PROFILES.rory_dtl;
    duration = profile.duration;
    renderer = new KinematicRenderer(canvasEl, profileId, { transparentBg, opacity });
    renderer.render(0);
  } else if (type === 'video' && videoEl) {
    videoEl.playsInline = true;
    videoEl.muted = true;
    videoEl.preload = 'auto';
    if (blob) {
      objectUrl = URL.createObjectURL(blob);
      videoEl.src = objectUrl;
    } else if (src) {
      videoEl.src = src;
      videoEl.load();
    }
    videoEl.onseeked = () => {
      if (destroyed) return;
      if (pendingSeekTime != null) {
        const next = pendingSeekTime;
        pendingSeekTime = null;
        if (Math.abs((videoEl.currentTime || 0) - next) > 0.004) {
          videoEl.currentTime = next;
        }
      }
    };
    videoEl.onloadedmetadata = () => {
      if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        duration = videoEl.duration;
      }
      const target = clamp(currentTime, 0, duration);
      if (Math.abs((videoEl.currentTime || 0) - target) > 0.002) {
        videoEl.currentTime = target;
      }
      emitTime(target);
    };
    videoEl.onended = () => {
      if (loopEnabled) {
        playing = false;
        if (rafId != null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        seek(loopStart ?? 0);
        play();
      } else {
        playing = false;
        if (onEnded) onEnded();
      }
    };
  }

  function tickKinematic(now) {
    if (destroyed || !playing) return;
    if (lastTs == null) lastTs = now;
    const dt = Math.min(0.08, (now - lastTs) / 1000) * rate;
    lastTs = now;

    const minT = loopStart ?? 0;
    const maxT = loopEnd ?? duration;
    let next = currentTime + dt;
    if (next >= maxT) {
      if (loopEnabled) {
        next = minT;
      } else {
        next = maxT;
        playing = false;
        if (onEnded) onEnded();
      }
    }
    currentTime = clamp(next, 0, duration);
    renderer.render(currentTime);
    emitTime(currentTime);
    if (playing) {
      rafId = requestAnimationFrame(tickKinematic);
    }
  }

  function tickVideo() {
    if (destroyed || !playing || !videoEl) return;
    currentTime = videoEl.currentTime || 0;
    if (loopEnabled && loopStart != null && loopEnd != null && currentTime >= loopEnd - 0.01) {
      videoEl.currentTime = loopStart;
      currentTime = loopStart;
    }
    emitTime(currentTime);
    if (!videoEl.paused) {
      rafId = requestAnimationFrame(tickVideo);
    } else {
      playing = false;
    }
  }

  function play() {
    if (destroyed || playing) return;
    playing = true;
    if (type === 'kinematic') {
      const maxT = loopEnd ?? duration;
      if (currentTime >= maxT - 0.01) currentTime = loopStart ?? 0;
      lastTs = null;
      rafId = requestAnimationFrame(tickKinematic);
    } else if (videoEl) {
      videoEl.playbackRate = clamp(rate, 0.1, 2.0);
      const minT = loopStart ?? 0;
      const maxT = loopEnd ?? duration;
      if (
        (loopStart != null && videoEl.currentTime < minT - 0.005) ||
        (loopEnd != null && videoEl.currentTime >= maxT - 0.015)
      ) {
        videoEl.currentTime = minT;
        currentTime = minT;
      }
      const p = videoEl.play();
      if (p && p.catch) p.catch(() => {});
      rafId = requestAnimationFrame(tickVideo);
    }
  }

  function pause() {
    playing = false;
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (type === 'video' && videoEl && !videoEl.paused) {
      videoEl.pause();
    }
  }

  function togglePlay() {
    if (playing) pause();
    else play();
    return playing;
  }

  function seek(t) {
    const next = clamp(t, 0, duration);
    currentTime = next;
    if (type === 'kinematic' && renderer) {
      renderer.render(next);
      emitTime(next);
    } else if (type === 'video' && videoEl) {
      if (Math.abs((videoEl.currentTime || 0) - next) > 0.002) {
        if (videoEl.seeking) {
          pendingSeekTime = next;
        } else {
          pendingSeekTime = null;
          videoEl.currentTime = next;
        }
      }
      emitTime(next);
    }
  }

  function stepFrame(dir) {
    pause();
    const step = 1 / Math.max(24, fps);
    seek(currentTime + dir * step);
  }

  function rewind(seconds = 0.5) {
    seek(currentTime - seconds);
  }

  function setRate(nextRate) {
    rate = clamp(Number(nextRate) || 0.5, 0.1, 2.0);
    if (type === 'video' && videoEl) {
      videoEl.playbackRate = rate;
    }
  }

  function setLoop(enabled, start = null, end = null) {
    loopEnabled = Boolean(enabled);
    loopStart = start;
    loopEnd = end;
  }

  function setProfile(nextProfileId) {
    if (type !== 'kinematic' || !renderer) return;
    const p = SWING_PROFILES[nextProfileId] || SWING_PROFILES.rory_dtl;
    duration = p.duration;
    renderer.setProfile(nextProfileId);
    currentTime = clamp(currentTime, 0, duration);
    renderer.render(currentTime);
    emitTime(currentTime);
  }

  function setTransparentBg(flag, nextOpacity = 1) {
    if (type === 'kinematic' && renderer) {
      renderer.setTransparentBg(flag, nextOpacity);
      renderer.render(currentTime);
    }
  }

  function getPose() {
    if (poseProvider) {
      return poseProvider(currentTime);
    }
    if (type === 'kinematic' && renderer) {
      return getPoseAtTime(renderer.profileId, currentTime);
    }
    return null;
  }

  function getContentRect() {
    if (type === 'kinematic' && canvasEl) {
      const rect = canvasEl.getBoundingClientRect();
      const w = rect.width || canvasEl.clientWidth || 360;
      const h = rect.height || canvasEl.clientHeight || 450;
      const targetAspect = 4 / 5;
      const boxAspect = w / Math.max(1, h);
      if (boxAspect > targetAspect) {
        const drawW = h * targetAspect;
        return { x: (w - drawW) / 2, y: 0, width: drawW, height: h };
      }
      const drawH = w / targetAspect;
      return { x: 0, y: (h - drawH) / 2, width: w, height: drawH };
    }
    if (type === 'video' && videoEl) {
      const rect = videoEl.getBoundingClientRect();
      const w = rect.width || videoEl.clientWidth || 360;
      const h = rect.height || videoEl.clientHeight || 450;
      const vw = videoEl.videoWidth || 1080;
      const vh = videoEl.videoHeight || 1920;
      const videoAspect = vw / Math.max(1, vh);
      const boxAspect = w / Math.max(1, h);
      if (boxAspect > videoAspect) {
        const drawW = h * videoAspect;
        return { x: (w - drawW) / 2, y: 0, width: drawW, height: h };
      }
      const drawH = w / videoAspect;
      return { x: 0, y: (h - drawH) / 2, width: w, height: drawH };
    }
    return { x: 0, y: 0, width: 360, height: 450 };
  }

  function captureFrameDataUrl(maxWidth = 360) {
    if (type === 'kinematic' && canvasEl) {
      const temp = document.createElement('canvas');
      const ratio = canvasEl.height / Math.max(1, canvasEl.width);
      temp.width = maxWidth;
      temp.height = Math.round(maxWidth * ratio);
      const ctx = temp.getContext('2d');
      ctx.drawImage(canvasEl, 0, 0, temp.width, temp.height);
      return temp.toDataURL('image/jpeg', 0.78);
    }
    if (type === 'video' && videoEl && videoEl.videoWidth > 0) {
      const temp = document.createElement('canvas');
      const ratio = videoEl.videoHeight / videoEl.videoWidth;
      temp.width = maxWidth;
      temp.height = Math.round(maxWidth * ratio);
      const ctx = temp.getContext('2d');
      ctx.drawImage(videoEl, 0, 0, temp.width, temp.height);
      return temp.toDataURL('image/jpeg', 0.78);
    }
    return '';
  }

  function destroy() {
    destroyed = true;
    pause();
    listeners.clear();
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    if (videoEl) {
      videoEl.removeAttribute('src');
      videoEl.load();
    }
  }

  return {
    type,
    play,
    pause,
    togglePlay,
    seek,
    stepFrame,
    rewind,
    setRate,
    setLoop,
    setProfile,
    setTransparentBg,
    getPose,
    getContentRect,
    captureFrameDataUrl,
    getTime: () => currentTime,
    getDuration: () => duration,
    isPlaying: () => playing,
    getFps: () => fps,
    subscribeTime: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy,
  };
}
