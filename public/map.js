// Bản đồ JKR cho mọi người: KHÔNG hiện số người. Chỉ có màu tím từ nhạt đến đậm (5 mức), server cũng chỉ trả mức, không trả số.
import { esc, api, $, $$, shareLink } from './core.js';
import { t, getLang, LOCALE } from './i18n.js';

const SHADES = ['#EDE4FF', '#D0B8FF', '#A57BF2', '#7439D6', '#43189E']; // mức 1 (nhạt) -> 5 (đậm)
const LV_KEYS = ['map.lv1', 'map.lv2', 'map.lv3', 'map.lv4', 'map.lv5'];
const shade = (lv) => (lv ? SHADES[lv - 1] : '#FFFFFF');
let worldMap = null;
const loadWorld = () => (worldMap ||= fetch('/worldmap.json').then((r) => { if (!r.ok) throw new Error(t('map.err')); return r.json(); }).catch((e) => { worldMap = null; throw e; }));
const dotR = () => 3;

export async function renderMap(el, { guest = false } = {}) {
  el.innerHTML = '<div class="page"><div class="page-inner"><p class="muted">…</p></div></div>';
  const [m, d] = await Promise.all([loadWorld(), api('GET', guest ? '/public/map' : '/map')]);
  const dn = (() => { try { return new Intl.DisplayNames([LOCALE[getLang()] || 'vi-VN'], { type: 'region' }); } catch { return null; } })();
  const nameOf = (code) => { try { return dn?.of(code) || code; } catch { return code; } };
  const by = Object.fromEntries(d.countries.map((c) => [c.code, c.lv]));
  const label = (code) => (by[code] ? `${nameOf(code)} · ${t(LV_KEYS[by[code] - 1])}` : `${nameOf(code)} · ${t('map.none')}`);
  const vb = () => [0, 0, m.w, m.h].join(' ');
  const shapes = Object.entries(m.c).filter(([, v]) => v.d).map(([code, v]) => `<path d="${v.d}" data-c="${code}" fill="${shade(by[code])}"${d.mine === code ? ' class="mine"' : ''}><title>${esc(label(code))}</title></path>`).join('');
  const dots = Object.entries(m.c).filter(([c, v]) => v.s && by[c]).map(([code, v]) => `<circle cx="${v.x}" cy="${v.y}" r="${dotR()}" data-c="${code}" fill="${shade(by[code])}" class="jm-dot${d.mine === code ? ' mine' : ''}"><title>${esc(label(code))}</title></circle>`).join('');
  el.innerHTML = `<div class="page"><div class="page-inner">
    <div class="row between wrap" style="gap:8px"><h1 style="margin:0">${t('map.title')}</h1><button class="btn sm" id="jm-share">${t('map.share')}</button></div>
    <p class="small muted">${t('map.intro')}</p>
    <div class="jm-wrap"><div class="jm-zoom" role="group" aria-label="${t('map.zoom')}"><button class="btn sm" data-z="in" aria-label="${t('map.zoomIn')}">+</button><button class="btn sm" data-z="out" aria-label="${t('map.zoomOut')}">−</button><button class="btn sm" data-z="reset" aria-label="${t('map.zoomReset')}">⟲</button></div>
    <svg viewBox="${vb()}" class="jkr-map" role="img" aria-label="${t('map.alt', { n: d.countries.length })}">${shapes}${dots}</svg></div>
    <div class="small" id="jm-info" aria-live="polite">${d.mine ? t('map.yours', { c: esc(nameOf(d.mine)) }) : t('map.tap')}</div>
    <div class="jm-legend" aria-label="${t('map.legend')}"><span class="tiny muted">${t('map.few')}</span>${SHADES.map((c, i) => `<i style="background:${c}" title="${esc(t(LV_KEYS[i]))}"></i>`).join('')}<span class="tiny muted">${t('map.many')}</span></div>
    <p class="tiny muted">${t('map.note')}</p>
    ${guest ? `<section class="card col" style="gap:10px"><span>${t('map.join')}</span><a class="btn primary" id="jm-signup" href="#/register">${t('map.signup')}</a></section>` : ''}</div></div>`;
  $('#jm-share', el).onclick = () => shareLink(`${location.origin}/map`, t('map.title'), 'map.copied', t('map.shareText'));
  if (guest) $('#jm-signup', el).onclick = () => { try { sessionStorage.setItem('jkr_next', '#/map'); } catch { /* bỏ qua */ } };
  const svg = $('.jkr-map', el);
  // Zoom/kéo: đổi viewBox. Lăn chuột, chụm 2 ngón, kéo để di chuyển, hoặc dùng nút + − ⟲
  const MAXZ = 8;
  let v = { x: 0, y: 0, w: m.w, h: m.h }, moved = false;
  const apply = () => {
    v.w = Math.min(m.w, Math.max(m.w / MAXZ, v.w)); v.h = v.w * (m.h / m.w);
    v.x = Math.min(m.w - v.w, Math.max(0, v.x)); v.y = Math.min(m.h - v.h, Math.max(0, v.y));
    svg.setAttribute('viewBox', `${v.x} ${v.y} ${v.w} ${v.h}`);
    const k = v.w / m.w;
    for (const c of $$('.jm-dot', svg)) c.setAttribute('r', dotR() * Math.max(0.35, Math.sqrt(k)));
    svg.classList.toggle('zoomed', k < 0.999);
  };
  const toSvg = (cx, cy) => { const r = svg.getBoundingClientRect(); return [v.x + ((cx - r.left) / r.width) * v.w, v.y + ((cy - r.top) / r.height) * v.h]; };
  const zoomAt = (f, px, py) => { // px, py: toạ độ bản đồ giữ nguyên vị trí trên màn hình
    const nw = Math.min(m.w, Math.max(m.w / MAXZ, v.w / f)), g = nw / v.w;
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
      if (v.w >= m.w) return;
      moved = true; svg.setPointerCapture?.(e.pointerId);
      const r = svg.getBoundingClientRect(); v.x -= (dx / r.width) * v.w; v.y -= (dy / r.height) * v.h; apply();
    }
  });
  const up = (e) => { ptrs.delete(e.pointerId); lastDist = 0; };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  $$('[data-z]', el).forEach((b) => (b.onclick = () => {
    const z = b.dataset.z;
    if (z === 'reset') { v = { x: 0, y: 0, w: m.w, h: m.h }; apply(); return; }
    zoomAt(z === 'in' ? 1.6 : 1 / 1.6, v.x + v.w / 2, v.y + v.h / 2);
  }));
  svg.onclick = (e) => {
    if (moved) { moved = false; return; } // vừa kéo/chụm thì không tính là chạm chọn nước
    const code = e.target.closest('[data-c]')?.dataset.c;
    if (!code) return;
    for (const x of $$('.on', svg)) x.classList.remove('on');
    for (const x of $$(`[data-c="${code}"]`, svg)) x.classList.add('on');
    $('#jm-info', el).innerHTML = `<b>${esc(nameOf(code))}</b>: ${by[code] ? t(LV_KEYS[by[code] - 1]) : t('map.none')}`;
  };
}
