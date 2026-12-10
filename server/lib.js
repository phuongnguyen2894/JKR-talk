import crypto from 'node:crypto';
import { emojiMeta } from './emoji.js';
import { pushToUser, PUSH_TYPE_MAP } from './push.js';
import { db, now } from './db.js';
import { provinceById, provinceNameFor, regionByCode, COUNTRY, COUNTRIES, countryByCode, isIntlCountry, CONTINENTS, countryTag } from './geo.js';
import { subdivisionOf, subdivisionName } from './geo_sea.js';
import { nt, regionNameFor, trendNameFor } from './i18n.js';
import { topicTexts } from './translate.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const bad = (m) => new HttpError(400, m);
export const forbidden = (m = 'Bạn không có quyền thực hiện thao tác này') => new HttpError(403, m);
export const notFound = (m = 'Không tìm thấy') => new HttpError(404, m);

// ---- mật khẩu / token ---------------------------------------------------------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const h = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${h}`;
}
export const MAX_PASSWORD = 200;
// so mật khẩu với một mã băm giả khi không có tài khoản: thời gian trả lời như nhau, không đoán được email nào đã đăng ký
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));
export function checkPassword(pw, stored) {
  if (typeof pw !== 'string' || pw.length > MAX_PASSWORD) return false;
  const [salt, h] = String(stored || DUMMY_HASH).split(':');
  if (!salt || !h) return false;
  const a = Buffer.from(h, 'hex');
  const b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export const randomToken = (n = 32) => crypto.randomBytes(n).toString('base64url');

// ---- rate limit đơn giản trong bộ nhớ ----------------------------------------
const buckets = new Map();
export function rateLimit(key, max, windowMs) {
  const t = Date.now();
  const b = buckets.get(key) || { n: 0, reset: t + windowMs };
  if (t > b.reset) {
    b.n = 0;
    b.reset = t + windowMs;
  }
  b.n++;
  buckets.set(key, b);
  if (b.n > max) throw new HttpError(429, 'Thao tác quá nhanh, vui lòng thử lại sau');
}
setInterval(() => {
  const t = Date.now();
  for (const [k, b] of buckets) if (t > b.reset) buckets.delete(k);
}, 60_000).unref();

// ---- user -------------------------------------------------------------------
export const AVATAR_COUNT = 6;

export function getUser(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

export function locationOf(u) {
  const c = countryByCode(u.country) || countryByCode(COUNTRY.code);
  if (c.code !== COUNTRY.code) { // nước khác: quốc gia + tỉnh/thành (nếu đã chọn)
    const s = u.subdivision ? subdivisionOf(c.code, u.subdivision) : null;
    return { country: c.name, countryCode: c.code, countryNames: c.names, province: s?.name || null, ...(s?.th ? { provinceNames: { th: s.th } } : {}), region: null };
  }
  const p = provinceById(u.province_id);
  const r = p && regionByCode(p.region);
  return { country: c.name, countryCode: c.code, countryNames: c.names, province: p?.name || null, ...(p ? { provinceNames: p.names } : {}), region: r?.name || null, regionCode: p?.region || null };
}

// Đa quốc gia đã mở cho mọi người (từ 2026-11-30): không còn công tắc chỉ Admin thấy.
// Giữ để các chỗ gọi cũ không phải sửa: không còn nhóm quốc gia nào bị ẩn
export const groupHidden = () => false;
// Tên nhóm quốc gia theo ngôn ngữ người xem
export function groupNameFor(g, lang) {
  if (g.type === 'trend') return trendNameFor(lang);
  if (g.type === 'topic') return topicTexts(g, lang).name;
  if (g.type === 'hot') return ({ vi: 'Chủ đề hot', en: 'Hot topics', th: 'หัวข้อมาแรง', zh: '热门话题', es: 'Temas populares', pt: 'Tópicos em alta' })[lang] || g.name;
  if (g.type === 'global') return ({ vi: 'Toàn cầu', en: 'Global', th: 'ทั่วโลก', zh: '全球', es: 'Global', pt: 'Global' })[lang] || g.name;
  if (g.type === 'continent') return CONTINENTS[g.short]?.[lang] || g.name;
  if (g.type === 'region') return regionNameFor(String(g.key || '').split(':').pop(), lang, g.name);
  if (g.type === 'country') return countryByCode(g.key)?.names[lang] || g.name;
  if (g.type === 'province') {
    const [cc, , slug] = String(g.key || '').split(':');
    const s = cc && cc !== COUNTRY.code ? subdivisionOf(cc, slug) : null;
    if (s) return subdivisionName(s, lang); // tỉnh Thái: người dùng ไทย thấy tên tiếng Thái
    if (cc === COUNTRY.code) { const p = provinceById(slug); if (p) return provinceNameFor(p, lang); } // tỉnh/thành Việt Nam
  }
  return g.name;
}
// Danh sách quốc gia ai cũng chọn được: mọi nước trên thế giới
export const countriesFor = () => COUNTRIES;

// Nơi ở (tỉnh/thành + quốc gia): chỉ bạn bè đã kết bạn, chưa chặn nhau, và người đó đang bật chia sẻ mới thấy.
// Nước khác Việt Nam chưa có cấp tỉnh/thành nên chỉ trả quốc gia.
export function friendLocation(u, viewerId) {
  if (!u || !viewerId || u.id === viewerId || !u.share_location || u.status === 'deleted') return undefined;
  if (!areFriends(viewerId, u.id) || isBlockedEither(viewerId, u.id)) return undefined;
  const l = locationOf(u);
  return { province: l.province || undefined, provinceNames: l.provinceNames, country: l.country, countryNames: l.countryNames };
}

// Thông tin công khai của một người dùng (không lộ email, chỉ tới cấp tỉnh/thành)
export function publicUser(u, viewerId) {
  if (!u) return { id: 0, displayName: 'Người dùng đã xóa', avatarColor: 0, deleted: true };
  if (u.status === 'deleted')
    return { id: u.id, displayName: 'Người dùng đã xóa', avatarColor: 0, deleted: true };
  const out = {
    id: u.id,
    displayName: u.display_name,
    avatarColor: u.avatar_color,
    avatarUrl: u.avatar_url,
    language: u.language,
    isAdmin: u.role === 'admin',
    staff: u.role === 'admin' ? (u.is_super ? 'super' : 'admin') : null, // vai trò toàn hệ thống (hiện huy hiệu + màu tên)
    level: u.lvl || 0, // cấp bậc (0 = chưa có cấp)
    frame: u.frame || null, // khung avatar đang dùng ('shop:3', 'title:1'...)
    nameColor: u.name_color || null, // màu tên đang dùng
    country: u.country || null, // nước chọn lúc đăng ký: hiện cờ cạnh tên trong chat (chỉ cấp nước, không có tỉnh/thành)
  };
  if (viewerId) out.online = presenceVisible(u, viewerId) ? isOnline(u.id) : undefined;
  return out;
}

// Đổi quốc gia: ít nhất 90 ngày giữa hai lần, tính cả từ lúc tạo tài khoản. Tài khoản chưa có mốc riêng (đổi trước khi có luật này):
// lấy lần đổi vị trí gần nhất hoặc ngày tạo tài khoản.
export const COUNTRY_CHANGE_COOLDOWN = 90 * 24 * 3600 * 1000;
export const countryChangedAt = (u) => u.country_changed_at ?? Math.max(u.created_at || 0, u.home_changed_at || 0);
export function selfUser(u) {
  const base = publicUser(u);
  return {
    ...base,
    location: locationOf(u), // chỉ chính chủ (và admin) mới thấy vị trí
    email: u.email,
    provinceId: u.province_id,
    country: u.country || 'VN', // mã quốc gia nhà
    subdivision: u.subdivision || null, // tỉnh/thành của nước ngoài Việt Nam
    verified: !!u.verified,
    role: u.role,
    isSuper: u.role === 'admin' && !!u.is_super,
    friendPolicy: u.friend_policy,
    showOnline: !!u.show_online,
    shareLocation: !!u.share_location,
    newsPush: !!u.news_push,
    hideSuggestions: !!u.hide_suggestions,
    greetOff: !!u.greet_off,
    coins: u.coins || 0,
    balance: Math.max(0, (u.coins || 0) - (u.coins_spent || 0) + (u.game_net || 0)),
    homeChangedAt: u.home_changed_at,
    countryChangeFrom: u.role === 'admin' ? null : countryChangedAt(u) + COUNTRY_CHANGE_COOLDOWN, // từ lúc này mới được đổi quốc gia
    introPending: !u.intro_state && !u.is_super && (u.created_at || 0) > Date.now() - 7 * 86400_000, // mới đăng ký (7 ngày), chưa giới thiệu bản thân
  };
}

function presenceVisible(target, viewerId) {
  if (!target.show_online) return false;
  const v = getUser(viewerId);
  return !!v?.show_online;
}

// ---- bạn bè / chặn ----------------------------------------------------------
export const pair = (x, y) => (x < y ? [x, y] : [y, x]);
export function areFriends(x, y) {
  const [a, b] = pair(x, y);
  return !!db.prepare('SELECT 1 FROM friends WHERE a = ? AND b = ?').get(a, b);
}
export function isBlockedEither(x, y) {
  return !!db
    .prepare('SELECT 1 FROM blocks WHERE (blocker = ? AND blocked = ?) OR (blocker = ? AND blocked = ?)')
    .get(x, y, y, x);
}
export function shareGroup(x, y) {
  return !!db
    .prepare(
      `SELECT 1 FROM members m1 JOIN members m2 ON m1.group_id = m2.group_id
       JOIN groups g ON g.id = m1.group_id
       WHERE m1.user_id = ? AND m2.user_id = ? AND g.type != 'dm' LIMIT 1`
    )
    .get(x, y);
}

// ---- group ------------------------------------------------------------------
export const getGroup = (id) => db.prepare('SELECT * FROM groups WHERE id = ?').get(id);
export const getMember = (gid, uid) =>
  db.prepare('SELECT * FROM members WHERE group_id = ? AND user_id = ?').get(gid, uid);
export const memberIds = (gid) =>
  db.prepare('SELECT user_id FROM members WHERE group_id = ?').all(gid).map((r) => r.user_id);

export function addMember(gid, uid, role = 'member') {
  db.prepare(
    `INSERT OR IGNORE INTO members (group_id, user_id, role, rules_ack, joined_at, last_read_id)
     VALUES (?,?,?,?,?, COALESCE((SELECT MAX(id) FROM messages WHERE group_id = ?),0))`
  ).run(gid, uid, role, 0, now(), gid);
  // người tạo nhóm riêng luôn là admin của nhóm (kể cả khi vào lại)
  db.prepare("UPDATE members SET role = 'admin' WHERE group_id = ? AND user_id = ? AND EXISTS (SELECT 1 FROM groups WHERE id = ? AND type = 'private' AND created_by = ?)").run(gid, uid, gid, uid);
}
export const removeMember = (gid, uid) =>
  db.prepare('DELETE FROM members WHERE group_id = ? AND user_id = ?').run(gid, uid);

// Quyền Admin (toàn hệ thống): gồm Admin hệ thống và Admin
export function isSystemAdmin(uid) {
  return getUser(uid)?.role === 'admin';
}
// Admin hệ thống: cấp cao nhất
export function isSuper(uid) {
  const u = getUser(uid);
  return u?.role === 'admin' && !!u.is_super;
}

// Được đăng vào "Đẩy trend": admin hệ thống hoặc mod của bất kỳ nhóm công khai nào
// Hiện tại: mọi người đăng thẳng, không cần duyệt. Đặt TREND_REVIEW=1 để bật lại duyệt bài cho người dưới cấp 3
export function canPostTrend(uid) {
  if (process.env.TREND_REVIEW !== '1') return true;
  if (isSystemAdmin(uid)) return true;
  if ((getUser(uid)?.lvl || 0) >= 3) return true; // từ cấp 3 (Tím Mộng Mơ) được gửi link vào Đẩy trend
  return !!db.prepare("SELECT 1 FROM members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ? AND m.role = 'mod' AND g.type IN ('country','region','province') LIMIT 1").get(uid);
}

export function log(actor, action, { target, group, message, reason } = {}) {
  db.prepare(
    'INSERT INTO mod_logs (actor_id, action, target_user_id, group_id, message_id, reason, created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(actor, action, target ?? null, group ?? null, message ?? null, reason ?? null, now());
}

// ---- realtime hub -----------------------------------------------------------
const sockets = new Map(); // userId -> Set<ws>
export const hub = {
  add(uid, ws) {
    if (!sockets.has(uid)) sockets.set(uid, new Set());
    sockets.get(uid).add(ws);
  },
  remove(uid, ws) {
    const s = sockets.get(uid);
    if (!s) return;
    s.delete(ws);
    if (!s.size) sockets.delete(uid);
  },
  send(uid, event) {
    const s = sockets.get(uid);
    if (!s) return;
    const data = JSON.stringify(event);
    for (const ws of s) if (ws.readyState === 1) ws.send(data);
  },
  sendMany(uids, event) {
    for (const uid of uids) this.send(uid, event);
  },
};
export const isOnline = (uid) => sockets.has(uid);
export const onlineUserIds = () => [...sockets.keys()]; // người dùng đang mở kết nối realtime

// Thông báo trong app (đẩy realtime nếu đang online)
// text: chuỗi, hoặc [khoá, biến] để viết theo ngôn ngữ của người nhận (xem i18n.js).
// Biến là một nhóm (vd. { g: group }) thì hiện tên nhóm theo ngôn ngữ người nhận; { gq: group } là tên nhóm trong ngoặc kép.
// Thông báo dạng [khoá, biến] được lưu kèm mẫu (cột tpl) để lúc xem lại viết theo ngôn ngữ hiện tại của người dùng.
const isGroupRow = (x) => !!x && typeof x === 'object' && 'type' in x && 'name' in x && 'id' in x;
// biến để lưu: nhóm → { $g: id, n: tên gốc }
function packVars(vars = {}) {
  const o = {};
  for (const [k, x] of Object.entries(vars || {})) o[k] = isGroupRow(x) ? { $g: x.id, n: x.name } : x;
  return o;
}
function unpackVars(vars = {}, lang) {
  const v = {};
  for (const [k, x] of Object.entries(vars || {})) {
    if (x && typeof x === 'object' && '$g' in x) {
      const g = db.prepare('SELECT * FROM groups WHERE id = ?').get(x.$g);
      v[k] = g ? groupNameFor(g, lang) : x.n;
    } else if (isGroupRow(x)) v[k] = groupNameFor(x, lang);
    else v[k] = x;
  }
  if (v.gq !== undefined) { v.g = `"${v.gq}"`; delete v.gq; }
  return v;
}
export function renderNotice(tpl, lang) {
  return nt(tpl[0], lang, unpackVars(tpl[1], lang));
}
// Chữ của một thông báo đã lưu theo ngôn ngữ của người xem (thông báo cũ không có mẫu thì dùng chữ đã lưu)
export function noticeText(n, lang) {
  if (!n.tpl) return n.text;
  try { return renderNotice(JSON.parse(n.tpl), lang); } catch { return n.text; }
}
export function notify(uid, type, text, opts = {}) {
  const lang = getUser(uid)?.language || 'vi';
  let tpl = null;
  if (Array.isArray(text)) { tpl = JSON.stringify([text[0], packVars(text[1])]); text = renderNotice([text[0], text[1] || {}], lang); }
  if (Array.isArray(opts.pushBody)) opts = { ...opts, pushBody: renderNotice([opts.pushBody[0], opts.pushBody[1] || {}], lang) };
  const r = db
    .prepare('INSERT INTO notifications (user_id, type, text, created_at, url, msg_id, tpl) VALUES (?,?,?,?,?,?,?)')
    .run(uid, type, text, now(), opts.url || null, opts.msgId || null, tpl);
  hub.send(uid, {
    type: 'notification',
    notification: { id: Number(r.lastInsertRowid), type, text, read: false, createdAt: now(), url: opts.url || null, msgId: opts.msgId || null },
  });
  const kind = PUSH_TYPE_MAP[type];
  // opts.force: gửi push cả khi đang có kết nối mở (app chạy nền trên điện thoại vẫn giữ kết nối nên bị tính là đang online)
  if (kind && (opts.force || !isOnline(uid))) pushToUser(uid, kind, { body: opts.pushBody || text, url: opts.url || '/', tag: opts.tag });
}
// Chỉ gửi thông báo đẩy (không lưu vào danh sách thông báo), bỏ qua nếu người dùng đang mở app
export function pushOnly(uid, kind, payload) {
  if (Array.isArray(payload.body)) payload = { ...payload, body: renderNotice([payload.body[0], payload.body[1] || {}], getUser(uid)?.language || 'vi') }; // [khoá, biến]: viết theo ngôn ngữ người nhận
  if (!isOnline(uid)) pushToUser(uid, kind, payload);
}

// ---- tin nhắn ---------------------------------------------------------------
// Danh sách ảnh của tin (tối đa 4); tin cũ chỉ có image_url
export function msgImages(m) {
  try { if (m.images) { const a = JSON.parse(m.images); if (Array.isArray(a) && a.length) return a; } } catch { /* dùng cột cũ */ }
  return m.image_url ? [m.image_url] : [];
}
// Tin chuyển tiếp: tên nhóm nguồn theo từng ngôn ngữ (người xem chọn theo ngôn ngữ của mình).
// Tin cũ chỉ lưu tên gốc: tìm lại nhóm theo tên.
const FWD_LANGS = ['vi', 'en', 'th', 'zh', 'es', 'pt'];
function fwdDto(raw) {
  if (!raw) return null;
  let f; try { f = JSON.parse(raw); } catch { return null; }
  if (!f || !f.group) return f;
  const g = f.gid ? db.prepare('SELECT * FROM groups WHERE id = ?').get(f.gid)
    : db.prepare("SELECT * FROM groups WHERE name = ? AND type NOT IN ('dm','private') ORDER BY id LIMIT 1").get(f.group);
  if (!g) return f;
  return { ...f, groupNames: Object.fromEntries(FWD_LANGS.map((l) => [l, groupNameFor(g, l)])) };
}
export function messageDto(m, viewerId) {
  const author = getUser(m.user_id);
  let reply = null;
  if (m.reply_to) {
    const r = db.prepare('SELECT * FROM messages WHERE id = ?').get(m.reply_to);
    if (r) {
      const ra = getUser(r.user_id);
      reply = {
        id: r.id,
        body: r.deleted ? '' : r.body.slice(0, 120),
        deleted: !!r.deleted,
        hasImage: !!r.image_url && !r.deleted,
        displayName: publicUser(ra).displayName,
      };
    }
  }
  const member = getMember(m.group_id, m.user_id);
  // tin chuyển tiếp: tim được tính chung cho tin gốc
  const rootId = m.fwd_id || m.id;
  const rootGone = m.fwd_id ? !db.prepare('SELECT 1 FROM messages WHERE id = ? AND deleted = 0').get(rootId) : false;
  // mỗi react (tim hoặc emoji) tính như một tim
  const rx = rootGone || m.deleted ? [] : db.prepare('SELECT emoji, COUNT(*) c, MAX(user_id = ?) mine FROM reactions WHERE message_id = ? GROUP BY emoji ORDER BY MIN(created_at)').all(viewerId || 0, rootId);
  const reactions = rx.map((r) => ({ emoji: r.emoji, count: r.c, mine: !!r.mine, ...(r.emoji.startsWith('e:') ? { custom: emojiMeta(r.emoji) } : {}) }));
  const hearts = reactions.reduce((n, r) => n + r.count, 0);
  const hearted = reactions.some((r) => r.emoji === 'heart' && r.mine);
  return {
    hearts: m.deleted ? 0 : hearts,
    hearted,
    reactions,
    id: m.id,
    groupId: m.group_id,
    ...(m.tag ? { tag: m.tag } : {}),
    user: publicUser(author),
    modRole: member?.role === 'mod' ? 'mod' : member?.role === 'admin' ? 'admin' : null,
    body: m.deleted ? '' : m.body,
    imageUrl: m.deleted ? null : m.image_url,
    imageUrls: m.deleted ? [] : msgImages(m),
    preview: m.deleted || !m.preview || m.preview === '0' ? null : JSON.parse(m.preview),
    deleted: !!m.deleted,
    fwd: fwdDto(m.fwd),
    mentionAll: !m.deleted && !!m.mention_all,
    mentionCountries: m.deleted || !m.mention_countries ? [] : JSON.parse(m.mention_countries).map((code) => ({ code, tag: countryTag(code) })),
    commentCount: db.prepare("SELECT COUNT(*) c FROM comments WHERE kind = 'msg' AND target_id = ?").get(m.id).c,
    mentions: m.deleted || !m.mentions ? [] : JSON.parse(m.mentions).map((id) => publicUser(getUser(id))).filter((u) => !u.deleted).map((u) => ({ id: u.id, displayName: u.displayName })),
    reply,
    createdAt: m.created_at,
  };
}
