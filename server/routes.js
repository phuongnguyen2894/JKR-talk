import express from 'express';
import { langOf, trErr, nt } from './i18n.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { db, now, tx, sessionKey, liveSession, homeGroupIds, homeGroupsOf, nameKey, trendGroupId, hotGroupId, globalGroupId } from './db.js';
import { COUNTRY, COUNTRIES, REGIONS, PROVINCES, provinceById, countryByCode, isIntlCountry, countryTag, countryTagsIn } from './geo.js';
import { subdivisionsOf, subdivisionOf } from './geo_sea.js';
import {
  bad, forbidden, notFound, HttpError, hashPassword, checkPassword, MAX_PASSWORD, randomToken, rateLimit,
  getUser, publicUser, selfUser, getGroup, getMember, memberIds, addMember, removeMember, countryChangedAt, COUNTRY_CHANGE_COOLDOWN,
  isSystemAdmin, isSuper, canPostTrend, locationOf, friendLocation, groupHidden, groupNameFor, countriesFor, log, hub, isOnline, onlineUserIds, notify, pushOnly, noticeText, messageDto, areFriends, isBlockedEither, shareGroup, pair,
  AVATAR_COUNT, msgImages,
} from './lib.js';

import { firstUrl, buildPreview, xPostText } from './preview.js';
import { scheduleTranslate, newsTexts, isLang, pingAi, sweepUntranslated, effectiveModel, autoModelInfo, scheduleMsgTranslate, msgTexts, scheduleTopicTranslate, topicTexts, translateText, translateMany, guessLang, aiReady, llmGenerate, purgeBadMsgTranslations } from './translate.js';
import { aiConfig, saveAi, clearAiKey, aiUpdatedAt, AI_DEFAULT_MODEL, maskKey, shareKeyOk } from './secrets.js';
import { track, statsReport, linkVisitor, VID_RE, liveSnapshot } from './stats.js';
import { purgeUserMessages } from './retention.js';
import { digestMessage, digestAll, digestSeen } from './digest.js';
import { mountMuayThai } from './muaythai.js';
import { mountPvp } from './pvp.js';
import { mountPets } from './pets.js';
import { mountTree } from './tree.js';
import { mountCards } from './cards.js';
import { ensureCaptions, moreCaptions, captionFor, recordUse, captionTopics, selectedTopicLabel, setSelectedTopicLabel, sigFor, refreshTopics, tagTopicMap, setTagTopicMap, autoTopicFor, tagLabels } from './captions.js';
import { emojiMeta, EMOJI_LIMIT, EMOJI_MAX_PER_MESSAGE, REACTION_MAX_PER_USER, checkReactionKey, checkEmojiFile, checkEmojiName, addEmoji, countCustomTokens, visibleEmoji, activeEmoji, usageOf } from './emoji.js';
import { statusOf, pendingLevelUp, recompute, touchDaily, onMessage, onHeart, onNewsPost, onTrendClick, award, duplicateTrendLink, missingTrendTag, revokeTrendCoins, TREND_LINK_HOURS, TITLES, normalizeXLink, userTitles, titlesStatus, shopStatus, buyItem, setAppearance, dropTitleRewards } from './levels.js';
import { vapidPublicKey, getPrefs, setPrefs, hasSubscription, saveSubscription, removeSubscription } from './push.js';

export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(process.cwd(), 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const PROD = process.env.NODE_ENV === 'production';
const PRIVATE_LIMIT_DEFAULT = 100;
const PRIVATE_LIMIT_MAX = 200;
const HOME_CHANGE_COOLDOWN = 30 * 24 * 3600 * 1000;
// Đổi QUỐC GIA: ít nhất 3 tháng (90 ngày) giữa hai lần đổi, tính cả từ lúc tạo tài khoản (xem countryChangedAt trong lib.js). Admin không bị giới hạn.
try { db.exec('ALTER TABLE users ADD COLUMN country_changed_at INTEGER'); } catch { /* đã có cột */ }
const DAY = 24 * 3600 * 1000;
const MAX_IMAGE = 2 * 1024 * 1024;

const wrap = (fn) => (req, res, next) => {
  try {
    const r = fn(req, res, next);
    if (r && typeof r.catch === 'function') r.catch(next);
  } catch (e) {
    next(e);
  }
};
const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v) => (Number.isInteger(Number(v)) ? Number(v) : NaN);

export const api = express.Router();
api.use(express.json({ limit: '4mb' }));

// ---- xác thực ----------------------------------------------------------------
function auth(req, _res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const s = liveSession(token);
  if (!s) throw new HttpError(401, 'Vui lòng đăng nhập');
  const u = getUser(s.user_id);
  if (!u || u.status === 'deleted') throw new HttpError(401, 'Tài khoản không tồn tại');
  if (u.status === 'locked') {
    if (u.locked_until && u.locked_until < now()) {
      db.prepare("UPDATE users SET status='active', locked_until=NULL WHERE id=?").run(u.id);
    } else {
      throw new HttpError(403, u.locked_until ? 'Tài khoản đang bị khóa tạm thời' : 'Tài khoản đã bị khóa');
    }
  }
  req.user = u;
  req.token = token;
  next();
}
const adminOnly = (req, _res, next) => {
  if (req.user.role !== 'admin') throw forbidden();
  next();
};
// chỉ Admin hệ thống
const superOnly = (req, _res, next) => {
  if (req.user.role !== 'admin' || !req.user.is_super) throw forbidden('Chỉ Admin hệ thống mới có quyền này');
  next();
};

// ============================================================================
// Công khai: địa lý, đăng ký, đăng nhập
// ============================================================================
const withSubs = (c) => (c.code === COUNTRY.code ? c : { ...c, subdivisions: subdivisionsOf(c.code) }); // nước khác kèm danh sách tỉnh/thành
// dữ liệu địa lý chỉ đổi khi deploy: cho trình duyệt lưu 1 giờ (bỏ X-App-Version để bản lưu cũ không làm hiện nhầm thanh "Có bản mới")
api.get('/geo', (_req, res) => { res.removeHeader('X-App-Version'); res.set('Cache-Control', 'private, max-age=3600'); res.json({ country: COUNTRY, regions: REGIONS, provinces: PROVINCES, countries: COUNTRIES.map(withSubs) }); });

// ---- Chào mừng thành viên mới: giao diện riêng của từng nhóm, không đăng vào khung chat chung ----
db.exec(`CREATE TABLE IF NOT EXISTS welcomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  group_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_welcomes_group_user ON welcomes(group_id, user_id);`);
const WELCOME_TYPES = ['country', 'region', 'province', 'private'];
const NEWCOMER_MS = 7 * 86400_000; // "mới" = tham gia trong 7 ngày qua
const WELCOME_PER_AUTHOR = 3;
// Người xem thấy lời chào tự động bằng ngôn ngữ của mình (tên nhóm theo ngôn ngữ người xem); nội dung lưu trong CSDL là tiếng Việt
const AUTO_WELCOME_RE = /^🎉 Chào mừng (.+) đến với (?:JKR talks|nhóm (.+))! Mọi người cùng chào đón thành viên mới của chúng ta nhé 💜$/s;
const welcomeBodyFor = (body, g, lang) => {
  const m = String(body).match(AUTO_WELCOME_RE);
  if (!m || lang === 'vi') return body;
  return m[2] ? nt('sysWelcomeGroup', lang, { n: m[1], g: groupNameFor(g, lang) }) : nt('sysWelcomeApp', lang, { n: m[1] });
};
const autoWelcomeText = (g, name) => `🎉 Chào mừng ${name} đến với ${g.type === 'country' ? 'JKR talks' : `nhóm ${g.name}`}! Mọi người cùng chào đón thành viên mới của chúng ta nhé 💜`;

// Lời chào tự động của tài khoản Admin hệ thống (nằm trong mục Chào mừng của nhóm, mỗi người một lần ở mỗi nhóm)
function welcomeUser(uid, g) {
  try {
    if (!g || !['country', 'region', 'province'].includes(g.type)) return;
    const bot = db.prepare('SELECT id FROM users WHERE is_super = 1 ORDER BY id LIMIT 1').get();
    if (!bot || bot.id === uid) return;
    if (db.prepare('SELECT 1 FROM welcomes WHERE group_id = ? AND user_id = ? AND author_id = ?').get(g.id, uid, bot.id)) return;
    db.prepare('INSERT INTO welcomes (group_id, user_id, author_id, body, created_at) VALUES (?,?,?,?,?)').run(g.id, uid, bot.id, autoWelcomeText(g, getUser(uid).display_name), now());
    if (g.type === 'country') notify(uid, 'welcome', ['welcome', { g }], { url: `/#/welcome/${g.id}`, tag: `welcome-${g.id}` });
  } catch (e) { console.error('[welcome]', e.message); }
}
// Chuyển các tin chào mừng tự động cũ ra khỏi khung chat chung (một lần)
(function migrateOldWelcomes() {
  if (db.prepare("SELECT 1 FROM app_kv WHERE key = 'welcome_migrated'").get()) return;
  const bot = db.prepare('SELECT id FROM users WHERE is_super = 1 ORDER BY id LIMIT 1').get();
  if (bot) {
    for (const m of db.prepare("SELECT id, group_id, mentions, created_at FROM messages WHERE user_id = ? AND deleted = 0 AND mentions IS NOT NULL AND body LIKE '🎉 Chào mừng @%'").all(bot.id)) {
      let target; try { target = JSON.parse(m.mentions)[0]; } catch { continue; }
      const g = getGroup(m.group_id);
      if (!target || !g) continue;
      db.prepare('INSERT INTO welcomes (group_id, user_id, author_id, body, created_at) VALUES (?,?,?,?,?)').run(g.id, target, bot.id, autoWelcomeText(g, getUser(target)?.display_name || 'bạn mới'), m.created_at);
      db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(m.id);
    }
  }
  db.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES ('welcome_migrated', '1')").run();
})();

(function rewriteAutoWelcomes() {
  if (db.prepare("SELECT 1 FROM app_kv WHERE key = 'welcome_text_v2'").get()) return;
  const bot = db.prepare('SELECT id FROM users WHERE is_super = 1 ORDER BY id LIMIT 1').get();
  if (bot) {
    for (const w of db.prepare("SELECT id, group_id, user_id FROM welcomes WHERE author_id = ? AND body LIKE '%đu LingOrm%'").all(bot.id)) {
      const g = getGroup(w.group_id), u = getUser(w.user_id);
      if (g && u) db.prepare('UPDATE welcomes SET body = ? WHERE id = ?').run(autoWelcomeText(g, u.display_name), w.id);
    }
  }
  db.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES ('welcome_text_v2', '1')").run();
})();

// số thành viên mới chưa được mình chào
function newcomerCount(gid, uid) {
  return db.prepare(`SELECT COUNT(*) c FROM members m JOIN users u ON u.id = m.user_id
    WHERE m.group_id = ? AND m.joined_at > ? AND m.user_id != ? AND u.status = 'active' AND u.is_super = 0
      AND NOT EXISTS (SELECT 1 FROM welcomes w WHERE w.group_id = m.group_id AND w.user_id = m.user_id AND w.author_id = ?)`).get(gid, now() - NEWCOMER_MS, uid, uid).c;
}

api.post(
  '/auth/register',
  wrap((req, res) => {
    rateLimit(`reg:${req.ip}`, Number(process.env.REGISTER_RATE_LIMIT || 10), 3600_000);
    const email = str(req.body.email, 200).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const displayName = str(req.body.displayName, 30);
    const countryCode = typeof req.body.country === 'string' && req.body.country ? req.body.country.toUpperCase() : COUNTRY.code;
    const province = provinceById(req.body.provinceId);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw bad('Email không hợp lệ');
    if (password.length < 8) throw bad('Mật khẩu cần ít nhất 8 ký tự');
    if (password.length > MAX_PASSWORD) throw bad('Mật khẩu quá dài');
    if (req.body.acceptCommunity !== true) throw bad('Bạn cần đồng ý: JKR talks dành cho fan Only LingOrm.');
    if (req.body.passwordConfirm !== undefined && req.body.passwordConfirm !== password) throw bad('Mật khẩu xác nhận không khớp');
    if (displayName.length < 2) throw bad('Tên hiển thị cần ít nhất 2 ký tự');
    if (displayName.includes('@') || displayName.toLowerCase() === email) throw bad('Tên hiển thị không được trùng email');
    const intl = countryCode !== COUNTRY.code;
    if (intl && !isIntlCountry(countryCode)) throw bad('Quốc gia không hợp lệ');
    const sd = intl ? subdivisionOf(countryCode, req.body.subdivision) : null;
    if (intl && subdivisionsOf(countryCode).length && !sd) throw bad('Vui lòng chọn tỉnh/thành');
    if (!intl && !province) throw bad('Vui lòng chọn tỉnh/thành');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw bad('Email này đã được dùng');
    if (db.prepare('SELECT 1 FROM users WHERE name_key = ?').get(nameKey(displayName))) throw bad('Tên hiển thị này đã có người dùng, hãy chọn tên khác');

    const id = tx(() => {
      const r = db
        .prepare(
          `INSERT INTO users (email, pass_hash, display_name, name_key, avatar_color, province_id, verified, created_at, language, country, subdivision)
           VALUES (?,?,?,?,?,?,1,?,?,?,?)`
        )
        .run(email, hashPassword(password), displayName, nameKey(displayName), crypto.randomInt(AVATAR_COUNT), intl ? 0 : province.id, now(), isLang(req.body.language) ? req.body.language : 'vi', countryCode, sd ? sd.code : null);
      const uid = Number(r.lastInsertRowid);
      for (const gid of homeGroupsOf({ country: countryCode, province_id: intl ? 0 : province.id, subdivision: sd?.code })) addMember(gid, uid); // auto-join: Việt Nam đủ 3 group; nước khác: nhóm quốc gia + tỉnh/thành (tạo nhóm khi có người đầu tiên chọn)
      addMember(trendGroupId(), uid); // và nhóm Đẩy trend
      addMember(globalGroupId(), uid); // và nhóm Toàn cầu
      return uid;
    });
    for (const gid of homeGroupsOf({ country: countryCode, province_id: intl ? 0 : province.id, subdivision: sd?.code })) welcomeUser(id, getGroup(gid)); // lời chào tự động ở mục Chào mừng của 3 nhóm
    // không cần xác nhận email: đăng nhập luôn sau khi đăng ký
    const token = randomToken();
    db.prepare('INSERT INTO sessions (token, user_id, created_at, last_used) VALUES (?,?,?,?)').run(sessionKey(token), id, now(), now());
    res.status(201).json({ id, token, user: selfUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id)) });
  })
);

api.post(
  '/auth/login',
  wrap((req, res) => {
    rateLimit(`login:${req.ip}`, Number(process.env.LOGIN_RATE_LIMIT || 20), 600_000);
    const email = str(req.body.email, 200).toLowerCase();
    rateLimit(`login-acct:${email}`, Number(process.env.LOGIN_ACCOUNT_LIMIT || 30), 900_000); // chặn dò mật khẩu một tài khoản từ nhiều IP
    const u = db.prepare("SELECT * FROM users WHERE email = ? AND status != 'deleted'").get(email);
    const pwOk = checkPassword(String(req.body.password || ''), u?.pass_hash); // vẫn băm khi không có tài khoản (thời gian như nhau)
    if (!u || !pwOk) throw new HttpError(401, 'Email hoặc mật khẩu không đúng');
    if (u.status === 'locked' && !(u.locked_until && u.locked_until < now()))
      throw new HttpError(403, u.locked_until ? 'Tài khoản đang bị khóa tạm thời' : 'Tài khoản đã bị khóa');
    if (u.status === 'locked') db.prepare("UPDATE users SET status='active', locked_until=NULL WHERE id=?").run(u.id);
    const token = randomToken();
    db.prepare('INSERT INTO sessions (token, user_id, created_at, last_used) VALUES (?,?,?,?)').run(sessionKey(token), u.id, now(), now());
    res.json({ token, user: selfUser(u) });
  })
);

// ============================================================================
// Khách chưa đăng ký: chỉ đọc nhóm công khai, Đẩy trend, Chủ đề nóng, Bản tin
// ============================================================================
const GUEST_TYPES = ['trend', 'country', 'region', 'province', 'topic'];
const GUEST_MSG_LIMIT = 30;
// Phải đăng nhập mới xem được nội dung (từ 2026-12-02). Đặt GUEST_BROWSE=1 để mở lại chế độ khách xem nhóm công khai, Chủ đề nóng, Bản tin.
const guestLimit = (req, _res, next) => {
  if (process.env.GUEST_BROWSE !== '1') return next(new HttpError(401, 'Vui lòng đăng nhập'));
  rateLimit(`guest:${req.ip}`, 120, 60_000); next();
};
// tin cho khách: chỉ tên + ảnh đại diện người đăng, không có id/online/vị trí
function guestMsg(m, extra = {}) {
  const d = messageDto(m, null);
  return {
    id: d.id, groupId: d.groupId, body: d.body, imageUrl: d.imageUrl, imageUrls: d.imageUrls, preview: d.preview, fwd: d.fwd, reactions: (d.reactions || []).map(({ emoji, count }) => ({ emoji, count })),
    hearts: extra.hearts ?? d.hearts, createdAt: d.createdAt, modRole: d.modRole,
    user: { displayName: d.user.displayName, avatarColor: d.user.avatarColor, avatarUrl: d.user.avatarUrl, deleted: d.user.deleted, staff: d.user.staff, level: d.user.level, frame: d.user.frame, nameColor: d.user.nameColor },
    reply: d.reply && !d.reply.deleted ? { displayName: d.reply.displayName, body: d.reply.body, hasImage: d.reply.hasImage } : null,
    ...('groupName' in extra ? { groupName: extra.groupName } : {}),
  };
}
api.get('/public/groups', guestLimit, wrap((req, res) => {
  const lang = isLang(req.query.lang) ? req.query.lang : 'vi';
  const rows = db.prepare(`SELECT id, type, key, name, highlighted FROM groups WHERE type IN ('trend','country','region','province','topic')`).all()
    .filter((g) => !groupHidden(g, null))
    .map((g) => ({ id: g.id, type: g.type, name: groupNameFor(g, lang), highlighted: g.highlighted }))
    .map(({ highlighted, ...g }) => (g.type === 'topic' ? { ...g, highlighted: !!highlighted, hlAt: highlighted || 0 } : g));
  const order = { trend: 0, country: 1, region: 2, province: 3, topic: 4 };
  rows.sort((a, b) => order[a.type] - order[b.type] || (b.hlAt || 0) - (a.hlAt || 0) || a.name.localeCompare(b.name, 'vi'));
  for (const g of rows) delete g.hlAt;
  res.json({ groups: rows });
}));
api.get('/public/groups/:id', guestLimit, wrap((req, res) => {
  const g = getGroup(int(req.params.id));
  if (!g || !GUEST_TYPES.includes(g.type) || groupHidden(g, null)) throw notFound('Không tìm thấy nhóm công khai');
  const rows = db.prepare('SELECT * FROM messages WHERE group_id = ? AND deleted = 0 ORDER BY id DESC LIMIT ?').all(g.id, GUEST_MSG_LIMIT);
  res.json({ group: { id: g.id, type: g.type, name: groupNameFor(g, langOf(req)) }, messages: rows.reverse().map((m) => guestMsg(m)), limit: GUEST_MSG_LIMIT });
}));
// Khách mở link chia sẻ (/m, /j, /t): xem đúng nhóm đó (chỉ đọc) nếu mã chia sẻ s đúng, kể cả khi chế độ khách đang tắt.
// m = tin được chia sẻ: trả kèm (focus) nếu nó cũ hơn 30 tin gần nhất.
api.get('/public/shared/:id', wrap((req, res) => {
  rateLimit(`gshare:${req.ip}`, 60, 60_000);
  const g = getGroup(int(req.params.id));
  if (!g || ![...GUEST_TYPES, 'hot'].includes(g.type) || !shareKeyOk(g.id, req.query.s) || (g.type !== 'hot' && groupHidden(g, null))) throw notFound('Không tìm thấy nhóm công khai');
  const rows = db.prepare('SELECT * FROM messages WHERE group_id = ? AND deleted = 0 ORDER BY id DESC LIMIT ?').all(g.id, GUEST_MSG_LIMIT).reverse();
  const mid = Number(req.query.m) || 0;
  let focus = null;
  if (mid && !rows.some((m) => m.id === mid)) {
    const fm = db.prepare('SELECT * FROM messages WHERE id = ? AND group_id = ? AND deleted = 0').get(mid, g.id);
    if (fm) focus = guestMsg(fm);
  }
  const name = groupNameFor(g, langOf(req));
  res.json({ group: { id: g.id, type: g.type, name }, messages: rows.map((m) => guestMsg(m)), focus, limit: GUEST_MSG_LIMIT });
}));
api.get('/public/hot', guestLimit, wrap(async (req, res) => {
  const rows = await hotRows(null, null, false); // khách không kích hoạt tải xem trước từ trang ngoài
  const pinned = hotPosts().map((m) => guestMsg(m, { hearts: messageDto(m, null).hearts, groupName: 'Chủ đề nóng' }));
  res.json({ pinned, items: rows.map((m) => ({ ...guestMsg(m, { hearts: m.hc, groupName: groupNameFor(getGroup(m.group_id), langOf(req)) }), interactions: m.score })) });
}));
api.get('/public/topic-board', guestLimit, wrap((req, res) => res.json({ topics: topicBoard(boardTab(req), null, langOf(req)).map(({ joined, creatorName, ...t }) => t) })));
// Khách (chưa đăng nhập) gửi lượt xem và thời gian hoạt động, nhận diện bằng mã ẩn danh ngẫu nhiên trên trình duyệt
api.post('/public/track', wrap((req, res) => {
  const vid = String(req.body.vid || '');
  if (!VID_RE.test(vid)) throw bad('Mã khách không hợp lệ');
  const event = req.body.event === 'ping' ? 'ping' : 'view';
  rateLimit(`gtrack:${req.ip}`, 240, 60_000);
  rateLimit(`gtrack:${event}:${vid}`, event === 'ping' ? 12 : 90, 60_000);
  res.json({ ok: track({ kind: 'g', id: vid }, { page: String(req.body.page || ''), target: req.body.target, event, seconds: req.body.seconds }) });
}));
const readTagsPub = () => readTags();
api.get('/public/trend-tags', guestLimit, wrap((_req, res) => res.json({ tags: readTagsPub() })));
// danh sách emoji tùy chỉnh: khách mở link chia sẻ cũng cần để hiện react
// khách (chưa đăng nhập) mở link chia sẻ bản đồ cũng xem được: cùng dữ liệu, không có "nước của bạn"
api.get('/public/map', wrap((req, res) => {
  rateLimit(`gmap:${req.ip}`, 60, 60_000);
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ mine: null, ...mapLevels() });
}));
api.get('/public/emoji', (req, _res, next) => { rateLimit(`gemoji:${req.ip}`, 60, 60_000); next(); }, wrap((_req, res) => res.json({ emoji: activeEmoji().map(emojiDto) })));
api.get('/public/news', guestLimit, wrap((req, res) => {
  const rows = db.prepare('SELECT * FROM news ORDER BY pinned DESC, id DESC LIMIT 100').all();
  res.json({ news: rows.map((n) => ({ ...newsTexts(n, req.query.lang), id: n.id, imageUrl: newsImgs(n)[0] || null, imageUrls: newsImgs(n), pinned: !!n.pinned, edited: !!n.edited, createdAt: n.created_at, hearts: newsHearts(n.id) })) });
}));


// ---- Chia sẻ một chạm từ X vào Đẩy trend ------------------------------------------------
// iPhone: Phím tắt (Shortcuts) trong menu Chia sẻ của X gọi POST /api/share/trend với header x-share-key.
// Android: app cài trên màn hình chính nhận link qua share_target (xem manifest), gửi bằng phiên đăng nhập như bình thường.
// Khoá chỉ dùng được cho đúng route này; bài vẫn qua mọi luật của Đẩy trend (trùng link, chờ duyệt, giới hạn tốc độ).
const shareHash = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const xLinkOf = (text) => {
  const m = String(text || '').match(/https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})/i);
  return m ? `https://x.com/${m[1]}/status/${m[2]}` : null;
};
const SHARE_MSG = {
  posted: ['Đã gửi vào Đẩy trend', 'Posted to Boost trend', 'ส่งเข้าดันเทรนด์แล้ว', '已发到推热门', 'Publicado en Impulsar tendencia', 'Publicado em Impulsionar trend'],
  pending: ['Đã gửi, bài đang chờ admin duyệt', 'Sent; your post is waiting for review', 'ส่งแล้ว โพสต์รออนุมัติ', '已发送，帖子正在等待审核', 'Enviado; tu publicación está en revisión', 'Enviado; sua publicação está em revisão'],
};
// lỗi của chia sẻ cũng có trường text (Phím tắt hiện thẳng trường này trong thông báo)
const shareFail = (req, res) => (err) => {
  const L = langOf(req), msg = trErr(err instanceof HttpError ? err.message : 'Lỗi máy chủ', L);
  if (!(err instanceof HttpError)) console.error(err);
  if (!res.headersSent) res.status(err instanceof HttpError ? err.status : 500).json({ ok: false, error: msg, text: msg });
};
const shareWrap = (fn) => (req, res) => { const fail = shareFail(req, res); try { const r = fn(req, res, fail); if (r?.catch) r.catch(fail); } catch (e) { fail(e); } };
const shareText = (k, L) => SHARE_MSG[k][['vi', 'en', 'th', 'zh', 'es', 'pt'].indexOf(L)] || SHARE_MSG[k][1];
api.post('/share/trend', shareWrap((req, res, next) => {
  const key = String(req.get('x-share-key') || '').trim();
  rateLimit(`share:${req.ip}`, 30, 60_000);
  const u = /^jks_[0-9a-f]{40}$/.test(key) && db.prepare('SELECT id FROM users WHERE share_key_hash = ?').get(shareHash(key));
  if (!u) throw new HttpError(401, 'Khoá chia sẻ không đúng hoặc đã bị tắt. Hãy tạo khoá mới trong Cài đặt');
  const user = getUser(u.id);
  if (!user || user.status !== 'active') throw new HttpError(403, 'Tài khoản đã bị khóa');
  if (user.role !== 'admin') throw forbidden(); // tạm chỉ Admin dùng chia sẻ một chạm
  req.user = user;
  const link = xLinkOf(req.body?.text) || xLinkOf(req.body?.url);
  if (!link) throw bad('Không thấy link bài đăng X. Hãy chia sẻ từ một bài đăng trên X');
  return sendShared(req, res, next, link);
}));
// gửi link vào Đẩy trend bằng đúng route gửi tin nhắn (cùng mọi luật); trả lời ngắn gọn cho Phím tắt
// Nhiều hashtag: vào chat của hashtag mà bài X dùng (đọc chữ bài qua dịch vụ xem trước), không khớp thì chat đầu tiên
async function sendShared(req, res, next, link) {
  const L = langOf(req);
  const tag = readTags().length > 1 ? trendTagOf(null, await xPostText(link).catch(() => '')) : null;
  req.params = { id: String(trendGroupId()) };
  req.body = { body: link, tag };
  const out = { status(c) { this.code = c; return this; }, json(d) { res.status(200).json({ ok: true, pending: !!d.pending, text: shareText(d.pending ? 'pending' : 'posted', L), link }); } };
  postMessage(req, out, next);
}

