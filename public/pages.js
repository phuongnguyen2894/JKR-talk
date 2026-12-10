import { pushSectionHtml } from './push.js';
import { t, getLang, setLang } from './i18n.js';
import { langBar, restoreForm, applyLang } from './langpick.js';
import { newsText, fitNews } from './newstext.js';
import { LANGS, t as tr } from './i18n.js';
import { adminEmoji } from './emoji.js';
import { adminGreetings } from './greeting.js';
import { adminGame } from './mtadmin.js';
import { renderStats } from './stats.js';
import { commentBlock } from './comments.js';
import { $, $$, esc, S, api, go, icon, locText, subLabel, countryOptions, countryPickerHtml, initCountryPicker, avatar, groupAvatar, fmtTime, fmtDate, fmtDateTime, toast, fail, openModal, closeModal, ask, confirmBox, refreshGroups, refreshCounters, actions, setToken, provinceName, imageToDataUrl, linkify, newsGallery, lightbox, lvBadge, autoTrOn } from './core.js';

// ===========================================================================
// Đăng nhập / đăng ký (render vào #root, ngoài shell)
// ===========================================================================
export function renderLogin(root, query) {
  const note = '';
  root.innerHTML = `<div class="auth"><div class="auth-box">
    <div class="brand" style="padding:0"><span class="logo">JK</span>JKR talks</div>
    ${langBar()}
    <div><h1>${t('auth.login')}</h1><p class="muted small" style="margin-top:8px">${t('auth.loginSub')}</p><p class="muted small" style="margin-top:4px">${t('auth.focus')}</p></div>
    ${note}<div id="err"></div>
    <form id="lf" class="col">
      <div class="field"><label for="email">${t('auth.email')}</label><input class="input" id="email" type="email" required autocomplete="email" placeholder="you@email.com"></div>
      <div class="field"><label for="pw">${t('auth.password')}</label><input class="input" id="pw" type="password" required autocomplete="current-password"></div>
      <button class="btn primary block" style="min-height:52px;font-size:16px;border-radius:14px">${t('auth.login')}</button>
    </form>
    <div class="col" style="gap:8px;margin-top:4px"><p class="small muted" style="margin:0;text-align:center">${t('auth.noAccount')}</p>
      <a class="btn block" href="#/register" style="min-height:52px;font-size:16px;border-radius:14px;border:2px solid var(--accent);color:var(--accent);text-decoration:none">${t('auth.signup')}</a></div>
    </div></div>`;
  restoreForm();
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('POST', '/auth/login', { email: $('#email').value, password: $('#pw').value });
      setToken(r.token);
      try { sessionStorage.setItem('jkr_fresh_login', '1'); } catch { /* bỏ qua */ }
      S.hooks.boot();
    } catch (er) { $('#err').innerHTML = `<div class="error" role="alert">${esc(er.message)}</div>`; }
  };
}

export async function renderRegister(root) {
  if (!S.geo) S.geo = await api('GET', '/geo');
  const { regions, provinces } = S.geo;
  root.innerHTML = `<div class="auth"><div class="auth-box">
    <div class="brand" style="padding:0"><span class="logo">JK</span>JKR talks</div>
    ${langBar()}
    <div><h1>${t('auth.signup')}</h1><p class="muted small" style="margin-top:8px">${t('auth.signupSub')}</p></div>
    <div id="err"></div>
    <form id="rf" class="col">
      <div class="field"><label for="email">${t('auth.email')}</label><input class="input" id="email" type="email" required autocomplete="email" placeholder="you@email.com"></div>
      <div class="field"><label for="dn">${t('auth.displayName')}</label><input class="input" id="dn" required minlength="2" maxlength="30" autocomplete="nickname" placeholder="${t('auth.dnPh')}"></div>
      <div class="field"><label for="pw">${t('auth.password')}</label><input class="input" id="pw" type="password" required minlength="8" autocomplete="new-password" placeholder="${t('set.pwHint')}"></div>
      <div class="field"><label for="pw2">${t('auth.confirmPw')}</label><input class="input" id="pw2" type="password" required minlength="8" autocomplete="new-password" placeholder="${t('auth.pw2Ph')}"></div>
      ${(S.geo.countries || []).length > 1 ? `${countryPickerHtml('country', t('auth.country'))}` : ''}
      <div class="field" id="subfield" hidden><label for="subdiv">${t('auth.city')}</label><select class="input" id="subdiv"></select></div>
      <div class="geo-card" id="geocard">
        <div style="font-weight:700">${t('auth.where')}</div>
        <div class="field"><label for="region">${t('auth.region')}</label><select class="input" id="region">${regions.map((r) => `<option value="${r.code}">${esc(tr(`rg.${r.code}`))}</option>`).join('')}</select></div>
        <div class="field"><label for="city">${t('auth.city')}</label><select class="input" id="city"></select></div>
        <div class="small muted" id="geohint"></div>
      </div>
      <label class="check" style="align-items:flex-start"><input type="checkbox" id="accept" required style="margin-top:2px"><span>${t('auth.accept')}</span></label>
      <button class="btn primary block" id="regbtn" disabled style="min-height:52px;font-size:16px;border-radius:14px">${t('auth.signup')}</button>
    </form>
    <p class="small muted">${t('auth.haveAccount')} <a href="#/login" style="color:var(--accent);font-weight:600">${t('auth.login')}</a></p></div></div>`;
  const fillCities = () => {
    $('#city').innerHTML = provinces.filter((p) => p.region === $('#region').value).map((p) => `<option value="${p.id}">${esc(provinceName(p.id))}</option>`).join('');
    hint();
  };
  const hint = () => {
    const r = regions.find((x) => x.code === $('#region').value);
    const c = provinces.find((p) => p.id === Number($('#city').value));
    $('#geohint').textContent = t('auth.geoHint', { r: tr(`rg.${r.code}`), c: c ? provinceName(c.id) : '' });
  };
  $('#accept').onchange = (e) => { $('#regbtn').disabled = !e.target.checked; };
  const pickCountry = (keepSub) => {
    const cc = $('#country') ? $('#country').value : 'VN';
    const c = (S.geo.countries || []).find((x) => x.code === cc);
    const subs = cc === 'VN' ? [] : (c?.subdivisions || []);
    $('#geocard').hidden = cc !== 'VN';
    $('#subfield').hidden = !subs.length;
    if (!keepSub) $('#subdiv').innerHTML = subs.map((s) => `<option value="${s.code}">${esc(subLabel(s))}</option>`).join('');
    $('#subdiv').required = subs.length > 0;
    $('#cnote')?.remove();
    if (cc && cc !== 'VN') {
      const cname = c.names[getLang()] || c.name, sp = subs.find((s) => s.code === $('#subdiv').value);
      $('#subfield').insertAdjacentHTML('afterend', `<div class="small muted" id="cnote">${esc(sp ? t('auth.intlHint2', { c: cname, p: subLabel(sp) }) : t('auth.intlHint', { c: cname }))}</div>`);
    }
    $('#city').required = cc === 'VN';
  };
  if ($('#country')) { initCountryPicker('country', S.geo.countries); $('#country').onchange = () => pickCountry(false); }
  $('#subdiv').onchange = () => pickCountry(true);
  $('#region').onchange = fillCities;
  $('#city').onchange = hint;
  fillCities();
  restoreForm();
  pickCountry(false);
  $('#rf').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#pw').value !== $('#pw2').value) { $('#err').innerHTML = `<div class="error" role="alert">${t('auth.pwMismatch')}</div>`; $('#pw2').focus(); return; }
    if ($('#country') && !$('#country').value) { $('#err').innerHTML = `<div class="error" role="alert">${t('auth.pickCountryErr')}</div>`; $('#country-q').focus(); return; }
    try {
      const r = await api('POST', '/auth/register', { email: $('#email').value, displayName: $('#dn').value, password: $('#pw').value, passwordConfirm: $('#pw2').value, acceptCommunity: $('#accept').checked, provinceId: Number($('#city').value), country: $('#country')?.value || 'VN', subdivision: $('#subfield').hidden ? undefined : $('#subdiv').value, language: getLang() });
      setToken(r.token);
      try { sessionStorage.setItem('jkr_fresh_login', '1'); } catch { /* bỏ qua */ }
      S.hooks.boot();
    } catch (er) { $('#err').innerHTML = `<div class="error" role="alert">${esc(er.message)}</div>`; }
  };
}

