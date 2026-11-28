/**
 * Biomechanical Pro Swing Models (Rory McIlroy & Nelly Korda)
 * and Amateur Demo Swing Profiles for Down-the-Line (DTL) & Face-On angles.
 *
 * Normalized coordinate space: x in [0..1], y in [0..1] (aspect ~ 4:5 portrait).
 * DTL: Right-handed golfer standing on left-center facing right toward ball.
 * Face-On: Right-handed golfer facing camera; target is to the left (smaller x).
 */

export const PRO_CATALOG = {
  rory: {
    id: 'rory',
    name: 'ローリー・マキロイ',
    englishName: 'Rory McIlroy',
    tagline: '圧倒的Xファクターと爆発的な左腰クリアランス・シャローイング',
    jerseyColor: '#10b981',
    accentColor: '#38bdf8',
    traits: [
      '切り返しでの下半身先行とスクワット沈み込みによる強烈なタメ',
      'プレーンよりわずかに下から入るオンプレーン・シャローイング',
      'インパクトまで前傾角と頭の高さを完全にキープ',
    ],
  },
  nelly: {
    id: 'nelly',
    name: 'ネリー・コルダ',
    englishName: 'Nelly Korda',
    tagline: '精密機械のような3:1テンポと揺るがないセンター軸・オンプレーン',
    jerseyColor: '#fb7185',
    accentColor: '#fde047',
    traits: [
      '頭の上下左右ブレが極めて小さい安定したセンター軸',
      'バックスイングとダウンスイングがほぼ重なる理想的なオンプレーン',
      '力みのないリズム（3:1テンポ）と美しいバランスフィニッシュ',
    ],
  },
};

function makeDtlPose(cfg) {
  const {
    head,
    neck,
    pelvis,
    lShoulder,
    rShoulder,
    lElbow,
    rElbow,
    lWrist,
    rWrist,
    lHip,
    rHip,
    lKnee,
    rKnee,
    lAnkle,
    rAnkle,
    clubHead,
    ball = { x: 0.74, y: 0.85 },
  } = cfg;
  const clubGrip = {
    x: (lWrist.x + rWrist.x) * 0.5,
    y: (lWrist.y + rWrist.y) * 0.5,
  };
  return {
    head,
    neck,
    lShoulder,
    rShoulder,
    lElbow,
    rElbow,
    lWrist,
    rWrist,
    pelvis,
    lHip,
    rHip,
    lKnee,
    rKnee,
    lAnkle,
    rAnkle,
    clubGrip,
    clubHead,
    ball,
  };
}

