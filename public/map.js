// Bản đồ JKR cho mọi người: KHÔNG hiện số người. Chỉ có màu tím từ nhạt đến đậm (5 mức), server cũng chỉ trả mức, không trả số.
import { esc, api, $, $$, shareLink } from './core.js';
import { t, getLang, LOCALE } from './i18n.js';

const SHADES = ['#EDE4FF', '#D0B8FF', '#A57BF2', '#7439D6', '#43189E']; // mức 1 (nhạt) -> 5 (đậm)
const LV_KEYS = ['map.lv1', 'map.lv2', 'map.lv3', 'map.lv4', 'map.lv5'];
const shade = (lv) => (lv ? SHADES[lv - 1] : '#FFFFFF');
let worldMap = null;
// tải hình bản đồ: tối đa 20 giây (mạng chậm thì báo lỗi và cho thử lại, không đứng mãi ở màn hình chờ)
const loadWorld = () => (worldMap ||= fetch('/worldmap.json', { signal: AbortSignal.timeout?.(20_000) }).then((r) => { if (!r.ok) throw new Error(t('map.err')); return r.json(); }).catch(() => { worldMap = null; throw new Error(t('map.err')); }));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(t('map.err'))), ms))]);
const dotR = () => 3;

export async function renderMap(el, { guest = false } = {}) {
  el.innerHTML = `<div class="page"><div class="page-inner"><h1>${t('map.title')}</h1><p class="muted" role="status">${t('map.loading')}</p></div></div>`;
  let m, d;
  try {
    [m, d] = await withTimeout(Promise.all([loadWorld(), api('GET', guest ? '/public/map' : '/map')]), 25_000);
  } catch {
    el.innerHTML = `<div class="page"><div class="page-inner"><h1>${t('map.title')}</h1><p class="muted" role="alert">${t('map.err')}</p><button class="btn primary" id="jm-retry">${t('map.retry')}</button></div></div>`;
    $('#jm-retry', el).onclick = () => renderMap(el, { guest });
    return;
  }
  const dn = (() => { try { return new Intl.DisplayNames([LOCALE[getLang()] || 'vi-VN'], { type: 'region' }); } catch { return null; } })();
  const nameOf = (code) => { try { return dn?.of(code) || code; } catch { return code; } };
  // ngưỡng dưới của từng màu (vd. 1+, 4+, 12+...): server chỉ gửi 5 con số này, không có số người của nước nào
  const mins = Array.isArray(d.mins) && d.mins.length === 5 ? d.mins : null;
  const fmt = (n) => { try { return Number(n).toLocaleString(LOCALE[getLang()] || 'vi-VN'); } catch { return String(n); } };
  const by = Object.fromEntries(d.countries.map((c) => [c.code, c.lv]));
  const label = (code) => (by[code] ? `${nameOf(code)} · ${t(LV_KEYS[by[code] - 1])}` : `${nameOf(code)} · ${t('map.none')}`);
  // chừa lề quanh bản đồ: hình các nước chạm sát mép file (kinh độ ±180°, vĩ độ 84°B) nên không có lề sẽ trông như bị cắt
  const PX = 22, PY = 16, BX = -PX, BY = -PY, BW = m.w + 2 * PX, BH = m.h + 2 * PY;
  const vb = () => [BX, BY, BW, BH].join(' ');
  const shapes = Object.entries(m.c).filter(([, v]) => v.d).map(([code, v]) => `<path d="${v.d}" data-c="${code}" fill="${shade(by[code])}"${d.mine === code ? ' class="mine"' : ''}><title>${esc(label(code))}</title></path>`).join('');
  const dots = Object.entries(m.c).filter(([c, v]) => v.s && by[c]).map(([code, v]) => `<circle cx="${v.x}" cy="${v.y}" r="${dotR()}" data-c="${code}" fill="${shade(by[code])}" class="jm-dot${d.mine === code ? ' mine' : ''}"><title>${esc(label(code))}</title></circle>`).join('');
  el.innerHTML = `<div class="page"><div class="page-inner">
    <div class="row between wrap" style="gap:8px"><h1 style="margin:0">${t('map.title')}</h1><span class="row" style="gap:6px"><button class="btn sm" id="jm-full">${t('map.landscape')}</button><button class="btn sm" id="jm-share">${t('map.share')}</button></span></div>
    <p class="small muted">${t('map.intro')}</p>
    <div class="jm-wrap"><svg viewBox="${vb()}" class="jkr-map" role="img" aria-label="${t('map.alt', { n: d.countries.length })}">${shapes}${dots}</svg>
    <div class="jm-zoom" role="group" aria-label="${t('map.zoom')}"><button class="btn sm" data-z="in" aria-label="${t('map.zoomIn')}">+</button><button class="btn sm" data-z="out" aria-label="${t('map.zoomOut')}">−</button><button class="btn sm" data-z="reset" aria-label="${t('map.zoomReset')}">⟲</button></div></div>
    <div class="small" id="jm-info" aria-live="polite">${d.mine ? t('map.yours', { c: esc(nameOf(d.mine)) }) : t('map.tap')}</div>
    <div class="jm-legend" aria-label="${t('map.legend')}"><span class="tiny muted">${t('map.few')}</span>${SHADES.map((c, i) => `<span class="jm-key"><i style="background:${c}" title="${esc(t(LV_KEYS[i]))}"></i>${mins ? `<span class="tiny muted">${esc(fmt(mins[i]))}+</span>` : ''}</span>`).join('')}<span class="tiny muted">${t('map.many')}</span></div>
    <p class="tiny muted">${t('map.note')}</p>
    ${guest ? `<section class="card col" style="gap:10px"><span>${t('map.join')}</span><a class="btn primary" id="jm-signup" href="#/register">${t('map.signup')}</a></section>` : ''}</div></div>`;
  $('#jm-share', el).onclick = () => shareLink(`${location.origin}/map`, t('map.title'), 'map.copied', t('map.shareText'));
  if (guest) $('#jm-signup', el).onclick = () => { try { sessionStorage.setItem('jkr_next', '#/map'); } catch { /* bỏ qua */ } };
  const svg = $('.jkr-map', el);
  // Zoom/kéo: đổi viewBox. Lăn chuột, chụm 2 ngón, kéo để di chuyển, hoặc dùng nút + − ⟲
  const MAXZ = 8;
  let v = { x: BX, y: BY, w: BW, h: BH }, moved = false, full = false;
  // Xem ngang: bản đồ phủ cả màn hình. Điện thoại đang dựng đứng thì xoay bản đồ 90° (iPhone không cho khoá màn hình ngang);
  // máy hỗ trợ (Android) thì vào toàn màn hình và khoá hướng ngang thật.
  const rotated = () => full && matchMedia('(orientation: portrait)').matches;
  const apply = () => {
    v.w = Math.min(BW, Math.max(BW / MAXZ, v.w)); v.h = v.w * (BH / BW);
    v.x = Math.min(BX + BW - v.w, Math.max(BX, v.x)); v.y = Math.min(BY + BH - v.h, Math.max(BY, v.y));
    svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
    const k = v.w / BW;
    for (const c of $$('.jm-dot', svg)) c.setAttribute('r', dotR() * Math.max(0.35, Math.sqrt(k)));
    svg.classList.toggle('zoomed', k < 0.999);
  };
  // vị trí ngón tay/chuột trên bản đồ, tính theo tỉ lệ 0-1 (đã tính cả khi bản đồ bị xoay 90°)
  const frac = (cx, cy) => { const r = svg.getBoundingClientRect(); return rotated() ? [(cy - r.top) / r.height, (r.right - cx) / r.width] : [(cx - r.left) / r.width, (cy - r.top) / r.height]; };
  const toSvg = (cx, cy) => { const [fx, fy] = frac(cx, cy); return [v.x + fx * v.w, v.y + fy * v.h]; };
  const zoomAt = (f, px, py) => { // px, py: toạ độ bản đồ giữ nguyên vị trí trên màn hình
    const nw = Math.min(BW, Math.max(BW / MAXZ, v.w / f)), g = nw / v.w;
    v.x = px - (px - v.x) * g; v.y = py - (py - v.y) * g; v.w = nw; apply();
  };
  svg.addEventListener('wheel', (e) => { e.preventDefault(); const [px, py] = toSvg(e.clientX, e.clientY); zoomAt(e.deltaY < 0 ? 1.25 : 0.8, px, py); }, { passive: false });
  const ptrs = new Map(); let lastDist = 0;
  svg.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, [e.clientX, e.clientY]); moved = false; lastDist = 0; });
  svg.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    const pts = [...ptrs.values()];
    if (pts.length === 2) {
      const dist = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      if (lastDist) { const [px, py] = toSvg((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2); zoomAt(dist / lastDist, px, py); }
      lastDist = dist; moved = true;
    } else if (pts.length === 1) {
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (v.w >= BW) return;
      moved = true; svg.setPointerCapture?.(e.pointerId);
      const [ax, ay] = frac(prev[0], prev[1]), [bx, by2] = frac(e.clientX, e.clientY);
      v.x -= (bx - ax) * v.w; v.y -= (by2 - ay) * v.h; apply();
    }
  });
  const up = (e) => { ptrs.delete(e.pointerId); lastDist = 0; };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  $$('[data-z]', el).forEach((b) => (b.onclick = () => {
    const z = b.dataset.z;
    if (z === 'reset') { v = { x: BX, y: BY, w: BW, h: BH }; apply(); return; }
    zoomAt(z === 'in' ? 1.6 : 1 / 1.6, v.x + v.w / 2, v.y + v.h / 2);
  }));
  const wrap = $('.jm-wrap', el), info = $('#jm-info', el);
  let ov = null, home = null;
  const fit = () => { // bản đồ vừa khít màn hình, giữ đúng tỉ lệ
    const rot = rotated(), W = (rot ? innerHeight : innerWidth) - 16, H = (rot ? innerWidth : innerHeight) - 110; // chừa chỗ nút phóng to và dòng tên nước
    const s = Math.min(W / BW, H / BH);
    svg.style.width = `${Math.floor(BW * s)}px`; svg.style.height = `${Math.floor(BH * s)}px`;
  };
  const onKey = (e) => { if (e.key === 'Escape') closeFull(); };
  const onFs = () => { if (full && !document.fullscreenElement && ov?.dataset.fs) closeFull(); };
  function closeFull() {
    if (!full) return;
    full = false;
    home.replaceWith(wrap); wrap.after(info);
    svg.style.width = ''; svg.style.height = '';
    ov.remove(); ov = null;
    document.body.style.overflow = '';
    removeEventListener('resize', fit); removeEventListener('orientationchange', fit); removeEventListener('keydown', onKey); removeEventListener('hashchange', closeFull);
    document.removeEventListener('fullscreenchange', onFs);
    try { screen.orientation?.unlock?.(); } catch { /* bỏ qua */ }
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    $('#jm-full', el)?.focus();
  }
  $('#jm-full', el).onclick = async () => {
    full = true;
    home = document.createComment('jm'); wrap.before(home);
    ov = document.createElement('div');
    ov.className = 'jm-full'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', t('map.title'));
    ov.innerHTML = `<div class="jm-stage"><button class="btn sm jm-close">✕ ${t('map.close')}</button></div>`;
    const stage = $('.jm-stage', ov);
    stage.append(wrap, info);
    document.body.append(ov);
    document.body.style.overflow = 'hidden';
    $('.jm-close', ov).onclick = closeFull;
    addEventListener('resize', fit); addEventListener('orientationchange', fit); addEventListener('keydown', onKey); addEventListener('hashchange', closeFull);
    document.addEventListener('fullscreenchange', onFs);
    fit(); apply();
    $('.jm-close', ov).focus();
    try { // Android: toàn màn hình + khoá ngang thật (iPhone không hỗ trợ: dùng bản xoay 90° ở trên)
      if (document.documentElement.requestFullscreen && screen.orientation?.lock) {
        await document.documentElement.requestFullscreen();
        ov.dataset.fs = '1';
        await screen.orientation.lock('landscape');
      }
    } catch { /* bỏ qua */ }
    setTimeout(fit, 300);
  };
  svg.onclick = (e) => {
    if (moved) { moved = false; return; } // vừa kéo/chụm thì không tính là chạm chọn nước
    const code = e.target.closest('[data-c]')?.dataset.c;
    if (!code) return;
    for (const x of $$('.on', svg)) x.classList.remove('on');
    for (const x of $$(`[data-c="${code}"]`, svg)) x.classList.add('on');
    $('#jm-info', el).innerHTML = `<b>${esc(nameOf(code))}</b>: ${by[code] ? `${t(LV_KEYS[by[code] - 1])}${mins ? ` (${esc(fmt(mins[by[code] - 1]))}+ JKR)` : ''}` : t('map.none')}`;
  };
}