// ===========================================================================
// Khám phá nhóm
// ===========================================================================
export async function renderDiscover(view) {
  let type = 'region', q = '';
  view.innerHTML = `<div class="page"><div class="page-inner">
    <h1>${tr('nav.discover')}</h1>
    <label class="sr-only" for="q">${tr('pg.findGroup')}</label>
    <input class="input" id="q" type="search" placeholder="${tr('pg.findPh')}">
    <div class="pillnav" role="group" aria-label="${tr('pg.groupType')}">
      <button data-type="country" aria-pressed="false">${tr('auth.country')}</button><button data-type="region" aria-pressed="true">${tr('auth.region')}</button><button data-type="province" aria-pressed="false">${tr('auth.city')}</button></div>
    <p class="small muted">${tr('pg.discoverNote')}</p>
    <div id="sugg"></div><div class="list" id="gl"></div></div></div>`;
  const load = async () => {
    const { groups } = await api('GET', `/groups/discover?type=${type}&q=${encodeURIComponent(q)}`);
    $('#gl').innerHTML = groups.map((g) => `<div class="card">${groupAvatar(g)}<div class="grow"><div style="font-weight:600">${esc(g.name)}</div><div class="tiny muted">${tr('ch.members', { n: g.memberCount })}</div></div>
      ${g.joined ? `<span class="pill ok" style="padding:6px 10px;font-size:13px">${tr('hot.joined')}</span><a class="btn sm" href="#/chat/${g.id}">${tr('pg.open')}</a>` : `<button class="btn primary" data-act="join-from-discover" data-id="${g.id}">${tr('pg.join')}</button>`}</div>`).join('') || `<p class="muted">${tr('pg.noMatch')}</p>`;
  };
  $$('.pillnav button', view).forEach((b) => (b.onclick = () => { type = b.dataset.type; $$('.pillnav button', view).forEach((x) => x.setAttribute('aria-pressed', x === b)); load().catch(fail); }));
  let t;
  $('#q').oninput = (e) => { clearTimeout(t); t = setTimeout(() => { q = e.target.value; load().catch(fail); }, 200); };
  await load();
  if (!S.me.hideSuggestions) {
    const s = await api('GET', '/groups/suggestions').catch(() => ({ groups: [] }));
    if (s.groups.length) $('#sugg').innerHTML = `<div class="card col" style="background:var(--soft)"><div class="row between"><strong>${tr('pg.suggested')}</strong><button class="link-btn" data-act="hide-sugg">${tr('set.hideSug')}</button></div>
      ${s.groups.map((g) => `<div class="row"><div class="grow"><b>${esc(g.name)}</b> <span class="tiny muted">· ${esc(g.reason)}</span></div><button class="btn sm primary" data-act="join-from-discover" data-id="${g.id}">${tr('pg.join')}</button></div>`).join('')}</div>`;
  }
}
actions['join-from-discover'] = async (el) => {
  try { await api('POST', `/groups/${el.dataset.id}/join`); await refreshGroups(); toast(tr('pg.joined')); go(`#/chat/${el.dataset.id}`); } catch (e) { fail(e); }
};
actions['hide-sugg'] = async () => {
  try { const r = await api('PATCH', '/me', { hideSuggestions: true }); S.me = r.user; $('#sugg').innerHTML = ''; } catch (e) { fail(e); }
};