function buildDtlKeyframes(variant) {
  const isRory = variant === 'rory';
  const isNelly = variant === 'nelly';
  const isAmateur = variant === 'amateur';

  // Address (P1): balanced athletic posture
  const p1 = makeDtlPose({
    head: { x: 0.44, y: 0.25 },
    neck: { x: 0.41, y: 0.32 },
    pelvis: { x: 0.30, y: 0.53 },
    lShoulder: { x: 0.43, y: 0.34 },
    rShoulder: { x: 0.40, y: 0.36 },
    lElbow: { x: 0.48, y: 0.46 },
    rElbow: { x: 0.45, y: 0.48 },
    lWrist: { x: 0.52, y: 0.57 },
    rWrist: { x: 0.53, y: 0.58 },
    lHip: { x: 0.31, y: 0.52 },
    rHip: { x: 0.29, y: 0.54 },
    lKnee: { x: 0.38, y: 0.69 },
    rKnee: { x: 0.37, y: 0.70 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.33, y: 0.85 },
    clubHead: { x: 0.74, y: 0.85 },
  });

  // P2 Takeaway (hands waist-low, clubhead outside/parallel to target line)
  const p2 = makeDtlPose({
    head: { x: 0.44, y: 0.25 },
    neck: { x: 0.41, y: 0.32 },
    pelvis: { x: 0.30, y: 0.53 },
    lShoulder: { x: 0.45, y: 0.34 },
    rShoulder: { x: 0.38, y: 0.36 },
    lElbow: { x: 0.48, y: 0.45 },
    rElbow: { x: 0.40, y: 0.47 },
    lWrist: { x: 0.49, y: 0.54 },
    rWrist: { x: 0.47, y: 0.55 },
    lHip: { x: 0.32, y: 0.52 },
    rHip: { x: 0.28, y: 0.54 },
    lKnee: { x: 0.38, y: 0.69 },
    rKnee: { x: 0.36, y: 0.70 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.33, y: 0.85 },
    clubHead: { x: isAmateur ? 0.34 : 0.44, y: 0.57 },
  });

  // P3 Half-back (lead arm parallel)
  const p3 = makeDtlPose({
    head: { x: 0.44, y: isAmateur ? 0.24 : 0.25 },
    neck: { x: 0.41, y: 0.32 },
    pelvis: { x: 0.30, y: 0.53 },
    lShoulder: { x: 0.47, y: 0.34 },
    rShoulder: { x: 0.36, y: 0.35 },
    lElbow: { x: 0.44, y: 0.39 },
    rElbow: { x: 0.33, y: 0.42 },
    lWrist: { x: 0.40, y: 0.41 },
    rWrist: { x: 0.38, y: 0.42 },
    lHip: { x: 0.33, y: 0.52 },
    rHip: { x: 0.27, y: 0.54 },
    lKnee: { x: 0.39, y: 0.69 },
    rKnee: { x: 0.35, y: 0.70 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.33, y: 0.85 },
    clubHead: { x: isAmateur ? 0.26 : 0.35, y: 0.22 },
  });

  // P4 Top of Backswing
  const p4 = makeDtlPose({
    head: { x: 0.44, y: isAmateur ? 0.23 : 0.255 },
    neck: { x: 0.41, y: isAmateur ? 0.30 : 0.325 },
    pelvis: { x: 0.30, y: 0.53 },
    lShoulder: { x: 0.49, y: 0.35 },
    rShoulder: { x: 0.35, y: 0.33 },
    lElbow: { x: 0.43, y: 0.29 },
    rElbow: { x: 0.30, y: 0.36 },
    lWrist: { x: 0.35, y: isRory ? 0.22 : isNelly ? 0.23 : 0.25 },
    rWrist: { x: 0.34, y: isRory ? 0.23 : isNelly ? 0.24 : 0.26 },
    lHip: { x: 0.34, y: 0.52 },
    rHip: { x: 0.26, y: 0.54 },
    lKnee: { x: 0.40, y: 0.69 },
    rKnee: { x: 0.34, y: 0.70 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.33, y: 0.85 },
    clubHead: { x: isRory ? 0.58 : isNelly ? 0.53 : 0.62, y: isRory ? 0.23 : 0.20 },
  });

  // P5 Transition / Early Downswing (Rory squats + shallows; Amateur comes over the top + hips thrust forward)
  const p5 = makeDtlPose({
    head: { x: 0.44, y: isRory ? 0.275 : isNelly ? 0.26 : 0.22 },
    neck: { x: isAmateur ? 0.43 : 0.41, y: isRory ? 0.34 : isNelly ? 0.33 : 0.29 },
    pelvis: { x: isAmateur ? 0.35 : 0.30, y: isRory ? 0.545 : 0.53 },
    lShoulder: { x: 0.47, y: 0.35 },
    rShoulder: { x: isAmateur ? 0.41 : 0.37, y: 0.36 },
    lElbow: { x: isAmateur ? 0.49 : 0.43, y: 0.41 },
    rElbow: { x: isAmateur ? 0.46 : 0.36, y: 0.42 },
    lWrist: { x: isAmateur ? 0.49 : 0.38, y: 0.40 },
    rWrist: { x: isAmateur ? 0.48 : 0.37, y: 0.41 },
    lHip: { x: isAmateur ? 0.37 : 0.33, y: 0.53 },
    rHip: { x: isAmateur ? 0.33 : 0.28, y: 0.54 },
    lKnee: { x: isAmateur ? 0.41 : 0.39, y: 0.69 },
    rKnee: { x: isAmateur ? 0.39 : 0.36, y: 0.70 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.33, y: 0.85 },
    clubHead: { x: isRory ? 0.20 : isNelly ? 0.24 : 0.35, y: isAmateur ? 0.20 : 0.27 },
  });

  // P6 Delivery (Shaft parallel to ground on downswing)
  const p6 = makeDtlPose({
    head: { x: 0.44, y: isRory ? 0.275 : isNelly ? 0.26 : 0.21 },
    neck: { x: isAmateur ? 0.44 : 0.41, y: isRory ? 0.34 : isNelly ? 0.33 : 0.28 },
    pelvis: { x: isAmateur ? 0.38 : 0.305, y: 0.53 },
    lShoulder: { x: 0.44, y: 0.35 },
    rShoulder: { x: 0.41, y: 0.38 },
    lElbow: { x: 0.46, y: 0.45 },
    rElbow: { x: isAmateur ? 0.49 : 0.42, y: 0.47 },
    lWrist: { x: isAmateur ? 0.55 : 0.48, y: 0.53 },
    rWrist: { x: isAmateur ? 0.56 : 0.47, y: 0.54 },
    lHip: { x: isAmateur ? 0.40 : 0.33, y: 0.52 },
    rHip: { x: isAmateur ? 0.36 : 0.29, y: 0.54 },
    lKnee: { x: isAmateur ? 0.41 : 0.38, y: 0.69 },
    rKnee: { x: isAmateur ? 0.40 : 0.37, y: 0.70 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.33, y: 0.85 },
    clubHead: { x: isAmateur ? 0.64 : 0.33, y: isAmateur ? 0.42 : 0.55 },
  });

  // P7 Impact
  const p7 = makeDtlPose({
    head: { x: 0.44, y: isRory ? 0.27 : isNelly ? 0.255 : 0.205 },
    neck: { x: isAmateur ? 0.45 : 0.415, y: isRory ? 0.335 : isNelly ? 0.325 : 0.275 },
    pelvis: { x: isAmateur ? 0.39 : 0.31, y: 0.525 },
    lShoulder: { x: 0.41, y: 0.34 },
    rShoulder: { x: 0.43, y: 0.38 },
    lElbow: { x: 0.46, y: 0.45 },
    rElbow: { x: 0.46, y: 0.48 },
    lWrist: { x: isAmateur ? 0.56 : 0.52, y: isAmateur ? 0.54 : 0.56 },
    rWrist: { x: isAmateur ? 0.57 : 0.53, y: isAmateur ? 0.55 : 0.57 },
    lHip: { x: isAmateur ? 0.41 : 0.34, y: 0.52 },
    rHip: { x: isAmateur ? 0.37 : 0.29, y: 0.54 },
    lKnee: { x: 0.37, y: 0.69 },
    rKnee: { x: 0.38, y: 0.70 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.33, y: 0.85 },
    clubHead: { x: 0.74, y: 0.85 },
  });

  // P8 Follow-Through (arms extended toward target)
  const p8 = makeDtlPose({
    head: { x: 0.43, y: isAmateur ? 0.21 : 0.25 },
    neck: { x: 0.41, y: isAmateur ? 0.28 : 0.32 },
    pelvis: { x: isAmateur ? 0.38 : 0.32, y: 0.52 },
    lShoulder: { x: 0.38, y: 0.33 },
    rShoulder: { x: 0.44, y: 0.36 },
    lElbow: { x: 0.40, y: 0.40 },
    rElbow: { x: 0.47, y: 0.43 },
    lWrist: { x: 0.42, y: 0.45 },
    rWrist: { x: 0.44, y: 0.46 },
    lHip: { x: 0.35, y: 0.51 },
    rHip: { x: 0.31, y: 0.53 },
    lKnee: { x: 0.36, y: 0.69 },
    rKnee: { x: 0.39, y: 0.70 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.34, y: 0.84 },
    clubHead: { x: 0.31, y: 0.44 },
  });

  // P9 Finish (balanced upright finish)
  const p9 = makeDtlPose({
    head: { x: 0.39, y: 0.23 },
    neck: { x: 0.38, y: 0.30 },
    pelvis: { x: 0.35, y: 0.52 },
    lShoulder: { x: 0.34, y: 0.32 },
    rShoulder: { x: 0.42, y: 0.33 },
    lElbow: { x: 0.30, y: 0.29 },
    rElbow: { x: 0.42, y: 0.34 },
    lWrist: { x: 0.28, y: 0.25 },
    rWrist: { x: 0.30, y: 0.26 },
    lHip: { x: 0.34, y: 0.52 },
    rHip: { x: 0.37, y: 0.52 },
    lKnee: { x: 0.34, y: 0.69 },
    rKnee: { x: 0.39, y: 0.71 },
    lAnkle: { x: 0.34, y: 0.85 },
    rAnkle: { x: 0.37, y: 0.83 },
    clubHead: { x: 0.49, y: 0.34 },
  });

  const times = isRory
    ? { P1: 0.0, P2: 0.40, P3: 0.72, P4: 1.05, P5: 1.21, P6: 1.31, P7: 1.38, P8: 1.56, P9: 2.05 }
    : isNelly
      ? { P1: 0.0, P2: 0.42, P3: 0.76, P4: 1.12, P5: 1.29, P6: 1.40, P7: 1.48, P8: 1.68, P9: 2.15 }
      : { P1: 0.0, P2: 0.45, P3: 0.78, P4: 1.08, P5: 1.20, P6: 1.30, P7: 1.38, P8: 1.60, P9: 2.10 };

  return {
    times,
    keyframes: [
      { t: times.P1, phase: 'P1', joints: p1 },
      { t: times.P1 + 0.16, phase: 'P1', joints: p1 },
      { t: times.P2, phase: 'P2', joints: p2 },
      { t: times.P3, phase: 'P3', joints: p3 },
      { t: times.P4, phase: 'P4', joints: p4 },
      { t: times.P5, phase: 'P5', joints: p5 },
      { t: times.P6, phase: 'P6', joints: p6 },
      { t: times.P7, phase: 'P7', joints: p7 },
      { t: times.P8, phase: 'P8', joints: p8 },
      { t: times.P9, phase: 'P9', joints: p9 },
      { t: times.P9 + 0.25, phase: 'P9', joints: p9 },
    ],
  };
}

