// Game "Cây Tình Yêu LingOrm": cây riêng của mỗi người, nuôi bằng nút Thả tim (mỗi ngày 1 lần).
// Hình là ảnh tĩnh 512×512 theo giai đoạn (cây mọc trên ô đất, không chậu); khi thả tim cây lắc nhẹ quanh gốc (256,440)
// và có vài trái tim bay lên; hôm cây lớn thì hình cũ mờ dần sang hình mới. Tất cả làm bằng CSS.
import { $, $$, esc, api, toast, fail, S, openModal, closeModal } from './core.js';
import { t, fmtNum } from './i18n.js';
import { renderAlbum, openCardPopup } from './cards.js';
import { baseCanvas, loadImg, openShareImage, roundRect, wrapText, font, W } from './sharecard.js';

const img = (id) => `/tree/tree_${id}.webp`;
// Cây tách lớp (sau → trước): đất cỏ, thân rễ, tán lá (chỉ lớp này đung đưa), cánh hoa/lấp lánh.
// py = dòng giữa chỗ nối tán–thân (ảnh 512): tán nghiêng (skew) quanh dòng này nên chỗ nối gần như đứng yên, chỉ ngọn đung đưa.
const LAYERS = {
  seed: [370], sprout: [335], sapling: [330], young: [320], bloom: [320], mature: [315, 1], grand: [310, 1], ancient: [305, 1],
};
function treeLayers(id) {
  const [py, accents] = LAYERS[id] || [440];
  return ['ground', 'trunk', 'canopy', ...(accents ? ['accents'] : [])].map((n) => `<img class="lt-${n}" src="/tree/tree_${id}_${n}.webp" alt=""${n === 'canopy' ? ` style="transform-origin:50% ${((py / 512) * 100).toFixed(3)}%"` : ''}>`).join('');
}
// icon tim tím (vẽ bằng SVG cho sắc nét ở mọi cỡ); done = có dấu tích
let hid = 0;
function heartSvg(size, done = false) {
  const g = `lth${++hid}`;
  return `<svg class="lt-hicon" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <defs><linearGradient id="${g}" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#D2AEF7"/><stop offset="1" stop-color="#9152E0"/></linearGradient></defs>
    <path d="M16 28.2C15.3 27.8 3 20.4 3 11.5 3 7.3 6.1 4.4 9.8 4.4c2.6 0 4.8 1.4 6.2 3.6 1.4-2.2 3.6-3.6 6.2-3.6 3.7 0 6.8 2.9 6.8 7.1 0 8.9-12.3 16.3-13 16.7z" fill="url(#${g})" stroke="#4A2340" stroke-width="2" stroke-linejoin="round"/>
    <ellipse cx="9.6" cy="9.6" rx="2.6" ry="1.7" transform="rotate(-35 9.6 9.6)" fill="#fff" opacity="0.8"/>
    ${done ? '<circle cx="24.5" cy="24.5" r="6" fill="#fff" stroke="#4A2340" stroke-width="1.6"/><path d="M21.7 24.6l2 2 3.6-4" fill="none" stroke="#7C3AED" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' : ''}
  </svg>`;
}
const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
const stageName = (id) => t(`lt.st.${id}`);
let T = null, busy = false;

// grew: vừa lớn từ giai đoạn trước, cho hình cũ mờ dần
function sceneHtml(tr, grew) {
  const old = grew && tr.stage > 0 && !reduced() ? `<img class="lt-old" src="${img(tr.stages[tr.stage - 1])}" alt="">` : '';
  return `<div class="lt-scene" role="img" aria-label="${esc(t('lt.sceneAria', { s: stageName(tr.stageId) }))}">
    <div class="lt-art lt-tree" id="lt-tree">${treeLayers(tr.stageId)}${old}</div>
    <div class="lt-fx" id="lt-fx" aria-hidden="true"></div>
  </div>`;
}