// Mọi route bên dưới cần đăng nhập
api.use(auth);
// khoá chia sẻ một chạm (tạm chỉ Admin): xem có khoá chưa, tạo khoá mới (khoá cũ hết hiệu lực), tắt
api.get('/me/share-key', adminOnly, wrap((req, res) => res.json({ on: !!db.prepare('SELECT share_key_hash h FROM users WHERE id = ?').get(req.user.id).h })));
api.post('/me/share-key', adminOnly, wrap((req, res) => {
  rateLimit(`skey:${req.user.id}`, 10, 3600_000);
  const key = `jks_${crypto.randomBytes(20).toString('hex')}`;
  db.prepare('UPDATE users SET share_key_hash = ? WHERE id = ?').run(shareHash(key), req.user.id);
  log(req.user.id, 'share_key', { reason: 'tạo khoá chia sẻ' });
  res.json({ on: true, key });
}));
api.delete('/me/share-key', adminOnly, wrap((req, res) => { db.prepare('UPDATE users SET share_key_hash = NULL WHERE id = ?').run(req.user.id); res.json({ on: false }); }));
// Android (share_target) và trang chia sẻ: gửi bằng phiên đăng nhập
api.post('/share/trend-app', shareWrap((req, res, next) => {
  if (req.user.role !== 'admin') throw forbidden();
  const link = xLinkOf(req.body?.text) || xLinkOf(req.body?.url);
  if (!link) throw bad('Không thấy link bài đăng X. Hãy chia sẻ từ một bài đăng trên X');
  return sendShared(req, res, next, link);
}));

api.post('/auth/logout', wrap((req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(sessionKey(req.token));
  res.json({ ok: true });
}));

