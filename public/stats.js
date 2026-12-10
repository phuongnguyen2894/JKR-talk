// Trang Thống kê cho Admin hệ thống: DAU, trang xem nhiều nhất, thời gian trên app
import { $, $$, S, api, esc, fail } from './core.js';
import { getLang } from './i18n.js';

// tên nước theo ngôn ngữ trang Quản trị (tiếng Việt, hoặc tiếng Anh cho mọi ngôn ngữ khác, giống admin-en.js); máy chủ gửi tên tiếng Việt
let cnLang = '', cnFmt = null;
const cname = (code, fallback) => {
  try {
    const l = getLang() === 'vi' ? 'vi-VN' : 'en';
    if (cnLang !== l) { cnLang = l; cnFmt = new Intl.DisplayNames([l], { type: 'region' }); }
    return (/^[A-Z]{2}$/.test(code || '') && cnFmt.of(code)) || fallback || code;
  } catch { return fallback || code; }
};

const PAGE_NAMES = {
  chat: 'Chat nhóm', news: 'Bản tin', hot: 'Chủ đề nóng', level: 'Thăng cấp', shop: 'Cửa hàng xu tím', titles: 'Danh hiệu', settings: 'Cài đặt',
  admin: 'Quản trị', topics: 'Tất cả chủ đề', discover: 'Khám phá nhóm', friends: 'Bạn bè', tools: 'Công cụ', bugs: 'Danh sách lỗi',
  welcome: 'Chào thành viên mới', games: 'Game', muaythai: 'Muay Thai', pets: 'Nuôi thú', tree: 'Cây Tình Yêu LingOrm', join: 'Tham gia bằng link', login: 'Đăng nhập', register: 'Đăng ký tài khoản', map: 'Bản đồ JKR', other: 'Khác',
};
const fmt = (n) => Number(n).toLocaleString('vi-VN');
const fpct = (n) => `${String(n ?? 0).replace('.', ',')}%`;
export function fmtDur(s) {
  s = Math.round(s || 0);
  if (s < 60) return `${s} giây`;
  if (s < 3600) return `${Math.floor(s / 60)} phút${s % 60 ? ` ${s % 60} giây` : ''}`;
  return `${Math.floor(s / 3600)} giờ${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)} phút` : ''}`;
}
const dm = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

// biểu đồ cột đơn giản bằng SVG (có chú thích văn bản thay thế và số liệu chi tiết bên dưới)
function bars(series, key, { label, fmtVal = fmt }) {
  const W = 600, H = 150, PAD = 22, n = series.length;
  const max = Math.max(1, ...series.map((s) => s[key]));
  const bw = (W - PAD * 2) / n;
  const rects = series.map((s, i) => {
    const h = Math.round((s[key] / max) * (H - 30));
    return `<rect x="${(PAD + i * bw + bw * 0.15).toFixed(1)}" y="${H - 18 - h}" width="${(bw * 0.7).toFixed(1)}" height="${h}" rx="2" fill="var(--accent)"><title>${dm(s.day)}: ${fmtVal(s[key])}</title></rect>`;
  }).join('');
  const tick = (i) => `<text x="${(PAD + i * bw + bw / 2).toFixed(1)}" y="${H - 3}" text-anchor="middle" font-size="11" fill="var(--muted)">${dm(series[i].day)}</text>`;
  const marks = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i).map(tick).join('');
  const total = series.reduce((x, s) => x + s[key], 0);
  return `<svg viewBox="0 0 ${W} ${H}" class="stat-chart" role="img" aria-label="${esc(label)}: cao nhất ${fmtVal(max)}, trung bình ${fmtVal(Math.round(total / n))} mỗi ngày">
    <text x="${PAD}" y="12" font-size="11" fill="var(--muted)">${fmtVal(max)}</text><line x1="${PAD}" y1="16" x2="${W - PAD}" y2="16" stroke="var(--line)" stroke-dasharray="3 4"/>${rects}${marks}</svg>`;
}

// biểu đồ cột chồng: người dùng đăng ký (tím) và khách (hồng) mỗi ngày
function stacked(us, gs) {
  const W = 600, H = 150, PAD = 22, n = us.length;
  const max = Math.max(1, ...us.map((u, i) => u.dau + gs[i].dau));
  const bw = (W - PAD * 2) / n;
  const rects = us.map((u, i) => {
    const hu = Math.round((u.dau / max) * (H - 30)), hg = Math.round((gs[i].dau / max) * (H - 30)), x = (PAD + i * bw + bw * 0.15).toFixed(1), w = (bw * 0.7).toFixed(1);
    return `<rect x="${x}" y="${H - 18 - hu}" width="${w}" height="${hu}" fill="var(--accent)"><title>${dm(u.day)}: ${u.dau} đăng ký</title></rect><rect x="${x}" y="${H - 18 - hu - hg}" width="${w}" height="${hg}" fill="var(--guest)"><title>${dm(u.day)}: ${gs[i].dau} khách</title></rect>`;
  }).join('');
  const tick = (i) => `<text x="${(PAD + i * bw + bw / 2).toFixed(1)}" y="${H - 3}" text-anchor="middle" font-size="11" fill="var(--muted)">${dm(us[i].day)}</text>`;
  const marks = [0, Math.floor((n - 1) / 2), n - 1].filter((v, i, a) => a.indexOf(v) === i).map(tick).join('');
  return `<svg viewBox="0 0 ${W} ${H}" class="stat-chart" role="img" aria-label="Người dùng đăng ký và khách hoạt động mỗi ngày, cao nhất ${max} người"><text x="${PAD}" y="12" font-size="11" fill="var(--muted)">${max}</text><line x1="${PAD}" y1="16" x2="${W - PAD}" y2="16" stroke="var(--line)" stroke-dasharray="3 4"/>${rects}${marks}</svg>`;
}
const WD = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WD_LONG = ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy', 'Chủ nhật'];
// heatmap giờ cao điểm: 7 dòng (thứ) x 24 cột (giờ), màu đậm hơn = nhiều hơn
function heatmap(grid, unit) {
  const CW = 24, CH = 24, LX = 30, TY = 18;
  const max = Math.max(0, ...grid.flat());
  const cells = grid.map((row, w) => row.map((v, h) => {
    const op = max ? (v / max) : 0;
    return `<rect x="${LX + h * CW}" y="${TY + w * CH}" width="${CW - 2}" height="${CH - 2}" rx="3" fill="${v ? 'var(--accent)' : 'var(--soft)'}" fill-opacity="${v ? (0.15 + op * 0.85).toFixed(2) : 1}"><title>${WD_LONG[w]}, ${String(h).padStart(2, '0')}:00 - ${String(h + 1).padStart(2, '0')}:00: ${fmt(v)} ${unit}</title></rect>`;
  }).join('')).join('');
  const hours = [0, 3, 6, 9, 12, 15, 18, 21].map((h) => `<text x="${LX + h * CW + CW / 2 - 1}" y="12" text-anchor="middle" font-size="10" fill="var(--muted)">${h}h</text>`).join('');
  const wds = WD.map((d, w) => `<text x="${LX - 6}" y="${TY + w * CH + 16}" text-anchor="end" font-size="11" fill="var(--muted)">${d}</text>`).join('');
  return `<svg viewBox="0 0 ${LX + 24 * CW} ${TY + 7 * CH}" class="stat-chart" role="img" aria-label="Bản đồ nhiệt theo giờ, cao nhất ${fmt(max)} ${unit}">${hours}${wds}${cells}</svg>
    <div class="row" style="gap:6px;justify-content:flex-end"><span class="tiny muted">Ít</span>${[0.15, 0.35, 0.6, 0.8, 1].map((o) => `<i class="hm-key" style="opacity:${o}"></i>`).join('')}<span class="tiny muted">Nhiều</span></div>`;
}

// ---- Bản đồ JKR: số tài khoản theo nước. 0 người = trắng, từ 1 người tím nhạt rồi đậm dần (thang log vì Việt Nam đông hơn hẳn) ----
let worldMap = null, mapView = 'world';
const loadWorld = () => (worldMap ||= fetch('/worldmap.json').then((r) => { if (!r.ok) throw new Error('Không tải được bản đồ'); return r.json(); }).catch((e) => { worldMap = null; throw e; }));
const C_LO = [221, 208, 255], C_HI = [52, 22, 140]; // tím nhạt -> tím đậm
function jkrColor(n, max) {
  if (!n) return '#FFFFFF';
  const k = max > 1 ? Math.log(n) / Math.log(max) : 0;
  return `rgb(${C_LO.map((v, i) => Math.round(v + (C_HI[i] - v) * k)).join(',')})`;
}
const MAP_VIEWS = { world: 'Thế giới', asia: 'Châu Á', sea: 'Đông Nam Á' };
const dotR = () => (mapView === 'world' ? 3 : 1.6);
function mapBlock(m, list) {
  if (!m || !list) return '';
  list = list.map((c) => ({ ...c, name: cname(c.code, c.name) }));
  const by = Object.fromEntries(list.map((c) => [c.code, c]));
  const max = Math.max(1, ...list.map((c) => c.n));
  const total = list.reduce((a, c) => a + c.n, 0);
  const vb = m.views[mapView] || [0, 0, m.w, m.h];
  const lbl = (code) => { const c = by[code]; return c ? `${c.name}: ${fmt(c.n)} JKR` : `${cname(code, code)}: 0 JKR`; };
  const shapes = Object.entries(m.c).filter(([, v]) => v.d).map(([code, v]) => `<path d="${v.d}" data-c="${code}" fill="${jkrColor(by[code]?.n, max)}"><title>${esc(lbl(code))}</title></path>`).join('');
  // nước/vùng quá nhỏ để thấy trên bản đồ: chấm tròn nếu có JKR
  const dots = Object.entries(m.c).filter(([code, v]) => v.s && by[code]?.n).map(([code, v]) => `<circle cx="${v.x}" cy="${v.y}" r="${dotR()}" data-c="${code}" fill="${jkrColor(by[code].n, max)}" class="jm-dot"><title>${esc(lbl(code))}</title></circle>`).join('');
  const steps = [1, ...[0.25, 0.5, 0.75].map((f) => Math.round(Math.exp(Math.log(max) * f))), max].filter((v, i, a) => a.indexOf(v) === i && v <= max);
  const top = list.filter((c) => c.n > 0);
  return `<section class="card col"><div class="row between wrap"><div class="h2" style="margin:0">Bản đồ JKR</div>
      <div class="pillnav" role="group" aria-label="Vùng bản đồ" style="margin:0">${Object.entries(MAP_VIEWS).map(([k, n]) => `<button data-mv="${k}" aria-pressed="${mapView === k}">${n}</button>`).join('')}</div></div>
    <svg viewBox="${vb.join(' ')}" class="jkr-map" role="img" aria-label="Bản đồ số JKR theo nước: ${top.length} nước có JKR, nhiều nhất ${esc(top[0] ? lbl(top[0].code) : 'chưa có')}">${shapes}${dots}</svg>
    <div class="small" id="jm-info" aria-live="polite">${top.length} nước có JKR, tổng ${fmt(total)} tài khoản. Chạm vào một nước để xem số JKR.</div>
    <div class="jm-legend" aria-hidden="true"><span class="tiny muted">0</span><i style="background:#fff"></i>${steps.map((v) => `<i style="background:${jkrColor(v, max)}"></i><span class="tiny muted">${fmt(v)}</span>`).join('')}</div>
    <details><summary class="small">Xếp hạng các nước (${top.length})</summary><div class="stat-table" role="table" aria-label="Số JKR theo nước">
      <div class="stat-row c3 head" role="row"><span role="columnheader">Nước</span><span role="columnheader">JKR</span><span role="columnheader">Tỷ lệ</span></div>
      ${top.map((c, i) => `<div class="stat-row c3" role="row"><span role="cell"><i class="jm-sw" style="background:${jkrColor(c.n, max)}"></i>${i + 1}. ${esc(c.name)}</span><b role="cell">${fmt(c.n)}</b><span role="cell">${fpct(Math.round((c.n / (total || 1)) * 1000) / 10)}</span></div>`).join('')}
    </div></details>
    <p class="tiny muted" style="margin:0">Tính theo nước mỗi người chọn khi đăng ký (không tính tài khoản đã xóa). Màu đậm dần theo số JKR, thang logarit để các nước ít người vẫn phân biệt được. Nước quá nhỏ trên bản đồ được đánh dấu bằng chấm tròn.</p></section>`;
}
function bindMap(body, m, list) {
  const by = Object.fromEntries((list || []).map((c) => [c.code, { ...c, name: cname(c.code, c.name) }]));
  const svg = body.querySelector('.jkr-map');
  if (!svg) return;
  svg.onclick = (e) => {
    const code = e.target.closest('[data-c]')?.dataset.c;
    if (!code) return;
    for (const x of svg.querySelectorAll('.on')) x.classList.toggle('on', false);
    for (const x of svg.querySelectorAll(`[data-c="${code}"]`)) x.classList.toggle('on', true);
    const c = by[code];
    $('#jm-info', body).innerHTML = c ? `<b>${esc(c.name)}</b>: ${fmt(c.n)} JKR` : `<b>${esc(cname(code, code))}</b>: chưa có JKR`;
  };
  $$('[data-mv]', body).forEach((b) => (b.onclick = () => {
    mapView = b.dataset.mv;
    svg.setAttribute('viewBox', (m.views[mapView] || [0, 0, m.w, m.h]).join(' '));
    for (const d of svg.querySelectorAll('.jm-dot')) d.setAttribute('r', dotR());
    $$('[data-mv]', body).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
}

let days = 30, hmMetric = 'users', seg = 'all';
const SEG_NAMES = { all: 'Tất cả', users: 'Đã đăng ký', guests: 'Khách' };
export async function renderStats(body, d = days) {
  days = d;
  const [raw, lv, wm, jc] = await Promise.all([api('GET', `/admin/stats?days=${days}`), api('GET', '/admin/live').catch(() => null), loadWorld().catch(() => null), api('GET', '/admin/stats/countries').then((x) => x.countries).catch(() => null)]);
  const r = { ...raw.segments[seg], totalUsers: raw.totalUsers, trackedSince: raw.trackedSince };
  const s = { ...r.summary, totalUsers: raw.totalUsers, trackedSince: raw.trackedSince };
  const { all, users, guests } = raw.segments;
  const delta = s.dauToday - s.dauYesterday;
  const share = s.totalUsers ? Math.round((s.dauToday / s.totalUsers) * 100) : 0;
  const who = seg === 'guests' ? 'Khách' : seg === 'users' ? 'Người dùng đã đăng ký' : 'Khách và người dùng';
  const totalViews = r.pages.reduce((n, p) => n + p.views, 0) || 1;
  const tile = (v, l, sub = '') => `<div class="stat-tile"><b>${v}</b><span class="small">${l}</span>${sub ? `<span class="tiny muted">${sub}</span>` : ''}</div>`;
  const cmp = (label, fn) => `<div class="stat-row cmp" role="row"><span role="cell">${label}</span><b role="cell">${fn(all.summary)}</b><span role="cell">${fn(users.summary)}</span><span role="cell">${fn(guests.summary)}</span></div>`;
  const comparison = `<section class="card col"><div class="h2" style="margin:0">So sánh khách và người dùng đã đăng ký</div>
      <div class="stat-table" role="table" aria-label="So sánh khách và người dùng đã đăng ký">
        <div class="stat-row cmp head" role="row"><span role="columnheader"></span><span role="columnheader">Tất cả</span><span role="columnheader">Đăng ký</span><span role="columnheader">Khách</span></div>
        ${cmp('DAU hôm nay', (x) => fmt(x.dauToday))}${cmp('WAU (7 ngày)', (x) => fmt(x.wau))}${cmp('MAU (30 ngày)', (x) => fmt(x.mau))}
        ${cmp('Lượt xem hôm nay', (x) => fmt(x.viewsToday))}${cmp(`Lượt xem (${days} ngày)`, (x) => fmt(x.viewsTotal))}
        ${cmp('Lượt xem/người/ngày', (x) => String(x.avgViewsPerUserDay).replace('.', ','))}${cmp('Thời gian/người/ngày', (x) => fmtDur(x.avgSecondsPerUserDay))}
        ${cmp('Tỉ lệ thoát hôm nay', (x) => fpct(x.bounceToday))}${cmp(`Tỉ lệ thoát (${days} ngày)`, (x) => fpct(x.bounceRate))}${cmp(`Thoát hoặc không thao tác (${days} ngày)`, (x) => fpct(x.bounceLooseRate))}
      </div>
      <div class="h2" style="margin:8px 0 0">Người dùng hoạt động mỗi ngày: đăng ký và khách</div>${stacked(users.series, guests.series)}
      <div class="row" style="gap:12px;justify-content:center"><span class="small"><i class="hm-key" style="opacity:1"></i> Đăng ký</span><span class="small"><i class="hm-key" style="opacity:1;background:var(--guest)"></i> Khách</span></div>
      <p class="tiny muted">Khách đăng nhập hoặc đăng ký trong cùng ngày chỉ được tính một lần, ở nhóm đăng ký. Cột "Tất cả" là số người khác nhau, không cộng trùng.</p></section>`;
  const sg = raw.signups || { today: 0, yesterday: 0, week: 0, prevWeek: 0, month: 0, prevMonth: 0, total: 0 };
  const vs = (a, b, label) => `${a === b ? 'bằng' : a > b ? `tăng ${a - b}` : `giảm ${b - a}`} so với ${label}`;
  const signupBlock = `<section class="card col"><div class="h2" style="margin:0">Người dùng đăng ký mới</div>
      <div class="stat-grid">
        ${tile(fmt(sg.today), 'Hôm nay', vs(sg.today, sg.yesterday, 'hôm qua'))}
        ${tile(fmt(sg.week), '7 ngày gần nhất', vs(sg.week, sg.prevWeek, '7 ngày trước đó'))}
        ${tile(fmt(sg.month), '30 ngày gần nhất', vs(sg.month, sg.prevMonth, '30 ngày trước đó'))}
        ${tile(fmt(sg.total), 'Tổng số tài khoản')}
      </div>
      <div class="h2" style="margin:8px 0 0">Đăng ký mới mỗi ngày</div>${bars(all.series, 'newUsers', { label: 'Đăng ký mới mỗi ngày' })}</section>`;
  // đang online ngay lúc này (đang xem trong 45 giây qua hoặc đang mở app); chỉ là con số
  const livePages = lv ? Object.entries(lv.pages).sort((a, b) => b[1] - a[1]) : [];
  const liveBlock = lv ? `<section class="card col"><div class="h2" style="margin:0">Đang online ngay bây giờ</div>
      <div class="stat-grid">${tile(fmt(lv.online.total), 'Người đang online', 'khách và người dùng đã đăng ký')}${tile(fmt(lv.online.users), 'Đã đăng ký')}${tile(fmt(lv.online.guests), 'Khách')}</div>
      ${livePages.length ? `<div class="h2" style="margin:8px 0 0">Số người đang xem từng trang</div><div class="stat-table" role="table" aria-label="Số người đang xem từng trang">${livePages.map(([p, n]) => `<div class="stat-row" role="row"><span role="cell">${esc(PAGE_NAMES[p] || p)}</span><b role="cell">${fmt(n)}</b></div>`).join('')}</div>` : '<p class="small muted">Chưa có ai đang xem trang nào.</p>'}
      <p class="tiny muted">Tính người xem trong 45 giây gần nhất (đóng tab hoặc ẩn tab thì rời khỏi số này). "Đã đăng ký" gồm cả người đang mở app ở chế độ nền. Số này không lưu lại và tự làm mới khi bạn tải lại trang Thống kê.</p></section>` : '';
  const cv = raw.conversion;
  const convBlock = cv ? `<section class="card col"><div class="h2" style="margin:0">Chuyển đổi: khách tạo tài khoản</div>
      <div class="stat-grid">
        ${tile(fpct(cv.summary.rate), `Tỉ lệ chuyển đổi (${days} ngày)`, `${fmt(cv.summary.registered)} / ${fmt(cv.summary.guests - cv.summary.loggedIn)} khách đã tạo tài khoản`)}
        ${tile(fpct(cv.summary.today), 'Tỉ lệ chuyển đổi hôm nay', `${fmt(cv.summary.todayRegistered)} / ${fmt(cv.summary.todayGuests)} khách mới hôm nay`)}
        ${tile(fmt(cv.summary.guests), 'Khách mới', `lần đầu vào app trong ${days} ngày`)}
        ${tile(fmt(cv.summary.loggedIn), 'Khách đăng nhập tài khoản cũ', 'không tính vào chuyển đổi')}
      </div>
      <div class="h2" style="margin:8px 0 0">Tỉ lệ chuyển đổi theo ngày khách vào lần đầu</div>${bars(cv.series, 'rate', { label: 'Tỉ lệ chuyển đổi mỗi ngày', fmtVal: fpct })}
      <details><summary class="small">Số liệu theo ngày</summary><div class="stat-table" role="table" aria-label="Chuyển đổi theo ngày">
        <div class="stat-row head" role="row"><span role="columnheader">Ngày</span><span role="columnheader">Khách</span><span role="columnheader">Đăng ký</span><span role="columnheader">Tỉ lệ</span></div>
        ${[...cv.series].reverse().filter((x) => x.guests).map((x) => `<div class="stat-row" role="row"><span role="cell">${dm(x.day)}</span><b role="cell">${fmt(x.guests)}</b><span role="cell">${fmt(x.registered)}</span><span role="cell">${fpct(x.rate)}</span></div>`).join('') || '<p class="small muted" style="margin:0">Chưa có dữ liệu.</p>'}
      </div></details>
      <p class="tiny muted" style="margin:0">Tính theo người: một người dùng nhiều trình duyệt (ví dụ Safari và app trên màn hình chính iPhone) chỉ tính một lần khi đã đăng nhập. Khách được tính vào ngày đầu tiên vào app; "đăng ký" là tạo tài khoản từ ngày đó trở đi, kể cả những ngày sau. Khách chưa đăng ký mà dùng nhiều trình duyệt có thể bị đếm nhiều lần.</p></section>` : '';
  const gt = raw.games?.tree;
  const treeBlock = gt ? `<section class="card col"><div class="h2" style="margin:0">Game Cây Tình Yêu</div>
      <div class="stat-grid">
        ${tile(fmt(gt.summary.openedToday), 'Mở game hôm nay (DAU)', `hôm qua ${fmt(gt.summary.openedYesterday)}`)}
        ${tile(fmt(gt.summary.actedToday), 'Thả tim hôm nay', `hôm qua ${fmt(gt.summary.actedYesterday)}`)}
        ${tile(fmt(gt.summary.wau), 'Mở game trong 7 ngày')}
        ${tile(fmt(gt.summary.mau), 'Mở game trong 30 ngày', `${fmt(gt.summary.players)} người đã từng chơi`)}
      </div>
      <div class="h2" style="margin:8px 0 0">Người mở game mỗi ngày</div>${bars(gt.series, 'opened', { label: 'Người mở game Cây Tình Yêu mỗi ngày' })}
      <div class="h2" style="margin:8px 0 0">Người thả tim mỗi ngày</div>${bars(gt.series, 'acted', { label: 'Người thả tim mỗi ngày' })}
      <details><summary class="small">Số liệu theo ngày</summary><div class="stat-table" role="table" aria-label="Cây Tình Yêu theo ngày">
        <div class="stat-row head" role="row"><span role="columnheader">Ngày</span><span role="columnheader">Mở game</span><span role="columnheader">Thả tim</span><span role="columnheader">Lượt mở</span></div>
        ${[...gt.series].reverse().filter((x) => x.opened || x.acted).map((x) => `<div class="stat-row" role="row"><span role="cell">${dm(x.day)}</span><b role="cell">${fmt(x.opened)}</b><span role="cell">${fmt(x.acted)}</span><span role="cell">${fmt(x.opens)}</span></div>`).join('') || '<p class="small muted" style="margin:0">Chưa có dữ liệu.</p>'}
      </div></details>
      <p class="tiny muted" style="margin:0">Tính theo người, ngày theo giờ Bangkok (GMT+7). "Mở game" = có vào trang Cây Tình Yêu trong ngày; "Thả tim" = có thả tim trong ngày. Ghi chính xác từ 5/12/2026; số liệu trước đó dựng lại từ dữ liệu cây nên chỉ là ước tính.</p></section>` : '';
  const dc = raw.dauCountries;
  const dcRows = dc ? dc.rows.filter((c) => c.range > 0) : [];
  const dcTop = 10;
  const dcRow = (c, i) => `<div class="stat-row cmp" role="row"><span role="cell">${i + 1}. ${esc(cname(c.code, c.name))}</span><b role="cell">${fpct(c.d7Pct)}</b><span role="cell">${fmt(c.today)}<span class="tiny muted"> · ${fpct(c.todayPct)}</span></span><span role="cell">${fpct(c.rangePct)}</span></div>`;
  const countryBlock = dc ? `<section class="card col"><div class="h2" style="margin:0">DAU theo nước</div>
      ${dcRows.length ? `<div class="stat-table" role="table" aria-label="Tỷ lệ người dùng hoạt động mỗi ngày theo nước">
        <div class="stat-row cmp head" role="row"><span role="columnheader">Nước</span><span role="columnheader">${dc.days7} ngày</span><span role="columnheader">Hôm nay</span><span role="columnheader">${days} ngày</span></div>
        ${dcRows.slice(0, dcTop).map(dcRow).join('')}
      </div>
      ${dcRows.length > dcTop ? `<details><summary class="small">Xem thêm ${dcRows.length - dcTop} nước</summary><div class="stat-table" role="table" aria-label="Các nước còn lại">${dcRows.slice(dcTop).map((c, i) => dcRow(c, i + dcTop)).join('')}</div></details>` : ''}` : '<p class="small muted">Chưa có dữ liệu.</p>'}
      <p class="tiny muted" style="margin:0">Chỉ tính người dùng đã đăng ký, theo nước chọn khi đăng ký; khách không có thông tin nước nên không tính. Tỷ lệ = phần trăm của tổng lượt "một người trong một ngày" trong khoảng đó (hôm nay: ${fmt(dc.totals.today)}, ${dc.days7} ngày: ${fmt(dc.totals.d7)}, ${days} ngày: ${fmt(dc.totals.range)}). Cột "Hôm nay" là số người và tỷ lệ. Ngày theo giờ Bangkok (GMT+7).</p></section>` : '';
  body.innerHTML = `${liveBlock}${signupBlock}${mapBlock(wm, jc)}${countryBlock}${convBlock}${treeBlock}${comparison}
    <div class="pillnav" role="group" aria-label="Xem số liệu của">${Object.entries(SEG_NAMES).map(([k, n]) => `<button data-seg="${k}" aria-pressed="${seg === k}">${n}</button>`).join('')}</div>
    <div class="pillnav" role="group" aria-label="Khoảng thời gian">${[7, 30, 90].map((n) => `<button data-sd="${n}" aria-pressed="${days === n}">${n} ngày</button>`).join('')}</div>
    <div class="stat-grid">
      ${tile(fmt(s.dauToday), `${who} hoạt động hôm nay (DAU)`, `${delta === 0 ? 'bằng' : delta > 0 ? `tăng ${delta}` : `giảm ${-delta}`} so với hôm qua${seg === 'users' ? ` · ${share}% tổng số tài khoản` : ''}`)}
      ${tile(fmt(s.dauAvg7), 'DAU trung bình 7 ngày')}
      ${tile(fmt(s.wau), 'Hoạt động trong 7 ngày (WAU)')}
      ${tile(fmt(s.mau), 'Hoạt động trong 30 ngày (MAU)', seg === 'users' ? `trên ${fmt(s.totalUsers)} tài khoản` : '')}
      ${tile(fmtDur(s.avgSecondsPerUserDay), 'Thời gian trên app, trung bình mỗi người mỗi ngày')}
      ${tile(fmtDur(s.totalSeconds), `Tổng thời gian trên app (${days} ngày)`)}
      ${tile(fpct(s.bounceToday), 'Tỉ lệ thoát hôm nay', `chỉ xem 1 trang · ${fpct(s.bounceRate)} trong ${days} ngày`)}
      ${tile(fpct(s.bounceLooseToday), 'Thoát hoặc không thao tác hôm nay', `1 trang hoặc không chạm, cuộn, gõ · ${fpct(s.bounceLooseRate)} trong ${days} ngày`)}
      ${tile(fmt(s.viewsToday), 'Lượt xem trang hôm nay', `${fmt(s.viewsTotal)} lượt trong ${days} ngày · ${String(s.avgViewsPerUserDay).replace('.', ',')} lượt/người/ngày`)}
    </div>
    <section class="card col"><div class="h2" style="margin:0">${esc(SEG_NAMES[seg])}: hoạt động mỗi ngày</div>${bars(r.series, 'dau', { label: 'Người dùng hoạt động mỗi ngày' })}</section>
    <section class="card col"><div class="h2" style="margin:0">Lượt xem trang mỗi ngày</div>${bars(r.series, 'views', { label: 'Lượt xem trang mỗi ngày' })}</section>
    <section class="card col"><div class="h2" style="margin:0">Tỉ lệ thoát mỗi ngày (chỉ xem 1 trang)</div>${bars(r.series, 'bounceRate', { label: 'Tỉ lệ thoát mỗi ngày', fmtVal: fpct })}
      <p class="tiny muted" style="margin:0">Tỉ lệ thoát = số người cả ngày chỉ xem 1 trang chia cho số người hoạt động trong ngày. "Thoát hoặc không thao tác" tính thêm người mở nhiều trang nhưng không chạm, cuộn hay gõ gì (có thể chỉ đọc). Khách đăng ký hoặc đăng nhập trong ngày được tính ở nhóm đăng ký.</p></section>
    <section class="card col"><div class="h2" style="margin:0">Thời gian trên app (trung bình mỗi người dùng hoạt động)</div>${bars(r.series, 'avgSeconds', { label: 'Thời gian trung bình mỗi người mỗi ngày', fmtVal: fmtDur })}</section>
    <section class="card col"><div class="row between wrap"><div class="h2" style="margin:0">Heatmap giờ cao điểm</div><div class="pillnav" role="group" aria-label="Chỉ số heatmap" style="margin:0"><button data-hm="users" aria-pressed="${hmMetric === 'users'}">Người dùng</button><button data-hm="views" aria-pressed="${hmMetric === 'views'}">Lượt xem</button></div></div>
      ${heatmap(r.heatmap[hmMetric], hmMetric === 'users' ? 'người hoạt động' : 'lượt xem')}
      <div class="small muted">${r.peak ? `Giờ cao điểm: <b>${WD_LONG[r.peak.weekday]}, ${String(r.peak.hour).padStart(2, '0')}:00 đến ${String(r.peak.hour + 1).padStart(2, '0')}:00</b> (trung bình ${String(r.peak.value).replace('.', ',')} người hoạt động).` : 'Chưa đủ dữ liệu để xác định giờ cao điểm.'} Giá trị là trung bình mỗi ngày trong khoảng đã chọn.</div></section>
    <section class="card col"><div class="h2" style="margin:0">Trang được xem nhiều nhất</div>
      <div class="stat-table" role="table" aria-label="Trang được xem nhiều nhất">
        <div class="stat-row head" role="row"><span role="columnheader">Trang</span><span role="columnheader">Lượt xem</span><span role="columnheader">Tỷ lệ</span><span role="columnheader">Thời gian</span></div>
        ${r.pages.map((p) => `<div class="stat-row" role="row"><span role="cell">${esc(PAGE_NAMES[p.page] || p.page)}</span><b role="cell">${fmt(p.views)}</b><span role="cell">${Math.round((p.views / totalViews) * 100)}%</span><span role="cell">${fmtDur(p.seconds)}</span></div>`).join('') || '<p class="small muted" style="margin:0">Chưa có dữ liệu.</p>'}
      </div></section>
    <section class="card col"><div class="h2" style="margin:0">Nhóm và chủ đề xem nhiều nhất</div>
      <div class="stat-table" role="table" aria-label="Nhóm và chủ đề xem nhiều nhất">
        <div class="stat-row head" role="row"><span role="columnheader">Nhóm</span><span role="columnheader">Lượt xem</span><span role="columnheader"></span><span role="columnheader">Thời gian</span></div>
        ${r.groups.map((g) => `<div class="stat-row" role="row"><span role="cell">${esc(g.name)}</span><b role="cell">${fmt(g.views)}</b><span role="cell"></span><span role="cell">${fmtDur(g.seconds)}</span></div>`).join('') || '<p class="small muted" style="margin:0">Chưa có dữ liệu.</p>'}
      </div></section>
    <details class="card col"><summary>Số liệu theo ngày</summary>
      <div class="stat-table" role="table" aria-label="Số liệu theo ngày">
        <div class="stat-row d5 head" role="row"><span role="columnheader">Ngày</span><span role="columnheader">DAU</span><span role="columnheader">Mới</span><span role="columnheader">TB/người</span><span role="columnheader">Thoát</span></div>
        ${[...r.series].reverse().map((x) => `<div class="stat-row d5" role="row"><span role="cell">${dm(x.day)}</span><b role="cell">${fmt(x.dau)}</b><span role="cell">${fmt(x.newUsers)}</span><span role="cell">${fmtDur(x.avgSeconds)}</span><span role="cell">${fpct(x.bounceRate)}</span></div>`).join('')}
      </div></details>
    <p class="tiny muted">Thống kê tính từ ${r.summary.trackedSince ? esc(r.summary.trackedSince) : 'khi bật tính năng'}, gồm cả khách và người dùng đã đăng ký. Thời gian chỉ tính khi bạn đang mở app và có thao tác, ngừng tính sau 3 phút không thao tác. Giờ theo múi giờ Việt Nam.</p>`;
  bindMap(body, wm, jc);
  $$('[data-seg]', body).forEach((b) => (b.onclick = () => { seg = b.dataset.seg; renderStats(body, days).catch(fail); }));
  $$('[data-sd]', body).forEach((b) => (b.onclick = () => renderStats(body, Number(b.dataset.sd)).catch(fail)));
  $$('[data-hm]', body).forEach((b) => (b.onclick = () => { hmMetric = b.dataset.hm; renderStats(body, days).catch(fail); }));
}