function makeFaceOnPose(cfg) {
  return makeDtlPose(cfg);
}

function buildFaceOnKeyframes(variant) {
  const isRory = variant === 'rory';
  const isNelly = variant === 'nelly';
  const isAmateur = variant === 'amateur';

  // Target is LEFT (smaller x), trail side is RIGHT (larger x)
  const ball = { x: 0.42, y: 0.85 };

  // P1 Address
  const p1 = makeFaceOnPose({
    head: { x: 0.51, y: 0.24 },
    neck: { x: 0.50, y: 0.31 },
    pelvis: { x: 0.49, y: 0.52 },
    lShoulder: { x: 0.41, y: 0.33 },
    rShoulder: { x: 0.59, y: 0.35 },
    lElbow: { x: 0.42, y: 0.45 },
    rElbow: { x: 0.56, y: 0.47 },
    lWrist: { x: 0.46, y: 0.56 },
    rWrist: { x: 0.48, y: 0.58 },
    lHip: { x: 0.43, y: 0.52 },
    rHip: { x: 0.55, y: 0.52 },
    lKnee: { x: 0.41, y: 0.69 },
    rKnee: { x: 0.58, y: 0.69 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.61, y: 0.85 },
    clubHead: ball,
    ball,
  });

  // P2 Takeaway (Amateur starts swaying right)
  const p2 = makeFaceOnPose({
    head: { x: isAmateur ? 0.54 : 0.515, y: 0.24 },
    neck: { x: isAmateur ? 0.53 : 0.505, y: 0.31 },
    pelvis: { x: isAmateur ? 0.53 : 0.50, y: 0.52 },
    lShoulder: { x: 0.44, y: 0.34 },
    rShoulder: { x: 0.60, y: 0.35 },
    lElbow: { x: 0.51, y: 0.46 },
    rElbow: { x: 0.60, y: 0.46 },
    lWrist: { x: 0.58, y: 0.55 },
    rWrist: { x: 0.60, y: 0.56 },
    lHip: { x: isAmateur ? 0.47 : 0.44, y: 0.52 },
    rHip: { x: isAmateur ? 0.59 : 0.56, y: 0.52 },
    lKnee: { x: 0.43, y: 0.69 },
    rKnee: { x: isAmateur ? 0.61 : 0.58, y: 0.69 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.61, y: 0.85 },
    clubHead: { x: 0.77, y: 0.56 },
    ball,
  });

  // P3 Half-back
  const p3 = makeFaceOnPose({
    head: { x: isAmateur ? 0.57 : 0.515, y: 0.24 },
    neck: { x: isAmateur ? 0.56 : 0.51, y: 0.31 },
    pelvis: { x: isAmateur ? 0.56 : 0.505, y: 0.52 },
    lShoulder: { x: 0.50, y: 0.34 },
    rShoulder: { x: 0.61, y: 0.34 },
    lElbow: { x: 0.59, y: 0.38 },
    rElbow: { x: 0.66, y: 0.41 },
    lWrist: { x: 0.68, y: 0.39 },
    rWrist: { x: 0.69, y: 0.40 },
    lHip: { x: isAmateur ? 0.50 : 0.45, y: 0.52 },
    rHip: { x: isAmateur ? 0.62 : 0.56, y: 0.52 },
    lKnee: { x: 0.46, y: 0.69 },
    rKnee: { x: isAmateur ? 0.63 : 0.58, y: 0.69 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.61, y: 0.85 },
    clubHead: { x: 0.71, y: 0.16 },
    ball,
  });

  // P4 Top of Backswing (Rory/Nelly stay centered over trail inside; Amateur sways outside right foot)
  const p4 = makeFaceOnPose({
    head: { x: isAmateur ? 0.585 : isRory ? 0.52 : 0.51, y: 0.245 },
    neck: { x: isAmateur ? 0.575 : 0.515, y: 0.315 },
    pelvis: { x: isAmateur ? 0.575 : 0.505, y: 0.52 },
    lShoulder: { x: isRory ? 0.56 : 0.54, y: 0.34 },
    rShoulder: { x: 0.59, y: 0.33 },
    lElbow: { x: 0.61, y: 0.27 },
    rElbow: { x: 0.67, y: 0.34 },
    lWrist: { x: 0.62, y: 0.19 },
    rWrist: { x: 0.64, y: 0.20 },
    lHip: { x: isAmateur ? 0.52 : 0.46, y: 0.52 },
    rHip: { x: isAmateur ? 0.63 : 0.56, y: 0.52 },
    lKnee: { x: 0.47, y: 0.69 },
    rKnee: { x: isAmateur ? 0.64 : 0.58, y: 0.69 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.61, y: 0.85 },
    clubHead: { x: isRory ? 0.36 : 0.41, y: isRory ? 0.20 : 0.17 },
    ball,
  });

  // P5 Transition (Rory & Nelly shift left hip onto lead wall while head stays back; Amateur casts early)
  const p5 = makeFaceOnPose({
    head: { x: isAmateur ? 0.54 : 0.52, y: isRory ? 0.265 : 0.25 },
    neck: { x: isAmateur ? 0.52 : 0.505, y: isRory ? 0.335 : 0.32 },
    pelvis: { x: isAmateur ? 0.51 : 0.45, y: isRory ? 0.535 : 0.52 },
    lShoulder: { x: 0.46, y: 0.33 },
    rShoulder: { x: 0.59, y: 0.35 },
    lElbow: { x: 0.53, y: 0.39 },
    rElbow: { x: 0.61, y: 0.43 },
    lWrist: { x: isAmateur ? 0.60 : 0.57, y: 0.39 },
    rWrist: { x: isAmateur ? 0.62 : 0.59, y: 0.40 },
    lHip: { x: isAmateur ? 0.46 : 0.39, y: 0.52 },
    rHip: { x: isAmateur ? 0.57 : 0.51, y: 0.52 },
    lKnee: { x: isAmateur ? 0.43 : 0.38, y: 0.69 },
    rKnee: { x: 0.57, y: 0.69 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.61, y: 0.85 },
    clubHead: { x: isAmateur ? 0.78 : 0.74, y: isAmateur ? 0.34 : 0.23 },
    ball,
  });

  // P6 Delivery (Pro retains wrist lag; Amateur releases early / shaft already vertical)
  const p6 = makeFaceOnPose({
    head: { x: isAmateur ? 0.49 : 0.525, y: isRory ? 0.265 : 0.25 },
    neck: { x: isAmateur ? 0.48 : 0.50, y: isRory ? 0.335 : 0.32 },
    pelvis: { x: isAmateur ? 0.48 : 0.43, y: 0.52 },
    lShoulder: { x: 0.42, y: 0.33 },
    rShoulder: { x: 0.58, y: 0.37 },
    lElbow: { x: 0.47, y: 0.44 },
    rElbow: { x: 0.56, y: 0.48 },
    lWrist: { x: isAmateur ? 0.50 : 0.48, y: isAmateur ? 0.56 : 0.54 },
    rWrist: { x: isAmateur ? 0.52 : 0.50, y: isAmateur ? 0.57 : 0.55 },
    lHip: { x: isAmateur ? 0.42 : 0.38, y: 0.52 },
    rHip: { x: isAmateur ? 0.54 : 0.49, y: 0.52 },
    lKnee: { x: 0.39, y: 0.69 },
    rKnee: { x: 0.55, y: 0.69 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.61, y: 0.85 },
    clubHead: { x: isAmateur ? 0.64 : 0.76, y: isAmateur ? 0.74 : 0.55 },
    ball,
  });

  // P7 Impact (Pro: spine tilted behind ball + forward shaft lean; Amateur: head ahead / scoop)
  const p7 = makeFaceOnPose({
    head: { x: isAmateur ? 0.46 : 0.525, y: isRory ? 0.26 : 0.245 },
    neck: { x: isAmateur ? 0.46 : 0.495, y: 0.32 },
    pelvis: { x: isAmateur ? 0.47 : 0.42, y: 0.515 },
    lShoulder: { x: 0.40, y: 0.31 },
    rShoulder: { x: 0.57, y: 0.38 },
    lElbow: { x: 0.42, y: 0.44 },
    rElbow: { x: 0.53, y: 0.48 },
    lWrist: { x: isAmateur ? 0.41 : 0.40, y: 0.57 },
    rWrist: { x: isAmateur ? 0.43 : 0.43, y: 0.58 },
    lHip: { x: isAmateur ? 0.42 : 0.38, y: 0.51 },
    rHip: { x: isAmateur ? 0.53 : 0.48, y: 0.52 },
    lKnee: { x: 0.38, y: 0.69 },
    rKnee: { x: 0.53, y: 0.69 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.61, y: 0.85 },
    clubHead: ball,
    ball,
  });

  // P8 Follow-Through (extension past ball)
  const p8 = makeFaceOnPose({
    head: { x: isAmateur ? 0.44 : 0.50, y: 0.24 },
    neck: { x: isAmateur ? 0.44 : 0.48, y: 0.31 },
    pelvis: { x: 0.41, y: 0.51 },
    lShoulder: { x: 0.39, y: 0.31 },
    rShoulder: { x: 0.55, y: 0.36 },
    lElbow: { x: 0.34, y: 0.40 },
    rElbow: { x: 0.40, y: 0.45 },
    lWrist: { x: 0.29, y: 0.46 },
    rWrist: { x: 0.31, y: 0.47 },
    lHip: { x: 0.38, y: 0.51 },
    rHip: { x: 0.46, y: 0.51 },
    lKnee: { x: 0.38, y: 0.69 },
    rKnee: { x: 0.50, y: 0.70 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.60, y: 0.84 },
    clubHead: { x: 0.14, y: 0.38 },
    ball,
  });

  // P9 Finish
  const p9 = makeFaceOnPose({
    head: { x: 0.41, y: 0.23 },
    neck: { x: 0.40, y: 0.30 },
    pelvis: { x: 0.40, y: 0.51 },
    lShoulder: { x: 0.36, y: 0.31 },
    rShoulder: { x: 0.44, y: 0.32 },
    lElbow: { x: 0.44, y: 0.26 },
    rElbow: { x: 0.48, y: 0.30 },
    lWrist: { x: 0.51, y: 0.21 },
    rWrist: { x: 0.52, y: 0.23 },
    lHip: { x: 0.37, y: 0.51 },
    rHip: { x: 0.43, y: 0.51 },
    lKnee: { x: 0.38, y: 0.69 },
    rKnee: { x: 0.47, y: 0.71 },
    lAnkle: { x: 0.38, y: 0.85 },
    rAnkle: { x: 0.55, y: 0.82 },
    clubHead: { x: 0.62, y: 0.36 },
    ball,
  });

  const times = isRory
    ? { P1: 0.0, P2: 0.40, P3: 0.72, P4: 1.05, P5: 1.21, P6: 1.31, P7: 1.38, P8: 1.56, P9: 2.05 }
    : isNelly
      ? { P1: 0.0, P2: 0.42, P3: 0.76, P4: 1.12, P5: 1.29, P6: 1.40, P7: 1.48, P8: 1.68, P9: 2.15 }
      : { P1: 0.0, P2: 0.45, P3: 0.78, P4: 1.08, P5: 1.20, P6: 1.30, P7: 1.38, P8: 1.60, P9: 2.10 };

  return {
    times,
    keyframes: [
      { t: times.P1, phase: 'P1', joints: p1 },
      { t: times.P1 + 0.16, phase: 'P1', joints: p1 },
      { t: times.P2, phase: 'P2', joints: p2 },
      { t: times.P3, phase: 'P3', joints: p3 },
      { t: times.P4, phase: 'P4', joints: p4 },
      { t: times.P5, phase: 'P5', joints: p5 },
      { t: times.P6, phase: 'P6', joints: p6 },
      { t: times.P7, phase: 'P7', joints: p7 },
      { t: times.P8, phase: 'P8', joints: p8 },
      { t: times.P9, phase: 'P9', joints: p9 },
      { t: times.P9 + 0.25, phase: 'P9', joints: p9 },
    ],
  };
}

