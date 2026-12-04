// Thẻ của game Cây Tình Yêu LingOrm: nhận thẻ khi cây lên giai đoạn và theo mốc streak, tặng thẻ cho bạn bè.
// 4 hạng A < S < SS < SSS. Nhận trùng được (đếm số lượng); có từ 2 thẻ giống nhau mới tặng được (tặng = chuyển 1 thẻ).
// Ảnh thẻ do Admin tải lên kho; khi rơi thẻ thì chọn hạng theo tỉ lệ (tăng theo giai đoạn cây) rồi chọn ngẫu nhiên 1 ảnh của hạng đó.
// Phần thưởng chưa giao được (kho chưa có ảnh phù hợp) nằm trong hàng chờ và được giao khi kho có ảnh.
import { db, now } from './db.js';
import { HttpError, bad, forbidden, notFound, getUser, areFriends, isBlockedEither, notify, publicUser, log } from './lib.js';
import { dayOf } from './stats.js';
import { canUseTree, shownStage, treeHooks, TREE_STAGES } from './tree.js';

export const RANKS = ['A', 'S', 'SS', 'SSS'];
const rankOf = (r) => RANKS.indexOf(r);

db.exec(`
CREATE TABLE IF NOT EXISTS tree_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT, rarity TEXT NOT NULL, image_url TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
  pos_y INTEGER NOT NULL DEFAULT 20, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS user_cards (
  user_id INTEGER NOT NULL, card_id INTEGER NOT NULL, qty INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, card_id));
CREATE TABLE IF NOT EXISTS card_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, card_id INTEGER NOT NULL, source TEXT NOT NULL,
  from_user INTEGER, message TEXT, day TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, thanked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_card_events_user ON card_events (user_id, seen);
CREATE INDEX IF NOT EXISTS idx_card_events_from ON card_events (from_user, day);
CREATE TABLE IF NOT EXISTS card_pending (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, source TEXT NOT NULL, min_rank INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
`);
// paid_stage: giai đoạn cây cao nhất đã phát thẻ; pity_*: số thẻ liên tiếp chưa ra SS trở lên / chưa ra SSS
for (const c of ['paid_stage INTEGER NOT NULL DEFAULT 0', 'pity_ss INTEGER NOT NULL DEFAULT 0', 'pity_sss INTEGER NOT NULL DEFAULT 0']) {
  try { db.exec(`ALTER TABLE love_tree ADD COLUMN ${c}`); } catch { /* đã có cột */ }
}

// ---- Luật phát thẻ ----------------------------------------------------------------------------------------------
// Khi cây lên giai đoạn s: [số thẻ, hạng tối thiểu bảo đảm cho 1 thẻ trong đó (null = không bảo đảm)]
export const STAGE_REWARD = { 1: [1, null], 2: [1, null], 3: [1, 1], 4: [2, null], 5: [2, 2], 6: [3, null], 7: [3, 3] };
// Mốc streak: 3, 7, 14, 30 ngày; sau 30 ngày mỗi 7 ngày 1 thẻ và mỗi 30 ngày 1 thẻ bảo đảm SS trở lên
export function streakRewards(n) {
  if (n === 3) return [0];
  if (n === 7) return [1];
  if (n === 14) return [0, 0];
  if (n === 30) return [2, 0];
  const out = [];
  if (n > 30 && n % 7 === 0) out.push(0);
  if (n > 30 && n % 30 === 0) out.push(2);
  return out;
}
export function nextStreakMilestone(n) {
  for (const m of [3, 7, 14, 30]) if (m > n) return m;
  for (let m = n + 1; ; m++) if (m % 7 === 0 || m % 30 === 0) return m;
}
// Tỉ lệ (%) A/S/SS/SSS theo giai đoạn cây lúc nhận thẻ
export function oddsFor(stage) {
  if (stage <= 2) return [75, 22, 3, 0];
  if (stage <= 4) return [62, 28, 9, 1];
  if (stage <= 6) return [50, 32, 15, 3];
  return [40, 35, 20, 5];
}
export const PITY_SS = 15, PITY_SSS = 40; // 15 thẻ liền không ra SS+ thì thẻ kế chắc chắn SS; 40 thẻ liền không ra SSS thì chắc chắn SSS

