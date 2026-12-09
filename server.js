const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'reports.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function ensureStorage() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify({ reports: {} }, null, 2));
  }
}

function readDb() {
  ensureStorage();
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.reports === 'object' ? parsed : { reports: {} };
  } catch {
    return { reports: {} };
  }
}

function writeDb(db) {
  ensureStorage();
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 5 * 1024 * 1024) {
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function mergeReport(db, report) {
  if (!report || !report.id || !report.date || !Array.isArray(report.entries)) return;
  const existing = db.reports[report.id];
  if (!existing || (report.updatedAt || '') >= (existing.updatedAt || '')) {
    if (report.entries.length === 0) {
      delete db.reports[report.id];
    } else {
      db.reports[report.id] = report;
    }
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end();
    return;
  }

  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  // API Routes
  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true, time: new Date().toISOString() });
  }

  if (pathname === '/api/reports' && req.method === 'GET') {
    const db = readDb();
    let list = Object.values(db.reports);
    const month = urlObj.searchParams.get('month');
    const date = urlObj.searchParams.get('date');
    const officer = urlObj.searchParams.get('officer');

    if (month) list = list.filter((r) => String(r.date || '').startsWith(month));
    if (date) list = list.filter((r) => r.date === date);
    if (officer && officer !== 'ALL') list = list.filter((r) => r.officerName === officer);

    list.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    return sendJson(res, 200, { reports: list });
  }

  if (pathname === '/api/reports' && req.method === 'POST') {
    try {
      const report = await readBody(req);
      const db = readDb();
      mergeReport(db, report);
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON' });
    }
  }

  if (pathname === '/api/reports/bulk' && req.method === 'POST') {
    try {
      const payload = await readBody(req);
      const db = readDb();
      for (const report of payload.reports || []) {
        mergeReport(db, report);
      }
      writeDb(db);
      return sendJson(res, 200, { ok: true });
    } catch {
      return sendJson(res, 400, { error: 'Invalid JSON' });
    }
  }

  if (pathname.startsWith('/api/reports/') && req.method === 'DELETE') {
    const id = pathname.slice('/api/reports/'.length);
    const db = readDb();
    delete db.reports[id];
    writeDb(db);
    return sendJson(res, 200, { ok: true });
  }

  // Static File Serving
  let relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (relPath.startsWith('data/') || relPath === 'server.js') {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  const safePath = path.normalize(path.join(ROOT_DIR, relPath));
  if (!safePath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }

  fs.readFile(safePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(content);
  });
});

ensureStorage();
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\nDSF Daily Input Local Server running!`);
  console.log(`- Local:   http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`- Wi-Fi:   http://${net.address}:${PORT}`);
      }
    }
  }
  console.log(`Data saved in: ${DATA_FILE}\n`);
});