const roryDtl = buildDtlKeyframes('rory');
const nellyDtl = buildDtlKeyframes('nelly');
const amateurDtl = buildDtlKeyframes('amateur');

const roryFaceOn = buildFaceOnKeyframes('rory');
const nellyFaceOn = buildFaceOnKeyframes('nelly');
const amateurFaceOn = buildFaceOnKeyframes('amateur');

export const SWING_PROFILES = {
  rory_dtl: {
    id: 'rory_dtl',
    proId: 'rory',
    angle: 'dtl',
    name: 'ローリー・マキロイ（後方 DTL）',
    club: 'driver',
    duration: 2.3,
    fps: 60,
    defaultAnchorTime: roryDtl.times.P2,
    phases: roryDtl.times,
    keyframes: roryDtl.keyframes,
    jerseyColor: PRO_CATALOG.rory.jerseyColor,
    referenceVideo: {
      url: './assets/pro/rory_dtl_driver.mp4',
      poseTrackUrl: './assets/pro/rory_dtl_driver_poses.json',
      label: 'R.マキロイ 実写動画 (1W)',
      sourceUrl: 'https://www.youtube.com/watch?v=P7Hn0cL05AM',
      sourceRange: '4:40-4:41',
      fps: 50,
      duration: 1.24,
      defaultAnchorTime: 0.22,
      phases: {
        P1: 0.0,
        P2: 0.22,
        P3: 0.32,
        P4: 0.56,
        P5: 0.68,
        P6: 0.76,
        P7: 0.82,
        P8: 0.92,
        P9: 1.16,
      },
      addressJoints: {
        head: { x: 0.50, y: 0.32 },
        neck: { x: 0.45, y: 0.35 },
        pelvis: { x: 0.29, y: 0.54 },
        clubGrip: { x: 0.49, y: 0.61 },
        ball: { x: 0.785, y: 0.892 },
      },
      poseTransform: {
        flipX: false,
        anchorSrc: { x: 0.34, y: 0.85 },
        anchorDst: { x: 0.34, y: 0.89 },
        scaleX: 1.22,
        scaleY: 0.96,
      },
    },
    benchmarks: {
      spineAddressDeg: 33,
      spineImpactDeg: 32,
      spineChangeDeg: 1,
      headVerticalCm: 2.1,
      headLateralCm: 1.8,
      shoulderTurnDeg: 102,
      hipTurnDeg: 44,
      xFactorDeg: 58,
      tempoRatio: 3.0,
      planeDevDeg: -2.0,
      hipThrustCm: 1.5,
      hipSwayCm: 1.2,
    },
  },
  rory_faceon: {
    id: 'rory_faceon',
    proId: 'rory',
    angle: 'faceon',
    name: 'ローリー・マキロイ（正面 Face-On）',
    club: 'driver',
    duration: 2.3,
    fps: 60,
    defaultAnchorTime: roryFaceOn.times.P2,
    phases: roryFaceOn.times,
    keyframes: roryFaceOn.keyframes,
    jerseyColor: PRO_CATALOG.rory.jerseyColor,
    referenceVideo: {
      url: './assets/pro/rory_faceon_driver.mp4',
      poseTrackUrl: './assets/pro/rory_faceon_driver_poses.json',
      label: 'R.マキロイ 実写動画 (1W 正面)',
      sourceUrl: 'https://www.youtube.com/watch?v=P7Hn0cL05AM',
      sourceRange: '1:43-1:44',
      fps: 50,
      duration: 1.84,
      defaultAnchorTime: 0.24,
      phases: {
        P1: 0.0,
        P2: 0.24,
        P3: 0.4,
        P4: 0.78,
        P5: 0.96,
        P6: 1.02,
        P7: 1.06,
        P8: 1.2,
        P9: 1.68,
      },
      addressJoints: {
        head: { x: 0.45, y: 0.31 },
        lHip: { x: 0.40, y: 0.59 },
        rHip: { x: 0.56, y: 0.59 },
        ball: { x: 0.505, y: 0.96 },
      },
      poseTransform: {
        flipX: true,
        anchorSrc: { x: 0.505, y: 0.85 },
        anchorDst: { x: 0.48, y: 0.95 },
        scaleX: 1.15,
        scaleY: 1.05,
      },
    },
    benchmarks: {
      spineAddressDeg: 6,
      spineImpactDeg: 10,
      spineChangeDeg: 4,
      headVerticalCm: 2.2,
      headLateralCm: 2.0,
      shoulderTurnDeg: 102,
      hipTurnDeg: 44,
      xFactorDeg: 58,
      tempoRatio: 3.0,
      planeDevDeg: 0,
      hipThrustCm: 1.5,
      hipSwayCm: 1.4,
    },
  },
  nelly_dtl: {
    id: 'nelly_dtl',
    proId: 'nelly',
    angle: 'dtl',
    name: 'ネリー・コルダ（後方 DTL）',
    club: 'driver',
    duration: 2.4,
    fps: 60,
    defaultAnchorTime: nellyDtl.times.P2,
    phases: nellyDtl.times,
    keyframes: nellyDtl.keyframes,
    jerseyColor: PRO_CATALOG.nelly.jerseyColor,
    benchmarks: {
      spineAddressDeg: 32,
      spineImpactDeg: 32,
      spineChangeDeg: 0.5,
      headVerticalCm: 1.4,
      headLateralCm: 1.2,
      shoulderTurnDeg: 96,
      hipTurnDeg: 45,
      xFactorDeg: 51,
      tempoRatio: 3.1,
      planeDevDeg: 0.5,
      hipThrustCm: 1.0,
      hipSwayCm: 0.9,
    },
  },
  nelly_faceon: {
    id: 'nelly_faceon',
    proId: 'nelly',
    angle: 'faceon',
    name: 'ネリー・コルダ（正面 Face-On）',
    club: 'driver',
    duration: 2.4,
    fps: 60,
    defaultAnchorTime: nellyFaceOn.times.P2,
    phases: nellyFaceOn.times,
    keyframes: nellyFaceOn.keyframes,
    jerseyColor: PRO_CATALOG.nelly.jerseyColor,
    benchmarks: {
      spineAddressDeg: 5,
      spineImpactDeg: 8,
      spineChangeDeg: 3,
      headVerticalCm: 1.4,
      headLateralCm: 1.1,
      shoulderTurnDeg: 96,
      hipTurnDeg: 45,
      xFactorDeg: 51,
      tempoRatio: 3.1,
      planeDevDeg: 0,
      hipThrustCm: 1.0,
      hipSwayCm: 0.9,
    },
  },
  demo_amateur_dtl: {
    id: 'demo_amateur_dtl',
    proId: 'amateur',
    angle: 'dtl',
    name: 'サンプル練習スイング（後方 DTL）',
    club: 'driver',
    duration: 2.35,
    fps: 60,
    defaultAnchorTime: amateurDtl.times.P2,
    phases: amateurDtl.times,
    keyframes: amateurDtl.keyframes,
    jerseyColor: '#94a3b8',
    benchmarks: {
      spineAddressDeg: 33,
      spineImpactDeg: 22,
      spineChangeDeg: 11,
      headVerticalCm: 6.5,
      headLateralCm: 3.2,
      shoulderTurnDeg: 82,
      hipTurnDeg: 46,
      xFactorDeg: 36,
      tempoRatio: 2.1,
      planeDevDeg: 8.5,
      hipThrustCm: 9.2,
      hipSwayCm: 3.0,
    },
  },
  demo_amateur_faceon: {
    id: 'demo_amateur_faceon',
    proId: 'amateur',
    angle: 'faceon',
    name: 'サンプル練習スイング（正面 Face-On）',
    club: 'iron',
    duration: 2.35,
    fps: 60,
    defaultAnchorTime: amateurFaceOn.times.P2,
    phases: amateurFaceOn.times,
    keyframes: amateurFaceOn.keyframes,
    jerseyColor: '#94a3b8',
    benchmarks: {
      spineAddressDeg: 5,
      spineImpactDeg: -2,
      spineChangeDeg: 7,
      headVerticalCm: 4.5,
      headLateralCm: 8.8,
      shoulderTurnDeg: 84,
      hipTurnDeg: 48,
      xFactorDeg: 36,
      tempoRatio: 2.1,
      planeDevDeg: 5.0,
      hipThrustCm: 4.0,
      hipSwayCm: 9.4,
    },
  },
};

