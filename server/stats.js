// Thống kê sử dụng cho Admin hệ thống: người dùng hoạt động mỗi ngày (DAU), trang xem nhiều, thời gian trên app, giờ cao điểm.
// Tính cả khách (chưa đăng nhập, nhận diện bằng mã ẩn danh ngẫu nhiên trên trình duyệt) và người dùng đã đăng ký.
// Không lưu nội dung, chỉ lưu tên trang, nhóm đang xem và số giây hoạt động.
import { db } from './db.js';
import { COUNTRY, countryByCode } from './geo.js';

export const dayOf = (t = Date.now()) => new Date(t + 7 * 3600_000).toISOString().slice(0, 10); // ngày theo giờ Việt Nam
const hourOf = (t = Date.now()) => new Date(t + 7 * 3600_000).getUTCHours(); // giờ theo giờ Việt Nam
export const PAGES = ['chat', 'news', 'hot', 'level', 'shop', 'titles', 'settings', 'admin', 'topics', 'discover', 'friends', 'tools', 'bugs', 'welcome', 'join', 'explore', 'login', 'register', 'muaythai', 'games', 'pets', 'tree'];
export const VID_RE = /^[A-Za-z0-9_-]{16,40}$/;
const KEEP_DAYS = 400;

// actor: { kind: 'u', id: <id người dùng> } hoặc { kind: 'g', id: <mã khách ẩn danh> }
// event 'view': mở một trang; 'ping': thêm số giây hoạt động (gửi mỗi 15 giây khi đang xem và có thao tác)
// Số người đang xem (cả khách): giữ trong bộ nhớ, không ghi DB. Mỗi người (tài khoản hoặc mã khách) tính một lần ở trang xem gần nhất;
// quá LIVE_MS không có tin báo (đóng tab, ẩn tab, lâu không thao tác) thì không tính nữa.
const LIVE_MS = 45_000;
const live = new Map(); // `${kind}:${id}` -> { page, target, at }
const markLive = (actor, page, target) => live.set(`${actor.kind}:${actor.id}`, { page, target, at: Date.now() });
// Chỉ dành cho admin: số người đang xem từng trang / từng nhóm chat, kèm số người đang online (đăng ký / khách)
export function liveSnapshot() {
  const t = Date.now(), pages = {}, chat = {}, userIds = new Set(); let guests = 0;
  for (const [k, v] of live) {
    if (t - v.at > LIVE_MS) { live.delete(k); continue; }
    pages[v.page] = (pages[v.page] || 0) + 1;
    if (v.page === 'chat' && v.target) chat[v.target] = (chat[v.target] || 0) + 1;
    if (k.startsWith('u:')) userIds.add(Number(k.slice(2))); else guests++;
  }
  return { pages, chat, userIds, guests };
}

export function track(actor, { page, target, event, seconds }) {
  const pg = PAGES.includes(page) ? page : 'other';
  const tg = pg === 'chat' && Number.isInteger(Number(target)) && Number(target) > 0 ? Number(target) : 0;
  if (pg !== 'other' && (event === 'view' || event === 'ping')) markLive(actor, pg, tg);
  const day = dayOf();
  const views = event === 'view' ? 1 : 0;
  const secs = event === 'ping' ? Math.max(0, Math.min(30, Math.round(Number(seconds) || 0))) : 0;
  if (!views && !secs) return false;
  const id = String(actor.id);
  db.prepare('INSERT INTO stat_actors (day, kind, actor, views, seconds) VALUES (?,?,?,?,?) ON CONFLICT(day, kind, actor) DO UPDATE SET views = views + excluded.views, seconds = seconds + excluded.seconds').run(day, actor.kind, id, views, secs);
  db.prepare('INSERT INTO stat_pages (day, kind, page, target, views, seconds) VALUES (?,?,?,?,?,?) ON CONFLICT(day, kind, page, target) DO UPDATE SET views = views + excluded.views, seconds = seconds + excluded.seconds').run(day, actor.kind, pg, tg, views, secs);
  db.prepare('INSERT INTO stat_hours (day, hour, kind, actor, views, seconds) VALUES (?,?,?,?,?,?) ON CONFLICT(day, hour, kind, actor) DO UPDATE SET views = views + excluded.views, seconds = seconds + excluded.seconds').run(day, hourOf(), actor.kind, id, views, secs);
  return true;
}
// Người dùng đăng nhập từ một trình duyệt từng là khách: nối mã khách với tài khoản để không đếm một người hai lần trong cùng một ngày
export function linkVisitor(vid, uid) {
  if (!VID_RE.test(String(vid || ''))) return;
  db.prepare('INSERT INTO visitor_links (vid, user_id, linked_at) VALUES (?,?,?) ON CONFLICT(vid) DO UPDATE SET user_id = excluded.user_id, linked_at = excluded.linked_at').run(vid, uid, Date.now());
}

