import { SWING_PROFILES } from '../data/proSwings.js';
import { clamp } from '../utils/geometry.js';
import { KinematicRenderer, getPoseAtTime } from './kinematicRenderer.js';

const videoBlobCache = new Map();
const MAX_SCRUB_CACHE_VIDEOS = 2;
const scrubCacheMap = new Map(); // Blob -> { frames: [{ t, bitmap }], building: boolean, done: boolean, lastUsed: number }
let activeUserInteractionCount = 0;

export function isUserVideoBusy() {
  return activeUserInteractionCount > 0;
}

function waitWhileUserBusy(signalFn) {
  return new Promise((resolve) => {
    const check = () => {
      if (signalFn && signalFn()) {
        resolve(false);
        return;
      }
      if (activeUserInteractionCount <= 0) {
        resolve(true);
        return;
      }
      setTimeout(check, 80);
    };
    check();
  });
}

function evictOldScrubCaches(keepBlob) {
  if (scrubCacheMap.size <= MAX_SCRUB_CACHE_VIDEOS) return;
  const entries = [...scrubCacheMap.entries()]
    .filter(([b]) => b !== keepBlob)
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  while (scrubCacheMap.size > MAX_SCRUB_CACHE_VIDEOS && entries.length > 0) {
    const [oldBlob, entry] = entries.shift();
    entry.cancelled = true;
    for (const fr of entry.frames) {
      try {
        fr.bitmap?.close?.();
      } catch {
        // ignore
      }
    }
    entry.frames = [];
    scrubCacheMap.delete(oldBlob);
  }
}

async function captureScaledBitmap(video, maxSide = 540) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const scale = Math.min(1, maxSide / Math.max(vw, vh));
  const w = Math.max(2, Math.round(vw * scale));
  const h = Math.max(2, Math.round(vh * scale));
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(video, {
        resizeWidth: w,
        resizeHeight: h,
        resizeQuality: 'medium',
      });
    } catch {
      // Fallback via canvas below
    }
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(c);
    } catch {
      return c;
    }
  }
  return c;
}

function seekTempVideo(video, targetTime, timeoutMs = 450) {
  return new Promise((resolve) => {
    if (Math.abs((video.currentTime || 0) - targetTime) < 0.002 && video.readyState >= 2) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    video.addEventListener('seeked', done, { once: true });
    try {
      video.currentTime = targetTime;
    } catch {
      done();
    }
  });
}

