import { normalizeClubCategory } from '../data/proSwings.js';
import { updateSwing } from '../db.js';
import { analyzeSwing } from '../engine/aiAnalyzer.js';
import { extractSwingTimeline } from '../engine/poseEstimator.js';
import { getActiveSwing, getState, setState } from '../state.js';
import { ANGLE_LABELS, CLUB_LABELS, escapeHtml } from '../utils/format.js';

export function mountAiCoachView(container, callbacks) {
  let showVideos = false;
  let activeReportTab = 'issues'; // 'issues' | 'metrics' | 'videos'
  let running = false;

  container.innerHTML = `
    <div class="panel">
      <div class="panel-row">
        <div>
          <strong id="ai-swing-title">スイング未選択</strong>
          <div id="ai-swing-meta" class="helper-text"></div>
        </div>
        <div class="segmented" id="ai-club-target">
          <button type="button" data-club="driver" class="is-active">ドライバー診断</button>
          <button type="button" data-club="iron">アイアン診断</button>
        </div>
      </div>
      <div class="panel-row">
        <div class="segmented" id="ai-pro-target">
          <button type="button" data-pro="rory" class="is-active">マキロイ基準</button>
          <button type="button" data-pro="nelly">コルダ基準</button>
        </div>
        <button type="button" id="btn-run-ai" class="btn btn-primary btn-sm">🧠 AIスイング診断を実行</button>
      </div>
      <div class="panel-row">
        <span id="ai-mode-badge" class="badge badge-score">バイオメカニクスAI</span>
        <span class="helper-text" id="ai-club-hint">ドライバー: アッパーブロー・飛距離軸基準</span>
      </div>
    </div>

    <div id="ai-report-body"></div>
  `;

  const reportBody = container.querySelector('#ai-report-body');
  const runBtn = container.querySelector('#btn-run-ai');
  const modeBadge = container.querySelector('#ai-mode-badge');
  const clubHint = container.querySelector('#ai-club-hint');

  function renderHeader() {
    const swing = getActiveSwing();
    const { compareProId, compareClub, settings, serverHealth } = getState();
    container.querySelector('#ai-swing-title').textContent = swing ? swing.title : 'スイングを選択してください';
    container.querySelector('#ai-swing-meta').textContent = swing
      ? `${swing.recordedDate} ・ ${ANGLE_LABELS[swing.angle] || swing.angle} ・ ${CLUB_LABELS[swing.club] || swing.club}`
      : '';
    container.querySelectorAll('#ai-pro-target button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.pro === compareProId);
    });
    container.querySelectorAll('#ai-club-target button').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.club === compareClub);
    });
    clubHint.textContent =
      compareClub === 'iron'
        ? 'アイアン基準: ダウンブロー・ハンドファースト・打点安定重視'
        : 'ドライバー基準: アッパーブロー・ビハインドザボール・捻転重視';
    const hasGemini = Boolean(settings.geminiApiKey || serverHealth.geminiConfigured);
    modeBadge.textContent = hasGemini ? 'Gemini マルチモーダルAI 有効' : '内蔵バイオメカニクスAI';
  }

  function renderReport() {
    renderHeader();
    const swing = getActiveSwing();
    const report = swing?.aiReport;

    if (!report) {
      reportBody.innerHTML = `
        <div class="panel" style="text-align:center; padding: 24px 16px;">
          <p style="margin:0 0 8px; font-weight:700;">まだこのスイングのAI診断は実行されていません</p>
          <p class="helper-text" style="margin-bottom:12px;">
            上の「AIスイング診断を実行」を押すと、頭・上半身・下半身・軸・プレーンを数値化し、改善点とアドバイスを作成します。
          </p>
        </div>
      `;
      return;
    }

    const priorityLabel = { high: '優先度：高', medium: '優先度：中', low: '参考' };
    const drillsHtml = (report.drills || [])
      .map(
        (d) => `
      <div class="drill-card">
        <div class="panel-row">
          <strong>${escapeHtml(d.title)}</strong>
          <span class="badge">${escapeHtml(d.durationLabel)}</span>
        </div>
        <p class="helper-text">${escapeHtml(d.summary)}</p>
        <ol style="margin:0; padding-left:18px; font-size:12px; color:var(--text-primary);">
          ${d.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}
        </ol>
        <div class="helper-text" style="color:#7dd3fc;">💡 プロのコツ: ${escapeHtml(d.proTip)}</div>
        <div style="display:flex; flex-direction:column; gap:6px; margin-top:4px;">
          ${(d.videos || [])
            .map(
              (v) => `
            <a class="video-link-card" href="${escapeHtml(v.youtubeSearchUrl)}" target="_blank" rel="noopener noreferrer">
              <div>
                <div style="font-size:12px; font-weight:700;">▶ ${escapeHtml(v.title)}</div>
                <div class="helper-text">${escapeHtml(v.channelHint)} ・ ${escapeHtml(v.focus)} (${escapeHtml(v.durationHint)})</div>
              </div>
              <span class="btn btn-sm btn-secondary">動画を見る ↗</span>
            </a>
          `,
            )
            .join('')}
        </div>
      </div>
    `,
      )
      .join('');

    const geminiVideosHtml = (report.geminiDrillQueries || [])
      .map(
        (q) => `
      <a class="video-link-card" href="https://www.youtube.com/results?search_query=${encodeURIComponent(q.query || q.title)}" target="_blank" rel="noopener noreferrer">
        <div>
          <div style="font-size:12px; font-weight:700;">▶ ${escapeHtml(q.title)}</div>
          <div class="helper-text">${escapeHtml(q.reason || '')}</div>
        </div>
        <span class="btn btn-sm btn-secondary">YouTube検索 ↗</span>
      </a>
    `,
      )
      .join('');

    reportBody.innerHTML = `
      <div class="panel">
        <div class="ai-hero">
          <div class="score-ring" style="--score:${report.overallScore}; width:74px; height:74px;">
            <div class="score-ring-inner">
              <span class="score-num" style="font-size:20px;">${report.overallScore}</span>
              <span class="score-unit">点/100</span>
            </div>
          </div>
          <div class="part-bars" style="gap:4px;">
            ${report.partScores
              .map(
                (p) => `
              <div class="part-bar-item" style="font-size:11px;">
                <span>${escapeHtml(p.label)}</span>
                <div class="part-bar-track"><div class="part-bar-fill" style="width:${p.score}%; background:${p.color};"></div></div>
                <strong style="text-align:right;">${p.score}</strong>
              </div>
            `,
              )
              .join('')}
          </div>
        </div>
        <p style="margin:2px 0 0; font-size:12px;">${escapeHtml(report.summary)}</p>
      </div>

      <div class="dock-panel" id="ai-report-dock">
        <div class="dock-tabs" id="ai-report-tabs">
          <button type="button" class="dock-tab ${activeReportTab === 'issues' ? 'is-active' : ''}" data-ai-tab="issues">🎯 改善点 (${report.issues.length})</button>
          <button type="button" class="dock-tab ${activeReportTab === 'metrics' ? 'is-active' : ''}" data-ai-tab="metrics">📊 プロ数値比較</button>
          <button type="button" class="dock-tab ${activeReportTab === 'videos' ? 'is-active' : ''}" data-ai-tab="videos">🎥 改善動画</button>
        </div>

        <div class="dock-body" data-ai-panel="issues" ${activeReportTab === 'issues' ? '' : 'hidden'}>
          ${report.issues
            .map(
              (issue, idx) => `
            <div class="issue-card priority-${escapeHtml(issue.priority)}">
              <div class="panel-row">
                <strong style="font-size:12px;">${idx + 1}. ${escapeHtml(issue.title)}</strong>
                <span class="badge">${priorityLabel[issue.priority] || '中'}</span>
              </div>
              <div class="helper-text">📊 ${escapeHtml(issue.evidence)}</div>
              <div style="font-size:11px;"><strong>原因:</strong> ${escapeHtml(issue.cause)}</div>
              <div style="font-size:11px; color:#bbf7d0;"><strong>アドバイス:</strong> ${escapeHtml(issue.advice)}</div>
              <div class="panel-row">
                <button type="button" class="btn btn-sm btn-secondary" data-jump-time="${issue.phaseTime ?? 0}">
                  🔍 ${escapeHtml(issue.phase)} で確認
                </button>
              </div>
            </div>
          `,
            )
            .join('')}
        </div>

        <div class="dock-body" data-ai-panel="metrics" ${activeReportTab === 'metrics' ? '' : 'hidden'}>
          <div class="panel-row">
            <span class="panel-title">${escapeHtml(report.proName)}（${escapeHtml(report.clubLabel || 'ドライバー')}）との比較</span>
            <span class="badge badge-score">プロ一致度 ${report.proMatch}%</span>
          </div>
          <table class="metrics-table">
            <thead>
              <tr><th>項目</th><th>あなた</th><th>プロ基準</th><th>判定</th></tr>
            </thead>
            <tbody>
              ${report.comparisonRows
                .map(
                  (r) => `
                <tr>
                  <td>${escapeHtml(r.label)}</td>
                  <td><strong>${escapeHtml(r.user)}</strong></td>
                  <td>${escapeHtml(r.pro)}</td>
                  <td>${r.ok ? '<span style="color:var(--accent)">◎ 良好</span>' : '<span style="color:var(--warning)">△ 要改善</span>'}</td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <div class="dock-body" data-ai-panel="videos" ${activeReportTab === 'videos' ? '' : 'hidden'}>
          <div class="drill-video-optin">
            <div>
              <strong>🎥 改善につながる練習ドリル・参考動画</strong>
              <div class="helper-text">希望する場合のみ課題に合うドリル手順と動画を表示します</div>
            </div>
            <button type="button" id="btn-toggle-drill-videos" class="btn ${showVideos ? 'btn-secondary' : 'btn-primary'} btn-sm">
              ${showVideos ? '改善動画を閉じる' : '改善動画を表示する'}
            </button>
          </div>
          <div id="ai-drill-videos-panel" ${showVideos ? '' : 'hidden'} style="display:flex; flex-direction:column; gap:8px;">
            ${drillsHtml}
            ${geminiVideosHtml}
          </div>
        </div>
      </div>
    `;
  }

  async function runDiagnosis() {
    const swing = getActiveSwing();
    if (!swing || running) return;
    running = true;
    runBtn.disabled = true;
    runBtn.textContent = '⏳ 解析中...';

    try {
      const adapter = callbacks.getAnalyzeAdapter?.();
      const extracted = await extractSwingTimeline(swing, adapter);
      const { compareProId, compareClub, settings } = getState();
      const report = await analyzeSwing({
        swing,
        timeline: extracted.timeline,
        profile: extracted.profile,
        proId: compareProId,
        club: compareClub,
        keyframes: extracted.keyframes,
        geminiConfig: settings,
      });
      swing.aiReport = report;
      await updateSwing(swing.id, { aiReport: report });
      showVideos = false;
      renderReport();
      callbacks.showToast(`${compareClub === 'iron' ? 'アイアン' : 'ドライバー'}基準でAI診断が完了しました`);
    } finally {
      running = false;
      runBtn.disabled = false;
      runBtn.textContent = '🧠 AIスイング診断を実行';
    }
  }

  container.querySelector('#ai-club-target').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-club]');
    if (!btn) return;
    setState({ compareClub: btn.dataset.club });
    renderHeader();
  });

  container.querySelector('#ai-pro-target').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-pro]');
    if (!btn) return;
    setState({ compareProId: btn.dataset.pro });
    renderHeader();
  });

  runBtn.addEventListener('click', runDiagnosis);

  reportBody.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('button[data-ai-tab]');
    if (tabBtn) {
      activeReportTab = tabBtn.dataset.aiTab;
      reportBody.querySelectorAll('#ai-report-tabs .dock-tab').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.aiTab === activeReportTab);
      });
      reportBody.querySelectorAll('#ai-report-dock [data-ai-panel]').forEach((p) => {
        p.hidden = p.dataset.aiPanel !== activeReportTab;
      });
      return;
    }
    const jumpBtn = e.target.closest('button[data-jump-time]');
    if (jumpBtn) {
      callbacks.jumpToAnalyzeTime(Number(jumpBtn.dataset.jumpTime));
      return;
    }
    if (e.target.closest('#btn-toggle-drill-videos')) {
      showVideos = !showVideos;
      const panel = container.querySelector('#ai-drill-videos-panel');
      const btn = container.querySelector('#btn-toggle-drill-videos');
      if (panel && btn) {
        panel.hidden = !showVideos;
        btn.textContent = showVideos ? '改善動画を閉じる' : '改善動画を表示する';
        btn.className = `btn ${showVideos ? 'btn-secondary' : 'btn-primary'} btn-sm`;
      }
    }
  });

  return {
    onActivate(autoRun = false) {
      const active = getActiveSwing();
      if (active) {
        setState({ compareClub: normalizeClubCategory(active.club) });
      }
      showVideos = false;
      renderReport();
      if (autoRun) runDiagnosis();
    },
    onSwingChanged() {
      const active = getActiveSwing();
      if (active) {
        setState({ compareClub: normalizeClubCategory(active.club) });
      }
      showVideos = false;
      renderReport();
    },
  };
}
