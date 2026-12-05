import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { db, now, homeGroupIds, nameKey, trendGroupId, globalGroupId, continentGroupId } from './db.js';
import { provinceById } from './geo.js';
import { api, UPLOAD_DIR } from './routes.js';
import { startRetention } from './retention.js';
import { sweepUntranslated, warmKeys } from './translate.js';
import { hub, hashPassword, getUser, addMember } from './lib.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const PROD = process.env.NODE_ENV === 'production';

// ---- tài khoản admin hệ thống (seed) -----------------------------------------
function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || (PROD ? '' : 'admin@jkr.local')).toLowerCase();
  const password = process.env.ADMIN_PASSWORD || (PROD ? '' : 'admin12345');
  if (!email || !password) return;
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return;
  const province = provinceById(1);
  const r = db
    .prepare(`INSERT INTO users (email, pass_hash, display_name, name_key, province_id, role, is_super, verified, created_at) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(email, hashPassword(password), 'Admin JKR', nameKey('Admin JKR'), province.id, 'admin', 1, 1, now());
  for (const gid of [continentGroupId('VN'), ...homeGroupIds(province), trendGroupId(), globalGroupId()]) addMember(gid, Number(r.lastInsertRowid));
  console.log(PROD ? `[seed] đã tạo admin: ${email}` : `[seed] admin: ${email} / ${password}`);
}
seedAdmin();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === '1');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' ws: wss:; script-src 'self'; frame-ancestors 'none'"
  );
  next();
});
app.get('/healthz', (_req, res) => {
  try { db.prepare('SELECT 1').get(); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
});
// phiên bản đang chạy: máy khách so sánh để nhắc tải lại khi có bản mới
const APP_VERSION = String(Date.now());
app.use('/api', (_req, res, next) => { res.setHeader('X-App-Version', APP_VERSION); next(); });
app.get('/api/version', (_req, res) => { res.setHeader('Cache-Control', 'no-store'); res.json({ v: APP_VERSION }); }); // app hỏi khi quay lại từ nền
app.use('/api', api);

// ---- link chia sẻ chủ đề: /t/:id → trang nhỏ có thẻ xem trước (Facebook, Messenger, Zalo…) rồi chuyển vào app ----
const htmlEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
app.get('/t/:id', (req, res) => {
  const id = Number(req.params.id);
  const g = Number.isInteger(id) && id > 0 ? db.prepare("SELECT id, name, description FROM groups WHERE id = ? AND type = 'topic'").get(id) : null;
  if (!g) return res.redirect(302, '/#/news');
  const members = db.prepare('SELECT COUNT(*) c FROM members WHERE group_id = ?').get(g.id).c;
  const origin = `${req.protocol}://${req.get('host')}`;
  const target = `/#/g/${g.id}`;
  const title = `${g.name} · JKR talks`;
  const desc = `${g.description ? g.description + ' · ' : ''}Chủ đề thảo luận · ${members} thành viên. Vào đọc và cùng bàn luận về LingOrm.`;
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(`<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEsc(title)}</title>
<meta name="description" content="${htmlEsc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="JKR talks">
<meta property="og:title" content="${htmlEsc(title)}"><meta property="og:description" content="${htmlEsc(desc)}">
<meta property="og:url" content="${htmlEsc(origin + req.originalUrl)}"><meta property="og:image" content="${htmlEsc(origin)}/icons/icon-512.png">
<meta name="twitter:card" content="summary">
<meta http-equiv="refresh" content="0;url=${target}">
</head><body style="font-family:system-ui,sans-serif;padding:24px"><p>Đang mở chủ đề <b>${htmlEsc(g.name)}</b>… <a href="${target}">Bấm vào đây nếu chưa tự chuyển</a>.</p></body></html>`);
});
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '365d', immutable: true, index: false }));
// Bản chạy thật (production) dùng dist/ (đã gộp + nén bằng tools/build.mjs); khi phát triển, khi test thì dùng thẳng public/
const DIST = path.join(__dirname, '..', 'dist');
const WEB_ROOT = (process.env.NODE_ENV === 'production' || process.env.USE_DIST === '1') && fs.existsSync(path.join(DIST, 'index.html')) ? DIST : path.join(__dirname, '..', 'public');
// assets/ có mã băm trong tên file: nội dung không bao giờ đổi nên cho trình duyệt lưu 1 năm, không cần hỏi lại máy chủ
app.use('/assets', express.static(path.join(WEB_ROOT, 'assets'), { maxAge: '365d', immutable: true, index: false }));
// File của bản cũ đã bị xóa (trang cũ còn lưu trên máy, hay gặp ở app đã cài trên Android): thay vì 404 làm app đứng ở màn hình chờ,
// trả về đoạn JS tự tải lại trang bằng địa chỉ mới (tối đa 2 lần mỗi phiên để không lặp mãi)
const STALE_JS = "(function(){try{var k='jkr_stale',n=+(sessionStorage.getItem(k)||0);if(n>=2)return;sessionStorage.setItem(k,String(n+1));var q=new URLSearchParams(location.search);q.set('_r',Date.now().toString(36));location.replace(location.pathname+'?'+q+location.hash)}catch(e){location.reload()}})();";
app.use('/assets', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (/\.js$/.test(req.path)) return res.type('js').send(STALE_JS);
  res.status(404).end();
});
app.use(express.static(WEB_ROOT, { setHeaders: (res, f) => { if (/.(js|html|css|webmanifest)$/.test(f)) res.setHeader('Cache-Control', 'no-cache'); } }));