export function normalizeClubCategory(club) {
  return club === 'iron' || club === 'wedge' || club === 'putter' ? 'iron' : 'driver';
}

/**
 * Derive an Iron (7I) kinematic profile from a Driver base profile:
 * - Deeper spine bend (+4°..5°), closer ball in DTL, centered ball in Face-On
 * - Narrower stance, more upright club plane, compact swing tempo, stronger forward shaft lean at P7
 */
function deriveIronProfile(baseProfile) {
  const isDtl = baseProfile.angle === 'dtl';
  const timeScale = 0.91;
  const phases = {};
  for (const [k, v] of Object.entries(baseProfile.phases)) {
    phases[k] = Number((v * timeScale).toFixed(2));
  }

  const keyframes = baseProfile.keyframes.map((kf) => {
    const j = structuredClone(kf.joints);
    if (isDtl) {
      // Closer ball on turf, deeper posture, more upright hands/club
      j.ball = { x: 0.67, y: 0.855 };
      j.head = { x: j.head.x + 0.018, y: j.head.y + 0.015 };
      j.neck = { x: j.neck.x + 0.015, y: j.neck.y + 0.014 };
      j.lShoulder = { x: j.lShoulder.x + 0.014, y: j.lShoulder.y + 0.014 };
      j.rShoulder = { x: j.rShoulder.x + 0.014, y: j.rShoulder.y + 0.014 };
      j.lWrist = { x: j.lWrist.x - 0.018, y: j.lWrist.y + 0.012 };
      j.rWrist = { x: j.rWrist.x - 0.018, y: j.rWrist.y + 0.012 };
      j.clubGrip = { x: (j.lWrist.x + j.rWrist.x) * 0.5, y: (j.lWrist.y + j.rWrist.y) * 0.5 };
      if (kf.phase === 'P1' || kf.phase === 'P7') {
        j.clubHead = { ...j.ball };
      } else {
        // Shorter iron shaft -> pull clubhead 16% closer to grip and slightly more upright
        j.clubHead = {
          x: j.clubGrip.x + (j.clubHead.x - j.clubGrip.x) * 0.82,
          y: j.clubGrip.y + (j.clubHead.y - j.clubGrip.y) * 0.84,
        };
      }
    } else {
      // Face-On Iron: ball centered (0.48), narrower stance, stronger forward shaft lean at P7
      j.ball = { x: 0.48, y: 0.855 };
      j.lAnkle = { x: j.lAnkle.x + 0.025, y: j.lAnkle.y };
      j.rAnkle = { x: j.rAnkle.x - 0.022, y: j.rAnkle.y };
      j.lKnee = { x: j.lKnee.x + 0.015, y: j.lKnee.y };
      j.rKnee = { x: j.rKnee.x - 0.015, y: j.rKnee.y };
      // Less right axis tilt at impact for iron (downward strike)
      if (kf.phase === 'P7') {
        j.head = { x: j.head.x - 0.015, y: j.head.y };
        j.neck = { x: j.neck.x - 0.012, y: j.neck.y };
        if (baseProfile.proId !== 'amateur') {
          j.lWrist = { x: j.lWrist.x - 0.025, y: j.lWrist.y };
          j.rWrist = { x: j.rWrist.x - 0.022, y: j.rWrist.y };
        }
      }
      j.clubGrip = { x: (j.lWrist.x + j.rWrist.x) * 0.5, y: (j.lWrist.y + j.rWrist.y) * 0.5 };
      if (kf.phase === 'P1' || kf.phase === 'P7') {
        j.clubHead = { ...j.ball };
      } else {
        j.clubHead = {
          x: j.clubGrip.x + (j.clubHead.x - j.clubGrip.x) * 0.82,
          y: j.clubGrip.y + (j.clubHead.y - j.clubGrip.y) * 0.84,
        };
      }
    }
    return { t: Number((kf.t * timeScale).toFixed(2)), phase: kf.phase, joints: j };
  });

  const b = baseProfile.benchmarks;
  const ironBenchmarks = {
    ...b,
    spineAddressDeg: isDtl ? b.spineAddressDeg + 5 : Math.max(2, b.spineAddressDeg - 2),
    spineImpactDeg: isDtl ? b.spineImpactDeg + 5 : Math.max(-2, b.spineImpactDeg - 4),
    headVerticalCm: Number((b.headVerticalCm * 0.88).toFixed(1)),
    shoulderTurnDeg: Math.max(76, b.shoulderTurnDeg - 6),
    tempoRatio: Number((b.tempoRatio - 0.1).toFixed(2)),
  };

  return {
    ...baseProfile,
    id: `${baseProfile.id}_iron`,
    club: 'iron',
    name: baseProfile.name.replace('）', '・アイアン）'),
    referenceVideo: null,
    duration: Number((baseProfile.duration * timeScale).toFixed(2)),
    defaultAnchorTime: Number((baseProfile.defaultAnchorTime * timeScale).toFixed(2)),
    phases,
    keyframes,
    benchmarks: ironBenchmarks,
  };
}