function infoHtml(tr) {
  const last = tr.next == null;
  const from = tr.thresholds[tr.stage], span = last ? 1 : tr.next - from;
  const done = last ? 1 : Math.min(1, (tr.hearts - from) / span);
  const nextName = last ? '' : stageName(tr.stages[tr.stage + 1]);
  return `<div class="col" style="gap:6px">
      <div class="row between wrap"><b class="lt-stage">${esc(stageName(tr.stageId))}</b><span class="small muted">${t('lt.stageN', { n: tr.stage + 1, of: tr.stages.length })}</span></div>
      <span class="lt-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${span}" aria-valuenow="${last ? span : Math.min(span, tr.hearts - from)}" aria-label="${esc(t('lt.progress'))}"><i style="width:${Math.round(done * 100)}%"></i></span>
      <span class="small muted">${last ? t('lt.maxed') : tr.growsTomorrow ? t('lt.tomorrow', { s: esc(nextName) }) : t('lt.toNext', { n: tr.toNext, s: esc(nextName) })}</span>
    </div>
    <button type="button" class="btn primary lt-heart" id="lt-heart" ${tr.canHeart ? '' : 'disabled aria-disabled="true"'}>
      ${heartSvg(26, !tr.canHeart)} ${tr.canHeart ? t('lt.heart') : t('lt.hearted')}</button>
    ${tr.canHeart ? '' : `<p class="small muted" style="margin:0;text-align:center">${t('lt.comeBack')}</p>`}
    <div class="stat-grid">
      <div class="stat-tile"><b>${fmtNum(tr.hearts)}</b><span class="small">${t('lt.total')}</span></div>
      <div class="stat-tile"><b>${fmtNum(tr.streak)}</b><span class="small">${t('lt.streak')}</span><span class="tiny muted">${t('lt.best', { n: fmtNum(tr.bestStreak) })}</span></div>
    </div>
    ${tr.nextReward ? `<p class="small muted" style="margin:0">${t('cd.nextReward', { d: tr.nextReward.days, n: tr.nextReward.left })}</p>` : ''}
    <button type="button" class="btn" id="lt-share">${t('lt.share')}</button>`;
}

function stagesHtml(tr) {
  return `<section class="card col"><div class="h2" style="margin:0">${t('lt.journey')}</div>
    <ol class="lt-steps">${tr.stages.map((id, i) => `<li class="${i < tr.stage ? 'done' : i === tr.stage ? 'cur' : 'todo'}" ${i === tr.stage ? 'aria-current="step"' : ''}>
      <span class="lt-thumb"><img class="lt-art" src="${img(id)}" alt="" loading="lazy"></span>
      <span class="small"><b>${esc(stageName(id))}</b></span>
      <span class="tiny muted">${i === 0 ? t('lt.start') : t('lt.needN', { n: tr.thresholds[i] })}</span></li>`).join('')}</ol>
    <p class="tiny muted" style="margin:0">${t('lt.rule')}</p></section>`;
}

const tabsHtml = (tab) => `<div class="lt-tabs" role="tablist" aria-label="${esc(t('lt.title'))}">
    <a role="tab" href="#/tree" aria-selected="${tab === 'tree'}">${t('cd.tabTree')}</a>
    <a role="tab" href="#/tree/album" aria-selected="${tab === 'album'}">${t('cd.tabAlbum')}</a></div>`;
const headHtml = () => `<div class="row between wrap"><h1 style="margin:0">${t('lt.title')}</h1>
      <a class="btn sm" href="#/games">${t('lt.back')}</a></div>`;
function draw(view, grew = false) {
  view.innerHTML = `<div class="page"><div class="page-inner">
    ${headHtml()}
    ${tabsHtml('tree')}
    <section class="card col lt-card">${sceneHtml(T, grew)}<div id="lt-info" class="col" style="gap:12px">${infoHtml(T)}</div></section>
    ${stagesHtml(T)}
    <label class="card row lt-auto"><input type="checkbox" id="lt-auto" ${popOff() ? '' : 'checked'}><span class="small">${t('lt.autoPop')}</span></label>
    ${S.me?.role === 'admin' ? toolsHtml(T) : ''}
  </div></div>`;
  $('#lt-auto', view).onchange = (e) => setPopOff(!e.target.checked);
  $('#lt-heart', view).onclick = () => giveHeart(view);
  $('#lt-share', view).onclick = () => shareTree(T);
  if (grew) $('#lt-share', view).classList.add('primary'); // cây vừa lớn: làm nổi nút Khoe cây
  $$('[data-lt-test]', view).forEach((b) => (b.onclick = () => runTest(view, b.dataset.ltTest, b.dataset.stage)));
}

