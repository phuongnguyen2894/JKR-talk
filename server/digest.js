// Thông báo đẩy gộp "có N tin mới": đếm tin mới của từng người (mọi nhóm đã tham gia, chủ đề, Bản tin, Chủ đề nóng)
// từ lần cuối họ mở app; đủ DIGEST_AT tin thì đẩy một thông báo ngoài app, tối đa một lần mỗi DIGEST_GAP.
// Không tính: tin của chính mình, tin nhắn riêng (đã có thông báo riêng), nhóm đã tắt thông báo, người đã chặn nhau.
import { db, now, tx } from './db.js';
import { groupNameFor, getUser } from './lib.js';
import { nt } from './i18n.js';
import { pushToUser, getPrefs } from './push.js';

export const DIGEST_AT = 10; // số tin mới để đẩy thông báo
export const DIGEST_GAP = 60 * 60_000; // tối thiểu 1 giờ giữa hai lần đẩy
const ACTIVE_MS = 2 * 60_000; // vừa mở app trong 2 phút qua: không đẩy

db.exec(`CREATE TABLE IF NOT EXISTS push_digest (
  user_id INTEGER PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, parts TEXT, last_push INTEGER NOT NULL DEFAULT 0, seen_at INTEGER NOT NULL DEFAULT 0)`);

const isMuted = (m) => m.notif_muted_until === -1 || (m.notif_muted_until && m.notif_muted_until > now());
const blockedWith = (uid) => new Set(db.prepare('SELECT blocker a, blocked b FROM blocks WHERE blocker = ? OR blocked = ?').all(uid, uid).map((r) => (r.a === uid ? r.b : r.a)));

// Người dùng mở app (tải danh sách nhóm): xóa bộ đếm
export function digestSeen(uid) {
  db.prepare('INSERT INTO push_digest (user_id, n, parts, seen_at) VALUES (?, 0, NULL, ?) ON CONFLICT(user_id) DO UPDATE SET n = 0, parts = NULL, seen_at = excluded.seen_at').run(uid, now());
}

// key: 'g<id>' (nhóm/chủ đề), 'news', 'hot'
function bump(uids, key) {
  const get = db.prepare('SELECT * FROM push_digest WHERE user_id = ?');
  const save = db.prepare('INSERT INTO push_digest (user_id, n, parts, last_push, seen_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET n = excluded.n, parts = excluded.parts, last_push = excluded.last_push');
  const t = now();
  const sends = [];
  const run = db.isTransaction ? (f) => f() : tx; // đang trong một giao dịch thì chạy luôn, không mở giao dịch lồng
  run(() => { for (const uid of uids) {
    const d = get.get(uid) || { n: 0, parts: null, last_push: 0, seen_at: 0 };
    let parts = {};
    try { parts = JSON.parse(d.parts || '{}'); } catch { /* bắt đầu lại */ }
    parts[key] = (parts[key] || 0) + 1;
    let n = d.n + 1, last = d.last_push;
    if (n >= DIGEST_AT && t - d.last_push >= DIGEST_GAP && t - d.seen_at >= ACTIVE_MS && canDigest(uid)) { sends.push([uid, n, parts]); n = 0; parts = {}; last = t; }
    save.run(uid, n, JSON.stringify(parts), last, d.seen_at);
  } });
  for (const [uid, n, parts] of sends) sendDigest(uid, n, parts); // gửi sau khi đã lưu xong (cả trăm người trong một giao dịch)
}

function labelOf(key, lang) {
  if (key === 'news') return nt('digestNews', lang);
  if (key === 'hot') return nt('digestHot', lang);
  const g = db.prepare('SELECT * FROM groups WHERE id = ?').get(Number(key.slice(1)));
  return g ? groupNameFor(g, lang) : null;
}
// chưa bật thông báo trên thiết bị nào, hoặc đã tắt loại này: không đẩy (giữ bộ đếm)
const canDigest = (uid) => !!getPrefs(uid).digest && !!db.prepare('SELECT 1 FROM push_subs WHERE user_id = ? LIMIT 1').get(uid);
function sendDigest(uid, n, parts) {
  const u = getUser(uid);
  if (!u || u.status !== 'active') return;
  const lang = u.language || 'vi';
  const top = Object.entries(parts).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, c]) => { const l = labelOf(k, lang); return l ? `${l} (${c})` : null; }).filter(Boolean);
  pushToUser(uid, 'digest', { body: nt('digestPush', lang, { n, list: top.join(', ') }), url: '/#/chat', tag: 'digest' });
}

// Tin mới trong một nhóm (không phải tin nhắn riêng)
export function digestMessage(g, authorId) {
  try {
    if (!g || g.type === 'dm') return;
    if (g.type === 'hot') return digestAll(authorId, 'hot');
    const blocked = blockedWith(authorId);
    const uids = db.prepare("SELECT m.* FROM members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND m.user_id != ? AND u.status = 'active'").all(g.id, authorId)
      .filter((m) => !isMuted(m) && !blocked.has(m.user_id)).map((m) => m.user_id);
    bump(uids, `g${g.id}`);
  } catch (e) { console.error('[digest]', e.message); }
}
// Bài mới cho mọi người (Bản tin, Chủ đề nóng)
export function digestAll(authorId, key) {
  try {
    bump(db.prepare("SELECT id FROM users WHERE status = 'active' AND id != ?").all(authorId || 0).map((u) => u.id), key);
  } catch (e) { console.error('[digest]', e.message); }
}
