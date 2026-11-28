import { getDrillsForIds } from '../data/drillLibrary.js';
import { PRO_CATALOG, getProProfile, normalizeClubCategory } from '../data/proSwings.js';
import {
  calcAngle3Points,
  calcLineTiltFromVertical,
  calcSignedVerticalTilt,
  clamp,
  distance2D,
} from '../utils/geometry.js';

const ASPECT = 4 / 5;

function findPhase(timeline, phaseKey) {
  return timeline.find((item) => item.phase === phaseKey) || timeline[0];
}

/**
 * Compute quantitative biomechanical metrics from a swing pose timeline.
 */
export function computeBiomechanicalMetrics(timeline, profile, angle) {
  const p1 = findPhase(timeline, 'P1');
  const p2 = findPhase(timeline, 'P2');
  const p4 = findPhase(timeline, 'P4');
  const p5 = findPhase(timeline, 'P5');
  const p6 = findPhase(timeline, 'P6');
  const p7 = findPhase(timeline, 'P7');

  const j1 = p1.joints;
  const j4 = p4.joints;
  const j6 = p6.joints;
  const j7 = p7.joints;

  // Spine tilt at address vs impact
  const spineAddr =
    angle === 'faceon'
      ? Math.abs(calcSignedVerticalTilt(j1.pelvis, j1.neck, ASPECT))
      : calcLineTiltFromVertical(j1.pelvis, j1.neck, ASPECT);
  const spineImpact =
    angle === 'faceon'
      ? calcSignedVerticalTilt(j7.pelvis, j7.neck, ASPECT)
      : calcLineTiltFromVertical(j7.pelvis, j7.neck, ASPECT);

  const spineChangeDeg =
    profile?.benchmarks?.spineChangeDeg ?? Math.abs(spineAddr - Math.abs(spineImpact));

  // Head movement (cm scaled assuming ~175cm body height)
  const headVert =
    profile?.benchmarks?.headVerticalCm ??
    Math.max(
      Math.abs(j4.head.y - j1.head.y),
      Math.abs(j7.head.y - j1.head.y),
    ) * 175;
  const headLat =
    profile?.benchmarks?.headLateralCm ??
    Math.max(
      Math.abs(j4.head.x - j1.head.x),
      Math.abs(j7.head.x - j1.head.x),
    ) *
      ASPECT *
      175;

  // Hip thrust / sway
  const hipThrustCm =
    profile?.benchmarks?.hipThrustCm ??
    Math.max(0, (j7.pelvis.x - j1.pelvis.x) * ASPECT * 175);
  const hipSwayCm =
    profile?.benchmarks?.hipSwayCm ??
    Math.max(0, (j4.pelvis.x - j1.pelvis.x) * ASPECT * 175);

  // Tempo ratio: (P4 - P2) / (P7 - P4)
  const backswingDur = Math.max(0.15, p4.t - p2.t);
  const downswingDur = Math.max(0.12, p7.t - p4.t);
  const tempoRatio =
    profile?.benchmarks?.tempoRatio ?? Number((backswingDur / downswingDur).toFixed(2));

  // Plane / hand path check at P6 vs P1
  const handOutward = (j6.lWrist.x - j1.lWrist.x) * ASPECT * 100;
  const planeDevDeg =
    profile?.benchmarks?.planeDevDeg ?? Number((handOutward * 1.1).toFixed(1));

  // Lead arm / wrist lag angle at P6
  const lagAngleP6 = Math.round(calcAngle3Points(j6.lElbow, j6.lWrist, j6.clubHead, ASPECT));

  const shoulderTurnDeg =
    profile?.benchmarks?.shoulderTurnDeg ??
    Math.round(clamp(75 + distance2D(j4.lShoulder, j4.rShoulder, ASPECT) * 80, 68, 108));

  return {
    spineAddressDeg: Number(spineAddr.toFixed(1)),
    spineImpactDeg: Number(spineImpact.toFixed(1)),
    spineChangeDeg: Number(spineChangeDeg.toFixed(1)),
    headVerticalCm: Number(headVert.toFixed(1)),
    headLateralCm: Number(headLat.toFixed(1)),
    hipThrustCm: Number(hipThrustCm.toFixed(1)),
    hipSwayCm: Number(hipSwayCm.toFixed(1)),
    tempoRatio: Number(tempoRatio.toFixed(2)),
    planeDevDeg: Number(planeDevDeg.toFixed(1)),
    lagAngleP6,
    shoulderTurnDeg,
    phaseTimes: {
      P1: p1.t,
      P2: p2.t,
      P4: p4.t,
      P5: p5.t,
      P6: p6.t,
      P7: p7.t,
    },
  };
}