// ===========================================================================
// Bản tin
// ===========================================================================
export async function renderNews(view) {
  const { news } = await api('GET', '/news');
  const admin = S.me.role === 'admin';
  const canPost = admin || (S.me.level || 0) >= 4; // từ cấp Tím Thủy Chung được đăng bản tin
  view.innerHTML = `<div class="page"><div class="page-inner">
    <div class="row between"><h1>${t('nav.news')}</h1>${canPost ? `<button class="btn primary" data-act="news-new">${tr('pg.postNews')}</button>` : ''}</div>
    <p class="small muted">${t('news.intro')}</p>
    <div class="list">${news.map((n) => `<article class="card col" ${n.read ? '' : 'style="border-color:var(--accent)"'}>
      <div class="row wrap">${n.pinned ? `<span class="pill warn">${t('news.pinned')}</span>` : ''}${n.read ? '' : `<span class="pill">${t('news.new')}</span>`}${n.author ? `<span class="tiny" style="font-weight:600">${esc(n.author.displayName)}${lvBadge(n.author.level, 16)}</span>` : ''}<span class="tiny muted">${fmtDateTime(n.createdAt)}</span>${n.edited ? `<span class="tiny muted">${t('news.edited')}</span>` : ''}</div>
      ${newsText(n)}
      ${newsGallery(n.imageUrls)}
      <div class="row" style="gap:4px"><button type="button" class="heart ${n.hearted ? 'on' : ''}" data-act="news-heart" data-id="${n.id}" aria-pressed="${n.hearted}" aria-label="${t('news.heart', { n: n.hearts })}">${icon('heart', 15, n.hearted ? 'fill="currentColor"' : '')}<span class="hc">${n.hearts || ''}</span></button>${commentBlock('news', n.id, n.commentCount)}</div>
      ${!admin && n.mine ? `<div class="row wrap"><button class="btn sm danger" data-act="news-del" data-id="${n.id}" data-mine="1">${t('news.delete')}</button></div>` : ''}
      ${admin ? `<div class="row wrap"><button class="btn sm" data-act="news-pin" data-id="${n.id}" data-pinned="${n.pinned ? 1 : 0}">${n.pinned ? tr('ch.unpin') : tr('pg.pinTop')}</button><button class="btn sm" data-act="news-edit" data-id="${n.id}" data-title="${esc(n.titleOrig)}" data-body="${esc(n.bodyOrig)}" data-imgs="${esc(JSON.stringify(n.imageUrls || []))}">${tr('ch.edit')}</button><button class="btn sm danger" data-act="news-del" data-id="${n.id}">${tr('news.delete')}</button></div>` : ''}
    </article>`).join('') || `<p class="muted">${t('news.empty')}</p>`}</div></div></div>`;
  fitNews(view);
  if (S.unreadNews) { api('POST', '/news/read-all').then(() => { S.unreadNews = 0; S.hooks.renderSide(); }).catch(() => {}); }
}
const newsForm = (v = {}) => [
  { name: 'title', label: tr('pg.title'), value: v.title || '', required: true, max: 150 },
  { name: 'body', label: tr('tp.body'), type: 'textarea', value: v.body || '', required: true, max: 5000 },
];
actions['news-heart'] = async (el) => {
  const r = await api('POST', `/news/${el.dataset.id}/heart`);
  el.classList.toggle('on', r.hearted);
  el.setAttribute('aria-pressed', r.hearted);
  el.innerHTML = icon('heart', 15, r.hearted ? 'fill="currentColor"' : '') + `<span class="hc">${r.hearts || ''}</span>`;
  el.setAttribute('aria-label', t('news.heart', { n: r.hearts }));
};
actions['news-zoom'] = (el) => lightbox(el.dataset.src, el);
actions['news-more'] = (el) => { const p = el.previousElementSibling; const open = p.classList.toggle('clamp'); el.textContent = open ? t('news.more') : t('news.less'); };
actions['news-new'] = async () => {
  const m = openModal(`<form id="nf" class="col"><h2>${tr('pg.postNews')}</h2>
    <div class="field"><label for="nt">${tr('pg.titleOpt')}</label><input class="input" id="nt" maxlength="150"></div>
    <div class="field"><label for="nb">${tr('pg.bodyOpt')}</label><textarea class="input" id="nb" maxlength="5000"></textarea></div>
    <div class="field"><label for="ni">${tr('pg.imgsOpt')}</label><input id="ni" type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp"></div>
    ${S.me.role === 'admin' ? `<label class="check"><input type="checkbox" id="np"> ${tr('pg.pinTop')}</label>` : ''}
    <p class="small muted">${S.me.role === 'admin' ? tr('pg.newsAdminNote') : tr('pg.newsUserNote')}</p>
    <div class="btns"><button type="button" class="btn" data-close>${tr('c.cancel')}</button><button class="btn primary">${tr('tp.post')}</button></div></form>`);
  $('[data-close]', m).onclick = closeModal;
  let busy = false; // chặn bấm Đăng hai lần trong lúc đang tải ảnh
  $('#nf').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const btn = $('#nf button:not([data-close])'); btn.disabled = true;
    try {
      // đọc hết giá trị trước khi chờ (sau khi chờ, hộp có thể đã đóng)
      const files = [...$('#ni').files];
      const payload = { title: $('#nt').value, body: $('#nb').value, pinned: !!$('#np')?.checked };
      if (files.length > 4) throw new Error(tr('pg.max4'));
      const imageUrls = [];
      for (const f of files) imageUrls.push((await api('POST', '/upload', { dataUrl: await imageToDataUrl(f) })).url);
      await api('POST', S.me.role === 'admin' ? '/admin/news' : '/news', { ...payload, imageUrls });
      closeModal(); renderNews($('#view'));
    } catch (er) { fail(er); busy = false; btn.disabled = false; }
  };
};
actions['news-edit'] = async (el) => {
  const d = el.dataset;
  let cur = []; try { cur = JSON.parse(d.imgs || '[]'); } catch { /* không có ảnh */ }
  const m = openModal(`<form id="nef" class="col"><h2>${tr('pg.editNews')}</h2>
    <div class="field"><label for="net">${tr('pg.titleOpt')}</label><input class="input" id="net" maxlength="150"></div>
    <div class="field"><label for="neb">${tr('pg.bodyOpt')}</label><textarea class="input" id="neb" maxlength="5000" rows="8"></textarea></div>
    ${cur.length ? `<div class="thumb-row">${cur.map((u, i) => `<div class="th"><img src="${esc(u)}" alt="${tr('ch.imgToSend', { n: i + 1 })}"><label><input type="checkbox" data-rm="${i}"> ${tr('pg.remove')}</label></div>`).join('')}</div>` : ''}
    <div class="field"><label for="nei">${tr('pg.addImgs')}</label><input id="nei" type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp"></div>
    <div class="btns"><button type="button" class="btn" data-close>${tr('c.cancel')}</button><button class="btn primary">${tr('ch.save')}</button></div></form>`);
  $('#net').value = d.title; $('#neb').value = d.body;
  $('[data-close]', m).onclick = closeModal;
  let busy = false;
  $('#nef').onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    const btn = $('#nef button:not([data-close])'); btn.disabled = true;
    try {
      const patch = { title: $('#net').value, body: $('#neb').value };
      const kept = cur.filter((_, i) => !$(`[data-rm="${i}"]`)?.checked);
      const files = [...$('#nei').files];
      if (kept.length + files.length > 4) throw new Error(tr('pg.max4b', { k: kept.length, a: files.length }));
      for (const f of files) kept.push((await api('POST', '/upload', { dataUrl: await imageToDataUrl(f) })).url);
      patch.imageUrls = kept;
      await api('PATCH', `/admin/news/${d.id}`, patch);
      closeModal(); renderNews($('#view'));
    } catch (er) { fail(er); busy = false; btn.disabled = false; }
  };
};
actions['news-pin'] = async (el) => { try { await api('PATCH', `/admin/news/${el.dataset.id}`, { pinned: el.dataset.pinned !== '1' }); renderNews($('#view')); } catch (e) { fail(e); } };
actions['news-del'] = async (el) => {
  if (!(await confirmBox(tr('pg.delNewsQ'), tr('pg.delNewsText'), tr('news.delete'), true))) return;
  try { await api('DELETE', el.dataset.mine ? `/news/${el.dataset.id}` : `/admin/news/${el.dataset.id}`); renderNews($('#view')); } catch (e) { fail(e); }
};