// Công cụ thử cho Admin: sang ngày mai, nhảy tới giai đoạn, đặt lại
function toolsHtml(tr) {
  return `<section class="card col lt-tools" aria-labelledby="lt-tools-h"><div class="h2" id="lt-tools-h" style="margin:0">${t('lt.tools')}</div>
    <p class="tiny muted" style="margin:0">${t('lt.toolsNote', { h: fmtNum(tr.hearts), d: esc(tr.lastDay || '—') })}</p>
    <div class="row wrap" style="gap:8px"><button type="button" class="btn sm" data-lt-test="nextDay">${t('lt.nextDay')}</button>
      <button type="button" class="btn sm" data-lt-test="popup">${t('lt.tryPop')}</button>
      <button type="button" class="btn sm" data-lt-test="popGift">Popup quà tặng</button>
      <button type="button" class="btn sm" data-lt-test="popStage">Popup thẻ khi cây lớn</button>
      <button type="button" class="btn sm" data-lt-test="popStreak">Popup thẻ theo streak</button>
      <button type="button" class="btn sm danger" data-lt-test="reset">${t('lt.reset')}</button></div>
    <div class="small">${t('lt.jump')}</div>
    <div class="row wrap" style="gap:6px">${tr.stages.map((id, i) => `<button type="button" class="btn sm" data-lt-test="stage" data-stage="${i}" ${i === tr.stage ? 'aria-pressed="true"' : ''}>${esc(stageName(id))}</button>`).join('')}</div>
  </section>`;
}
async function runTest(view, action, stage) {
  if (action === 'popup') return openTreePopup(T, false);
  if (action.startsWith('pop')) return previewCardPopup(action);
  if (busy) return;
  busy = true;
  try {
    const r = await api('POST', '/tree/test', { action, stage: Number(stage) });
    T = r.tree;
    draw(view, T.grew);
    if (r.newCards?.length) setTimeout(() => openCardPopup(r.newCards), 400);
    if (T.grew) toast(t('lt.grew', { s: stageName(T.stageId) }), 6000);
    else toast(t('lt.testDone'));
  } catch (e) { fail(e); } finally { busy = false; }
}

// Xem thử popup nhận thẻ bằng ảnh trong kho (không ghi gì vào dữ liệu): quà tặng, cây lớn (3 thẻ), streak 7 ngày (SSS)
async function previewCardPopup(kind) {
  try {
    const pool = (await api('GET', '/admin/cards')).cards.filter((c) => c.active);
    if (!pool.length) return toast('Kho thẻ chưa có ảnh: thêm ảnh ở tab Album thẻ trước');
    const by = (r) => pool.find((c) => c.rarity === r) || pool[0];
    const me = { id: S.me.id, displayName: S.me.displayName, avatarColor: S.me.avatarColor, avatarUrl: S.me.avatarUrl };
    const ev = (card, extra) => ({ id: 0, card, qty: 2, thanked: false, message: '', from: null, ...extra });
    const events = kind === 'popGift' ? [ev(by('SS'), { source: 'gift', from: me, message: 'Tặng bạn thẻ này nè, chúc ngày vui 💜' })]
      : kind === 'popStage' ? ['A', 'S', 'SSS'].map((r) => ev(by(r), { source: 'stage', stageId: 'ancient', value: 7 }))
      : [ev(by('SSS'), { source: 'streak', value: 7 })];
    openCardPopup(events, { preview: true });
  } catch (e) { fail(e); }
}

