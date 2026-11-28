import { clamp } from '../utils/geometry.js';

/**
 * Dual-Video / Dual-Swing Synchronization Engine.
 * Supports starting-point offset adjustment and 3-point (P2/P4/P7) tempo warp sync.
 */
export class SyncController {
  constructor() {
    this.userAdapter = null;
    this.proAdapter = null;
    this.userAnchor = 0.45;
    this.proAnchor = 0.40;
    this.syncMode = 'offset'; // 'offset' | 'warp'
    this.syncLocked = true;
    this.playbackRate = 0.5;
    this.userMarkers = { p2: 0.45, p4: 1.08, p7: 1.38 };
    this.proMarkers = { p2: 0.40, p4: 1.05, p7: 1.38 };
    this.isSyncing = false;
    this.unsubUser = null;
    this.onChange = null;
    this.lockedLoop = null; // { userStart, userEnd, proStart, proEnd }
    this.lastLockedLoopStart = null;
  }

  clearLockedLoop() {
    this.lockedLoop = null;
    this.userAdapter?.setLoop(true, null, null);
    this.proAdapter?.setLoop(true, null, null);
  }

  attach(userAdapter, proAdapter, config = {}) {
    if (this.unsubUser) {
      this.unsubUser();
      this.unsubUser = null;
    }
    this.userAdapter = userAdapter;
    this.proAdapter = proAdapter;
    this.lastLockedLoopStart = null;
    this.clearLockedLoop();

    if (config.userAnchor != null) this.userAnchor = config.userAnchor;
    if (config.proAnchor != null) this.proAnchor = config.proAnchor;
    if (config.userMarkers) this.userMarkers = { ...config.userMarkers };
    if (config.proMarkers) this.proMarkers = { ...config.proMarkers };

    if (this.userAdapter) {
      this.unsubUser = this.userAdapter.subscribeTime((uTime) => {
        if (this.isSyncing || !this.syncLocked || !this.proAdapter) return;
        this.syncProToUserTime(uTime);
      });
    }
    this.syncProToUserTime(this.userAdapter?.getTime() || 0);
  }

  setSyncMode(mode) {
    this.syncMode = mode === 'warp' ? 'warp' : 'offset';
    this.clearLockedLoop();
    if (this.syncLocked) {
      this.syncProToUserTime(this.userAdapter?.getTime() || 0);
    }
    this._emit();
  }

  setLocked(locked) {
    const wasLocked = this.syncLocked;
    this.syncLocked = Boolean(locked);
    this.clearLockedLoop();
    if (this.syncLocked) {
      if (!wasLocked && this.userAdapter && this.proAdapter) {
        this.userAnchor = this.userAdapter.getTime();
        this.proAnchor = this.proAdapter.getTime();
        this.lastLockedLoopStart = this.userAnchor;
      }
      this.proAdapter?.pause();
      if (this.userAdapter && this.proAdapter) {
        this.syncProToUserTime(this.userAdapter.getTime());
      }
    }
    this._emit();
  }

  /**
   * Automatically unlock sync when the user controls one video independently.
   * Returns true if sync was previously locked and just unlocked.
   */
  ensureUnlockedForSolo(activeSide) {
    if (!this.syncLocked) return false;
    this.syncLocked = false;
    this.clearLockedLoop();
    if (activeSide === 'pro') {
      this.userAdapter?.pause();
    } else {
      this.proAdapter?.pause();
    }
    this._emit();
    return true;
  }

  setRate(rate) {
    this.playbackRate = rate;
    this.userAdapter?.setRate(rate);
    this.proAdapter?.setRate(rate);
  }