function startScrubFrameCacheBuild(blob) {
  if (!blob) return null;
  const existing = scrubCacheMap.get(blob);
  if (existing) {
    existing.lastUsed = Date.now();
    return existing;
  }
  const entry = {
    frames: [],
    building: true,
    done: false,
    cancelled: false,
    lastUsed: Date.now(),
  };
  scrubCacheMap.set(blob, entry);
  evictOldScrubCaches(blob);

  (async () => {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.style.cssText =
      'position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;';
    document.body?.appendChild(v);
    const tempUrl = URL.createObjectURL(blob);
    v.src = tempUrl;

    try {
      const ready = await new Promise((resolve) => {
        const ok = () => resolve(true);
        const ng = () => resolve(false);
        v.addEventListener('loadeddata', ok, { once: true });
        v.addEventListener('error', ng, { once: true });
        setTimeout(() => resolve(v.readyState >= 2), 6000);
      });
      if (!ready || entry.cancelled || !v.videoWidth) return;

      // Fix WebM Infinity duration if needed
      if (!Number.isFinite(v.duration) || v.duration <= 0) {
        await seekTempVideo(v, 1e6, 800);
        await seekTempVideo(v, 0, 500);
      }
      const dur = v.duration;
      if (!Number.isFinite(dur) || dur < 0.15 || dur > 25) return;

      const maxFrames = dur <= 4 ? 72 : dur <= 10 ? 64 : 50;
      const minStep = dur / maxFrames;

      // Fast 1-pass forward decode using muted playback + rVFC/rAF (no GOP re-decoding!)
      let fastPassWorked = false;
      try {
        await waitWhileUserBusy(() => entry.cancelled);
        if (entry.cancelled) return;
        v.currentTime = 0;
        v.playbackRate = clamp(dur / 1.6, 1.5, 3.5);
        await v.play();
        fastPassWorked = true;

        let lastSampleT = -minStep;
        await new Promise((resolve) => {
          let finished = false;
          const finish = () => {
            if (finished) return;
            finished = true;
            resolve();
          };
          const maxWallMs = Math.max(5500, dur * 1800);
          const safetyTimer = setTimeout(finish, maxWallMs);
          v.addEventListener('ended', finish, { once: true });

          const onFrame = async () => {
            if (finished || entry.cancelled) {
              clearTimeout(safetyTimer);
              finish();
              return;
            }
            if (activeUserInteractionCount > 0) {
              v.pause();
              const ok = await waitWhileUserBusy(() => entry.cancelled || finished);
              if (!ok || entry.cancelled || finished) {
                clearTimeout(safetyTimer);
                finish();
                return;
              }
              try {
                await v.play();
              } catch {
                clearTimeout(safetyTimer);
                finish();
                return;
              }
            }

            const t = v.currentTime || 0;
            if (t >= lastSampleT + minStep * 0.9 || entry.frames.length === 0) {
              const bmp = await captureScaledBitmap(v, 540);
              if (bmp && !entry.cancelled) {
                entry.frames.push({ t, bitmap: bmp });
                lastSampleT = t;
              }
            }
            if (v.ended || t >= dur - 0.025) {
              clearTimeout(safetyTimer);
              finish();
              return;
            }
            if (typeof v.requestVideoFrameCallback === 'function') {
              v.requestVideoFrameCallback(onFrame);
            } else {
              requestAnimationFrame(onFrame);
            }
          };

          if (typeof v.requestVideoFrameCallback === 'function') {
            v.requestVideoFrameCallback(onFrame);
          } else {
            requestAnimationFrame(onFrame);
          }
        });
        v.pause();
      } catch {
        fastPassWorked = false;
      }

      // Fallback / tail fill: if fast pass didn't reach near the end or yielded too few frames,
      // fill the uncovered tail (or full duration) with sequential seeks so scrubbing never stalls.
      const lastCachedT = entry.frames.length > 0 ? entry.frames[entry.frames.length - 1].t : -1;
      const needsFullFallback = !fastPassWorked || entry.frames.length < 8;
      const needsTailFill = !needsFullFallback && lastCachedT < dur - Math.max(0.3, minStep * 2.5);
      if ((needsFullFallback || needsTailFill) && !entry.cancelled) {
        const startT = needsFullFallback ? 0 : Math.min(dur, lastCachedT + minStep);
        const span = Math.max(0, dur - startT);
        const count = Math.max(2, Math.min(48, Math.round(span / Math.max(0.04, minStep)) + 1));
        for (let i = 0; i < count; i += 1) {
          if (entry.cancelled) break;
          const ok = await waitWhileUserBusy(() => entry.cancelled);
          if (!ok || entry.cancelled) break;
          const t = count === 1 ? startT : startT + (span * i) / (count - 1);
          await seekTempVideo(v, Math.min(dur - 0.005, t), 550);
          if (entry.cancelled) break;
          const bmp = await captureScaledBitmap(v, 540);
          if (bmp && !entry.cancelled) {
            entry.frames.push({ t, bitmap: bmp });
          }
          await new Promise((r) => setTimeout(r, 12));
        }
      }

      if (!entry.cancelled && entry.frames.length > 1) {
        entry.frames.sort((a, b) => a.t - b.t);
      }
      entry.done = true;
    } finally {
      entry.building = false;
      v.pause();
      v.removeAttribute('src');
      v.load();
      v.remove();
      URL.revokeObjectURL(tempUrl);
    }
  })();

  return entry;
}

function findNearestCachedFrame(entry, targetT, maxGap = 0.18) {
  const frames = entry?.frames;
  if (!frames || frames.length < 4) return null;
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t < targetT) lo = mid + 1;
    else hi = mid;
  }
  const best =
    lo > 0 && Math.abs(frames[lo - 1].t - targetT) < Math.abs(frames[lo].t - targetT)
      ? frames[lo - 1]
      : frames[lo];
  // Never freeze on a stale cached frame when targetT is outside cached coverage
  if (Math.abs(best.t - targetT) > maxGap) return null;
  return best;
}

