// Game "Cây Tình Yêu LingOrm": mỗi người một cây riêng, nuôi bằng nút Thả tim, mỗi ngày 1 lần (ngày theo giờ Bangkok, GMT+7).
// Tổng số tim quyết định giai đoạn cây; đủ tim thì cây lớn vào NGÀY HÔM SAU (tim của hôm nay chưa tính vào hình cây).
// Không chậu, không quả, không sưu tập, không thưởng xu. Mở cho mọi người dùng.
import { db, now } from './db.js';
import { HttpError, forbidden, isSystemAdmin } from './lib.js';
import { dayOf } from './stats.js';

// 8 giai đoạn (bộ ảnh 512×512, gốc cây tại (256,440)); mấy giai đoạn đầu lớn nhanh, về sau theo mốc tháng, khoảng 100 ngày thành cổ thụ
export const TREE_STAGES = ['seed', 'sprout', 'sapling', 'young', 'bloom', 'mature', 'grand', 'ancient'];
export const TREE_AT = [0, 1, 3, 7, 14, 30, 60, 100]; // tổng số tim cần để đạt từng giai đoạn

db.exec(`CREATE TABLE IF NOT EXISTS love_tree (
  user_id INTEGER PRIMARY KEY, hearts INTEGER NOT NULL DEFAULT 0, last_day TEXT, streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
try { db.exec('ALTER TABLE love_tree ADD COLUMN seen_stage INTEGER NOT NULL DEFAULT 0'); } catch { /* đã có cột */ } // giai đoạn người chơi đã thấy, để báo "cây đã lớn"

export const canUseTree = (_uid) => true; // đã mở cho mọi người
// Phần mở rộng (thẻ) gắn vào: mỗi hàm (uid, tree) có thể thêm trường vào tree và trả về dữ liệu kèm theo phản hồi
export const treeHooks = { view: [], heart: [] };
const runHooks = (name, uid, tree) => Object.assign({}, ...treeHooks[name].map((h) => h(uid, tree) || {}));
export const stageOf = (hearts) => TREE_AT.reduce((s, need, i) => (hearts >= need ? i : s), 0);
const prevDay = (day) => dayOf(Date.parse(`${day}T12:00:00+07:00`) - 86400_000);

// Ghi người chơi theo ngày cho thống kê DAU của game
export function logGameDay(game, uid, acted = false, t = now()) {
  db.prepare('INSERT INTO game_days (game, day, user_id, opens, acted) VALUES (?, ?, ?, ?, ?) ON CONFLICT(game, day, user_id) DO UPDATE SET opens = opens + excluded.opens, acted = MAX(acted, excluded.acted)')
    .run(game, dayOf(t), uid, acted ? 0 : 1, acted ? 1 : 0);
}
// Lần đầu có bảng: dựng lại số liệu cũ (ước tính) từ love_tree: ngày mở đầu tiên, ngày thả tim gần nhất, và hôm trước đó nếu chuỗi >= 2
if (!db.prepare("SELECT 1 FROM game_days WHERE game = 'tree' LIMIT 1").get()) {
  const ins = db.prepare("INSERT INTO game_days (game, day, user_id, opens, acted) VALUES ('tree', ?, ?, 1, ?) ON CONFLICT(game, day, user_id) DO UPDATE SET acted = MAX(acted, excluded.acted)");
  for (const r of db.prepare('SELECT * FROM love_tree').all()) {
    ins.run(dayOf(r.created_at), r.user_id, 0);
    if (r.last_day) {
      ins.run(r.last_day, r.user_id, 1);
      let d = r.last_day;
      for (let i = 1; i < r.streak; i++) { d = prevDay(d); ins.run(d, r.user_id, 1); }
    }
  }
}

function treeOf(uid) {
  let r = db.prepare('SELECT * FROM love_tree WHERE user_id = ?').get(uid);
  if (!r) {
    db.prepare('INSERT INTO love_tree (user_id, created_at, updated_at) VALUES (?, ?, ?)').run(uid, now(), now());
    r = db.prepare('SELECT * FROM love_tree WHERE user_id = ?').get(uid);
  }
  return r;
}
// giai đoạn đang hiện: chỉ tính tim của những ngày trước hôm nay
export const shownStage = (r, today) => stageOf(r.hearts - (r.last_day === today ? 1 : 0));
function dto(r, t = now()) {
  const today = dayOf(t);
  const stage = shownStage(r, today);
  const next = TREE_AT[stage + 1] ?? null;
  // chuỗi ngày bị đứt nếu bỏ qua cả hôm qua
  const streak = r.last_day === today || r.last_day === prevDay(today) ? r.streak : 0;
  return {
    hearts: r.hearts, stage, stageId: TREE_STAGES[stage], stages: TREE_STAGES, thresholds: TREE_AT,
    next, toNext: next == null ? 0 : Math.max(0, next - r.hearts), canHeart: r.last_day !== today,
    growsTomorrow: stageOf(r.hearts) > stage, // đã đủ tim: mai cây lớn
    streak, bestStreak: r.best_streak, today, startedAt: r.created_at, lastDay: r.last_day,
  };
}

export function heartTree(uid, t = now()) {
  const r = treeOf(uid), today = dayOf(t);
  if (r.last_day === today) throw new HttpError(409, 'Hôm nay bạn đã thả tim cho cây rồi, mai quay lại nhé');
  const streak = r.last_day === prevDay(today) ? r.streak + 1 : 1;
  db.prepare('UPDATE love_tree SET hearts = hearts + 1, last_day = ?, streak = ?, best_streak = MAX(best_streak, ?), updated_at = ? WHERE user_id = ?')
    .run(today, streak, streak, t, uid);
  const after = db.prepare('SELECT * FROM love_tree WHERE user_id = ?').get(uid);
  return dto(after, t);
}
// mở game: nếu cây đã lớn hơn lần xem trước thì báo một lần
function viewTree(uid, t = now()) {
  const r = treeOf(uid), d = dto(r, t);
  const grew = d.stage > r.seen_stage;
  if (d.stage !== r.seen_stage) db.prepare('UPDATE love_tree SET seen_stage = ? WHERE user_id = ?').run(d.stage, uid);
  return { ...d, grew };
}
export { viewTree };

// Công cụ thử cho Admin hệ thống (giữ nguyên quyền này cả khi game mở cho mọi người)
export function testTree(uid, action, stage, t = now()) {
  const r = treeOf(uid), today = dayOf(t), yesterday = prevDay(today);
  if (action === 'nextDay') {
    // giả như lần thả tim gần nhất là hôm qua: hôm nay thả tim được và cây lớn nếu đã đủ tim
    if (r.last_day) db.prepare('UPDATE love_tree SET last_day = ? WHERE user_id = ?').run(prevDay(r.last_day), uid);
  } else if (action === 'stage') {
    const s = Math.max(0, Math.min(TREE_STAGES.length - 1, Math.trunc(Number(stage)) || 0));
    // đủ tim của giai đoạn đó tính đến hôm qua, hôm nay chưa thả tim; không hiện thông báo "cây đã lớn"
    db.prepare('UPDATE love_tree SET hearts = ?, last_day = ?, seen_stage = ?, streak = MAX(streak, 1) WHERE user_id = ?').run(TREE_AT[s], s ? yesterday : null, s, uid);
  } else if (action === 'reset') {
    db.prepare('DELETE FROM love_tree WHERE user_id = ?').run(uid);
  } else throw new HttpError(400, 'Thao tác không hợp lệ');
  return viewTree(uid, t);
}

export function mountTree(api, wrap) {
  api.get('/tree/access', wrap((req, res) => res.json({ open: canUseTree(req.user.id), beta: false })));
  api.use('/tree', (req, _res, next) => { if (!canUseTree(req.user.id)) throw forbidden('Game Cây Tình Yêu LingOrm chưa mở cho bạn'); next(); });
  api.get('/tree', wrap((req, res) => { const tree = viewTree(req.user.id); logGameDay('tree', req.user.id); res.json({ tree, ...runHooks('view', req.user.id, tree) }); }));
  api.post('/tree/heart', wrap((req, res) => { const tree = heartTree(req.user.id); logGameDay('tree', req.user.id, true); res.json({ tree, ...runHooks('heart', req.user.id, tree) }); }));
  api.post('/tree/test', wrap((req, res) => {
    if (!isSystemAdmin(req.user.id)) throw forbidden();
    const tree = testTree(req.user.id, String(req.body?.action || ''), req.body?.stage);
    res.json({ tree, ...runHooks('view', req.user.id, tree) });
  }));
}