  /**
   * Map a user timestamp to the corresponding pro timestamp.
   */
  mapUserToProTime(uTime) {
    const proDur = this.proAdapter?.getDuration() || 2.3;
    const userDur = this.userAdapter?.getDuration() || 2.35;

    if (this.syncMode === 'offset') {
      return clamp(this.proAnchor + (uTime - this.userAnchor), 0, proDur);
    }

    // 3-point piecewise warp across [0 -> p2 -> p4 -> p7 -> end]
    const uPts = [0, this.userMarkers.p2, this.userMarkers.p4, this.userMarkers.p7, userDur];
    const pPts = [0, this.proMarkers.p2, this.proMarkers.p4, this.proMarkers.p7, proDur];

    for (let i = 0; i < uPts.length - 1; i += 1) {
      const u0 = uPts[i];
      const u1 = Math.max(u0 + 0.01, uPts[i + 1]);
      if (uTime <= u1 || i === uPts.length - 2) {
        const ratio = clamp((uTime - u0) / (u1 - u0), 0, 1);
        return clamp(pPts[i] + ratio * (pPts[i + 1] - pPts[i]), 0, proDur);
      }
    }
    return clamp(uTime, 0, proDur);
  }

  syncProToUserTime(uTime) {
    if (!this.proAdapter || this.isSyncing) return;
    this.isSyncing = true;
    try {
      const targetProTime = this.mapUserToProTime(uTime);
      // When pro video is actively playing natively (mobile-safe), only correct large drift or loop wrap
      if (this.proAdapter.type === 'video' && this.proAdapter.isPlaying() && this.userAdapter?.isPlaying()) {
        const diff = Math.abs((this.proAdapter.getTime() || 0) - targetProTime);
        if (diff > 0.08) {
          this.proAdapter.seek(targetProTime);
        }
      } else {
        this.proAdapter.seek(targetProTime);
      }
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Adjust pro starting point offset relative to user anchor (e.g. ±1/60s or ±0.1s).
   */
  nudgeProOffset(deltaSeconds) {
    const proDur = this.proAdapter?.getDuration() || 2.3;
    this.proAnchor = clamp(this.proAnchor + deltaSeconds, 0, proDur);
    this.clearLockedLoop();
    if (this.userAdapter && this.proAdapter) {
      this.syncProToUserTime(this.userAdapter.getTime());
    }
    this._emit();
  }

  /**
   * Lock current user frame and current pro frame together as the new aligned starting anchor.
   */
  alignCurrentFrames() {
    if (!this.userAdapter || !this.proAdapter) return;
    this.userAdapter.pause();
    this.proAdapter.pause();
    this.userAnchor = this.userAdapter.getTime();
    this.proAnchor = this.proAdapter.getTime();
    this.syncLocked = true;
    this.syncMode = 'offset';
    this.lastLockedLoopStart = this.userAnchor;
    this.clearLockedLoop();
    this._emit();
  }

  snapProAnchorToTime(proTime) {
    const proDur = this.proAdapter?.getDuration() || 2.3;
    this.proAnchor = clamp(proTime, 0, proDur);
    this.clearLockedLoop();
    if (this.userAdapter && this.proAdapter) {
      this.syncProToUserTime(this.userAdapter.getTime());
    }
    this._emit();
  }

  getOffsetDelta() {
    return this.proAnchor - this.userAnchor;
  }

  isAnyPlaying() {
    return Boolean(this.userAdapter?.isPlaying() || this.proAdapter?.isPlaying());
  }

  togglePlayUser() {
    if (!this.userAdapter) return { playing: false, unlockedNow: false };
    const unlockedNow = this.ensureUnlockedForSolo('user');
    this.userAdapter.setRate(this.playbackRate);
    const playing = this.userAdapter.togglePlay();
    this._emit();
    return { playing, unlockedNow };
  }

  togglePlayPro() {
    if (!this.proAdapter) return { playing: false, unlockedNow: false };
    const unlockedNow = this.ensureUnlockedForSolo('pro');
    this.proAdapter.setRate(this.playbackRate);
    const playing = this.proAdapter.togglePlay();
    this._emit();
    return { playing, unlockedNow };
  }

  stepUser(dir) {
    const unlockedNow = this.ensureUnlockedForSolo('user');
    this.userAdapter?.stepFrame(dir);
    return unlockedNow;
  }

  stepPro(dir) {
    const unlockedNow = this.ensureUnlockedForSolo('pro');
    this.proAdapter?.stepFrame(dir);
    return unlockedNow;
  }

  rewindUser(seconds = 0.4) {
    const unlockedNow = this.ensureUnlockedForSolo('user');
    this.userAdapter?.pause();
    this.userAdapter?.rewind(seconds);
    return unlockedNow;
  }

  rewindPro(seconds = 0.4) {
    const unlockedNow = this.ensureUnlockedForSolo('pro');
    this.proAdapter?.pause();
    this.proAdapter?.rewind(seconds);
    return unlockedNow;
  }

  seekUser(t) {
    const unlockedNow = this.ensureUnlockedForSolo('user');
    this.userAdapter?.pause();
    this.userAdapter?.seek(t);
    return unlockedNow;
  }

  seekPro(t) {
    const unlockedNow = this.ensureUnlockedForSolo('pro');
    this.proAdapter?.pause();
    this.proAdapter?.seek(t);
    return unlockedNow;
  }

  playBoth() {
    if (!this.userAdapter) return;
    this.userAdapter.setRate(this.playbackRate);
    this.proAdapter?.setRate(this.playbackRate);
    if (this.syncLocked) {
      const uDur = Math.max(0.1, this.userAdapter.getDuration() || 2.35);
      const pDur = Math.max(0.1, this.proAdapter?.getDuration() || 2.3);
      let uStart = clamp(this.userAdapter.getTime(), 0, uDur);
      let pStart = this.mapUserToProTime(uStart);

      const nearEnd =
        uStart >= uDur - 0.06 || (this.syncMode === 'offset' && this.proAdapter && pStart >= pDur - 0.06);
      if (nearEnd) {
        const fallback = this.lastLockedLoopStart ?? clamp(this.userAnchor, 0, Math.max(0, uDur - 0.15));
        uStart = clamp(fallback, 0, Math.max(0, uDur - 0.08));
        this.userAdapter.seek(uStart);
        pStart = this.mapUserToProTime(uStart);
      }

      let uEnd = uDur;
      if (this.syncMode === 'offset' && this.proAdapter) {
        const uRemain = Math.max(0, uDur - uStart);
        const pRemain = Math.max(0, pDur - pStart);
        const sharedDur = Math.min(uRemain, pRemain);
        if (sharedDur > 0.08) {
          uEnd = clamp(uStart + sharedDur, uStart + 0.08, uDur);
        }
      }

      this.lastLockedLoopStart = uStart;
      const pEnd = this.mapUserToProTime(uEnd);
      this.lockedLoop = {
        userStart: uStart,
        userEnd: uEnd,
        proStart: pStart,
        proEnd: pEnd,
      };
      this.userAdapter.setLoop(true, uStart, uEnd);
      if (this.proAdapter?.type === 'video' && this.syncMode === 'offset') {
        // Play pro video natively so mobile hardware decoders run smoothly instead of freezing on 60fps seek()
        this.proAdapter.setLoop(true, pStart, pEnd);
        this.proAdapter.seek(pStart);
        this.userAdapter.play();
        this.proAdapter.play();
      } else {
        this.proAdapter?.setLoop(true, null, null);
        this.syncProToUserTime(uStart);
        this.userAdapter.play();
        // Kinematic pro follows userAdapter via subscribeTime for exact lock without drift
        this.proAdapter?.pause();
      }
    } else {
      this.clearLockedLoop();
      this.userAdapter.play();
      this.proAdapter?.play();
    }
    this._emit();
  }

  pauseBoth() {
    this.userAdapter?.pause();
    this.proAdapter?.pause();
    this.clearLockedLoop();
    this._emit();
  }

  togglePlayBoth() {
    if (this.isAnyPlaying()) {
      this.pauseBoth();
      return false;
    }
    this.playBoth();
    return true;
  }

  stepBoth(dir) {
    this.pauseBoth();
    if (this.syncLocked) {
      this.userAdapter?.stepFrame(dir);
    } else {
      this.userAdapter?.stepFrame(dir);
      this.proAdapter?.stepFrame(dir);
    }
  }

  rewindBoth(seconds = 0.4) {
    if (this.syncLocked && this.userAdapter) {
      this.userAdapter.rewind(seconds);
    } else {
      this.userAdapter?.rewind(seconds);
      this.proAdapter?.rewind(seconds);
    }
  }

  _emit() {
    if (this.onChange) this.onChange(this);
  }
}
