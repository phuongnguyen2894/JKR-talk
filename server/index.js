import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { db, now, liveSession, homeGroupIds, nameKey, trendGroupId, globalGroupId, continentGroupId } from './db.js';
import { provinceById, countryByCode } from './geo.js';
import { api, UPLOAD_DIR } from './routes.js';
import { startRetention } from './retention.js';
import { sweepUntranslated, warmKeys, topicTexts } from './translate.js';
import { hub, hashPassword, getUser, addMember, groupNameFor } from './lib.js';
import { nt } from './i18n.js';
import { shareKey } from './secrets.js';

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
// chỉ tin đúng 1 proxy (Caddy) đứng trước: lấy IP thật do Caddy ghi, khách không tự khai IP giả qua X-Forwarded-For để lách giới hạn đăng nhập
app.set('trust proxy', process.env.TRUST_PROXY === '1' ? 1 : false);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' ws: wss:; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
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
  const g = Number.isInteger(id) && id > 0 ? db.prepare("SELECT id, name, description FROM groups WHERE id = ? AND type = 'topic' AND approved_at IS NOT NULL").get(id) : null;
  if (!g) return res.redirect(302, '/#/hot');
  const members = db.prepare('SELECT COUNT(*) c FROM members WHERE group_id = ?').get(g.id).c;
  const origin = `${req.protocol}://${req.get('host')}`;
  const target = `/#/g/${g.id}?s=${shareKey(g.id)}`;
  // tên và mô tả chủ đề theo ngôn ngữ người xem (bản dịch có sẵn), chữ còn lại cũng theo ngôn ngữ đó
  const lang = viewerLang(req), tx = topicTexts(g, lang);
  const title = `${tx.name} · JKR talks`;
  const desc = nt('tpDesc', lang, { d: tx.description ? `${tx.description} · ` : '', n: members });
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(`<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEsc(title)}</title>
<meta name="description" content="${htmlEsc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="JKR talks">
<meta property="og:title" content="${htmlEsc(title)}"><meta property="og:description" content="${htmlEsc(desc)}">
<meta property="og:url" content="${htmlEsc(origin + req.originalUrl)}"><meta property="og:image" content="${htmlEsc(origin)}/icons/icon-512.png">
<meta name="twitter:card" content="summary">
<meta http-equiv="refresh" content="0;url=${target}">
</head><body style="font-family:system-ui,sans-serif;padding:24px"><p>${nt('tpOpening', lang, { n: `<b>${htmlEsc(tx.name)}</b>` })} <a href="${target}">${htmlEsc(nt('tpClick', lang))}</a></p></body></html>`);
});
// ---- trang chia sẻ: /m/:id (một tin ở nhóm công khai) và /j/:id (nhóm fan theo nước) ----
// Ngôn ngữ theo trình duyệt người xem (Accept-Language), mặc định tiếng Anh vì người xem có thể ở bất kỳ nước nào.
const SHARE_MSG_TYPES = ['trend', 'country', 'region', 'province', 'topic', 'hot']; // các nhóm khách đã đọc được
const viewerLang = (req) => req.acceptsLanguages('vi', 'en', 'th', 'zh', 'es', 'pt') || 'en';
function sharePage(req, { lang, title, desc, image, bodyHtml, target, big, openKey }) {
  const origin = `${req.protocol}://${req.get('host')}`;
  const img = image ? origin + image : `${origin}/icons/icon-512.png`;
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${htmlEsc(title)}</title>
<meta name="description" content="${htmlEsc(desc)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="JKR talks">
<meta property="og:title" content="${htmlEsc(title)}"><meta property="og:description" content="${htmlEsc(desc)}">
<meta property="og:url" content="${htmlEsc(origin + req.originalUrl)}"><meta property="og:image" content="${htmlEsc(img)}">
<meta name="twitter:card" content="${big ? 'summary_large_image' : 'summary'}">
<link rel="icon" href="/icons/icon-192.png">
</head><body style="margin:0;font-family:Inter,system-ui,-apple-system,'Segoe UI',sans-serif;background:#F7F4FF;color:#1F1B2E">
<main style="max-width:560px;margin:0 auto;padding:24px 16px;display:flex;flex-direction:column;gap:16px">
<a href="/" style="display:flex;align-items:center;gap:10px;color:#1F1B2E;text-decoration:none;font-weight:800;font-size:20px"><span style="width:40px;height:40px;border-radius:12px;background:#5B3FD9;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:16px">JK</span>JKR talks</a>
${bodyHtml}
<a href="${htmlEsc(target)}" style="display:block;text-align:center;background:#5B3FD9;color:#fff;text-decoration:none;font-weight:700;padding:14px;border-radius:12px;font-size:16px">${htmlEsc(nt(openKey || (target.includes('?m=') ? 'smOpen' : 'ciOpen'), lang))}</a>
<p style="margin:0;text-align:center;color:#5E5873;font-size:14px">${htmlEsc(nt('smAbout', lang))}</p>
</main></body></html>`;
}
app.get('/m/:id', (req, res) => {
  const id = Number(req.params.id);
  const m = Number.isInteger(id) && id > 0 ? db.prepare('SELECT * FROM messages WHERE id = ? AND deleted = 0').get(id) : null;
  const g = m && db.prepare('SELECT * FROM groups WHERE id = ?').get(m.group_id);
  const u = m && getUser(m.user_id);
  if (!m || !g || !SHARE_MSG_TYPES.includes(g.type) || (g.type === 'topic' && !g.approved_at) || !u || u.status !== 'active') return res.redirect(302, '/');
  const lang = viewerLang(req);
  const gname = groupNameFor(g, lang);
  const text = String(m.body || '').trim();
  let images = [];
  try { images = JSON.parse(m.images || '[]'); } catch { /* bỏ qua */ }
  const image = [m.image_url, ...images].find((x) => typeof x === 'string' && x.startsWith('/uploads/')) || null;
  const title = nt('smTitle', lang, { u: u.display_name });
  const desc = `${text.slice(0, 180) || nt('smPhoto', lang)} · ${nt('smIn', lang, { g: gname })}`;
  const bodyHtml = `<article style="background:#fff;border:1px solid #E3DEF3;border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:10px">
  <div style="display:flex;align-items:center;gap:10px"><span style="width:40px;height:40px;border-radius:50%;background:#5B3FD9;color:#fff;display:inline-flex;align-items:center;justify-content:center;font-weight:700">${htmlEsc([...u.display_name][0] || '?')}</span>
  <div style="display:flex;flex-direction:column"><b>${htmlEsc(u.display_name)}</b><span style="font-size:13px;color:#5E5873">${htmlEsc(nt('smIn', lang, { g: gname }))}</span></div></div>
  ${text ? `<div style="white-space:pre-wrap;overflow-wrap:anywhere;font-size:16px;line-height:1.5">${htmlEsc(text)}</div>` : ''}
  ${image ? `<img src="${htmlEsc(image)}" alt="" style="max-width:100%;border-radius:12px">` : ''}
</article>`;
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(sharePage(req, { lang, title, desc, image, big: !!image, bodyHtml, target: g.type === 'hot' ? `/#/hot?m=${m.id}&sg=${g.id}&s=${shareKey(g.id)}` : `/#/g/${g.id}?m=${m.id}&s=${shareKey(g.id)}` }));
});
app.get('/j/:id', (req, res) => {
  const id = Number(req.params.id);
  const g = Number.isInteger(id) && id > 0 ? db.prepare("SELECT * FROM groups WHERE id = ? AND type = 'country'").get(id) : null;
  if (!g) return res.redirect(302, '/');
  const lang = viewerLang(req);
  const c = countryByCode(g.key)?.names[lang] || g.name;
  const n = db.prepare("SELECT COUNT(*) c FROM members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND u.status = 'active'").get(g.id).c;
  const title = nt('ciTitle', lang, { c });
  const desc = nt('ciDesc', lang, { c, n });
  const bodyHtml = `<section style="background:#fff;border:1px solid #E3DEF3;border-radius:16px;padding:20px;display:flex;flex-direction:column;gap:8px">
  <b style="font-size:20px">${htmlEsc(title.replace(/ · JKR talks$/, ''))}</b><span style="color:#5E5873;line-height:1.5">${htmlEsc(desc)}</span></section>`;
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(sharePage(req, { lang, title, desc, bodyHtml, target: `/#/g/${g.id}?s=${shareKey(g.id)}` }));
});
// /map: link chia sẻ Bản đồ JKR (khách xem được, có nút tạo tài khoản)
app.get('/map', (req, res) => {
  const lang = viewerLang(req);
  const title = nt('mapTitle', lang), desc = nt('mapDesc', lang);
  const bodyHtml = `<section style="background:#fff;border:1px solid #E3DEF3;border-radius:16px;padding:20px;display:flex;flex-direction:column;gap:8px">
  <b style="font-size:20px">${htmlEsc(title.replace(/ · JKR talks$/, ''))}</b><span style="color:#5E5873;line-height:1.5">${htmlEsc(desc)}</span></section>`;
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(sharePage(req, { lang, title, desc, bodyHtml, target: '/#/map', openKey: 'mapOpen' }));
});
// /trend: link chia sẻ nhóm Đẩy trend (khách đọc được, có thẻ xem trước khi dán vào Messenger, X…)
app.get('/trend', (req, res) => {
  const g = db.prepare("SELECT id FROM groups WHERE type = 'trend' ORDER BY id LIMIT 1").get();
  if (!g) return res.redirect(302, '/');
  const lang = viewerLang(req);
  const title = nt('trTitle', lang), desc = nt('trDesc', lang);
  const bodyHtml = `<section style="background:#fff;border:1px solid #E3DEF3;border-radius:16px;padding:20px;display:flex;flex-direction:column;gap:8px">
  <b style="font-size:20px">${htmlEsc(title.replace(/ · JKR talks$/, ''))}</b><span style="color:#5E5873;line-height:1.5">${htmlEsc(desc)}</span></section>`;
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(sharePage(req, { lang, title, desc, bodyHtml, target: `/#/g/${g.id}?s=${shareKey(g.id)}`, openKey: 'trOpen' }));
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
  const s = liveSession(token);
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