let rnd = Math.random;
export function setCardRandom(fn) { rnd = fn || Math.random; } // dùng cho kiểm thử

function rollRank(stage, minRank, pity) {
  const odds = oddsFor(stage);
  let x = rnd() * 100, r = 0;
  for (let i = 0; i < 4; i++) { if (x < odds[i]) { r = i; break; } x -= odds[i]; r = i; }
  if (pity.pity_sss >= PITY_SSS - 1) r = 3;
  else if (pity.pity_ss >= PITY_SS - 1) r = Math.max(r, 2);
  return Math.max(r, minRank);
}
const poolOf = (rank) => db.prepare('SELECT id FROM tree_cards WHERE active = 1 AND rarity = ?').all(RANKS[rank]).map((c) => c.id);
// chọn hạng có ảnh gần nhất với hạng tung được: ưu tiên hạ xuống (không thấp hơn hạng bảo đảm), rồi mới nâng lên
function pickCard(want, minRank) {
  const order = [];
  for (let r = want; r >= minRank; r--) order.push(r);
  for (let r = want + 1; r < 4; r++) order.push(r);
  for (const r of order) {
    const pool = poolOf(r);
    if (pool.length) return { rank: r, cardId: pool[Math.floor(rnd() * pool.length) % pool.length] };
  }
  return null;
}