async function fetchVideoBlobCached(url) {
  if (!url) return null;
  if (videoBlobCache.has(url)) return videoBlobCache.get(url);
  const p = fetch(url)
    .then((r) => (r.ok ? r.blob() : null))
    .catch(() => null);
  videoBlobCache.set(url, p);
  const blob = await p;
  if (!blob) videoBlobCache.delete(url);
  return blob;
}

/**
 * Unified playback adapter for both HTMLVideoElement and KinematicRenderer.
 */
export function createMediaAdapter(options) {
  const {
    type, // 'video' | 'kinematic'
    videoEl = null,
    canvasEl = null,
    scrubCanvasEl = null,
    enableScrubCache = false,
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
  let playPending = false;
  let videoReady = false;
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
  let seekInFlight = false;
  let seekWatchdog = null;
  let scrubSeekTimer = null;
  let scrubbing = false;
  let previewVisible = false;
  let scrubCacheEntry = null;
  let interactionHeld = false;
  const listeners = new Set();
  if (onTimeUpdate) listeners.add(onTimeUpdate);

  const setInteractionHeld = (held) => {
    const next = Boolean(held);
    if (next === interactionHeld) return;
    interactionHeld = next;
    activeUserInteractionCount = Math.max(0, activeUserInteractionCount + (next ? 1 : -1));
  };

  const emitTime = (t) => {
    for (const fn of listeners) {
      fn(t, duration);
    }
  };

  const hideScrubPreview = () => {
    if (!previewVisible) return;
    previewVisible = false;
    if (scrubCanvasEl && type === 'video') {
      scrubCanvasEl.hidden = true;
    }
  };

  const renderScrubPreview = (targetT) => {
    if (type !== 'video' || !scrubCanvasEl || !scrubCacheEntry) {
      hideScrubPreview();
      return false;
    }
    const maxGap = Math.max(0.18, (duration / 45) * 1.8);
    const hit = findNearestCachedFrame(scrubCacheEntry, targetT, maxGap);
    if (!hit || !hit.bitmap) {
      // Crucial: hide stale preview canvas so native <video> updates remain visible!
      hideScrubPreview();
      return false;
    }
    const bmp = hit.bitmap;
    const w = bmp.width || 360;
    const h = bmp.height || 450;
    if (scrubCanvasEl.width !== w || scrubCanvasEl.height !== h) {
      scrubCanvasEl.width = w;
      scrubCanvasEl.height = h;
    }
    const ctx = scrubCanvasEl.getContext('2d');
    if (!ctx) {
      hideScrubPreview();
      return false;
    }
    ctx.drawImage(bmp, 0, 0, w, h);
    if (!previewVisible) {
      previewVisible = true;
      scrubCanvasEl.hidden = false;
    }
    return true;
  };

  const clearSeekWatchdog = () => {
    if (seekWatchdog != null) {
      clearTimeout(seekWatchdog);
      seekWatchdog = null;
    }
  };

  const commitVideoSeek = (target) => {
    if (destroyed || !videoEl || type !== 'video') return;
    const next = clamp(target, 0, duration);
    if (!videoReady && videoEl.readyState < 1) {
      pendingSeekTime = next;
      return;
    }
    if (Math.abs((videoEl.currentTime || 0) - next) <= 0.002 && !seekInFlight) {
      pendingSeekTime = null;
      if (!scrubbing) hideScrubPreview();
      return;
    }
    if (seekInFlight) {
      pendingSeekTime = next;
      return;
    }
    seekInFlight = true;
    pendingSeekTime = null;
    clearSeekWatchdog();
    seekWatchdog = setTimeout(() => {
      seekWatchdog = null;
      if (destroyed) return;
      seekInFlight = false;
      if (pendingSeekTime != null) {
        const queued = pendingSeekTime;
        pendingSeekTime = null;
        commitVideoSeek(queued);
      } else if (!scrubbing) {
        hideScrubPreview();
      }
    }, 550);
    try {
      videoEl.currentTime = next;
    } catch {
      seekInFlight = false;
      clearSeekWatchdog();
    }
  };

  function startVideoElementPlayback() {
    if (destroyed || !videoEl || !playing) return;
    hideScrubPreview();
    setInteractionHeld(true);
    videoEl.playbackRate = clamp(rate, 0.1, 2.0);
    const minT = loopStart ?? 0;
    const maxT = loopEnd ?? duration;
    if (
      (loopStart != null && videoEl.currentTime < minT - 0.005) ||
      (loopEnd != null && maxT > minT + 0.05 && videoEl.currentTime >= maxT - 0.015)
    ) {
      videoEl.currentTime = minT;
      currentTime = minT;
    }
    playPending = true;
    const p = videoEl.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        playPending = false;
        if (destroyed) return;
        if (!playing && !videoEl.paused) {
          videoEl.pause();
        }
      }).catch(() => {
        playPending = false;
        if (destroyed) return;
        playing = false;
        setInteractionHeld(scrubbing);
        if (rafId != null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (onEnded) onEnded();
      });
    } else {
      playPending = false;
    }
    if (rafId == null) {
      rafId = requestAnimationFrame(tickVideo);
    }
  }

  function attachVideoBlob(targetBlob) {
    if (destroyed || !videoEl || !targetBlob) return;
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    objectUrl = URL.createObjectURL(targetBlob);
    videoEl.src = objectUrl;
    videoEl.load();
    if (enableScrubCache && scrubCanvasEl) {
      scrubCacheEntry = startScrubFrameCacheBuild(targetBlob);
    }
  }

  if (type === 'kinematic') {
    const profile = SWING_PROFILES[profileId] || SWING_PROFILES.rory_dtl;
    duration = profile.duration;
    renderer = new KinematicRenderer(canvasEl, profileId, { transparentBg, opacity });
    renderer.render(0);
  } else if (type === 'video' && videoEl) {
    videoEl.playsInline = true;
    videoEl.muted = true;
    videoEl.preload = 'auto';
    if (scrubCanvasEl) scrubCanvasEl.hidden = true;

    videoEl.onseeked = () => {
      clearSeekWatchdog();
      seekInFlight = false;
      if (destroyed) return;
      if (pendingSeekTime != null) {
        const next = pendingSeekTime;
        pendingSeekTime = null;
        if (Math.abs((videoEl.currentTime || 0) - next) > 0.004) {
          commitVideoSeek(next);
          return;
        }
      }
      if (!scrubbing) {
        hideScrubPreview();
      }
    };
    videoEl.onloadedmetadata = () => {
      if (destroyed) return;
      videoReady = true;
      if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        duration = videoEl.duration;
      } else if (videoEl.duration === Infinity) {
        // WebM MediaRecorder duration workaround
        const fixDur = () => {
          videoEl.removeEventListener('timeupdate', fixDur);
          if (destroyed) return;
          if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
            duration = videoEl.duration;
          }
          commitVideoSeek(currentTime);
          emitTime(currentTime);
        };
        videoEl.addEventListener('timeupdate', fixDur, { once: true });
        videoEl.currentTime = 1e6;
        return;
      }
      const target = clamp(pendingSeekTime ?? currentTime, 0, duration);
      pendingSeekTime = null;
      currentTime = target;
      commitVideoSeek(target);
      emitTime(target);
      if (playing && videoEl.paused && !playPending) {
        startVideoElementPlayback();
      }
    };
    videoEl.onended = () => {
      if (destroyed) return;
      if (loopEnabled) {
        const restartAt = loopStart ?? 0;
        currentTime = restartAt;
        videoEl.currentTime = restartAt;
        emitTime(restartAt);
        if (playing) {
          startVideoElementPlayback();
        }
      } else {
        playing = false;
        playPending = false;
        setInteractionHeld(scrubbing);
        if (rafId != null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (onEnded) onEnded();
      }
    };

    if (blob) {
      attachVideoBlob(blob);
    } else if (src) {
      // Load local/pro video into an in-memory Blob so mobile Chrome plays smoothly
      // from RAM without per-seek Range HTTP round-trips (and works fully offline via SW cache).
      fetchVideoBlobCached(src).then((fetchedBlob) => {
        if (destroyed) return;
        if (fetchedBlob) {
          attachVideoBlob(fetchedBlob);
        } else {
          videoEl.src = src;
          videoEl.load();
        }
      });
    }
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
    rafId = null;
    if (destroyed || !playing || !videoEl) return;
    if (videoReady && !scrubbing) {
      currentTime = videoEl.currentTime || 0;
      if (
        loopEnabled &&
        loopStart != null &&
        loopEnd != null &&
        loopEnd > loopStart + 0.05 &&
        currentTime >= loopEnd - 0.015
      ) {
        videoEl.currentTime = loopStart;
        currentTime = loopStart;
      }
      emitTime(currentTime);
    }
    if (!videoEl.paused || playPending || !videoReady) {
      rafId = requestAnimationFrame(tickVideo);
    } else {
      playing = false;
      setInteractionHeld(scrubbing);
      if (onEnded) onEnded();
    }
  }

  function play() {
    if (destroyed || playing) return;
    scrubbing = false;
    if (scrubSeekTimer != null) {
      clearTimeout(scrubSeekTimer);
      scrubSeekTimer = null;
    }
    playing = true;
    if (type === 'kinematic') {
      const maxT = loopEnd ?? duration;
      if (currentTime >= maxT - 0.01) currentTime = loopStart ?? 0;
      lastTs = null;
      rafId = requestAnimationFrame(tickKinematic);
    } else if (videoEl) {
      if (videoReady || videoEl.readyState >= 1) {
        videoReady = true;
        startVideoElementPlayback();
      } else if (rafId == null) {
        // Wait for Blob load / loadedmetadata, which will call startVideoElementPlayback()
        rafId = requestAnimationFrame(tickVideo);
      }
    }
  }

  function pause() {
    playing = false;
    playPending = false;
    setInteractionHeld(scrubbing);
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

  function setScrubbing(active) {
    const next = Boolean(active);
    if (next === scrubbing) return;
    scrubbing = next;
    setInteractionHeld(playing || scrubbing);
    if (scrubbing) {
      if (scrubSeekTimer != null) {
        clearTimeout(scrubSeekTimer);
        scrubSeekTimer = null;
      }
      // Show cached preview frame right away if available so scrubbing never flashes stale GOP frames
      if (type === 'video') {
        renderScrubPreview(currentTime);
      }
    } else {
      if (scrubSeekTimer != null) {
        clearTimeout(scrubSeekTimer);
        scrubSeekTimer = null;
      }
      if (type === 'video' && videoEl) {
        // Commit final exact frame on release; onseeked hides preview seamlessly once decoded
        commitVideoSeek(currentTime);
      }
    }
  }

  function seek(t) {
    const next = clamp(t, 0, duration);
    currentTime = next;
    if (type === 'kinematic' && renderer) {
      renderer.render(next);
      emitTime(next);
    } else if (type === 'video' && videoEl) {
      if (scrubbing) {
        const drewPreview = renderScrubPreview(next);
        if (drewPreview) {
          // While dragging with instant cached preview, debounce underlying <video> decode until pause/release
          if (scrubSeekTimer != null) clearTimeout(scrubSeekTimer);
          scrubSeekTimer = setTimeout(() => {
            scrubSeekTimer = null;
            if (!destroyed) commitVideoSeek(currentTime);
          }, 120);
        } else {
          // Cache still warming up: coalesce seeks so decoder never backs up or flashes old frames
          commitVideoSeek(next);
        }
      } else {
        if (scrubSeekTimer != null) {
          clearTimeout(scrubSeekTimer);
          scrubSeekTimer = null;
        }
        // For large jumps (e.g. phase buttons), show cached frame immediately while video decodes;
        // for fine 1-frame steps, let native <video> show the exact frame without preview jitter.
        if (Math.abs((videoEl.currentTime || 0) - next) > 0.08) {
          renderScrubPreview(next);
        } else {
          hideScrubPreview();
        }
        commitVideoSeek(next);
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
    scrubbing = false;
    pause();
    setInteractionHeld(false);
    clearSeekWatchdog();
    if (scrubSeekTimer != null) {
      clearTimeout(scrubSeekTimer);
      scrubSeekTimer = null;
    }
    hideScrubPreview();
    listeners.clear();
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
    if (videoEl) {
      videoEl.onseeked = null;
      videoEl.onloadedmetadata = null;
      videoEl.onended = null;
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
    setScrubbing,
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
    isScrubbing: () => scrubbing,
    getFps: () => fps,
    subscribeTime: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    destroy,
  };
}