// ===========================================================================
// Cài đặt
// ===========================================================================
export async function renderSettings(view) {
  const u = S.me;
  const myCountries = await api('GET', '/me/countries').then((r) => r.countries).catch(() => []); // chỉ hiện ô quốc gia khi có hơn một nước
  const { regions, provinces } = S.geo;
  const cooldown = u.homeChangedAt && Date.now() - u.homeChangedAt < 30 * 864e5;
  // đổi quốc gia: 3 tháng một lần, tính cả từ lúc tạo tài khoản (máy chủ gửi thời điểm được đổi lại; Admin = null)
  const countryLock = u.countryChangeFrom && u.countryChangeFrom > Date.now() ? u.countryChangeFrom : 0;
  view.innerHTML = `<div class="page"><div class="page-inner">
    <h1>${t('set.title')}</h1>
    <section class="card col"><div class="h2" style="margin:0">${t('set.profile')}</div>
      <div class="row">${avatar(u, 'lg')}<div class="grow"><div class="small muted">${esc(u.email)}</div><div class="small muted">${esc(u.location.province ? `${u.location.provinceNames?.[getLang()] || u.location.province}· ${u.location.regionCode ? tr(`rg.${u.location.regionCode}`) : u.location.region}` : locText(u.location))}</div></div></div>
      <form id="pf" class="col">
        <div class="field"><label for="dn">${t('auth.displayName')}</label><input class="input" id="dn" value="${esc(u.displayName)}" required minlength="2" maxlength="30"></div>
        <div class="field"><label for="lang">${t('lang.label')}</label><select class="input" id="lang">${LANGS.map((l) => `<option value="${l.code}" ${u.language === l.code ? 'selected' : ''}>${l.name}</option>`).join('')}</select></div>
        <div class="field"><label for="av">${t('set.avatarColor')}</label><div class="row">${[0, 1, 2, 3, 4, 5].map((i) => `<label style="cursor:pointer"><input type="radio" name="avc" value="${i}" class="sr-only" ${u.avatarColor === i ? 'checked' : ''}><span class="av c${i}" style="${u.avatarColor === i ? 'outline:3px solid var(--accent);outline-offset:2px' : ''}" data-avc>${esc([...u.displayName][0].toUpperCase())}</span></label>`).join('')}</div></div>
        <div class="field"><label for="avf">${t('set.avatarUpload')}</label><input type="file" id="avf" accept="image/png,image/jpeg,image/gif,image/webp"></div>
        <button class="btn primary">${t('set.saveProfile')}</button></form></section>
    <section class="card col"><div class="h2" style="margin:0">${t('set.changePw')}</div>
      <form id="pwf" class="col" autocomplete="off">
        <div class="field"><label for="pw0">${t('set.curPw')}</label><input class="input" id="pw0" type="password" required autocomplete="current-password"></div>
        <div class="field"><label for="pw1">${t('set.newPw')}</label><input class="input" id="pw1" type="password" required minlength="8" autocomplete="new-password" placeholder="${t('set.pwHint')}"></div>
        <div class="field"><label for="pw2">${t('set.newPw2')}</label><input class="input" id="pw2" type="password" required minlength="8" autocomplete="new-password"></div>
        <p class="small muted">${t('set.pwNote')}</p>
        <button class="btn">${t('set.changePw')}</button></form></section>
    <section class="card col"><div class="h2" style="margin:0">${t('set.home')}</div>
      <p class="small muted">${t('set.homeNote')}${cooldown ? ` <b>${t('set.homeCooldown')}</b>` : ''}</p>
      <form id="hf" class="col">${myCountries.length > 1 ? `<div class="field"><label for="hc">${t('set.country')}</label><select class="input" id="hc" ${countryLock ? 'disabled aria-describedby="hcnote"' : ''}>${countryOptions(myCountries, u.country || 'VN')}</select>
        <span class="tiny muted" id="hcnote">${countryLock ? t('set.countryLocked', { d: fmtDate(countryLock) }) : t('set.countryRule')}</span></div>` : ''}<div class="field" id="hsfield" hidden><label for="hs2">${t('auth.city')}</label><select class="input" id="hs2"></select></div><div class="field" id="hpfield" ${(u.country || 'VN') !== 'VN' ? 'hidden' : ''}><label for="hp">${t('auth.city')}</label><select class="input" id="hp" ${cooldown ? 'disabled' : ''}>${regions.map((r) => `<optgroup label="${esc(tr(`rg.${r.code}`))}">${provinces.filter((p) => p.region === r.code).map((p) => `<option value="${p.id}" ${p.id === u.provinceId ? 'selected' : ''}>${esc(provinceName(p.id))}</option>`).join('')}</optgroup>`).join('')}</select></div>
      <button class="btn" ${cooldown ? 'disabled' : ''}>${t('set.changeHome')}</button></form></section>
    <div id="pushslot"></div>
    <section class="card col"><div class="h2" style="margin:0">${t('set.privacy')}</div>
      <div class="field"><label for="fp">${t('set.friendPolicy')}</label><select class="input" id="fp">${[['shared', t('set.fp.shared')], ['everyone', t('set.fp.everyone')], ['none', t('set.fp.none')]].map(([c, n]) => `<option value="${c}" ${u.friendPolicy === c ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <label class="check"><input type="checkbox" id="so" ${u.showOnline ? 'checked' : ''}> ${t('set.showOnline')}</label>
      <label class="check"><input type="checkbox" id="sl" ${u.shareLocation ? 'checked' : ''}> ${t('set.shareLoc')}</label>
      <label class="check"><input type="checkbox" id="np" ${u.newsPush ? 'checked' : ''}> ${t('set.newsPush')}</label>
      <label class="check"><input type="checkbox" id="hs" ${u.hideSuggestions ? 'checked' : ''}> ${t('set.hideSug')}</label>
      <label class="check"><input type="checkbox" id="gro" ${u.greetOff ? '' : 'checked'}> ${t('set.greetOn')}</label>
      <label class="check"><input type="checkbox" id="atr" ${autoTrOn() ? 'checked' : ''}> ${t('set.autoTr')}</label>
      <button class="btn" id="savepriv">${t('set.savePriv')}</button></section>
    ${S.me.role === 'admin' ? `<section class="card col" id="sharesec"><div class="h2" style="margin:0">${t('sh.title')}</div><p class="small muted" style="margin:0">${t('sh.shareIntro')}</p><div id="shareslot"></div></section>` : ''}
    <section class="card col"><div class="h2" style="margin:0">${t('set.account')}</div>
      <div class="row wrap">${S.me.role === 'admin' ? '' : `<button class="btn" data-act="report-bug">${t('nav.reportBug')}</button>`}<button class="btn" data-act="logout">${t('set.logout')}</button><button class="btn danger" data-act="delete-account">${t('set.deleteAccount')}</button></div></section>
  </div></div>`;
  shareSection().catch(() => {});
  $('#atr').onchange = (e) => { try { localStorage.setItem('jkr_autotr', e.target.checked ? '1' : '0'); } catch { /* bỏ qua */ } toast(t('set.autoTrSaved')); };
  pushSectionHtml().then((html) => { const slot = $('#pushslot'); if (slot) slot.outerHTML = html; }).catch(() => {});
  let pendingAvatar;
  $('#avf').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const dataUrl = await imageToDataUrl(f, 512); pendingAvatar = (await api('POST', '/upload', { dataUrl })).url; toast(tr('pg.avatarPicked')); } catch (er) { fail(er); }
  };
  const save = async (body) => { try { const r = await api('PATCH', '/me', body); S.me = r.user; if (body.language) setLang(S.me.language); toast(t('set.saved')); S.hooks.renderSide(); return true; } catch (e) { fail(e); } };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const body = { displayName: $('#dn').value, language: $('#lang').value, avatarColor: Number($('[name=avc]:checked')?.value ?? 0) };
    if (pendingAvatar) body.avatarUrl = pendingAvatar;
    if (await save(body)) renderSettings(view);
  };
  // đổi ngôn ngữ là áp dụng ngay, không cần bấm "Lưu hồ sơ"
  $('#lang').onchange = async (e) => {
    const code = e.target.value;
    if (code === S.me.language) return;
    if (await save({ language: code })) renderSettings(view);
    else e.target.value = S.me.language;
  };
  $('#pwf').onsubmit = async (e) => {
    e.preventDefault();
    if ($('#pw1').value !== $('#pw2').value) return toast(tr('auth.pwMismatch'));
    try {
      await api('POST', '/me/password', { currentPassword: $('#pw0').value, newPassword: $('#pw1').value, confirmPassword: $('#pw2').value });
      e.target.reset();
      toast(tr('pg.pwChanged'));
    } catch (er) { fail(er); }
  };
  $('#savepriv').onclick = () => save({ friendPolicy: $('#fp').value, showOnline: $('#so').checked, shareLocation: $('#sl').checked, newsPush: $('#np').checked, hideSuggestions: $('#hs').checked, greetOff: !$('#gro').checked });
  const pickHome = () => {
    const cc = $('#hc') ? $('#hc').value : 'VN';
    const subs = cc === 'VN' ? [] : (myCountries.find((c) => c.code === cc)?.subdivisions || []);
    $('#hpfield').hidden = cc !== 'VN';
    $('#hsfield').hidden = !subs.length;
    $('#hs2').innerHTML = subs.map((s) => `<option value="${s.code}" ${cc === u.country && s.code === u.subdivision ? 'selected' : ''}>${esc(subLabel(s))}</option>`).join('');
  };
  if ($('#hc')) $('#hc').onchange = pickHome;
  pickHome();
  $('#hf').onsubmit = async (e) => {
    e.preventDefault();
    const cc = $('#hc') ? $('#hc').value : 'VN';
    const pid = Number($('#hp').value);
    if (cc === 'VN' && (u.country || 'VN') === 'VN' && pid === u.provinceId) return toast(tr('pg.sameProvince'));
    const sdv = $('#hsfield').hidden ? undefined : $('#hs2').value;
    if (cc !== 'VN' && cc === u.country && (sdv || null) === (u.subdivision || null)) return toast(tr('pg.samePlace'));
    const cobj = myCountries.find((c) => c.code === cc);
    const sobj = (cobj?.subdivisions || []).find((s) => s.code === sdv);
    const cname = `${sobj ? `${subLabel(sobj)}, ` : ''}${cobj?.names[getLang()] || cc}`;
    const v = await ask({ title: tr('pg.moveQ', { p: cc === 'VN' ? provinceName(pid) : cname }), text: cc !== (u.country || 'VN') ? tr('pg.moveCountryText') : tr('pg.moveText'), fields: [{ name: 'leaveOld', type: 'checkbox', label: tr('pg.leaveOld'), value: true }], ok: tr('set.changeHome') });
    if (!v) return;
    try { const r = await api('POST', '/me/home', cc === 'VN' ? { country: 'VN', provinceId: pid, leaveOld: v.leaveOld } : { country: cc, subdivision: sdv, leaveOld: v.leaveOld }); S.me = r.user; await refreshGroups(); toast(tr('pg.moved')); renderSettings(view); } catch (er) { fail(er); }
  };
};
actions.logout = () => S.hooks.logout();
actions['delete-account'] = async () => {
  const v = await ask({ title: tr('pg.delAccQ'), text: tr('pg.delAccText'), fields: [{ name: 'password', label: tr('pg.pwConfirm'), type: 'password', required: true }], ok: tr('pg.delForever'), danger: true });
  if (!v) return;
  try { await api('DELETE', '/me', { password: v.password }); toast(tr('pg.accDeleted')); S.hooks.logout(true); } catch (e) { fail(e); }
};

// ===========================================================================
// Quản trị: report (admin + mod + admin group riêng), người dùng, mod, nhật ký
// ===========================================================================
const ACTION_LABEL = { dismiss: 'Bỏ qua (không vi phạm)', delete_message: 'Xóa tin nhắn', mute: 'Tắt tiếng 24 giờ trong nhóm', kick: 'Xóa khỏi nhóm', warn: 'Cảnh cáo', lock_temp: 'Khóa tài khoản tạm thời', lock_perm: 'Khóa tài khoản vĩnh viễn' };
const LOG_LABEL = { delete_message: 'Xóa tin nhắn', mute: 'Tắt tiếng', kick: 'Xóa khỏi nhóm', warn: 'Cảnh cáo', lock_temp: 'Khóa tạm', lock_perm: 'Khóa vĩnh viễn', unlock: 'Mở khóa', grant_mod: 'Trao quyền mod', revoke_mod: 'Thu hồi mod', grant_admin: 'Trao quyền Admin', revoke_admin: 'Thu hồi Admin' };

export async function renderAdmin(view, tab = 'reports') {
  const admin = S.me.role === 'admin';
  if (!admin) tab = 'reports';
  const tabs = admin ? [['reports', 'Báo cáo'], ['topics', 'Chủ đề chờ duyệt'], ['emoji', 'Emoji'], ['greet', 'Lời chào'], ['game', 'Game'], ['users', 'Người dùng'], ['mods', 'Mod'], ...(S.me.isSuper ? [['admins', 'Admin'], ['intl', 'Quốc gia'], ['gemini', 'Dịch tự động'], ['stats', 'Thống kê']] : []), ['logs', 'Nhật ký']] : [['reports', 'Báo cáo']];
  view.innerHTML = `<div class="page"><div class="page-inner"><h1>${admin ? 'Quản trị' : 'Báo cáo trong nhóm của bạn'}</h1>
    <div class="pillnav">${tabs.map(([k, n]) => `<button data-tab="${k}" aria-pressed="${k === tab}">${n}<span class="tab-cnt" data-cnt="${k}"></span></button>`).join('')}</div><div id="tabbody"></div></div></div>`;
  $$('[data-tab]', view).forEach((b) => (b.onclick = () => renderAdmin(view, b.dataset.tab)));
  // số lượng trên mỗi tab (tải song song, không chặn nội dung tab)
  if (admin) api('GET', '/admin/counts').then((c) => {
    for (const [k, v] of Object.entries(c)) { const el = $(`[data-cnt="${k}"]`, view); if (el) el.textContent = v.toLocaleString('vi-VN'); }
  }).catch(() => {});
  const body = $('#tabbody');
  try {
    if (tab === 'reports') await adminReports(body);
    if (tab === 'topics') await adminTopics(body);
    if (tab === 'emoji') await adminEmoji(body);
    if (tab === 'greet') await adminGreetings(body);
    if (tab === 'game') await adminGame(body);
    if (tab === 'users') await adminUsers(body);
    if (tab === 'mods') await adminMods(body);
    if (tab === 'admins' && S.me.isSuper) await adminAdmins(body);
    if (tab === 'intl' && S.me.isSuper) await adminIntl(body);
    if (tab === 'gemini' && S.me.isSuper) await adminGemini(body);
    if (tab === 'stats' && S.me.isSuper) await renderStats(body);
    if (tab === 'logs') await adminLogs(body);
  } catch (e) { body.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

async function adminTopics(body) {
  const { topics } = await api('GET', '/topics/pending');
  body.innerHTML = `<div class="list">${topics.map((t) => `<article class="card col">
    <div class="row wrap"><span class="pill warn">Chờ duyệt</span><span class="tiny muted">${fmtDateTime(t.createdAt)}</span><span class="small">Đề xuất bởi <b>${esc(t.creator?.displayName || 'Người dùng đã xóa')}</b></span></div>
    <h2 style="font-size:17px">${esc(t.name)}</h2>
    ${t.description ? `<p class="small" style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(t.description)}</p>` : ''}
    <div class="row wrap" style="gap:8px"><button class="btn primary sm" data-act="topic-approve" data-id="${t.id}">Duyệt</button><button class="btn danger sm" data-act="topic-reject" data-id="${t.id}" data-name="${esc(t.name)}">Từ chối</button></div></article>`).join('') || '<p class="muted">Không có chủ đề nào đang chờ duyệt.</p>'}</div>`;
}
actions['topic-approve'] = async (el) => {
  try { await api('POST', `/topics/pending/${el.dataset.id}/approve`); toast('Đã duyệt. Chủ đề hiện ở Chủ đề nóng.'); renderAdmin($('#view'), 'topics'); } catch (e) { fail(e); }
};
actions['topic-reject'] = async (el) => {
  const v = await ask({ title: `Từ chối "${el.dataset.name}"?`, text: 'Chủ đề sẽ bị xóa và người đề xuất nhận được thông báo kèm lý do (nếu có).', fields: [{ name: 'reason', label: 'Lý do (không bắt buộc)', type: 'textarea', max: 300 }], ok: 'Từ chối' });
  if (!v) return;
  try { await api('POST', `/topics/pending/${el.dataset.id}/reject`, { reason: v.reason }); toast('Đã từ chối'); renderAdmin($('#view'), 'topics'); } catch (e) { fail(e); }
};

async function adminReports(body) {
  const { reports } = await api('GET', '/reports');
  const admin = S.me.role === 'admin';
  const where = (r) => r.groupType === 'private' ? 'Nhóm riêng' : r.groupType === 'dm' ? 'Chat 1-1' : 'Nhóm công khai';
  body.innerHTML = `<div class="list">${reports.map((r) => `<article class="card col">
    <div class="row wrap"><span class="pill warn">${where(r)}</span>${r.groupName && r.groupType !== 'dm' ? `<span class="small">${esc(r.groupName)}</span>` : ''}<span class="tiny muted">${fmtDateTime(r.createdAt)}</span></div>
    <div class="small">Người bị báo cáo: <b>${esc(r.target.displayName)}</b>${r.targetStatus === 'locked' ? ' <span class="pill">đã khóa</span>' : ''}${r.reporter ? ` · Người báo cáo: ${esc(r.reporter.displayName)}` : ''}</div>
    <div class="small"><b>Lý do:</b> ${esc(r.reason)}</div>
    ${r.snapshotBody || r.snapshotImage ? `<div class="quote" style="white-space:pre-wrap;max-width:none">${esc(r.snapshotBody || '')}${r.snapshotImage ? `<br><img src="${esc(r.snapshotImage)}" alt="Ảnh bị báo cáo" style="max-width:220px;border-radius:8px">` : ''}</div>` : ''}
    <div><button class="btn primary sm" data-act="resolve" data-id="${r.id}" data-msg="${r.messageId || ''}" data-group="${r.groupId && r.groupType !== 'dm' ? 1 : ''}">Xử lý</button></div></article>`).join('') || '<p class="muted">Không có báo cáo nào đang chờ.</p>'}</div>`;
}
actions.resolve = async (el) => {
  const admin = S.me.role === 'admin';
  const opts = Object.keys(ACTION_LABEL).filter((a) =>
    (admin || ['dismiss', 'delete_message', 'mute', 'kick'].includes(a)) && (a !== 'lock_perm' || S.me.isSuper) &&
    (a !== 'delete_message' || el.dataset.msg) && (!['mute', 'kick'].includes(a) || el.dataset.group));
  const v = await ask({ title: 'Xử lý báo cáo', text: 'Người báo cáo sẽ được thông báo khi báo cáo được xử lý.', fields: [
    { name: 'action', label: 'Hành động', type: 'select', options: opts.map((a) => ({ value: a, label: ACTION_LABEL[a] })) },
    ...(admin ? [{ name: 'days', label: 'Số ngày khóa (nếu khóa tạm thời)', type: 'number', value: 7, min: 1, max: 365 }] : []),
    { name: 'note', label: 'Ghi chú / lý do gửi cho người bị xử lý', type: 'textarea', max: 300 }], ok: 'Xác nhận' });
  if (!v) return;
  try { await api('POST', `/reports/${el.dataset.id}/resolve`, { action: v.action, days: Number(v.days), note: v.note }); toast('Đã xử lý báo cáo'); renderAdmin($('#view'), 'reports'); } catch (e) { fail(e); }
};

async function adminUsers(body) {
  body.innerHTML = `<div class="col"><label class="sr-only" for="uq">Tìm người dùng</label><input class="input" id="uq" type="search" placeholder="Tìm theo tên hoặc email"><div class="list" id="ul"></div></div>`;
  const load = async () => {
    const { users } = await api('GET', `/admin/users?q=${encodeURIComponent($('#uq').value)}`);
    $('#ul').innerHTML = users.map((u) => `<div class="card">${avatar(u)}<div class="grow"><b>${esc(u.displayName)}</b> ${u.role === 'admin' ? `<span class="pill">${u.isSuper ? 'Admin hệ thống' : 'Admin'}</span>` : ''}${u.status === 'locked' ? '<span class="pill warn">Đã khóa</span>' : ''}<div class="tiny muted">${esc(u.email)} · ${esc(u.location?.province || '')}</div></div>
      <div class="user-acts">${S.me.isSuper && u.role !== 'admin' && u.status === 'active' ? `<button class="btn sm" data-act="grant-admin" data-id="${u.id}" data-name="${esc(u.displayName)}">Trao quyền Admin</button>` : ''}
      ${u.role === 'admin' && !(S.me.isSuper && !u.isSuper) ? '' : `<button class="btn sm" data-act="grant-mod" data-id="${u.id}" data-name="${esc(u.displayName)}">Trao quyền mod</button>
      ${u.status === 'locked' ? `<button class="btn sm" data-act="unlock" data-id="${u.id}">Mở khóa</button>` : `<button class="btn sm danger" data-act="lock" data-id="${u.id}">Khóa</button>`}`}</div></div>`).join('') || '<p class="muted">Không tìm thấy.</p>';
  };
  let t; $('#uq').oninput = () => { clearTimeout(t); t = setTimeout(() => load().catch(fail), 250); };
  await load();
}
actions.lock = async (el) => {
  const v = await ask({ title: 'Khóa tài khoản', fields: [
    { name: 'kind', label: 'Loại', type: 'select', options: [{ value: 'temp', label: 'Tạm thời' }, ...(S.me.isSuper ? [{ value: 'perm', label: 'Vĩnh viễn' }] : [])] },
    { name: 'days', label: 'Số ngày (nếu tạm thời)', type: 'number', value: 7, min: 1, max: 365 },
    { name: 'reason', label: 'Lý do', type: 'textarea', required: true, max: 300 }], ok: 'Khóa', danger: true });
  if (!v) return;
  try { await api('POST', `/admin/users/${el.dataset.id}/lock`, { permanent: v.kind === 'perm', days: Number(v.days), reason: v.reason }); toast('Đã khóa tài khoản'); renderAdmin($('#view'), 'users'); } catch (e) { fail(e); }
};
actions.unlock = async (el) => { try { await api('POST', `/admin/users/${el.dataset.id}/unlock`); renderAdmin($('#view'), 'users'); } catch (e) { fail(e); } };
actions['grant-mod'] = async (el) => {
  const { groups } = await api('GET', '/groups/discover');
  const v = await ask({ title: `Trao quyền mod cho ${el.dataset.name}`, text: 'Bất kỳ người dùng nào cũng được trao quyền; nếu chưa ở trong nhóm sẽ tự được thêm vào. Mod chỉ quản lý được nhóm được giao, không xem được nhóm riêng tư.', fields: [
    { name: 'groupId', label: 'Nhóm công khai', type: 'select', options: groups.map((g) => ({ value: g.id, label: g.name })) }], ok: 'Trao quyền' });
  if (!v) return;
  try { await api('POST', '/admin/mods', { groupId: Number(v.groupId), userId: Number(el.dataset.id) }); toast('Đã trao quyền mod'); } catch (e) { fail(e); }
};
actions['grant-admin'] = async (el) => {
  if (!(await confirmBox(`Trao quyền Admin cho ${el.dataset.name}?`, 'Admin quản trị toàn hệ thống: xóa tin, xử lý báo cáo, khóa tạm tài khoản, đăng bản tin, trao quyền mod. Admin không được phong Admin khác hay khóa vĩnh viễn.', 'Trao quyền'))) return;
  try { await api('POST', '/admin/admins', { userId: Number(el.dataset.id) }); toast('Đã trao quyền Admin'); renderAdmin($('#view'), 'users'); } catch (e) { fail(e); }
};
async function adminAdmins(body) {
  const { admins } = await api('GET', '/admin/admins');
  body.innerHTML = `<p class="small muted">Chỉ Admin hệ thống mới phong hoặc thu hồi Admin. Phong Admin ở tab "Người dùng" (tìm theo tên hoặc email).</p><div class="list">${admins.map((a) => `<div class="card">${avatar(a)}<div class="grow"><b>${esc(a.displayName)}</b> <span class="pill">${a.isSuper ? 'Admin hệ thống' : 'Admin'}</span><div class="tiny muted">${esc(a.email)}</div></div>${a.isSuper ? '' : `<button class="btn sm danger" data-act="revoke-admin" data-id="${a.id}">Thu hồi</button>`}</div>`).join('')}</div>`;
}
actions['revoke-admin'] = async (el) => {
  if (!(await confirmBox('Thu hồi quyền Admin?', 'Người này trở lại người dùng thường (quyền mod ở các nhóm, nếu có, vẫn giữ).', 'Thu hồi', true))) return;
  try { await api('DELETE', `/admin/admins/${el.dataset.id}`); renderAdmin($('#view'), 'admins'); } catch (e) { fail(e); }
};
// Dịch tự động: Gemini (chính) và Groq (dự phòng). Mỗi thẻ quản lý khoá của một nhà cung cấp (id phần tử có tiền tố riêng)
const AI_CARDS = {
  gemini: { name: 'Gemini', title: 'Dịch bản tin tự động (Gemini)', env: 'GEMINI_API_KEY', where: 'Google AI Studio (aistudio.google.com/apikey)', sweep: true,
    none: '<b>Chưa có khoá.</b> Bản tin chỉ hiện bản gốc, chưa dịch sang ngôn ngữ khác (trừ khi có khoá Groq).',
    note: 'Khi đăng bản tin, tiêu đề và nội dung (nội dung đăng công khai, không kèm dữ liệu người dùng) được gửi tới Google Gemini để nhận diện ngôn ngữ và dịch. Khoá nhập ở đây được ưu tiên hơn biến môi trường trên máy chủ.' },
  groq: { name: 'Groq', title: 'Dịch dự phòng (Groq)', env: 'GROQ_API_KEY', where: 'Groq Console (console.groq.com/keys), khoá bắt đầu bằng gsk_', sweep: false,
    none: '<b>Chưa có khoá.</b> Khi mọi khoá Gemini lỗi (hết hạn mức, model ngừng...), bản tin sẽ chưa được dịch.',
    note: 'Groq chỉ được dùng khi mọi khoá Gemini lỗi hoặc chưa có khoá Gemini. Khi đó tiêu đề và nội dung bản tin (nội dung công khai, không kèm dữ liệu người dùng) được gửi tới Groq để dịch.' },
};
async function adminGemini(body) {
  body.innerHTML = '<div class="col" style="gap:16px"><div id="ai-gemini"></div><div id="ai-groq"></div></div>';
  await Promise.all(Object.keys(AI_CARDS).map((p) => adminAiCard($(`#ai-${p}`, body), p)));
}
async function adminAiCard(box, p) {
  const C = AI_CARDS[p];
  const id = (n) => `${p === 'groq' ? 'r' : 'g'}${n}`; // tiền tố id riêng cho mỗi thẻ: g… (Gemini), r… (Groq)
  const s = await api('GET', `/admin/${p}`);
  const when = s.updatedAt ? new Date(s.updatedAt).toLocaleString('vi-VN') : '';
  box.innerHTML = `<section class="card col"><div class="h2" style="margin:0">${C.title}</div>
    <p class="small muted" role="status">${s.configured
      ? `<b>Đã có ${s.count > 1 ? `${s.count} khoá` : 'khoá'}</b> ${s.count > 1 ? '' : `<code>${esc(s.masked)}</code> `}· nguồn: ${s.source === 'admin' ? 'nhập trong trang này' : `biến môi trường ${C.env} trên máy chủ`} · model: <code>${esc(s.model)}</code>${s.autoModel ? ` (tự chọn vì <code>${esc(s.autoModel.from)}</code> không còn dùng được)` : ''}${when && s.source === 'admin' ? ` · cập nhật ${esc(when)}` : ''}`
      : C.none}</p>
    <form id="${id('f')}" class="col" autocomplete="off">
      ${s.count > 1 || (s.count && s.source === 'admin') ? `<ul class="col" style="list-style:none;margin:0;padding:0;gap:4px">${s.maskedAll.map((m) => `<li class="row between" style="align-items:center"><code>${esc(m)}</code>${s.source === 'admin' ? `<button type="button" class="btn sm" data-del1="${esc(m.slice(-4))}">Xóa</button>` : ''}</li>`).join('')}</ul>` : ''}
      <div class="field"><label for="${id('k')}">Khoá API ${C.name} (một hoặc nhiều khoá, dán liền nhau cũng được)</label>
        <textarea class="input" id="${id('k')}" rows="3" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" style="-webkit-text-security:disc;font-family:monospace" placeholder="${s.configured ? 'Để trống nếu không đổi khoá' : 'Dán khoá API vào đây, nhiều khoá thì mỗi dòng một khoá'}" ${s.configured ? '' : 'required'}></textarea>
        <span class="small" id="${id('found')}" role="status" aria-live="polite" hidden></span>
        ${s.source === 'admin' ? `<label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="${id('add')}" checked> Thêm vào các khoá đang có (bỏ chọn để thay toàn bộ)</label>` : ''}
        <span class="tiny muted">Tạo khoá tại ${C.where}. Nhiều khoá thì máy chủ dùng xoay vòng, khoá hết hạn mức sẽ tự chuyển sang khoá khác. Khoá được mã hoá khi lưu và không bao giờ hiện lại trên trang này (chỉ hiện 4 ký tự cuối).</span></div>
      <div class="field"><label for="${id('m')}">Model (không bắt buộc)</label>
        <input class="input" id="${id('m')}" type="text" autocomplete="off" spellcheck="false" value="${esc(s.customModel || '')}" placeholder="${esc(s.defaultModel)} (mặc định)">
        <span class="tiny muted">Để trống để dùng model mặc định. Model bị ngừng thì máy chủ tự chọn model khác.</span></div>
      <div class="row wrap"><button class="btn primary" id="${id('save')}">Lưu và kiểm tra</button>
        ${s.configured ? `<button type="button" class="btn" id="${id('test')}">Kiểm tra khoá</button>` : ''}${C.sweep ? `<button type="button" class="btn" id="${id('sweep')}">Dịch tất cả bài chưa dịch</button>` : ''}
        ${s.source === 'admin' ? `<button type="button" class="btn danger" id="${id('del')}">Xóa khoá</button>` : ''}</div>
    </form>
    <div id="${id('res')}" role="status" aria-live="polite"></div>
    <p class="tiny muted">${C.note}</p></section>`;
  const $$id = (n) => $(`#${id(n)}`, box);
  // tách khoá như máy chủ (findAiKeys): hiện ngay số khoá nhận ra và 4 ký tự cuối để Admin kiểm tra trước khi lưu
  const findKeys = (t) => [...new Set((t.normalize('NFKC').match(/[A-Za-z0-9._-]+/g) || []).flatMap((r) => r.split(/(?=AIza|AQ\.|gsk_)/)).filter((k) => k.length >= 20))];
  $$id('k').addEventListener('input', () => {
    const ks = findKeys($$id('k').value), el = $$id('found');
    el.hidden = !$$id('k').value.trim();
    el.innerHTML = ks.length ? `Nhận ra <b>${ks.length} khoá</b>: ${ks.map((k) => `<code>••••${esc(k.slice(-4))}</code>`).join(', ')}` : '<span style="color:var(--danger,#b42318)">Chưa nhận ra khoá nào</span>';
  });
  const show = (ok, msg) => { $$id('res').innerHTML = `<div class="${ok ? 'notice' : 'error'} small" ${ok ? '' : 'role="alert"'}>${esc(msg)}</div>`; };
  const test = async () => {
    show(true, 'Đang kiểm tra...');
    const r = await api('POST', `/admin/${p}/test`);
    if ((r.total || 1) <= 1) { show(r.ok, r.ok ? `Khoá hoạt động, ${C.name} đã trả lời.` : `Chưa dùng được: ${r.message || 'lỗi không rõ'}`); return r.ok; }
    $$id('res').innerHTML = `<div class="${r.ok ? 'notice' : 'error'} small" ${r.ok ? '' : 'role="alert"'}><b>${r.working}/${r.total} khoá hoạt động.</b><ul style="margin:4px 0 0;padding-left:18px">${r.results.map((q) => `<li><code>${esc(q.masked)}</code>: ${q.ok ? `dùng được${q.model ? ` (<code>${esc(q.model)}</code>)` : ''}` : esc(q.message || 'lỗi không rõ')}</li>`).join('')}</ul></div>`;
    return r.ok;
  };
  $$id('f').onsubmit = async (e) => {
    e.preventDefault();
    const k = $$id('k').value.trim(), m = $$id('m').value.trim();
    const payload = {};
    if (k) { payload.apiKey = k; if ($$id('add')?.checked) payload.add = true; }
    if (m !== (s.customModel || '')) payload.model = m;
    if (!Object.keys(payload).length) return show(false, 'Chưa có thay đổi nào để lưu.');
    $$id('save').disabled = true;
    try {
      await api('PUT', `/admin/${p}`, payload);
      $$id('k').value = '';
      const ok = await test();
      toast(ok ? 'Đã lưu khoá' : 'Đã lưu nhưng khoá chưa dùng được');
      const msg = $$id('res').innerHTML;
      await adminAiCard(box, p);
      $$id('res').innerHTML = msg;
    } catch (er) { $$id('save').disabled = false; show(false, er.message); }
  };
  if ($$id('test')) $$id('test').onclick = () => test().catch((er) => show(false, er.message));
  if ($$id('sweep')) $$id('sweep').onclick = async () => { try { const r = await api('POST', '/admin/gemini/sweep'); show(true, r.queued ? `Đã xếp hàng dịch ${r.queued} bài chưa dịch (${r.news || 0} bản tin, ${r.posts || 0} bài Admin ở Chủ đề nóng, ${r.topics || 0} chủ đề). Dịch ở nền, khoảng 4 giây mỗi bài${r.queued > 15 ? `, xong sau chừng ${Math.ceil(r.queued * 4 / 60)} phút` : ''}.` : 'Không còn bài nào cần dịch.'); } catch (er) { show(false, er.message); } };
  for (const b of $$('[data-del1]', box)) b.onclick = async () => {
    if (!(await confirmBox(`Xóa khoá ••••${b.dataset.del1}?`, 'Các khoá còn lại vẫn được dùng.', 'Xóa', true))) return;
    try { await api('DELETE', `/admin/${p}/key/${encodeURIComponent(b.dataset.del1)}`); toast('Đã xóa khoá'); await adminAiCard(box, p); } catch (er) { fail(er); }
  };
  if ($$id('del')) $$id('del').onclick = async () => {
    if (!(await confirmBox(s.count > 1 ? `Xóa cả ${s.count} khoá ${C.name}?` : `Xóa khoá ${C.name}?`, p === 'groq' ? 'Khi Gemini lỗi, bản tin sẽ không còn được dịch dự phòng. Bản dịch đã có vẫn giữ nguyên.' : 'Bản tin mới sẽ không được dịch bằng Gemini nữa (nếu không còn khoá trong biến môi trường). Bản dịch đã có vẫn giữ nguyên.', 'Xóa', true))) return;
    try { await api('DELETE', `/admin/${p}`); toast('Đã xóa khoá'); await adminAiCard(box, p); } catch (er) { fail(er); }
  };
}

