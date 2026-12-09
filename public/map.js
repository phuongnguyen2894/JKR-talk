// Bản đồ JKR cho mọi người: KHÔNG hiện số người. Chỉ có màu tím từ nhạt đến đậm (5 mức), server cũng chỉ trả mức, không trả số.
import { esc, api, $, $$ } from './core.js';
import { t, getLang, LOCALE } from './i18n.js';

const SHADES = ['#EDE4FF', '#D0B8FF', '#A57BF2', '#7439D6', '#43189E']; // mức 1 (nhạt) -> 5 (đậm)
const LV_KEYS = ['map.lv1', 'map.lv2', 'map.lv3', 'map.lv4', 'map.lv5'];
const shade = (lv) => (lv ? SHADES[lv - 1] : '#FFFFFF');
let worldMap = null;
const loadWorld = () => (worldMap ||= fetch('/worldmap.json').then((r) => { if (!r.ok) throw new Error(t('map.err')); return r.json(); }).catch((e) => { worldMap = null; throw e; }));
const dotR = () => 3;

export async function renderMap(el) {
  el.innerHTML = '<div class="page"><div class="page-inner"><p class="muted">…</p></div></div>';
  const [m, d] = await Promise.all([loadWorld(), api('GET', '/map')]);
  const dn = (() => { try { return new Intl.DisplayNames([LOCALE[getLang()] || 'vi-VN'], { type: 'region' }); } catch { return null; } })();
  const nameOf = (code) => { try { return dn?.of(code) || code; } catch { return code; } };
  const by = Object.fromEntries(d.countries.map((c) => [c.code, c.lv]));
  const label = (code) => (by[code] ? `${nameOf(code)} · ${t(LV_KEYS[by[code] - 1])}` : `${nameOf(code)} · ${t('map.none')}`);
  const vb = () => [0, 0, m.w, m.h].join(' ');
  const shapes = Object.entries(m.c).filter(([, v]) => v.d).map(([code, v]) => `<path d="${v.d}" data-c="${code}" fill="${shade(by[code])}"${d.mine === code ? ' class="mine"' : ''}><title>${esc(label(code))}</title></path>`).join('');
  const dots = Object.entries(m.c).filter(([c, v]) => v.s && by[c]).map(([code, v]) => `<circle cx="${v.x}" cy="${v.y}" r="${dotR()}" data-c="${code}" fill="${shade(by[code])}" class="jm-dot${d.mine === code ? ' mine' : ''}"><title>${esc(label(code))}</title></circle>`).join('');
  el.innerHTML = `<div class="page"><div class="page-inner">
    <h1>${t('map.title')}</h1>
    <p class="small muted">${t('map.intro')}</p>
    <svg viewBox="${vb()}" class="jkr-map" role="img" aria-label="${t('map.alt', { n: d.countries.length })}">${shapes}${dots}</svg>
    <div class="small" id="jm-info" aria-live="polite">${d.mine ? t('map.yours', { c: esc(nameOf(d.mine)) }) : t('map.tap')}</div>
    <div class="jm-legend" aria-label="${t('map.legend')}"><span class="tiny muted">${t('map.few')}</span>${SHADES.map((c, i) => `<i style="background:${c}" title="${esc(t(LV_KEYS[i]))}"></i>`).join('')}<span class="tiny muted">${t('map.many')}</span></div>
    <p class="tiny muted">${t('map.note')}</p></div></div>`;
  const svg = $('.jkr-map', el);
  svg.onclick = (e) => {
    const code = e.target.closest('[data-c]')?.dataset.c;
    if (!code) return;
    for (const x of $$('.on', svg)) x.classList.remove('on');
    for (const x of $$(`[data-c="${code}"]`, svg)) x.classList.add('on');
    $('#jm-info', el).innerHTML = `<b>${esc(nameOf(code))}</b>: ${by[code] ? t(LV_KEYS[by[code] - 1]) : t('map.none')}`;
  };
}
