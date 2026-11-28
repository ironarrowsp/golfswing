import { deleteSwing, seedDemoSwingsIfEmpty } from '../db.js';
import { getState, setState } from '../state.js';
import {
  ANGLE_LABELS,
  CLUB_LABELS,
  escapeHtml,
  formatJapaneseDate,
  formatTimeOfDay,
  toDateKey,
} from '../utils/format.js';

export function mountLibraryView(container, callbacks) {
  let angleFilter = 'all';
  let clubFilter = 'all';
  let searchQuery = '';

  container.innerHTML = `
    <div class="panel">
      <div class="panel-row">
        <button type="button" id="btn-lib-capture" class="btn btn-primary btn-sm" style="flex:1;">📹 撮影 / 動画追加</button>
        <button type="button" id="btn-lib-seed" class="btn btn-secondary btn-sm">✨ デモ追加</button>
      </div>
    </div>

    <div class="panel">
      <div class="panel-row">
        <div style="display:flex; align-items:center; gap:6px;">
          <button type="button" id="btn-cal-prev" class="btn btn-sm">◀</button>
          <strong id="cal-month-label">2026年11月</strong>
          <button type="button" id="btn-cal-next" class="btn btn-sm">▶</button>
        </div>
        <div style="display:flex; align-items:center; gap:4px;">
          <button type="button" id="btn-cal-clear" class="btn btn-ghost btn-sm" hidden>全日付</button>
          <button type="button" id="btn-cal-collapse" class="btn btn-sm">折りたたむ</button>
        </div>
      </div>
      <div class="calendar-grid" id="library-calendar"></div>
    </div>

    <div class="panel">
      <div class="panel-row">
        <select id="lib-filter-angle" class="btn btn-sm">
          <option value="all">すべてのアングル</option>
          <option value="dtl">後方 (DTL)</option>
          <option value="faceon">正面 (Face-On)</option>
        </select>
        <select id="lib-filter-club" class="btn btn-sm">
          <option value="all">すべてのクラブ</option>
          <option value="driver">ドライバー</option>
          <option value="iron">アイアン</option>
        </select>
        <input type="search" id="lib-search-input" placeholder="メモ・タイトル検索" class="btn btn-sm" style="flex:1; min-width:120px; text-align:left;">
      </div>
    </div>

    <div id="library-list" style="display:flex; flex-direction:column; gap:10px;"></div>
  `;

  const calGrid = container.querySelector('#library-calendar');
  const monthLabel = container.querySelector('#cal-month-label');
  const clearDateBtn = container.querySelector('#btn-cal-clear');
  const listEl = container.querySelector('#library-list');

  function renderCalendar() {
    const { swings, selectedCalendarDate, calendarMonthDate } = getState();
    const dt = calendarMonthDate || new Date();
    const year = dt.getFullYear();
    const month = dt.getMonth();
    monthLabel.textContent = `${year}年${month + 1}月`;
    clearDateBtn.hidden = !selectedCalendarDate;

    const counts = new Map();
    for (const s of swings) {
      if (s.recordedDate) counts.set(s.recordedDate, (counts.get(s.recordedDate) || 0) + 1);
    }

    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const todayKey = toDateKey();

    const dows = ['日', '月', '火', '水', '木', '金', '土']
      .map((d) => `<div class="cal-dow">${d}</div>`)
      .join('');

    let cells = '';
    for (let i = 0; i < firstDow; i += 1) {
      cells += '<div></div>';
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const count = counts.get(key) || 0;
      const cls = [
        'cal-day',
        key === todayKey ? 'is-today' : '',
        count > 0 ? 'has-swings' : '',
        key === selectedCalendarDate ? 'is-selected' : '',
      ]
        .filter(Boolean)
        .join(' ');
      cells += `
        <button type="button" class="${cls}" data-date="${key}">
          <span>${day}</span>
          ${count > 0 ? '<span class="cal-dot"></span>' : ''}
        </button>
      `;
    }
    calGrid.innerHTML = dows + cells;
  }

  function renderList() {
    const { swings, activeSwingId, selectedCalendarDate } = getState();
    const filtered = swings.filter((s) => {
      if (selectedCalendarDate && s.recordedDate !== selectedCalendarDate) return false;
      if (angleFilter !== 'all' && s.angle !== angleFilter) return false;
      if (clubFilter !== 'all' && s.club !== clubFilter) return false;
      if (searchQuery) {
        const hay = `${s.title} ${s.notes || ''}`.toLowerCase();
        if (!hay.includes(searchQuery.toLowerCase())) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="panel" style="text-align:center; padding: 20px;">
          <p class="helper-text">条件に一致するスイング動画がありません。「撮影 / 動画追加」から追加してください。</p>
        </div>
      `;
      return;
    }

    const groups = new Map();
    for (const s of filtered) {
      const key = s.recordedDate || toDateKey(s.createdAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }

    let html = '';
    for (const [dateKey, items] of groups.entries()) {
      html += `<div class="date-group-header">📅 ${escapeHtml(formatJapaneseDate(dateKey))}（${items.length}本）</div>`;
      for (const s of items) {
        const thumb = s.thumbnailDataUrl || './assets/icon.svg';
        const scoreBadge = s.aiReport
          ? `<span class="badge badge-score">AI ${s.aiReport.overallScore}点</span>`
          : '';
        html += `
          <div class="swing-card ${s.id === activeSwingId ? 'is-active-swing' : ''}" data-swing-id="${escapeHtml(s.id)}">
            <img src="${escapeHtml(thumb)}" alt="" class="swing-thumb">
            <div class="swing-card-body">
              <div>
                <div class="swing-card-title">${escapeHtml(s.title)}</div>
                <div style="display:flex; gap:4px; flex-wrap:wrap; margin-top:4px;">
                  <span class="badge badge-angle">${escapeHtml(ANGLE_LABELS[s.angle] || s.angle)}</span>
                  <span class="badge">${escapeHtml(CLUB_LABELS[s.club] || s.club)}</span>
                  ${scoreBadge}
                  <span class="badge">${escapeHtml(formatTimeOfDay(s.createdAt))}</span>
                </div>
                ${s.notes ? `<p class="helper-text" style="margin-top:4px;">${escapeHtml(s.notes)}</p>` : ''}
              </div>
              <div class="swing-card-actions">
                <button type="button" class="btn btn-primary btn-sm" data-action="analyze">解析</button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="compare">プロ比較</button>
                <button type="button" class="btn btn-sm" data-action="edit">編集</button>
                <button type="button" class="btn btn-ghost btn-sm" data-action="delete">削除</button>
              </div>
            </div>
          </div>
        `;
      }
    }
    listEl.innerHTML = html;
  }

  function renderAll() {
    renderCalendar();
    renderList();
  }

  // Events
  container.querySelector('#btn-lib-capture').addEventListener('click', () => callbacks.openImportModal());
  container.querySelector('#btn-lib-seed').addEventListener('click', async () => {
    const updated = await seedDemoSwingsIfEmpty(true);
    setState({ swings: updated });
    renderAll();
    callbacks.showToast('デモスイングを追加しました');
  });

  container.querySelector('#btn-cal-prev').addEventListener('click', () => {
    const dt = new Date(getState().calendarMonthDate);
    dt.setMonth(dt.getMonth() - 1);
    setState({ calendarMonthDate: dt });
    renderCalendar();
  });
  container.querySelector('#btn-cal-next').addEventListener('click', () => {
    const dt = new Date(getState().calendarMonthDate);
    dt.setMonth(dt.getMonth() + 1);
    setState({ calendarMonthDate: dt });
    renderCalendar();
  });
  clearDateBtn.addEventListener('click', () => {
    setState({ selectedCalendarDate: null });
    renderAll();
  });

  const collapseCalBtn = container.querySelector('#btn-cal-collapse');
  collapseCalBtn.addEventListener('click', () => {
    calGrid.hidden = !calGrid.hidden;
    collapseCalBtn.textContent = calGrid.hidden ? 'カレンダー開く' : '折りたたむ';
  });

  calGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-date]');
    if (!btn) return;
    const d = btn.dataset.date;
    setState({ selectedCalendarDate: getState().selectedCalendarDate === d ? null : d });
    renderAll();
  });

  container.querySelector('#lib-filter-angle').addEventListener('change', (e) => {
    angleFilter = e.target.value;
    renderList();
  });
  container.querySelector('#lib-filter-club').addEventListener('change', (e) => {
    clubFilter = e.target.value;
    renderList();
  });
  container.querySelector('#lib-search-input').addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderList();
  });

  listEl.addEventListener('click', async (e) => {
    const actionBtn = e.target.closest('button[data-action]');
    if (!actionBtn) return;
    const card = actionBtn.closest('.swing-card');
    const id = card?.dataset.swingId;
    if (!id) return;

    const action = actionBtn.dataset.action;
    if (action === 'analyze') {
      setState({ activeSwingId: id });
      callbacks.onSwingChanged();
      callbacks.switchTab('analyze');
    } else if (action === 'compare') {
      setState({ activeSwingId: id });
      callbacks.onSwingChanged();
      callbacks.switchTab('compare');
    } else if (action === 'edit') {
      callbacks.openEditModal(id);
    } else if (action === 'delete') {
      await deleteSwing(id);
      const remaining = getState().swings.filter((s) => s.id !== id);
      const nextActive = getState().activeSwingId === id ? remaining[0]?.id || null : getState().activeSwingId;
      setState({ swings: remaining, activeSwingId: nextActive });
      callbacks.onSwingChanged();
      renderAll();
      callbacks.showToast('スイングを削除しました');
    }
  });

  return {
    onActivate: renderAll,
    refresh: renderAll,
  };
}
