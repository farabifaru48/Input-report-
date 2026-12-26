(() => {
  'use strict';

  const STORAGE_KEYS = {
    SETTINGS: 'dsf_daily_input_settings_v1',
    REPORTS: 'dsf_daily_input_reports_v1',
    CATALOG: 'dsf_daily_input_catalog_v1'
  };

  // Line 13, 14, 15 are now called C1, C2, C3
  const STANDARD_LINES = [
    ...Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`),
    'C1',
    'C2',
    'C3'
  ];

  // Old names are converted automatically (also for already saved reports)
  const LINE_ALIASES = {
    'Line 13': 'C1',
    'Line 14': 'C2',
    'Line 15': 'C3'
  };

  const DEFAULT_SETTINGS = {
    companyName: 'DSF Fashion Ltd',
    reportTitle: 'Daily Input Report',
    officerName: '',
    defaultLines: ['Line 1', 'Line 2'],
    customLines: [],
    waMessage: 'Dear Sir,\nToday My Input Status',
    showTimestamp: false,
    reportTheme: 'modern',
    serverUrl: ''
  };

  const memoryFallback = {};
  function safeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return memoryFallback[key] ?? null;
    }
  }
  function safeSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      memoryFallback[key] = value;
    }
  }

  function loadJson(key, fallback) {
    try {
      const raw = safeGet(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJson(key, value) {
    safeSet(key, JSON.stringify(value));
  }

  // Date helpers
  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function getCurrentMonthISO() {
    return getTodayISO().slice(0, 7);
  }

  function formatDisplayDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '--';
    const [y, m, d] = iso.split('-');
    return `${d}-${m}-${y}`;
  }

  function formatDisplayMonth(ym) {
    if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || '--';
    const [y, m] = ym.split('-');
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[Number(m) - 1] || m} ${y}`;
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString('en-US');
  }

  function normalizeLineName(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    let result;
    if (/^c\s*\d+$/i.test(trimmed)) {
      // C1, C2, C3 style lines
      result = 'C' + trimmed.replace(/^c\s*/i, '');
    } else if (/^\d+[a-zA-Z]*$/.test(trimmed)) {
      result = `Line ${trimmed}`;
    } else if (/^line\s+/i.test(trimmed)) {
      result = 'Line ' + trimmed.replace(/^line\s+/i, '').trim();
    } else {
      result = trimmed;
    }
    return LINE_ALIASES[result] || result;
  }

  function lineSortKey(lineName) {
    const s = String(lineName).trim();
    // C1, C2, C3 come after Line 1–15
    const cMatch = s.match(/^C\s*(\d+)$/i);
    if (cMatch) return 1000 + Number(cMatch[1]);
    const match = s.match(/(\d+)/);
    return match ? Number(match[1]) : Number.MAX_SAFE_INTEGER;
  }

  function compareLines(a, b) {
    const ka = lineSortKey(a);
    const kb = lineSortKey(b);
    if (ka !== kb) return ka - kb;
    return String(a).localeCompare(String(b));
  }

  function makeReportId(date, officer) {
    const cleanOfficer = String(officer || 'UNSET').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
    return `${date}__${cleanOfficer}`;
  }

  // App State
  const state = {
    settings: { ...DEFAULT_SETTINGS, ...loadJson(STORAGE_KEYS.SETTINGS, {}) },
    reportsMap: loadJson(STORAGE_KEYS.REPORTS, {}),
    serverReportsMap: {},
    catalog: loadJson(STORAGE_KEYS.CATALOG, { styles: [], colors: [], combos: [] }),
    selectedDate: getTodayISO(),
    viewingReportOverride: null, // used when opening a saved report from History
    editingEntryId: null,
    selectedLineChip: '',
    modalSelectedLines: [],
    settingsSelectedLines: [],
    pendingDuplicate: null,
    activeAddPcsId: null,
    historyView: 'daily',
    serverConnected: false,
    deferredPrompt: null,
    lastGeneratedPngBlob: null,
    lastGeneratedPngUrl: null,
    logoImg: null
  };

  // DOM Elements
  const $ = (id) => document.getElementById(id);

  const els = {
    topbarCompany: $('topbarCompany'),
    topbarOfficer: $('topbarOfficer'),
    storageStatusBadge: $('storageStatusBadge'),
    installPwaBtn: $('installPwaBtn'),
    quickPreviewBtn: $('quickPreviewBtn'),

    entryDateInput: $('entryDateInput'),
    quickTodayBtn: $('quickTodayBtn'),
    quickYesterdayBtn: $('quickYesterdayBtn'),
    openOfficerModalBtn: $('openOfficerModalBtn'),
    officerDisplayText: $('officerDisplayText'),
    kpiLines: $('kpiLines'),
    kpiRows: $('kpiRows'),
    kpiTotal: $('kpiTotal'),

    formTitle: $('formTitle'),
    cancelEditBtn: $('cancelEditBtn'),
    entryForm: $('entryForm'),
    inputLineSelect: $('inputLineSelect'),
    changeMyLinesBtn: $('changeMyLinesBtn'),
    lineChips: $('lineChips'),
    inputStyle: $('inputStyle'),
    inputColor: $('inputColor'),
    stylePredictBar: $('stylePredictBar'),
    colorPredictBar: $('colorPredictBar'),
    styleSuggestions: $('styleSuggestions'),
    colorSuggestions: $('colorSuggestions'),
    recentComboChips: $('recentComboChips'),
    inputPcs: $('inputPcs'),
    submitEntryBtn: $('submitEntryBtn'),
    duplicateConfirm: $('duplicateConfirm'),
    duplicateConfirmText: $('duplicateConfirmText'),
    mergeDuplicateBtn: $('mergeDuplicateBtn'),
    keepSeparateBtn: $('keepSeparateBtn'),
    cancelDuplicateBtn: $('cancelDuplicateBtn'),

    entriesDateLabel: $('entriesDateLabel'),
    yesterdayRepeatBar: $('yesterdayRepeatBar'),
    yesterdayRepeatText: $('yesterdayRepeatText'),
    yesterdayRepeatChips: $('yesterdayRepeatChips'),
    entriesContainer: $('entriesContainer'),
    clearDayBtn: $('clearDayBtn'),
    clearDayConfirm: $('clearDayConfirm'),
    confirmClearDayBtn: $('confirmClearDayBtn'),
    cancelClearDayBtn: $('cancelClearDayBtn'),
    generateReportBtn: $('generateReportBtn'),

    reportPreviewImg: $('reportPreviewImg'),
    reportEmptyNote: $('reportEmptyNote'),
    waCaptionPreview: $('waCaptionPreview'),
    reportLineFilter: $('reportLineFilter'),
    reportNoteInput: $('reportNoteInput'),
    refreshReportBtn: $('refreshReportBtn'),
    shareWaBtn: $('shareWaBtn'),
    downloadPngBtn: $('downloadPngBtn'),
    copyCaptionBtn: $('copyCaptionBtn'),
    copyTextTableBtn: $('copyTextTableBtn'),
    exportDayCsvBtn: $('exportDayCsvBtn'),
    waTextFallbackLink: $('waTextFallbackLink'),

    historySourceLabel: $('historySourceLabel'),
    syncNowBtn: $('syncNowBtn'),
    historyDateFilter: $('historyDateFilter'),
    historyMonthFilter: $('historyMonthFilter'),
    historyLineFilter: $('historyLineFilter'),
    historyOfficerFilter: $('historyOfficerFilter'),
    dailyFilterWrap: $('dailyFilterWrap'),
    monthlyFilterWrap: $('monthlyFilterWrap'),
    lineFilterWrap: $('lineFilterWrap'),
    historyDailyView: $('historyDailyView'),
    historyMonthlyView: $('historyMonthlyView'),
    historyLineView: $('historyLineView'),
    dailyHistoryList: $('dailyHistoryList'),
    mKpiTotal: $('mKpiTotal'),
    mKpiDays: $('mKpiDays'),
    mKpiAvg: $('mKpiAvg'),
    monthlyLineBreakdown: $('monthlyLineBreakdown'),
    monthlyStyleTableBody: $('monthlyStyleTableBody'),
    monthlyDayTableBody: $('monthlyDayTableBody'),
    downloadMonthlyPngBtn: $('downloadMonthlyPngBtn'),
    exportMonthlyCsvBtn: $('exportMonthlyCsvBtn'),
    lKpiTotal: $('lKpiTotal'),
    lKpiDays: $('lKpiDays'),
    lKpiAvg: $('lKpiAvg'),
    downloadLinePngBtn: $('downloadLinePngBtn'),
    exportLineCsvBtn: $('exportLineCsvBtn'),
    lineStyleTableBody: $('lineStyleTableBody'),
    lineEntriesTableBody: $('lineEntriesTableBody'),

    settingsForm: $('settingsForm'),
    setCompanyName: $('setCompanyName'),
    setReportTitle: $('setReportTitle'),
    setOfficerName: $('setOfficerName'),
    settingsLineGrid: $('settingsLineGrid'),
    settingsCustomLineInput: $('settingsCustomLineInput'),
    settingsAddCustomLineBtn: $('settingsAddCustomLineBtn'),
    setWaMessage: $('setWaMessage'),
    setShowTimestamp: $('setShowTimestamp'),
    setServerUrl: $('setServerUrl'),
    testServerBtn: $('testServerBtn'),
    exportJsonBtn: $('exportJsonBtn'),
    importJsonInput: $('importJsonInput'),

    officerModal: $('officerModal'),
    closeOfficerModalBtn: $('closeOfficerModalBtn'),
    officerModalForm: $('officerModalForm'),
    modalCompany: $('modalCompany'),
    modalOfficer: $('modalOfficer'),
    modalLineGrid: $('modalLineGrid'),
    modalCustomLineInput: $('modalCustomLineInput'),
    modalAddCustomLineBtn: $('modalAddCustomLineBtn'),

    reportCanvas: $('reportCanvas'),
    monthlyCanvas: $('monthlyCanvas'),
    toast: $('toast')
  };

  let toastTimer = null;
  function showToast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add('hidden');
    }, 2800);
  }

  function getServerBaseUrl() {
    const custom = (state.settings.serverUrl || '').trim().replace(/\/+$/, '');
    if (custom) return custom;
    if (window.location.protocol.startsWith('http')) {
      return window.location.origin;
    }
    return '';
  }

  async function syncWithServer({ silent = false } = {}) {
    const base = getServerBaseUrl();
    if (!base) {
      state.serverConnected = false;
      updateHeaderUI();
      if (!silent) showToast('No server URL configured. Using device storage.');
      return false;
    }

    try {
      const healthRes = await fetch(`${base}/api/health`, { method: 'GET' });
      if (!healthRes.ok) throw new Error('Health check failed');

      // Push local reports up so server always has latest device entries
      const localList = Object.values(state.reportsMap);
      if (localList.length > 0) {
        await fetch(`${base}/api/reports/bulk`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reports: localList })
        });
      }

      // Pull all saved reports from server
      const res = await fetch(`${base}/api/reports`);
      if (!res.ok) throw new Error('Fetch failed');
      const payload = await res.json();
      const map = {};
      for (const r of payload.reports || []) {
        if (r && r.id) map[r.id] = r;
      }
      state.serverReportsMap = map;
      state.serverConnected = true;
      updateHeaderUI();
      renderSuggestions();
      renderHistory();
      if (!silent) showToast('Synced with local server!');
      return true;
    } catch {
      state.serverConnected = false;
      updateHeaderUI();
      if (!silent) showToast('Local server offline — saved on device.');
      return false;
    }
  }

  async function pushSingleReportToServer(report) {
    const base = getServerBaseUrl();
    if (!base) return;
    try {
      const res = await fetch(`${base}/api/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(report)
      });
      if (res.ok) {
        state.serverConnected = true;
        state.serverReportsMap[report.id] = report;
        updateHeaderUI();
      }
    } catch {
      state.serverConnected = false;
      updateHeaderUI();
    }
  }

  async function deleteReportOnServer(reportId) {
    const base = getServerBaseUrl();
    if (!base) return;
    try {
      await fetch(`${base}/api/reports/${encodeURIComponent(reportId)}`, { method: 'DELETE' });
      delete state.serverReportsMap[reportId];
    } catch {
      // ignore if offline
    }
  }

  function getMergedReportsList() {
    const merged = { ...state.reportsMap };
    for (const [id, srv] of Object.entries(state.serverReportsMap)) {
      const local = merged[id];
      if (!local || (srv.updatedAt || '') > (local.updatedAt || '')) {
        merged[id] = srv;
      }
    }
    return Object.values(merged).filter((r) => r && Array.isArray(r.entries) && r.entries.length > 0);
  }

  function getCurrentReport() {
    const officer = state.settings.officerName.trim() || 'OFFICER';
    const id = makeReportId(state.selectedDate, officer);
    return (
      state.reportsMap[id] || {
        id,
        date: state.selectedDate,
        companyName: state.settings.companyName,
        officerName: officer,
        entries: [],
        updatedAt: new Date().toISOString()
      }
    );
  }

  function saveCurrentReport(report) {
    report.companyName = state.settings.companyName;
    report.officerName = state.settings.officerName.trim() || 'OFFICER';
    report.id = makeReportId(report.date, report.officerName);
    report.updatedAt = new Date().toISOString();

    if (report.entries.length === 0) {
      delete state.reportsMap[report.id];
      deleteReportOnServer(report.id);
    } else {
      state.reportsMap[report.id] = report;
      pushSingleReportToServer(report);
    }
    saveJson(STORAGE_KEYS.REPORTS, state.reportsMap);
  }

  function updateCatalog(style, color) {
    const s = style.trim();
    const c = color.trim();
    if (!s || !c) return;
    state.catalog.styles = [s, ...state.catalog.styles.filter((x) => x.toLowerCase() !== s.toLowerCase())].slice(0, 25);
    state.catalog.colors = [c, ...state.catalog.colors.filter((x) => x.toLowerCase() !== c.toLowerCase())].slice(0, 25);
    const comboKey = `${s}|||${c}`.toLowerCase();
    state.catalog.combos = [
      { style: s, color: c },
      ...state.catalog.combos.filter((x) => `${x.style}|||${x.color}`.toLowerCase() !== comboKey)
    ].slice(0, 10);
    saveJson(STORAGE_KEYS.CATALOG, state.catalog);
  }

  // Group entries by Line
  function groupEntriesByLine(entries) {
    const map = new Map();
    for (const entry of entries) {
      const line = normalizeLineName(entry.line);
      if (!map.has(line)) map.set(line, []);
      map.get(line).push({ ...entry, line });
    }
    const sortedLines = Array.from(map.keys()).sort(compareLines);
    let grandTotal = 0;
    const groups = sortedLines.map((line) => {
      const items = map.get(line);
      const lineTotal = items.reduce((sum, item) => sum + Number(item.pcs || 0), 0);
      grandTotal += lineTotal;
      return { line, items, lineTotal };
    });
    return { groups, grandTotal };
  }

  // Navigation
  function switchTab(tabName) {
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    const panel = $(`tab-${tabName}`);
    const navBtn = document.querySelector(`.nav-btn[data-tab="${tabName}"]`);
    if (panel) panel.classList.add('active');
    if (navBtn) navBtn.classList.add('active');

    if (tabName === 'report') {
      renderReportPreview();
    } else if (tabName === 'history') {
      renderHistory();
    } else if (tabName === 'settings') {
      populateSettingsForm();
    }
  }

  function updateHeaderUI() {
    const company = state.settings.companyName || DEFAULT_SETTINGS.companyName;
    const officer = state.settings.officerName.trim();
    els.topbarCompany.textContent = company;
    els.topbarOfficer.textContent = officer ? `Prepared by: ${officer}` : 'Tap Prepared By to set name';
    els.officerDisplayText.textContent = officer || 'Tap to set name';

    if (state.serverConnected) {
      els.storageStatusBadge.textContent = 'Local Server ON';
      els.storageStatusBadge.classList.add('server-on');
      els.historySourceLabel.textContent = 'Connected to Local Server + Device';
    } else {
      els.storageStatusBadge.textContent = 'Device Local';
      els.storageStatusBadge.classList.remove('server-on');
      els.historySourceLabel.textContent = 'Saved locally on this device';
    }
  }

  function getAllKnownLines() {
    const custom = (state.settings.customLines || []).map(normalizeLineName);
    const defaults = (state.settings.defaultLines || []).map(normalizeLineName);
    return Array.from(new Set([...STANDARD_LINES, ...custom, ...defaults].filter(Boolean))).sort(compareLines);
  }

  function renderLineSelectOptions(selectedLine) {
    const myLines = (state.settings.defaultLines || []).map(normalizeLineName).filter(Boolean);
    const allLines = getAllKnownLines();
    const otherLines = allLines.filter((l) => !myLines.includes(l));

    let html = '';
    if (myLines.length > 0) {
      html += '<optgroup label="My Saved Lines">';
      for (const l of myLines) {
        html += `<option value="${escapeHtml(l)}">${escapeHtml(l)} (Saved)</option>`;
      }
      html += '</optgroup>';
    }
    html += '<optgroup label="All Lines (1–12, C1–C3)">';
    for (const l of otherLines) {
      html += `<option value="${escapeHtml(l)}">${escapeHtml(l)}</option>`;
    }
    html += '</optgroup>';

    els.inputLineSelect.innerHTML = html;
    const target = normalizeLineName(selectedLine) || myLines[0] || allLines[0];
    if (target) {
      els.inputLineSelect.value = target;
    }
  }

  function renderLineChips() {
    const report = getCurrentReport();
    const usedLines = report.entries.map((e) => normalizeLineName(e.line));
    const merged = Array.from(new Set([...(state.settings.defaultLines || []), ...usedLines].filter(Boolean))).sort(compareLines);
    const currentLine = normalizeLineName(els.inputLineSelect.value);

    els.lineChips.innerHTML = '';
    for (const line of merged) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (currentLine === line ? ' active' : '');
      btn.textContent = line;
      btn.addEventListener('click', () => {
        els.inputLineSelect.value = line;
        renderLineChips();
        els.inputStyle.focus();
      });
      els.lineChips.appendChild(btn);
    }
  }

  function renderLinePickerGrid(container, selectedList, onUpdate) {
    const allLines = Array.from(new Set([...getAllKnownLines(), ...selectedList.map(normalizeLineName)])).sort(compareLines);
    container.innerHTML = '';
    for (const line of allLines) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = selectedList.includes(line);
      btn.className = 'line-tile' + (isSelected ? ' selected' : '');
      btn.textContent = line;
      btn.addEventListener('click', () => {
        const next = isSelected
          ? selectedList.filter((x) => x !== line)
          : [...selectedList, line].sort(compareLines);
        onUpdate(next);
      });
      container.appendChild(btn);
    }
  }

  function getSuggestionPool() {
    const styles = [];
    const colors = [];
    const styleSeen = new Set();
    const colorSeen = new Set();
    const styleToColors = new Map();
    const combos = [];
    const comboSeen = new Set();

    function addPair(rawStyle, rawColor) {
      const s = String(rawStyle || '').trim();
      const c = String(rawColor || '').trim();
      if (s && !styleSeen.has(s.toLowerCase())) {
        styleSeen.add(s.toLowerCase());
        styles.push(s);
      }
      if (c && !colorSeen.has(c.toLowerCase())) {
        colorSeen.add(c.toLowerCase());
        colors.push(c);
      }
      if (s && c) {
        const sKey = s.toLowerCase();
        if (!styleToColors.has(sKey)) styleToColors.set(sKey, []);
        const list = styleToColors.get(sKey);
        if (!list.some((x) => x.toLowerCase() === c.toLowerCase())) {
          list.push(c);
        }
        const cKey = `${sKey}|||${c.toLowerCase()}`;
        if (!comboSeen.has(cKey)) {
          comboSeen.add(cKey);
          combos.push({ style: s, color: c });
        }
      }
    }

    // Prioritize recent catalog first, then all saved daily/server reports (newest first)
    for (const combo of state.catalog.combos || []) {
      addPair(combo.style, combo.color);
    }
    for (const s of state.catalog.styles || []) addPair(s, '');
    for (const c of state.catalog.colors || []) addPair('', c);

    const allReports = getMergedReportsList().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    for (const rep of allReports) {
      for (const entry of rep.entries || []) {
        addPair(entry.style, entry.color);
      }
    }

    return { styles, colors, styleToColors, combos };
  }

  function highlightMatch(text, query) {
    if (!query) return escapeHtml(text);
    const idx = text.toLowerCase().indexOf(query.toLowerCase());
    if (idx === -1) return escapeHtml(text);
    const before = text.slice(0, idx);
    const match = text.slice(idx, idx + query.length);
    const after = text.slice(idx + query.length);
    return `${escapeHtml(before)}<strong>${escapeHtml(match)}</strong>${escapeHtml(after)}`;
  }

  function rankPredictions(query, candidates, priorityList = []) {
    const q = String(query || '').trim().toLowerCase();
    const prioritySet = new Set(priorityList.map((x) => x.toLowerCase()));
    const ordered = [...priorityList, ...candidates.filter((c) => !prioritySet.has(c.toLowerCase()))];

    if (!q) {
      return ordered.slice(0, 6).map((val) => ({
        value: val,
        isPriority: prioritySet.has(val.toLowerCase()),
        score: 0
      }));
    }

    const scored = [];
    for (const val of ordered) {
      const lower = val.toLowerCase();
      if (lower === q) continue; // already exact match
      let score = -1;
      if (lower.startsWith(q)) {
        score = 3;
      } else if (lower.split(/[\s\-_/]+/).some((w) => w.startsWith(q))) {
        score = 2;
      } else if (lower.includes(q)) {
        score = 1;
      }
      if (score > 0) {
        scored.push({
          value: val,
          isPriority: prioritySet.has(lower),
          score: score + (prioritySet.has(lower) ? 0.5 : 0)
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 8);
  }

  function setupPredictiveInput({ inputEl, menuEl, getCandidates, getPriorityList, tagLabel, onSelect }) {
    let activeIdx = -1;
    let currentItems = [];

    function hide() {
      menuEl.classList.add('hidden');
      activeIdx = -1;
    }

    function render() {
      const query = inputEl.value;
      const priority = getPriorityList ? getPriorityList() : [];
      currentItems = rankPredictions(query, getCandidates(), priority);
      activeIdx = -1;

      if (currentItems.length === 0) {
        hide();
        return;
      }

      menuEl.innerHTML = '';
      currentItems.forEach((item, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'predict-item';
        const tag = item.isPriority ? tagLabel : '';
        btn.innerHTML = `<span>${highlightMatch(item.value, query.trim())}</span>${tag ? `<span class="predict-tag">${escapeHtml(tag)}</span>` : ''}`;
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          choose(item.value);
        });
        btn.addEventListener('mouseenter', () => {
          activeIdx = idx;
          updateActive();
        });
        menuEl.appendChild(btn);
      });
      menuEl.classList.remove('hidden');
    }

    function updateActive() {
      const nodes = menuEl.querySelectorAll('.predict-item');
      nodes.forEach((n, i) => n.classList.toggle('active', i === activeIdx));
    }

    function choose(val) {
      inputEl.value = val;
      hide();
      if (onSelect) onSelect(val);
    }

    inputEl.addEventListener('focus', render);
    inputEl.addEventListener('input', render);
    inputEl.addEventListener('blur', () => setTimeout(hide, 120));
    inputEl.addEventListener('keydown', (e) => {
      if (menuEl.classList.contains('hidden') || currentItems.length === 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        activeIdx = (activeIdx + 1) % currentItems.length;
        updateActive();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activeIdx = (activeIdx - 1 + currentItems.length) % currentItems.length;
        updateActive();
      } else if (e.key === 'Enter' && activeIdx >= 0 && currentItems[activeIdx]) {
        e.preventDefault();
        choose(currentItems[activeIdx].value);
      } else if (e.key === 'Escape') {
        hide();
      }
    });
  }

  function renderSuggestions() {
    const pool = getSuggestionPool();
    els.styleSuggestions.innerHTML = pool.styles
      .map((s) => `<option value="${escapeHtml(s)}"></option>`)
      .join('');
    els.colorSuggestions.innerHTML = pool.colors
      .map((c) => `<option value="${escapeHtml(c)}"></option>`)
      .join('');

    els.recentComboChips.innerHTML = '';
    if (pool.combos.length === 0) {
      const hint = document.createElement('span');
      hint.style.fontSize = '12px';
      hint.style.color = '#64748b';
      hint.textContent = 'Saved styles & colors from yesterday or today will suggest automatically as you type.';
      els.recentComboChips.appendChild(hint);
      return;
    }

    for (const combo of pool.combos.slice(0, 6)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip subtle';
      btn.textContent = `${combo.style} · ${combo.color}`;
      btn.addEventListener('click', () => {
        els.inputStyle.value = combo.style;
        els.inputColor.value = combo.color;
        els.inputPcs.focus();
      });
      els.recentComboChips.appendChild(btn);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderEntriesList() {
    const report = getCurrentReport();
    const { groups, grandTotal } = groupEntriesByLine(report.entries);

    els.entriesDateLabel.textContent = `Date: ${formatDisplayDate(report.date)} | Prepared by: ${report.officerName}`;
    els.kpiLines.textContent = String(groups.length);
    els.kpiRows.textContent = String(report.entries.length);
    els.kpiTotal.textContent = formatNumber(grandTotal);

    els.clearDayBtn.classList.toggle('hidden', report.entries.length === 0);
    els.clearDayConfirm.classList.add('hidden');
    els.entriesContainer.innerHTML = '';
    renderYesterdayRepeatBar(report);

    if (report.entries.length === 0) {
      els.entriesContainer.innerHTML = `
        <div class="empty-state">
          No input entries for ${formatDisplayDate(report.date)} yet.<br/>
          Use the form above to add Line, Style, Color &amp; Input (pcs).
        </div>`;
      return;
    }

    for (const group of groups) {
      const box = document.createElement('div');
      box.className = 'line-group';

      const head = document.createElement('div');
      head.className = 'line-group-head';
      head.innerHTML = `<span>${escapeHtml(group.line)}</span><span>Total: ${formatNumber(group.lineTotal)} pcs</span>`;
      box.appendChild(head);

      for (const item of group.items) {
        const row = document.createElement('div');
        row.className = 'entry-item';
        row.innerHTML = `
          <div class="entry-meta">
            <div class="entry-style">${escapeHtml(item.style)}</div>
            <div class="entry-color">Color: ${escapeHtml(item.color)}</div>
          </div>
          <div class="entry-right">
            <span class="entry-pcs">${formatNumber(item.pcs)}</span>
            <button type="button" class="mini-action add" title="Add more pcs" aria-label="Add pcs">+</button>
            <button type="button" class="mini-action edit" title="Edit" aria-label="Edit">&#9998;</button>
            <button type="button" class="mini-action del" title="Delete" aria-label="Delete">&#10005;</button>
          </div>
        `;

        row.querySelector('.add').addEventListener('click', () => {
          state.activeAddPcsId = state.activeAddPcsId === item.id ? null : item.id;
          renderEntriesList();
        });
        row.querySelector('.edit').addEventListener('click', () => startEditEntry(item));
        row.querySelector('.del').addEventListener('click', () => deleteEntry(item.id));
        box.appendChild(row);

        if (state.activeAddPcsId === item.id) {
          const addBar = document.createElement('div');
          addBar.className = 'inline-add-pcs';
          addBar.innerHTML = `
            <span style="font-size:12px; font-weight:700; color:#1e3a8a;">Add pcs:</span>
            <input type="number" min="1" step="1" inputmode="numeric" placeholder="+ e.g. 200" />
            <button type="button" class="btn btn-primary btn-sm">Add</button>
            <button type="button" class="btn btn-outline btn-sm">Cancel</button>
          `;
          const numInput = addBar.querySelector('input');
          const [okBtn, cancelBtn] = addBar.querySelectorAll('button');
          okBtn.addEventListener('click', () => {
            const delta = Number(numInput.value);
            if (!Number.isFinite(delta) || delta <= 0) {
              showToast('Enter valid pcs to add.');
              return;
            }
            const rep = getCurrentReport();
            rep.entries = rep.entries.map((e) =>
              e.id === item.id ? { ...e, pcs: Number(e.pcs) + delta } : e
            );
            state.activeAddPcsId = null;
            saveCurrentReport(rep);
            renderEntriesList();
            showToast(`Added +${formatNumber(delta)} pcs!`);
          });
          cancelBtn.addEventListener('click', () => {
            state.activeAddPcsId = null;
            renderEntriesList();
          });
          box.appendChild(addBar);
          setTimeout(() => numInput.focus(), 20);
        }
      }

      els.entriesContainer.appendChild(box);
    }
  }

  function renderYesterdayRepeatBar(currentReport) {
    if (currentReport.entries.length > 0) {
      els.yesterdayRepeatBar.classList.add('hidden');
      return;
    }
    const all = getMergedReportsList()
      .filter((r) => r.date < currentReport.date && r.entries && r.entries.length > 0)
      .sort((a, b) => b.date.localeCompare(a.date));
    const officerMatch = all.find((r) => r.officerName === currentReport.officerName) || all[0];

    if (!officerMatch) {
      els.yesterdayRepeatBar.classList.add('hidden');
      return;
    }

    els.yesterdayRepeatText.textContent = `Running styles from ${formatDisplayDate(officerMatch.date)} (tap to fill):`;
    els.yesterdayRepeatChips.innerHTML = '';
    for (const item of officerMatch.entries.slice(0, 8)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip subtle';
      const line = normalizeLineName(item.line);
      btn.textContent = `${line} · ${item.style} · ${item.color}`;
      btn.addEventListener('click', () => {
        renderLineSelectOptions(line);
        renderLineChips();
        els.inputStyle.value = item.style;
        els.inputColor.value = item.color;
        els.inputPcs.value = '';
        els.inputPcs.focus();
      });
      els.yesterdayRepeatChips.appendChild(btn);
    }
    els.yesterdayRepeatBar.classList.remove('hidden');
  }

  function startEditEntry(item) {
    state.editingEntryId = item.id;
    state.activeAddPcsId = null;
    els.formTitle.textContent = 'Edit Entry';
    els.submitEntryBtn.textContent = 'Update Entry';
    els.cancelEditBtn.classList.remove('hidden');
    renderLineSelectOptions(item.line);
    els.inputStyle.value = item.style;
    els.inputColor.value = item.color;
    els.inputPcs.value = item.pcs;
    renderLineChips();
    els.inputPcs.focus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function resetEntryForm(keepLine = true) {
    const prevLine = els.inputLineSelect.value;
    state.editingEntryId = null;
    state.pendingDuplicate = null;
    els.duplicateConfirm.classList.add('hidden');
    els.formTitle.textContent = 'Add Line Input';
    els.submitEntryBtn.textContent = '+ Add Input';
    els.cancelEditBtn.classList.add('hidden');
    els.entryForm.reset();
    const targetLine = keepLine && prevLine ? prevLine : (state.settings.defaultLines && state.settings.defaultLines[0]);
    renderLineSelectOptions(targetLine);
    renderLineChips();
  }

  function deleteEntry(entryId) {
    const report = getCurrentReport();
    report.entries = report.entries.filter((e) => e.id !== entryId);
    saveCurrentReport(report);
    if (state.editingEntryId === entryId) resetEntryForm();
    renderEntriesList();
    renderLineChips();
    showToast('Entry removed');
  }

  // Canvas helper for wrapped text
  // Long names without spaces (e.g. SS27-T3-M3-TSH70/0831) are now broken at - / _
  // or by character so they never overflow into the next column.
  function wrapText(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    const fits = (s) => ctx.measureText(s).width <= maxWidth;

    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (fits(test)) {
        current = test;
        continue;
      }
      if (current) {
        lines.push(current);
        current = '';
      }
      if (fits(word)) {
        current = word;
        continue;
      }
      // Word is too long for the column: break at - / _ first, then by character
      const parts = word.match(/[^-/_]+[-/_]*|[-/_]+/g) || [word];
      for (const part of parts) {
        const t = current + part;
        if (fits(t)) {
          current = t;
          continue;
        }
        if (current) {
          lines.push(current);
          current = '';
        }
        if (fits(part)) {
          current = part;
          continue;
        }
        for (const ch of part) {
          if (fits(current + ch)) {
            current += ch;
          } else {
            if (current) lines.push(current);
            current = ch;
          }
        }
      }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [''];
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function renderReportCanvas(report) {
    if ((state.settings.reportTheme || 'modern') === 'classic') {
      return renderClassicReportCanvas(report);
    }
    return renderModernReportCanvas(report);
  }

  // Modern Executive Card Report PNG
  function renderModernReportCanvas(report) {
    const canvas = els.reportCanvas;
    const ctx = canvas.getContext('2d');
    const scale = 2;
    const width = 680;
    const outerPad = 18;
    const cardX = outerPad;
    const cardY = outerPad;
    const cardW = width - outerPad * 2;
    const innerPad = 20;
    const tableW = cardW - innerPad * 2;
    const colWidths = [84, 196, 196, 128]; // sum = 604 (wider Style column)

    const { groups, grandTotal } = groupEntriesByLine(report.entries);
    const fontFamily = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

    const rows = [];
    for (const g of groups) {
      g.items.forEach((item, idx) => {
        // Measure with the same font that is used while drawing each column
        ctx.font = `700 13.5px ${fontFamily}`;
        const lineWrapped = wrapText(ctx, item.line, colWidths[0] - 18);
        ctx.font = `600 14px ${fontFamily}`;
        const styleWrapped = wrapText(ctx, item.style, colWidths[1] - 18);
        ctx.font = `500 14px ${fontFamily}`;
        const colorWrapped = wrapText(ctx, item.color, colWidths[2] - 18);
        const maxLines = Math.max(lineWrapped.length, styleWrapped.length, colorWrapped.length);
        const rowH = Math.max(40, maxLines * 20 + 18);
        rows.push({
          type: 'data',
          zebra: idx % 2 === 1,
          height: rowH,
          cols: [lineWrapped, styleWrapped, colorWrapped, [formatNumber(item.pcs)]]
        });
      });
      rows.push({
        type: 'subtotal',
        height: 38,
        label: `${g.line} Total`,
        total: formatNumber(g.lineTotal)
      });
    }

    const bannerH = 92;
    const kpiGap = 10;
    const kpiH = 58;
    const theadH = 40;
    const grandTotalH = 46;
    const rowsH = rows.reduce((s, r) => s + r.height, 0);
    const tableH = theadH + rowsH + grandTotalH;

    const noteText = (els.reportNoteInput && els.reportNoteInput.value.trim()) || '';
    const timeText = state.settings.showTimestamp
      ? `Generated: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : '';
    const footerLines = [noteText ? `Note: ${noteText}` : '', timeText].filter(Boolean);
    const footerH = footerLines.length > 0 ? 30 : 12;

    const cardH = bannerH + 16 + kpiH + 16 + tableH + footerH + 10;
    const totalH = cardH + outerPad * 2;

    canvas.width = width * scale;
    canvas.height = totalH * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // Outer soft slate canvas
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, width, totalH);

    // Main white rounded card
    ctx.save();
    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.clip();

    // Top Navy-to-Blue Gradient Banner
    const grad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + bannerH);
    grad.addColorStop(0, '#0f2342');
    grad.addColorStop(0.65, '#1b365d');
    grad.addColorStop(1, '#2563eb');
    ctx.fillStyle = grad;
    ctx.fillRect(cardX, cardY, cardW, bannerH);

    const companyTitle = report.companyName || state.settings.companyName;
    const reportSub = state.settings.reportTitle || 'Daily Input Report';
    let textStartX = cardX + innerPad;
    if (state.logoImg && state.logoImg.complete && state.logoImg.naturalWidth > 0) {
      const logoSize = 54;
      const lx = cardX + innerPad;
      const ly = cardY + 19;
      ctx.save();
      drawRoundedRect(ctx, lx, ly, logoSize, logoSize, 12);
      ctx.clip();
      const iw = state.logoImg.naturalWidth;
      const ih = state.logoImg.naturalHeight;
      const crop = iw * 0.165;
      ctx.drawImage(state.logoImg, crop, crop, iw - crop * 2, ih - crop * 2, lx, ly, logoSize, logoSize);
      ctx.restore();
      textStartX += logoSize + 14;
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 22px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(`${companyTitle} – ${reportSub}`, textStartX, cardY + 18, cardX + cardW - innerPad - textStartX);

    // Meta pill badges inside banner
    const officerLabel = (report.officerName || state.settings.officerName || 'OFFICER').toUpperCase();
    const datePill = `Date: ${formatDisplayDate(report.date)}`;
    const prepPill = `Prepared by: ${officerLabel}`;

    ctx.font = `600 12.5px ${fontFamily}`;
    const pillY = cardY + 52;
    const pillH = 26;
    const w1 = ctx.measureText(datePill).width + 22;
    const w2 = ctx.measureText(prepPill).width + 22;

    drawRoundedRect(ctx, textStartX, pillY, w1, pillH, 13);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(datePill, textStartX + 11, pillY + pillH / 2);

    drawRoundedRect(ctx, textStartX + w1 + 8, pillY, w2, pillH, 13);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillText(prepPill, textStartX + w1 + 19, pillY + pillH / 2);

    // Executive KPI Strip
    const kpiY = cardY + bannerH + 16;
    const kpiW = (tableW - kpiGap * 2) / 3;
    const kpis = [
      { label: 'ACTIVE LINES', val: String(groups.length), bg: '#f8fafc', border: '#e2e8f0', valColor: '#1b365d', lblColor: '#64748b' },
      { label: 'TOTAL ENTRIES', val: String(report.entries.length), bg: '#f8fafc', border: '#e2e8f0', valColor: '#1b365d', lblColor: '#64748b' },
      { label: 'GRAND TOTAL (PCS)', val: formatNumber(grandTotal), bg: '#ecfdf5', border: '#86efac', valColor: '#15803d', lblColor: '#166534' }
    ];

    kpis.forEach((k, idx) => {
      const kx = cardX + innerPad + idx * (kpiW + kpiGap);
      drawRoundedRect(ctx, kx, kpiY, kpiW, kpiH, 10);
      ctx.fillStyle = k.bg;
      ctx.fill();
      ctx.strokeStyle = k.border;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = k.lblColor;
      ctx.font = `700 10.5px ${fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(k.label, kx + kpiW / 2, kpiY + 10);

      ctx.fillStyle = k.valColor;
      ctx.font = `800 20px ${fontFamily}`;
      ctx.fillText(k.val, kx + kpiW / 2, kpiY + 27);
    });

    // Modern Table Container
    const tableX = cardX + innerPad;
    const tableY = kpiY + kpiH + 16;

    ctx.save();
    drawRoundedRect(ctx, tableX, tableY, tableW, tableH, 10);
    ctx.clip();

    // Table Header
    ctx.fillStyle = '#1b365d';
    ctx.fillRect(tableX, tableY, tableW, theadH);

    const headers = ['Line', 'Style', 'Color', 'Input (pcs)'];
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 13.5px ${fontFamily}`;
    ctx.textBaseline = 'middle';
    let hx = tableX;
    headers.forEach((title, idx) => {
      if (idx === 3) {
        ctx.textAlign = 'right';
        ctx.fillText(title, hx + colWidths[idx] - 12, tableY + theadH / 2);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(title, hx + 12, tableY + theadH / 2);
      }
      hx += colWidths[idx];
    });

    let ry = tableY + theadH;
    for (const r of rows) {
      if (r.type === 'data') {
        ctx.fillStyle = r.zebra ? '#f8fafc' : '#ffffff';
        ctx.fillRect(tableX, ry, tableW, r.height);

        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tableX, ry);
        ctx.lineTo(tableX + tableW, ry);
        ctx.stroke();

        ctx.fillStyle = '#1e293b';
        ctx.textBaseline = 'middle';
        let cellX = tableX;
        r.cols.forEach((lines, idx) => {
          const lineH = 20;
          const startY = ry + (r.height - (lines.length - 1) * lineH) / 2;
          lines.forEach((txt, li) => {
            if (idx === 0) {
              ctx.font = `700 13.5px ${fontFamily}`;
              ctx.fillStyle = '#1b365d';
              ctx.textAlign = 'left';
              ctx.fillText(txt, cellX + 12, startY + li * lineH);
            } else if (idx === 3) {
              ctx.font = `700 14.5px ${fontFamily}`;
              ctx.fillStyle = '#0f172a';
              ctx.textAlign = 'right';
              ctx.fillText(txt, cellX + colWidths[idx] - 12, startY + li * lineH);
            } else {
              ctx.font = idx === 1 ? `600 14px ${fontFamily}` : `500 14px ${fontFamily}`;
              ctx.fillStyle = '#334155';
              ctx.textAlign = 'left';
              ctx.fillText(txt, cellX + 12, startY + li * lineH);
            }
          });
          cellX += colWidths[idx];
        });
      } else {
        ctx.fillStyle = '#eff6ff';
        ctx.fillRect(tableX, ry, tableW, r.height);

        ctx.strokeStyle = '#bfdbfe';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tableX, ry);
        ctx.lineTo(tableX + tableW, ry);
        ctx.stroke();

        ctx.fillStyle = '#1e3a8a';
        ctx.font = `700 13.5px ${fontFamily}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(r.label, tableX + colWidths[0] + colWidths[1] + 12, ry + r.height / 2);
        ctx.textAlign = 'right';
        ctx.fillText(r.total, tableX + tableW - 12, ry + r.height / 2);
      }
      ry += r.height;
    }

    // Dark Navy Grand Total Footer Row
    ctx.fillStyle = '#0f2342';
    ctx.fillRect(tableX, ry, tableW, grandTotalH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 15px ${fontFamily}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('GRAND TOTAL', tableX + 14, ry + grandTotalH / 2);
    ctx.textAlign = 'right';
    ctx.fillText(`${formatNumber(grandTotal)} pcs`, tableX + tableW - 14, ry + grandTotalH / 2);

    ctx.restore(); // end table clip

    // Table outer border
    drawRoundedRect(ctx, tableX, tableY, tableW, tableH, 10);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    if (footerLines.length > 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = `500 12px ${fontFamily}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillText(footerLines.join('   |   '), tableX, tableY + tableH + 10, tableW);
    }

    ctx.restore(); // end card clip

    drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 16);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.stroke();

    return canvas;
  }

  // Classic Table Report PNG matching user's original WhatsApp screenshot
  function renderClassicReportCanvas(report) {
    const canvas = els.reportCanvas;
    const ctx = canvas.getContext('2d');
    const scale = 2; // crisp retina output
    const width = 660;
    const padX = 24;
    const padTop = 26;
    const padBottom = 26;
    const tableWidth = width - padX * 2;
    const colWidths = [90, 200, 194, 128]; // sum = 612 (wider Style column)

    const { groups, grandTotal } = groupEntriesByLine(report.entries);

    // Pre-calculate rows & heights
    const fontFamily = '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    // Measure with the same font that is used while drawing the cells
    ctx.font = `500 14.5px ${fontFamily}`;

    const rows = [];
    for (const g of groups) {
      for (const item of g.items) {
        const lineWrapped = wrapText(ctx, item.line, colWidths[0] - 20);
        const styleWrapped = wrapText(ctx, item.style, colWidths[1] - 20);
        const colorWrapped = wrapText(ctx, item.color, colWidths[2] - 20);
        const maxLines = Math.max(lineWrapped.length, styleWrapped.length, colorWrapped.length);
        const rowH = Math.max(40, maxLines * 20 + 18);
        rows.push({
          type: 'data',
          height: rowH,
          cols: [lineWrapped, styleWrapped, colorWrapped, [formatNumber(item.pcs)]]
        });
      }
      rows.push({
        type: 'subtotal',
        height: 40,
        label: `${g.line} total`,
        total: formatNumber(g.lineTotal)
      });
    }

    rows.push({
      type: 'grandtotal',
      height: 44,
      label: 'GRAND TOTAL',
      total: formatNumber(grandTotal)
    });

    const headerHeight = 62;
    const theadHeight = 42;
    const tableHeight = theadHeight + rows.reduce((s, r) => s + r.height, 0);
    const noteText = (els.reportNoteInput && els.reportNoteInput.value.trim()) || '';
    const timeText = state.settings.showTimestamp
      ? `Generated: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      : '';
    const footerLines = [noteText ? `Note: ${noteText}` : '', timeText].filter(Boolean);
    const footerHeight = footerLines.length > 0 ? 28 : 0;
    const totalHeight = padTop + headerHeight + tableHeight + footerHeight + padBottom;

    canvas.width = width * scale;
    canvas.height = totalHeight * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    // Background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, totalHeight);

    // Company & Report Title
    const companyTitle = `${report.companyName || state.settings.companyName} – ${state.settings.reportTitle || 'Daily Input Report'}`;
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 21px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(companyTitle, padX, padTop, tableWidth);

    // Meta line
    const officerLabel = (report.officerName || state.settings.officerName || 'OFFICER').toUpperCase();
    const metaText = `Date: ${formatDisplayDate(report.date)}   |   Prepared by: ${officerLabel}`;
    ctx.fillStyle = '#475569';
    ctx.font = `500 13.5px ${fontFamily}`;
    ctx.fillText(metaText, padX, padTop + 31, tableWidth);

    // Table Header
    let y = padTop + headerHeight;
    ctx.fillStyle = '#1b365d';
    ctx.fillRect(padX, y, tableWidth, theadHeight);

    const headers = ['Line', 'Style', 'Color', 'Input (pcs)'];
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 14.5px ${fontFamily}`;
    ctx.textBaseline = 'middle';

    let x = padX;
    headers.forEach((title, idx) => {
      if (idx === 3) {
        ctx.textAlign = 'right';
        ctx.fillText(title, x + colWidths[idx] - 12, y + theadHeight / 2);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(title, x + 12, y + theadHeight / 2);
      }
      x += colWidths[idx];
    });

    y += theadHeight;

    // Table Rows
    for (const r of rows) {
      if (r.type === 'data') {
        ctx.fillStyle = '#ffffff';
      } else if (r.type === 'subtotal') {
        ctx.fillStyle = '#eef2f6';
      } else {
        ctx.fillStyle = '#e2e8f0';
      }
      ctx.fillRect(padX, y, tableWidth, r.height);

      // Cell borders
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + tableWidth, y);
      ctx.stroke();

      let cx = padX;
      for (let i = 0; i < colWidths.length; i++) {
        if (i > 0) {
          ctx.beginPath();
          ctx.moveTo(cx, y);
          ctx.lineTo(cx, y + r.height);
          ctx.stroke();
        }
        cx += colWidths[i];
      }

      if (r.type === 'data') {
        ctx.fillStyle = '#1e293b';
        ctx.font = `500 14.5px ${fontFamily}`;
        ctx.textBaseline = 'middle';
        let cellX = padX;
        r.cols.forEach((lines, idx) => {
          const lineH = 20;
          const startY = y + (r.height - (lines.length - 1) * lineH) / 2;
          lines.forEach((txt, li) => {
            if (idx === 3) {
              ctx.textAlign = 'right';
              ctx.fillText(txt, cellX + colWidths[idx] - 12, startY + li * lineH);
            } else {
              ctx.textAlign = 'left';
              ctx.fillText(txt, cellX + 12, startY + li * lineH);
            }
          });
          cellX += colWidths[idx];
        });
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.font = `700 14.5px ${fontFamily}`;
        ctx.textBaseline = 'middle';
        const labelX = padX + colWidths[0] + colWidths[1] + 12;
        ctx.textAlign = 'left';
        ctx.fillText(r.label, labelX, y + r.height / 2);

        ctx.textAlign = 'right';
        ctx.fillText(r.total, padX + tableWidth - 12, y + r.height / 2);
      }

      y += r.height;
    }

    // Outer Table Border
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(padX, padTop + headerHeight, tableWidth, tableHeight);

    if (footerLines.length > 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = `500 12px ${fontFamily}`;
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillText(footerLines.join('   |   '), padX, padTop + headerHeight + tableHeight + 10, tableWidth);
    }

    return canvas;
  }

  function populateReportLineFilter(baseReport) {
    const prev = els.reportLineFilter.value || 'ALL';
    const lines = Array.from(
      new Set((baseReport.entries || []).map((e) => normalizeLineName(e.line)).filter(Boolean))
    ).sort(compareLines);
    els.reportLineFilter.innerHTML = '<option value="ALL">All Lines (Combined Report)</option>';
    for (const line of lines) {
      const opt = document.createElement('option');
      opt.value = line;
      opt.textContent = `${line} Only`;
      els.reportLineFilter.appendChild(opt);
    }
    if (lines.includes(prev)) {
      els.reportLineFilter.value = prev;
    } else {
      els.reportLineFilter.value = 'ALL';
    }
  }

  function getScopedReportForPreview() {
    const base = state.viewingReportOverride || getCurrentReport();
    const selectedLine = els.reportLineFilter.value || 'ALL';
    if (selectedLine === 'ALL') return base;
    return {
      ...base,
      scopedLine: selectedLine,
      entries: (base.entries || []).filter((e) => normalizeLineName(e.line) === selectedLine)
    };
  }

  function renderReportPreview() {
    const baseReport = state.viewingReportOverride || getCurrentReport();
    populateReportLineFilter(baseReport);
    const report = getScopedReportForPreview();
    const waMsg = state.settings.waMessage || DEFAULT_SETTINGS.waMessage;
    els.waCaptionPreview.textContent = waMsg;
    els.waTextFallbackLink.href = `https://wa.me/?text=${encodeURIComponent(waMsg)}`;

    if (!report.entries || report.entries.length === 0) {
      els.reportPreviewImg.classList.add('hidden');
      els.reportEmptyNote.classList.remove('hidden');
      state.lastGeneratedPngBlob = null;
      return;
    }

    els.reportPreviewImg.classList.remove('hidden');
    els.reportEmptyNote.classList.add('hidden');

    const canvas = renderReportCanvas(report);
    canvas.toBlob((blob) => {
      if (!blob) return;
      state.lastGeneratedPngBlob = blob;
      if (state.lastGeneratedPngUrl) URL.revokeObjectURL(state.lastGeneratedPngUrl);
      state.lastGeneratedPngUrl = URL.createObjectURL(blob);
      els.reportPreviewImg.src = state.lastGeneratedPngUrl;
    }, 'image/png');
  }

  async function copyTextToClipboard(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function getReportFilename(report) {
    const dateStr = formatDisplayDate(report.date);
    const who = (report.officerName || 'OFFICER').replace(/[^a-zA-Z0-9]+/g, '_');
    const lineTag = report.scopedLine ? `-${report.scopedLine.replace(/[^a-zA-Z0-9]+/g, '_')}` : '';
    return `DSF-Input-${dateStr}${lineTag}-${who}.png`;
  }

  async function shareReportToWhatsApp() {
    const report = getScopedReportForPreview();
    if (!report.entries || report.entries.length === 0) {
      showToast('Add entries first before sharing.');
      return;
    }

    const waMsg = state.settings.waMessage || DEFAULT_SETTINGS.waMessage;
    await copyTextToClipboard(waMsg);

    const canvas = renderReportCanvas(report);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return;

    const filename = getReportFilename(report);

    // 1. Native Android APK (Capacitor Share + Filesystem)
    const cap = window.Capacitor;
    if (cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.Filesystem && cap.Plugins.Share) {
      try {
        const base64Data = canvas.toDataURL('image/png').split(',')[1];
        await cap.Plugins.Filesystem.writeFile({
          path: filename,
          data: base64Data,
          directory: 'CACHE'
        });
        const uriResult = await cap.Plugins.Filesystem.getUri({
          directory: 'CACHE',
          path: filename
        });
        await cap.Plugins.Share.share({
          title: `${report.companyName} – ${formatDisplayDate(report.date)}`,
          text: waMsg,
          files: [uriResult.uri],
          dialogTitle: 'Share Report to WhatsApp'
        });
        showToast('Shared! Message also copied to clipboard.');
        return;
      } catch (err) {
        if (err && /cancel/i.test(String(err.message || err))) return;
      }
    }

    // 2. Mobile Browser / PWA over HTTPS or localhost (Web Share API)
    const file = new File([blob], filename, { type: 'image/png' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          text: waMsg
        });
        showToast('Shared! Message also copied to clipboard.');
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }

    downloadBlob(blob, filename);
    showToast('PNG downloaded & WhatsApp message copied! (Use HTTPS/APK for 1-tap share)');
  }

  function downloadCurrentReportPng() {
    const report = getScopedReportForPreview();
    if (!report.entries || report.entries.length === 0) {
      showToast('No entries to download.');
      return;
    }
    const canvas = renderReportCanvas(report);
    canvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(blob, getReportFilename(report));
      showToast('Report PNG downloaded!');
    }, 'image/png');
  }

  function exportReportCsv(report) {
    if (!report.entries || report.entries.length === 0) {
      showToast('No entries to export.');
      return;
    }
    const { groups } = groupEntriesByLine(report.entries);
    const lines = [['Date', 'Prepared By', 'Line', 'Style', 'Color', 'Input (pcs)'].join(',')];
    for (const g of groups) {
      for (const item of g.items) {
        lines.push([
          formatDisplayDate(report.date),
          csvEscape(report.officerName),
          csvEscape(item.line),
          csvEscape(item.style),
          csvEscape(item.color),
          item.pcs
        ].join(','));
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `DSF-Input-${formatDisplayDate(report.date)}.csv`);
    showToast('CSV exported for ERP!');
  }

  function csvEscape(val) {
    const s = String(val ?? '');
    if (/[",\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  // HISTORY (DAILY & MONTHLY)
  function populateOfficerFilter(allReports) {
    const currentVal = els.historyOfficerFilter.value || 'ALL';
    const officers = Array.from(
      new Set(allReports.map((r) => (r.officerName || '').trim()).filter(Boolean))
    ).sort();

    els.historyOfficerFilter.innerHTML = '<option value="ALL">All Officers</option>';
    for (const off of officers) {
      const opt = document.createElement('option');
      opt.value = off;
      opt.textContent = off;
      els.historyOfficerFilter.appendChild(opt);
    }
    if (officers.includes(currentVal)) {
      els.historyOfficerFilter.value = currentVal;
    }
  }

  function getFilteredMonthlyReports() {
    const month = els.historyMonthFilter.value || getCurrentMonthISO();
    const officerFilter = els.historyOfficerFilter.value || 'ALL';
    return getMergedReportsList()
      .filter((r) => String(r.date || '').startsWith(month))
      .filter((r) => officerFilter === 'ALL' || r.officerName === officerFilter)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  function populateHistoryLineFilter(allReports) {
    const currentVal = els.historyLineFilter.value;
    const reportLines = [];
    for (const r of allReports) {
      for (const e of r.entries || []) {
        reportLines.push(normalizeLineName(e.line));
      }
    }
    const lines = Array.from(new Set([...getAllKnownLines(), ...reportLines].filter(Boolean))).sort(compareLines);
    els.historyLineFilter.innerHTML = '';
    for (const l of lines) {
      const opt = document.createElement('option');
      opt.value = l;
      opt.textContent = l;
      els.historyLineFilter.appendChild(opt);
    }
    if (lines.includes(currentVal)) {
      els.historyLineFilter.value = currentVal;
    } else if (state.settings.defaultLines && lines.includes(state.settings.defaultLines[0])) {
      els.historyLineFilter.value = state.settings.defaultLines[0];
    } else if (lines[0]) {
      els.historyLineFilter.value = lines[0];
    }
  }

  function getFilteredLineEntries() {
    const selectedLine = els.historyLineFilter.value;
    const month = els.historyMonthFilter.value || getCurrentMonthISO();
    const officerFilter = els.historyOfficerFilter.value || 'ALL';
    const reports = getMergedReportsList()
      .filter((r) => !month || String(r.date || '').startsWith(month))
      .filter((r) => officerFilter === 'ALL' || r.officerName === officerFilter)
      .sort((a, b) => a.date.localeCompare(b.date));

    const items = [];
    for (const rep of reports) {
      for (const e of rep.entries || []) {
        if (normalizeLineName(e.line) === selectedLine) {
          items.push({
            date: rep.date,
            officerName: rep.officerName,
            line: selectedLine,
            style: e.style,
            color: e.color,
            pcs: Number(e.pcs || 0)
          });
        }
      }
    }
    return { selectedLine, month, officerFilter, items };
  }

  function renderHistory() {
    const allReports = getMergedReportsList().sort((a, b) => b.date.localeCompare(a.date));
    populateOfficerFilter(allReports);
    populateHistoryLineFilter(allReports);

    const officerFilter = els.historyOfficerFilter.value || 'ALL';

    if (state.historyView === 'daily') {
      els.dailyFilterWrap.classList.remove('hidden');
      els.monthlyFilterWrap.classList.add('hidden');
      els.lineFilterWrap.classList.add('hidden');
      els.historyDailyView.classList.remove('hidden');
      els.historyMonthlyView.classList.add('hidden');
      els.historyLineView.classList.add('hidden');

      const dateFilter = els.historyDateFilter.value;
      const filtered = allReports.filter((r) => {
        if (dateFilter && r.date !== dateFilter) return false;
        if (officerFilter !== 'ALL' && r.officerName !== officerFilter) return false;
        return true;
      });

      els.dailyHistoryList.innerHTML = '';
      if (filtered.length === 0) {
        els.dailyHistoryList.innerHTML = '<div class="empty-state">No saved daily records found for this filter.</div>';
        return;
      }

      for (const rep of filtered) {
        const { groups, grandTotal } = groupEntriesByLine(rep.entries);
        const card = document.createElement('div');
        card.className = 'history-card';
        card.innerHTML = `
          <div>
            <div style="font-weight:700; color:#1b365d;">${formatDisplayDate(rep.date)} · ${escapeHtml(rep.officerName)}</div>
            <div style="font-size:12px; color:#64748b; margin-top:2px;">
              ${groups.length} Line(s) · ${rep.entries.length} Entry(s) · <strong>${formatNumber(grandTotal)} pcs</strong>
            </div>
          </div>
          <div style="display:flex; gap:6px; flex-shrink:0;">
            <button type="button" class="btn btn-outline btn-sm edit-day-btn">Edit</button>
            <button type="button" class="btn btn-primary btn-sm view-png-btn">PNG</button>
          </div>
        `;

        card.querySelector('.edit-day-btn').addEventListener('click', () => {
          state.selectedDate = rep.date;
          els.entryDateInput.value = rep.date;
          if (!state.reportsMap[rep.id]) {
            state.reportsMap[rep.id] = JSON.parse(JSON.stringify(rep));
            saveJson(STORAGE_KEYS.REPORTS, state.reportsMap);
          }
          if (rep.officerName && rep.officerName !== state.settings.officerName) {
            state.settings.officerName = rep.officerName;
            saveJson(STORAGE_KEYS.SETTINGS, state.settings);
            updateHeaderUI();
          }
          state.viewingReportOverride = null;
          renderEntriesList();
          renderLineChips();
          switchTab('input');
          showToast(`Loaded ${formatDisplayDate(rep.date)}`);
        });

        card.querySelector('.view-png-btn').addEventListener('click', () => {
          state.viewingReportOverride = rep;
          switchTab('report');
        });

        els.dailyHistoryList.appendChild(card);
      }
    } else if (state.historyView === 'monthly') {
      els.dailyFilterWrap.classList.add('hidden');
      els.monthlyFilterWrap.classList.remove('hidden');
      els.lineFilterWrap.classList.add('hidden');
      els.historyDailyView.classList.add('hidden');
      els.historyMonthlyView.classList.remove('hidden');
      els.historyLineView.classList.add('hidden');

      const monthlyReports = getFilteredMonthlyReports();
      const totalPcs = monthlyReports.reduce(
        (sum, r) => sum + r.entries.reduce((s, e) => s + Number(e.pcs || 0), 0),
        0
      );
      const uniqueDays = new Set(monthlyReports.map((r) => r.date)).size;
      const avg = uniqueDays > 0 ? Math.round(totalPcs / uniqueDays) : 0;

      els.mKpiTotal.textContent = formatNumber(totalPcs);
      els.mKpiDays.textContent = String(uniqueDays);
      els.mKpiAvg.textContent = formatNumber(avg);

      // Line-wise aggregate
      const lineTotals = new Map();
      const styleTotals = new Map();
      for (const rep of monthlyReports) {
        for (const e of rep.entries) {
          const line = normalizeLineName(e.line);
          lineTotals.set(line, (lineTotals.get(line) || 0) + Number(e.pcs || 0));
          const key = `${e.style}|||${e.color}`;
          const prev = styleTotals.get(key) || { style: e.style, color: e.color, pcs: 0 };
          prev.pcs += Number(e.pcs || 0);
          styleTotals.set(key, prev);
        }
      }

      els.monthlyLineBreakdown.innerHTML = '';
      if (lineTotals.size === 0) {
        els.monthlyLineBreakdown.innerHTML = '<div class="empty-state">No records for this month.</div>';
      } else {
        const sortedLines = Array.from(lineTotals.entries()).sort((a, b) => compareLines(a[0], b[0]));
        const maxLinePcs = Math.max(...sortedLines.map((x) => x[1]), 1);
        for (const [line, pcs] of sortedLines) {
          const pct = Math.round((pcs / maxLinePcs) * 100);
          const item = document.createElement('div');
          item.className = 'history-card';
          item.style.display = 'block';
          item.style.cursor = 'pointer';
          item.title = `Tap to view ${line} report`;
          item.innerHTML = `
            <div style="display:flex; justify-content:space-between; font-weight:700;">
              <span>${escapeHtml(line)} <span style="font-size:11px;color:#2563eb;font-weight:600;">(View Line Report &rarr;)</span></span>
              <span style="color:#1b365d;">${formatNumber(pcs)} pcs</span>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          `;
          item.addEventListener('click', () => {
            els.historyLineFilter.value = line;
            document.querySelectorAll('[data-history-view]').forEach((b) => {
              b.classList.toggle('active', b.dataset.historyView === 'linewise');
            });
            state.historyView = 'linewise';
            renderHistory();
          });
          els.monthlyLineBreakdown.appendChild(item);
        }
      }

      // Style & Color Table
      const styleRows = Array.from(styleTotals.values()).sort((a, b) => b.pcs - a.pcs);
      els.monthlyStyleTableBody.innerHTML = styleRows.length
        ? styleRows
            .map(
              (r) => `
          <tr>
            <td><strong>${escapeHtml(r.style)}</strong></td>
            <td>${escapeHtml(r.color)}</td>
            <td class="num"><strong>${formatNumber(r.pcs)}</strong></td>
          </tr>`
            )
            .join('')
        : '<tr><td colspan="3" style="text-align:center;color:#64748b;">No data</td></tr>';

      // Day-by-Day Table
      els.monthlyDayTableBody.innerHTML = '';
      if (monthlyReports.length === 0) {
        els.monthlyDayTableBody.innerHTML =
          '<tr><td colspan="4" style="text-align:center;color:#64748b;">No daily entries in this month</td></tr>';
      } else {
        for (const rep of monthlyReports) {
          const dayTotal = rep.entries.reduce((s, e) => s + Number(e.pcs || 0), 0);
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td>${formatDisplayDate(rep.date)}</td>
            <td>${escapeHtml(rep.officerName)}</td>
            <td class="num"><strong>${formatNumber(dayTotal)}</strong></td>
            <td class="num"><button type="button" class="btn btn-outline btn-sm">View</button></td>
          `;
          tr.querySelector('button').addEventListener('click', () => {
            state.viewingReportOverride = rep;
            switchTab('report');
          });
          els.monthlyDayTableBody.appendChild(tr);
        }
      }
    } else {
      // Line-wise Report View
      els.dailyFilterWrap.classList.add('hidden');
      els.monthlyFilterWrap.classList.remove('hidden');
      els.lineFilterWrap.classList.remove('hidden');
      els.historyDailyView.classList.add('hidden');
      els.historyMonthlyView.classList.add('hidden');
      els.historyLineView.classList.remove('hidden');

      const { items } = getFilteredLineEntries();
      const totalPcs = items.reduce((s, i) => s + i.pcs, 0);
      const uniqueDays = new Set(items.map((i) => i.date)).size;
      const avg = uniqueDays > 0 ? Math.round(totalPcs / uniqueDays) : 0;

      els.lKpiTotal.textContent = formatNumber(totalPcs);
      els.lKpiDays.textContent = String(uniqueDays);
      els.lKpiAvg.textContent = formatNumber(avg);

      const styleMap = new Map();
      for (const it of items) {
        const key = `${it.style}|||${it.color}`;
        const prev = styleMap.get(key) || { style: it.style, color: it.color, pcs: 0 };
        prev.pcs += it.pcs;
        styleMap.set(key, prev);
      }
      const styleRows = Array.from(styleMap.values()).sort((a, b) => b.pcs - a.pcs);
      els.lineStyleTableBody.innerHTML = styleRows.length
        ? styleRows
            .map(
              (r) => `
          <tr>
            <td><strong>${escapeHtml(r.style)}</strong></td>
            <td>${escapeHtml(r.color)}</td>
            <td class="num"><strong>${formatNumber(r.pcs)}</strong></td>
          </tr>`
            )
            .join('')
        : '<tr><td colspan="3" style="text-align:center;color:#64748b;">No entries for this line in selected month</td></tr>';

      els.lineEntriesTableBody.innerHTML = items.length
        ? [...items]
            .sort((a, b) => b.date.localeCompare(a.date))
            .map(
              (r) => `
          <tr>
            <td>${formatDisplayDate(r.date)}</td>
            <td><strong>${escapeHtml(r.style)}</strong></td>
            <td>${escapeHtml(r.color)}</td>
            <td class="num"><strong>${formatNumber(r.pcs)}</strong></td>
          </tr>`
            )
            .join('')
        : '<tr><td colspan="4" style="text-align:center;color:#64748b;">No daily entries found</td></tr>';
    }
  }

  function downloadLinePng() {
    const { selectedLine, month, officerFilter, items } = getFilteredLineEntries();
    if (items.length === 0) {
      showToast(`No entries for ${selectedLine} in ${formatDisplayMonth(month)}.`);
      return;
    }

    const totalPcs = items.reduce((s, i) => s + i.pcs, 0);
    const canvas = els.monthlyCanvas;
    const ctx = canvas.getContext('2d');
    const scale = 2;
    const width = 660;
    const padX = 24;
    const padTop = 26;
    const tableW = width - padX * 2;
    const colW = [110, 145, 225, 132];
    const headerH = 62;
    const theadH = 40;
    const rowH = 38;
    const tableH = theadH + (items.length + 1) * rowH;
    const totalH = padTop + headerH + tableH + 26;

    canvas.width = width * scale;
    canvas.height = totalH * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    const font = '"Segoe UI", Roboto, Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, totalH);

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 20px ${font}`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillText(`${state.settings.companyName} – ${selectedLine} Input Report`, padX, padTop, tableW);

    ctx.fillStyle = '#475569';
    ctx.font = `500 13.5px ${font}`;
    const whoText = officerFilter === 'ALL' ? 'All Officers' : officerFilter;
    ctx.fillText(`Month: ${formatDisplayMonth(month)}   |   Officer: ${whoText}`, padX, padTop + 30, tableW);

    let y = padTop + headerH;
    ctx.fillStyle = '#1b365d';
    ctx.fillRect(padX, y, tableW, theadH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 14px ${font}`;
    ctx.textBaseline = 'middle';
    const heads = ['Date', 'Style', 'Color', 'Input (pcs)'];
    let hx = padX;
    heads.forEach((h, i) => {
      if (i === 3) {
        ctx.textAlign = 'right';
        ctx.fillText(h, hx + colW[i] - 12, y + theadH / 2);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText(h, hx + 12, y + theadH / 2);
      }
      hx += colW[i];
    });
    y += theadH;

    for (const it of items) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(padX, y, tableW, rowH);
      ctx.strokeStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + tableW, y);
      ctx.stroke();

      ctx.fillStyle = '#1e293b';
      ctx.font = `500 14px ${font}`;
      let cx = padX;
      [formatDisplayDate(it.date), it.style, it.color, formatNumber(it.pcs)].forEach((val, i) => {
        if (i === 3) {
          ctx.textAlign = 'right';
          ctx.fillText(val, cx + colW[i] - 12, y + rowH / 2);
        } else {
          ctx.textAlign = 'left';
          ctx.fillText(val, cx + 12, y + rowH / 2, colW[i] - 20);
        }
        cx += colW[i];
      });
      y += rowH;
    }

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(padX, y, tableW, rowH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + tableW, y);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 14.5px ${font}`;
    ctx.textAlign = 'left';
    ctx.fillText(`${selectedLine} TOTAL`, padX + 12, y + rowH / 2);
    ctx.textAlign = 'right';
    ctx.fillText(`${formatNumber(totalPcs)} pcs`, padX + tableW - 12, y + rowH / 2);

    ctx.strokeStyle = '#94a3b8';
    ctx.strokeRect(padX, padTop + headerH, tableW, tableH);

    canvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(blob, `DSF-${selectedLine.replace(/\s+/g, '')}-${month}.png`);
      showToast(`${selectedLine} PNG downloaded!`);
    }, 'image/png');
  }

  function exportLineCsv() {
    const { selectedLine, month, items } = getFilteredLineEntries();
    if (items.length === 0) {
      showToast(`No entries for ${selectedLine}.`);
      return;
    }
    const lines = [['Date', 'Prepared By', 'Line', 'Style', 'Color', 'Input (pcs)'].join(',')];
    for (const it of items) {
      lines.push([
        formatDisplayDate(it.date),
        csvEscape(it.officerName),
        csvEscape(it.line),
        csvEscape(it.style),
        csvEscape(it.color),
        it.pcs
      ].join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `DSF-${selectedLine.replace(/\s+/g, '')}-${month}.csv`);
    showToast(`${selectedLine} CSV exported!`);
  }

  function downloadMonthlyPng() {
    const month = els.historyMonthFilter.value || getCurrentMonthISO();
    const officerFilter = els.historyOfficerFilter.value || 'ALL';
    const reports = getFilteredMonthlyReports();
    if (reports.length === 0) {
      showToast('No records for this month.');
      return;
    }

    const lineTotals = new Map();
    let grandTotal = 0;
    for (const rep of reports) {
      for (const e of rep.entries) {
        const line = normalizeLineName(e.line);
        const pcs = Number(e.pcs || 0);
        lineTotals.set(line, (lineTotals.get(line) || 0) + pcs);
        grandTotal += pcs;
      }
    }
    const sortedLines = Array.from(lineTotals.entries()).sort((a, b) => compareLines(a[0], b[0]));

    const canvas = els.monthlyCanvas;
    const ctx = canvas.getContext('2d');
    const scale = 2;
    const width = 620;
    const padX = 24;
    const padTop = 26;
    const tableW = width - padX * 2;
    const headerH = 62;
    const theadH = 40;
    const rowH = 38;
    const tableH = theadH + (sortedLines.length + 1) * rowH;
    const totalH = padTop + headerH + tableH + 26;

    canvas.width = width * scale;
    canvas.height = totalH * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);

    const font = '"Segoe UI", Roboto, Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, totalH);

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 20px ${font}`;
    ctx.textBaseline = 'top';
    ctx.fillText(`${state.settings.companyName} – Monthly Input Summary`, padX, padTop);

    ctx.fillStyle = '#475569';
    ctx.font = `500 13.5px ${font}`;
    const whoText = officerFilter === 'ALL' ? 'All Officers' : officerFilter;
    ctx.fillText(`Month: ${formatDisplayMonth(month)}   |   Officer: ${whoText}`, padX, padTop + 30);

    let y = padTop + headerH;
    ctx.fillStyle = '#1b365d';
    ctx.fillRect(padX, y, tableW, theadH);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 14px ${font}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('Line', padX + 14, y + theadH / 2);
    ctx.textAlign = 'right';
    ctx.fillText('Monthly Input (pcs)', padX + tableW - 14, y + theadH / 2);
    y += theadH;

    sortedLines.forEach(([line, pcs]) => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(padX, y, tableW, rowH);
      ctx.strokeStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.moveTo(padX, y);
      ctx.lineTo(padX + tableW, y);
      ctx.stroke();

      ctx.fillStyle = '#1e293b';
      ctx.font = `500 14px ${font}`;
      ctx.textAlign = 'left';
      ctx.fillText(line, padX + 14, y + rowH / 2);
      ctx.textAlign = 'right';
      ctx.fillText(formatNumber(pcs), padX + tableW - 14, y + rowH / 2);
      y += rowH;
    });

    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(padX, y, tableW, rowH);
    ctx.strokeStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.moveTo(padX, y);
    ctx.lineTo(padX + tableW, y);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 14.5px ${font}`;
    ctx.textAlign = 'left';
    ctx.fillText('MONTHLY GRAND TOTAL', padX + 14, y + rowH / 2);
    ctx.textAlign = 'right';
    ctx.fillText(formatNumber(grandTotal), padX + tableW - 14, y + rowH / 2);

    ctx.strokeStyle = '#94a3b8';
    ctx.strokeRect(padX, padTop + headerH, tableW, tableH);

    canvas.toBlob((blob) => {
      if (!blob) return;
      downloadBlob(blob, `DSF-Monthly-Summary-${month}.png`);
      showToast('Monthly PNG downloaded!');
    }, 'image/png');
  }

  function exportMonthlyCsv() {
    const month = els.historyMonthFilter.value || getCurrentMonthISO();
    const reports = getFilteredMonthlyReports();
    if (reports.length === 0) {
      showToast('No records for this month.');
      return;
    }
    const lines = [['Date', 'Prepared By', 'Line', 'Style', 'Color', 'Input (pcs)'].join(',')];
    for (const rep of reports) {
      for (const item of rep.entries) {
        lines.push([
          formatDisplayDate(rep.date),
          csvEscape(rep.officerName),
          csvEscape(normalizeLineName(item.line)),
          csvEscape(item.style),
          csvEscape(item.color),
          item.pcs
        ].join(','));
      }
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, `DSF-Monthly-Input-${month}.csv`);
    showToast('Monthly CSV exported!');
  }

  function formatWhatsAppTextSummary(report) {
    const { groups, grandTotal } = groupEntriesByLine(report.entries);
    const lines = [
      `*${report.companyName || state.settings.companyName} – ${state.settings.reportTitle || 'Daily Input Report'}*`,
      `Date: ${formatDisplayDate(report.date)} | Prepared by: ${report.officerName}`,
      ''
    ];
    for (const g of groups) {
      lines.push(`*${g.line}*`);
      for (const item of g.items) {
        lines.push(`• ${item.style} (${item.color}): *${formatNumber(item.pcs)}* pcs`);
      }
      lines.push(`_${g.line} total: ${formatNumber(g.lineTotal)} pcs_`);
      lines.push('');
    }
    lines.push(`*GRAND TOTAL: ${formatNumber(grandTotal)} pcs*`);
    lines.push('');
    lines.push(state.settings.waMessage || DEFAULT_SETTINGS.waMessage);
    return lines.join('\n');
  }

  // Settings & Modal
  function populateSettingsForm() {
    els.setCompanyName.value = state.settings.companyName || DEFAULT_SETTINGS.companyName;
    els.setReportTitle.value = state.settings.reportTitle || DEFAULT_SETTINGS.reportTitle;
    els.setOfficerName.value = state.settings.officerName || '';
    state.settingsSelectedLines = (state.settings.defaultLines || []).map(normalizeLineName);
    refreshSettingsGrid();
    els.setWaMessage.value = state.settings.waMessage || DEFAULT_SETTINGS.waMessage;
    els.setShowTimestamp.checked = Boolean(state.settings.showTimestamp);
    els.setServerUrl.value = state.settings.serverUrl || '';
  }

  function refreshSettingsGrid() {
    renderLinePickerGrid(els.settingsLineGrid, state.settingsSelectedLines, (next) => {
      state.settingsSelectedLines = next;
      refreshSettingsGrid();
    });
  }

  function refreshModalGrid() {
    renderLinePickerGrid(els.modalLineGrid, state.modalSelectedLines, (next) => {
      state.modalSelectedLines = next;
      refreshModalGrid();
    });
  }

  function openOfficerModal() {
    els.modalCompany.value = state.settings.companyName || DEFAULT_SETTINGS.companyName;
    els.modalOfficer.value = state.settings.officerName || '';
    state.modalSelectedLines = (state.settings.defaultLines || []).map(normalizeLineName);
    refreshModalGrid();
    els.officerModal.classList.remove('hidden');
  }

  // Event Bindings
  function bindEvents() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.tab !== 'report') {
          state.viewingReportOverride = null;
        }
        switchTab(btn.dataset.tab);
      });
    });

    els.quickPreviewBtn.addEventListener('click', () => {
      state.viewingReportOverride = null;
      switchTab('report');
    });

    els.entryDateInput.addEventListener('change', () => {
      state.selectedDate = els.entryDateInput.value || getTodayISO();
      state.viewingReportOverride = null;
      resetEntryForm(true);
      renderEntriesList();
      renderLineChips();
    });

    function shiftDateBy(days) {
      const d = new Date();
      d.setDate(d.getDate() + days);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      state.selectedDate = iso;
      els.entryDateInput.value = iso;
      state.viewingReportOverride = null;
      resetEntryForm(true);
      renderEntriesList();
      renderLineChips();
    }

    els.quickTodayBtn.addEventListener('click', () => shiftDateBy(0));
    els.quickYesterdayBtn.addEventListener('click', () => shiftDateBy(-1));

    els.openOfficerModalBtn.addEventListener('click', openOfficerModal);
    els.changeMyLinesBtn.addEventListener('click', openOfficerModal);
    els.closeOfficerModalBtn.addEventListener('click', () => els.officerModal.classList.add('hidden'));

    els.modalAddCustomLineBtn.addEventListener('click', () => {
      const custom = normalizeLineName(els.modalCustomLineInput.value);
      if (!custom) return;
      if (!(state.settings.customLines || []).includes(custom)) {
        state.settings.customLines = [...(state.settings.customLines || []), custom];
      }
      if (!state.modalSelectedLines.includes(custom)) {
        state.modalSelectedLines = [...state.modalSelectedLines, custom].sort(compareLines);
      }
      els.modalCustomLineInput.value = '';
      refreshModalGrid();
    });

    els.officerModalForm.addEventListener('submit', (e) => {
      e.preventDefault();
      state.settings.companyName = els.modalCompany.value.trim() || DEFAULT_SETTINGS.companyName;
      state.settings.officerName = els.modalOfficer.value.trim();
      if (state.modalSelectedLines.length > 0) {
        state.settings.defaultLines = [...state.modalSelectedLines].sort(compareLines);
      }
      saveJson(STORAGE_KEYS.SETTINGS, state.settings);
      els.officerModal.classList.add('hidden');
      updateHeaderUI();
      resetEntryForm(false);
      renderEntriesList();
      showToast('Profile & default lines saved!');
    });

    els.inputLineSelect.addEventListener('change', () => renderLineChips());

    setupPredictiveInput({
      inputEl: els.inputStyle,
      menuEl: els.stylePredictBar,
      getCandidates: () => getSuggestionPool().styles,
      getPriorityList: () => [],
      tagLabel: 'Saved',
      onSelect: (chosenStyle) => {
        const pool = getSuggestionPool();
        const linkedColors = pool.styleToColors.get(chosenStyle.trim().toLowerCase()) || [];
        if (linkedColors.length === 1 && !els.inputColor.value.trim()) {
          els.inputColor.value = linkedColors[0];
          els.inputPcs.focus();
        } else {
          els.inputColor.focus();
        }
      }
    });

    setupPredictiveInput({
      inputEl: els.inputColor,
      menuEl: els.colorPredictBar,
      getCandidates: () => getSuggestionPool().colors,
      getPriorityList: () => {
        const sKey = els.inputStyle.value.trim().toLowerCase();
        return getSuggestionPool().styleToColors.get(sKey) || [];
      },
      tagLabel: 'For Style',
      onSelect: () => {
        els.inputPcs.focus();
      }
    });

    function commitEntry({ line, style, color, pcs, mergeWithId = null }) {
      const report = getCurrentReport();
      if (state.editingEntryId) {
        report.entries = report.entries.map((item) =>
          item.id === state.editingEntryId ? { ...item, line, style, color, pcs } : item
        );
        showToast('Entry updated');
      } else if (mergeWithId) {
        report.entries = report.entries.map((item) =>
          item.id === mergeWithId ? { ...item, pcs: Number(item.pcs) + pcs } : item
        );
        showToast('Added to existing entry!');
      } else {
        report.entries.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          line,
          style,
          color,
          pcs
        });
        showToast('Entry added & saved');
      }

      saveCurrentReport(report);
      updateCatalog(style, color);
      resetEntryForm(true);
      renderSuggestions();
      renderEntriesList();
      renderLineChips();
    }

    els.entryForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!state.settings.officerName.trim()) {
        openOfficerModal();
        showToast('Please enter your name first.');
        return;
      }

      const line = normalizeLineName(els.inputLineSelect.value);
      const style = els.inputStyle.value.trim();
      const color = els.inputColor.value.trim();
      const pcs = Number(els.inputPcs.value);

      if (!line || !style || !color || !Number.isFinite(pcs) || pcs <= 0) {
        showToast('Please fill Line, Style, Color & valid Pcs.');
        return;
      }

      if (!state.editingEntryId) {
        const report = getCurrentReport();
        const existing = report.entries.find(
          (item) =>
            normalizeLineName(item.line) === line &&
            item.style.trim().toLowerCase() === style.toLowerCase() &&
            item.color.trim().toLowerCase() === color.toLowerCase()
        );
        if (existing) {
          state.pendingDuplicate = { line, style, color, pcs, existingId: existing.id };
          const combined = Number(existing.pcs) + pcs;
          els.duplicateConfirmText.textContent = `${line} · ${style} (${color}) already has ${formatNumber(existing.pcs)} pcs. Add +${formatNumber(pcs)} to make ${formatNumber(combined)} pcs?`;
          els.duplicateConfirm.classList.remove('hidden');
          return;
        }
      }

      commitEntry({ line, style, color, pcs });
    });

    els.mergeDuplicateBtn.addEventListener('click', () => {
      if (!state.pendingDuplicate) return;
      const { line, style, color, pcs, existingId } = state.pendingDuplicate;
      commitEntry({ line, style, color, pcs, mergeWithId: existingId });
    });
    els.keepSeparateBtn.addEventListener('click', () => {
      if (!state.pendingDuplicate) return;
      const { line, style, color, pcs } = state.pendingDuplicate;
      commitEntry({ line, style, color, pcs });
    });
    els.cancelDuplicateBtn.addEventListener('click', () => {
      state.pendingDuplicate = null;
      els.duplicateConfirm.classList.add('hidden');
    });

    els.cancelEditBtn.addEventListener('click', () => resetEntryForm(true));

    els.clearDayBtn.addEventListener('click', () => {
      els.clearDayConfirm.classList.remove('hidden');
    });
    els.cancelClearDayBtn.addEventListener('click', () => {
      els.clearDayConfirm.classList.add('hidden');
    });
    els.confirmClearDayBtn.addEventListener('click', () => {
      const report = getCurrentReport();
      report.entries = [];
      saveCurrentReport(report);
      els.clearDayConfirm.classList.add('hidden');
      renderEntriesList();
      renderLineChips();
      showToast('Cleared entries for this date');
    });

    els.generateReportBtn.addEventListener('click', () => {
      state.viewingReportOverride = null;
      switchTab('report');
    });

    els.refreshReportBtn.addEventListener('click', renderReportPreview);
    els.reportLineFilter.addEventListener('change', renderReportPreview);
    els.reportNoteInput.addEventListener('input', renderReportPreview);
    document.querySelectorAll('[data-report-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-report-theme]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.settings.reportTheme = btn.dataset.reportTheme;
        saveJson(STORAGE_KEYS.SETTINGS, state.settings);
        renderReportPreview();
      });
    });
    els.shareWaBtn.addEventListener('click', shareReportToWhatsApp);
    els.downloadPngBtn.addEventListener('click', downloadCurrentReportPng);
    els.copyCaptionBtn.addEventListener('click', async () => {
      const ok = await copyTextToClipboard(state.settings.waMessage || DEFAULT_SETTINGS.waMessage);
      showToast(ok ? 'WhatsApp message copied!' : 'Copy failed');
    });
    els.copyTextTableBtn.addEventListener('click', async () => {
      const report = getScopedReportForPreview();
      if (!report.entries || report.entries.length === 0) {
        showToast('No entries to copy.');
        return;
      }
      const ok = await copyTextToClipboard(formatWhatsAppTextSummary(report));
      showToast(ok ? 'Formatted WhatsApp text summary copied!' : 'Copy failed');
    });
    els.exportDayCsvBtn.addEventListener('click', () => {
      exportReportCsv(getScopedReportForPreview());
    });

    // History Tabs & Filters
    document.querySelectorAll('[data-history-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-history-view]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.historyView = btn.dataset.historyView;
        renderHistory();
      });
    });

    els.historyDateFilter.addEventListener('change', renderHistory);
    els.historyMonthFilter.addEventListener('change', renderHistory);
    els.historyLineFilter.addEventListener('change', renderHistory);
    els.historyOfficerFilter.addEventListener('change', renderHistory);
    els.syncNowBtn.addEventListener('click', () => syncWithServer({ silent: false }));
    els.downloadMonthlyPngBtn.addEventListener('click', downloadMonthlyPng);
    els.exportMonthlyCsvBtn.addEventListener('click', exportMonthlyCsv);
    els.downloadLinePngBtn.addEventListener('click', downloadLinePng);
    els.exportLineCsvBtn.addEventListener('click', exportLineCsv);

    els.settingsAddCustomLineBtn.addEventListener('click', () => {
      const custom = normalizeLineName(els.settingsCustomLineInput.value);
      if (!custom) return;
      if (!(state.settings.customLines || []).includes(custom)) {
        state.settings.customLines = [...(state.settings.customLines || []), custom];
      }
      if (!state.settingsSelectedLines.includes(custom)) {
        state.settingsSelectedLines = [...state.settingsSelectedLines, custom].sort(compareLines);
      }
      els.settingsCustomLineInput.value = '';
      refreshSettingsGrid();
    });

    // Settings Form
    els.settingsForm.addEventListener('submit', (e) => {
      e.preventDefault();
      state.settings.companyName = els.setCompanyName.value.trim() || DEFAULT_SETTINGS.companyName;
      state.settings.reportTitle = els.setReportTitle.value.trim() || DEFAULT_SETTINGS.reportTitle;
      state.settings.officerName = els.setOfficerName.value.trim();
      state.settings.defaultLines = state.settingsSelectedLines.length
        ? [...state.settingsSelectedLines].sort(compareLines)
        : DEFAULT_SETTINGS.defaultLines;
      state.settings.waMessage = els.setWaMessage.value.trim() || DEFAULT_SETTINGS.waMessage;
      state.settings.showTimestamp = Boolean(els.setShowTimestamp.checked);
      state.settings.serverUrl = els.setServerUrl.value.trim();

      saveJson(STORAGE_KEYS.SETTINGS, state.settings);
      updateHeaderUI();
      renderLineSelectOptions(state.settings.defaultLines[0]);
      renderLineChips();
      renderEntriesList();
      showToast('Settings saved!');
    });

    els.testServerBtn.addEventListener('click', () => {
      state.settings.serverUrl = els.setServerUrl.value.trim();
      saveJson(STORAGE_KEYS.SETTINGS, state.settings);
      syncWithServer({ silent: false });
    });

    els.exportJsonBtn.addEventListener('click', () => {
      const payload = {
        exportedAt: new Date().toISOString(),
        settings: state.settings,
        reports: state.reportsMap,
        catalog: state.catalog
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      downloadBlob(blob, `DSF-Backup-${getTodayISO()}.json`);
      showToast('Backup JSON exported!');
    });

    els.importJsonInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(String(reader.result || '{}'));
          if (data.reports && typeof data.reports === 'object') {
            state.reportsMap = { ...state.reportsMap, ...data.reports };
            saveJson(STORAGE_KEYS.REPORTS, state.reportsMap);
          }
          if (data.catalog) {
            state.catalog = data.catalog;
            saveJson(STORAGE_KEYS.CATALOG, state.catalog);
          }
          renderEntriesList();
          renderSuggestions();
          renderHistory();
          showToast('Backup imported successfully!');
        } catch {
          showToast('Invalid backup JSON file.');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // PWA Install Prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredPrompt = e;
      els.installPwaBtn.classList.remove('hidden');
    });

    els.installPwaBtn.addEventListener('click', async () => {
      if (!state.deferredPrompt) return;
      state.deferredPrompt.prompt();
      await state.deferredPrompt.userChoice;
      state.deferredPrompt = null;
      els.installPwaBtn.classList.add('hidden');
    });
  }

  function registerServiceWorker() {
    const isNative = window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform();
    if (!isNative && 'serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function preloadLogo() {
    const img = new Image();
    img.onload = () => {
      state.logoImg = img;
      const reportTab = $('tab-report');
      if (reportTab && reportTab.classList.contains('active')) {
        renderReportPreview();
      }
    };
    img.src = './logo.jpg';
  }

  // Init
  function init() {
    preloadLogo();
    els.entryDateInput.value = state.selectedDate;
    els.historyMonthFilter.value = getCurrentMonthISO();

    const savedTheme = state.settings.reportTheme || 'modern';
    document.querySelectorAll('[data-report-theme]').forEach((b) => {
      b.classList.toggle('active', b.dataset.reportTheme === savedTheme);
    });

    updateHeaderUI();
    bindEvents();
    resetEntryForm(false);
    renderSuggestions();
    renderEntriesList();
    registerServiceWorker();
    syncWithServer({ silent: true });

    if (!state.settings.officerName.trim()) {
      openOfficerModal();
    }
  }

  init();
})();