const server = http.createServer(app);

// ---- WebSocket realtime --------------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws, req) => {
  const token = new URL(req.url, 'http://x').searchParams.get('token');
  const s = token && db.prepare('SELECT user_id FROM sessions WHERE token = ?').get(token);
  const u = s && getUser(s.user_id);
  if (!u || u.status !== 'active') return ws.close(4001, 'unauthorized');
  hub.add(u.id, ws);
  ws.on('close', () => hub.remove(u.id, ws));
  ws.on('error', () => {});
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
});
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) ws.terminate();
    else {
      ws.isAlive = false;
      ws.ping();
    }
  }
}, 30_000).unref();

// ---- sao lưu SQLite hằng ngày (giữ 7 bản gần nhất) + tắt máy an toàn ----------------
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(process.cwd(), 'data', 'backups');
function backup() {
  if (process.env.DB_FILE === ':memory:') return;
  try {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const file = path.join(BACKUP_DIR, `jkr-${new Date().toISOString().slice(0, 10)}.db`);
    fs.rmSync(file, { force: true });
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const old = fs.readdirSync(BACKUP_DIR).filter((f) => /^jkr-.*\.db$/.test(f)).sort().slice(0, -7);
    for (const f of old) fs.rmSync(path.join(BACKUP_DIR, f), { force: true });
    console.log('[backup] ok', file);
  } catch (e) { console.error('[backup] lỗi', e.message); }
}
startRetention(UPLOAD_DIR);
if (process.env.NODE_ENV === 'production') {
  setTimeout(backup, 60_000).unref();
  setInterval(backup, 24 * 3600_000).unref();
}
function shutdown() {
  console.log('Đang tắt máy chủ…');
  for (const ws of wss.clients) ws.close(1001, 'server restart');
  server.close(() => { try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch {} process.exit(0); });
  setTimeout(() => process.exit(0), 8000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(PORT, () => { console.log(`JKR talks chạy tại http://localhost:${PORT}`); sweepUntranslated(); setTimeout(warmKeys, 3000).unref(); setInterval(() => { try { sweepUntranslated(); } catch { /* bỏ qua */ } }, 30 * 60_000).unref(); }); // dịch bù định kỳ mỗi 30 phút (bài 60 ngày qua)