async function adminIntl(body) {
  const r = await api('GET', '/admin/intl');
  body.innerHTML = `<section class="card col"><div class="h2" style="margin:0">Quốc gia trên thế giới</div>
    <p class="small muted">Mọi quốc gia đều mở cho mọi người: ai cũng chọn được khi đăng ký và trong Cài đặt. Mỗi nước có nhóm chat cấp quốc gia và nhóm theo tỉnh/thành; nhóm chỉ được tạo khi có người chọn nơi đó.</p>
    <div class="stat-table" role="table" aria-label="Quốc gia">${r.countries.map((c) => `<div class="stat-row" role="row"><span role="cell"><b>${esc(c.names[getLang() === 'vi' ? 'vi' : 'en'] || c.names.vi)}</b> <span class="tiny muted" style="display:block">${esc(c.names.en)} · ${esc(c.names.th)} · ${esc(c.names.zh)}</span><span class="tiny muted" style="display:block">${c.provinces ? `${c.provinceGroups}/${c.provinces} nhóm tỉnh/thành đã tạo` : 'Thành quốc: chỉ cấp quốc gia'}</span></span><b role="cell">${c.members.toLocaleString('vi-VN')}</b></div>`).join('')}</div>
    <p class="tiny muted">Danh sách rút gọn: Việt Nam, Đông Nam Á (có cả tỉnh/thành) và các nước đã có thành viên (chỉ cấp quốc gia). Tổng cộng ${r.total} quốc gia có thể chọn. Số bên phải là số thành viên của nhóm quốc gia. Nhóm quốc gia và nhóm tỉnh/thành của các nước ngoài Việt Nam chỉ được tạo khi có người đầu tiên chọn nơi đó.</p></section>`;
}
async function adminMods(body) {
  const { mods } = await api('GET', '/admin/mods');
  body.innerHTML = `<p class="small muted">Trao quyền mod cho bất kỳ ai ở tab "Người dùng" (tìm theo tên hoặc email). Mod là tùy chọn cho mỗi nhóm công khai.</p><div class="list">${mods.map((m) => `<div class="card">${avatar(m.user)}<div class="grow"><b>${esc(m.user.displayName)}</b><div class="tiny muted">Mod của ${esc(m.groupName)}</div></div><button class="btn sm danger" data-act="revoke-mod" data-gid="${m.groupId}" data-id="${m.user.id}">Thu hồi</button></div>`).join('') || '<p class="muted">Chưa có mod nào.</p>'}</div>`;
}
actions['revoke-mod'] = async (el) => {
  if (!(await confirmBox('Thu hồi quyền mod?', '', 'Thu hồi', true))) return;
  try { await api('DELETE', `/admin/mods/${el.dataset.gid}/${el.dataset.id}`); renderAdmin($('#view'), 'mods'); } catch (e) { fail(e); }
};
async function adminLogs(body) {
  const { logs } = await api('GET', '/admin/logs');
  body.innerHTML = `<div class="list">${logs.map((l) => `<div class="card col" style="gap:2px"><div class="small"><b>${esc(LOG_LABEL[l.action] || l.action)}</b> · ${esc(l.actor)}${l.target ? ` → ${esc(l.target)}` : ''}${l.group ? ` · ${esc(l.group)}` : ''}</div>${l.reason ? `<div class="small muted">${esc(l.reason)}</div>` : ''}<div class="tiny muted">${fmtDateTime(l.createdAt)}</div></div>`).join('') || '<p class="muted">Chưa có hành động nào.</p>'}</div>`;
}