const dowOf = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; // 0 = Thứ hai

// Báo cáo cho `days` ngày gần nhất (tính cả hôm nay), chia theo đối tượng: all (cả hai), users (đã đăng ký), guests (khách)
export function statsReport(days = 30) {
  days = Math.min(Math.max(Number(days) || 30, 1), 365);
  const list = [];
  for (let i = days - 1; i >= 0; i--) list.push(dayOf(Date.now() - i * 86400_000));
  const from = list[0];
  const links = new Map(db.prepare('SELECT vid, user_id FROM visitor_links').all().map((r) => [r.vid, String(r.user_id)]));
  const actorRows = db.prepare('SELECT day, kind, actor, views, seconds FROM stat_actors WHERE day >= ?').all(from);
  const hourRows = db.prepare('SELECT day, hour, kind, actor, views FROM stat_hours WHERE day >= ?').all(from);
  const activeUsers = new Set(actorRows.filter((r) => r.kind === 'u').map((r) => `${r.day}|${r.actor}`));
  // khách đã đăng nhập thành tài khoản hoạt động cùng ngày: gộp vào tài khoản đó
  const resolve = (r) => {
    if (r.kind === 'g') { const u = links.get(r.actor); if (u && activeUsers.has(`${r.day}|${u}`)) return { kind: 'u', actor: u }; }
    return { kind: r.kind, actor: r.actor };
  };
  const merged = new Map();
  for (const r of actorRows) {
    const k = resolve(r), key = `${r.day}|${k.kind}|${k.actor}`;
    const m = merged.get(key) || { day: r.day, kind: k.kind, actor: k.actor, views: 0, seconds: 0 };
    m.views += r.views; m.seconds += r.seconds; merged.set(key, m);
  }
  const mergedHours = new Map();
  for (const r of hourRows) {
    const k = resolve(r), key = `${r.day}|${r.hour}|${k.kind}|${k.actor}`;
    const m = mergedHours.get(key) || { day: r.day, hour: r.hour, kind: k.kind, views: 0 };
    m.views += r.views; mergedHours.set(key, m);
  }
  const signups = {};
  for (const u of db.prepare("SELECT created_at FROM users WHERE status != 'deleted' AND created_at >= ?").all(Date.now() - (days + 1) * 86400_000)) {
    const d = dayOf(u.created_at); signups[d] = (signups[d] || 0) + 1;
  }
  const totalUsers = db.prepare("SELECT COUNT(*) c FROM users WHERE status = 'active'").get().c;
  const occ = Array(7).fill(0);
  for (const d of list) occ[dowOf(d)]++;

  const build = (kinds) => {
    const sel = (r) => kinds.includes(r.kind);
    const actors = [...merged.values()].filter(sel);
    const by = {};
    // thoát: cả ngày chỉ xem 1 trang (chặt); hoặc không có thao tác nào được tính giờ (rộng: thời gian chỉ đếm 15 giây/lần khi có chạm, cuộn, gõ)
    const isBounce = (r) => r.views <= 1, isBounceLoose = (r) => r.views <= 1 || r.seconds < 10;
    for (const r of actors) {
      const b = (by[r.day] ||= { users: 0, seconds: 0, views: 0, bounce: 0, bounceLoose: 0 });
      b.users++; b.seconds += r.seconds; b.views += r.views;
      if (isBounce(r)) b.bounce++;
      if (isBounceLoose(r)) b.bounceLoose++;
    }
    const pct = (a, n) => (n ? Math.round((a / n) * 1000) / 10 : 0);
    const series = list.map((d) => ({
      day: d, dau: by[d]?.users || 0, seconds: by[d]?.seconds || 0, views: by[d]?.views || 0,
      newUsers: kinds.includes('u') ? signups[d] || 0 : 0,
      avgSeconds: by[d]?.users ? Math.round(by[d].seconds / by[d].users) : 0,
      bounce: by[d]?.bounce || 0, bounceLoose: by[d]?.bounceLoose || 0,
      bounceRate: pct(by[d]?.bounce || 0, by[d]?.users || 0), bounceLooseRate: pct(by[d]?.bounceLoose || 0, by[d]?.users || 0),
    }));
    const win = (n) => { const start = dayOf(Date.now() - (n - 1) * 86400_000); return new Set(actors.filter((r) => r.day >= start).map((r) => `${r.kind}|${r.actor}`)).size; };
    const last7 = series.slice(-7);
    const userDays = series.reduce((n, s) => n + s.dau, 0);
    const totalSeconds = series.reduce((n, s) => n + s.seconds, 0);
    const viewsTotal = series.reduce((n, s) => n + s.views, 0);
    const ph = kinds.map(() => '?').join(',');
    const pages = db.prepare(`SELECT page, SUM(views) views, SUM(seconds) seconds FROM stat_pages WHERE day >= ? AND kind IN (${ph}) GROUP BY page ORDER BY views DESC, seconds DESC`).all(from, ...kinds);
    const groups = db.prepare(`SELECT target, SUM(views) views, SUM(seconds) seconds FROM stat_pages WHERE day >= ? AND kind IN (${ph}) AND page = 'chat' AND target > 0 GROUP BY target ORDER BY views DESC, seconds DESC LIMIT 15`).all(from, ...kinds)
      .map((r) => { const g = db.prepare('SELECT name, type FROM groups WHERE id = ?').get(r.target); return { id: r.target, name: g?.name || `Nhóm ${r.target}`, type: g?.type || null, views: r.views, seconds: r.seconds }; });
    // heatmap giờ cao điểm: 7 thứ x 24 giờ; giá trị = trung bình mỗi ngày
    const hmU = Array.from({ length: 7 }, () => Array(24).fill(0));
    const hmV = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const h of mergedHours.values()) if (kinds.includes(h.kind)) { const w = dowOf(h.day); hmU[w][h.hour] += 1; hmV[w][h.hour] += h.views; }
    const norm = (g) => g.map((row, w) => row.map((v) => (occ[w] ? Math.round((v / occ[w]) * 100) / 100 : 0)));
    const heatmap = { users: norm(hmU), views: norm(hmV) };
    let peak = null;
    heatmap.users.forEach((row, w) => row.forEach((v, h) => { if (v > 0 && (!peak || v > peak.value)) peak = { weekday: w, hour: h, value: v }; }));
    return {
      summary: {
        dauToday: series[series.length - 1].dau,
        dauYesterday: series.length > 1 ? series[series.length - 2].dau : 0,
        dauAvg7: last7.length ? Math.round((last7.reduce((n, s) => n + s.dau, 0) / last7.length) * 10) / 10 : 0,
        wau: win(7), mau: win(30),
        avgSecondsPerUserDay: userDays ? Math.round(totalSeconds / userDays) : 0,
        totalSeconds,
        viewsToday: series[series.length - 1].views, viewsTotal,
        avgViewsPerUserDay: userDays ? Math.round((viewsTotal / userDays) * 10) / 10 : 0,
        // tỉ lệ thoát (%) tính trên số lượt "một người trong một ngày"
        bounceToday: series[series.length - 1].bounceRate, bounceLooseToday: series[series.length - 1].bounceLooseRate,
        bounceRate: pct(actors.filter(isBounce).length, actors.length), bounceLooseRate: pct(actors.filter(isBounceLoose).length, actors.length),
      },
      series, pages, groups, heatmap, peak,
    };
  };
  const trackedSince = db.prepare('SELECT MIN(day) d FROM stat_actors').get().d || null;
  const segments = { all: build(['u', 'g']), users: build(['u']), guests: build(['g']) };
  // đăng ký mới: hôm nay / hôm qua, 7 ngày và 30 ngày gần nhất (so với kỳ liền trước); không phụ thuộc khoảng xem
  const since = Date.now() - 60 * 86400_000;
  const dayCount = {};
  for (const u of db.prepare("SELECT created_at FROM users WHERE status != 'deleted' AND created_at >= ?").all(since)) { const d = dayOf(u.created_at); dayCount[d] = (dayCount[d] || 0) + 1; }
  const sumDays = (from, n) => { let t = 0; for (let i = from; i < from + n; i++) t += dayCount[dayOf(Date.now() - i * 86400_000)] || 0; return t; };
  const signupStats = {
    today: sumDays(0, 1), yesterday: sumDays(1, 1),
    week: sumDays(0, 7), prevWeek: sumDays(7, 7),
    month: sumDays(0, 30), prevMonth: sumDays(30, 30),
    total: db.prepare("SELECT COUNT(*) c FROM users WHERE status != 'deleted'").get().c,
  };
  // Tỉ lệ quay lại: tài khoản tạo trong khoảng xem (và sau khi bắt đầu ghi thống kê) có mở app vào những ngày sau ngày tạo không
  const today = list[list.length - 1];
  const addDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
  const ageOf = (d) => Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(d + 'T00:00:00Z')) / 86400_000);
  const activeDays = new Map();
  for (const r of db.prepare("SELECT day, actor FROM stat_actors WHERE kind = 'u' AND day >= ?").all(from)) {
    let set = activeDays.get(r.actor); if (!set) activeDays.set(r.actor, (set = new Set())); set.add(r.day);
  }
  const startDay = trackedSince && trackedSince > from ? trackedSince : from;
  const cohorts = new Map();
  const tot = { n: 0, d1: 0, d1n: 0, w7: 0, w7n: 0, w30: 0, w30n: 0, any: 0, anyn: 0 };
  for (const u of db.prepare("SELECT id, created_at FROM users WHERE status != 'deleted' AND is_super = 0 AND created_at >= ?").all(Date.parse(startDay + 'T00:00:00+07:00'))) {
    const d0 = dayOf(u.created_at);
    if (d0 < startDay || d0 > today) continue;
    const act = activeDays.get(String(u.id)) || new Set();
    const within = (n) => { for (let k = 1; k <= n; k++) if (act.has(addDay(d0, k))) return true; return false; };
    const c = cohorts.get(d0) || { day: d0, ...Object.fromEntries(Object.keys(tot).map((k) => [k, 0])) };
    const age = ageOf(d0);
    c.n++;
    if (age >= 1) { c.d1n++; if (act.has(addDay(d0, 1))) c.d1++; c.anyn++; if ([...act].some((x) => x > d0)) c.any++; }
    if (age >= 7) { c.w7n++; if (within(7)) c.w7++; }
    if (age >= 30) { c.w30n++; if (within(30)) c.w30++; }
    cohorts.set(d0, c);
  }
  for (const c of cohorts.values()) for (const k of Object.keys(tot)) tot[k] += c[k];
  const rate = (a, n) => (n ? Math.round((a / n) * 1000) / 10 : null);
  const retention = {
    since: startDay,
    summary: { accounts: tot.n, d1: rate(tot.d1, tot.d1n), d1n: tot.d1n, w7: rate(tot.w7, tot.w7n), w7n: tot.w7n, w30: rate(tot.w30, tot.w30n), w30n: tot.w30n, any: rate(tot.any, tot.anyn), anyn: tot.anyn },
    cohorts: [...cohorts.values()].sort((a, b) => (a.day < b.day ? 1 : -1)).map((c) => ({
      day: c.day, accounts: c.n,
      d1: rate(c.d1, c.d1n), d1Count: c.d1, w7: rate(c.w7, c.w7n), w7Count: c.w7, w30: rate(c.w30, c.w30n), w30Count: c.w30, any: rate(c.any, c.anyn), anyCount: c.any,
    })),
  };
  // Chuyển đổi: khách (theo người: các mã khách cùng nối vào một tài khoản tính là một người) lần đầu vào app trong khoảng xem,
  // bao nhiêu người tạo tài khoản (tài khoản tạo từ ngày lần đầu làm khách trở đi). Khách đăng nhập tài khoản cũ tính riêng.
  const userCreated = new Map(db.prepare('SELECT id, created_at FROM users').all().map((u) => [u.id, dayOf(u.created_at)]));
  const persons = new Map();
  for (const r of db.prepare("SELECT actor, MIN(day) d FROM stat_actors WHERE kind = 'g' GROUP BY actor").all()) {
    const uid = links.has(r.actor) ? Number(links.get(r.actor)) : null;
    const key = uid ? `u${uid}` : `g${r.actor}`;
    const cur = persons.get(key);
    if (!cur || r.d < cur.d) persons.set(key, { d: r.d, uid });
  }
  const convBy = {};
  const conv = { guests: 0, registered: 0, loggedIn: 0 };
  for (const p of persons.values()) {
    if (p.d < from || p.d > today) continue;
    const b = (convBy[p.d] ||= { guests: 0, registered: 0, loggedIn: 0 });
    b.guests++; conv.guests++;
    if (p.uid) {
      const c = userCreated.get(p.uid);
      if (c && c >= p.d) { b.registered++; conv.registered++; } else { b.loggedIn++; conv.loggedIn++; }
    }
  }
  const convRate = (b) => { const n = b.guests - b.loggedIn; return n > 0 ? Math.round((b.registered / n) * 1000) / 10 : 0; };
  const conversion = {
    summary: { ...conv, rate: convRate(conv), today: convBy[today] ? convRate(convBy[today]) : 0, todayGuests: convBy[today]?.guests || 0, todayRegistered: convBy[today]?.registered || 0 },
    series: list.map((d) => ({ day: d, guests: convBy[d]?.guests || 0, registered: convBy[d]?.registered || 0, loggedIn: convBy[d]?.loggedIn || 0, rate: convBy[d] ? convRate(convBy[d]) : 0 })),
  };
  // Game Cây Tình Yêu: số người mở game và số người thả tim mỗi ngày
  const gRows = db.prepare("SELECT day, COUNT(*) opened, SUM(acted > 0) acted, SUM(opens) opens FROM game_days WHERE game = 'tree' AND day >= ? GROUP BY day").all(from);
  const gBy = Object.fromEntries(gRows.map((r) => [r.day, r]));
  const gWin = (n) => db.prepare("SELECT COUNT(DISTINCT user_id) c FROM game_days WHERE game = 'tree' AND day >= ?").get(dayOf(Date.now() - (n - 1) * 86400_000)).c;
  const treeSeries = list.map((d) => ({ day: d, opened: gBy[d]?.opened || 0, acted: gBy[d]?.acted || 0, opens: gBy[d]?.opens || 0 }));
  const games = {
    tree: {
      since: db.prepare("SELECT MIN(day) d FROM game_days WHERE game = 'tree'").get().d || null,
      summary: {
        openedToday: treeSeries.at(-1).opened, actedToday: treeSeries.at(-1).acted,
        openedYesterday: treeSeries.at(-2)?.opened || 0, actedYesterday: treeSeries.at(-2)?.acted || 0,
        wau: gWin(7), mau: gWin(30),
        players: db.prepare('SELECT COUNT(*) c FROM love_tree').get().c,
      },
      series: treeSeries,
    },
  };
  // DAU theo nước: người dùng đã đăng ký (khách đăng nhập cùng ngày đã gộp vào tài khoản), theo nước chọn khi đăng ký
  const ctry = new Map(db.prepare('SELECT id, country FROM users').all().map((u) => [String(u.id), u.country || COUNTRY.code]));
  const start7 = list[Math.max(0, list.length - 7)];
  const cBy = new Map();
  const cTot = { today: 0, d7: 0, range: 0 };
  for (const r of merged.values()) {
    if (r.kind !== 'u') continue;
    const code = ctry.get(r.actor) || '?';
    const c = cBy.get(code) || { code, name: countryByCode(code)?.name || code, today: 0, d7: 0, range: 0 };
    c.range++; cTot.range++;
    if (r.day >= start7) { c.d7++; cTot.d7++; }
    if (r.day === today) { c.today++; cTot.today++; }
    cBy.set(code, c);
  }
  const share = (a, n) => (n ? Math.round((a / n) * 1000) / 10 : 0);
  const dauCountries = {
    totals: cTot, days7: list.length - list.indexOf(start7),
    rows: [...cBy.values()].map((c) => ({ ...c, todayPct: share(c.today, cTot.today), d7Pct: share(c.d7, cTot.d7), rangePct: share(c.range, cTot.range) }))
      .sort((a, b) => b.d7 - a.d7 || b.range - a.range || b.today - a.today),
  };
  return {
    days, from, today: list[list.length - 1], totalUsers, trackedSince, segments, signups: signupStats, retention, conversion, games, dauCountries,
    // giữ các trường cũ (số liệu tổng hợp) để bản giao diện cũ đang mở chưa tải lại vẫn hiển thị được
    ...segments.all, summary: { ...segments.all.summary, totalUsers, trackedSince },
  };
}

export function purgeStats() {
  const cut = dayOf(Date.now() - KEEP_DAYS * 86400_000);
  for (const t of ['stat_actors', 'stat_pages', 'stat_hours', 'game_days']) db.prepare(`DELETE FROM ${t} WHERE day < ?`).run(cut);
  db.prepare('DELETE FROM visitor_links WHERE linked_at < ?').run(Date.now() - KEEP_DAYS * 86400_000);
}