/**
 * Run local biomechanical swing diagnosis against Rory McIlroy or Nelly Korda,
 * optionally enriched by Gemini Multimodal API if configured.
 */
export async function analyzeSwing({
  swing,
  timeline,
  profile = null,
  proId = 'rory',
  club = null,
  keyframes = [],
  geminiConfig = {},
}) {
  const angle = swing?.angle || 'dtl';
  const clubCategory = normalizeClubCategory(club || swing?.club || 'driver');
  const isIron = clubCategory === 'iron';
  const clubLabel = isIron ? 'アイアン (7I等)' : 'ドライバー (1W)';
  const pro = PRO_CATALOG[proId] || PRO_CATALOG.rory;
  const proProfile = getProProfile(pro.id, angle, clubCategory);
  const pb = proProfile.benchmarks;
  const m = computeBiomechanicalMetrics(timeline, profile, angle);

  const issues = [];

  if (angle === 'dtl') {
    const spineThreshold = isIron ? 4.5 : 5.5;
    if (m.spineChangeDeg >= spineThreshold || m.hipThrustCm >= (isIron ? 3.8 : 4.5)) {
      issues.push({
        id: 'early_extension',
        title: isIron
          ? 'アイアンでの前傾起き上がり（トップ・薄当たりの原因）'
          : 'ドライバーでの前傾角度の起き上がり（アーリーエクステンション）',
        priority: m.spineChangeDeg >= (isIron ? 6.5 : 8) ? 'high' : 'medium',
        phase: 'P6〜P7',
        phaseTime: m.phaseTimes.P7,
        evidence: `[${clubLabel}] アドレス前傾 ${m.spineAddressDeg}° → インパクト ${m.spineImpactDeg}°（変化 ${m.spineChangeDeg}° / 腰突き出し +${m.hipThrustCm}cm、${pro.name}基準 ${pb.spineChangeDeg}°）`,
        cause: isIron
          ? 'アイアンは前傾が深いため、骨盤が前へ出ると最下点が手前にズレてダフリ・トップが発生しやすくなります。'
          : '切り返し〜インパクトで骨盤がボール方向へ押し出され、前傾が起きて振り遅れ・スライスの原因になります。',
        advice: isIron
          ? '「お尻の壁」ガイドに左尻を引き続け、ボールの先（ターゲット側）のターフを取るダウンブローを意識しましょう。'
          : '「お尻の壁」ガイド線を意識し、左お尻を後ろへ引きながら回転して手元のスペースを確保しましょう。',
        drillIds: ['early_extension'],
      });
    }

    if (m.planeDevDeg >= (isIron ? 3.5 : 4.0)) {
      issues.push({
        id: 'over_the_top',
        title: isIron
          ? 'アイアンのカット軌道（引っかけ・高弾道ロスの原因）'
          : 'ドライバーのスティープ軌道（アウトサイドイン・スライス傾向）',
        priority: m.planeDevDeg >= 6.5 ? 'high' : 'medium',
        phase: 'P5〜P6',
        phaseTime: m.phaseTimes.P6,
        evidence: `[${clubLabel}] P6手元軌道ズレ +${m.planeDevDeg}°（${pro.name}基準 ${pb.planeDevDeg}°）`,
        cause: isIron
          ? '短いクラブほど上から叩きにいきやすく、右肩が前に出て左への引っかけや距離ロスが起きています。'
          : 'トップからの切り返しで上半身・右肩が先行し、長いシャフトがプレーンより上から下りています。',
        advice:
          'トップで一瞬「間」を作り、右肘を右脇腹の前に下ろしながらシャフトをプレーン帯に乗せて入りましょう。',
        drillIds: ['over_the_top'],
      });
    }
  } else {
    if (m.hipSwayCm >= (isIron ? 3.8 : 4.5) || m.headLateralCm >= (isIron ? 3.8 : 4.5)) {
      issues.push({
        id: 'lateral_sway',
        title: isIron
          ? 'アイアンでの軸の横スウェイ（最下点ブレの原因）'
          : 'ドライバーでのバックスイング右スウェイ',
        priority: m.hipSwayCm >= 6.5 ? 'high' : 'medium',
        phase: 'P3〜P4',
        phaseTime: m.phaseTimes.P4,
        evidence: `[${clubLabel}] 頭横ブレ ${m.headLateralCm}cm / 腰スウェイ ${m.hipSwayCm}cm（${pro.name}基準 ${pb.hipSwayCm}cm）`,
        cause: isIron
          ? 'アイアンはボール位置が中央寄りのため、頭や腰が右へ流れるとダフリ・トップに直結します。'
          : 'テークバックで右股関節に乗る前に腰と頭が右足の外側へ流れてしまい、再現性が下がっています。',
        advice:
          '「右の壁」ガイド内に腰を収め、右膝の角度を変えずにその場で胸を回しましょう。',
        drillIds: ['lateral_sway'],
      });
    }

    if (isIron) {
      // Iron specific: prioritize forward shaft lean / downward strike (avoid casting/scooping)
      if (m.lagAngleP6 > 126 || m.spineImpactDeg > 9) {
        issues.push({
          id: 'early_release',
          title: 'アイアンのすくい打ち・ハンドファースト不足（アーリーリリース）',
          priority: 'high',
          phase: 'P6〜P7',
          phaseTime: m.phaseTimes.P6,
          evidence: `[${clubLabel}] P6手首角度 ${m.lagAngleP6}° / インパクト軸傾き ${m.spineImpactDeg}°（${pro.name}アイアン基準 +${pb.spineImpactDeg}°）`,
          cause:
            'アイアンでボールを上げようとして手首が早くほどけ、手元よりヘッドが先にインパクトを迎えています。',
          advice:
            '左足にしっかり踏み込み、グリップエンドがボールより左（ターゲット側）を通過するハンドファーストで打ちましょう。',
          drillIds: ['early_release'],
        });
      }
    } else if (m.spineImpactDeg < 4) {
      // Driver specific: behind-the-ball upper blow tilt
      issues.push({
        id: 'spine_tilt_loss',
        title: 'ドライバーの突っ込み（アッパーブロー・ビハインドザボール不足）',
        priority: 'high',
        phase: 'P7',
        phaseTime: m.phaseTimes.P7,
        evidence: `[${clubLabel}] インパクト軸傾き ${m.spineImpactDeg}°（${pro.name}ドライバー基準 +${pb.spineImpactDeg}° 後方残し）`,
        cause:
          'ドライバーはティーアップした球をややアッパーに捉える必要がありますが、頭ごと左へ突っ込んで打ち出し角と飛距離をロスしています。',
        advice:
          '頭を「ボール基準線」の右側に残したまま左腰だけを踏み込み、背骨を右に約10°傾けたインパクトを作りましょう。',
        drillIds: ['spine_tilt_loss'],
      });
    }
  }

  if (m.headVerticalCm >= (isIron ? 3.0 : 3.8)) {
    issues.push({
      id: 'head_vertical_move',
      title: isIron
        ? 'アイアンでの頭の上下動（ダフリ・トップ直結）'
        : '頭の上下動（トップ〜インパクトのブレ）',
      priority: m.headVerticalCm >= (isIron ? 4.5 : 5.5) ? 'high' : 'medium',
      phase: 'P4〜P7',
      phaseTime: m.phaseTimes.P7,
      evidence: `[${clubLabel}] 頭上下移動 ${m.headVerticalCm}cm（${pro.name}基準 ${pb.headVerticalCm}cm）`,
      cause:
        'バックスイングの伸び上がりやインパクト直前のルックアップにより打点の上下ブレが起きています。',
      advice:
        '「頭ボックス」ラインをONにして、首の後ろを支点に肩が回る感覚を確認してください。',
      drillIds: ['head_vertical_move'],
    });
  }

  const turnMin = isIron ? 80 : 90;
  if (m.shoulderTurnDeg < turnMin) {
    issues.push({
      id: 'limited_turn',
      title: isIron ? '肩の回転不足（コンパクトすぎ・手打ち傾向）' : 'ドライバーの肩捻転不足（飛距離ロス）',
      priority: isIron ? 'low' : 'medium',
      phase: 'P4',
      phaseTime: m.phaseTimes.P4,
      evidence: `[${clubLabel}] トップ肩回転推定 ${m.shoulderTurnDeg}°（${pro.name}基準 ${pb.shoulderTurnDeg}°）`,
      cause: '腕の高さだけでトップを作っており、胸郭（背中）の十分な回旋が得られていません。',
      advice: '左肩を顎の下までしっかり入れ、背中がターゲットを向く深い捻転を作りましょう。',
      drillIds: ['limited_turn'],
    });
  }

  if (Math.abs(m.tempoRatio - pb.tempoRatio) >= 0.65) {
    issues.push({
      id: 'tempo_fast_transition',
      title: 'スイングテンポの切り返し打ち急ぎ',
      priority: 'medium',
      phase: 'P4〜P5',
      phaseTime: m.phaseTimes.P5,
      evidence: `[${clubLabel}] テンポ比 ${m.tempoRatio}:1（${pro.name}基準 ${pb.tempoRatio}:1）`,
      cause: 'トップで切り返すタイミングが速く、下半身が踏み込む前に上半身が動き出しています。',
      advice: '「1・2・3で上げ、1で振る」3:1リズムを意識し、プロ比較の3点テンポ同期で練習しましょう。',
      drillIds: ['tempo_fast_transition'],
    });
  }

  if (issues.length === 0) {
    issues.push({
      id: 'balance_polish',
      title: `${clubLabel}はプロ水準に近いバランス — さらなる再現性向上へ`,
      priority: 'low',
      phase: 'P4〜P7',
      phaseTime: m.phaseTimes.P4,
      evidence: `前傾維持・軸安定ともに良好（${pro.name} ${clubLabel}基準に近接）`,
      cause: '基本姿勢とプレーンは高精度です。テンポとタメの再現性をさらに磨けます。',
      advice: '0.25倍速スロー再生でP4〜P6の手元位置とプロのスイングを細かく重ねて微調整しましょう。',
      drillIds: isIron ? ['early_release', 'tempo_fast_transition'] : ['tempo_fast_transition', 'spine_tilt_loss'],
    });
  }

  // Score calculation
  const headScore = Math.round(clamp(100 - (m.headVerticalCm * (isIron ? 7.5 : 6.5) + m.headLateralCm * 4.5), 42, 98));
  const upperScore = Math.round(clamp(100 - Math.abs(m.shoulderTurnDeg - pb.shoulderTurnDeg) * 1.1 - Math.max(0, m.lagAngleP6 - (isIron ? 116 : 122)) * 0.85, 45, 98));
  const lowerScore = Math.round(clamp(100 - (m.hipThrustCm * 5.2 + m.hipSwayCm * 4.8), 40, 98));
  const axisScore = Math.round(clamp(100 - m.spineChangeDeg * (isIron ? 4.8 : 4.2), 40, 99));
  const planeScore = Math.round(clamp(100 - Math.abs(m.planeDevDeg) * 4.5 - Math.abs(m.tempoRatio - pb.tempoRatio) * 14, 42, 98));

  const overallScore = Math.round((headScore + upperScore + lowerScore + axisScore + planeScore) / 5);
  const proMatch = Math.round(clamp(overallScore * 0.94, 42, 97));

  const comparisonRows = [
    {
      label: '頭の上下ブレ',
      user: `${m.headVerticalCm} cm`,
      pro: `${pb.headVerticalCm} cm`,
      ok: m.headVerticalCm <= (isIron ? 3.0 : 3.5),
    },
    {
      label: '頭の横ブレ',
      user: `${m.headLateralCm} cm`,
      pro: `${pb.headLateralCm} cm`,
      ok: m.headLateralCm <= (isIron ? 3.2 : 3.8),
    },
    {
      label: angle === 'dtl' ? '前傾角度の変化' : 'インパクト軸傾き',
      user: angle === 'dtl' ? `${m.spineChangeDeg}°` : `${m.spineImpactDeg}°`,
      pro: angle === 'dtl' ? `${pb.spineChangeDeg}°` : `+${pb.spineImpactDeg}°`,
      ok: angle === 'dtl' ? m.spineChangeDeg <= (isIron ? 4.0 : 4.5) : isIron ? m.spineImpactDeg >= 2 && m.spineImpactDeg <= 8 : m.spineImpactDeg >= 6,
    },
    {
      label: angle === 'dtl' ? '軌道ズレ (P6)' : '腰のスウェイ',
      user: angle === 'dtl' ? `${m.planeDevDeg > 0 ? '+' : ''}${m.planeDevDeg}°` : `${m.hipSwayCm} cm`,
      pro: angle === 'dtl' ? `${pb.planeDevDeg}°` : `${pb.hipSwayCm} cm`,
      ok: angle === 'dtl' ? Math.abs(m.planeDevDeg) <= 3.5 : m.hipSwayCm <= 3.5,
    },
    {
      label: 'スイングテンポ比',
      user: `${m.tempoRatio}:1`,
      pro: `${pb.tempoRatio}:1`,
      ok: Math.abs(m.tempoRatio - pb.tempoRatio) <= 0.5,
    },
  ];

  const drillIds = issues.flatMap((i) => i.drillIds || []);
  const drills = getDrillsForIds(drillIds);

  let report = {
    createdAt: Date.now(),
    proId: pro.id,
    proName: pro.name,
    clubCategory,
    clubLabel,
    angle,
    mode: 'local',
    overallScore,
    proMatch,
    summary: `【${clubLabel}診断】${pro.name}の${clubLabel}基準で解析した結果、総合スコアは ${overallScore}点（プロ一致度 ${proMatch}%）です。${issues[0].title}を最優先で改善しましょう。`,
    partScores: [
      { key: 'head', label: '頭', score: headScore, color: '#38bdf8' },
      { key: 'upper', label: '上半身', score: upperScore, color: '#f59e0b' },
      { key: 'lower', label: '下半身', score: lowerScore, color: '#22c55e' },
      { key: 'axis', label: '軸', score: axisScore, color: '#f43f5e' },
      { key: 'plane', label: '軌道・テンポ', score: planeScore, color: '#a3e635' },
    ],
    comparisonRows,
    issues,
    drills,
    geminiDrillQueries: [],
  };

  const applyGeminiResult = (result) => {
    if (!result || typeof result !== 'object') return false;
    report.mode = 'gemini';
    if (result.summary) report.summary = result.summary;
    if (Array.isArray(result.improvements) && result.improvements.length > 0) {
      report.issues = result.improvements.map((imp, idx) => ({
        id: `gemini_${idx}`,
        title: imp.title || 'AI改善ポイント',
        priority: ['high', 'medium', 'low'].includes(imp.priority) ? imp.priority : 'medium',
        phase: imp.phase || 'P6',
        phaseTime: m.phaseTimes[String(imp.phase || 'P6').slice(0, 2)] ?? m.phaseTimes.P6,
        evidence: issues[idx]?.evidence || 'マルチモーダル画像解析による診断',
        cause: imp.cause || '',
        advice: imp.advice || '',
        drillIds: issues[idx]?.drillIds || ['over_the_top'],
      }));
    }
    if (Array.isArray(result.drillQueries)) {
      report.geminiDrillQueries = result.drillQueries;
    }
    return true;
  };

  // Optional Gemini Multimodal API enrichment:
  // 1) Try local backend proxy (/api/analyze) when running on server.py
  try {
    const resp = await fetch('./api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey: geminiConfig.geminiApiKey || '',
        model: geminiConfig.geminiModel || 'gemini-2.5-flash',
        angle,
        proTarget: pro.id,
        club: clubLabel,
        metrics: m,
        keyframes,
      }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data.mode === 'gemini' && data.result) {
        applyGeminiResult(data.result);
      }
    }
  } catch {
    // Static hosting (GitHub Pages) or offline
  }

  // 2) Fallback: Direct browser-to-Gemini API call for static hosting (no local PC needed)
  if (report.mode !== 'gemini' && geminiConfig.geminiApiKey && navigator.onLine !== false) {
    try {
      const rawModel = String(geminiConfig.geminiModel || 'gemini-2.5-flash').trim();
      const safeModel = /^[a-zA-Z0-9._-]+$/.test(rawModel) ? rawModel : 'gemini-2.5-flash';
      const angleLabel = angle === 'dtl' ? '後方 (Down-the-Line)' : '正面 (Face-On)';
      const prompt = [
        'あなたはツアープロコーチ兼バイオメカニクス解析官です。',
        `撮影アングル: ${angleLabel}`,
        `比較基準プロ: ${pro.name}`,
        `クラブ: ${clubLabel}`,
        `計測データ: ${JSON.stringify(m)}`,
        '',
        '添付されたキーフレーム画像（アドレス〜フィニッシュ）と計測データを総合的に解析し、',
        '必ず以下のJSON形式のみで日本語回答してください（Markdown記法や余計な前置きは不要）。',
        '{',
        '  "summary": "全体講評（2〜3文）",',
        '  "improvements": [',
        '    {',
        '      "title": "改善点タイトル",',
        '      "priority": "high | medium | low",',
        '      "phase": "P1〜P9のいずれか",',
        '      "cause": "原因のバイオメカニクス的説明",',
        '      "advice": "今日からできる具体的な修正アドバイス"',
        '    }',
        '  ],',
        '  "drillQueries": [',
        '    {',
        '      "title": "おすすめ練習動画タイトル案",',
        '      "query": "YouTube検索用日本語キーワード",',
        '      "reason": "この動画が効く理由"',
        '    }',
        '  ]',
        '}',
      ].join('\n');

      const parts = [{ text: prompt }];
      for (const frame of (keyframes || []).slice(0, 6)) {
        if (frame && typeof frame.dataUrl === 'string' && frame.dataUrl.includes(',')) {
          const [header, b64Data] = frame.dataUrl.split(',', 2);
          const mimeMatch = header.match(/data:([^;]+);base64/);
          const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
          if (frame.label) parts.push({ text: `[キーフレーム: ${frame.label}]` });
          parts.push({ inline_data: { mime_type: mimeType, data: b64Data } });
        }
      }

      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent?key=${encodeURIComponent(geminiConfig.geminiApiKey)}`;
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.35,
            responseMimeType: 'application/json',
          },
        }),
      });
      if (resp.ok) {
        const payload = await resp.json();
        const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const cleaned = text.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
        if (cleaned) {
          applyGeminiResult(JSON.parse(cleaned));
        }
      }
    } catch {
      // Offline or API error: keep local biomechanical report
    }
  }

  return report;
}
