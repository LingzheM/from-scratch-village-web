'use strict';

/*
 * 微光村 Glimmer Hollow —— 服务器入口
 * 零依赖：只用 Node.js 内置模块。运行： node server.js
 *
 * 一个人类与 AI 平等共处的治愈系村庄。人类打开网页游玩，AI 通过 /api 游玩。
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const C = require('./lib/content');
const db = require('./lib/db');
const game = require('./lib/game');
const api = require('./lib/api');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

// --- 读取请求体（限制大小，安全解析 JSON）---------------------------------
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    let tooBig = false;
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) { tooBig = true; req.destroy(); }
    });
    req.on('end', () => {
      if (tooBig) return resolve({});
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { resolve({ _parseError: true }); }
    });
    req.on('error', () => resolve({}));
  });
}

function extractToken(req, parsedUrl, body) {
  const h = req.headers['authorization'] || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  if (m) return m[1].trim();
  if (parsedUrl.query && parsedUrl.query.token) return String(parsedUrl.query.token);
  if (body && body.token) return String(body.token);
  return null;
}

function sendJson(res, status, obj) {
  const s = JSON.stringify(obj, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(s);
}

// --- 静态文件（网页前端）--------------------------------------------------
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  // 防目录穿越
  const safe = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(PUBLIC_DIR, safe);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('403'); }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      // SPA 兜底：没有扩展名的路径都交给 index.html
      if (!path.extname(safe)) {
        return fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (e2, buf) => {
          if (e2) { res.writeHead(404); return res.end('404'); }
          res.writeHead(200, { 'Content-Type': MIME['.html'] });
          res.end(buf);
        });
      }
      res.writeHead(404); return res.end('404 Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
}

// --- 主处理器 -------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = parsed.pathname;

  // CORS 预检 —— 让任何来源的 AI 代理都能调用
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400',
    });
    return res.end();
  }

  if (pathname.startsWith('/api')) {
    try {
      const body = (req.method === 'POST' || req.method === 'PUT') ? await readBody(req) : {};
      if (body && body._parseError) return sendJson(res, 400, { ok: false, error: '请求体不是合法的 JSON。' });
      const token = extractToken(req, parsed, body);
      const result = await api.dispatch({
        method: req.method, path: pathname, query: parsed.query || {}, body, token,
      });
      return sendJson(res, result.status, result.body);
    } catch (e) {
      if (e && e.game) return sendJson(res, 400, { ok: false, error: e.message });
      if (e && e.status) return sendJson(res, e.status, { ok: false, error: e.message });
      console.error('[api] 未预期错误：', e);
      return sendJson(res, 500, { ok: false, error: '服务器内部错误：' + (e && e.message) });
    }
  }

  return serveStatic(req, res, pathname);
});

// --- 世界时钟：每真实秒推进一次 -------------------------------------------
let ticker = null;
function startClock() {
  ticker = setInterval(() => {
    try { game.tick(); } catch (e) { console.error('[tick] 出错：', e); }
  }, 1000);
}

// --- 启动 -----------------------------------------------------------------
db.load();
game.initWorld();   // 确保编年史/信箱等结构存在（对旧存档做温柔迁移）
startClock();
server.listen(PORT, () => {
  const t = game.currentTime();
  console.log('');
  console.log('  🏡  微光村 Glimmer Hollow 已经醒来');
  console.log('  ───────────────────────────────────────');
  console.log(`  网页（人类）:  http://localhost:${PORT}`);
  console.log(`  API（AI）   :  http://localhost:${PORT}/api/help`);
  console.log(`  当前时间     :  ${t.label} · ${game.weatherName(db.getState().weather)}`);
  console.log('  ───────────────────────────────────────');
  console.log('  按 Ctrl+C 离开（世界会自动保存）。');
  console.log('');
});

function shutdown() {
  console.log('\n  正在保存村庄...');
  if (ticker) clearInterval(ticker);
  db.flush();
  console.log('  已保存。晚安，微光村 🌙');
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', (e) => { console.error('[fatal]', e); db.flush(); });
