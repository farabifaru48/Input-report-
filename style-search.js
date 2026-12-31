/* DSF Style Search add-on: load after app.js */
(() => {
  'use strict';

  const read = (k, d) => {
    try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; }
  };
  const settings = () => read('dsf_daily_input_settings_v1', {});
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const dmy = (iso) => String(iso || '').split('-').reverse().join('-');
  // "141 OD", "141-od" and "141OD" are treated as the same style
  const key = (s) => String(s || '').toUpperCase().replace(/[\s\-_]+/g, '');
  const ALIAS = { 'Line 13': 'C1', 'Line 14': 'C2', 'Line 15': 'C3' };
  const sum = (rows) => rows.reduce((t, r) => t + r.pcs, 0);

  let serverReports = [];
  let picked = '';   // style key chosen by the user
  let result = null; // rows currently on screen

  async function loadServer() {
    const custom = (settings().serverUrl || '').trim().replace(/\/+$/, '');
    const base = custom || (location.protocol.startsWith('http') ? location.origin : '');
    if (!base) return;
    try {
      const res = await fetch(`${base}/api/reports`);
      if (res.ok) serverReports = (await res.json()).reports || [];
    } catch { /* offline: device data only */ }
  }

  function allRows() {
    const merged = { ...read('dsf_daily_input_reports_v1', {}) };
    for (const r of serverReports) {
      if (r && r.id && (!merged[r.id] || (r.updatedAt || '') > (merged[r.id].updatedAt || ''))) merged[r.id] = r;
    }
    return Object.values(merged).flatMap((r) => (r.entries || []).map((e) => ({
      date: r.date,
      line: ALIAS[e.line] || e.line,
      style: String(e.style || '').trim(),
      color: String(e.color || '').trim(),
      pcs: Number(e.pcs || 0)
    })));
  }

  // UI
  const panel = document.createElement('section');
  panel.className = 'tab-panel';
  panel.id = 'tab-style';
  panel.innerHTML = `
    <div class="card">
      <div class="card-header"><div>
        <h2 class="card-title">Style Search</h2>
        <p class="card-subtitle">Kon line e, kobe, koto pcs input hoyeche</p>
      </div></div>
      <div class="form-grid">
        <div class="form-field full">
          <label class="field-label" for="ssQuery">Style</label>
          <input type="search" id="ssQuery" class="input" list="ssList" autocomplete="off" placeholder="Style likhun, e.g. 748GS" />
          <datalist id="ssList"></datalist>
        </div>
        <div class="form-field"><label class="field-label" for="ssFrom">From (optional)</label><input type="date" id="ssFrom" class="input" /></div>
        <div class="form-field"><label class="field-label" for="ssTo">To (optional)</label><input type="date" id="ssTo" class="input" /></div>
      </div>
      <div class="chip-row" id="ssMatches" style="margin-top:8px;"></div>
      <div id="ssResult" style="margin-top:12px;"></div>
    </div>`;
  document.querySelector('.main-content').appendChild(panel);

  const nav = document.querySelector('.bottom-nav');
  const navBtn = document.createElement('button');
  navBtn.type = 'button';
  navBtn.className = 'nav-btn';
  navBtn.dataset.tab = 'style';
  navBtn.innerHTML = '<span class="nav-icon">&#128269;</span><span>Style</span>';
  nav.insertBefore(navBtn, nav.lastElementChild);
  nav.style.gridTemplateColumns = 'repeat(5, 1fr)';

  const $ = (id) => document.getElementById(id);

  function render() {
    const rows = allRows();
    const styles = new Map(rows.map((r) => [key(r.style), r.style]));
    $('ssList').innerHTML = [...styles.values()].map((s) => `<option value="${esc(s)}"></option>`).join('');
    $('ssMatches').innerHTML = '';
    result = null;

    const q = key($('ssQuery').value);
    const box = $('ssResult');
    if (!q) { box.innerHTML = '<div class="empty-state">Style likhe search korun.</div>'; return; }

    let matches = [...styles.keys()].filter((k) => k.includes(q));
    const chosen = matches.includes(picked) ? picked : matches.includes(q) ? q : matches.length === 1 ? matches[0] : '';

    if (matches.length > 1) {
      for (const k of matches.slice(0, 20)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip' + (k === chosen ? ' active' : '');
        b.textContent = styles.get(k);
        b.onclick = () => { picked = k; render(); };
        $('ssMatches').appendChild(b);
      }
    }
    if (!chosen) {
      box.innerHTML = `<div class="empty-state">${matches.length ? 'Upor theke ekta style select korun.' : 'Ei style er kono input pawa jayni.'}</div>`;
      return;
    }

    const from = $('ssFrom').value;
    const to = $('ssTo').value;
    const found = rows
      .filter((r) => key(r.style) === chosen && (!from || r.date >= from) && (!to || r.date <= to))
      .sort((a, b) => a.date.localeCompare(b.date) || String(a.line).localeCompare(String(b.line), undefined, { numeric: true }));
    if (!found.length) { box.innerHTML = '<div class="empty-state">Ei date range e kono input nei.</div>'; return; }

    const lines = {};
    for (const r of found) lines[r.line] = (lines[r.line] || 0) + r.pcs;
    const lineList = Object.entries(lines).sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
    result = { style: styles.get(chosen), rows: found, lines: lineList, total: sum(found) };

    const table = (head, body) => `<div class="data-table-wrap" style="margin-bottom:12px;"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
    box.innerHTML = `
      <div class="kpi-row" style="margin:0 0 12px;">
        <div class="kpi-box highlight"><span class="kpi-val">${num(result.total)}</span><span class="kpi-lbl">Total Pcs</span></div>
        <div class="kpi-box"><span class="kpi-val">${lineList.length}</span><span class="kpi-lbl">Lines</span></div>
        <div class="kpi-box"><span class="kpi-val">${new Set(found.map((r) => r.date)).size}</span><span class="kpi-lbl">Days</span></div>
      </div>
      ${table('<th>Line</th><th class="num">Total (pcs)</th>', lineList.map(([l, p]) => `<tr><td><strong>${esc(l)}</strong></td><td class="num">${num(p)}</td></tr>`).join(''))}
      ${table('<th>Date</th><th>Line</th><th>Color</th><th class="num">Pcs</th>', found.map((r) => `<tr><td>${dmy(r.date)}</td><td>${esc(r.line)}</td><td>${esc(r.color)}</td><td class="num">${num(r.pcs)}</td></tr>`).join(''))}
      <div class="btn-row">
        <button type="button" class="btn btn-whatsapp" id="ssShare">Share to WhatsApp</button>
        <button type="button" class="btn btn-outline" id="ssCopy">Copy Text</button>
      </div>`;
    $('ssShare').onclick = share;
    $('ssCopy').onclick = async () => {
      try { await navigator.clipboard.writeText(reportText()); $('ssCopy').textContent = 'Copied'; }
      catch { window.prompt('Copy korun:', reportText()); }
    };
  }

  function reportText() {
    return [
      `*${settings().companyName || 'DSF Fashion Ltd'} – Style Input Report*`,
      `Style: *${result.style}*`, '',
      ...result.rows.map((r) => `• ${r.line} | ${dmy(r.date)} | ${r.color} | *${num(r.pcs)}* pcs`), '',
      ...result.lines.map(([l, p]) => `${l} total: ${num(p)} pcs`),
      `*GRAND TOTAL: ${num(result.total)} pcs*`
    ].join('\n');
  }

  function drawReport() {
    const W = 680, pad = 20, cols = [110, 90, 310, 130], rowH = 20;
    const font = '"Segoe UI", Roboto, Arial, sans-serif';
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    ctx.font = `500 14px ${font}`;
    // wrap long colour names by character so nothing overflows
    const wrap = (t) => {
      const out = [''];
      for (const ch of t) {
        if (ctx.measureText(out[out.length - 1] + ch).width > cols[2] - 20) out.push('');
        out[out.length - 1] += ch;
      }
      return out;
    };
    const body = result.rows.map((r) => ({ cells: [[dmy(r.date)], [r.line], wrap(r.color), [num(r.pcs)]] }));
    body.forEach((b) => { b.h = b.cells[2].length * rowH + 14; });
    const H = 100 + 36 + body.reduce((t, b) => t + b.h, 0) + result.lines.length * 30 + 44 + pad;
    const scale = H > 7000 ? 1 : 2;
    c.width = W * scale;
    c.height = H * scale;
    ctx.scale(scale, scale);
    ctx.textBaseline = 'middle';

    const rect = (y, h, color) => { ctx.fillStyle = color; ctx.fillRect(pad, y, W - pad * 2, h); };
    const text = (t, x, y, color, weight = 500, size = 14, align = 'left') => {
      ctx.fillStyle = color;
      ctx.font = `${weight} ${size}px ${font}`;
      ctx.textAlign = align;
      ctx.fillText(t, x, y);
    };
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    rect(pad, 68, '#1b365d');
    text(`${settings().companyName || 'DSF Fashion Ltd'} – Style Input Report`, pad + 14, pad + 22, '#fff', 700, 19);
    text(`Style: ${result.style}`, pad + 14, pad + 48, '#fde68a', 700, 16);

    let y = 100;
    const row = (cells, h, bg, color, weight) => {
      rect(y, h, bg);
      let x = pad;
      cells.forEach((lines, i) => {
        lines.forEach((t, j) => text(t, i === 3 ? x + cols[i] - 10 : x + 10, y + 17 + j * rowH, color, weight, 14, i === 3 ? 'right' : 'left'));
        x += cols[i];
      });
      rect(y + h - 1, 1, '#cbd5e1');
      y += h;
    };
    row([['Date'], ['Line'], ['Color'], ['Input (pcs)']], 36, '#2563eb', '#fff', 700);
    body.forEach((b, i) => row(b.cells, b.h, i % 2 ? '#f8fafc' : '#fff', '#1e293b', 500));
    result.lines.forEach(([l, p]) => row([[`${l} total`], [''], [''], [num(p)]], 30, '#eff6ff', '#1e3a8a', 700));
    row([['GRAND TOTAL'], [''], [''], [`${num(result.total)} pcs`]], 44, '#dcfce7', '#14532d', 800);
    return c;
  }

  async function share() {
    const canvas = drawReport();
    const name = `DSF-Style-${result.style.replace(/[^a-z0-9]+/gi, '_')}.png`;
    const caption = `Style ${result.style}: total ${num(result.total)} pcs`;

    const cap = window.Capacitor;
    const P = cap && cap.isNativePlatform && cap.isNativePlatform() ? cap.Plugins : null;
    if (P && P.Filesystem && P.Share) {
      try {
        await P.Filesystem.writeFile({ path: name, data: canvas.toDataURL('image/png').split(',')[1], directory: 'CACHE' });
        const { uri } = await P.Filesystem.getUri({ directory: 'CACHE', path: name });
        await P.Share.share({ text: caption, files: [uri] });
      } catch { /* cancelled */ }
      return;
    }

    const blob = await new Promise((done) => canvas.toBlob(done, 'image/png'));
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], text: caption }); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    window.open(`https://wa.me/?text=${encodeURIComponent(reportText())}`, '_blank');
  }

  navBtn.onclick = async () => {
    document.querySelectorAll('.tab-panel, .nav-btn').forEach((e) => e.classList.remove('active'));
    panel.classList.add('active');
    navBtn.classList.add('active');
    render();
    await loadServer();
    render();
  };
  $('ssQuery').oninput = () => { picked = ''; render(); };
  $('ssFrom').onchange = render;
  $('ssTo').onchange = render;
})();