SWING_PROFILES.rory_dtl_iron = deriveIronProfile(SWING_PROFILES.rory_dtl);
SWING_PROFILES.rory_dtl_iron.referenceVideo = {
  url: './assets/pro/rory_dtl_iron.mp4',
  poseTrackUrl: './assets/pro/rory_dtl_iron_poses.json',
  label: 'R.マキロイ 実写動画 (7I 後方)',
  sourceUrl: 'https://www.youtube.com/watch?v=P7Hn0cL05AM',
  sourceRange: '0:00-0:02',
  fps: 50,
  duration: 2.0,
  defaultAnchorTime: 0.32,
  phases: {
    P1: 0.0,
    P2: 0.32,
    P3: 0.56,
    P4: 0.88,
    P5: 1.04,
    P6: 1.12,
    P7: 1.18,
    P8: 1.36,
    P9: 1.9,
  },
  addressJoints: {
    head: { x: 0.53, y: 0.36 },
    neck: { x: 0.48, y: 0.40 },
    pelvis: { x: 0.32, y: 0.61 },
    clubGrip: { x: 0.50, y: 0.67 },
    ball: { x: 0.722, y: 0.922 },
  },
  poseTransform: {
    flipX: false,
    anchorSrc: { x: 0.34, y: 0.85 },
    anchorDst: { x: 0.38, y: 0.93 },
    scaleX: 1.25,
    scaleY: 0.97,
  },
};
SWING_PROFILES.rory_faceon_iron = deriveIronProfile(SWING_PROFILES.rory_faceon);
SWING_PROFILES.rory_faceon_iron.referenceVideo = {
  url: './assets/pro/rory_faceon_iron.mp4',
  poseTrackUrl: './assets/pro/rory_faceon_iron_poses.json',
  label: 'R.マキロイ 実写動画 (7I 正面)',
  sourceUrl: 'https://www.youtube.com/shorts/TXmpstH2du0',
  sourceRange: '0:01-0:03',
  fps: 30,
  duration: 1.8,
  defaultAnchorTime: 0.43,
  phases: {
    P1: 0.0,
    P2: 0.43,
    P3: 0.57,
    P4: 0.77,
    P5: 0.9,
    P6: 0.97,
    P7: 1.0,
    P8: 1.1,
    P9: 1.53,
  },
  addressJoints: {
    head: { x: 0.51, y: 0.32 },
    lHip: { x: 0.44, y: 0.57 },
    rHip: { x: 0.59, y: 0.57 },
    ball: { x: 0.54, y: 0.95 },
  },
  poseTransform: {
    flipX: true,
    anchorSrc: { x: 0.505, y: 0.85 },
    anchorDst: { x: 0.51, y: 0.9 },
    scaleX: 1.05,
    scaleY: 0.96,
  },
};
SWING_PROFILES.nelly_dtl_iron = deriveIronProfile(SWING_PROFILES.nelly_dtl);
SWING_PROFILES.nelly_faceon_iron = deriveIronProfile(SWING_PROFILES.nelly_faceon);
SWING_PROFILES.demo_amateur_dtl_iron = deriveIronProfile(SWING_PROFILES.demo_amateur_dtl);
SWING_PROFILES.demo_amateur_faceon_iron = deriveIronProfile(SWING_PROFILES.demo_amateur_faceon);

export function getProProfile(proId, angle, club = 'driver') {
  const cat = normalizeClubCategory(club);
  if (cat === 'iron') {
    return SWING_PROFILES[`${proId}_${angle}_iron`] || SWING_PROFILES.rory_dtl_iron;
  }
  return SWING_PROFILES[`${proId}_${angle}`] || SWING_PROFILES.rory_dtl;
}