function enqueue(uid, source, minRank = 0) {
  db.prepare('INSERT INTO card_pending (user_id, source, min_rank, created_at) VALUES (?, ?, ?, ?)').run(uid, source, minRank, now());
}
function giveCard(uid, cardId, source, t, extra = {}) {
  db.prepare(`INSERT INTO user_cards (user_id, card_id, qty, updated_at) VALUES (?, ?, 1, ?)
    ON CONFLICT (user_id, card_id) DO UPDATE SET qty = qty + 1, updated_at = excluded.updated_at`).run(uid, cardId, t);
  return Number(db.prepare('INSERT INTO card_events (user_id, card_id, source, from_user, message, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(uid, cardId, source, extra.from ?? null, extra.message ?? null, dayOf(t), t).lastInsertRowid);
}

// Phát thẻ cho các giai đoạn cây vừa đạt (chưa phát) và giao các phần thưởng đang chờ
export function syncCards(uid, t = now()) {
  const tree = db.prepare('SELECT * FROM love_tree WHERE user_id = ?').get(uid);
  if (!tree) return;
  const stage = shownStage(tree, dayOf(t));
  db.exec('BEGIN');
  try {
    if (stage > tree.paid_stage) {
      for (let s = tree.paid_stage + 1; s <= stage; s++) {
        const [n, min] = STAGE_REWARD[s] || [0, null];
        for (let i = 0; i < n; i++) enqueue(uid, `stage:${s}`, i === 0 && min != null ? min : 0);
      }
      db.prepare('UPDATE love_tree SET paid_stage = ? WHERE user_id = ?').run(stage, uid);
    }
    const pity = db.prepare('SELECT pity_ss, pity_sss FROM love_tree WHERE user_id = ?').get(uid);
    for (const p of db.prepare('SELECT * FROM card_pending WHERE user_id = ? ORDER BY id').all(uid)) {
      const got = pickCard(rollRank(stage, p.min_rank, pity), p.min_rank);
      if (!got) break; // kho chưa có ảnh phù hợp: giữ lại, giao sau
      giveCard(uid, got.cardId, p.source, t);
      pity.pity_ss = got.rank >= 2 ? 0 : pity.pity_ss + 1;
      pity.pity_sss = got.rank === 3 ? 0 : pity.pity_sss + 1;
      db.prepare('DELETE FROM card_pending WHERE id = ?').run(p.id);
    }
    db.prepare('UPDATE love_tree SET pity_ss = ?, pity_sss = ? WHERE user_id = ?').run(pity.pity_ss, pity.pity_sss, uid);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---- Dữ liệu trả về ---------------------------------------------------------------------------------------------
const cardDto = (c) => ({ id: c.id, rarity: c.rarity, title: c.title, imageUrl: c.image_url, posY: c.pos_y, active: !!c.active });
const userLite = (id) => { const u = publicUser(getUser(id)); return { id: u.id, displayName: u.displayName, avatarColor: u.avatarColor, avatarUrl: u.avatarUrl }; };
function eventDto(e) {
  const c = db.prepare('SELECT * FROM tree_cards WHERE id = ?').get(e.card_id);
  const [kind, val] = String(e.source).split(':');
  return {
    id: e.id, card: c ? cardDto(c) : null, source: kind, value: val ? Number(val) : null,
    stageId: kind === 'stage' ? TREE_STAGES[Number(val)] : null,
    from: e.from_user ? userLite(e.from_user) : null, message: e.message || '', thanked: !!e.thanked, createdAt: e.created_at,
    qty: db.prepare('SELECT qty FROM user_cards WHERE user_id = ? AND card_id = ?').get(e.user_id, e.card_id)?.qty || 0,
  };
}
export const unseenCards = (uid) => db.prepare('SELECT * FROM card_events WHERE user_id = ? AND seen = 0 ORDER BY id LIMIT 20').all(uid).map(eventDto);
const giftsSentToday = (uid, day) => db.prepare("SELECT COUNT(*) n FROM card_events WHERE source = 'gift' AND from_user = ? AND day = ?").get(uid, day).n;
const giftsGotToday = (uid, day) => db.prepare("SELECT COUNT(*) n FROM card_events WHERE source = 'gift' AND user_id = ? AND day = ?").get(uid, day).n;
export const GIFT_PER_DAY = 1, RECEIVE_PER_DAY = 3;
const canTrade = (u) => !!u && (u.role === 'admin' || (u.lvl || 0) >= 1); // người mới chưa có cấp chưa tặng/nhận

export function album(uid, t = now()) {
  const rows = db.prepare(`SELECT c.*, uc.qty, uc.updated_at AS got_at,
      (SELECT COUNT(*) FROM card_events e WHERE e.user_id = uc.user_id AND e.card_id = c.id AND e.source = 'gift') AS gifts
    FROM user_cards uc JOIN tree_cards c ON c.id = uc.card_id WHERE uc.user_id = ? AND uc.qty > 0 ORDER BY uc.updated_at DESC, c.id DESC`).all(uid);
  const cards = rows.map((r) => ({ ...cardDto(r), qty: r.qty, gifted: r.gifts > 0, gotAt: r.got_at }));
  return {
    cards,
    stats: {
      distinct: cards.length, total: cards.reduce((s, c) => s + c.qty, 0),
      received: db.prepare("SELECT COUNT(*) n FROM card_events WHERE user_id = ? AND source = 'gift'").get(uid).n,
      giftsLeft: Math.max(0, GIFT_PER_DAY - giftsSentToday(uid, dayOf(t))), giftsPerDay: GIFT_PER_DAY,
    },
    pending: db.prepare('SELECT COUNT(*) n FROM card_pending WHERE user_id = ?').get(uid).n,
    // thẻ trong kho (đang bật) mà người này chưa có: album hiện mặt sau, không lộ hạng hay ảnh
    missing: db.prepare('SELECT COUNT(*) n FROM tree_cards c WHERE c.active = 1 AND NOT EXISTS (SELECT 1 FROM user_cards uc WHERE uc.card_id = c.id AND uc.user_id = ? AND uc.qty > 0)').get(uid).n,
  };
}
export function cardDetail(uid, cardId) {
  const c = db.prepare('SELECT * FROM tree_cards WHERE id = ?').get(cardId);
  const qty = db.prepare('SELECT qty FROM user_cards WHERE user_id = ? AND card_id = ?').get(uid, cardId)?.qty || 0;
  if (!c || !qty) throw notFound('Thẻ không tồn tại');
  const last = db.prepare('SELECT * FROM card_events WHERE user_id = ? AND card_id = ? ORDER BY id DESC LIMIT 1').get(uid, cardId);
  return { card: cardDto(c), qty, last: last ? eventDto(last) : null };
}
// Bạn bè để tặng: kèm số thẻ này họ đang có và họ có nhận được không
export function giftTargets(uid, cardId, t = now()) {
  const day = dayOf(t);
  const ids = db.prepare('SELECT a, b FROM friends WHERE a = ? OR b = ?').all(uid, uid).map((r) => (r.a === uid ? r.b : r.a));
  return ids.map((id) => getUser(id)).filter((u) => u && u.status !== 'deleted' && !isBlockedEither(uid, u.id)).map((u) => {
    const why = !canUseTree(u.id) ? 'closed' : !canTrade(u) ? 'noLevel' : giftsGotToday(u.id, day) >= RECEIVE_PER_DAY ? 'full' : null;
    return { user: userLite(u.id), qty: db.prepare('SELECT qty FROM user_cards WHERE user_id = ? AND card_id = ?').get(u.id, cardId)?.qty || 0, blocked: why };
  }).sort((x, y) => (x.blocked ? 1 : 0) - (y.blocked ? 1 : 0) || x.user.displayName.localeCompare(y.user.displayName));
}

export function giftCard(uid, toId, cardId, message, t = now()) {
  const me = getUser(uid), to = getUser(toId), day = dayOf(t);
  const msg = String(message || '').trim();
  if (msg.length > 100) throw bad('Lời nhắn tối đa 100 ký tự');
  if (!canTrade(me)) throw forbidden('Bạn cần có cấp 1 trở lên mới tặng thẻ được');
  if (!to || to.status === 'deleted' || to.id === uid || !areFriends(uid, to.id) || isBlockedEither(uid, to.id)) throw forbidden('Chỉ tặng thẻ được cho bạn bè');
  if (!canUseTree(to.id)) throw bad('Bạn ấy chưa mở game Cây Tình Yêu LingOrm');
  if (!canTrade(to)) throw bad('Bạn ấy chưa có cấp nên chưa nhận thẻ được');
  const qty = db.prepare('SELECT qty FROM user_cards WHERE user_id = ? AND card_id = ?').get(uid, cardId)?.qty || 0;
  if (!qty) throw notFound('Thẻ không tồn tại');
  if (qty < 2) throw bad('Cần có từ 2 thẻ giống nhau mới tặng được');
  if (giftsSentToday(uid, day) >= GIFT_PER_DAY) throw new HttpError(429, 'Hôm nay bạn đã tặng thẻ rồi, mai tặng tiếp nhé');
  if (giftsGotToday(to.id, day) >= RECEIVE_PER_DAY) throw new HttpError(429, 'Hôm nay bạn ấy đã nhận đủ 3 thẻ, mai tặng nhé');
  db.exec('BEGIN');
  try {
    db.prepare('UPDATE user_cards SET qty = qty - 1, updated_at = updated_at WHERE user_id = ? AND card_id = ?').run(uid, cardId);
    giveCard(to.id, cardId, 'gift', t, { from: uid, message: msg });
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  notify(to.id, 'card_gift', ['cardGift', { u: me.display_name }], { url: '/#/tree', tag: `card-gift-${uid}` });
  return { qty: qty - 1, giftsLeft: Math.max(0, GIFT_PER_DAY - giftsSentToday(uid, day)) };
}
export function thankGift(uid, eventId) {
  const e = db.prepare("SELECT * FROM card_events WHERE id = ? AND user_id = ? AND source = 'gift'").get(eventId, uid);
  if (!e) throw notFound('Thẻ không tồn tại');
  if (e.thanked) return { thanked: true };
  db.prepare('UPDATE card_events SET thanked = 1 WHERE id = ?').run(e.id);
  if (e.from_user && getUser(e.from_user)) notify(e.from_user, 'card_thanks', ['cardThanks', { u: getUser(uid).display_name }], { url: '/#/tree' });
  return { thanked: true };
}

// ---- Gắn vào game cây: mở cây / thả tim thì phát thẻ, kèm thẻ mới chưa xem và mốc streak tiếp theo ----------
function withCards(uid, tree, t = now()) {
  syncCards(uid, t);
  const cur = tree.streak || 0;
  const m = nextStreakMilestone(cur);
  tree.nextReward = { days: m, left: m - cur, cards: streakRewards(m).length };
  return { newCards: unseenCards(uid) };
}
treeHooks.view.push((uid, tree) => withCards(uid, tree));
treeHooks.heart.push((uid, tree) => {
  for (const min of streakRewards(tree.streak)) enqueue(uid, `streak:${tree.streak}`, min);
  return withCards(uid, tree);
});

export function mountCards(api, wrap, adminOnly, checkUploadUrl) {
  const gate = (req) => { if (!canUseTree(req.user.id)) throw forbidden('Game Cây Tình Yêu LingOrm chưa mở cho bạn'); };
  api.get('/cards', wrap((req, res) => { gate(req); syncCards(req.user.id); res.json(album(req.user.id)); }));
  api.get('/cards/unseen', wrap((req, res) => { gate(req); syncCards(req.user.id); res.json({ events: unseenCards(req.user.id) }); }));
  api.post('/cards/seen', wrap((req, res) => {
    gate(req);
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(Number.isInteger).slice(0, 50);
    const st = db.prepare('UPDATE card_events SET seen = 1 WHERE id = ? AND user_id = ?');
    for (const id of ids) st.run(id, req.user.id);
    res.json({ ok: true });
  }));
  api.get('/cards/:id', wrap((req, res) => { gate(req); res.json(cardDetail(req.user.id, Number(req.params.id))); }));
  api.get('/cards/:id/targets', wrap((req, res) => { gate(req); res.json({ friends: giftTargets(req.user.id, Number(req.params.id)) }); }));
  api.post('/cards/:id/gift', wrap((req, res) => { gate(req); res.json(giftCard(req.user.id, Number(req.body?.to), Number(req.params.id), req.body?.message)); }));
  api.post('/cards/thank/:eventId', wrap((req, res) => { gate(req); res.json(thankGift(req.user.id, Number(req.params.eventId))); }));

  // Kho thẻ (Admin): thêm ảnh, đổi hạng/tên/vị trí ảnh, bật/tắt (thẻ đã phát vẫn ở trong album người dùng)
  const rarityOk = (r) => { if (!RANKS.includes(r)) throw bad('Hạng thẻ không hợp lệ'); return r; };
  const posOk = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));
  api.get('/admin/cards', adminOnly, wrap((req, res) => {
    const cards = db.prepare('SELECT * FROM tree_cards ORDER BY id DESC').all().map((c) => ({
      ...cardDto(c), owners: db.prepare('SELECT COUNT(*) n FROM user_cards WHERE card_id = ? AND qty > 0').get(c.id).n,
    }));
    res.json({ cards, pending: db.prepare('SELECT COUNT(*) n FROM card_pending').get().n });
  }));
  api.post('/admin/cards', adminOnly, wrap((req, res) => {
    const b = req.body || {};
    const r = db.prepare('INSERT INTO tree_cards (rarity, image_url, title, pos_y, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(rarityOk(b.rarity), checkUploadUrl(b.imageUrl), String(b.title || '').trim().slice(0, 40), posOk(b.posY ?? 20), now());
    res.status(201).json({ card: cardDto(db.prepare('SELECT * FROM tree_cards WHERE id = ?').get(r.lastInsertRowid)) });
  }));
  api.patch('/admin/cards/:id', adminOnly, wrap((req, res) => {
    const c = db.prepare('SELECT * FROM tree_cards WHERE id = ?').get(Number(req.params.id));
    if (!c) throw notFound('Thẻ không tồn tại');
    const b = req.body || {};
    db.prepare('UPDATE tree_cards SET rarity = ?, title = ?, pos_y = ?, active = ? WHERE id = ?').run(
      b.rarity != null ? rarityOk(b.rarity) : c.rarity, b.title != null ? String(b.title).trim().slice(0, 40) : c.title,
      b.posY != null ? posOk(b.posY) : c.pos_y, b.active != null ? (b.active ? 1 : 0) : c.active, c.id);
    res.json({ card: cardDto(db.prepare('SELECT * FROM tree_cards WHERE id = ?').get(c.id)) });
  }));
  // Xóa hẳn thẻ: mất khỏi kho và khỏi album của mọi người đang có
  api.delete('/admin/cards/:id', adminOnly, wrap((req, res) => {
    const c = db.prepare('SELECT * FROM tree_cards WHERE id = ?').get(Number(req.params.id));
    if (!c) throw notFound('Thẻ không tồn tại');
    const owners = db.prepare('SELECT COUNT(*) n FROM user_cards WHERE card_id = ? AND qty > 0').get(c.id).n;
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM user_cards WHERE card_id = ?').run(c.id);
      db.prepare('DELETE FROM card_events WHERE card_id = ?').run(c.id);
      db.prepare('DELETE FROM tree_cards WHERE id = ?').run(c.id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    log(req.user.id, 'delete_card', { reason: `${c.rarity} #${c.id}${c.title ? ` ${c.title}` : ''}, ${owners} người có` });
    res.json({ ok: true, owners });
  }));
}
