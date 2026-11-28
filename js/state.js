/**
 * Centralized reactive application state store.
 */

const SETTINGS_KEY = 'swinglab_settings_v1';

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      geminiApiKey: parsed.geminiApiKey || '',
      geminiModel: parsed.geminiModel || 'gemini-2.5-flash',
      defaultFps: Number(parsed.defaultFps) || 60,
    };
  } catch {
    return { geminiApiKey: '', geminiModel: 'gemini-2.5-flash', defaultFps: 60 };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

const initialSettings = loadSettings();

const state = {
  activeTab: 'analyze',
  swings: [],
  activeSwingId: null,
  compareProId: 'rory',
  compareAngle: 'dtl',
  compareClub: 'driver', // 'driver' | 'iron'
  compareLayout: 'side', // 'side' | 'stack' | 'ghost'
  ghostOpacity: 0.52,
  syncMode: 'offset', // 'offset' | 'warp'
  syncLocked: true,
  playbackRate: 0.5,
  drawTool: 'select', // 'select' | 'line' | 'angle' | 'circle' | 'pen' | 'calibrate'
  drawColor: '#facc15',
  selectedCalendarDate: null,
  calendarMonthDate: new Date(),
  overlayConfig: {
    guidesEnabled: true,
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
    bodyParts: {
      head: true,
      upper: true,
      lower: true,
      axis: true,
    },
    showLabels: true,
    showProLines: true,
  },
  settings: initialSettings,
  serverHealth: { status: 'unknown', geminiConfigured: false },
};

const listeners = new Set();

export function getState() {
  return state;
}

export function getActiveSwing() {
  return state.swings.find((s) => s.id === state.activeSwingId) || state.swings[0] || null;
}

export function setState(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) {
    fn(state);
  }
}

export function updateOverlayConfig(patch) {
  state.overlayConfig = {
    ...state.overlayConfig,
    ...patch,
    activeGuides: {
      ...state.overlayConfig.activeGuides,
      ...(patch.activeGuides || {}),
    },
    bodyParts: {
      ...state.overlayConfig.bodyParts,
      ...(patch.bodyParts || {}),
    },
  };
  for (const fn of listeners) {
    fn(state);
  }
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