// ============================================================================
// Hồ sơ & cài đặt
// ============================================================================
api.get('/me', wrap((req, res) => {
  touchDaily(req.user.id);
  const u = recompute(req.user.id) || getUser(req.user.id);
  res.json({ user: selfUser(u), levelUp: pendingLevelUp(u) });
}));
// Ghi nhận lượt xem trang và thời gian hoạt động (chỉ người đã đăng nhập; không lưu nội dung)
api.post('/track', wrap((req, res) => {
  const event = req.body.event === 'ping' ? 'ping' : 'view';
  rateLimit(`track:${event}:${req.user.id}`, event === 'ping' ? 12 : 90, 60_000);
  linkVisitor(req.body.vid, req.user.id); // trình duyệt này từng là khách: nối với tài khoản để không đếm hai lần
  res.json({ ok: track({ kind: 'u', id: req.user.id }, { page: String(req.body.page || ''), target: req.body.target, event, seconds: req.body.seconds }) });
}));
// Thống kê cho Admin hệ thống
// Chỉ admin: số người đang xem từng trang / nhóm chat (cả khách) và số người đang online. Người dùng thường và khách không gọi được.
api.get('/admin/live', adminOnly, wrap((_req, res) => {
  const { pages, chat, userIds, guests } = liveSnapshot();
  const users = new Set([...userIds, ...onlineUserIds()]); // đang xem trong 45 giây qua, hoặc đang mở app (kết nối realtime)
  res.json({ pages, chat, online: { users: users.size, guests, total: users.size + guests } });
}));
api.get('/admin/stats', superOnly, wrap((req, res) => res.json(statsReport(Number(req.query.days) || 30))));
// Bản đồ JKR: số tài khoản (chưa xóa) theo nước đã chọn khi đăng ký
api.get('/admin/stats/countries', superOnly, wrap((_req, res) => {
  const rows = db.prepare("SELECT country, COUNT(*) n FROM users WHERE status != 'deleted' GROUP BY country ORDER BY n DESC").all();
  res.json({ countries: rows.map((r) => ({ code: r.country, name: countryByCode(r.country)?.name || r.country, n: r.n })) });
}));
// Bản đồ JKR cho mọi người: chỉ trả MỨC 1-5 theo nước (thang log theo nước đông nhất), tuyệt đối không trả số người
function mapLevels() {
  const rows = db.prepare("SELECT country, COUNT(*) n FROM users WHERE status != 'deleted' AND country IS NOT NULL GROUP BY country").all();
  const max = Math.max(1, ...rows.map((r) => r.n));
  const levelOf = (n) => (max <= 1 ? 1 : 1 + Math.min(4, Math.floor((Math.log(n) / Math.log(max)) * 5))); // 1 người = mức 1, nước đông nhất = mức 5
  // ngưỡng dưới của mỗi mức (số JKR ít nhất để nước đó có màu này): 1 + 4 con số, không lộ số người của nước nào
  const mins = [1, 2, 3, 4, 5].map((k) => { let n = Math.max(1, Math.ceil(max ** ((k - 1) / 5))); while (n > 1 && levelOf(n - 1) >= k) n--; while (n < max && levelOf(n) < k) n++; return n; });
  return { mins, countries: rows.map((r) => ({ code: r.country, name: countryByCode(r.country)?.name || r.country, lv: levelOf(r.n) })) };
}
api.get('/map', wrap((req, res) => {
  res.set('Cache-Control', 'private, max-age=300');
  res.json({ mine: req.user.country || null, ...mapLevels() });
}));
api.get('/me/level', wrap((req, res) => {
  recompute(req.user.id);
  res.json({ level: statusOf(req.user.id) });
}));
api.get('/me/titles', wrap((req, res) => {
  recompute(req.user.id);
  res.json(titlesStatus(req.user.id));
}));
api.get('/shop', wrap((req, res) => res.json(shopStatus(req.user.id))));
api.post('/shop/buy', wrap((req, res) => {
  rateLimit(`shopbuy:${req.user.id}`, 30, 60_000);
  const r = buyItem(req.user.id, String(req.body.kind || ''), req.body.id);
  if (r.error) throw bad(r.error);
  res.json({ ...r, shop: shopStatus(req.user.id) });
}));
api.post('/me/appearance', wrap((req, res) => {
  const r = setAppearance(req.user.id, req.body || {});
  if (r.error) throw bad(r.error);
  res.json({ user: selfUser(getUser(req.user.id)) });
}));
// Tài khoản "Ward" tự thả tim tím vào mọi bài giới thiệu mới (không tính thưởng xu, không báo đẩy)
function wardHeartIntro(messageId, groupId, authorId) {
  try {
    const w = db.prepare("SELECT id FROM users WHERE display_name = ? COLLATE NOCASE AND status != 'deleted' ORDER BY id LIMIT 1").get('Ward');
    if (!w || w.id === authorId) return;
    db.prepare("INSERT OR IGNORE INTO reactions (message_id, user_id, emoji, created_at) VALUES (?,?,'heart',?)").run(messageId, w.id, now());
    const summary = db.prepare('SELECT emoji, COUNT(*) c FROM reactions WHERE message_id = ? GROUP BY emoji ORDER BY MIN(created_at)').all(messageId).map((r) => ({ emoji: r.emoji, count: r.c }));
    hub.sendMany(memberIds(groupId), { type: 'reactions', groupId, messageId, reactions: summary, hearts: summary.reduce((n, r) => n + r.count, 0), actorId: w.id, emoji: 'heart', added: true });
  } catch (e) { console.error('wardHeartIntro', e.message); }
}
// Giới thiệu bản thân sau khi đăng ký: gửi một lần vào nhóm quốc gia và nhóm Toàn cầu rồi đưa tới nhóm Toàn cầu (hoặc bỏ qua)
api.post('/me/intro', wrap((req, res) => {
  const u = getUser(req.user.id);
  if (u.intro_state) throw new HttpError(409, 'Bạn đã giới thiệu bản thân rồi');
  if (req.body.skip === true) {
    db.prepare("UPDATE users SET intro_state = 'skipped' WHERE id = ?").run(u.id);
    return res.json({ ok: true });
  }
  const body = str(req.body.body, 1000);
  if (body.length < 5) throw bad('Hãy viết vài dòng giới thiệu bản thân');
  const g = db.prepare("SELECT * FROM groups WHERE type = 'country' AND key = ?").get(u.country || COUNTRY.code);
  if (!g || !getMember(g.id, u.id)) throw bad('Không tìm thấy nhóm quốc gia của bạn');
  const r = db.prepare('INSERT INTO messages (group_id, user_id, body, created_at) VALUES (?,?,?,?)').run(g.id, u.id, body, now());
  db.prepare("UPDATE users SET intro_state = 'sent' WHERE id = ?").run(u.id);
  const dto = messageDto(db.prepare('SELECT * FROM messages WHERE id = ?').get(r.lastInsertRowid), u.id);
  hub.sendMany(memberIds(g.id), { type: 'message', message: dto });
  // và đăng cả vào nhóm Toàn cầu (không tính thưởng lần hai); sau đó đưa người dùng tới nhóm Toàn cầu
  const gl = getGroup(globalGroupId());
  const inGlobal = !!(gl && getMember(gl.id, u.id));
  res.status(201).json({ groupId: inGlobal ? gl.id : g.id, countryGroupId: g.id, message: dto });
  touchDaily(u.id);
  onMessage(req.user, g, dto, null);
  digestMessage(g, u.id);
  wardHeartIntro(dto.id, g.id, u.id);
  if (inGlobal) {
    const r2 = db.prepare('INSERT INTO messages (group_id, user_id, body, created_at) VALUES (?,?,?,?)').run(gl.id, u.id, body, now());
    hub.sendMany(memberIds(gl.id), { type: 'message', message: messageDto(db.prepare('SELECT * FROM messages WHERE id = ?').get(r2.lastInsertRowid), u.id) });
    wardHeartIntro(Number(r2.lastInsertRowid), gl.id, u.id);
    digestMessage(gl, u.id);
  }
}));
api.post('/me/level-seen', wrap((req, res) => {
  db.prepare('UPDATE users SET lvl_seen = lvl WHERE id = ?').run(req.user.id);
  res.json({ ok: true });
}));
// ---- Đẩy trend: bài của người dùng dưới cấp Tím Mộng Mơ cần admin duyệt -------------------------------------------------------
db.exec(`CREATE TABLE IF NOT EXISTS trend_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, body TEXT NOT NULL, images TEXT, created_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', note TEXT, decided_by INTEGER, decided_at INTEGER, message_id INTEGER
); CREATE INDEX IF NOT EXISTS idx_trend_sub_status ON trend_submissions(status, id);`);
try { db.exec('ALTER TABLE trend_submissions ADD COLUMN tag TEXT'); } catch { /* đã có cột */ }
const TREND_PENDING_MAX = 5;
const adminIds = () => db.prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active'").all().map((r) => r.id);
const subDto = (s) => {
  const u = publicUser(getUser(s.user_id));
  let imageUrls = []; try { imageUrls = s.images ? JSON.parse(s.images) : []; } catch { /* bỏ qua */ }
  return { id: s.id, body: s.body, imageUrls, ...(s.tag ? { tag: s.tag } : {}), status: s.status, note: s.note || '', createdAt: s.created_at, author: { id: u.id, displayName: u.displayName } };
};
function submitTrend(req, res, g, body, imageUrls, tag = null) {
  const uid = req.user.id;
  rateLimit(`tsub:${uid}`, 10, 3600_000);
  if (db.prepare("SELECT COUNT(*) c FROM trend_submissions WHERE user_id = ? AND status = 'pending'").get(uid).c >= TREND_PENDING_MAX) throw bad(`Bạn đang có ${TREND_PENDING_MAX} bài chờ duyệt, hãy đợi admin duyệt rồi gửi tiếp`);
  if (db.prepare("SELECT 1 FROM trend_submissions WHERE status = 'pending' AND body = ?").get(body)) throw new HttpError(409, 'Bài này đã được gửi và đang chờ duyệt');
  const r = db.prepare('INSERT INTO trend_submissions (user_id, body, images, tag, created_at) VALUES (?,?,?,?,?)').run(uid, body, imageUrls.length ? JSON.stringify(imageUrls) : null, tag, now());
  const row = db.prepare('SELECT * FROM trend_submissions WHERE id = ?').get(r.lastInsertRowid);
  checkSubTag(row.id, body, tag);
  for (const a of adminIds()) {
    if (a === uid) continue;
    notify(a, 'mod', ['trendSub', { u: req.user.display_name }], { url: '/#/admin', tag: 'trend-sub', force: true });
    hub.send(a, { type: 'trend_sub' });
  }
  res.status(202).json({ pending: true, submission: subDto(row) });
}
// Đẩy trend: link bài X không có hashtag của chat thì tự xóa, thu lại xu và báo người gửi.
// Chỉ xét khi đọc được chữ bài X (p.xText); không đọc được thì giữ nguyên.
function dropIfNoTag(dto, g, p) {
  if (typeof p.xText !== 'string' || !xStatusId(dto.body)) return false;
  const need = missingTrendTag(readTags(), dto.tag, p.xText);
  if (!need || !autoRemoveOn(need)) return false;
  const cur = db.prepare('SELECT user_id, body, deleted FROM messages WHERE id = ?').get(dto.id);
  if (!cur || cur.deleted) return true;
  db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(dto.id);
  hub.sendMany(memberIds(g.id), { type: 'message_deleted', groupId: g.id, messageId: dto.id });
  revokeTrendCoins(cur.user_id, dto.id, cur.body);
  recompute(cur.user_id);
  notify(cur.user_id, 'moderation', ['trendNoTag', { t: need }], { url: `/#/chat/${g.id}` });
  return true;
}
// bài chờ duyệt: đọc chữ bài X ngay, thiếu hashtag thì tự từ chối để admin không phải xem
function checkSubTag(subId, body, tag) {
  if (!readTags().length || !xStatusId(body)) return;
  buildPreview(firstUrl(body), UPLOAD_DIR).then((p) => {
    if (typeof p?.xText !== 'string') return;
    const need = missingTrendTag(readTags(), tag, p.xText);
    if (!need || !autoRemoveOn(need)) return;
    const s = db.prepare("SELECT user_id FROM trend_submissions WHERE id = ? AND status = 'pending'").get(subId);
    if (!s) return;
    db.prepare("UPDATE trend_submissions SET status = 'rejected', note = ?, decided_at = ? WHERE id = ?").run(`Bài X không có #${need}`, now(), subId);
    for (const a of adminIds()) hub.send(a, { type: 'trend_sub' });
    hub.send(s.user_id, { type: 'trend_sub' });
    notify(s.user_id, 'moderation', ['trendNoTag', { t: need }], { url: `/#/chat/${trendGroupId()}` });
  }).catch(() => {});
}
// đăng bài đã duyệt vào Đẩy trend, như người gửi tự đăng
function publishTrend(author, g, body, imageUrls, tag = null) {
  const r = db.prepare('INSERT INTO messages (group_id, user_id, body, image_url, images, tag, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(g.id, author.id, body, imageUrls[0] || null, imageUrls.length ? JSON.stringify(imageUrls) : null, trendTagOf(tag, body), now());
  const dto = messageDto(db.prepare('SELECT * FROM messages WHERE id = ?').get(r.lastInsertRowid), author.id);
  db.prepare('UPDATE members SET last_read_id = ? WHERE group_id = ? AND user_id = ?').run(dto.id, g.id, author.id);
  hub.sendMany(memberIds(g.id), { type: 'message', message: dto });
  onMessage(author, g, dto, null);
  digestMessage(g, author.id);
  if (xStatusId(body)) ensureCaptions(dto.id);
  const link = firstUrl(body);
  if (link) buildPreview(link, UPLOAD_DIR).then((p) => {
    if (!p || dropIfNoTag(dto, g, p)) return;
    db.prepare('UPDATE messages SET preview = ? WHERE id = ?').run(JSON.stringify(p), dto.id);
    hub.sendMany(memberIds(g.id), { type: 'message_preview', groupId: g.id, messageId: dto.id, preview: p });
  }).catch(() => {});
  return dto;
}
// Admin: các bài chờ duyệt; mọi người: bài của mình đang chờ hoặc bị từ chối trong 24 giờ qua
api.get('/trend/submissions', wrap((req, res) => {
  const review = isSystemAdmin(req.user.id) ? db.prepare("SELECT * FROM trend_submissions WHERE status = 'pending' ORDER BY id LIMIT 50").all().map(subDto) : [];
  const mine = db.prepare("SELECT * FROM trend_submissions WHERE user_id = ? AND (status = 'pending' OR (status = 'rejected' AND decided_at > ?)) ORDER BY id DESC LIMIT 10").all(req.user.id, now() - 86400_000).map(subDto);
  res.json({ review, mine });
}));
function decideSub(req, res, approve) {
  if (!isSystemAdmin(req.user.id)) throw forbidden('Chỉ admin được duyệt bài Đẩy trend');
  const s = db.prepare("SELECT * FROM trend_submissions WHERE id = ? AND status = 'pending'").get(int(req.params.id));
  if (!s) throw notFound('Bài này đã được xử lý hoặc không còn');
  const author = getUser(s.user_id), g = db.prepare('SELECT * FROM groups WHERE id = ?').get(trendGroupId());
  let imageUrls = []; try { imageUrls = s.images ? JSON.parse(s.images) : []; } catch { /* bỏ qua */ }
  const finish = (status, note, messageId) => {
    db.prepare('UPDATE trend_submissions SET status = ?, note = ?, decided_by = ?, decided_at = ?, message_id = ? WHERE id = ?').run(status, note || null, req.user.id, now(), messageId || null, s.id);
    for (const a of adminIds()) hub.send(a, { type: 'trend_sub' });
    hub.send(s.user_id, { type: 'trend_sub' });
  };
  if (!author || author.status !== 'active') { finish('rejected', 'Tài khoản không còn hoạt động'); return res.json({ ok: true }); }
  if (approve) {
    if (duplicateTrendLink(s.body)) {
      finish('rejected', 'Link này đã có trong Đẩy trend');
      notify(s.user_id, 'moderation', ['trendDup'], { url: `/#/chat/${g.id}` });
      return res.status(409).json({ error: trErr('Link này đã có trong Đẩy trend nên bài bị từ chối', langOf(req)), code: 'DUPLICATE' });
    }
    const dto = publishTrend(author, g, s.body, imageUrls, s.tag);
    finish('approved', null, dto.id);
    log(req.user.id, 'trend_approve', { target: s.user_id, message: dto.id });
    notify(s.user_id, 'moderation', ['trendOk'], { url: `/#/chat/${g.id}`, msgId: dto.id });
    return res.json({ ok: true, messageId: dto.id });
  }
  const reason = String(req.body?.reason || '').trim().slice(0, 200);
  finish('rejected', reason);
  log(req.user.id, 'trend_reject', { target: s.user_id, reason });
  notify(s.user_id, 'moderation', ['trendNo', { reason }], { url: `/#/chat/${g.id}` });
  res.json({ ok: true });
}
api.post('/trend/submissions/:id/approve', wrap((req, res) => decideSub(req, res, true)));
api.post('/trend/submissions/:id/reject', wrap((req, res) => decideSub(req, res, false)));
api.delete('/trend/submissions/:id', wrap((req, res) => {
  const r = db.prepare("DELETE FROM trend_submissions WHERE id = ? AND user_id = ? AND status = 'pending'").run(int(req.params.id), req.user.id);
  if (!r.changes) throw notFound('Không tìm thấy bài chờ duyệt');
  for (const a of adminIds()) hub.send(a, { type: 'trend_sub' });
  res.json({ ok: true });
}));
// id bài viết X đầu tiên trong nội dung (x.com/<tên>/status/<id>), null nếu không có
const xStatusId = (body) => String(body || '').match(/https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^\s/]+\/status\/(\d+)/i)?.[1] || null;
// Caption cho các bài X trong Đẩy trend: mỗi người một caption (tránh trùng nhau); bài chưa có thì tạo nền và báo "pending" để máy khách hỏi lại
api.get('/trend/captions', wrap(async (req, res) => {
  rateLimit(`tcap:${req.user.id}`, 60, 60_000);
  const ids = [...new Set(String(req.query.ids || '').split(',').map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 40);
  const captions = {}, pending = [];
  for (const id of ids) {
    const m = db.prepare('SELECT id, body FROM messages WHERE id = ? AND deleted = 0 AND group_id = ?').get(id, trendGroupId());
    if (!m || !xStatusId(m.body)) continue;
    const c = captionFor(req.user.id, id, await sigFor(id));
    if (c) captions[id] = c; else { pending.push(id); ensureCaptions(id); }
  }
  res.json({ captions, pending });
}));
// người dùng sắp bấm hết vòng caption của một bài: tạo thêm caption mới (chạy nền)
api.post('/trend/captions/more', wrap((req, res) => {
  rateLimit(`tcapmore:${req.user.id}`, 10, 60_000);
  const m = db.prepare('SELECT id, body FROM messages WHERE id = ? AND deleted = 0 AND group_id = ?').get(int(req.body.messageId), trendGroupId());
  if (m && xStatusId(m.body)) moreCaptions(m.id);
  res.json({ ok: true });
}));
// Admin chọn chủ đề caption (lấy từ công cụ caption) cho các link mới trong Đẩy trend
api.get('/admin/trend/caption-topic', adminOnly, wrap(async (_req, res) => {
  const topics = await captionTopics(), map = tagTopicMap();
  // byTag: chủ đề Admin chọn cho từng hashtag (rỗng = tự khớp); auto: chủ đề tự khớp được của hashtag đó
  const byTag = Object.fromEntries(readTags().map((t) => [t, map[t] || '']));
  const auto = Object.fromEntries(readTags().map((t) => [t, autoTopicFor(topics, t)?.label || '']));
  res.json({ topics: topics.map((t) => ({ label: t.label, enabled: !!t.enabled, tags: t.tagsAndKeywords || '' })), selected: selectedTopicLabel(), byTag, auto });
}));
api.put('/admin/trend/caption-topic', adminOnly, wrap(async (req, res) => {
  const topics = await captionTopics();
  const has = (l) => !l || topics.some((t) => t.label === l);
  if (req.body.label !== undefined) {
    const label = String(req.body.label || '');
    if (!has(label)) throw bad('Không có chủ đề caption này');
    setSelectedTopicLabel(label);
    log(req.user.id, 'set_caption_topic', { reason: label || 'tự động' });
  }
  if (req.body.byTag !== undefined) {
    const b = req.body.byTag;
    if (!b || typeof b !== 'object' || Array.isArray(b) || Object.keys(b).length > 20) throw bad('Giá trị không hợp lệ');
    const map = {};
    for (const [tag, l] of Object.entries(b)) {
      const k = String(tag).replace(/^[#＃]+/, ''), label = String(l || '');
      if (!TAG_RE.test(k) || !has(label) || (label && !topics.find((t) => t.label === label).enabled)) throw bad('Không có chủ đề caption này'); // chỉ chủ đề đang bật
      if (label) map[k] = label;
    }
    setTagTopicMap(map);
    log(req.user.id, 'set_caption_topic', { reason: Object.entries(map).map(([t, l]) => `#${t}: ${l}`).join(', ') || 'tự động theo hashtag' });
  }
  refreshTopics();
  hub.sendMany(memberIds(trendGroupId()), { type: 'trend_caps' }); // máy đang mở Đẩy trend tải lại caption theo chủ đề mới
  res.json({ selected: selectedTopicLabel(), byTag: tagTopicMap() });
}));
// Những tin (trong danh sách hỏi) có link X mà người này đã bấm: hiện dấu tích tím cạnh link
api.get('/trend/clicked', wrap((req, res) => {
  rateLimit(`tclicked:${req.user.id}`, 60, 60_000);
  const ids = [...new Set(String(req.query.ids || '').split(',').map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 100);
  const has = db.prepare("SELECT 1 FROM coin_log WHERE user_id = ? AND kind = 'xlink' AND ref = ?");
  const clicked = [];
  for (const id of ids) {
    const m = db.prepare('SELECT body FROM messages WHERE id = ? AND deleted = 0 AND group_id = ?').get(id, trendGroupId());
    if (!m) continue;
    const keys = [...String(m.body).matchAll(/https?:\/\/\S+/g)].map((x) => normalizeXLink(x[0])).filter(Boolean);
    if (keys.some((k) => has.get(req.user.id, k))) clicked.push(id);
  }
  res.json({ clicked });
}));
// Bấm vào link X được gửi trong Đẩy trend: +1 xu tím, mỗi link tính một lần
api.post('/trend/click', wrap((req, res) => {
  rateLimit(`xclick:${req.user.id}`, 60, 60_000);
  const m = db.prepare('SELECT * FROM messages WHERE id = ? AND deleted = 0').get(int(req.body.messageId));
  if (!m || m.group_id !== trendGroupId()) throw notFound('Tin nhắn không tồn tại');
  const url = String(req.body.url || '');
  if (!normalizeXLink(url) || !m.body.includes(url.replace(/[#?].*$/, ''))) return res.json({ coins: 0 });
  if (req.body.captioned) recordUse(req.user.id, m.id); // đã copy caption và mở ô trả lời (thống kê mức dùng)
  res.json({ coins: onTrendClick(req.user.id, url) });
}));
// Admin cấp / thu hồi danh hiệu (Bot trend...) cho người dùng
api.post('/admin/users/:id/titles', adminOnly, wrap((req, res) => {
  const uid = int(req.params.id);
  if (!getUser(uid)) throw notFound('Không tìm thấy người dùng');
  const title = String(req.body.title || '');
  if (!TITLES[title]) throw bad('Danh hiệu không hợp lệ');
  if (req.body.grant === false) db.prepare('DELETE FROM user_titles WHERE user_id = ? AND title = ?').run(uid, title);
  else db.prepare('INSERT OR IGNORE INTO user_titles (user_id, title, granted_at) VALUES (?,?,?)').run(uid, title, now());
  log(req.user.id, req.body.grant === false ? 'revoke_title' : 'grant_title', { target: uid, reason: title });
  dropTitleRewards(uid);
  recompute(uid);
  res.json({ titles: userTitles(uid) });
}));

api.patch(
  '/me',
  wrap((req, res) => {
    const b = req.body;
    const sets = [];
    const vals = [];
    const set = (col, v) => (sets.push(`${col} = ?`), vals.push(v));
    if (b.displayName !== undefined) {
      const n = str(b.displayName, 30);
      if (n.length < 2) throw bad('Tên hiển thị cần ít nhất 2 ký tự');
      if (n.includes('@') || n.toLowerCase() === req.user.email) throw bad('Tên hiển thị không được trùng email');
      if (db.prepare('SELECT 1 FROM users WHERE name_key = ? AND id != ?').get(nameKey(n), req.user.id)) throw bad('Tên hiển thị này đã có người dùng, hãy chọn tên khác');
      set('display_name', n);
      set('name_key', nameKey(n));
    }
    if (b.language !== undefined) {
      if (!isLang(b.language)) throw bad('Ngôn ngữ không hợp lệ');
      set('language', b.language);
    }
    if (b.avatarColor !== undefined) set('avatar_color', Math.abs(int(b.avatarColor)) % AVATAR_COUNT || 0);
    if (b.avatarUrl !== undefined) set('avatar_url', b.avatarUrl ? checkUploadUrl(b.avatarUrl) : null);
    if (b.friendPolicy !== undefined) {
      if (!['everyone', 'shared', 'none'].includes(b.friendPolicy)) throw bad('Giá trị không hợp lệ');
      set('friend_policy', b.friendPolicy);
    }
    for (const [k, col] of [['showOnline', 'show_online'], ['shareLocation', 'share_location'], ['newsPush', 'news_push'], ['hideSuggestions', 'hide_suggestions'], ['greetOff', 'greet_off']])
      if (b[k] !== undefined) set(col, b[k] ? 1 : 0);
    if (sets.length) db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals, req.user.id);
    res.json({ user: selfUser(getUser(req.user.id)) });
  })
);

// Đổi mật khẩu: cần mật khẩu hiện tại; các phiên đăng nhập khác bị đăng xuất
api.post(
  '/me/password',
  wrap((req, res) => {
    rateLimit(`pw:${req.user.id}`, 10, 3600_000);
    const cur = typeof req.body.currentPassword === 'string' ? req.body.currentPassword : '';
    const next = typeof req.body.newPassword === 'string' ? req.body.newPassword : '';
    if (!checkPassword(cur, req.user.pass_hash)) throw bad('Mật khẩu hiện tại không đúng');
    if (next.length < 8) throw bad('Mật khẩu mới cần ít nhất 8 ký tự');
    if (next.length > MAX_PASSWORD) throw bad('Mật khẩu quá dài');
    if (req.body.confirmPassword !== undefined && req.body.confirmPassword !== next) throw bad('Mật khẩu xác nhận không khớp');
    if (next === cur) throw bad('Mật khẩu mới phải khác mật khẩu hiện tại');
    db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(next), req.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(req.user.id, sessionKey(req.token));
    res.json({ ok: true });
  })
);

// Các quốc gia người này được chọn làm "nhà" (Admin: tất cả; người thường: Việt Nam, thêm các nước khác khi đã mở)
api.get('/me/countries', wrap((req, res) => {
  res.json({ countries: countriesFor(req.user).map(withSubs), current: req.user.country || COUNTRY.code, subdivision: req.user.subdivision || null });
}));
// Khoá AI dịch bản tin (Gemini chính, Groq dự phòng): chỉ Admin hệ thống; khoá được mã hoá khi lưu và KHÔNG bao giờ trả lại, chỉ trả 4 ký tự cuối
const aiStatus = (p) => { const c = aiConfig(p); return { configured: !!c.key, source: c.source, masked: maskKey(c.key), maskedAll: c.keys.map(maskKey), count: c.keys.length, model: effectiveModel(p), autoModel: autoModelInfo(p), customModel: c.customModel, defaultModel: AI_DEFAULT_MODEL[p], updatedAt: aiUpdatedAt(p) }; };
const AI_KEYS_MAX = 100;
// Tách khoá ra khỏi chữ dán vào: bỏ nhãn, dấu nháy, ký tự ẩn; các khoá dính liền nhau (không có dấu cách/xuống dòng) được tách tại
// đầu khoá quen thuộc: Gemini "AIza…" (cũ) và "AQ.…" (mới), Groq "gsk_…". Giống hệt hàm tách ở trang Admin.
const KEY_HEADS = /(?=AIza|AQ\.|gsk_)/;
export function findAiKeys(text) {
  const runs = String(text || '').normalize('NFKC').match(/[A-Za-z0-9._-]+/g) || [];
  const out = [];
  for (const r of runs) for (const k of r.split(KEY_HEADS)) if (k.length >= 20) out.push(k);
  return [...new Set(out)];
}
export const findGeminiKeys = findAiKeys;
for (const p of ['gemini', 'groq']) {
  // xóa một khoá trong danh sách (theo 4 ký tự cuối đang hiện)
  api.delete(`/admin/${p}/key/:tail`, superOnly, wrap((req, res) => {
    const c = aiConfig(p);
    if (c.source !== 'admin') throw notFound('Không có khoá này');
    const keep = c.keys.filter((k) => k.slice(-4) !== String(req.params.tail));
    if (keep.length === c.keys.length) throw notFound('Không có khoá này');
    if (keep.length) saveAi(p, { apiKeys: keep }); else clearAiKey(p);
    log(req.user.id, `${p}_key_clear`, { reason: `còn ${keep.length} khoá` });
    res.json(aiStatus(p));
  }));
  api.get(`/admin/${p}`, superOnly, wrap((_req, res) => res.json(aiStatus(p))));
  api.put(`/admin/${p}`, superOnly, wrap((req, res) => {
    rateLimit(`${p}:${req.user.id}`, 20, 600_000);
    const b = req.body || {};
    const out = {};
    // apiKey: một hoặc nhiều khoá (mỗi dòng một khoá, cách nhau bằng dấu cách/phẩy, hoặc dính liền); add: thêm vào khoá đang có thay vì thay hết
    if (b.apiKey !== undefined) {
      const ks = typeof b.apiKey === 'string' ? findAiKeys(b.apiKey) : [];
      if (!ks.length || ks.some((k) => k.length > 200)) throw bad('Không tìm thấy khoá API hợp lệ (khoá gồm chữ, số, dấu - và _, dài 20 ký tự trở lên; nhiều khoá thì mỗi dòng một khoá)');
      const c = aiConfig(p);
      out.apiKeys = [...new Set([...(b.add && c.source === 'admin' ? c.keys : []), ...ks])];
      if (out.apiKeys.length > AI_KEYS_MAX) throw bad(`Tối đa ${AI_KEYS_MAX} khoá`);
    }
    if (b.model !== undefined) {
      const m = typeof b.model === 'string' ? b.model.trim() : '';
      if (m && !/^[A-Za-z0-9._/-]{3,80}$/.test(m)) throw bad('Tên model không hợp lệ');
      out.model = m;
    }
    if (!Object.keys(out).length) throw bad('Không có gì để lưu');
    saveAi(p, out);
    log(req.user.id, out.apiKeys ? `${p}_key_set` : `${p}_model_set`, out.apiKeys ? { reason: `${out.apiKeys.length} khoá` } : {});
    res.json(aiStatus(p));
  }));
  api.delete(`/admin/${p}`, superOnly, wrap((req, res) => {
    clearAiKey(p);
    log(req.user.id, `${p}_key_clear`, {});
    res.json(aiStatus(p));
  }));
  api.post(`/admin/${p}/test`, superOnly, wrap(async (req, res) => {
    rateLimit(`${p}test:${req.user.id}`, 10, 600_000);
    res.json(await pingAi(p));
  }));
}
api.post('/admin/gemini/sweep', superOnly, wrap((req, res) => {
  rateLimit(`geminisweep:${req.user.id}`, 6, 600_000);
  const r = sweepUntranslated({ all: true }); // nút Admin: dịch TẤT CẢ bài chưa dịch
  res.json({ queued: r.total, news: r.news, posts: r.posts, topics: r.topics });
}));
// Admin hệ thống: xem các quốc gia và số thành viên (đa quốc gia luôn mở cho mọi người)
api.get('/admin/intl', superOnly, wrap((_req, res) => {
  const counts = Object.fromEntries(db.prepare("SELECT g.key AS k, COUNT(m.user_id) c FROM groups g LEFT JOIN members m ON m.group_id = g.id WHERE g.type = 'country' GROUP BY g.key").all().map((r) => [r.k, r.c]));
  const made = Object.fromEntries(db.prepare("SELECT substr(key, 1, instr(key, ':') - 1) AS k, COUNT(*) c FROM groups WHERE type = 'province' AND instr(key, ':') > 0 GROUP BY k").all().map((r) => [r.k, r.c]));
  res.json({ public: true, total: COUNTRIES.length, countries: COUNTRIES.filter((c) => c.sea || counts[c.code] || made[c.code]).map((c) => ({ code: c.code, names: c.names, members: counts[c.code] || 0, home: c.code === COUNTRY.code, provinces: c.code === COUNTRY.code ? PROVINCES.length : subdivisionsOf(c.code).length, provinceGroups: made[c.code] || 0 })) });
}));

// Đổi vị trí home (giới hạn 1 lần / 30 ngày)
api.post(
  '/me/home',
  wrap((req, res) => {
    const u = req.user;
    const code = typeof req.body.country === 'string' && req.body.country ? req.body.country.toUpperCase() : COUNTRY.code;
    const toIntl = code !== COUNTRY.code;
    if (toIntl && !isIntlCountry(code)) throw bad('Quốc gia không hợp lệ');
    const p = toIntl ? null : provinceById(req.body.provinceId);
    if (!toIntl && !p) throw bad('Tỉnh/thành không hợp lệ');
    const sd = toIntl ? subdivisionOf(code, req.body.subdivision) : null;
    if (toIntl && subdivisionsOf(code).length && !sd) throw bad('Vui lòng chọn tỉnh/thành');
    if (toIntl ? (u.country === code && (u.subdivision || null) === (sd?.code || null)) : ((u.country || COUNTRY.code) === COUNTRY.code && p.id === u.province_id)) throw bad(toIntl ? 'Bạn đang chọn nơi này rồi' : 'Bạn đang chọn tỉnh/thành này rồi');
    const countryChange = (u.country || COUNTRY.code) !== code;
    if (u.role !== 'admin' && countryChange) {
      const since = countryChangedAt(u);
      if (now() - since < COUNTRY_CHANGE_COOLDOWN) {
        const days = Math.ceil((COUNTRY_CHANGE_COOLDOWN - (now() - since)) / DAY);
        throw bad(`Bạn chỉ đổi được quốc gia 1 lần / 3 tháng (tính cả từ lúc tạo tài khoản). Thử lại sau ${days} ngày.`);
      }
    }
    if (u.role !== 'admin' && u.home_changed_at && now() - u.home_changed_at < HOME_CHANGE_COOLDOWN) {
      const days = Math.ceil((HOME_CHANGE_COOLDOWN - (now() - u.home_changed_at)) / DAY);
      throw bad(`Bạn chỉ đổi được vị trí 1 lần / 30 ngày. Thử lại sau ${days} ngày.`);
    }
    const leaveOld = !!req.body.leaveOld;
    tx(() => {
      const oldIds = homeGroupsOf(u);
      const newIds = homeGroupsOf({ country: code, province_id: p ? p.id : 0, subdivision: sd?.code });
      if (leaveOld) for (const gid of oldIds) if (!newIds.includes(gid)) removeMember(gid, u.id);
      for (const gid of newIds) addMember(gid, u.id);
      db.prepare('UPDATE users SET country = ?, province_id = ?, subdivision = ?, home_changed_at = ? WHERE id = ?').run(code, p ? p.id : 0, sd ? sd.code : null, now(), u.id);
      if (countryChange) db.prepare('UPDATE users SET country_changed_at = ? WHERE id = ?').run(now(), u.id);
    });
    res.json({ user: selfUser(getUser(u.id)) });
  })
);

// Xóa tài khoản
api.delete(
  '/me',
  wrap((req, res) => {
    if (!checkPassword(String(req.body.password || ''), req.user.pass_hash)) throw bad('Mật khẩu không đúng');
    const id = req.user.id;
    tx(() => {
      db.prepare(
        `DELETE FROM messages WHERE group_id IN (SELECT id FROM groups WHERE type = 'dm' AND key LIKE 'dm:%'
          AND id IN (SELECT group_id FROM members WHERE user_id = ?))`
      ).run(id);
      purgeUserMessages(id, UPLOAD_DIR); // mọi tin, bình luận và ảnh họ đã gửi ở mọi nhóm
      db.prepare("UPDATE users SET status='deleted', email=?, display_name='Người dùng đã xóa', name_key=NULL, pass_hash='', avatar_url=NULL, verify_token=NULL WHERE id=?").run(`deleted-${id}@deleted.invalid`, id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM members WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM friends WHERE a = ? OR b = ?').run(id, id);
      db.prepare('DELETE FROM friend_requests WHERE from_id = ? OR to_id = ?').run(id, id);
      db.prepare('DELETE FROM blocks WHERE blocker = ? OR blocked = ?').run(id, id);
      db.prepare('DELETE FROM notifications WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM reactions WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM join_requests WHERE user_id = ?').run(id);
      db.prepare("DELETE FROM groups WHERE type = 'private' AND id NOT IN (SELECT group_id FROM members)").run();
    });
    res.json({ ok: true });
  })
);

// ============================================================================
// Upload ảnh (data URL, ≤ 2MB)
// ============================================================================
const IMG_TYPES = {
  'image/png': { ext: 'png', magic: [0x89, 0x50, 0x4e, 0x47] },
  'image/jpeg': { ext: 'jpg', magic: [0xff, 0xd8, 0xff] },
  'image/gif': { ext: 'gif', magic: [0x47, 0x49, 0x46] },
  'image/webp': { ext: 'webp', magic: [0x52, 0x49, 0x46, 0x46] },
};
const checkUploadUrl = (u) => {
  if (typeof u !== 'string' || !/^\/uploads\/[A-Za-z0-9_-]+\.(png|jpg|gif|webp)$/.test(u)) throw bad('Ảnh không hợp lệ');
  return u;
};

api.post(
  '/upload',
  wrap((req, res) => {
    rateLimit(`up:${req.user.id}`, 20, 60_000);
    const m = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.dataUrl || ''));
    const t = m && IMG_TYPES[m[1]];
    if (!t) throw bad('Chỉ hỗ trợ ảnh PNG, JPG, GIF, WEBP');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > MAX_IMAGE) throw bad('Ảnh quá lớn (tối đa 2MB)');
    if (!t.magic.every((b, i) => buf[i] === b)) throw bad('Tệp ảnh không hợp lệ');
    const name = `${randomToken(12)}.${t.ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    res.json({ url: `/uploads/${name}` });
  })
);

// ============================================================================
// Group
// ============================================================================
const PUBLIC_TYPES = ['country', 'region', 'province', 'topic']; // topic: chủ đề thảo luận do Admin/Mod tạo
const isMuted = (m) => m.notif_muted_until === -1 || (m.notif_muted_until && m.notif_muted_until > now());

function groupDto(g, uid, member) {
  const dto = {
    id: g.id, type: g.type, name: groupNameFor(g, getUser(uid)?.language), short: g.short, lang: g.lang, avatarUrl: g.avatar_url,
    memberLimit: g.member_limit, createdBy: g.created_by,
  };
  if (g.type === 'topic') { dto.description = topicTexts(g, getUser(uid)?.language).description; dto.highlighted = !!g.highlighted; }
  if (member) {
    dto.role = member.role;
    dto.mutedUntil = member.notif_muted_until;
    dto.muted = isMuted(member);
    dto.rulesAck = !!member.rules_ack;
    if (g.type === 'trend') { dto.canPost = canPostTrend(uid); dto.canSubmit = !dto.canPost; } // canSubmit: gửi bài chờ admin duyệt
    dto.modMutedUntil = member.mod_muted_until && member.mod_muted_until > now() ? member.mod_muted_until : null;
    if (WELCOME_TYPES.includes(g.type)) dto.newcomers = newcomerCount(g.id, uid);
  }
  if (g.type === 'dm') {
    const other = memberIds(g.id).find((x) => x !== uid);
    dto.peer = publicUser(getUser(other), uid);
    dto.name = dto.peer.displayName;
  }
  return dto;
}

const PLACE_TYPES = ['global', 'continent', 'country', 'region', 'province'];
api.get(
  '/groups/mine',
  wrap((req, res) => {
    digestSeen(req.user.id); // vừa mở app: đếm lại tin mới cho thông báo gộp
    const rows = db
      .prepare(
        `SELECT g.*, m.* , g.id AS gid,
           (SELECT COUNT(*) FROM messages x WHERE x.group_id = g.id AND x.id > m.last_read_id AND x.user_id != m.user_id AND x.deleted = 0) AS unread,
           (SELECT MAX(id) FROM messages x WHERE x.group_id = g.id) AS last_id
         FROM members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ?`
      )
      .all(req.user.id);
    const order = { trend: -1, global: -0.8, continent: -0.5, country: 0, region: 1, province: 2, topic: 3, private: 4, dm: 5 };
    const out = [];
    for (const r of rows) {
      const g = getGroup(r.gid);
      if (groupHidden(g, req.user)) continue; // nước chưa mở cho mọi người
      const dto = groupDto(g, req.user.id, getMember(g.id, req.user.id));
      if (g.type === 'dm' && isBlockedEither(req.user.id, dto.peer.id)) continue;
      dto.unread = Math.min(r.unread, 99);
      dto.lastId = r.last_id || 0;
      // nhóm theo nơi chốn: hiện như một đoạn chat (tin mới nhất, số người)
      if (PLACE_TYPES.includes(g.type)) {
        dto.lastMsg = lastMsgOf(g.id, req.user.id);
        dto.memberCount = db.prepare('SELECT COUNT(*) c FROM members WHERE group_id = ?').get(g.id).c;
      }
      out.push(dto);
    }
    out.sort((a, b) => order[a.type] - order[b.type] || a.name.localeCompare(b.name, 'vi'));
    // chủ đề nổi bật: hiện cho mọi người ở đầu mục Chủ đề thảo luận, kể cả khi chưa tham gia
    const highlights = db.prepare("SELECT * FROM groups WHERE type = 'topic' AND highlighted IS NOT NULL ORDER BY highlighted DESC").all().map((h) => ({ id: h.id, name: topicTexts(h, req.user.language).name }));
    // chủ đề nổi bật chưa tham gia: đếm tin mới từ mốc đã xem (lần đầu thấy thì lấy mốc là tin mới nhất, không báo tin cũ)
    for (const h of highlights) {
      if (out.some((g) => g.id === h.id)) continue;
      const seen = db.prepare('SELECT last_id FROM topic_seen WHERE user_id = ? AND group_id = ?').get(req.user.id, h.id);
      if (!seen) { db.prepare('INSERT OR IGNORE INTO topic_seen (user_id, group_id, last_id) VALUES (?, ?, COALESCE((SELECT MAX(id) FROM messages WHERE group_id = ?), 0))').run(req.user.id, h.id, h.id); h.unread = 0; continue; }
      h.unread = Math.min(db.prepare('SELECT COUNT(*) c FROM messages WHERE group_id = ? AND id > ? AND user_id != ? AND deleted = 0').get(h.id, seen.last_id, req.user.id).c, 99);
    }
    res.json({ groups: out, highlights });
  })
);

api.get(
  '/groups/discover',
  wrap((req, res) => {
    const type = PUBLIC_TYPES.includes(req.query.type) ? req.query.type : null;
    const q = str(req.query.q, 60).toLowerCase();
    const rows = db
      .prepare(
        `SELECT g.*, (SELECT COUNT(*) FROM members WHERE group_id = g.id) AS cnt,
                EXISTS(SELECT 1 FROM members WHERE group_id = g.id AND user_id = ?) AS joined
         FROM groups g WHERE g.type IN ('country','region','province') ${type ? 'AND g.type = ?' : ''}`
      )
      .all(...(type ? [req.user.id, type] : [req.user.id]));
    const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/đ/g, 'd');
    const lang = req.user.language;
    const groups = rows
      .filter((g) => !groupHidden(g, req.user))
      .map((g) => ({ ...g, name: groupNameFor(g, lang) }))
      .filter((g) => !q || norm(g.name).includes(norm(q)))
      .map((g) => ({ id: g.id, type: g.type, name: g.name, short: g.short, lang: g.lang, memberCount: g.cnt, joined: !!g.joined }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    res.json({ groups });
  })
);

// Gợi ý group gần vị trí / cùng ngôn ngữ (chưa tham gia)
api.get(
  '/groups/suggestions',
  wrap((req, res) => {
    if (req.user.hide_suggestions) return res.json({ groups: [], hidden: true });
    const home = provinceById(req.user.province_id);
    if (!home) return res.json({ groups: [] });
    const sameRegion = PROVINCES.filter((p) => p.region === home.region && p.id !== home.id).slice(0, 4);
    const keys = sameRegion.map((p) => `${COUNTRY.code}:p:${p.id}`);
    const rows = keys
      .map((k) => db.prepare('SELECT * FROM groups WHERE key = ?').get(k))
      .filter((g) => g && !getMember(g.id, req.user.id));
    res.json({
      groups: rows.map((g) => ({ id: g.id, type: g.type, name: groupNameFor(g, langOf(req)), lang: g.lang, reason: nt('sameArea', langOf(req)) })),
    });
  })
);

// Chủ đề thảo luận: ai cũng chat / thả tim được, không cần bấm "Tham gia" → tự vào khi tương tác lần đầu
// (đã đồng ý quy tắc cộng đồng lúc đăng ký; người bị mời ra khỏi chủ đề thì không tự vào lại)
function autoJoinTopic(gid, uid) {
  const g = getGroup(gid);
  if (g?.type !== 'topic') return;
  const m = getMember(gid, uid);
  if (m) { if (!m.rules_ack) db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ? AND user_id = ?').run(gid, uid); return; }
  if (db.prepare('SELECT 1 FROM bans WHERE group_id = ? AND user_id = ?').get(gid, uid)) return;
  addMember(gid, uid);
  db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ? AND user_id = ?').run(gid, uid);
}
function requireMember(gid, uid) {
  const g = getGroup(gid);
  if (!g) throw notFound('Không tìm thấy nhóm');
  const m = getMember(gid, uid);
  if (!m) throw forbidden('Bạn chưa tham gia nhóm này');
  return { g, m };
}

api.get(
  '/groups/:id',
  wrap((req, res) => {
    const id = int(req.params.id);
    const g = getGroup(id);
    if (!g || groupHidden(g, req.user)) throw notFound('Không tìm thấy nhóm');
    const m = getMember(id, req.user.id);
    if (!m && !PUBLIC_TYPES.includes(g.type)) throw forbidden();
    const dto = groupDto(g, req.user.id, m);
    dto.memberCount = db.prepare('SELECT COUNT(*) c FROM members WHERE group_id = ?').get(id).c;
    dto.mods = db
      .prepare("SELECT user_id FROM members WHERE group_id = ? AND role IN ('mod','admin')")
      .all(id)
      .map((r) => ({ ...publicUser(getUser(r.user_id)), role: getMember(id, r.user_id).role }));
    dto.canPin = canPin(g, req.user.id, m);
    dto.pinned = pinnedDto(g, req.user.id);
    if (g.type === 'private' && m) {
      dto.members = memberIds(id).map((uid) => ({ ...publicUser(getUser(uid), req.user.id), role: getMember(id, uid).role, creator: isCreator(g, uid) }));
      dto.isCreator = isCreator(g, req.user.id);
    }
    res.json({ group: dto });
  })
);

// ---- Chủ đề thảo luận: Admin / Mod tạo, mọi người vào bàn luận như một nhóm chat ----
const canCreateTopic = (uid) => isSystemAdmin(uid) || (getUser(uid)?.lvl || 0) >= 4 ||
  !!db.prepare("SELECT 1 FROM members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ? AND m.role = 'mod' AND g.type IN ('country','region','province','topic')").get(uid);
// Tin mới nhất của chủ đề để xem trước trên thẻ (bỏ tin của người đã chặn / bị chặn)
function lastMsgOf(gid, uid) {
  for (const x of db.prepare("SELECT m.user_id, m.body, m.image_url, m.images, m.created_at, u.display_name FROM messages m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND m.deleted = 0 ORDER BY m.id DESC LIMIT 8").all(gid)) {
    if (uid && isBlockedEither(uid, x.user_id)) continue;
    const text = (x.body || '').replace(/\s+/g, ' ').trim().slice(0, 90);
    return { user: x.display_name, text: text || ((x.image_url || x.images) ? '📷' : ''), at: x.created_at };
  }
  return null;
}
function topicDto(g, uid) {
  const m = getMember(g.id, uid);
  const last = db.prepare('SELECT MAX(created_at) t FROM messages WHERE group_id = ? AND deleted = 0').get(g.id).t;
  const tt = topicTexts(g, getUser(uid)?.language);
  return {
    id: g.id, name: tt.name, description: tt.description, nameOrig: tt.nameOrig, descOrig: tt.descOrig, translated: tt.tr, createdAt: g.created_at, lastAt: last || g.created_at,
    unread: m ? Math.min(db.prepare('SELECT COUNT(*) c FROM messages WHERE group_id = ? AND id > ? AND user_id != ? AND deleted = 0').get(g.id, m.last_read_id || 0, uid).c, 99) : 0,
    lastMsg: lastMsgOf(g.id, uid),
    memberCount: db.prepare('SELECT COUNT(*) c FROM members WHERE group_id = ?').get(g.id).c,
    creator: g.created_by ? publicUser(getUser(g.created_by)) : null, joined: !!m,
    canManage: g.created_by === uid || isSystemAdmin(uid),
    highlighted: !!g.highlighted, highlightedAt: g.highlighted || 0,
  };
}
const pendingDto = (g) => ({ id: g.id, name: g.name, description: g.description || '', createdAt: g.created_at, creator: g.created_by ? publicUser(getUser(g.created_by)) : null });
api.get('/topics', wrap((req, res) => {
  const rows = db.prepare("SELECT * FROM groups WHERE type = 'topic'").all();
  // chủ đề nổi bật lên đầu (mới đặt trước), sau đó theo hoạt động gần nhất
  const topics = rows.map((g) => topicDto(g, req.user.id)).sort((a, b) => b.highlightedAt - a.highlightedAt || b.lastAt - a.lastAt);
  const mine = db.prepare("SELECT * FROM groups WHERE type = 'topic_pending' AND created_by = ? ORDER BY id DESC").all(req.user.id).map(pendingDto);
  res.json({ topics, mine, needsApproval: !canCreateTopic(req.user.id), canHighlight: isSystemAdmin(req.user.id) });
}));

// Bảng "Chủ đề nóng": tab Mới (theo thời điểm được duyệt) và tab Nổi bật (Admin đặt, hoặc sôi nổi trong 24 giờ qua)
const HOT_TOPIC_MIN_MSGS = 5, HOT_TOPIC_MIN_USERS = 2; // "nhiều thảo luận": ít nhất 5 tin từ 2 người khác nhau trong 24 giờ
function topicBoard(tab, uid = null, lang = null) {
  const since = now() - 86400_000;
  const stat = db.prepare('SELECT COUNT(*) n, COUNT(DISTINCT user_id) u, MAX(created_at) t FROM messages WHERE group_id = ? AND deleted = 0 AND created_at > ?');
  const last = db.prepare('SELECT MAX(created_at) t FROM messages WHERE group_id = ? AND deleted = 0');
  const mem = db.prepare('SELECT COUNT(*) c FROM members WHERE group_id = ?');
  let items = db.prepare("SELECT * FROM groups WHERE type = 'topic'").all().map((g) => {
    const s = stat.get(g.id, since);
    const tt = topicTexts(g, lang);
    const mb = uid ? getMember(g.id, uid) : null;
    return {
      id: g.id, name: tt.name, description: tt.description, translated: tt.tr, approvedAt: g.approved_at || g.created_at,
      lastAt: last.get(g.id).t || g.created_at, memberCount: mem.get(g.id).c, msgs24h: s.n, users24h: s.u,
      highlighted: !!g.highlighted, hlAt: g.highlighted || 0,
      creatorName: g.created_by ? getUser(g.created_by)?.display_name || null : null,
      joined: !!mb,
      ...(uid ? { unread: mb ? Math.min(db.prepare('SELECT COUNT(*) c FROM messages WHERE group_id = ? AND id > ? AND user_id != ? AND deleted = 0').get(g.id, mb.last_read_id || 0, uid).c, 99) : 0, lastMsg: lastMsgOf(g.id, uid) } : {}),
    };
  });
  if (tab === 'hot') {
    items = items.filter((t) => t.highlighted || (t.msgs24h >= HOT_TOPIC_MIN_MSGS && t.users24h >= HOT_TOPIC_MIN_USERS))
      .sort((a, b) => b.hlAt - a.hlAt || b.msgs24h - a.msgs24h || b.lastAt - a.lastAt);
  } else items.sort((a, b) => b.approvedAt - a.approvedAt || b.id - a.id);
  return items.slice(0, 50).map(({ hlAt, ...t }) => t);
}
const boardTab = (req) => (req.query.tab === 'hot' ? 'hot' : 'new');
api.get('/topic-board', wrap((req, res) => res.json({
  topics: topicBoard(boardTab(req), req.user.id, langOf(req)), needsApproval: !canCreateTopic(req.user.id),
  mine: db.prepare("SELECT * FROM groups WHERE type = 'topic_pending' AND created_by = ? ORDER BY id DESC").all(req.user.id).map(pendingDto),
})));

// Duyệt chủ đề (Admin)
api.get('/topics/pending', adminOnly, wrap((_req, res) => {
  res.json({ topics: db.prepare("SELECT * FROM groups WHERE type = 'topic_pending' ORDER BY id").all().map(pendingDto) });
}));
api.post('/topics/pending/:id/approve', adminOnly, wrap((req, res) => {
  const g = getGroup(int(req.params.id));
  if (!g || g.type !== 'topic_pending') throw notFound('Chủ đề này không còn chờ duyệt');
  tx(() => {
    db.prepare("UPDATE groups SET type = 'topic', approved_at = ?, key = ? WHERE id = ?").run(now(), `topic:${g.created_by}:${now()}:${randomToken(4)}`, g.id);
    if (g.created_by && getUser(g.created_by)?.status === 'active') {
      addMember(g.id, g.created_by, 'mod'); // người tạo quản lý chủ đề
      db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ? AND user_id = ?').run(g.id, g.created_by);
    }
  });
  log(req.user.id, 'approve_topic', { group: g.id, name: g.name });
  if (g.created_by) award(g.created_by, 'topic', 30, { ref: String(g.id) });
  scheduleTopicTranslate(g.id);
  tellHotNew(g.created_by);
  if (g.created_by) notify(g.created_by, 'moderation', ['topicOk', { g }], { url: `/#/chat/${g.id}`, tag: `topic-ok-${g.id}` });
  res.json({ ok: true });
}));
api.post('/topics/pending/:id/reject', adminOnly, wrap((req, res) => {
  const g = getGroup(int(req.params.id));
  if (!g || g.type !== 'topic_pending') throw notFound('Chủ đề này không còn chờ duyệt');
  const reason = str(req.body.reason, 300);
  db.prepare('DELETE FROM groups WHERE id = ?').run(g.id);
  log(req.user.id, 'reject_topic', { group: g.id, name: g.name, reason });
  if (g.created_by) notify(g.created_by, 'moderation', ['topicNo', { g, reason }], { tag: `topic-no-${g.id}` });
  res.json({ ok: true });
}));
// Người tạo rút lại chủ đề đang chờ duyệt
api.delete('/topics/pending/:id', wrap((req, res) => {
  const g = getGroup(int(req.params.id));
  if (!g || g.type !== 'topic_pending' || g.created_by !== req.user.id) throw notFound('Không tìm thấy chủ đề chờ duyệt');
  db.prepare('DELETE FROM groups WHERE id = ?').run(g.id);
  res.json({ ok: true });
}));
// Admin đặt / bỏ nổi bật một chủ đề
api.post('/topics/:id/highlight', wrap((req, res) => {
  if (!isSystemAdmin(req.user.id)) throw forbidden('Chỉ Admin được đặt chủ đề nổi bật');
  const g = getGroup(int(req.params.id));
  if (!g || g.type !== 'topic') throw notFound('Không tìm thấy chủ đề');
  const on = req.body.on !== false;
  db.prepare('UPDATE groups SET highlighted = ? WHERE id = ?').run(on ? now() : null, g.id);
  log(req.user.id, on ? 'highlight_topic' : 'unhighlight_topic', { group: g.id, name: g.name });
  if (on && g.created_by) award(g.created_by, 'hl', 50, { ref: String(g.id) });
  if (on) tellHotNew(req.user.id);
  res.json({ topic: topicDto(getGroup(g.id), req.user.id) });
}));
api.post('/topics', wrap((req, res) => {
  const free = canCreateTopic(req.user.id); // Admin/Mod: tạo tuỳ ý; người dùng thường: chờ Admin duyệt
  rateLimit(`topic:${req.user.id}`, free ? 10 : 5, free ? 3600_000 : 86400_000);
  const name = str(req.body.name, 60), description = str(req.body.description, 300);
  if (name.length < 2) throw bad('Tên chủ đề cần ít nhất 2 ký tự');
  if (!free) {
    if (db.prepare("SELECT COUNT(*) c FROM groups WHERE type = 'topic_pending' AND created_by = ?").get(req.user.id).c >= 3) throw bad('Bạn đang có 3 chủ đề chờ duyệt. Hãy đợi Admin duyệt rồi tạo tiếp.');
    const key = `topic:${req.user.id}:${now()}:${randomToken(4)}`;
    const r = db.prepare('INSERT INTO groups (type, key, name, description, created_by, created_at) VALUES (?,?,?,?,?,?)')
      .run('topic_pending', key, name, description || null, req.user.id, now());
    const gid = Number(r.lastInsertRowid);
    log(req.user.id, 'submit_topic', { group: gid, name });
    for (const a of db.prepare("SELECT id FROM users WHERE role = 'admin' AND status = 'active'").all()) {
      notify(a.id, 'mod', ['topicPending', { u: req.user.display_name, g: name }], { url: '/#/admin', tag: 'topic-pending', force: true });
    }
    return res.status(202).json({ pending: true, topic: pendingDto(getGroup(gid)) });
  }
  const id = tx(() => {
    const r = db.prepare('INSERT INTO groups (type, key, name, description, created_by, created_at) VALUES (?,?,?,?,?,?)')
      .run('topic', `topic:${req.user.id}:${now()}:${randomToken(4)}`, name, description || null, req.user.id, now());
    const gid = Number(r.lastInsertRowid);
    db.prepare('UPDATE groups SET approved_at = ? WHERE id = ?').run(now(), gid);
    addMember(gid, req.user.id, 'mod'); // người tạo quản lý chủ đề
    db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ? AND user_id = ?').run(gid, req.user.id);
    return gid;
  });
  log(req.user.id, 'create_topic', { group: id, name });
  award(req.user.id, 'topic', 30, { ref: String(id) });
  scheduleTopicTranslate(id);
  tellHotNew(req.user.id);
  res.status(201).json({ topic: topicDto(getGroup(id), req.user.id) });
}));
api.patch('/topics/:id', wrap((req, res) => {
  const g = getGroup(int(req.params.id));
  if (!g || g.type !== 'topic') throw notFound('Không tìm thấy chủ đề');
  if (g.created_by !== req.user.id && !isSystemAdmin(req.user.id)) throw forbidden();
  const name = req.body.name !== undefined ? str(req.body.name, 60) : g.name;
  const description = req.body.description !== undefined ? str(req.body.description, 300) : g.description || '';
  if (name.length < 2) throw bad('Tên chủ đề cần ít nhất 2 ký tự');
  db.prepare('UPDATE groups SET name = ?, description = ? WHERE id = ?').run(name, description || null, g.id);
  if (name !== g.name || description !== (g.description || '')) scheduleTopicTranslate(g.id); // sửa chữ: dịch lại
  res.json({ topic: topicDto(getGroup(g.id), req.user.id) });
}));
api.delete('/topics/:id', wrap((req, res) => {
  const g = getGroup(int(req.params.id));
  if (!g || g.type !== 'topic') throw notFound('Không tìm thấy chủ đề');
  if (g.created_by !== req.user.id && !isSystemAdmin(req.user.id)) throw forbidden();
  const ids = memberIds(g.id);
  tx(() => {
    db.prepare("DELETE FROM comments WHERE kind = 'msg' AND target_id IN (SELECT id FROM messages WHERE group_id = ?)").run(g.id);
    db.prepare('DELETE FROM reactions WHERE message_id IN (SELECT id FROM messages WHERE group_id = ?)').run(g.id);
    db.prepare('DELETE FROM messages WHERE group_id = ?').run(g.id);
    db.prepare('DELETE FROM members WHERE group_id = ?').run(g.id);
    db.prepare('DELETE FROM groups WHERE id = ?').run(g.id);
  });
  log(req.user.id, 'delete_topic', { group: g.id, name: g.name });
  for (const id of ids) if (id !== req.user.id) notify(id, 'group_dissolved', ['topicClosed', { g }]);
  res.json({ ok: true });
}));

// ---- ghim một tin nhắn lên đầu nhóm ----------------------------------------------
function canPin(g, uid, m = getMember(g.id, uid)) {
  if (g.type === 'dm' || g.type === 'hot') return false;
  if (g.type === 'private') return m?.role === 'admin';
  return isSystemAdmin(uid);
}
function pinnedDto(g, uid) {
  if (!g.pinned_message_id) return null;
  const msg = db.prepare('SELECT * FROM messages WHERE id = ? AND group_id = ? AND deleted = 0').get(g.pinned_message_id, g.id);
  return msg ? messageDto(msg, uid) : null;
}
api.post('/groups/:id/pin', wrap((req, res) => {
  const g = getGroup(int(req.params.id));
  if (!g) throw notFound('Không tìm thấy nhóm');
  if (!canPin(g, req.user.id)) throw forbidden('Chỉ Admin được ghim tin nhắn');
  const msg = db.prepare('SELECT * FROM messages WHERE id = ? AND group_id = ? AND deleted = 0').get(int(req.body.messageId), g.id);
  if (!msg) throw notFound('Tin nhắn không tồn tại trong nhóm này');
  db.prepare('UPDATE groups SET pinned_message_id = ? WHERE id = ?').run(msg.id, g.id);
  log(req.user.id, 'pin_message', { group: g.id, message: msg.id });
  hub.sendMany(memberIds(g.id), { type: 'pin', groupId: g.id, message: messageDto(msg, null) });
  res.json({ pinned: messageDto(msg, req.user.id) });
}));
api.delete('/groups/:id/pin', wrap((req, res) => {
  const g = getGroup(int(req.params.id));
  if (!g) throw notFound('Không tìm thấy nhóm');
  if (!canPin(g, req.user.id)) throw forbidden('Chỉ Admin được bỏ ghim tin nhắn');
  db.prepare('UPDATE groups SET pinned_message_id = NULL WHERE id = ?').run(g.id);
  hub.sendMany(memberIds(g.id), { type: 'pin', groupId: g.id, message: null });
  res.json({ ok: true });
}));

// ---- bình luận: bản tin và tin ở Chủ đề nóng --------------------------------------------
const COMMENT_KINDS = ['news', 'msg'];
// kiểm tra người dùng được xem/bình luận đối tượng này; trả về { ownerId } (tác giả để báo khi có bình luận)
function commentTarget(kind, id, uid) {
  if (!COMMENT_KINDS.includes(kind)) throw bad('Loại bình luận không hợp lệ');
  if (kind === 'news') {
    const n = db.prepare('SELECT id FROM news WHERE id = ?').get(id);
    if (!n) throw notFound('Bản tin không tồn tại');
    return { ownerId: null };
  }
  const msg = db.prepare('SELECT * FROM messages WHERE id = ? AND deleted = 0').get(id);
  if (!msg) throw notFound('Tin nhắn không tồn tại');
  const g = getGroup(msg.group_id);
  const open = [...PUBLIC_TYPES, 'trend', 'hot'].includes(g.type);
  if (!open && !getMember(g.id, uid)) throw forbidden();
  if (isBlockedEither(uid, msg.user_id)) throw forbidden();
  return { ownerId: msg.user_id };
}
const commentDto = (c, uid) => ({
  id: c.id, body: c.body, createdAt: c.created_at, user: publicUser(getUser(c.user_id)),
  mine: c.user_id === uid, canDelete: c.user_id === uid || isSystemAdmin(uid),
});
api.get('/comments/:kind/:id', wrap((req, res) => {
  commentTarget(req.params.kind, int(req.params.id), req.user.id);
  const rows = db.prepare('SELECT * FROM comments WHERE kind = ? AND target_id = ? ORDER BY id ASC LIMIT 300').all(req.params.kind, int(req.params.id));
  res.json({ comments: rows.filter((c) => c.user_id === req.user.id || !isBlockedEither(req.user.id, c.user_id)).map((c) => commentDto(c, req.user.id)) });
}));
api.post('/comments/:kind/:id', wrap((req, res) => {
  rateLimit(`cmt:${req.user.id}`, 20, 60_000);
  const kind = req.params.kind, id = int(req.params.id);
  const { ownerId } = commentTarget(kind, id, req.user.id);
  const body = str(req.body.body, 1000);
  if (!body) throw bad('Bình luận trống');
  const r = db.prepare('INSERT INTO comments (kind, target_id, user_id, body, created_at) VALUES (?,?,?,?,?)').run(kind, id, req.user.id, body, now());
  if (ownerId && ownerId !== req.user.id) notify(ownerId, 'reply', ['hotComment', { u: req.user.display_name }], { url: '/#/hot', tag: `cmt-${id}` });
  res.status(201).json({ comment: commentDto(db.prepare('SELECT * FROM comments WHERE id = ?').get(r.lastInsertRowid), req.user.id) });
}));
api.delete('/comments/:cid', wrap((req, res) => {
  const c = db.prepare('SELECT * FROM comments WHERE id = ?').get(int(req.params.cid));
  if (!c) throw notFound();
  if (c.user_id !== req.user.id && !isSystemAdmin(req.user.id)) throw forbidden();
  db.prepare('DELETE FROM comments WHERE id = ?').run(c.id);
  res.json({ ok: true });
}));

api.post(
  '/groups/:id/join',
  wrap((req, res) => {
    const g = getGroup(int(req.params.id));
    if (!g || !PUBLIC_TYPES.includes(g.type) || groupHidden(g, req.user)) throw notFound('Không tìm thấy nhóm công khai');
    if (db.prepare('SELECT 1 FROM bans WHERE group_id=? AND user_id=?').get(g.id, req.user.id)) throw forbidden('Bạn đã bị mời ra khỏi nhóm này');
    const had = !!getMember(g.id, req.user.id);
    addMember(g.id, req.user.id); // vào ngay, không cần duyệt; không đổi vị trí home
    if (!had) welcomeUser(req.user.id, g);
    res.json({ group: groupDto(g, req.user.id, getMember(g.id, req.user.id)) });
  })
);

api.post(
  '/groups/:id/leave',
  wrap((req, res) => {
    const { g, m } = requireMember(int(req.params.id), req.user.id);
    if (g.type === 'dm') throw bad('Không thể rời cuộc trò chuyện 1-1');
    if (g.type === 'trend') throw bad('Không thể rời nhóm Đẩy trend');
    if (g.type === 'country') throw bad('Không thể rời nhóm quốc gia');
    if (g.type === 'global') throw bad('Không thể rời nhóm Toàn cầu');
    if (g.type === 'continent') throw bad('Không thể rời nhóm châu lục');
    if (g.type === 'private') return leavePrivate(g, req.user.id, res);
    removeMember(g.id, req.user.id);
    res.json({ ok: true });
  })
);

// ---- tag người dùng (@tên) ----------------------------------------------------
// Chỉ nhận người ở trong nhóm, không phải chính mình, không phải Admin hệ thống, không chặn nhau,
// và tên của họ có thật trong nội dung tin.
function validMentions(gid, authorId, body, ids) {
  if (!Array.isArray(ids)) return [];
  const out = [];
  for (const raw of ids.slice(0, 10)) {
    const id = Number(raw);
    if (!Number.isInteger(id) || id === authorId || out.includes(id)) continue;
    const u = getUser(id);
    if (!u || u.status !== 'active' || u.is_super || !getMember(gid, id) || isBlockedEither(authorId, id)) continue;
    if (!body.toLowerCase().includes('@' + u.display_name.toLowerCase())) continue;
    out.push(id);
  }
  return out;
}
function notifyMentions(g, author, ids, msgId) {
  for (const id of ids) notify(id, 'mention', ['mention', { u: author.display_name, ...(g.type === 'dm' ? { where: 'dm' } : { gq: g }) }], { url: `/#/chat/${g.id}`, tag: `mention-${g.id}`, msgId });
}
// Tag theo nước: báo cho thành viên nhóm có nước nhà đó (trừ người gửi, người đã được tag tên, người tắt thông báo nhóm, chặn nhau).
// Chống làm phiền: mỗi người tối đa COUNTRY_TAG_MAX tin có tag nước mỗi giờ được gửi thông báo; quá thì chữ vẫn tô màu nhưng không báo.
const COUNTRY_TAGS_PER_MSG = 2, COUNTRY_TAG_MAX = 3, countryTagUse = new Map();
function notifyCountryMentions(g, author, codes, skipIds, msgId) {
  const t = Date.now(), used = (countryTagUse.get(author.id) || []).filter((x) => x > t - 3600_000);
  if (used.length >= COUNTRY_TAG_MAX) return countryTagUse.set(author.id, used);
  countryTagUse.set(author.id, [...used, t]);
  const ph = codes.map(() => '?').join(',');
  const rows = db.prepare(`SELECT u.id, u.country FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ? AND u.status = 'active' AND u.id != ? AND u.country IN (${ph})`).all(g.id, author.id, ...codes);
  tx(() => {
    for (const r of rows) {
      if (skipIds.includes(r.id)) continue;
      const mm = getMember(g.id, r.id);
      if (!mm || isMuted(mm) || isBlockedEither(author.id, r.id)) continue;
      notify(r.id, 'mention', ['mentionCountry', { u: author.display_name, c: countryTag(r.country), gq: g }], { url: `/#/chat/${g.id}`, tag: `mention-${g.id}`, msgId });
    }
  });
}
api.get('/groups/:id/mention-search', wrap((req, res) => {
  const tg = getGroup(int(req.params.id));
  const { g } = tg?.type === 'topic' ? { g: tg } : requireMember(int(req.params.id), req.user.id); // chủ đề: chưa tham gia vẫn tag được
  const q = nameKey(str(req.query.q, 30)).replace(/[%_\\]/g, '');
  const rows = db.prepare(`SELECT u.id FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ? AND u.id != ? AND u.is_super = 0 AND u.status = 'active' AND u.name_key LIKE ?
      ORDER BY (u.name_key LIKE ?) DESC, u.display_name LIMIT 20`).all(g.id, req.user.id, '%' + q + '%', q + '%');
  const users = rows.filter((r) => !isBlockedEither(req.user.id, r.id)).slice(0, 8).map((r) => { const p = publicUser(getUser(r.id)); return { id: p.id, displayName: p.displayName, avatarColor: p.avatarColor, avatarUrl: p.avatarUrl }; });
  // nước: tag tiếng Anh hoặc tên nước (6 thứ tiếng) bắt đầu bằng chữ đã gõ; chỉ nước có người trong nhóm (trừ mình), tối đa 3
  let countries = [];
  if (g.type !== 'dm' && g.type !== 'trend') {
    const fold = (x) => String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[\s'’.-]+/g, '').toLowerCase();
    const fq = fold(req.query.q || '');
    const hits = COUNTRIES.filter((c) => countryTag(c.code).startsWith(fq) || Object.values(c.names).some((n) => fold(n).startsWith(fq)));
    if (hits.length) {
      const counts = new Map(db.prepare(`SELECT u.country c, COUNT(*) n FROM members m JOIN users u ON u.id = m.user_id
          WHERE m.group_id = ? AND u.id != ? AND u.status = 'active' GROUP BY u.country`).all(g.id, req.user.id).map((r) => [r.c, r.n]));
      const lang = langOf(req);
      countries = hits.filter((c) => counts.get(c.code)).sort((a, b) => counts.get(b.code) - counts.get(a.code)).slice(0, 3)
        .map((c) => ({ code: c.code, tag: countryTag(c.code), name: c.names[lang] || c.names.en, n: counts.get(c.code) }));
    }
  }
  res.json({ users, countries });
}));

api.get('/groups/:id/welcome', wrap((req, res) => {
  const { g } = requireMember(int(req.params.id), req.user.id);
  if (!WELCOME_TYPES.includes(g.type)) throw bad('Nhóm này không có mục Chào mừng');
  const rows = db.prepare(`SELECT m.user_id, m.joined_at FROM members m JOIN users u ON u.id = m.user_id
      WHERE m.group_id = ? AND m.joined_at > ? AND u.status = 'active' AND u.is_super = 0 ORDER BY m.joined_at DESC LIMIT 60`).all(g.id, now() - NEWCOMER_MS);
  const newcomers = rows
    .filter((r) => r.user_id === req.user.id || !isBlockedEither(req.user.id, r.user_id))
    .map((r) => {
      const ws = db.prepare('SELECT * FROM welcomes WHERE group_id = ? AND user_id = ? ORDER BY id DESC LIMIT 30').all(g.id, r.user_id).reverse()
        .filter((w) => w.author_id === req.user.id || !isBlockedEither(req.user.id, w.author_id));
      return {
        user: publicUser(getUser(r.user_id)), isMe: r.user_id === req.user.id, joinedAt: r.joined_at,
        welcomes: ws.map((w) => ({ id: w.id, author: publicUser(getUser(w.author_id)), body: welcomeBodyFor(w.body, g, langOf(req)), createdAt: w.created_at, mine: w.author_id === req.user.id })),
        mineCount: ws.filter((w) => w.author_id === req.user.id).length,
      };
    })
    .sort((a, b) => Number(b.isMe) - Number(a.isMe));
  res.json({ group: { id: g.id, name: groupNameFor(g, langOf(req)), type: g.type }, newcomers, days: 7, perAuthor: WELCOME_PER_AUTHOR });
}));
api.post('/groups/:id/welcome/:uid', wrap((req, res) => {
  rateLimit(`welcome:${req.user.id}`, 20, 60_000);
  const gid = int(req.params.id), target = int(req.params.uid);
  const { g, m } = requireMember(gid, req.user.id);
  if (!WELCOME_TYPES.includes(g.type)) throw bad('Nhóm này không có mục Chào mừng');
  if (PUBLIC_TYPES.includes(g.type) && !m.rules_ack) throw forbidden('Bạn cần xác nhận đã đọc quy tắc cộng đồng trước khi gửi lời chào');
  if (m.mod_muted_until && m.mod_muted_until > now()) throw forbidden('Bạn đang bị tắt tiếng trong nhóm này');
  if (target === req.user.id) throw bad('Bạn không thể tự chào mừng mình');
  const tm = getMember(gid, target), tu = getUser(target);
  if (!tm || !tu || tu.status !== 'active' || tu.is_super || tm.joined_at <= now() - NEWCOMER_MS) throw notFound('Không tìm thấy thành viên mới này');
  if (isBlockedEither(req.user.id, target)) throw forbidden('Không thể gửi lời chào cho người này');
  const body = str(req.body.body, 300);
  if (!body) throw bad('Hãy viết vài chữ chào mừng');
  const mine = db.prepare('SELECT COUNT(*) c FROM welcomes WHERE group_id = ? AND user_id = ? AND author_id = ?').get(gid, target, req.user.id).c;
  if (mine >= WELCOME_PER_AUTHOR) throw bad(`Bạn đã gửi đủ ${WELCOME_PER_AUTHOR} lời chào cho thành viên này`);
  const r = db.prepare('INSERT INTO welcomes (group_id, user_id, author_id, body, created_at) VALUES (?,?,?,?,?)').run(gid, target, req.user.id, body, now());
  if (mine === 0) notify(target, 'welcome', ['welcomeFrom', { u: req.user.display_name, g }], { url: `/#/welcome/${gid}`, tag: `welcome-${gid}` });
  res.status(201).json({ welcome: { id: Number(r.lastInsertRowid), author: publicUser(getUser(req.user.id)), body, createdAt: now(), mine: true } });
}));

api.post('/groups/:id/rules-ack', wrap((req, res) => {
  requireMember(int(req.params.id), req.user.id);
  db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ? AND user_id = ?').run(int(req.params.id), req.user.id);
  res.json({ ok: true });
}));

api.post('/groups/:id/mute', wrap((req, res) => {
  const { m } = requireMember(int(req.params.id), req.user.id);
  const d = req.body.duration;
  const until = d === '1h' ? now() + 3600_000 : d === '8h' ? now() + 8 * 3600_000 : d === 'forever' ? -1 : d === 'off' ? null : undefined;
  if (until === undefined) throw bad('Thời gian không hợp lệ');
  db.prepare('UPDATE members SET notif_muted_until = ? WHERE group_id = ? AND user_id = ?').run(until, int(req.params.id), req.user.id);
  res.json({ mutedUntil: until, muted: until !== null });
}));

api.post('/groups/:id/read', wrap((req, res) => {
  const gid = int(req.params.id);
  if (!getMember(gid, req.user.id) && getGroup(gid)?.type === 'topic') { // chủ đề chưa tham gia: chỉ ghi mốc đã xem
    db.prepare('INSERT INTO topic_seen (user_id, group_id, last_id) VALUES (?, ?, COALESCE((SELECT MAX(id) FROM messages WHERE group_id = ?), 0)) ON CONFLICT(user_id, group_id) DO UPDATE SET last_id = excluded.last_id').run(req.user.id, gid, gid);
    return res.json({ ok: true });
  }
  requireMember(gid, req.user.id);
  db.prepare('UPDATE members SET last_read_id = COALESCE((SELECT MAX(id) FROM messages WHERE group_id = ?),0) WHERE group_id = ? AND user_id = ?').run(gid, gid, req.user.id);
  res.json({ ok: true });
}));

// ---- tin nhắn -----------------------------------------------------------------
api.get(
  '/groups/:id/messages',
  wrap((req, res) => {
    const gid = int(req.params.id);
    // nhóm công khai: ai cũng đọc được, không cần tham gia
    const pub = getGroup(gid);
    if (groupHidden(pub, req.user)) throw notFound('Không tìm thấy nhóm');
    const { g } = pub && PUBLIC_TYPES.includes(pub.type) ? { g: pub } : requireMember(gid, req.user.id);
    if (g.type === 'dm' && isBlockedEither(req.user.id, memberIds(gid).find((x) => x !== req.user.id))) throw forbidden();
    const limit = Math.min(Math.max(int(req.query.limit) || 40, 1), 100);
    const before = int(req.query.before);
    const tf = g.type === 'trend' ? tagFilter(req.query.tag) : { sql: '', args: [] };
    const rows = db
      .prepare(`SELECT * FROM messages WHERE group_id = ? AND deleted = 0 ${tf.sql} ${before ? 'AND id < ?' : ''} ORDER BY id DESC LIMIT ?`)
      .all(gid, ...tf.args, ...(before ? [before, limit] : [limit]));
    res.json({ messages: rows.reverse().map((m) => messageDto(m, req.user.id)), hasMore: rows.length === limit });
  })
);

// Chống gửi trùng khi mạng lag: app gắn mã "cid" cho mỗi tin; gửi lại cùng mã (bấm gửi lần nữa, hoặc tin đã tới máy chủ mà
// câu trả lời bị mất) thì trả về tin đã lưu, không tạo tin mới. Nhớ mã 15 phút, trong bộ nhớ.
const SENT_CIDS = new Map(); // `${uid}:${cid}` -> { at, msgId?, pending? }
const CID_TTL = 15 * 60_000;
const cidKey = (req) => (typeof req.body.cid === 'string' && /^[\w-]{8,64}$/.test(req.body.cid) ? `${req.user.id}:${req.body.cid}` : null);
const rememberCid = (key, v) => {
  if (!key) return;
  if (SENT_CIDS.size > 5000) { const t = now() - CID_TTL; for (const [k, x] of SENT_CIDS) if (x.at < t) SENT_CIDS.delete(k); }
  SENT_CIDS.set(key, { at: now(), ...v });
};
const postMessage = wrap((req, res) => {
    const cid = cidKey(req);
    const seen = cid && SENT_CIDS.get(cid);
    if (seen && now() - seen.at < CID_TTL) {
      const row = seen.msgId && db.prepare('SELECT * FROM messages WHERE id = ? AND deleted = 0').get(seen.msgId);
      if (row) return res.status(200).json({ message: messageDto(row, req.user.id), duplicate: true });
      if (seen.pending) return res.status(200).json({ pending: true, duplicate: true });
    }
    rateLimit(`msg:${req.user.id}`, 20, 10_000);
    const gid = int(req.params.id);
    autoJoinTopic(gid, req.user.id);
    const { g, m } = requireMember(gid, req.user.id);
    const body = str(req.body.body, 2000);
    // tối đa 4 ảnh mỗi tin (imageUrls); imageUrl (cũ): một ảnh
    const rawImgs = Array.isArray(req.body.imageUrls) ? req.body.imageUrls : req.body.imageUrl ? [req.body.imageUrl] : [];
    if (rawImgs.length > 4) throw bad('Mỗi tin nhắn gửi kèm tối đa 4 ảnh');
    const imageUrls = [...new Set(rawImgs.map(checkUploadUrl))];
    const imageUrl = imageUrls[0] || null;
    if (!body && !imageUrl) throw bad('Tin nhắn trống');
    if (g.type === 'trend' && !firstUrl(body) && !isSystemAdmin(req.user.id)) throw bad('Đẩy trend chỉ nhận tin có link bài đăng. Muốn trò chuyện, hãy nhắn ở nhóm khác'); // Đẩy trend: tin chỉ có chữ/ảnh, không có link thì không nhận
    const needsApproval = g.type === 'trend' && !canPostTrend(req.user.id); // dưới cấp Tím Mộng Mơ: bài chờ admin duyệt
    if (g.type === 'trend' && duplicateTrendLink(body)) throw new HttpError(409, `Link này đã có trong Đẩy trend. Tin trong Đẩy trend chỉ tồn tại ${TREND_LINK_HOURS} giờ, hết hạn mới gửi lại được.`);
    if (PUBLIC_TYPES.includes(g.type) && !m.rules_ack) throw forbidden('Bạn cần xác nhận đã đọc quy tắc cộng đồng trước khi chat');
    if (m.mod_muted_until && m.mod_muted_until > now()) throw forbidden('Bạn đang bị tắt tiếng trong nhóm này');
    if (g.type === 'dm') {
      const peer = memberIds(gid).find((x) => x !== req.user.id);
      if (!peer || !areFriends(req.user.id, peer) || isBlockedEither(req.user.id, peer)) throw forbidden('Không thể nhắn tin cho người này');
    }
    const tag = g.type === 'trend' ? trendTagOf(req.body.tag, body) : null;
    if (needsApproval) { const out = submitTrend(req, res, g, body, imageUrls, tag); rememberCid(cid, { pending: true }); return out; }
    let replyTo = null;
    if (req.body.replyTo) {
      const r = db.prepare('SELECT id FROM messages WHERE id = ? AND group_id = ?').get(int(req.body.replyTo), gid);
      replyTo = r?.id ?? null;
    }
    if (countCustomTokens(body) > EMOJI_MAX_PER_MESSAGE) throw bad(`Mỗi tin nhắn dùng tối đa ${EMOJI_MAX_PER_MESSAGE} emoji tùy chỉnh`);
    const mentionIds = validMentions(gid, req.user.id, body, req.body.mentions);
    // @everyone: chỉ Admin (toàn hệ thống), không dùng trong tin nhắn riêng
    const mentionAll = /(^|\s)@everyone(?![\p{L}\p{N}_])/iu.test(body) && isSystemAdmin(req.user.id) && g.type !== 'dm';
    // @thailand, @china...: tag người trong nhóm có nước nhà đó (không dùng trong tin nhắn riêng, tối đa 2 nước mỗi tin)
    const mentionCountries = ['dm', 'trend'].includes(g.type) ? [] : countryTagsIn(body).slice(0, COUNTRY_TAGS_PER_MSG);
    const r = db
      .prepare('INSERT INTO messages (group_id, user_id, body, image_url, images, reply_to, mentions, mention_all, mention_countries, tag, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(gid, req.user.id, body, imageUrl, imageUrls.length ? JSON.stringify(imageUrls) : null, replyTo, mentionIds.length ? JSON.stringify(mentionIds) : null, mentionAll ? 1 : 0, mentionCountries.length ? JSON.stringify(mentionCountries) : null, tag, now());
    const dto = messageDto(db.prepare('SELECT * FROM messages WHERE id = ?').get(r.lastInsertRowid), req.user.id);
    rememberCid(cid, { msgId: dto.id });
    db.prepare('UPDATE members SET last_read_id = ? WHERE group_id = ? AND user_id = ?').run(dto.id, gid, req.user.id);
    hub.sendMany(memberIds(gid), { type: 'message', message: dto });
    res.status(201).json({ message: dto });
    touchDaily(req.user.id);
    onMessage(req.user, g, dto, replyTo ? db.prepare('SELECT user_id FROM messages WHERE id = ?').get(replyTo)?.user_id : null);
    notifyMentions(g, req.user, mentionIds, dto.id);
    if (mentionCountries.length && !mentionAll) notifyCountryMentions(g, req.user, mentionCountries, mentionIds, dto.id);
    digestMessage(g, req.user.id);
    if (mentionAll) {
      const text = ['mentionAll', { u: req.user.display_name, g }];
      const previewBody = body.replace(/(^|\s)@everyone(?![\p{L}\p{N}_])/giu, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
      tx(() => {
        for (const uid of memberIds(gid)) {
          if (uid === req.user.id || mentionIds.includes(uid)) continue;
          const mm = getMember(gid, uid);
          if (!mm || isMuted(mm) || isBlockedEither(req.user.id, uid)) continue;
          notify(uid, 'mention', text, { url: `/#/chat/${gid}`, tag: `mention-${gid}`, msgId: dto.id, force: true, pushBody: previewBody ? ['everyonePush', { u: req.user.display_name, g, b: previewBody }] : ['newNotice'] });
        }
      });
    }
    // báo cho người được trả lời (nếu chưa được báo vì tag)
    if (replyTo && g.type !== 'dm') {
      const orig = db.prepare('SELECT user_id FROM messages WHERE id = ?').get(replyTo);
      if (orig && orig.user_id !== req.user.id && !mentionIds.includes(orig.user_id) && getMember(gid, orig.user_id) && !isBlockedEither(req.user.id, orig.user_id)) {
        notify(orig.user_id, 'reply', ['reply', { u: req.user.display_name, g }], { url: `/#/chat/${gid}`, tag: `reply-${gid}`, msgId: dto.id });
      }
    }
    // tin nhắn riêng: chỉ đẩy thông báo ngoài app (không thêm vào danh sách thông báo)
    if (g.type === 'dm') {
      const peer = memberIds(gid).find((x) => x !== req.user.id);
      const pm = peer && getMember(gid, peer);
      if (pm && !isMuted(pm)) pushOnly(peer, 'dm', { body: ['dmPush', { u: req.user.display_name }], url: `/#/chat/${gid}`, tag: `dm-${gid}` });
    }
    // xem trước liên kết: lấy nền, xong thì báo cho các thành viên
    if (g.type === 'trend' && xStatusId(body)) ensureCaptions(dto.id); // tạo sẵn caption để người dùng bấm là copy ngay
    const link = firstUrl(body);
    if (link) {
      buildPreview(link, UPLOAD_DIR).then((p) => {
        if (!p || (g.type === 'trend' && dropIfNoTag(dto, g, p))) return;
        db.prepare('UPDATE messages SET preview = ? WHERE id = ?').run(JSON.stringify(p), dto.id);
        hub.sendMany(memberIds(gid), { type: 'message_preview', groupId: gid, messageId: dto.id, preview: p });
      }).catch(() => {});
    }
  });
api.post('/groups/:id/messages', postMessage);

// Chuyển tiếp tin từ nhóm khác (kể cả chưa tham gia, nếu là nhóm công khai) vào nhóm mình đã tham gia
api.post(
  '/messages/:id/forward',
  wrap((req, res) => {
    rateLimit(`msg:${req.user.id}`, 20, 10_000);
    const src = db.prepare('SELECT * FROM messages WHERE id = ?').get(int(req.params.id));
    if (!src || src.deleted) throw notFound('Tin nhắn không tồn tại');
    const sg = getGroup(src.group_id);
    const srcPublic = PUBLIC_TYPES.includes(sg.type) || sg.type === 'trend' || sg.type === 'hot';
    if (!srcPublic && !getMember(sg.id, req.user.id)) throw forbidden('Không thể chuyển tiếp tin từ nhóm riêng bạn chưa tham gia');
    if (sg.type === 'dm' && isBlockedEither(req.user.id, src.user_id)) throw forbidden();
    if (isBlockedEither(req.user.id, src.user_id)) throw forbidden();
    const gid = int(req.body.groupId);
    autoJoinTopic(gid, req.user.id);
    const { g, m } = requireMember(gid, req.user.id);
    if (g.type === 'trend' && !firstUrl(`${src.body || ''} ${src.preview || ''}`) && !isSystemAdmin(req.user.id)) throw bad('Đẩy trend chỉ nhận tin có link bài đăng. Muốn trò chuyện, hãy nhắn ở nhóm khác');
    if (g.type === 'trend' && !canPostTrend(req.user.id)) throw forbidden('Chỉ admin, mod và người dùng từ cấp Tím Mộng Mơ mới được đăng trong Đẩy trend');
    if (g.type === 'trend' && duplicateTrendLink(src.body)) throw new HttpError(409, `Link này đã có trong Đẩy trend. Link chỉ tồn tại ${TREND_LINK_HOURS} giờ, hết hạn mới gửi lại được.`);
    if (PUBLIC_TYPES.includes(g.type) && !m.rules_ack) throw forbidden('Bạn cần xác nhận đã đọc quy tắc cộng đồng trước khi chat');
    if (m.mod_muted_until && m.mod_muted_until > now()) throw forbidden('Bạn đang bị tắt tiếng trong nhóm này');
    if (g.type === 'dm') {
      const peer = memberIds(gid).find((x) => x !== req.user.id);
      if (!peer || !areFriends(req.user.id, peer) || isBlockedEither(req.user.id, peer)) throw forbidden('Không thể nhắn tin cho người này');
    }
    // tin gốc đã là tin chuyển tiếp thì giữ nguồn gốc ban đầu
    const fwd = src.fwd || JSON.stringify({ name: publicUser(getUser(src.user_id)).displayName, ...(sg.type === 'dm' || sg.type === 'private' ? { group: null } : { group: sg.name, gid: sg.id }) });
    const r = db
      .prepare('INSERT INTO messages (group_id, user_id, body, image_url, images, preview, fwd, fwd_id, tag, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(gid, req.user.id, src.body, src.image_url, src.images, src.preview, fwd, src.fwd_id || src.id, g.type === 'trend' ? trendTagOf(req.body.tag, `${src.body} ${src.preview || ''}`) : null, now());
    const dto = messageDto(db.prepare('SELECT * FROM messages WHERE id = ?').get(r.lastInsertRowid), req.user.id);
    db.prepare('UPDATE members SET last_read_id = ? WHERE group_id = ? AND user_id = ?').run(dto.id, gid, req.user.id);
    hub.sendMany(memberIds(gid), { type: 'message', message: dto });
    digestMessage(g, req.user.id);
    res.status(201).json({ message: dto, groupId: gid });
  })
);

// React tin nhắn bằng tim hoặc emoji: bật/tắt; mỗi người tối đa 3 react khác nhau trên một tin; không tự react tin của mình.
// Mỗi react tính như một tim (điểm tương tác, xu tím cho chủ tin).
function reactTo(req, res, key) {
  rateLimit(`heart:${req.user.id}`, 60, 60_000);
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(int(req.params.id));
  if (!msg || msg.deleted) throw notFound('Tin nhắn không tồn tại');
  autoJoinTopic(msg.group_id, req.user.id);
  if (getGroup(msg.group_id)?.type !== 'hot') requireMember(msg.group_id, req.user.id);
  // tin chuyển tiếp: react vào tin gốc
  const root = msg.fwd_id ? db.prepare('SELECT * FROM messages WHERE id = ?').get(msg.fwd_id) : msg;
  if (!root || root.deleted) throw notFound('Tin nhắn gốc không còn');
  if (msg.user_id === req.user.id || root.user_id === req.user.id) throw bad('Bạn không thể react tin nhắn của mình');
  const had = db.prepare('SELECT 1 FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').get(root.id, req.user.id, key);
  const chk = checkReactionKey(key, { forNew: !had });
  if (!chk.ok) throw bad(chk.error);
  if (had) db.prepare('DELETE FROM reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(root.id, req.user.id, key);
  else {
    if (db.prepare('SELECT COUNT(*) c FROM reactions WHERE message_id = ? AND user_id = ?').get(root.id, req.user.id).c >= REACTION_MAX_PER_USER) throw bad(`Mỗi tin chỉ react tối đa ${REACTION_MAX_PER_USER} emoji khác nhau`);
    db.prepare('INSERT INTO reactions (message_id, user_id, emoji, created_at) VALUES (?,?,?,?)').run(root.id, req.user.id, key, now());
  }
  const summary = db.prepare('SELECT emoji, COUNT(*) c FROM reactions WHERE message_id = ? GROUP BY emoji ORDER BY MIN(created_at)').all(root.id).map((r) => ({ emoji: r.emoji, count: r.c, ...(r.emoji.startsWith('e:') ? { custom: emojiMeta(r.emoji) } : {}) }));
  const hearts = summary.reduce((n, r) => n + r.count, 0);
  // báo cho mọi nhóm đang hiển thị tin gốc hoặc bản chuyển tiếp của nó
  for (const t of db.prepare('SELECT id, group_id FROM messages WHERE (id = ? OR fwd_id = ?) AND deleted = 0').all(root.id, root.id)) {
    hub.sendMany(memberIds(t.group_id), { type: 'reactions', groupId: t.group_id, messageId: t.id, reactions: summary, hearts, actorId: req.user.id, emoji: key, added: !had });
  }
  if (!had) onHeart(req.user.id, root.user_id, root.id, key);
  // gỡ hết react trên tin: xóa luôn thông báo "X đã react tin của bạn" (nếu là thông báo về chính người này) để không báo một react không còn
  if (had && !db.prepare('SELECT 1 FROM reactions WHERE message_id = ? AND user_id = ?').get(root.id, req.user.id)) {
    const tplKey = JSON.stringify(['react1', { u: req.user.display_name }]);
    for (const n of db.prepare("SELECT id, read FROM notifications WHERE user_id = ? AND type = 'heart' AND msg_id = ? AND tpl = ?").all(root.user_id, root.id, tplKey)) {
      db.prepare('DELETE FROM notifications WHERE id = ?').run(n.id);
      hub.send(root.user_id, { type: 'notification_removed', id: n.id, read: !!n.read });
    }
  }
  if (!had && [1, 5, 10, 25, 50, 100].includes(hearts)) {
    notify(root.user_id, 'heart', hearts === 1 ? ['react1', { u: req.user.display_name }] : ['reactN', { n: hearts }], { url: `/#/chat/${root.group_id}`, msgId: root.id, tag: `heart-${root.id}` });
  }
  const mine = new Set(db.prepare('SELECT emoji FROM reactions WHERE message_id = ? AND user_id = ?').all(root.id, req.user.id).map((r) => r.emoji));
  res.json({ hearts, hearted: mine.has('heart'), reactions: summary.map((r) => ({ ...r, mine: mine.has(r.emoji) })) });
}
api.post('/messages/:id/heart', wrap((req, res) => reactTo(req, res, 'heart'))); // tim tím: react mặc định
api.post('/messages/:id/react', wrap((req, res) => reactTo(req, res, String(req.body.emoji || ''))));
// Ai đã react: theo từng emoji
// Dịch một tin nhắn sang ngôn ngữ của người xem (theo yêu cầu, lưu lại để lần sau không gọi AI nữa)
api.post('/messages/:id/translate', wrap(async (req, res) => {
  rateLimit(`mtr:${req.user.id}`, 30, 60_000);
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(int(req.params.id));
  if (!msg || msg.deleted) throw notFound('Tin nhắn không tồn tại');
  const g = getGroup(msg.group_id);
  if (!['hot', 'trend', 'country', 'region', 'province', 'topic', 'global', 'continent'].includes(g.type)) requireMember(msg.group_id, req.user.id);
  if (isBlockedEither(req.user.id, msg.user_id)) throw forbidden();
  const text = (msg.body || '').trim();
  if (!text) throw bad('Tin nhắn này không có chữ để dịch');
  const lang = isLang(req.body.lang) ? req.body.lang : isLang(req.user.language) ? req.user.language : 'vi';
  const hit = db.prepare('SELECT body, same FROM msg_tr WHERE message_id = ? AND lang = ? AND src = ?').get(msg.id, lang, text);
  if (hit) return res.json({ text: hit.body, same: !!hit.same, lang });
  if (!aiReady()) throw bad('Tính năng dịch chưa được bật');
  let out = null;
  const t0 = Date.now();
  try { out = await translateText(text, lang); } catch (e) { console.error('[dịch tin] lỗi:', e.message); }
  if (Date.now() - t0 > 3000) console.error(`[dịch tin] chậm: ${Date.now() - t0}ms`);
  if (!out) throw new HttpError(503, 'Chưa dịch được lúc này, hãy thử lại sau');
  db.prepare('INSERT OR REPLACE INTO msg_tr (message_id, lang, src, body, same, updated_at) VALUES (?,?,?,?,?,?)').run(msg.id, lang, text, out.text, out.same ? 1 : 0, now());
  res.json({ text: out.text, same: out.same, lang });
}));
// Tự động dịch tin nhắn trong nhóm chat và chủ đề sang ngôn ngữ của người xem (không dịch tin nhắn riêng).
// Bản dịch lưu vào msg_tr nên mỗi tin chỉ dịch một lần cho mỗi ngôn ngữ; tin chưa có bản dịch được gom lại dịch trong một lần gọi AI (Groq trước vì nhanh, Gemini dự phòng).
// Tin chỉ có emoji/link/@tên hoặc rõ ràng cùng chữ viết với ngôn ngữ người xem (Việt, Thái, Trung) thì bỏ qua, không gọi AI.
const AUTO_TR_MAX = 30, AUTO_TR_CHUNK = 10; // gói nhỏ: mô hình nhanh ít gán nhầm bản dịch giữa các tin
// Một lần: xoá bản dịch đã lưu không đáng tin (chữ Miến Điện… do mô hình nhanh dịch, hoặc "đã cùng ngôn ngữ" mà vẫn là chữ ngoại ngữ) để dịch lại
if (!db.prepare("SELECT 1 FROM app_kv WHERE key = 'msgtr_clean_v1'").get()) {
  const n = purgeBadMsgTranslations();
  db.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES ('msgtr_clean_v1', ?)").run(String(n));
  if (n) console.log(`[dịch tự động] đã xoá ${n} bản dịch không đáng tin để dịch lại`);
}
const autoTrBusy = new Map(); // `${id}:${lang}` -> Promise đang dịch (nhiều người cùng mở một nhóm thì chỉ dịch một lần)
const trWorthy = (text, lang) => {
  const core = text.replace(/https?:\/\/\S+/g, '').replace(/[@#][\p{L}\p{N}_.]+/gu, '');
  if (!/\p{L}[\p{L}\p{M}]+/u.test(core)) return false; // tính cả dấu (\p{M}): chữ Miến Điện, Thái, Hindi… xen dấu nguyên âm giữa các chữ
  return !(['vi', 'th', 'zh'].includes(lang) && guessLang(core) === lang);
};
api.post('/messages/auto-translate', wrap(async (req, res) => {
  rateLimit(`atr:${req.user.id}`, 40, 60_000);
  const lang = isLang(req.body.lang) ? req.body.lang : isLang(req.user.language) ? req.user.language : 'vi';
  const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, AUTO_TR_MAX);
  if (!ids.length) return res.json({ items: [] });
  const rows = db.prepare(`SELECT m.id, m.group_id, m.user_id, m.body, g.type FROM messages m JOIN groups g ON g.id = m.group_id WHERE m.id IN (${ids.map(() => '?').join(',')}) AND m.deleted = 0`).all(...ids);
  const memberOf = new Map();
  const canRead = (r) => {
    if (r.type === 'dm') return false;
    if (['hot', 'trend', 'country', 'region', 'province', 'topic', 'global', 'continent'].includes(r.type)) return true;
    if (!memberOf.has(r.group_id)) memberOf.set(r.group_id, !!getMember(r.group_id, req.user.id));
    return memberOf.get(r.group_id);
  };
  const want = rows.filter((r) => r.user_id !== req.user.id && canRead(r) && !isBlockedEither(req.user.id, r.user_id))
    .map((r) => ({ id: r.id, text: String(r.body || '').trim() })).filter((r) => r.text && trWorthy(r.text, lang));
  const items = [];
  const miss = [];
  const hitQ = db.prepare('SELECT body, same FROM msg_tr WHERE message_id = ? AND lang = ? AND src = ?');
  for (const w of want) {
    const hit = hitQ.get(w.id, lang, w.text);
    if (hit) { if (!hit.same) items.push({ id: w.id, text: hit.body }); } else miss.push(w);
  }
  if (miss.length && aiReady()) {
    const waits = [];
    const fresh = [];
    for (const w of miss) { const p = autoTrBusy.get(`${w.id}:${lang}`); if (p) waits.push(p.then((r) => [w.id, r])); else fresh.push(w); }
    for (let i = 0; i < fresh.length; i += AUTO_TR_CHUNK) {
      const chunk = fresh.slice(i, i + AUTO_TR_CHUNK);
      const job = translateMany(chunk, lang).catch((e) => { console.error('[dịch tự động] lỗi:', e.message); return new Map(); });
      for (const w of chunk) {
        const key = `${w.id}:${lang}`;
        const p = job.then((m) => {
          const r = m.get(w.id) || null;
          if (r) db.prepare('INSERT OR REPLACE INTO msg_tr (message_id, lang, src, body, same, updated_at) VALUES (?,?,?,?,?,?)').run(w.id, lang, w.text, r.text, r.same ? 1 : 0, now());
          return r;
        }).finally(() => autoTrBusy.delete(key));
        autoTrBusy.set(key, p);
        waits.push(p.then((r) => [w.id, r]));
      }
    }
    for (const [id, r] of await Promise.all(waits)) if (r && !r.same) items.push({ id, text: r.text });
  }
  res.json({ items });
}));
api.get('/messages/:id/reactions', wrap((req, res) => {
  const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(int(req.params.id));
  if (!msg || msg.deleted) throw notFound('Tin nhắn không tồn tại');
  const g = getGroup(msg.group_id);
  if (!['hot', 'trend', 'country', 'region', 'province', 'topic'].includes(g.type)) requireMember(msg.group_id, req.user.id);
  const root = msg.fwd_id || msg.id;
  const rows = db.prepare('SELECT emoji, user_id FROM reactions WHERE message_id = ? ORDER BY created_at LIMIT 400').all(root);
  const by = new Map();
  for (const r of rows) {
    const u = getUser(r.user_id);
    if (!u || u.status === 'deleted') continue;
    if (!by.has(r.emoji)) by.set(r.emoji, []);
    by.get(r.emoji).push(publicUser(u));
  }
  res.json({ reactions: [...by].map(([emoji, users]) => ({ emoji, users })) });
}));

// ---- Emoji tùy chỉnh: ai cũng xem và dùng được; chỉ Admin thêm, đổi tên, ẩn, xóa ----
// Hashtag của ngày hiển thị ở đầu Đẩy trend: bấm vào mở tab "Mới nhất" của X. Chỉ admin chỉnh; không lấy dữ liệu từ X
const TAG_MAX = 5;
const TAG_RE = /^[\p{L}\p{N}_]{1,60}$/u;
const readTags = () => { try { const a = JSON.parse(db.prepare("SELECT value FROM app_kv WHERE key = 'trend_tags'").get()?.value || '[]'); return Array.isArray(a) ? a.filter((t) => TAG_RE.test(t)).slice(0, TAG_MAX) : []; } catch { return []; } };
// Từ 2 hashtag trở lên: mỗi hashtag là một chat con của Đẩy trend (cột messages.tag). Link vẫn chỉ được đăng một lần trong cả Đẩy trend.
// Chọn chat: hashtag được yêu cầu (nếu còn trong danh sách), không thì hashtag xuất hiện trong chữ, không nữa thì hashtag đầu tiên.
function trendTagOf(requested, text = '') {
  const tags = readTags();
  if (tags.length < 2) return null;
  const want = String(requested || '').replace(/^[#＃]+/, '').toLowerCase();
  const hit = want && tags.find((t) => t.toLowerCase() === want);
  if (hit) return hit;
  const words = new Set([...String(text || '').matchAll(/[#＃]([\p{L}\p{N}_]+)/gu)].map((m) => m[1].toLowerCase()));
  return tags.find((t) => words.has(t.toLowerCase())) || tags[0];
}
// Lọc tin của một chat con. Chat đầu tiên nhận cả tin cũ chưa có hashtag và tin của hashtag đã bị gỡ, để không tin nào bị mất
function tagFilter(requested) {
  const tags = readTags();
  if (tags.length < 2 || !requested) return { sql: '', args: [] };
  const tag = tags.find((t) => t.toLowerCase() === String(requested).replace(/^[#＃]+/, '').toLowerCase()) || tags[0];
  if (tag !== tags[0]) return { sql: 'AND tag = ?', args: [tag] };
  return { sql: `AND (tag IS NULL OR tag NOT IN (${tags.slice(1).map(() => '?').join(',')}))`, args: tags.slice(1) };
}
// Tự xóa link thiếu hashtag: bật mặc định cho mọi hashtag; Admin tắt riêng từng hashtag (app_kv lưu danh sách hashtag đã tắt)
const readNoAutoRemove = () => { try { const a = JSON.parse(db.prepare("SELECT value FROM app_kv WHERE key = 'trend_tag_keep'").get()?.value || '[]'); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } };
const autoRemoveOn = (tag) => !readNoAutoRemove().some((t) => t.toLowerCase() === String(tag).toLowerCase());
api.get('/trend/tags', wrap(async (_req, res) => {
  const tags = readTags();
  res.json({ tags, max: TAG_MAX, off: readNoAutoRemove().filter((t) => tags.includes(t)), labels: tags.length ? await tagLabels(tags) : {} });
}));
// Gỡ hashtag: xóa luôn các link đã đăng cho hashtag đó (không trừ xu: link được đăng đúng lúc đó, chỉ là hashtag hết dùng).
// Gồm mọi tin đang gắn một hashtag không còn trong danh sách (kể cả tin của hashtag đã gỡ từ trước), và tin cũ chưa gắn chat
// mà bài X có hashtag vừa gỡ (nhưng không có hashtag nào còn lại).
function purgeRemovedTags(removed, remaining) {
  const gid = trendGroupId();
  const low = (s) => String(s).toLowerCase();
  const has = (text, tag) => new RegExp('[#＃]' + tag + '(?![\\p{L}\\p{N}_])', 'iu').test(text); // hashtag chỉ gồm chữ, số, gạch dưới nên không cần thoát ký tự
  const rows = db.prepare("SELECT id, user_id, body, tag, preview FROM messages WHERE group_id = ? AND deleted = 0 AND body LIKE '%http%'").all(gid);
  const gone = [];
  for (const m of rows) {
    let text = m.body;
    try { const p = m.preview && m.preview !== '0' ? JSON.parse(m.preview) : null; if (p?.description) text += ' ' + p.description; } catch { /* bỏ qua */ }
    const own = m.tag && !remaining.some((t) => low(t) === low(m.tag));
    const orphan = !m.tag && removed.some((t) => has(text, t)) && !remaining.some((t) => has(text, t));
    if (own || orphan) gone.push(m);
  }
  const ids = memberIds(gid);
  for (const m of gone) {
    db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(m.id);
    hub.sendMany(ids, { type: 'message_deleted', groupId: gid, messageId: m.id });
  }
  for (const s of db.prepare("SELECT id, tag FROM trend_submissions WHERE status = 'pending' AND tag IS NOT NULL").all()) {
    if (!remaining.some((t) => low(t) === low(s.tag))) db.prepare("UPDATE trend_submissions SET status = 'rejected', note = ?, decided_at = ? WHERE id = ?").run(`Hashtag #${s.tag} đã được gỡ`, now(), s.id);
  }
  return gone.length;
}
// Một lần khi khởi động: dọn tin của các hashtag đã gỡ từ trước khi có tính năng xóa khi gỡ hashtag
if (!db.prepare("SELECT 1 FROM app_kv WHERE key = 'orphan_tag_purged'").get()) {
  const tagsNow = readTags();
  if (tagsNow.length) { const n = purgeRemovedTags([], tagsNow); if (n) console.log(`[trend] đã xóa ${n} link của hashtag đã gỡ từ trước`); }
  db.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES ('orphan_tag_purged', '1')").run();
}
api.put('/admin/trend/tags', adminOnly, wrap((req, res) => {
  rateLimit(`ttags:${req.user.id}`, 30, 60_000);
  if (!Array.isArray(req.body.tags)) throw bad('Danh sách hashtag không hợp lệ');
  const tags = [...new Set(req.body.tags.map((t) => String(t).trim().replace(/^[#＃]+/, '')).filter(Boolean))];
  if (tags.length > TAG_MAX) throw bad(`Tối đa ${TAG_MAX} hashtag`);
  const badTag = tags.find((t) => !TAG_RE.test(t));
  if (badTag) throw bad(`Hashtag "${badTag}" không hợp lệ: chỉ gồm chữ, số, gạch dưới, không có dấu cách`);
  const before = readTags();
  db.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES ('trend_tags', ?)").run(JSON.stringify(tags));
  const removedTags = before.filter((t) => !tags.some((n) => n.toLowerCase() === t.toLowerCase()));
  const purged = purgeRemovedTags(removedTags, tags);
  // autoRemove: { hashtag: true/false } — false thì link thiếu hashtag này không bị tự xóa; không gửi thì giữ như cũ
  const ar = req.body.autoRemove;
  if (ar && typeof ar === 'object' && !Array.isArray(ar)) {
    const off = tags.filter((t) => Object.entries(ar).some(([k, v]) => v === false && k.replace(/^[#＃]+/, '').toLowerCase() === t.toLowerCase()));
    db.prepare("INSERT OR REPLACE INTO app_kv (key, value) VALUES ('trend_tag_keep', ?)").run(JSON.stringify(off));
  }
  const off = readNoAutoRemove().filter((t) => tags.includes(t));
  log(req.user.id, 'set_trend_tags', { reason: tags.join(' ') + (off.length ? ` (không tự xóa: ${off.map((t) => '#' + t).join(' ')})` : '') + (purged ? ` (đã xóa ${purged} link của ${removedTags.map((t) => '#' + t).join(' ')})` : '') });
  hub.sendMany(memberIds(trendGroupId()), { type: 'trend_tags', tags, off });
  res.json({ tags, off, purged });
}));
const emojiDto = (e) => ({ id: e.id, name: e.name, url: e.url, hidden: !!e.hidden });
const tellEmojiChanged = () => hub.sendMany(db.prepare("SELECT id FROM users WHERE status = 'active'").all().map((u) => u.id), { type: 'emoji_changed' });
// trả cả emoji đã ẩn (cờ hidden) để tin cũ vẫn hiển thị hình; bảng chọn chỉ liệt kê emoji không ẩn
api.get('/emoji', wrap((_req, res) => res.json({ emoji: activeEmoji().map(emojiDto), limit: EMOJI_LIMIT })));
api.get('/admin/emoji', adminOnly, wrap((_req, res) => {
  res.json({
    limit: EMOJI_LIMIT,
    emoji: activeEmoji().map((e) => ({ ...emojiDto(e), hidden: !!e.hidden, createdAt: e.created_at, createdBy: e.created_by ? publicUser(getUser(e.created_by)).displayName : null, uses: usageOf(e.name) })),
  });
}));
api.post('/admin/emoji', adminOnly, wrap((req, res) => {
  rateLimit(`emoji:${req.user.id}`, 30, 60_000);
  const name = str(req.body.name, 40).toLowerCase();
  const url = String(req.body.imageUrl || '');
  const bad1 = checkEmojiName(name) || checkEmojiFile(url, UPLOAD_DIR);
  if (bad1) throw bad(bad1);
  if (activeEmoji().length >= EMOJI_LIMIT) throw bad(`Đã đủ ${EMOJI_LIMIT} emoji, hãy xóa bớt trước khi thêm`);
  const id = addEmoji(name, url, req.user.id);
  log(req.user.id, 'add_emoji', { reason: name });
  tellEmojiChanged();
  res.status(201).json({ emoji: emojiDto(db.prepare('SELECT * FROM custom_emoji WHERE id = ?').get(id)) });
}));
api.patch('/admin/emoji/:id', adminOnly, wrap((req, res) => {
  const e = db.prepare('SELECT * FROM custom_emoji WHERE id = ? AND deleted_at IS NULL').get(int(req.params.id));
  if (!e) throw notFound('Không tìm thấy emoji');
  if (req.body.name !== undefined) {
    const name = str(req.body.name, 40).toLowerCase();
    const err = name === e.name ? null : checkEmojiName(name, e.id);
    if (err) throw bad(err);
    db.prepare('UPDATE custom_emoji SET name = ? WHERE id = ?').run(name, e.id);
  }
  if (req.body.hidden !== undefined) db.prepare('UPDATE custom_emoji SET hidden = ? WHERE id = ?').run(req.body.hidden ? 1 : 0, e.id);
  log(req.user.id, 'edit_emoji', { reason: e.name });
  tellEmojiChanged();
  res.json({ emoji: emojiDto(db.prepare('SELECT * FROM custom_emoji WHERE id = ?').get(e.id)) });
}));
api.delete('/admin/emoji/:id', adminOnly, wrap((req, res) => {
  const e = db.prepare('SELECT * FROM custom_emoji WHERE id = ? AND deleted_at IS NULL').get(int(req.params.id));
  if (!e) throw notFound('Không tìm thấy emoji');
  tx(() => {
    db.prepare('UPDATE custom_emoji SET deleted_at = ? WHERE id = ?').run(now(), e.id);
    db.prepare('DELETE FROM reactions WHERE emoji = ?').run(`e:${e.id}`); // react bằng emoji đã xóa biến mất
  });
  log(req.user.id, 'delete_emoji', { reason: e.name });
  tellEmojiChanged();
  res.json({ ok: true });
}));

// ---- Lời chào khi mở app: Admin cấu hình lời chúc ; ảnh lấy từ kho ảnh chung; mỗi lần hiện chọn ngẫu nhiên một lời và một ảnh -------
db.exec(`CREATE TABLE IF NOT EXISTS greetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL DEFAULT 'both', occasion TEXT NOT NULL DEFAULT 'any', text TEXT NOT NULL, texts TEXT,
  image_url TEXT, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at INTEGER NOT NULL)`);
db.exec(`CREATE TABLE IF NOT EXISTS greeting_images (id INTEGER PRIMARY KEY AUTOINCREMENT, url TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)`);
const GREETING_OCC = ['any', 'morning', 'noon', 'afternoon', 'evening', 'weekend'];
// Mỗi lần popup lời chào thực sự hiện: thời gian mở (ms) và cách đóng (button: bấm "Vào chat", x: nút đóng, outside: chạm ngoài/Esc, left: rời app khi đang mở)
db.exec(`CREATE TABLE IF NOT EXISTS greeting_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT, greeting_id INTEGER NOT NULL, user_id INTEGER NOT NULL, chars INTEGER NOT NULL DEFAULT 0,
  shown_at INTEGER NOT NULL, ms INTEGER, how TEXT)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_greeting_views ON greeting_views (greeting_id, shown_at)');
// "Đã đọc": mở đủ lâu để đọc hết lời chào (khoảng 20 ký tự mỗi giây, tối thiểu 2 giây); "lướt qua": đóng trong vòng 1,5 giây
const greetReadMs = (chars) => Math.max(2000, chars * 50);
function greetingStats(rows) {
  const closed = rows.filter((r) => r.ms != null);
  const ms = closed.map((r) => r.ms).sort((a, b) => a - b);
  const how = {};
  for (const r of closed) how[r.how] = (how[r.how] || 0) + 1;
  return {
    shown: rows.length, users: new Set(rows.map((r) => r.user_id)).size, closed: closed.length,
    read: closed.filter((r) => r.ms >= greetReadMs(r.chars)).length, skipped: closed.filter((r) => r.ms < 1500).length,
    medianMs: ms.length ? ms[Math.floor(ms.length / 2)] : null, how,
  };
}
const greetingDto = (g) => ({ id: g.id, occasion: g.occasion, text: g.text, active: !!g.active, langs: Object.keys(JSON.parse(g.texts || '{}')).length, createdAt: g.created_at });
function greetingFields(b, cur = {}) {
  const occasion = b.occasion === undefined ? cur.occasion || 'any' : String(b.occasion);
  if (!GREETING_OCC.includes(occasion)) throw bad('Dịp không hợp lệ');
  const text = b.text === undefined ? cur.text || '' : str(b.text, 400);
  if (text.length < 2) throw bad('Hãy viết lời chào (ít nhất 2 ký tự)');
  return { occasion, text };
}
// dịch sẵn sang các ngôn ngữ còn lại lúc lưu (nền), để lúc mở app không phải chờ
async function translateGreeting(id) {
  const g = db.prepare('SELECT * FROM greetings WHERE id = ?').get(id);
  if (!g || !aiReady()) return;
  const texts = {};
  for (const lang of ['vi', 'en', 'th', 'zh', 'es', 'pt']) { // cả tiếng Việt: lời có thể được viết bằng ngôn ngữ nào cũng được
    try { const r = await translateText(g.text, lang); if (r?.text) texts[lang] = r.text; } catch (e) { console.error('[dịch lời chào]', lang, e.message); }
  }
  db.prepare('UPDATE greetings SET texts = ? WHERE id = ? AND text = ?').run(JSON.stringify(texts), id, g.text);
}
api.get('/admin/greetings', adminOnly, wrap((_req, res) => {
  const since = now() - 30 * 86400_000;
  const views = db.prepare('SELECT greeting_id, user_id, chars, ms, how FROM greeting_views WHERE shown_at >= ?').all(since);
  const by = {};
  for (const v of views) (by[v.greeting_id] ||= []).push(v);
  res.json({ stats: greetingStats(views), greetings: db.prepare('SELECT * FROM greetings ORDER BY id DESC').all().map((g) => ({ ...greetingDto(g), stats: greetingStats(by[g.id] || []) })), images: db.prepare('SELECT id, url, active FROM greeting_images ORDER BY id DESC').all().map((i) => ({ id: i.id, url: i.url, active: !!i.active })), ai: aiReady() });
}));
api.post('/admin/greetings', adminOnly, wrap((req, res) => {
  const f = greetingFields(req.body || {});
  const r = db.prepare('INSERT INTO greetings (occasion, text, active, created_by, created_at) VALUES (?,?,?,?,?)').run(f.occasion, f.text, req.body.active === false ? 0 : 1, req.user.id, now());
  log(req.user.id, 'add_greeting', { reason: f.text.slice(0, 60) });
  translateGreeting(Number(r.lastInsertRowid)).catch(() => {});
  res.status(201).json({ greeting: greetingDto(db.prepare('SELECT * FROM greetings WHERE id = ?').get(r.lastInsertRowid)) });
}));
api.patch('/admin/greetings/:id', adminOnly, wrap((req, res) => {
  const g = db.prepare('SELECT * FROM greetings WHERE id = ?').get(int(req.params.id));
  if (!g) throw notFound('Không tìm thấy lời chào');
  const f = greetingFields(req.body || {}, g);
  const active = req.body.active === undefined ? g.active : req.body.active ? 1 : 0;
  const changed = f.text !== g.text;
  db.prepare('UPDATE greetings SET occasion = ?, text = ?, active = ?, texts = ? WHERE id = ?').run(f.occasion, f.text, active, changed ? null : g.texts, g.id);
  if (changed) translateGreeting(g.id).catch(() => {});
  res.json({ greeting: greetingDto(db.prepare('SELECT * FROM greetings WHERE id = ?').get(g.id)) });
}));
api.delete('/admin/greetings/:id', adminOnly, wrap((req, res) => {
  const g = db.prepare('SELECT * FROM greetings WHERE id = ?').get(int(req.params.id));
  if (!g) throw notFound('Không tìm thấy lời chào');
  db.prepare('DELETE FROM greetings WHERE id = ?').run(g.id);
  res.json({ ok: true });
}));
// Kho ảnh chung của lời chào
api.post('/admin/greeting-images', adminOnly, wrap((req, res) => {
  const url = checkUploadUrl(req.body?.imageUrl);
  if (db.prepare('SELECT COUNT(*) c FROM greeting_images').get().c >= 100) throw bad('Kho ảnh tối đa 100 ảnh');
  const r = db.prepare('INSERT INTO greeting_images (url, active, created_at) VALUES (?,1,?)').run(url, now());
  res.status(201).json({ image: { id: Number(r.lastInsertRowid), url, active: true } });
}));
api.patch('/admin/greeting-images/:id', adminOnly, wrap((req, res) => {
  db.prepare('UPDATE greeting_images SET active = ? WHERE id = ?').run(req.body?.active ? 1 : 0, int(req.params.id));
  res.json({ ok: true });
}));
api.delete('/admin/greeting-images/:id', adminOnly, wrap((req, res) => {
  db.prepare('DELETE FROM greeting_images WHERE id = ?').run(int(req.params.id));
  res.json({ ok: true });
}));
// Admin: nhờ AI soạn bản nháp (không lưu, Admin duyệt rồi mới thêm)
api.post('/admin/greetings/draft', adminOnly, wrap(async (req, res) => {
  rateLimit(`gdraft:${req.user.id}`, 10, 60_000);
  if (!aiReady()) throw new HttpError(503, 'Chưa cấu hình khoá AI');
  const occ = GREETING_OCC.includes(req.body.occasion) ? req.body.occasion : 'any';
  const tone = str(req.body.tone, 40) || 'dễ thương';
  const n = Math.min(Math.max(int(req.body.count) || 10, 1), 15);
  const occTxt = { any: 'bất kỳ lúc nào trong ngày', morning: 'buổi sáng', noon: 'buổi trưa', afternoon: 'buổi chiều', evening: 'buổi tối', weekend: 'cuối tuần' }[occ];
  const prompt = [
    `Viết ${n} lời chào ngắn bằng tiếng Việt gửi tới fan của LingOrm khi họ mở app, như thể lời chúc dành cho fan từ Ling và Orm (cặp đôi LingOrm).`,
    `Thời điểm: ${occTxt}. Giọng điệu: ${tone}.`,
    'Mỗi lời 1 đến 2 câu, tối đa 140 ký tự, thân thiện, tích cực, không hứa hẹn gặp mặt hay thông tin thật về đời tư, không nhắc tên người dùng, không dùng emoji, không lặp ý.',
    'Chỉ trả về JSON: {"greetings":["...","..."]}',
  ].join('\n');
  let txt;
  try { txt = await llmGenerate(prompt, { timeout: 20_000, deadline: 30_000 }); } catch (e) { throw new HttpError(503, 'AI chưa trả lời được, hãy thử lại sau'); }
  let list = [];
  try { list = JSON.parse(String(txt || '').replace(/^```(?:json)?\s*|\s*```$/g, '')).greetings; } catch { /* để trống */ }
  list = (Array.isArray(list) ? list : []).map((x) => str(String(x), 400)).filter((x) => x.length >= 2).slice(0, n);
  if (!list.length) throw new HttpError(503, 'AI chưa trả lời được, hãy thử lại sau');
  res.json({ drafts: list });
}));
// Người dùng: một lời chào, ưu tiên đúng dịp (theo giờ địa phương của họ), không lặp lời vừa xem, ở đúng ngôn ngữ của họ
api.get('/greeting', wrap((req, res) => {
  if (req.user.greet_off) return res.json({ greeting: null });
  const h = Number(req.query.h), d = Number(req.query.d);
  if (h >= 14 && h < 22) return res.json({ greeting: null }); // 14-22 giờ không chào
  const all = db.prepare("SELECT * FROM greetings WHERE active = 1 AND occasion != 'afternoon'").all();
  if (!all.length) return res.json({ greeting: null });
  const now1 = [];
  if (h >= 5 && h < 11) now1.push('morning');
  if (h >= 11 && h < 14) now1.push('noon');
  if (h >= 22 || h < 5) now1.push('evening'); // bỏ buổi chiều; buổi tối chỉ từ 22 giờ
  if (d === 0 || d === 6) now1.push('weekend');
  const exact = all.filter((g) => now1.includes(g.occasion));
  let pool = exact.length ? exact : all.filter((g) => g.occasion === 'any');
  if (!pool.length) pool = all;
  const last = int(req.query.not);
  if (pool.length > 1) pool = pool.filter((g) => g.id !== last);
  const g = pool[Math.floor(Math.random() * pool.length)];
  const lang = isLang(req.user.language) ? req.user.language : 'vi';
  let text = g.text;
  try { text = JSON.parse(g.texts || '{}')[lang] || g.text; } catch { /* dùng bản gốc */ } // đúng ngôn ngữ người dùng cài đặt; chưa dịch xong thì dùng chữ gốc
  const imgs = db.prepare('SELECT url FROM greeting_images WHERE active = 1').all(); // ảnh ngẫu nhiên từ kho chung mỗi lần hiện
  const img = imgs.length ? imgs[Math.floor(Math.random() * imgs.length)].url : null;
  res.json({ greeting: { id: g.id, text, imageUrl: img } });
}));
// popup lời chào đã hiện thật (sau khi tải xong) và lúc đóng
api.post('/greeting/:id/view', wrap((req, res) => {
  const g = db.prepare('SELECT id FROM greetings WHERE id = ?').get(int(req.params.id));
  if (!g) throw notFound();
  const chars = Math.max(0, Math.min(2000, int(req.body?.chars) || 0));
  const r = db.prepare('INSERT INTO greeting_views (greeting_id, user_id, chars, shown_at) VALUES (?, ?, ?, ?)').run(g.id, req.user.id, chars, now());
  res.json({ viewId: Number(r.lastInsertRowid) });
}));
api.post('/greeting/views/:vid/close', wrap((req, res) => {
  const how = ['button', 'x', 'outside', 'left', 'off'].includes(req.body?.how) ? req.body.how : 'outside';
  const ms = Math.max(0, Math.min(600_000, int(req.body?.ms) || 0));
  db.prepare('UPDATE greeting_views SET ms = ?, how = ? WHERE id = ? AND user_id = ? AND ms IS NULL').run(ms, how, int(req.params.vid), req.user.id);
  res.json({ ok: true });
}));

// Chủ đề nóng: 38 tin nhắn nhận được nhiều tim nhất trong 24 giờ qua, ở các group công khai
const HOT_LIMIT = 38; // tối đa 38 tin
const hotMinHearts = () => Number(process.env.HOT_MIN_HEARTS || 38); // chỉ tin đạt ít nhất 38 tim (trong 24 giờ qua) mới vào Chủ đề nóng
// Chống trùng: cùng một liên kết (bỏ phần query/#) hoặc cùng nội dung chữ thì chỉ giữ tin nhiều tim nhất (đã xếp trước)
function hotKey(m) {
  const u = firstUrl(m.body || '');
  if (u) { try { const x = new URL(u); return 'u:' + x.hostname.replace(/^(www|m|mobile)\./, '').toLowerCase() + x.pathname.replace(/\/+$/, '').toLowerCase(); } catch { /* bỏ qua */ } }
  const t = (m.body || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (t.length >= 8) return 't:' + t;
  if (m.image_url) return 'i:' + m.image_url;
  return 'm:' + m.id;
}
function dedupeHot() {
  const seen = new Set();
  return (m) => { const k = hotKey(m); if (seen.has(k)) return false; seen.add(k); return true; };
}
// Bài do Admin đăng thẳng lên Chủ đề nóng (giống Đẩy trend: chỉ admin đăng, mọi người đọc và thả tim)
// Số "tin mới" ở Chủ đề nóng kể từ lần người dùng mở mục này: bài Admin đăng, chủ đề mới được duyệt hoặc mới được đặt nổi bật (không tính của chính mình)
function hotUnread(uid) {
  const seen = db.prepare('SELECT hot_seen FROM users WHERE id = ?').get(uid)?.hot_seen || 0;
  if (!seen) { db.prepare('UPDATE users SET hot_seen = ? WHERE id = ?').run(now(), uid); return 0; } // lần đầu: không đếm tin cũ
  const posts = db.prepare('SELECT COUNT(*) c FROM messages WHERE group_id = ? AND deleted = 0 AND user_id != ? AND created_at > ?').get(hotGroupId(), uid, seen).c;
  const topics = db.prepare("SELECT COUNT(*) c FROM groups WHERE type = 'topic' AND COALESCE(created_by, 0) != ? AND (COALESCE(approved_at, 0) > ? OR COALESCE(highlighted, 0) > ?)").get(uid, seen, seen).c;
  return posts + topics;
}
const tellHotNew = (exceptId) => hub.sendMany(db.prepare("SELECT id FROM users WHERE status = 'active' AND id != ?").all(exceptId || 0).map((u) => u.id), { type: 'hot_new' });
api.get('/hot/unread', wrap((req, res) => res.json({ unread: hotUnread(req.user.id) })));
api.post('/hot/seen', wrap((req, res) => { db.prepare('UPDATE users SET hot_seen = ? WHERE id = ?').run(now(), req.user.id); res.json({ unread: 0 }); }));
const HOT_POSTS_SHOWN = 10;
const hotPosts = () => db.prepare('SELECT * FROM messages WHERE group_id = ? AND deleted = 0 ORDER BY id DESC LIMIT ?').all(hotGroupId(), HOT_POSTS_SHOWN);
api.post('/hot/posts', adminOnly, wrap((req, res) => {
  rateLimit(`hotpost:${req.user.id}`, 20, 60_000);
  const body = str(req.body.body, 2000);
  const imageUrl = req.body.imageUrl ? checkUploadUrl(req.body.imageUrl) : null;
  if (!body && !imageUrl) throw bad('Bài đăng trống');
  const r = db.prepare('INSERT INTO messages (group_id, user_id, body, image_url, created_at) VALUES (?,?,?,?,?)').run(hotGroupId(), req.user.id, body, imageUrl, now());
  const m = db.prepare('SELECT * FROM messages WHERE id = ?').get(r.lastInsertRowid);
  res.status(201).json({ post: { ...messageDto(m, req.user.id), groupName: 'Chủ đề nóng' } });
  tellHotNew(req.user.id);
  digestAll(req.user.id, 'hot');
  // dịch tự động: đợi lấy xong xem trước (để dịch cả chữ của bài được dẫn link) rồi mới dịch
  const link = firstUrl(body);
  if (link) buildPreview(link, UPLOAD_DIR).then((p) => { if (p) db.prepare('UPDATE messages SET preview = ? WHERE id = ?').run(JSON.stringify(p), m.id); }).catch(() => {}).finally(() => scheduleMsgTranslate(m.id));
  else scheduleMsgTranslate(m.id);
}));

// Tương tác trong 24 giờ qua = tim + bình luận + trả lời; cần ít nhất ngưỡng (mặc định 38) mới vào Chủ đề nóng / Tổng hợp
function hotCore(viewerId, scope) {
  const types = scope ? [scope] : ['trend', 'country', 'region', 'province', 'topic'];
  const since = now() - DAY;
  return db
    .prepare(
      `SELECT * FROM (
         SELECT m.*,
           (SELECT COUNT(*) FROM reactions r WHERE r.message_id = m.id AND r.created_at > @since) AS hc,
           (SELECT COUNT(*) FROM comments c WHERE c.kind = 'msg' AND c.target_id = m.id AND c.created_at > @since) AS cc,
           (SELECT COUNT(*) FROM messages x WHERE x.reply_to = m.id AND x.deleted = 0 AND x.created_at > @since) AS rc
         FROM messages m JOIN groups g ON g.id = m.group_id
         WHERE g.type IN (${types.map((t) => `'${t}'`).join(',')}) AND m.deleted = 0 AND m.fwd_id IS NULL AND m.fwd IS NULL
       ) WHERE hc + cc + rc >= @min ORDER BY hc + cc + rc DESC, id DESC LIMIT @lim`
    )
    .all({ since, min: hotMinHearts(), lim: HOT_LIMIT * 4 }) // lấy dư để còn lọc tin của người bị chặn và tin trùng
    .map((m) => ({ ...m, score: m.hc + m.cc + m.rc }))
    .filter((m) => !viewerId || !isBlockedEither(viewerId, m.user_id))
    .filter(dedupeHot())
    .slice(0, HOT_LIMIT);
}
async function hotRows(viewerId, scope, backfill = true) {
    const rows = hotCore(viewerId, scope);
    // tin cũ chưa có xem trước: lấy bù một lần (lưu '0' nếu không có để khỏi thử lại)
    if (backfill) await Promise.all(
      rows.filter((m) => m.preview == null && firstUrl(m.body)).slice(0, 10).map(async (m) => {
        const p = await buildPreview(firstUrl(m.body), UPLOAD_DIR).catch(() => null);
        m.preview = p ? JSON.stringify(p) : '0';
        db.prepare('UPDATE messages SET preview = ? WHERE id = ?').run(m.preview, m.id);
      })
    );
    return rows;
}
api.get(
  '/hot',
  wrap(async (req, res) => {
    const scope = ['country', 'region', 'province'].includes(req.query.scope) ? req.query.scope : null;
    const rows = await hotRows(req.user.id, scope);
    res.json({
      pinned: hotPosts().map((m) => { const t = msgTexts(m, langOf(req)); return { ...messageDto(m, req.user.id), groupName: 'Chủ đề nóng', ...(t ? { tr: t } : {}) }; }),
      items: rows.map((m) => ({ ...messageDto(m, req.user.id), hearts: m.hc, interactions: m.score, groupName: groupNameFor(getGroup(m.group_id), langOf(req)) })),
    });
  })
);

// Xóa tin nhắn: admin hệ thống, mod (group công khai), admin (group riêng)
function canModerate(g, uid) {
  if (isSystemAdmin(uid)) return g.type !== 'private' && g.type !== 'dm';
  const m = getMember(g.id, uid);
  if (!m) return false;
  return (g.type !== 'private' && g.type !== 'dm' && m.role === 'mod') || (g.type === 'private' && m.role === 'admin');
}
const canKickMute = canModerate;

api.delete(
  '/messages/:id',
  wrap((req, res) => {
    const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(int(req.params.id));
    if (!msg) throw notFound();
    const g = getGroup(msg.group_id);
    const own = msg.user_id === req.user.id;
    if (!own && !canModerate(g, req.user.id)) throw forbidden();
    db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(msg.id);
    if (!own) {
      const reason = str(req.body?.reason, 300) || 'Vi phạm quy tắc cộng đồng';
      log(req.user.id, 'delete_message', { target: msg.user_id, group: g.id, message: msg.id, reason });
      notify(msg.user_id, 'moderation', ['msgDeleted', { g, r: reason }]);
    }
    hub.sendMany(memberIds(g.id), { type: 'message_deleted', groupId: g.id, messageId: msg.id });
    res.json({ ok: true });
  })
);

api.post(
  '/groups/:id/members/:uid/mute',
  wrap((req, res) => {
    const g = getGroup(int(req.params.id));
    const uid = int(req.params.uid);
    if (!g || !canKickMute(g, req.user.id)) throw forbidden();
    if (uid === req.user.id || !getMember(g.id, uid)) throw bad('Thành viên không hợp lệ');
    const minutes = Math.min(Math.max(int(req.body.minutes) || 60, 1), 60 * 24 * 30);
    const reason = str(req.body.reason, 300) || 'Vi phạm quy tắc cộng đồng';
    db.prepare('UPDATE members SET mod_muted_until = ? WHERE group_id = ? AND user_id = ?').run(now() + minutes * 60_000, g.id, uid);
    log(req.user.id, 'mute', { target: uid, group: g.id, reason });
    notify(uid, 'moderation', ['muted', { n: minutes, g, r: reason }]);
    res.json({ ok: true });
  })
);

api.post(
  '/groups/:id/members/:uid/kick',
  wrap((req, res) => {
    const g = getGroup(int(req.params.id));
    const uid = int(req.params.uid);
    if (!g || !canKickMute(g, req.user.id)) throw forbidden();
    if (uid === req.user.id || !getMember(g.id, uid)) throw bad('Thành viên không hợp lệ');
    if (isCreator(g, uid)) throw forbidden('Không thể xóa người tạo nhóm');
    if (g.type === 'private' && getMember(g.id, uid).role === 'admin' && !isCreator(g, req.user.id)) throw forbidden('Hãy gỡ quyền admin trước khi xóa');
    const given = str(req.body.reason, 300);
    const reason = given || (g.type === 'private' ? '' : 'Vi phạm quy tắc cộng đồng'); // nhóm riêng không cần lý do
    removeMember(g.id, uid);
    if (g.type !== 'private') db.prepare('INSERT OR IGNORE INTO bans (group_id, user_id) VALUES (?,?)').run(g.id, uid);
    log(req.user.id, 'kick', { target: uid, group: g.id, reason });
    notify(uid, 'moderation', reason ? ['kicked', { g, r: reason }] : ['kickedPriv', { g }]);
    res.json({ ok: true });
  })
);

// ============================================================================
// Bạn bè, chặn, nhắn tin 1-1
// ============================================================================
// Tìm người để kết bạn theo tên hiển thị (không dấu, không phân biệt hoa thường).
// Chỉ trả về người có thể nhận lời mời của mình (theo friend_policy, không chặn, không phải admin hệ thống).
const foldName = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
api.get(
  '/users/search',
  wrap((req, res) => {
    rateLimit(`us:${req.user.id}`, 60, 60_000);
    const me = req.user.id;
    const q = foldName(req.query.q).slice(0, 50);
    if (q.length < 2) return res.json({ users: [] });
    const hits = [];
    for (const u of db.prepare("SELECT * FROM users WHERE status = 'active' AND NOT (role = 'admin' AND is_super = 1) AND id != ?").all(me)) {
      const n = foldName(u.display_name);
      const at = n.indexOf(q);
      if (at < 0) continue;
      hits.push({ u, rank: n === q ? 0 : at === 0 ? 1 : n.includes(' ' + q) ? 2 : 3 });
    }
    hits.sort((a, b) => a.rank - b.rank || a.u.display_name.localeCompare(b.u.display_name, 'vi'));
    const users = [];
    for (const { u } of hits) {
      if (users.length >= 20) break;
      if (isBlockedEither(me, u.id)) continue;
      const friend = areFriends(me, u.id);
      const pending = friend ? null : db.prepare("SELECT * FROM friend_requests WHERE status='pending' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))").get(me, u.id, u.id, me);
      if (!friend && !pending) {
        if (u.friend_policy === 'none') continue;
        if (u.friend_policy === 'shared' && !shareGroup(me, u.id)) continue;
      }
      users.push({
        ...publicUser(u, me),
        relation: friend ? 'friend' : pending ? (pending.from_id === me ? 'sent' : 'received') : 'none',
        requestId: pending?.id,
      });
    }
    res.json({ users });
  })
);

api.get(
  '/users/:id',
  wrap((req, res) => {
    const id = int(req.params.id);
    const u = getUser(id);
    if (!u || (id !== req.user.id && isBlockedEither(req.user.id, id))) throw notFound('Không tìm thấy người dùng');
    const pending = db.prepare("SELECT * FROM friend_requests WHERE status='pending' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))").get(req.user.id, id, id, req.user.id);
    res.json({
      user: { ...publicUser(u, req.user.id), location: friendLocation(u, req.user.id) },
      relation: id === req.user.id ? 'self' : areFriends(req.user.id, id) ? 'friend' : pending ? (pending.from_id === req.user.id ? 'sent' : 'received') : 'none',
      requestId: pending?.id,
    });
  })
);

api.get(
  '/friends',
  wrap((req, res) => {
    const me = req.user.id;
    const friends = db.prepare('SELECT a, b FROM friends WHERE a = ? OR b = ?').all(me, me)
      .map((r) => (r.a === me ? r.b : r.a))
      .map((id) => { const fu = getUser(id); return { ...publicUser(fu, me), location: friendLocation(fu, me) }; })
      .sort((x, y) => x.displayName.localeCompare(y.displayName, 'vi'));
    const incoming = db.prepare("SELECT * FROM friend_requests WHERE to_id = ? AND status = 'pending' ORDER BY id DESC").all(me)
      .map((r) => ({ id: r.id, user: publicUser(getUser(r.from_id)), createdAt: r.created_at }));
    const outgoing = db.prepare("SELECT * FROM friend_requests WHERE from_id = ? AND status = 'pending' ORDER BY id DESC").all(me)
      .map((r) => ({ id: r.id, user: publicUser(getUser(r.to_id)), createdAt: r.created_at }));
    const blocked = db.prepare('SELECT blocked FROM blocks WHERE blocker = ?').all(me).map((r) => publicUser(getUser(r.blocked)));
    res.json({ friends, incoming, outgoing, blocked });
  })
);

api.post(
  '/friends/request',
  wrap((req, res) => {
    rateLimit(`fr:${req.user.id}`, 30, 3600_000);
    const me = req.user.id;
    const to = int(req.body.userId);
    const t = getUser(to);
    const generic = () => new HttpError(400, 'Không thể gửi lời mời kết bạn cho người này');
    if (!t || t.status !== 'active' || to === me || isBlockedEither(me, to)) throw generic();
    if (isSuper(to) || isSuper(me)) throw bad('Không thể kết bạn với admin hệ thống'); // chỉ Admin hệ thống (cấp cao nhất); Admin thường kết bạn bình thường
    if (areFriends(me, to)) throw bad('Hai bạn đã là bạn bè');
    if (t.friend_policy === 'none') throw generic();
    if (t.friend_policy === 'shared' && !shareGroup(me, to)) throw generic();
    const dup = db.prepare("SELECT 1 FROM friend_requests WHERE status='pending' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))").get(me, to, to, me);
    if (dup) throw bad('Đã có lời mời đang chờ');
    db.prepare('INSERT INTO friend_requests (from_id, to_id, created_at) VALUES (?,?,?)').run(me, to, now());
    notify(to, 'friend_request', ['friendReq', { u: req.user.display_name }]);
    res.status(201).json({ ok: true });
  })
);

function answerRequest(accept) {
  return wrap((req, res) => {
    const r = db.prepare("SELECT * FROM friend_requests WHERE id = ? AND to_id = ? AND status = 'pending'").get(int(req.params.id), req.user.id);
    if (!r) throw notFound('Lời mời không còn tồn tại');
    db.prepare('UPDATE friend_requests SET status = ? WHERE id = ?').run(accept ? 'accepted' : 'declined', r.id);
    if (accept) {
      if (isBlockedEither(r.from_id, r.to_id)) throw forbidden();
      const [a, b] = pair(r.from_id, r.to_id);
      db.prepare('INSERT OR IGNORE INTO friends (a, b, created_at) VALUES (?,?,?)').run(a, b, now());
      notify(r.from_id, 'friend_accept', ['friendOk', { u: req.user.display_name }]);
    }
    res.json({ ok: true });
  });
}
api.post('/friends/requests/:id/accept', answerRequest(true));
api.post('/friends/requests/:id/decline', answerRequest(false));
api.delete('/friends/requests/:id', wrap((req, res) => { // hủy lời mời đã gửi
  db.prepare("DELETE FROM friend_requests WHERE id = ? AND from_id = ? AND status = 'pending'").run(int(req.params.id), req.user.id);
  res.json({ ok: true });
}));

api.delete('/friends/:uid', wrap((req, res) => {
  const [a, b] = pair(req.user.id, int(req.params.uid));
  db.prepare('DELETE FROM friends WHERE a = ? AND b = ?').run(a, b);
  res.json({ ok: true });
}));

api.post('/blocks/:uid', wrap((req, res) => {
  const me = req.user.id, uid = int(req.params.uid);
  if (!getUser(uid) || uid === me) throw bad('Người dùng không hợp lệ');
  tx(() => {
    db.prepare('INSERT OR IGNORE INTO blocks (blocker, blocked) VALUES (?,?)').run(me, uid);
    const [a, b] = pair(me, uid);
    db.prepare('DELETE FROM friends WHERE a = ? AND b = ?').run(a, b);
    db.prepare("DELETE FROM friend_requests WHERE status='pending' AND ((from_id=? AND to_id=?) OR (from_id=? AND to_id=?))").run(me, uid, uid, me);
  });
  res.json({ ok: true }); // người bị chặn không được thông báo
}));
api.delete('/blocks/:uid', wrap((req, res) => {
  db.prepare('DELETE FROM blocks WHERE blocker = ? AND blocked = ?').run(req.user.id, int(req.params.uid));
  res.json({ ok: true });
}));

// Mở (hoặc tạo) cuộc trò chuyện 1-1 với bạn bè
api.post('/dm/:uid', wrap((req, res) => {
  const me = req.user.id, uid = int(req.params.uid);
  if (!getUser(uid) || !areFriends(me, uid) || isBlockedEither(me, uid)) throw forbidden('Chỉ nhắn tin riêng được khi đã là bạn bè');
  const [a, b] = pair(me, uid);
  const key = `dm:${a}:${b}`;
  let g = db.prepare('SELECT * FROM groups WHERE key = ?').get(key);
  if (!g) {
    tx(() => {
      const r = db.prepare("INSERT INTO groups (type, key, name, created_at) VALUES ('dm',?,?,?)").run(key, 'DM', now());
      addMember(Number(r.lastInsertRowid), me);
      addMember(Number(r.lastInsertRowid), uid);
      db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ?').run(Number(r.lastInsertRowid));
    });
    g = db.prepare('SELECT * FROM groups WHERE key = ?').get(key);
  }
  res.json({ group: groupDto(g, me, getMember(g.id, me)) });
}));

// ============================================================================
// Group riêng tư
// ============================================================================
const isPrivAdmin = (gid, uid) => getMember(gid, uid)?.role === 'admin';
const isCreator = (g, uid) => g.type === 'private' && !!g.created_by && g.created_by === uid;
// người tạo nhóm riêng luôn là admin của nhóm (trả lại quyền cho người đã bị gỡ trước đây)
db.prepare("UPDATE members SET role = 'admin' WHERE role != 'admin' AND EXISTS (SELECT 1 FROM groups g WHERE g.id = members.group_id AND g.type = 'private' AND g.created_by = members.user_id)").run();
function requirePrivAdmin(gid, uid) {
  const g = getGroup(gid);
  if (!g || g.type !== 'private') throw notFound('Không tìm thấy nhóm');
  if (!isPrivAdmin(gid, uid)) throw forbidden('Chỉ admin của nhóm mới làm được');
  return g;
}
// Ai được thêm thẳng vào nhóm riêng: bạn bè; Admin hệ thống thêm được bất kỳ ai (không cần kết bạn / chấp nhận).
// Luôn loại tài khoản không hoạt động và người đã chặn nhau.
// Admin hoặc người đạt cấp 5 (Tím Thủy Tổ): thêm ngay bất kỳ ai vào nhóm riêng, không cần kết bạn
const canAddAnyone = (uid) => isSystemAdmin(uid) || (getUser(uid)?.lvl || 0) >= 5;
const canAddToPrivate = (uid, id) => {
  if (id === uid || isBlockedEither(uid, id)) return false;
  if (canAddAnyone(uid)) return getUser(id)?.status === 'active';
  return areFriends(uid, id);
};
const memberCount = (gid) => db.prepare('SELECT COUNT(*) c FROM members WHERE group_id = ?').get(gid).c;
function assertRoom(g, extra) {
  if (memberCount(g.id) + extra > (g.member_limit || PRIVATE_LIMIT_DEFAULT)) throw bad('Nhóm đã đầy, không thể thêm thành viên');
}

// Tìm người để thêm vào nhóm riêng (Admin hoặc cấp 5): chỉ trả tên và ảnh đại diện, không lộ email
api.get('/people/search', wrap((req, res) => {
  if (!canAddAnyone(req.user.id)) throw forbidden('Cần đạt cấp Tím Thủy Tổ để tìm người dùng');
  rateLimit(`usearch:${req.user.id}`, 60, 60_000);
  const term = str(req.query.q, 60);
  if (term.length < 2) return res.json({ users: [] });
  const rows = db.prepare("SELECT * FROM users WHERE status = 'active' AND id != ? AND display_name LIKE ? ORDER BY display_name LIMIT 8").all(req.user.id, `%${term.replace(/[%_]/g, '')}%`);
  res.json({ users: rows.filter((u) => !isBlockedEither(req.user.id, u.id)).map((u) => ({ id: u.id, displayName: u.display_name, avatarColor: u.avatar_color, avatarUrl: u.avatar_url, status: u.status })) });
}));
api.post('/private', wrap((req, res) => {
  rateLimit(`pg:${req.user.id}`, 10, 3600_000);
  const name = str(req.body.name, 50);
  if (name.length < 2) throw bad('Tên nhóm cần ít nhất 2 ký tự');
  const avatar = req.body.avatarUrl ? checkUploadUrl(req.body.avatarUrl) : null;
  const ids = [...new Set((req.body.memberIds || []).map(int))].filter((id) => canAddToPrivate(req.user.id, id));
  const gid = tx(() => {
    const r = db.prepare("INSERT INTO groups (type, name, avatar_url, member_limit, created_by, created_at) VALUES ('private',?,?,?,?,?)").run(name, avatar, PRIVATE_LIMIT_DEFAULT, req.user.id, now());
    const gid = Number(r.lastInsertRowid);
    addMember(gid, req.user.id, 'admin'); // người tạo tự thành admin
    for (const id of ids) addMember(gid, id);
    db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ?').run(gid);
    return gid;
  });
  for (const id of ids) notify(id, 'group_invite', ['addedTo', { u: req.user.display_name, g: name }]);
  res.status(201).json({ group: groupDto(getGroup(gid), req.user.id, getMember(gid, req.user.id)) });
}));

api.patch('/private/:id', wrap((req, res) => {
  const g = requirePrivAdmin(int(req.params.id), req.user.id);
  if (req.body.name !== undefined) {
    const name = str(req.body.name, 50);
    if (name.length < 2) throw bad('Tên nhóm cần ít nhất 2 ký tự');
    db.prepare('UPDATE groups SET name = ? WHERE id = ?').run(name, g.id);
  }
  if (req.body.avatarUrl !== undefined) db.prepare('UPDATE groups SET avatar_url = ? WHERE id = ?').run(req.body.avatarUrl ? checkUploadUrl(req.body.avatarUrl) : null, g.id);
  if (req.body.memberLimit !== undefined) {
    const lim = int(req.body.memberLimit);
    if (!(lim >= 2 && lim <= PRIVATE_LIMIT_MAX)) throw bad(`Giới hạn phải từ 2 đến ${PRIVATE_LIMIT_MAX}`);
    if (lim < memberCount(g.id)) throw bad('Giới hạn nhỏ hơn số thành viên hiện tại');
    db.prepare('UPDATE groups SET member_limit = ? WHERE id = ?').run(lim, g.id);
  }
  res.json({ group: groupDto(getGroup(g.id), req.user.id, getMember(g.id, req.user.id)) });
}));

// Mời bạn bè (Admin hệ thống: bất kỳ ai) → vào nhóm ngay, không cần chấp nhận
api.post('/private/:id/invite', wrap((req, res) => {
  const g = requirePrivAdmin(int(req.params.id), req.user.id);
  const ids = [...new Set((req.body.userIds || []).map(int))].filter((id) => canAddToPrivate(req.user.id, id) && !getMember(g.id, id));
  if (!ids.length) throw bad(canAddAnyone(req.user.id) ? 'Không có người dùng hợp lệ để thêm' : 'Không có bạn bè hợp lệ để mời');
  assertRoom(g, ids.length);
  for (const id of ids) {
    addMember(g.id, id);
    db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ? AND user_id = ?').run(g.id, id);
    notify(id, 'group_invite', ['addedTo', { u: req.user.display_name, g }]);
  }
  res.json({ added: ids.length });
}));

api.get('/private/:id/links', wrap((req, res) => {
  const g = requirePrivAdmin(int(req.params.id), req.user.id);
  res.json({ links: db.prepare('SELECT code, expires_at, revoked FROM invites WHERE group_id = ? AND revoked = 0 AND expires_at > ? ORDER BY expires_at DESC').all(g.id, now()) });
}));
api.post('/private/:id/links', wrap((req, res) => {
  const g = requirePrivAdmin(int(req.params.id), req.user.id);
  const hours = Math.min(Math.max(int(req.body.hours) || 24, 1), 24 * 30);
  const code = randomToken(9);
  db.prepare('INSERT INTO invites (code, group_id, created_by, expires_at) VALUES (?,?,?,?)').run(code, g.id, req.user.id, now() + hours * 3600_000);
  res.status(201).json({ code, expiresAt: now() + hours * 3600_000 });
}));
api.delete('/private/links/:code', wrap((req, res) => {
  const inv = db.prepare('SELECT * FROM invites WHERE code = ?').get(str(req.params.code, 40));
  if (!inv) throw notFound();
  requirePrivAdmin(inv.group_id, req.user.id);
  db.prepare('UPDATE invites SET revoked = 1 WHERE code = ?').run(inv.code);
  res.json({ ok: true });
}));

function validInvite(code) {
  const inv = db.prepare('SELECT * FROM invites WHERE code = ?').get(str(code, 40));
  if (!inv || inv.revoked || inv.expires_at < now()) throw new HttpError(410, 'Liên kết mời đã hết hạn hoặc bị thu hồi');
  const g = getGroup(inv.group_id);
  if (!g) throw new HttpError(410, 'Nhóm không còn tồn tại');
  return { inv, g };
}
api.get('/invite/:code', wrap((req, res) => {
  const { g } = validInvite(req.params.code);
  res.json({ group: { id: g.id, name: groupNameFor(g, langOf(req)), memberCount: memberCount(g.id), joined: !!getMember(g.id, req.user.id) } });
}));
// Vào bằng link: phải chờ admin duyệt
api.post('/invite/:code/join', wrap((req, res) => {
  const { g } = validInvite(req.params.code);
  if (getMember(g.id, req.user.id)) throw bad('Bạn đã ở trong nhóm này');
  if (db.prepare("SELECT 1 FROM join_requests WHERE group_id = ? AND user_id = ? AND status = 'pending'").get(g.id, req.user.id)) throw bad('Yêu cầu của bạn đang chờ duyệt');
  db.prepare('INSERT INTO join_requests (group_id, user_id, created_at) VALUES (?,?,?)').run(g.id, req.user.id, now());
  for (const r of db.prepare("SELECT user_id FROM members WHERE group_id = ? AND role = 'admin'").all(g.id))
    notify(r.user_id, 'join_request', ['joinReq', { u: req.user.display_name, g }], { force: true, tag: `join-${g.id}` });
  res.status(201).json({ pending: true });
}));

api.get('/private/requests', wrap((req, res) => {
  const rows = db.prepare(
    `SELECT jr.*, g.name AS gname FROM join_requests jr JOIN groups g ON g.id = jr.group_id
     WHERE jr.status = 'pending' AND jr.group_id IN (SELECT group_id FROM members WHERE user_id = ? AND role = 'admin') ORDER BY jr.id DESC`
  ).all(req.user.id);
  res.json({ requests: rows.map((r) => ({ id: r.id, groupId: r.group_id, groupName: r.gname, user: publicUser(getUser(r.user_id)) })) });
}));
function answerJoin(approve) {
  return wrap((req, res) => {
    const r = db.prepare("SELECT * FROM join_requests WHERE id = ? AND status = 'pending'").get(int(req.params.id));
    if (!r) throw notFound('Yêu cầu không còn tồn tại');
    const g = requirePrivAdmin(r.group_id, req.user.id);
    if (approve) {
      assertRoom(g, 1);
      addMember(g.id, r.user_id);
      db.prepare('UPDATE members SET rules_ack = 1 WHERE group_id = ? AND user_id = ?').run(g.id, r.user_id);
      notify(r.user_id, 'join_approved', ['joinOk', { g }]);
    }
    db.prepare('UPDATE join_requests SET status = ? WHERE id = ?').run(approve ? 'approved' : 'rejected', r.id);
    res.json({ ok: true });
  });
}
api.post('/private/requests/:id/approve', answerJoin(true));
api.post('/private/requests/:id/reject', answerJoin(false));

api.post('/private/:id/admins/:uid', wrap((req, res) => {
  const g = requirePrivAdmin(int(req.params.id), req.user.id);
  if (!getMember(g.id, int(req.params.uid))) throw bad('Người này không ở trong nhóm');
  db.prepare("UPDATE members SET role='admin' WHERE group_id=? AND user_id=?").run(g.id, int(req.params.uid));
  res.json({ ok: true });
}));
api.delete('/private/:id/admins/:uid', wrap((req, res) => {
  const g = requirePrivAdmin(int(req.params.id), req.user.id);
  const admins = db.prepare("SELECT COUNT(*) c FROM members WHERE group_id=? AND role='admin'").get(g.id).c;
  if (admins <= 1) throw bad('Nhóm cần ít nhất 1 admin');
  if (isCreator(g, int(req.params.uid))) throw forbidden('Không thể gỡ quyền admin của người tạo nhóm');
  db.prepare("UPDATE members SET role='member' WHERE group_id=? AND user_id=?").run(g.id, int(req.params.uid));
  res.json({ ok: true });
}));

function leavePrivate(g, uid, res) {
  const m = getMember(g.id, uid);
  const others = memberCount(g.id) - 1;
  const otherAdmins = db.prepare("SELECT COUNT(*) c FROM members WHERE group_id=? AND role='admin' AND user_id != ?").get(g.id, uid).c;
  if (m.role === 'admin' && others > 0 && otherAdmins === 0) throw bad('Bạn là admin cuối cùng. Hãy chuyển quyền admin cho người khác trước khi rời.');
  removeMember(g.id, uid);
  if (others === 0) db.prepare('DELETE FROM groups WHERE id = ?').run(g.id);
  res.json({ ok: true });
}
api.delete('/private/:id', wrap((req, res) => {
  const g = requirePrivAdmin(int(req.params.id), req.user.id);
  const ids = memberIds(g.id);
  db.prepare('DELETE FROM groups WHERE id = ?').run(g.id); // giải tán
  for (const id of ids) if (id !== req.user.id) notify(id, 'group_dissolved', ['groupDissolved', { g }]);
  res.json({ ok: true });
}));

// ============================================================================
// Report & kiểm duyệt
// ============================================================================
api.post(
  '/reports',
  wrap((req, res) => {
    rateLimit(`rep:${req.user.id}`, 20, 3600_000);
    const reason = str(req.body.reason, 500);
    if (reason.length < 3) throw bad('Vui lòng nêu lý do');
    let targetId, g = null, snapshot = {}, msgId = null;
    if (req.body.messageId) {
      const msg = db.prepare('SELECT * FROM messages WHERE id = ?').get(int(req.body.messageId));
      if (!msg || msg.deleted) throw notFound('Tin nhắn không tồn tại');
      g = getGroup(msg.group_id);
      if (!getMember(g.id, req.user.id) && g.type !== 'topic') throw forbidden(); // chủ đề: ai cũng đọc nên ai cũng báo cáo được
      targetId = msg.user_id;
      msgId = msg.id;
      snapshot = { body: msg.body, image: msg.image_url };
    } else {
      targetId = int(req.body.userId);
      if (!getUser(targetId)) throw notFound('Người dùng không tồn tại');
      if (req.body.groupId) {
        g = getGroup(int(req.body.groupId));
        if (g && !getMember(g.id, req.user.id)) g = null;
      }
    }
    if (targetId === req.user.id) throw bad('Bạn không thể tự báo cáo mình');
    const r = db.prepare(
      `INSERT INTO reports (reporter_id, target_user_id, message_id, group_id, group_type, snapshot_body, snapshot_image, reason, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`
    ).run(req.user.id, targetId, msgId, g?.id ?? null, g?.type ?? 'dm', snapshot.body ?? null, snapshot.image ?? null, reason, now());
    // Người bị report không được biết ai report: không có thông báo cho họ.
    // Admin/mod nhận thông báo realtime.
    const handlers = new Set(db.prepare("SELECT id FROM users WHERE role='admin' AND status='active'").all().map((x) => x.id));
    if (g && g.type !== 'dm') {
      const role = g.type === 'private' ? 'admin' : 'mod';
      for (const x of db.prepare('SELECT user_id FROM members WHERE group_id = ? AND role = ?').all(g.id, role)) handlers.add(x.user_id);
    }
    handlers.delete(req.user.id);
    for (const h of handlers) {
      hub.send(h, { type: 'report_new', id: Number(r.lastInsertRowid) });
      notify(h, 'mod', ['reportNew', {}], { url: '/#/admin', tag: 'report-new', force: true }); // không nêu người báo cáo
    }
    res.status(201).json({ ok: true });
  })
);

function reportDto(r, viewerIsAdmin) {
  const target = getUser(r.target_user_id);
  return {
    id: r.id, groupId: r.group_id, groupType: r.group_type,
    groupName: r.group_id ? getGroup(r.group_id)?.name : null,
    messageId: r.message_id, snapshotBody: r.snapshot_body, snapshotImage: r.snapshot_image,
    reason: r.reason, status: r.status, resolution: r.resolution, note: r.note, createdAt: r.created_at,
    target: publicUser(target), targetStatus: target?.status,
    reporter: viewerIsAdmin ? publicUser(getUser(r.reporter_id)) : undefined, // mod không thấy người báo cáo
  };
}

// Hàng chờ: admin hệ thống thấy tất cả; mod/admin group chỉ thấy report trong group của mình
api.get('/reports', wrap((req, res) => {
  const admin = req.user.role === 'admin';
  const status = req.query.status === 'resolved' ? 'resolved' : 'open';
  const rows = admin
    ? db.prepare('SELECT * FROM reports WHERE status = ? ORDER BY id DESC LIMIT 200').all(status)
    : db.prepare(
        `SELECT r.* FROM reports r JOIN members m ON m.group_id = r.group_id AND m.user_id = ?
         WHERE r.status = ? AND ((r.group_type IN ('country','region','province','topic') AND m.role='mod') OR (r.group_type='private' AND m.role='admin'))
         ORDER BY r.id DESC LIMIT 200`
      ).all(req.user.id, status);
  res.json({ reports: rows.map((r) => reportDto(r, admin)) });
}));

const ACTIONS_GROUP = ['dismiss', 'delete_message', 'mute', 'kick'];
const ACTIONS_ADMIN = [...ACTIONS_GROUP, 'warn', 'lock_temp', 'lock_perm'];

api.post(
  '/reports/:id/resolve',
  wrap((req, res) => {
    const r = db.prepare("SELECT * FROM reports WHERE id = ? AND status = 'open'").get(int(req.params.id));
    if (!r) throw notFound('Report không còn tồn tại');
    const g = r.group_id ? getGroup(r.group_id) : null;
    const admin = req.user.role === 'admin';
    const groupHandler = g && g.type !== 'dm' && (g.type === 'private' ? isPrivAdmin(g.id, req.user.id) : getMember(g.id, req.user.id)?.role === 'mod');
    if (!admin && !groupHandler) throw forbidden();
    const action = req.body.action;
    if (!(admin ? ACTIONS_ADMIN : ACTIONS_GROUP).includes(action)) throw bad('Hành động không hợp lệ');
    const note = str(req.body.note, 300) || 'Vi phạm quy tắc cộng đồng';
    const target = r.target_user_id;

    tx(() => {
      if (action === 'delete_message' && r.message_id) {
        db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?').run(r.message_id);
        hub.sendMany(memberIds(r.group_id), { type: 'message_deleted', groupId: r.group_id, messageId: r.message_id });
        log(req.user.id, 'delete_message', { target, group: r.group_id, message: r.message_id, reason: note });
        notify(target, 'moderation', ['msgDeletedNoG', { r: note }]);
      }
      if (action === 'mute' && g && getMember(g.id, target)) {
        db.prepare('UPDATE members SET mod_muted_until = ? WHERE group_id = ? AND user_id = ?').run(now() + 24 * 3600_000, g.id, target);
        log(req.user.id, 'mute', { target, group: g.id, reason: note });
        notify(target, 'moderation', ['muted24', { g, r: note }]);
      }
      if (action === 'kick' && g && getMember(g.id, target)) {
        removeMember(g.id, target);
        if (g.type !== 'private') db.prepare('INSERT OR IGNORE INTO bans (group_id, user_id) VALUES (?,?)').run(g.id, target);
        log(req.user.id, 'kick', { target, group: g.id, reason: note });
        notify(target, 'moderation', ['kicked', { g, r: note }]);
      }
      if (action === 'warn') {
        log(req.user.id, 'warn', { target, reason: note });
        notify(target, 'moderation', ['warn', { r: note }]);
      }
      if (action === 'lock_temp' || action === 'lock_perm') lockUser(req.user.id, target, action === 'lock_temp' ? Math.min(int(req.body.days) || 7, 365) : null, note);
      db.prepare("UPDATE reports SET status='resolved', resolution=?, note=?, handled_by=?, handled_at=? WHERE id=?").run(action, note, req.user.id, now(), r.id);
    });
    notify(r.reporter_id, 'report_done', ['reportDone']);
    res.json({ ok: true });
  })
);

function lockUser(actor, uid, days, reason) {
  const t = getUser(uid);
  const sup = isSuper(actor);
  if (!t || (t.role === 'admin' && (!sup || t.is_super))) throw forbidden('Không thể khóa tài khoản này');
  if (!days && !sup) throw forbidden('Chỉ Admin hệ thống mới được khóa vĩnh viễn');
  db.prepare("UPDATE users SET status='locked', locked_until=? WHERE id=?").run(days ? now() + days * DAY : null, uid);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(uid);
  hub.send(uid, { type: 'locked' });
  log(actor, days ? 'lock_temp' : 'lock_perm', { target: uid, reason });
}

// Một lần: xóa các tin chỉ có chữ/ảnh (không có link) đang có trong Đẩy trend, trừ tin của Admin hệ thống
if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'mig_trend_nolink'").get()) {
  try {
    tx(() => {
      const ids = db.prepare("SELECT m.id, m.body, m.preview FROM messages m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND m.deleted = 0 AND u.role != 'admin'").all(trendGroupId())
        .filter((m) => !firstUrl(`${m.body || ''} ${m.preview || ''}`)).map((m) => m.id);
      const del = db.prepare('UPDATE messages SET deleted = 1 WHERE id = ?');
      for (const id of ids) del.run(id);
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('mig_trend_nolink', ?)").run(String(ids.length));
      if (ids.length) console.log(`[Đẩy trend] đã xóa ${ids.length} tin không có link`);
    });
  } catch (e) { console.error('[Đẩy trend]', e.message); }
}

// ============================================================================
// Thông báo
// ============================================================================
// Một lần: thông báo cũ (lưu sẵn chữ, chưa có mẫu) của người dùng không dùng tiếng Việt còn tên nhóm tiếng Việt → đổi sang tên theo ngôn ngữ của họ
if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'mig_notice_gname'").get()) {
  try {
    tx(() => {
      const langs = db.prepare("SELECT DISTINCT language l FROM users WHERE language IS NOT NULL AND language != 'vi'").all().map((r) => r.l).filter(isLang);
      const up = db.prepare("UPDATE notifications SET text = REPLACE(text, ?, ?) WHERE tpl IS NULL AND instr(text, ?) > 0 AND user_id IN (SELECT id FROM users WHERE language = ?)");
      for (const g of db.prepare("SELECT * FROM groups WHERE type IN ('global','country','region','province','topic','trend')").all()) {
        for (const l of langs) {
          const name = groupNameFor(g, l);
          if (name && g.name && name !== g.name && g.name.length >= 2) up.run(g.name, name, g.name, l);
        }
      }
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('mig_notice_gname', '1')").run();
    });
  } catch (e) { console.error('[thông báo cũ]', e.message); }
}
api.get('/notifications', wrap((req, res) => {
  const rows = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 50').all(req.user.id);
  res.json({
    notifications: rows.map((n) => ({ id: n.id, type: n.type, text: noticeText(n, langOf(req)), read: !!n.read, createdAt: n.created_at, url: n.url || null, msgId: n.msg_id || null })),
    unread: db.prepare('SELECT COUNT(*) c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c,
  });
}));
api.post('/notifications/read', wrap((req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
}));

// ============================================================================
// Bản tin
// ============================================================================
// Tim cho bản tin (bảng riêng, không tính vào Chủ đề nóng)
db.exec('CREATE TABLE IF NOT EXISTS news_hearts (news_id INTEGER NOT NULL, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (news_id, user_id))');
const newsHearts = (id) => db.prepare('SELECT COUNT(*) c FROM news_hearts WHERE news_id = ?').get(id).c;
// tên ngắn của bản tin cho thông báo (tiêu đề / nội dung / ảnh đều có thể trống)
const newsLabel = (n) => n.title || (n.body ? n.body.replace(/\s+/g, ' ').slice(0, 80) : 'có ảnh mới');
const NEWS_MAX_IMAGES = 4;
const newsImgs = (n) => { try { if (n.images) return JSON.parse(n.images); } catch { /* dùng cột cũ */ } return n.image_url ? [n.image_url] : []; };
function cleanNewsImages(list) {
  if (!Array.isArray(list)) throw bad('Danh sách ảnh không hợp lệ');
  const urls = [...new Set(list.map((u) => checkUploadUrl(u)))];
  if (urls.length > NEWS_MAX_IMAGES) throw bad(`Mỗi bản tin tối đa ${NEWS_MAX_IMAGES} ảnh`);
  return urls;
}
const newsDto = (n, uid, lang) => ({
  ...newsTexts(n, lang),
  commentCount: db.prepare("SELECT COUNT(*) c FROM comments WHERE kind = 'news' AND target_id = ?").get(n.id).c,
  imageUrls: newsImgs(n),
  hearts: newsHearts(n.id), hearted: !!db.prepare('SELECT 1 FROM news_hearts WHERE news_id = ? AND user_id = ?').get(n.id, uid),
  author: (() => { const a = getUser(n.author_id); return a && a.role !== 'admin' ? { id: a.id, displayName: publicUser(a).displayName, level: publicUser(a).level } : null; })(),
  mine: n.author_id === uid,
  id: n.id, imageUrl: newsImgs(n)[0] || null, pinned: !!n.pinned, edited: !!n.edited,
  createdAt: n.created_at, read: !!db.prepare('SELECT 1 FROM news_reads WHERE user_id=? AND news_id=?').get(uid, n.id),
});

// ---- thông báo đẩy ngoài app ----------------------------------------------------
api.get('/push/config', wrap((req, res) => {
  res.json({ publicKey: vapidPublicKey, subscribed: hasSubscription(req.user.id), prefs: getPrefs(req.user.id) });
}));
api.post('/push/subscribe', wrap((req, res) => {
  rateLimit(`push:${req.user.id}`, 20, 60_000);
  if (!saveSubscription(req.user.id, req.body.subscription, req.get('user-agent'))) throw bad('Đăng ký thông báo không hợp lệ');
  recompute(req.user.id);
  res.json({ ok: true, prefs: getPrefs(req.user.id) });
}));
api.post('/push/unsubscribe', wrap((req, res) => {
  removeSubscription(req.user.id, req.body.endpoint);
  res.json({ ok: true, subscribed: hasSubscription(req.user.id) });
}));
api.patch('/push/prefs', wrap((req, res) => {
  res.json({ prefs: setPrefs(req.user.id, req.body) });
}));

api.get('/news', wrap((req, res) => {
  const rows = db.prepare('SELECT * FROM news ORDER BY pinned DESC, id DESC LIMIT 100').all();
  const items = rows.map((n) => newsDto(n, req.user.id, req.user.language));
  res.json({ news: items, unread: items.filter((n) => !n.read).length });
}));
api.post('/news/read-all', wrap((req, res) => {
  db.prepare('INSERT OR IGNORE INTO news_reads (user_id, news_id) SELECT ?, id FROM news').run(req.user.id);
  res.json({ ok: true });
}));
api.post('/news/:id/read', wrap((req, res) => {
  db.prepare('INSERT OR IGNORE INTO news_reads (user_id, news_id) VALUES (?,?)').run(req.user.id, int(req.params.id));
  res.json({ ok: true });
}));

api.post('/admin/news', adminOnly, wrap((req, res) => {
  const title = str(req.body.title, 150), body = str(req.body.body, 5000);
  const imgs = req.body.imageUrls !== undefined ? cleanNewsImages(req.body.imageUrls) : req.body.imageUrl ? cleanNewsImages([req.body.imageUrl]) : [];
  if (!title && !body && !imgs.length) throw bad('Hãy nhập tiêu đề, nội dung hoặc chọn ảnh'); // tiêu đề và nội dung đều không bắt buộc
  const pinned = req.body.pinned ? 1 : 0;
  const r = db.prepare('INSERT INTO news (title, body, image_url, images, pinned, author_id, created_at) VALUES (?,?,?,?,?,?,?)').run(title, body, imgs[0] || null, JSON.stringify(imgs), pinned, req.user.id, now());
  const n = db.prepare('SELECT * FROM news WHERE id = ?').get(r.lastInsertRowid);
  onNewsPost(req.user.id, n.id);
  const recipients = db.prepare("SELECT id FROM users WHERE status='active' AND news_push=1 AND verified=1").all();
  for (const u of recipients) {
    hub.send(u.id, { type: 'news', news: { id: n.id, title: newsLabel(n) } });
    if (u.id !== req.user.id) pushOnly(u.id, 'news', { body: n.title || n.body ? ['newsPush', { t: newsLabel(n) }] : ['newsPhotoPush', {}], url: '/#/news', tag: `news-${n.id}` });
  }
  hub.sendMany(db.prepare("SELECT id FROM users WHERE status='active' AND news_push=0").all().map((u) => u.id), { type: 'news_silent' });
  digestAll(req.user.id, 'news');
  scheduleTranslate(n.id);
  res.status(201).json({ news: newsDto(n, req.user.id, req.user.language) });
}));
// Từ cấp 4 (Tím Thủy Chung) được đăng bài lên Bản tin; bài của thành viên không đẩy thông báo tới mọi người
api.post('/news', wrap((req, res) => {
  if (!isSystemAdmin(req.user.id) && (req.user.lvl || 0) < 4) throw forbidden('Cần đạt cấp Tím Thủy Chung để đăng bản tin');
  rateLimit(`newspost:${req.user.id}`, 10, 3600_000);
  const title = str(req.body.title, 150), body = str(req.body.body, 5000);
  const imgs = req.body.imageUrls !== undefined ? cleanNewsImages(req.body.imageUrls) : [];
  if (!title && !body && !imgs.length) throw bad('Hãy nhập tiêu đề, nội dung hoặc chọn ảnh');
  const r = db.prepare('INSERT INTO news (title, body, image_url, images, pinned, author_id, created_at) VALUES (?,?,?,?,0,?,?)').run(title, body, imgs[0] || null, JSON.stringify(imgs), req.user.id, now());
  const n = db.prepare('SELECT * FROM news WHERE id = ?').get(r.lastInsertRowid);
  hub.sendMany(db.prepare("SELECT id FROM users WHERE status='active'").all().map((u) => u.id).filter((id) => id !== req.user.id), { type: 'news_silent' });
  onNewsPost(req.user.id, n.id);
  recompute(req.user.id);
  scheduleTranslate(n.id);
  res.status(201).json({ news: newsDto(n, req.user.id, req.user.language) });
}));
// Người đăng tự xóa bài của mình
api.delete('/news/:id', wrap((req, res) => {
  const n = db.prepare('SELECT * FROM news WHERE id = ?').get(int(req.params.id));
  if (!n || n.author_id !== req.user.id) throw notFound('Không tìm thấy bản tin của bạn');
  db.prepare('DELETE FROM news_hearts WHERE news_id = ?').run(n.id);
  db.prepare("DELETE FROM comments WHERE kind = 'news' AND target_id = ?").run(n.id);
  db.prepare('DELETE FROM news_reads WHERE news_id = ?').run(n.id);
  db.prepare('DELETE FROM news_i18n WHERE news_id = ?').run(n.id);
  db.prepare('DELETE FROM news WHERE id = ?').run(n.id);
  res.json({ ok: true });
}));
api.patch('/admin/news/:id', adminOnly, wrap((req, res) => {
  const n = db.prepare('SELECT * FROM news WHERE id = ?').get(int(req.params.id));
  if (!n) throw notFound();
  const b = req.body;
  const title = b.title !== undefined ? str(b.title, 150) : n.title;
  const body = b.body !== undefined ? str(b.body, 5000) : n.body;
  // imageUrls: danh sách ảnh mới (tối đa 4); không gửi = giữ nguyên. imageUrl (cũ): null/'' = gỡ hết ảnh, chuỗi = chỉ một ảnh
  const cur = newsImgs(n);
  const imgs = b.imageUrls !== undefined ? cleanNewsImages(b.imageUrls) : b.imageUrl === undefined ? cur : b.imageUrl ? cleanNewsImages([b.imageUrl]) : [];
  if (!title && !body && !imgs.length) throw bad('Bản tin cần có tiêu đề, nội dung hoặc ảnh');
  const contentChanged = title !== n.title || body !== n.body || JSON.stringify(imgs) !== JSON.stringify(cur);
  db.prepare('UPDATE news SET title=?, body=?, image_url=?, images=?, pinned=?, edited=? WHERE id=?').run(title, body, imgs[0] || null, JSON.stringify(imgs), b.pinned !== undefined ? (b.pinned ? 1 : 0) : n.pinned, contentChanged ? 1 : n.edited, n.id);
  if (contentChanged && (title !== n.title || body !== n.body)) { db.prepare('DELETE FROM news_i18n WHERE news_id = ?').run(n.id); scheduleTranslate(n.id); } // sửa chữ: dịch lại
  res.json({ news: newsDto(db.prepare('SELECT * FROM news WHERE id = ?').get(n.id), req.user.id, req.user.language) });
}));
api.post('/news/:id/heart', wrap((req, res) => {
  rateLimit(`nheart:${req.user.id}`, 60, 60_000);
  const n = db.prepare('SELECT id FROM news WHERE id = ?').get(int(req.params.id));
  if (!n) throw notFound('Bản tin không tồn tại');
  const had = db.prepare('SELECT 1 FROM news_hearts WHERE news_id = ? AND user_id = ?').get(n.id, req.user.id);
  if (had) db.prepare('DELETE FROM news_hearts WHERE news_id = ? AND user_id = ?').run(n.id, req.user.id);
  else db.prepare('INSERT INTO news_hearts (news_id, user_id, created_at) VALUES (?,?,?)').run(n.id, req.user.id, now());
  res.json({ hearts: newsHearts(n.id), hearted: !had });
}));
api.delete('/admin/news/:id', adminOnly, wrap((req, res) => {
  db.prepare('DELETE FROM news_hearts WHERE news_id = ?').run(int(req.params.id));
  db.prepare("DELETE FROM comments WHERE kind = 'news' AND target_id = ?").run(int(req.params.id));
  db.prepare('DELETE FROM news_i18n WHERE news_id = ?').run(int(req.params.id));
  db.prepare('DELETE FROM news WHERE id = ?').run(int(req.params.id));
  db.prepare('DELETE FROM news_reads WHERE news_id = ?').run(int(req.params.id));
  res.json({ ok: true });
}));

// ============================================================================
// Admin hệ thống: người dùng, mod, log
// ============================================================================
api.get('/admin/users', adminOnly, wrap((req, res) => {
  const q = `%${str(req.query.q, 60)}%`;
  const rows = db.prepare("SELECT * FROM users WHERE status != 'deleted' AND (display_name LIKE ? OR email LIKE ?) ORDER BY id DESC LIMIT 50").all(q, q);
  res.json({ users: rows.map((u) => ({ ...publicUser(u), location: locationOf(u), email: u.email, status: u.status, lockedUntil: u.locked_until, role: u.role, isSuper: !!u.is_super })) });
}));
api.post('/admin/users/:id/lock', adminOnly, wrap((req, res) => {
  const days = req.body.permanent ? null : Math.min(int(req.body.days) || 7, 365);
  lockUser(req.user.id, int(req.params.id), days, str(req.body.reason, 300) || 'Vi phạm quy tắc cộng đồng');
  res.json({ ok: true });
}));
api.post('/admin/users/:id/unlock', adminOnly, wrap((req, res) => {
  db.prepare("UPDATE users SET status='active', locked_until=NULL WHERE id=? AND status='locked'").run(int(req.params.id));
  log(req.user.id, 'unlock', { target: int(req.params.id) });
  res.json({ ok: true });
}));

// Số lượng hiển thị trên các tab của trang quản trị
api.get('/admin/counts', adminOnly, wrap((_req, res) => {
  const c = (sql) => db.prepare(sql).get().c;
  res.json({
    reports: c("SELECT COUNT(*) c FROM reports WHERE status = 'open'"),
    users: c("SELECT COUNT(*) c FROM users WHERE status != 'deleted'"),
    mods: c("SELECT COUNT(DISTINCT m.user_id) c FROM members m JOIN groups g ON g.id = m.group_id WHERE m.role = 'mod' AND g.type IN ('country','region','province','topic')"),
    admins: c("SELECT COUNT(*) c FROM users WHERE role = 'admin' AND status != 'deleted'"),
    topics: c("SELECT COUNT(*) c FROM groups WHERE type = 'topic_pending'"),
  });
}));

// Trao / thu hồi quyền mod trong từng group công khai
api.get('/admin/mods', adminOnly, wrap((_req, res) => {
  const rows = db.prepare("SELECT m.group_id, m.user_id FROM members m JOIN groups g ON g.id=m.group_id WHERE m.role='mod' AND g.type IN ('country','region','province','topic')").all();
  res.json({ mods: rows.map((r) => ({ groupId: r.group_id, groupName: getGroup(r.group_id).name, user: publicUser(getUser(r.user_id)) })) });
}));
api.post('/admin/mods', adminOnly, wrap((req, res) => {
  const g = getGroup(int(req.body.groupId));
  const uid = int(req.body.userId);
  if (!g || !PUBLIC_TYPES.includes(g.type)) throw bad('Chỉ trao quyền mod cho group công khai');
  const target = getUser(uid);
  if (!target || target.status === 'deleted') throw bad('Không tìm thấy người dùng');
  if (target.role === 'admin') throw bad('Admin đã có toàn quyền');
  // trao cho bất kỳ ai: chưa ở trong nhóm thì tự thêm vào (gỡ lệnh cấm nếu có)
  db.prepare('DELETE FROM bans WHERE group_id = ? AND user_id = ?').run(g.id, uid);
  if (!getMember(g.id, uid)) addMember(g.id, uid);
  db.prepare("UPDATE members SET role='mod' WHERE group_id=? AND user_id=?").run(g.id, uid);
  log(req.user.id, 'grant_mod', { target: uid, group: g.id });
  notify(uid, 'mod', ['modOn', { g }]);
  res.json({ ok: true });
}));
api.delete('/admin/mods/:groupId/:userId', adminOnly, wrap((req, res) => {
  const gid = int(req.params.groupId), uid = int(req.params.userId);
  db.prepare("UPDATE members SET role='member' WHERE group_id=? AND user_id=? AND role='mod'").run(gid, uid);
  log(req.user.id, 'revoke_mod', { target: uid, group: gid });
  notify(uid, 'mod', ['modOff']);
  res.json({ ok: true });
}));

// Phong / thu hồi Admin: chỉ Admin hệ thống
api.get('/admin/admins', superOnly, wrap((_req, res) => {
  const rows = db.prepare("SELECT * FROM users WHERE role = 'admin' AND status != 'deleted' ORDER BY is_super DESC, id").all();
  res.json({ admins: rows.map((u) => ({ ...publicUser(u), email: u.email, isSuper: !!u.is_super })) });
}));
api.post('/admin/admins', superOnly, wrap((req, res) => {
  const uid = int(req.body.userId);
  const t = getUser(uid);
  if (!t || t.status !== 'active') throw bad('Không tìm thấy người dùng (hoặc tài khoản đang bị khóa)');
  if (t.role === 'admin') throw bad('Người này đã là Admin');
  db.prepare("UPDATE users SET role = 'admin', is_super = 0 WHERE id = ?").run(uid);
  addMember(trendGroupId(), uid);
  addMember(globalGroupId(), uid);
  log(req.user.id, 'grant_admin', { target: uid });
  notify(uid, 'mod', ['adminOn']);
  res.json({ ok: true });
}));
api.delete('/admin/admins/:userId', superOnly, wrap((req, res) => {
  const uid = int(req.params.userId);
  const t = getUser(uid);
  if (!t || t.role !== 'admin') throw notFound('Người này không phải Admin');
  if (t.is_super) throw bad('Không thể thu hồi Admin hệ thống');
  db.prepare("UPDATE users SET role = 'user' WHERE id = ?").run(uid);
  log(req.user.id, 'revoke_admin', { target: uid });
  notify(uid, 'mod', ['adminOff']);
  res.json({ ok: true });
}));

api.get('/admin/logs', adminOnly, wrap((_req, res) => {
  const rows = db.prepare('SELECT * FROM mod_logs ORDER BY id DESC LIMIT 200').all();
  res.json({
    logs: rows.map((l) => ({
      id: l.id, action: l.action, reason: l.reason, createdAt: l.created_at, messageId: l.message_id,
      actor: publicUser(getUser(l.actor_id)).displayName,
      target: l.target_user_id ? publicUser(getUser(l.target_user_id)).displayName : null,
      group: l.group_id ? getGroup(l.group_id)?.name : null,
    })),
  });
}));

// ============================================================================
// Báo lỗi: mọi người dùng gửi; admin xem danh sách và giao cho agent sửa
// ============================================================================
const BUG_STATUSES = ['new', 'sent', 'fixed', 'dismissed', 'rejected'];
// Từ chối: admin ghi lý do, người báo lỗi nhận thông báo kèm lý do (theo ngôn ngữ của họ)
try { db.exec('ALTER TABLE bug_reports ADD COLUMN reject_reason TEXT'); } catch { /* đã có cột */ }

api.post(
  '/bugs',
  wrap((req, res) => {
    rateLimit(`bug:${req.user.id}`, 10, 3600_000);
    const title = str(req.body.title, 120);
    const description = str(req.body.description, 4000);
    if (title.length < 3) throw bad('Vui lòng nhập tiêu đề lỗi (ít nhất 3 ký tự)');
    if (description.length < 10) throw bad('Vui lòng mô tả lỗi rõ hơn (ít nhất 10 ký tự)');
    const shot = req.body.screenshotUrl ? checkUploadUrl(req.body.screenshotUrl) : null;
    const r = db
      .prepare('INSERT INTO bug_reports (reporter_id, title, description, page, user_agent, screenshot_url, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(req.user.id, title, description, str(req.body.page, 300) || null, str(req.get('user-agent'), 300) || null, shot, now());
    for (const a of db.prepare("SELECT id FROM users WHERE role='admin' AND status='active'").all())
      if (a.id !== req.user.id) {
        hub.send(a.id, { type: 'bug_new', id: Number(r.lastInsertRowid) });
        notify(a.id, 'mod', ['bugNew', { u: req.user.display_name, t: title.slice(0, 60) }], { url: '/#/bugs', tag: 'bug-new', force: true });
      }
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  })
);

const publicOrigin = (req) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
const bugDto = (b, origin) => ({
  id: b.id, title: b.title, description: b.description, page: b.page, userAgent: b.user_agent,
  screenshotUrl: b.screenshot_url ? origin + b.screenshot_url : null, screenshotPath: b.screenshot_url,
  status: b.status, createdAt: b.created_at, sentAt: b.sent_at, agentResult: b.agent_result, rejectReason: b.reject_reason || null,
  reporter: publicUser(getUser(b.reporter_id)).displayName,
});

api.get('/admin/bugs', adminOnly, wrap((req, res) => {
  const status = BUG_STATUSES.includes(req.query.status) ? req.query.status : null;
  const rows = db.prepare(`SELECT * FROM bug_reports ${status ? 'WHERE status = ?' : ''} ORDER BY id DESC LIMIT 300`).all(...(status ? [status] : []));
  const counts = Object.fromEntries(BUG_STATUSES.map((s) => [s, 0]));
  for (const c of db.prepare('SELECT status, COUNT(*) c FROM bug_reports GROUP BY status').all()) counts[c.status] = c.c;
  res.json({ bugs: rows.map((b) => bugDto(b, publicOrigin(req))), counts, webhookConfigured: !!process.env.AGENT_WEBHOOK_URL });
}));

api.patch('/admin/bugs/:id', adminOnly, wrap((req, res) => {
  const b = db.prepare('SELECT id, title, reporter_id, status FROM bug_reports WHERE id = ?').get(int(req.params.id));
  if (!b) throw notFound('Không tìm thấy lỗi');
  if (!BUG_STATUSES.includes(req.body.status)) throw bad('Trạng thái không hợp lệ');
  if (req.body.status === 'rejected') {
    const reason = str(req.body.reason, 500);
    if (reason.length < 2) throw bad('Vui lòng nhập lý do từ chối');
    db.prepare('UPDATE bug_reports SET status = ?, reject_reason = ? WHERE id = ?').run('rejected', reason, b.id);
    const u = getUser(b.reporter_id);
    if (u && u.status === 'active' && b.status !== 'rejected') notify(u.id, 'report_done', ['bugRejected', { t: b.title.slice(0, 60), r: reason }], { force: true });
  } else db.prepare('UPDATE bug_reports SET status = ?, reject_reason = NULL WHERE id = ?').run(req.body.status, b.id);
  res.json({ ok: true });
}));

const DEFAULT_AGENT_PROMPT =
  'Hãy điều tra và sửa các lỗi dưới đây trong dự án JKR talks. Tìm nguyên nhân gốc, sửa tối thiểu, chạy npm test, rồi tóm tắt thay đổi.';

function pickBugs(ids) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map(int))].filter((x) => x > 0).slice(0, 20);
  if (!list.length) throw bad('Hãy chọn ít nhất một lỗi');
  const rows = list.map((id) => db.prepare('SELECT * FROM bug_reports WHERE id = ?').get(id)).filter(Boolean);
  if (!rows.length) throw notFound('Không tìm thấy lỗi đã chọn');
  return rows;
}
function composeAgentText(userPrompt, bugs, origin) {
  const parts = bugs.map((b) => [
    `## Lỗi #${b.id}: ${b.title}`,
    b.page ? `- Trang: ${b.page}` : null,
    b.user_agent ? `- Thiết bị: ${b.user_agent}` : null,
    `- Báo lúc: ${new Date(b.created_at).toISOString()}`,
    b.screenshot_url ? `- Ảnh chụp: ${origin}${b.screenshot_url}` : null,
    '', 'Mô tả của người dùng:', b.description,
  ].filter((x) => x !== null).join('\n'));
  return `${userPrompt}\n\n---\nDự án: JKR talks (${origin})\nSố lỗi: ${bugs.length}\n\n${parts.join('\n\n')}\n`;
}

// Ghép sẵn nội dung gửi agent (dùng để xem trước / sao chép)
api.post('/admin/bugs/compose', superOnly, wrap((req, res) => {
  const bugs = pickBugs(req.body.ids);
  const prompt = str(req.body.prompt, 4000) || DEFAULT_AGENT_PROMPT;
  res.json({ text: composeAgentText(prompt, bugs, publicOrigin(req)), defaultPrompt: DEFAULT_AGENT_PROMPT });
}));

// Gửi các lỗi đã chọn + prompt tới agent qua webhook (AGENT_WEBHOOK_URL)
api.post('/admin/bugs/send', superOnly, wrap(async (req, res) => {
  const url = process.env.AGENT_WEBHOOK_URL;
  if (!url) throw bad('Chưa cấu hình AGENT_WEBHOOK_URL trên máy chủ. Hãy dùng nút "Sao chép prompt".');
  const bugs = pickBugs(req.body.ids);
  const prompt = str(req.body.prompt, 4000);
  if (prompt.length < 5) throw bad('Vui lòng nhập prompt cho agent');
  const origin = publicOrigin(req);
  const text = composeAgentText(prompt, bugs, origin);
  const headers = { 'content-type': 'application/json' };
  if (process.env.AGENT_WEBHOOK_TOKEN) headers.authorization = `Bearer ${process.env.AGENT_WEBHOOK_TOKEN}`;
  let status = 0, snippet = '';
  try {
    const r = await fetch(url, {
      method: 'POST', headers, signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        event: 'bug_fix_request', source: 'jkr-talks', text, prompt,
        bugs: bugs.map((b) => bugDto(b, origin)).map(({ id, title, description, page, userAgent, screenshotUrl, createdAt }) => ({ id, title, description, page, userAgent, screenshotUrl, createdAt })),
      }),
    });
    status = r.status;
    snippet = (await r.text().catch(() => '')).slice(0, 500);
  } catch (e) {
    throw new HttpError(502, `Không gửi được tới agent: ${e.name === 'TimeoutError' ? 'quá thời gian chờ' : e.message}`);
  }
  if (status < 200 || status >= 300) throw new HttpError(502, `Agent trả về lỗi HTTP ${status}${snippet ? ': ' + snippet.slice(0, 120) : ''}`);
  const mark = db.prepare("UPDATE bug_reports SET status='sent', sent_at=?, sent_by=?, agent_prompt=?, agent_result=? WHERE id=?");
  for (const b of bugs) { mark.run(now(), req.user.id, prompt, `HTTP ${status}${snippet ? ' ' + snippet : ''}`, b.id); log(req.user.id, 'bug_send', { reason: `#${b.id} ${b.title}`.slice(0, 200) }); }
  res.json({ ok: true, sent: bugs.length, status, response: snippet });
}));

mountMuayThai(api, wrap, adminOnly, checkUploadUrl, UPLOAD_DIR);
mountPvp(api, wrap);
mountPets(api, wrap, adminOnly, checkUploadUrl);
mountTree(api, wrap);
mountCards(api, wrap, adminOnly, checkUploadUrl);

// ---- lỗi ---------------------------------------------------------------------
api.use((_req, _res, next) => next(new HttpError(404, 'Không tìm thấy')));
api.use((err, req, res, _next) => {
  const L = langOf(req); // câu lỗi theo ngôn ngữ người dùng (header x-lang)
  if (err instanceof HttpError) return res.status(err.status).json({ error: trErr(err.message, L), ...(err.code ? { code: err.code } : {}) });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: trErr('Dữ liệu quá lớn', L) });
  if (err instanceof SyntaxError) return res.status(400).json({ error: trErr('Dữ liệu không hợp lệ', L) });
  console.error(err);
  res.status(500).json({ error: trErr('Lỗi máy chủ', L) });
});

export { isOnline };
