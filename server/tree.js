// Game "Cây Tình Yêu LingOrm": mỗi người một cây riêng, nuôi bằng nút Thả tim, mỗi ngày 1 lần (ngày theo giờ Việt Nam).
// Tổng số tim quyết định giai đoạn cây; đủ tim thì cây lớn vào NGÀY HÔM SAU (tim của hôm nay chưa tính vào hình cây).
// Không hái quả, không sưu tập, không thưởng xu. Bản thử nghiệm: chỉ Admin hệ thống thấy và chơi được.
import { db, now } from './db.js';
import { HttpError, forbidden, isSystemAdmin } from './lib.js';
import { dayOf } from './stats.js';

export const TREE_STAGES = ['seed', 'sprout', 'young', 'grown', 'bloom', 'fruit'];
export const TREE_AT = [0, 1, 3, 7, 14, 21]; // tổng số tim cần để đạt từng giai đoạn

db.exec(`CREATE TABLE IF NOT EXISTS love_tree (
  user_id INTEGER PRIMARY KEY, hearts INTEGER NOT NULL DEFAULT 0, last_day TEXT, streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
try { db.exec('ALTER TABLE love_tree ADD COLUMN seen_stage INTEGER NOT NULL DEFAULT 0'); } catch { /* đã có cột */ } // giai đoạn người chơi đã thấy, để báo "cây đã lớn"

export const canUseTree = (uid) => isSystemAdmin(uid); // thử nghiệm: chỉ Admin
export const stageOf = (hearts) => TREE_AT.reduce((s, need, i) => (hearts >= need ? i : s), 0);
const prevDay = (day) => dayOf(Date.parse(`${day}T12:00:00+07:00`) - 86400_000);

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
    streak, bestStreak: r.best_streak, today, startedAt: r.created_at,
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

export function mountTree(api, wrap) {
  api.get('/tree/access', wrap((req, res) => res.json({ open: canUseTree(req.user.id), beta: true })));
  api.use('/tree', (req, _res, next) => { if (!canUseTree(req.user.id)) throw forbidden('Game Cây Tình Yêu chưa mở cho bạn'); next(); });
  api.get('/tree', wrap((req, res) => res.json({ tree: viewTree(req.user.id) })));
  api.post('/tree/heart', wrap((req, res) => res.json({ tree: heartTree(req.user.id) })));
}