// ===========================================================================
// Công cụ: liên kết tới các trang ngoài
// ===========================================================================
const TOOLS = [
  { name: 'pg.tool1', url: 'https://vbots-caption.vercel.app', desc: 'pg.tool1d', ic: 'news' },
  { name: 'pg.tool2', url: 'https://www.lingorm.site/lingorm_tagtrend', desc: 'pg.tool2d', ic: 'trend' },
];
export function renderTools(view) {
  view.innerHTML = `<div class="page"><div class="page-inner">
    <h1>${tr('nav.tools')}</h1>
    <p class="small muted">${tr('pg.toolsNote')}</p>
    <div class="list">${TOOLS.map((t) => `<a class="card tool-card" href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">
      <span class="tool-ic">${icon(t.ic, 22)}</span>
      <span class="grow"><b>${esc(tr(t.name))}</b><span class="small muted tool-desc">${esc(tr(t.desc))}</span><span class="tiny muted">${esc(new URL(t.url).host)}</span></span>
      <span class="tool-go" aria-hidden="true">${icon('ext', 18)}</span>
      <span class="sr-only">(${tr('pg.newTab')})</span></a>`).join('')}</div>
  </div></div>`;
}

// Chia sẻ một chạm từ X vào Đẩy trend: Android dùng menu Chia sẻ (share_target), iPhone dùng Phím tắt + khoá chia sẻ
async function shareSection(key) {
  const slot = $('#shareslot'); if (!slot) return;
  const { on } = key ? { on: true } : await api('GET', '/me/share-key');
  const endpoint = `${location.origin}/api/share/trend`;
  const copyBtn = (v) => `<button type="button" class="btn" data-shcopy="${esc(v)}">${t('sh.copy')}</button>`;
  slot.innerHTML = `<div class="col" style="gap:6px"><b>${t('sh.android')}</b><p class="small" style="margin:0">${t('sh.androidSteps')}</p></div>
    <div class="col" style="gap:6px;margin-top:10px"><b>${t('sh.iphone')}</b>
      <p class="small muted" style="margin:0">${on ? t('sh.keyOn') : t('sh.keyOff')}</p>
      ${key ? `<p class="small" style="margin:0">${t('sh.keyShown')}</p><div class="row"><input class="input grow" readonly value="${esc(key)}" aria-label="${t('sh.title')}">${copyBtn(key)}</div>` : ''}
      <div class="row wrap"><button type="button" class="btn" id="shnew">${on ? t('sh.recreate') : t('sh.create')}</button>${on ? `<button type="button" class="btn" id="shoff">${t('sh.off')}</button>` : ''}</div>
      <details><summary class="small">${t('sh.howTo')}</summary><ol class="small" style="margin:6px 0 0;padding-left:20px">${[1, 2, 3, 4, 5, 6, 7].map((i) => `<li>${t(`sh.s${i}`)}</li>`).join('')}</ol>
        <div class="row" style="margin-top:6px"><input class="input grow" readonly value="${esc(endpoint)}" aria-label="URL">${copyBtn(endpoint)}</div></details></div>`;
  slot.querySelectorAll('[data-shcopy]').forEach((b) => (b.onclick = () => navigator.clipboard?.writeText(b.dataset.shcopy).then(() => toast(t('sh.copied')))));
  $('#shnew').onclick = async () => {
    if (on && !(await confirmBox(t('sh.recreate'), t('sh.recreateQ')))) return;
    try { shareSection((await api('POST', '/me/share-key')).key); } catch (e) { fail(e); }
  };
  if ($('#shoff')) $('#shoff').onclick = async () => { try { await api('DELETE', '/me/share-key'); toast(t('sh.offDone')); shareSection(); } catch (e) { fail(e); } };
}