// rung nhẹ quanh gốc cây và vài trái tim bay lên từ tán
// root: vùng chứa cây vừa được thả tim (trang cây hoặc popup), vì popup có thể mở ngay trên trang cây
function celebrate(root = document) {
  if (reduced()) return;
  const fx = $('.lt-fx', root);
  // từ mầm trở lên: chỉ tán lá đung đưa (thân, rễ, đất đứng yên); hạt chưa có lá thì cả cụm hạt nảy nhẹ (không tách lớp nên không lộ chỗ nối)
  const el = T?.stageId === 'seed' ? $('.lt-tree', root) : $('.lt-tree .lt-canopy', root);
  const cls = T?.stageId === 'seed' ? 'pulse' : 'sway';
  if (el) { el.classList.remove('sway', 'pulse'); void el.offsetWidth; el.classList.add(cls); }
  if (fx) {
    for (let i = 0; i < 6; i++) {
      const h = document.createElement('span');
      h.className = 'lt-float';
      h.innerHTML = heartSvg(i % 2 ? 20 : 26);
      h.style.left = `${32 + Math.random() * 36}%`;
      h.style.animationDelay = `${i * 90}ms`;
      fx.appendChild(h);
      setTimeout(() => h.remove(), 1800 + i * 90);
    }
  }
}

async function giveHeart(view) {
  if (busy || !T.canHeart) return;
  busy = true;
  try {
    const r = await api('POST', '/tree/heart');
    T = r.tree;
    celebrate(view);
    // hình cây không đổi trong ngày: đủ tim thì mai cây mới lớn; đạt mốc streak thì mở popup nhận thẻ
    setTimeout(() => {
      $('#lt-info', view).innerHTML = infoHtml(T);
      $('#lt-heart', view).onclick = () => giveHeart(view);
      $('#lt-share', view).onclick = () => shareTree(T);
      if (r.newCards?.length) openCardPopup(r.newCards);
      else toast(T.growsTomorrow ? t('lt.tomorrowToast') : t('lt.thanks'), T.growsTomorrow ? 6000 : 3000);
    }, reduced() ? 0 : 900);
  } catch (e) { fail(e); } finally { busy = false; }
}

// Khoe cây: ảnh cây hiện tại, giai đoạn, số tim và chuỗi ngày, kèm link app
let sharing = false;
async function shareTree(tr) {
  if (sharing) return;
  sharing = true;
  try {
    const { c, x } = await baseCanvas(t('lt.title'));
    x.fillStyle = '#fff'; x.font = font(76, 800);
    wrapText(x, stageName(tr.stageId), 80, 215, W - 160, 84, 1);
    // ô sáng chứa hình cây
    x.fillStyle = 'rgba(255,255,255,.94)'; roundRect(x, 80, 260, W - 160, 730, 40); x.fill();
    const im = await loadImg(img(tr.stageId));
    x.drawImage(im, (W - 700) / 2, 275, 700, 700);
    x.fillStyle = '#fff'; x.font = font(46, 700);
    wrapText(x, t('lt.shareLine', { n: fmtNum(tr.hearts), s: fmtNum(tr.streak) }), W / 2, 1070, W - 160, 52, 1, 'center');
    x.fillStyle = 'rgba(255,255,255,.88)'; x.font = font(34, 500);
    wrapText(x, t('lt.shareBy', { u: S.me?.displayName || '' }), W / 2, 1130, W - 160, 42, 1, 'center');
    await openShareImage({ canvas: c, text: t('lt.shareText', { s: stageName(tr.stageId) }), url: location.origin, filename: 'cay-tinh-yeu-lingorm.png' });
  } catch (e) { fail(e); } finally { sharing = false; }
}

export async function renderTree(view) {
  if (location.hash.startsWith('#/tree/album')) {
    view.innerHTML = `<div class="page"><div class="page-inner">${headHtml()}${tabsHtml('album')}
      <div id="cd-album" class="col" style="gap:12px"></div><div id="cd-pool"></div></div></div>`;
    return renderAlbum(view);
  }
  const r = await api('GET', '/tree');
  T = r.tree;
  draw(view, T.grew);
  if (r.newCards?.length) openCardPopup(r.newCards); // thẻ mới (cây vừa lớn...)
  else if (T.grew) toast(t('lt.grew', { s: stageName(T.stageId) }), 6000); // cây đã lớn từ lần xem trước
}

