// Thẻ của game Cây Tình Yêu LingOrm: khung thẻ theo hạng, album, chi tiết, tặng thẻ, popup nhận thẻ, kho thẻ (Admin).
import { $, $$, esc, api, toast, fail, S, openModal, closeModal, avatar, imageToDataUrl, confirmBox } from './core.js';
import { t, fmtNum } from './i18n.js';

const RANKS = ['SSS', 'SS', 'S', 'A'];
const GIFT = (s = 12) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="5" rx="1"/><path d="M12 8v13M5 13v8h14v-8M12 8C10 4 6 4 6 6.5S10 8 12 8zM12 8c2-4 6-4 6-1.5S14 8 12 8z"/></svg>`;
const STAR = '<svg class="tc-star" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0l1.9 6.1L16 8l-6.1 1.9L8 16l-1.9-6.1L0 8l6.1-1.9z"/></svg>';
const stageName = (id) => t(`lt.st.${id}`);

// Khung thẻ: mọi hạng cùng kích thước vùng ảnh; size 'sm' (lưới album) hoặc 'lg' (chi tiết, popup)
export function cardHtml(c, { size = 'sm', qty = 0, gifted = false } = {}) {
  if (!c) return '';
  const sss = c.rarity === 'SSS';
  return `<span class="tc tc-${esc(c.rarity)} tc-${size}">
    <span class="tc-ph"><img src="${esc(c.imageUrl)}" alt="" loading="lazy" style="object-position:50% ${Number(c.posY) || 0}%">${sss && size === 'lg' ? '<span class="tc-sweep"></span>' : ''}</span>
    <span class="tc-rk">${sss ? STAR : ''}${esc(c.rarity)}${sss ? STAR : ''}</span>
    ${gifted ? `<span class="tc-gift">${GIFT(size === 'lg' ? 16 : 11)}</span>` : ''}
    ${qty > 1 ? `<span class="tc-qty">×${qty}</span>` : ''}
  </span>`;
}

// Mặt sau thẻ (giống nhau cho mọi hạng): dùng cho thẻ chưa sưu tầm trong album
const BACK_ART = `<svg viewBox="0 0 120 128" aria-hidden="true"><path d="M57 84 C55 96 52 106 44 116 L50 116 C56 110 59 104 60 98 C61 104 64 110 70 116 L76 116 C68 106 65 96 63 84 Z" fill="#E9E0FF"/><path d="M60 90 C22 66 8 44 20 26 C30 12 50 14 60 30 C70 14 90 12 100 26 C112 44 98 66 60 90 Z" fill="#E9E0FF"/></svg>`;
export const cardBackHtml = (size = 'sm') => `<span class="tc tc-back tc-${size}"><span class="tc-back-medal">${BACK_ART}</span><span class="tc-back-name">LINGORM</span></span>`;

// ---- Album ------------------------------------------------------------------------------------------------------
let A = null, F = 'all';
export async function renderAlbum(box) {
  A = await api('GET', '/cards');
  drawAlbum(box);
  if (S.me?.role === 'admin') renderPool(box).catch(fail);
}
function drawAlbum(box) {
  const counts = Object.fromEntries(RANKS.map((r) => [r, A.cards.filter((c) => c.rarity === r).length]));
  const list = F === 'all' ? A.cards : A.cards.filter((c) => c.rarity === F);
  const chip = (k, label, n) => `<button type="button" class="tc-chip" data-f="${k}" aria-pressed="${F === k}">${label} <span>${n}</span></button>`;
  $('#cd-album', box).innerHTML = `
    <div class="tc-stats">
      <div class="stat-tile"><b>${fmtNum(A.stats.distinct)}${A.missing ? `<span class="tc-of">/${fmtNum(A.stats.distinct + A.missing)}</span>` : ''}</b><span class="small">${t('cd.statDistinct')}</span></div>
      <div class="stat-tile"><b>${fmtNum(A.stats.received)}</b><span class="small">${t('cd.statReceived')}</span></div>
      <div class="stat-tile"><b>${A.stats.giftsLeft}/${A.stats.giftsPerDay}</b><span class="small">${t('cd.statGifts')}</span></div>
    </div>
    ${A.pending ? `<p class="small muted" style="margin:0">${t('cd.pending', { n: A.pending })}</p>` : ''}
    <div class="row wrap" role="group" aria-label="${esc(t('cd.filter'))}" style="gap:6px">${chip('all', t('cd.all'), A.cards.length)}${RANKS.map((r) => chip(r, r, counts[r])).join('')}</div>
    <section class="card col" style="gap:10px">
      <div class="row between"><div class="h2" style="margin:0">${F === 'all' ? t('cd.allCards') : t('cd.rankCards', { r: F })}</div><span class="small muted">${t('cd.newest')}</span></div>
      ${list.length || (F === 'all' && A.missing) ? `<div class="tc-grid">${list.map((c) => `<button type="button" class="tc-btn" data-card="${c.id}" aria-label="${esc(t('cd.rank', { r: c.rarity }) + (c.title ? ` · ${c.title}` : '') + (c.qty > 1 ? ` · ×${c.qty}` : ''))}">${cardHtml(c, { qty: c.qty, gifted: c.gifted })}</button>`).join('')}${F === 'all' ? Array.from({ length: A.missing || 0 }, () => `<button type="button" class="tc-btn" data-missing aria-label="${esc(t('cd.notYet'))}">${cardBackHtml()}</button>`).join('') : ''}</div>`
        : `<p class="small muted" style="margin:0">${t('cd.empty')}</p>`}
      ${F === 'all' && A.missing ? `<p class="small muted" style="margin:0">${t('cd.missingNote', { n: A.missing })}</p>` : ''}
    </section>
    <div class="tc-legend small muted">
      <span><i class="tc-sw tc-A"></i>A</span><span><i class="tc-sw tc-S"></i>S</span><span><i class="tc-sw tc-SS"></i>SS</span><span><i class="tc-sw tc-SSS"></i>SSS</span>
      <span class="tc-legend-wide"><b class="tc-qty static">×2</b>${t('cd.legendQty')}</span>
      <span class="tc-legend-wide"><b class="tc-gift static">${GIFT(10)}</b>${t('cd.legendGift')}</span>
    </div>`;
  $$('[data-f]', box).forEach((b) => (b.onclick = () => { F = b.dataset.f; drawAlbum(box); }));
  $$('[data-card]', box).forEach((b) => (b.onclick = () => openDetail(Number(b.dataset.card), box)));
  $$('[data-missing]', box).forEach((b) => (b.onclick = () => toast(t('cd.notYetHow'))));
}

function sourceText(e) {
  if (!e) return '';
  if (e.source === 'stage') return t('cd.srcStage', { s: esc(stageName(e.stageId)) });
  if (e.source === 'streak') return t('cd.srcStreak', { n: e.value });
  if (e.source === 'gift') return t('cd.srcGift', { u: esc(e.from?.displayName || '') });
  return '';
}
const dateOf = (ms) => new Date(ms).toLocaleDateString();

async function openDetail(cardId, box) {
  try {
    const d = await api('GET', `/cards/${cardId}`);
    const left = A?.stats.giftsLeft ?? 0;
    const can = d.qty >= 2 && left > 0;
    const m = openModal(`<div class="col tc-detail" aria-labelledby="tc-h">
      <div class="row between"><span class="tc-eyebrow">${t('cd.rank', { r: esc(d.card.rarity) })}</span>
        <button type="button" class="btn sm" data-close aria-label="${esc(t('gr.close'))}">✕</button></div>
      <div class="tc-big">${cardHtml(d.card, { size: 'lg' })}</div>
      <div class="col" style="gap:4px;text-align:center">
        <h2 id="tc-h" style="margin:0">${esc(d.card.title || t('cd.rank', { r: d.card.rarity }))}</h2>
        ${d.last ? `<p class="small muted" style="margin:0">${sourceText(d.last)} · ${dateOf(d.last.createdAt)}</p>` : ''}
        <span class="tc-pill">${t('cd.qty', { n: d.qty })}</span>
      </div>
      <button type="button" class="btn primary lt-heart" id="tc-give" ${can ? '' : 'disabled aria-disabled="true"'}>${GIFT(20)} ${t('cd.give')}</button>
      <p class="small muted" style="margin:0;text-align:center">${d.qty < 2 ? t('cd.needTwo') : left > 0 ? t('cd.giveNote', { n: d.qty - 1, g: left }) : t('cd.noGiftsLeft')}</p>
    </div>`);
    $('.modal', m).classList.add('tc-modal');
    $('[data-close]', m).onclick = closeModal;
    if (can) $('#tc-give', m).onclick = () => openGift(d, box);
  } catch (e) { fail(e); }
}

async function openGift(d, box) {
  let friends;
  try { friends = (await api('GET', `/cards/${d.card.id}/targets`)).friends; } catch (e) { return fail(e); }
  let pick = null;
  const why = { closed: t('cd.whyClosed'), noLevel: t('cd.whyNoLevel'), full: t('cd.whyFull') };
  const m = openModal(`<form class="col" id="tc-gf" aria-labelledby="tc-gh">
    <div class="row between"><h2 id="tc-gh" style="margin:0">${t('cd.giftTitle')}</h2><button type="button" class="btn sm" data-close aria-label="${esc(t('gr.close'))}">✕</button></div>
    <div class="row" style="gap:12px;align-items:center"><span class="tc-mini">${cardHtml(d.card)}</span>
      <div class="col" style="gap:2px;min-width:0"><b>${esc(d.card.title || t('cd.rank', { r: d.card.rarity }))}</b><span class="small muted">${t('cd.rank', { r: esc(d.card.rarity) })} · ×${d.qty}</span></div></div>
    ${friends.length ? `<label class="small" for="tc-q" style="font-weight:700">${t('cd.pickFriend')}</label>
    <input class="input" id="tc-q" type="search" placeholder="${esc(t('cd.search'))}" autocomplete="off">
    <div class="tc-friends" role="radiogroup" aria-label="${esc(t('cd.pickFriend'))}">${friends.map((f) => `
      <label class="tc-friend${f.blocked ? ' off' : ''}" data-name="${esc(f.user.displayName.toLowerCase())}">
        <input type="radio" name="tc-to" value="${f.user.id}" ${f.blocked ? 'disabled' : ''}>
        ${avatar(f.user)}<span class="col" style="flex:1;min-width:0;gap:0"><b class="ellipsis">${esc(f.user.displayName)}</b>
        <span class="tiny muted">${f.blocked ? why[f.blocked] : f.qty ? t('cd.hasN', { n: f.qty }) : t('cd.hasNone')}</span></span></label>`).join('')}</div>
    <label class="small" for="tc-msg" style="font-weight:700">${t('cd.message')} <span class="muted" style="font-weight:400">${t('cd.optional')}</span></label>
    <textarea class="input" id="tc-msg" rows="2" maxlength="100" placeholder="${esc(t('cd.msgPh'))}"></textarea>
    <span class="tiny muted" id="tc-cnt" style="align-self:flex-end">0/100</span>
    <p class="small muted" style="margin:0;text-align:center">${t('cd.giveFoot', { n: d.qty, k: d.qty - 1 })}</p>
    <button class="btn primary lt-heart" id="tc-send" disabled>${t('cd.giftTitle')}</button>` : `<p class="small muted">${t('cd.noFriends')}</p>`}
  </form>`);
  $('.modal', m).classList.add('tc-modal');
  $('[data-close]', m).onclick = closeModal;
  if (!friends.length) return;
  const send = $('#tc-send', m);
  $('#tc-q', m).oninput = (e) => { const q = e.target.value.trim().toLowerCase(); $$('.tc-friend', m).forEach((l) => { l.hidden = q && !l.dataset.name.includes(q); }); };
  $('#tc-msg', m).oninput = (e) => { $('#tc-cnt', m).textContent = `${e.target.value.length}/100`; };
  $$('input[name="tc-to"]', m).forEach((r) => (r.onchange = () => {
    pick = friends.find((f) => f.user.id === Number(r.value));
    send.disabled = false;
    send.textContent = t('cd.giveTo', { u: pick.user.displayName });
  }));
  $('#tc-gf', m).onsubmit = async (e) => {
    e.preventDefault();
    if (!pick || send.disabled) return;
    send.disabled = true;
    try {
      await api('POST', `/cards/${d.card.id}/gift`, { to: pick.user.id, message: $('#tc-msg', m).value });
      const name = esc(pick.user.displayName);
      const done = openModal(`<div class="col" style="align-items:center;text-align:center;gap:14px">
        <span class="tc-mini lg">${cardHtml(d.card)}</span>
        <h2 style="margin:0">${t('cd.sent', { u: name })}</h2>
        <p class="small muted" style="margin:0">${t('cd.sentNote', { u: name })}</p>
        <button type="button" class="btn primary" data-close style="align-self:stretch">${t('cd.backAlbum')}</button></div>`);
      $('[data-close]', done).onclick = closeModal;
      if (box?.isConnected) renderAlbum(box).catch(fail);
    } catch (er) { send.disabled = false; fail(er); }
  };
}

// ---- Popup nhận thẻ (cây lớn, streak, quà): lật lần lượt từng thẻ trong một hộp thoại --------------------------
export function openCardPopup(events, { onAlbum, preview = false } = {}) {
  if (!events?.length) return;
  if (!preview) api('POST', '/cards/seen', { ids: events.map((e) => e.id) }).catch(() => {}); // xem thử (Admin): không ghi gì
  let i = 0;
  const m = openModal('<div class="ltp" id="tcp"></div>');
  $('.modal', m).classList.add('greet-modal', 'ltp-modal');
  const draw = () => {
    const e = events[i], last = i === events.length - 1, name = esc(e.from?.displayName || '');
    const head = e.source === 'gift' ? t('cd.gotFrom', { u: name }) : e.source === 'stage' ? t('cd.gotStage', { s: esc(stageName(e.stageId)) }) : t('cd.gotStreak', { n: e.value });
    $('#tcp', m).innerHTML = `
      <div class="tcp-scene tcp-${esc(e.card?.rarity || 'A')}">
        <span class="tcp-card">${cardHtml(e.card, { size: 'lg' })}</span>
        <button type="button" class="greet-x" data-x aria-label="${esc(t('gr.close'))}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <div class="ltp-body">
        <div class="ltp-head"><span class="ltp-eyebrow">${e.source === 'gift' ? t('cd.gift') : t('lt.title')}</span>${events.length > 1 ? `<span class="ltp-chip">${i + 1}/${events.length}</span>` : ''}</div>
        <h2 class="ltp-title">${head}</h2>
        ${e.source === 'gift' && e.message ? `<div class="row" style="gap:10px;align-items:flex-start">${avatar(e.from)}<p class="tcp-msg">${esc(e.message)}</p></div>` : e.source !== 'gift' ? `<p class="ltp-sub">${t('cd.newCard')}</p>` : ''}
        <p class="ltp-sub">${t('cd.inAlbum', { r: esc(e.card?.rarity || ''), n: e.qty })}</p>
        ${e.source === 'gift' ? `<button type="button" class="btn primary lt-heart" data-thank ${e.thanked ? 'disabled' : ''}>${e.thanked ? t('cd.thanked') : t('cd.thank', { u: name })}</button>` : ''}
        ${last ? `<button type="button" class="btn ${e.source === 'gift' ? '' : 'primary lt-heart'}" data-album>${t('cd.viewAlbum')}</button>`
          : `<button type="button" class="btn ${e.source === 'gift' ? '' : 'primary lt-heart'}" data-next>${t('cd.next', { i: i + 2, n: events.length })}</button>`}
      </div>`;
    $('[data-x]', m).onclick = closeModal;
    $('[data-next]', m)?.addEventListener('click', () => { i++; draw(); });
    $('[data-album]', m)?.addEventListener('click', () => { closeModal(); if (onAlbum) onAlbum(); else location.hash = '#/tree/album'; });
    const th = $('[data-thank]', m);
    if (th) th.onclick = async () => {
      th.disabled = true;
      try { if (!preview) await api('POST', `/cards/thank/${e.id}`); e.thanked = true; th.textContent = t('cd.thanked'); } catch (er) { th.disabled = false; fail(er); }
    };
    ($('[data-thank]:not([disabled])', m) || $('[data-next], [data-album]', m))?.focus();
  };
  draw();
}

// ---- Kho thẻ (Admin, chỉ tiếng Việt như các trang quản trị khác) ------------------------------------------------
async function renderPool(box) {
  const host = $('#cd-pool', box);
  if (!host) return;
  const r = await api('GET', '/admin/cards');
  const by = Object.fromEntries(RANKS.map((k) => [k, r.cards.filter((c) => c.rarity === k && c.active).length]));
  host.innerHTML = `<section class="card col lt-tools" style="gap:10px"><div class="row between"><div class="h2" style="margin:0">Kho thẻ (Admin)</div>
      <label class="btn sm primary">Thêm ảnh thẻ<input id="tcp-file" type="file" accept="image/png,image/jpeg,image/webp" hidden></label></div>
    <p class="tiny muted" style="margin:0">Đang bật: ${RANKS.map((k) => `${k} ${by[k]}`).join(' · ')}${r.pending ? ` · ${r.pending} thẻ đang chờ ảnh` : ''}. Hạng nào chưa có ảnh thì thẻ rơi hạ xuống hạng gần nhất; thẻ bảo đảm hạng cao sẽ chờ tới khi có ảnh.</p>
    ${r.cards.length ? `<div class="tc-grid">${r.cards.map((c) => `<button type="button" class="tc-btn${c.active ? '' : ' off'}" data-edit="${c.id}" aria-label="Sửa thẻ ${esc(c.rarity)} ${esc(c.title)}">${cardHtml(c)}<span class="tiny muted">${c.active ? `${c.owners} người có` : 'Đang tắt'}</span></button>`).join('')}</div>` : '<p class="small muted" style="margin:0">Chưa có ảnh thẻ nào.</p>'}
  </section>`;
  $('#tcp-file', host).onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const { url } = await api('POST', '/upload', { dataUrl: await imageToDataUrl(f, 1200) });
      editCard({ imageUrl: url, rarity: 'A', title: '', posY: 20, active: true }, box);
    } catch (er) { fail(er); }
  };
  $$('[data-edit]', host).forEach((b) => (b.onclick = () => editCard(r.cards.find((c) => c.id === Number(b.dataset.edit)), box)));
}
function editCard(c, box) {
  const v = { ...c };
  const m = openModal(`<form class="col" id="tce"><h2 style="margin:0">${c.id ? 'Sửa thẻ' : 'Thêm thẻ'}</h2>
    <div class="row" style="gap:12px;align-items:flex-start"><span class="tc-mini" id="tce-sm"></span><span class="tc-mini lg" id="tce-lg"></span></div>
    <div class="field"><label for="tce-r">Hạng</label><select class="input" id="tce-r">${['A', 'S', 'SS', 'SSS'].map((k) => `<option${k === v.rarity ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
    <div class="field"><label for="tce-t">Tên thẻ (không bắt buộc)</label><input class="input" id="tce-t" maxlength="40" value="${esc(v.title || '')}"></div>
    <div class="field"><label for="tce-y">Vị trí ảnh theo chiều dọc (kéo để chọn vùng hiện trên thẻ)</label><input id="tce-y" type="range" min="0" max="100" value="${v.posY}"></div>
    ${c.id ? `<label class="row" style="gap:8px"><input type="checkbox" id="tce-a" ${v.active ? 'checked' : ''}> Đang bật (tắt thì thẻ không rơi nữa, người đã có vẫn giữ)</label>` : ''}
    <div class="btns">${c.id ? '<button type="button" class="btn danger" id="tce-del" style="margin-right:auto">Xóa thẻ</button>' : ''}<button type="button" class="btn" data-close>Hủy</button><button class="btn primary">Lưu</button></div></form>`);
  $('[data-close]', m).onclick = closeModal;
  if (c.id) $('#tce-del', m).onclick = async () => {
    closeModal();
    const who = c.owners ? `${c.owners} người đang có thẻ này sẽ mất thẻ khỏi album.` : 'Chưa ai có thẻ này.';
    if (!(await confirmBox('Xóa hẳn thẻ này?', `${who} Không hoàn tác được. Nếu chỉ muốn thẻ không rơi nữa, hãy tắt thẻ thay vì xóa.`, 'Xóa thẻ', true))) return editCard(c, box);
    try { await api('DELETE', `/admin/cards/${c.id}`); toast('Đã xóa thẻ'); renderAlbum(box).catch(fail); } catch (er) { fail(er); }
  };
  const prev = () => { $('#tce-sm', m).innerHTML = cardHtml(v); $('#tce-lg', m).innerHTML = cardHtml(v, { size: 'lg' }); };
  $('#tce-r', m).onchange = (e) => { v.rarity = e.target.value; prev(); };
  $('#tce-y', m).oninput = (e) => { v.posY = Number(e.target.value); prev(); };
  prev();
  $('#tce', m).onsubmit = async (e) => {
    e.preventDefault();
    const body = { rarity: v.rarity, title: $('#tce-t', m).value, posY: v.posY };
    try {
      if (c.id) await api('PATCH', `/admin/cards/${c.id}`, { ...body, active: $('#tce-a', m).checked });
      else await api('POST', '/admin/cards', { ...body, imageUrl: c.imageUrl });
      closeModal(); toast('Đã lưu thẻ'); renderAlbum(box).catch(fail);
    } catch (er) { fail(er); }
  };
}