// ---- Popup cây khi mở app lần đầu mỗi ngày ----------------------------------------------------------------------
// Hiện thay cho lời chào ở lần mở app đó (không hiện cùng lúc); lời chào sẽ hiện ở lần mở sau.
// Chỉ hiện khi hôm nay chưa thả tim; ngày tính theo giờ Bangkok (GMT+7) như phía máy chủ.
const POP_DAY = 'jkr_tree_pop_day', POP_OFF = 'jkr_tree_pop_off';
const vnDay = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
function popOff() { try { return localStorage.getItem(POP_OFF) === '1'; } catch { return false; } }
function setPopOff(off) { try { if (off) localStorage.setItem(POP_OFF, '1'); else localStorage.removeItem(POP_OFF); } catch { /* bỏ qua */ } }

// trả về true nếu đã hiện popup (để app không hiện lời chào cùng lúc)
export async function showTreePopup() {
  try {
    const today = vnDay();
    if (location.hash.startsWith('#/tree')) return false; // đang mở sẵn trang cây
    const acc = await api('GET', '/tree/access').catch(() => null);
    if (!acc?.open) return false;
    const { events } = await api('GET', '/cards/unseen').catch(() => ({ events: [] }));
    if (events.length && !document.getElementById('modal')) { openCardPopup(events); return true; }
    if (popOff() || localStorage.getItem(POP_DAY) === today) return false;
    const tr = (await api('GET', '/tree')).tree;
    localStorage.setItem(POP_DAY, today);
    if (!tr.canHeart || document.getElementById('modal')) return false; // đã thả tim hôm nay (máy khác) hoặc đang có hộp thoại
    openTreePopup(tr, tr.grew);
    return true;
  } catch { return false; }
}

function popText(tr) {
  const last = tr.next == null, nextName = last ? '' : stageName(tr.stages[tr.stage + 1]);
  if (tr.canHeart) return last ? t('lt.popMaxed') : t('lt.toNext', { n: tr.toNext, s: esc(nextName) });
  return tr.growsTomorrow ? t('lt.tomorrow', { s: esc(nextName) }) : t('lt.thanksTomorrow');
}
function popBody(tr, grew) {
  const streak = tr.streak ? `<span class="ltp-chip">🔥 ${t('lt.streakN', { n: fmtNum(tr.streak) })}</span>` : '';
  return `<div class="ltp-head"><span class="ltp-eyebrow">${t('lt.title')}</span>${streak}</div>
    <h2 class="ltp-title" id="ltp-h">${grew ? t('lt.grew', { s: esc(stageName(tr.stageId)) }) : tr.canHeart ? t('lt.popTitle') : t('lt.thanks')}</h2>
    <p class="ltp-sub" id="ltp-sub">${esc(stageName(tr.stageId))} · ${popText(tr)}</p>
    <button type="button" class="btn primary lt-heart" id="ltp-heart" ${tr.canHeart ? '' : 'disabled aria-disabled="true"'}>${heartSvg(26, !tr.canHeart)} ${tr.canHeart ? t('lt.heart') : t('lt.hearted')}</button>
    <a class="btn sm ltp-view" href="#/tree" data-ltp-view>${t('lt.popView')}</a>`;
}
function openTreePopup(tr, grew) {
  T = tr;
  const m = openModal(`<div class="ltp" aria-labelledby="ltp-h">
      <div class="ltp-scene">${sceneHtml(tr, grew)}
        <button type="button" class="greet-x" data-ltp-close aria-label="${esc(t('gr.close'))}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="ltp-body" id="ltp-body">${popBody(tr, grew)}</div></div>`);
  $('.modal', m).classList.add('greet-modal', 'ltp-modal');
  const bind = () => {
    $('[data-ltp-close]', m).onclick = closeModal;
    $('[data-ltp-view]', m).onclick = () => closeModal();
    $('#ltp-heart', m).onclick = async () => {
      if (busy || !T.canHeart) return;
      busy = true;
      try {
        const r = await api('POST', '/tree/heart');
        T = r.tree;
        celebrate(m);
        setTimeout(() => {
          if (r.newCards?.length) return openCardPopup(r.newCards); // đạt mốc streak: chuyển sang popup nhận thẻ
          $('#ltp-body', m).innerHTML = popBody(T, false);
          bind();
          $('[data-ltp-close]', m)?.focus();
        }, reduced() ? 0 : 700);
      } catch (e) { fail(e); } finally { busy = false; }
    };
  };
  bind();
  $('#ltp-heart', m)?.focus();
}
