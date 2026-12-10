import { $, $$, esc, S, api, go, icon, avatar, fmtDateTime, toast, fail, openModal, closeModal, refreshGroups, refreshCounters, setToken, actions, isStaff, mutedNow, lvBadge, coinIcon } from './core.js';
import { renderLevel, showLevelUp } from './level.js';
import { showGreeting } from './greeting.js';
import { renderShop, renderTitles } from './shop.js';
import { nameCls } from './frames.js';
import { loadEmoji, onReactionsEvent } from './emoji.js';
import { startTracking } from './track.js';
import { renderChat, onSocket } from './chat.js';
import { renderFriends, renderJoin } from './social.js';
import { renderHot } from './hot.js';
import { renderMuayThai } from './muaythai.js';
import { renderGames } from './games.js';
import { renderPets } from './pets.js';
import { renderTree, showTreePopup } from './tree.js';
import { renderMap } from './map.js';
import { renderWelcome } from './welcome.js';
import { renderTopics } from './topics.js';
import { routeShared, routeGuestMap } from './guest.js';
import { registerSW, syncPush, unsubscribeThisDevice, maybeAskPush, pushBannerHtml, refreshPushState } from './push.js';
import { renderBugs } from './bugs.js';
import { initLang, setLang, t, getLang } from './i18n.js';
import { initAdminEn } from './admin-en.js';
import { renderLogin, renderRegister, renderDiscover, renderNews, renderSettings, renderAdmin, renderTools } from './pages.js';

const root = $('#root');
const wide = () => matchMedia('(min-width: 900px)').matches;

// ---- shell -----------------------------------------------------------------------
function buildShell() {
  root.innerHTML = `<div class="app" id="app">
    <nav class="side" id="side" aria-label="${t('nav.groupsAria')}"></nav>
    <main class="main" id="view"></main>
    <nav class="tabs-bar" id="tabs" aria-label="${t('nav.navAria')}"></nav></div>`;
}

const cap = (n) => (n >= 99 ? '99+' : n); // máy chủ đếm tối đa 99
const GROUP_ICON = { global: 'globe', continent: 'globe', country: 'flag', region: 'grid', province: 'pin', private: 'lock', dm: 'chat', topic: 'chat' };
function renderSide() {
  const side = $('#side');
  if (!side || !S.me) return;
  // Chủ đề nổi bật (Admin đặt) luôn hiện đầu mục, kể cả khi chưa tham gia; sau đó là các chủ đề đã tham gia
  const topicItems = (item, activeId) => {
    const hl = S.highlights || [];
    const mine = S.groups.filter((g) => g.type === 'topic');
    const hot = hl.map((h) => {
      const g = mine.find((x) => x.id === h.id);
      return `<a class="nav-item hl-topic" href="#/chat/${h.id}" ${h.id === activeId ? 'aria-current="page"' : ''}>${icon('star')}<span class="name">${esc(h.name)}<span class="sr-only"> ${t('nav.featured')}</span></span>${(g ? g.unread : h.unread) ? `<span class="badge" aria-label="${t('nav.unread', { n: g ? g.unread : h.unread })}">${cap(g ? g.unread : h.unread)}</span>` : ''}</a>`;
    }).join('');
    return hot + mine.filter((g) => !hl.some((h) => h.id === g.id)).map(item).join('');
  };
  const r = parseHash();
  const activeId = r.name === 'chat' ? Number(r.arg) : 0;
  const item = (g) => `<a class="nav-item" href="#/chat/${g.id}" ${g.id === activeId ? 'aria-current="page"' : ''}>
    ${g.type === 'dm' ? avatar(g.peer, '" style="width:20px;height:20px;font-size:11px') : icon(GROUP_ICON[g.type])}
    <span class="name">${esc(g.name)}${g.muted ? ` <span class="tiny muted">${t('nav.muted')}</span>` : ''}</span>${g.unread ? `<span class="badge" aria-label="${t('nav.unread', { n: g.unread })}">${cap(g.unread)}</span>` : ''}</a>`;
  // nhóm theo nơi chốn: một danh sách đoạn chat (biểu tượng chat, số người, tin mới nhất, giờ, số tin chưa đọc)
  const hm = (at) => { const d = new Date(at), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(getLang(), { day: '2-digit', month: '2-digit' }); };
  const chatRow = (g) => `<a class="gc-row${g.unread ? ' unread' : ''}" href="#/chat/${g.id}" ${g.id === activeId ? 'aria-current="page"' : ''}>
    <span class="gc-av" aria-hidden="true">${icon('chats', 22)}</span>
    <span class="gc-mid"><span class="gc-top"><span class="gc-name">${esc(g.name)}</span>${g.memberCount != null ? `<span class="gc-ppl">${t('nav.people', { n: Number(g.memberCount).toLocaleString(getLang()) })}</span>` : ''}${g.muted ? `<span class="gc-ppl">${t('nav.muted')}</span>` : ''}${g.lastMsg ? `<span class="gc-time">${hm(g.lastMsg.at)}</span>` : ''}</span>
    <span class="gc-bot">${g.lastMsg ? `<span class="gc-last"><b>${esc(g.lastMsg.user)}:</b> ${esc(g.lastMsg.text)}</span>` : `<span class="gc-last gc-hi">${t('nav.sayHi')}</span>`}${g.unread ? `<span class="badge" aria-label="${t('nav.unread', { n: g.unread })}">${cap(g.unread)}</span>` : ''}</span></span></a>`;
  const placeChats = S.groups.filter((g) => ['global', 'continent', 'country', 'region', 'province'].includes(g.type)).map(chatRow).join('');
  const tg = S.groups.find((g) => g.type === 'trend');
  const sec = (title, type) => {
    const list = S.groups.filter((g) => g.type === type);
    return list.length ? `<div class="sec">${title}</div>${list.map(item).join('')}` : '';
  };
  const nav = (hash, name, label, ic, badge) => `<a class="nav-item" href="${hash}" ${r.name === name ? 'aria-current="page"' : ''}>${icon(ic)}<span class="name">${label}</span>${badge ? `<span class="badge">${cap(badge)}</span>` : ''}</a>`;
  side.innerHTML = `<div class="brand"><span class="logo">JK</span>JKR talks</div><h1 class="mob-title">${t('nav.groupChats')}</h1>${pushBannerHtml()}
    <div class="gc-list">${placeChats}</div>
    <div class="sec">${t('nav.topics')}</div>${topicItems(item, activeId)}
    ${nav('#/topics', 'topics', t('nav.allTopics'), 'search')}
    ${sec(t('nav.private'), 'private')}
    <button class="nav-item accent" data-act="create-private">${icon('plus')}<span class="name">${t('nav.createPrivate')}</span></button>
    ${sec(t('nav.dm'), 'dm')}
    <div class="sec">${t('nav.other')}</div>
    ${tg ? `<a class="nav-item" href="#/chat/${tg.id}" ${tg.id === activeId ? 'aria-current="page"' : ''}>${icon('trend')}<span class="name">${t('nav.trend')}</span>${tg.unread ? `<span class="badge">${cap(tg.unread)}</span>` : ''}</a>` : ''}
    ${nav('#/discover', 'discover', t('nav.discover'), 'search')}
    ${nav('#/map', 'map', t('map.title'), 'globe')}
    ${nav('#/hot', 'hot', t('nav.hot'), 'flame', S.unreadHot)}
    ${nav('#/news', 'news', t('nav.news'), 'news', S.unreadNews)}
    ${nav('#/friends', 'friends', t('nav.friends'), 'friends')}
    <a class="nav-item" href="#/level" ${r.name === 'level' ? 'aria-current="page"' : ''}>${coinIcon(20)}<span class="name">${t('nav.level')}</span></a>
    <a class="nav-item" href="#/shop" ${r.name === 'shop' ? 'aria-current="page"' : ''}>${icon('star', 20)}<span class="name">${t('nav.shop')}</span></a>
    <a class="nav-item" href="#/titles" ${r.name === 'titles' ? 'aria-current="page"' : ''}>${icon('trend', 20)}<span class="name">${t('nav.titles')}</span></a>
    <a class="nav-item" href="#/games" ${['games', 'muaythai', 'pets', 'tree'].includes(r.name) ? 'aria-current="page"' : ''}>${icon('gamepad')}<span class="name">${t('nav.games')}</span></a>
    ${nav('#/tools', 'tools', t('nav.tools'), 'tool')}
    ${S.me.role === 'admin' ? '' : `<button class="nav-item" data-act="report-bug">${icon('bug')}<span class="name">${t('nav.reportBug')}</span></button>`}
    ${S.me.role === 'admin' ? nav('#/bugs', 'bugs', t('nav.bugs'), 'bug') : ''}
    ${isStaff() ? nav('#/admin', 'admin', S.me.role === 'admin' ? t('nav.admin') : t('nav.reports'), 'shield') : ''}
    <button class="nav-item" data-act="notifs">${icon('bell')}<span class="name">${t('nav.notifs')}</span>${S.unreadNotif ? `<span class="badge">${cap(S.unreadNotif)}</span>` : ''}</button>
    <a class="nav-item only-mobile" href="#/settings" ${r.name === 'settings' ? 'aria-current="page"' : ''}>${icon('gear')}<span class="name">${t('nav.settings')}</span></a>
    <div class="side-foot"><a class="nav-item" href="#/settings" style="min-height:48px" ${r.name === 'settings' ? 'aria-current="page"' : ''}>${avatar(S.me)}<span class="name${nameCls(S.me)}" style="font-weight:600">${esc(S.me.displayName)}${lvBadge(S.me.level)}</span>${icon('gear')}</a></div>`;

  const chatUnread = S.groups.reduce((n, g) => n + (g.type === 'trend' ? 0 : g.unread || 0), 0) + (S.highlights || []).reduce((n, h) => n + (S.groups.some((g) => g.id === h.id) ? 0 : h.unread || 0), 0);
  const trendTab = tg ? `<a href="#/chat/${tg.id}" ${tg.id === activeId ? 'aria-current="page"' : ''}>${icon('trend', 22)}${t('nav.trend')}${tg.unread ? `<span class="badge">${cap(tg.unread)}</span>` : ''}</a>` : '';
  const tab = (hash, name, label, ic, badge) => `<a href="${hash}" ${(r.name === name && !(name === 'chat' && tg && activeId === tg.id)) ? 'aria-current="page"' : ''}>${icon(ic, 22)}${label}${badge ? `<span class="badge">${cap(badge)}</span>` : ''}</a>`;
  $('#tabs').innerHTML = tab('#/chat', 'chat', t('tab.groups'), 'chat', chatUnread + S.unreadNotif) + trendTab + tab('#/news', 'news', t('nav.news'), 'news', S.unreadNews) + tab('#/hot', 'hot', t('nav.hot'), 'flame', S.unreadHot) + `<a href="#/level" ${r.name === 'level' ? 'aria-current="page"' : ''}>${S.me.level ? lvBadge(S.me.level, 24) : coinIcon(24)}${t('nav.level')}</a>`;
  const total = chatUnread + S.unreadNews + S.unreadNotif + S.unreadHot;
  document.title = total ? `(${total}) JKR talks` : 'JKR talks';
}
S.hooks.renderSide = renderSide;
S.hooks.toastMsg = (g, m) => toast(`${g.type === 'dm' ? '' : g.name + ' · '}${m.user.displayName}: ${m.body || t('a.photoTag')}`.slice(0, 120));

// ---- router ----------------------------------------------------------------------
function parseHash() {
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const [name = '', arg = ''] = path.split('/');
  return { name, arg, query: new URLSearchParams(qs || '') };
}

let routeSeq = 0;
async function route() {
  const r = parseHash();
  const seq = ++routeSeq;
  closeModal();
  if (!S.token || !S.me) {
    if (r.name === 'register') return renderRegister(root);
    if (r.name === 'login') return renderLogin(root, r.query);
    if (r.name === 'map') return routeGuestMap(root); // link chia sẻ bản đồ: khách xem được
    // link chia sẻ (/m, /j, /t) có mã s: được xem đúng nhóm/tin đó
    const sg = r.query.get('s') ? (r.name === 'g' ? Number(r.arg) : r.name === 'hot' ? Number(r.query.get('sg')) : 0) : 0;
    if (sg > 0) return routeShared(root, sg, r.query);
    return go('#/login'); // chưa đăng nhập: chỉ thấy trang đăng nhập / đăng ký
  }
  if (r.name === 'g' && Number(r.query.get('m'))) S.jumpMsg = Number(r.query.get('m')); // link chia sẻ tin (/m/:id): mở nhóm và nhảy tới tin đó
  if (r.name === 'explore' || r.name === 'g') return go(r.name === 'g' && r.arg ? `#/chat/${r.arg}` : '#/chat');
  if ($('#app.guest')) root.innerHTML = '';
  if (r.name === 'login' || r.name === 'register' || !r.name) return go('#/chat');
  if (!$('#app')) buildShell();
  const view = $('#view');
  const app = $('#app');
  app.classList.toggle('show-side', r.name === 'chat' && !r.arg);
  app.classList.toggle('in-chat', r.name === 'chat' && !!r.arg);
  renderSide();
  try {
    switch (r.name) {
      case 'chat':
        if (!r.arg) {
          if (wide() && S.groups.length) return go(`#/chat/${S.groups[0].id}`);
          view.innerHTML = `<div class="gate muted">${t('a.pickGroup')}</div>`;
          return;
        }
        return await renderChat(view, Number(r.arg));
      case 'welcome': return await renderWelcome(view, Number(r.arg));
      case 'topics': return await renderTopics(view);
      case 'tools': return renderTools(view);
      case 'discover': return await renderDiscover(view);
      case 'friends': return await renderFriends(view);
      case 'games': return await renderGames(view);
      case 'muaythai': return await renderMuayThai(view, r.arg);
      case 'pets': return await renderPets(view, r.arg);
      case 'tree': return await renderTree(view);
      case 'map': return await renderMap(view);
      case 'hot':
        if (S.unreadHot) { S.unreadHot = 0; renderSide(); }
        api('POST', '/hot/seen').catch(() => {});
        return await renderHot(view);
      case 'bugs': return await renderBugs(view);
      case 'news': await refreshCounters().catch(() => {}); return await renderNews(view);
      case 'settings': return renderSettings(view);
      case 'level': return await renderLevel(view);
      case 'shop': return await renderShop(view);
      case 'titles': return await renderTitles(view);
      case 'admin': return await renderAdmin(view);
      case 'join': return await renderJoin(view, r.arg);
      default: return go('#/chat');
    }
  } catch (e) {
    if (seq === routeSeq) view.innerHTML = `<div class="gate"><p>${esc(e.message)}</p><a class="btn" href="#/chat">${t('a.home')}</a></div>`;
  }
}
window.addEventListener('hashchange', route);

// ---- realtime -------------------------------------------------------------------
let ws, wsTimer, wsTries = 0;
function connectWs() {
  clearTimeout(wsTimer);
  if (!S.token) return;
  if (ws) { ws.onclose = null; ws.close(); } // đóng kết nối cũ mà không kích hoạt nối lại lần nữa
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(S.token)}`);
  ws.onopen = () => { if (wsTries) { refreshGroups().catch(() => {}); } wsTries = 0; };
  ws.onmessage = (e) => {
    let ev; try { ev = JSON.parse(e.data); } catch { return; }
    if (ev.type === 'reactions') return onReactionsEvent(ev);
    if (ev.type === 'emoji_changed') return void loadEmoji().catch(() => {});
    if (['message', 'message_deleted', 'message_preview', 'heart', 'pin'].includes(ev.type)) return onSocket(ev);
    if (ev.type === 'notification_removed') { if (!ev.read && S.unreadNotif > 0) { S.unreadNotif--; renderSide(); } return; }
    if (ev.type === 'notification') {
      S.unreadNotif++; renderSide();
      toast(ev.notification.text, 7000);
      if (['group_invite', 'join_approved', 'group_dissolved', 'moderation'].includes(ev.notification.type)) refreshGroups().catch(() => {});
      if (ev.notification.type === 'title') api('GET', '/me').then((r) => { S.me = r.user; renderSide(); if (['titles', 'shop'].includes(parseHash().name)) route(); }).catch(() => {});
      if (ev.notification.type === 'level') api('GET', '/me').then(async (r) => { S.me = r.user; renderSide(); if (parseHash().name === 'level') await route(); showLevelUp(r.levelUp); }).catch(() => {});
      if (ev.notification.type === 'friend_accept' && parseHash().name === 'friends') route();
    } else if (ev.type === 'news') { S.unreadNews++; renderSide(); toast(`${t('a.newNews')}: ${ev.news.title}`, 7000); }
    else if (ev.type === 'trend_sub') window.dispatchEvent(new CustomEvent('trend-sub'));
    else if (ev.type === 'trend_caps') window.dispatchEvent(new CustomEvent('trend-caps'));
    else if (ev.type === 'trend_tags') window.dispatchEvent(Object.assign(new CustomEvent('trend-tags', { detail: ev.tags }), { off: ev.off || [] }));
    else if (ev.type === 'mt_pvp') window.dispatchEvent(new CustomEvent('mt-pvp', { detail: ev }));
    else if (ev.type === 'news_silent') { S.unreadNews++; renderSide(); }
    else if (ev.type === 'hot_new') { if (parseHash().name === 'hot') api('POST', '/hot/seen').catch(() => {}); else { S.unreadHot++; renderSide(); } }
    else if (ev.type === 'bug_new') { toast(t('a.newBug')); if (parseHash().name === 'bugs') route(); }
    else if (ev.type === 'report_new') { toast(t('a.newReport')); if (parseHash().name === 'admin') route(); }
    else if (ev.type === 'locked') logout(true);
  };
  ws.onclose = (e) => {
    if (!S.token || e.code === 4001) return;
    wsTimer = setTimeout(connectWs, Math.min(1000 * 2 ** wsTries++, 15000));
  };
}

// ---- boot / logout ---------------------------------------------------------------
// Android: app trên màn hình chính nhận link từ menu Chia sẻ của X (share_target trong manifest) → ?share_text=...
// Giữ lại trong sessionStorage để gửi sau khi đăng nhập xong.
function takeShared() {
  const q = new URLSearchParams(location.search);
  const v = ['share_url', 'share_text', 'share_title'].map((k) => q.get(k)).filter(Boolean).join(' ');
  if (v) { try { sessionStorage.setItem('jkr_share', v); } catch { /* bỏ qua */ } history.replaceState(null, '', `/${location.hash}`); }
  try { return sessionStorage.getItem('jkr_share'); } catch { return null; }
}
async function sendShared(text) {
  try { sessionStorage.removeItem('jkr_share'); } catch { /* bỏ qua */ }
  const tg = S.groups.find((g) => g.type === 'trend');
  if (tg) history.replaceState(null, '', `#/chat/${tg.id}`);
  try { toast((await api('POST', '/share/trend-app', { text })).text); } catch (e) { fail(e); }
}
// Điện thoại đang bật "Trang web cho máy tính" (Desktop site): trình duyệt dựng trang rộng ~980px nên chữ rất nhỏ, app không tự tắt được.
// Nhận ra (màn hình cảm ứng nhỏ mà khung trang rộng gấp nhiều lần) thì nhắc cách tắt, mỗi phiên một lần.
function desktopModeHint() {
  try {
    if (sessionStorage.getItem('jkr_dsk_hint')) return;
    const narrow = Math.min(screen.width, screen.height);
    if (!matchMedia('(pointer: coarse)').matches || narrow >= 600 || innerWidth < narrow * 1.8) return;
    sessionStorage.setItem('jkr_dsk_hint', '1');
    // cả trang đang bị thu nhỏ nên phóng to riêng lời nhắc theo cùng tỉ lệ để đọc được
    const k = Math.min(4, innerWidth / narrow);
    const el = document.createElement('div');
    el.className = 'toast'; el.setAttribute('role', 'alert');
    el.style.cssText = `font-size:${Math.round(15 * k)}px;padding:${Math.round(12 * k)}px ${Math.round(16 * k)}px;max-width:${Math.round(narrow * k * 0.9)}px;line-height:1.4`;
    el.textContent = t('c.desktopMode');
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), 15000);
    el.onclick = () => el.remove();
  } catch { /* bỏ qua */ }
}
async function boot() {
  setTimeout(desktopModeHint, 2500);
  const shared = takeShared();
  try {
    S.geo ||= await api('GET', '/geo');
    if (!S.token) { startTracking(); return route(); } // khách

    const meRes = await api('GET', '/me');
    S.me = meRes.user;
    setLang(S.me.language || 'vi'); // người dùng đăng nhập: dùng ngôn ngữ đã lưu trong tài khoản
    await Promise.all([refreshGroups(), refreshCounters(), loadEmoji()]);
    connectWs();
    syncPush().finally(refreshPushState);
    // chủ đề nổi bật chưa tham gia không nhận tin realtime: hỏi lại số tin mới mỗi 30 giây khi đang mở trang
    clearInterval(S._hlTimer);
    S._hlTimer = setInterval(() => { if (!document.hidden && S.token && (S.highlights || []).some((h) => !S.groups.some((g) => g.id === h.id))) refreshGroups().catch(() => {}); }, 30000);
    // số tin chưa đọc có thể lệch khi app ở nền (kết nối realtime bị hệ điều hành ngắt mà không báo): đồng bộ lại khi mở lại app,
    // và mỗi phút một lần khi đang mở
    if (!S._unreadSync) {
      S._unreadSync = true;
      let lastSync = Date.now(), hiddenAt = 0;
      const sync = () => {
        if (document.hidden || !S.token || !S.me || Date.now() - lastSync < 5000) return;
        lastSync = Date.now();
        // app nằm ở nền lâu: kết nối realtime thường đã chết dù trông vẫn mở (nhất là trên iPhone) → nối lại
        if (!ws || ws.readyState > 1 || (hiddenAt && Date.now() - hiddenAt > 20000)) connectWs();
        hiddenAt = 0;
        refreshGroups().catch(() => {});
      };
      document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else sync(); });
      window.addEventListener('focus', sync);
      window.addEventListener('pageshow', sync);
      setInterval(sync, 60000);
    }
    if (!parseHash().name || ['login', 'register'].includes(parseHash().name)) {
      // vừa đăng nhập/đăng ký từ một chủ đề được chia sẻ → quay lại đúng chủ đề đó
      let next = null;
      try { next = sessionStorage.getItem('jkr_next'); sessionStorage.removeItem('jkr_next'); } catch { /* bỏ qua */ }
      history.replaceState(null, '', next && /^#\/chat\/\d+$/.test(next) ? next : '#/chat');
    }
    if (shared && S.me?.role === 'admin') await sendShared(shared); // chia sẻ một chạm: tạm chỉ Admin
    root.innerHTML = '';
    await route();
    if (S.me.introPending) showIntro(); else if (meRes.levelUp) showLevelUp(meRes.levelUp); else showTreePopup().then((shown) => { if (!shown) showGreeting(); });
    // xin bật thông báo: vừa đăng nhập/đăng ký thì hỏi ngay, còn lại mỗi ngày một lần (đợi đóng các hộp thoại trên)
    let fresh = false;
    try { fresh = sessionStorage.getItem('jkr_fresh_login') === '1'; sessionStorage.removeItem('jkr_fresh_login'); } catch { /* bỏ qua */ }
    setTimeout(() => maybeAskPush({ now: fresh }).then(() => S.hooks.renderSide?.()), 1500);
    startTracking(); // người dùng đã đăng ký (hoặc vừa đăng nhập từ trình duyệt từng là khách)
  } catch (e) {
    if (S.token) { setToken(null); S.me = null; }
    startTracking();
    route();
  }
}
// Sau khi đăng ký: gợi ý viết lời giới thiệu bản thân, gửi vào nhóm quốc gia rồi đưa người dùng tới nhóm đó.
// Đóng hộp (bấm ra ngoài / Esc) thì lần mở app sau hỏi lại; bấm Bỏ qua thì không hỏi nữa.
function showIntro() {
  const loc = S.me.location || {};
  const city = loc.provinceNames?.[getLang()] || loc.province || loc.countryNames?.[getLang()] || loc.country || '___';
  const g = S.groups.find((x) => x.type === 'country');
  const m = openModal(`<form id="introf" class="col"><h2>${t('in.title')}</h2>
    ${g ? `<p class="small">${t('in.lead', { g: `${esc(g.name)}</b> + <b>${esc(S.groups.find((x) => x.type === 'global')?.name || 'Global')}` })}</p>` : ''}
    <div class="small muted">${t('in.tips')}<ul style="margin:4px 0 0;padding-left:20px"><li>📍 ${t('in.tipCity')}</li><li>💜 ${t('in.tipFan')}</li><li>✨ ${t('in.tipMore')}</li></ul></div>
    <div class="field"><label for="intro-in">${t('in.label')}</label><textarea class="input" id="intro-in" rows="5" maxlength="1000">${esc(t('in.tpl', { u: S.me.displayName, c: city }))}</textarea></div>
    <div id="intro-err"></div>
    <div class="btns"><button type="button" class="btn" id="intro-skip">${t('in.skip')}</button><button type="submit" class="btn primary">${t('in.send')}</button></div></form>`);
  const ta = $('#intro-in', m);
  // con trỏ đặt sẵn ở chỗ trống đầu tiên
  const pick = () => { const i = ta.value.indexOf('___'); ta.focus(); if (i >= 0) ta.setSelectionRange(i, i + 3); return i >= 0; };
  pick();
  $('#intro-skip', m).onclick = async () => {
    try { await api('POST', '/me/intro', { skip: true }); S.me.introPending = false; closeModal(); } catch (e) { fail(e); }
  };
  $('#introf', m).onsubmit = async (e) => {
    e.preventDefault();
    if (pick()) { $('#intro-err', m).innerHTML = `<div class="error" role="alert">${t('in.blank')}</div>`; return; }
    const btn = $('button[type=submit]', m); btn.disabled = true;
    try {
      const r = await api('POST', '/me/intro', { body: ta.value });
      S.me.introPending = false;
      closeModal();
      toast(t('in.sent'));
      go(`#/chat/${r.groupId}`);
    } catch (er) { btn.disabled = false; $('#intro-err', m).innerHTML = `<div class="error" role="alert">${esc(er.message)}</div>`; }
  };
}
async function logout(silent) {
  if (!silent) await unsubscribeThisDevice().catch(() => {}); // thiết bị này thôi nhận thông báo của tài khoản cũ
  if (!silent) await api('POST', '/auth/logout').catch(() => {});
  setToken(null);
  S.me = null; S.groups = []; S.unreadNews = 0; S.unreadNotif = 0; S.unreadHot = 0;
  clearTimeout(wsTimer); ws?.close(); ws = null;
  root.innerHTML = '';
  document.title = 'JKR talks';
  if (silent) toast(t('a.sessionEnded'));
  location.hash = '#/login';
  route();
}
S.hooks.boot = boot;
S.hooks.logout = logout;

// ---- thông báo -------------------------------------------------------------------
actions.notifs = async () => {
  try {
    const { notifications } = await api('GET', '/notifications');
    openModal(`<div class="row" style="justify-content:space-between"><h2>${t('nav.notifs')}</h2><button type="button" class="icon-btn" data-close aria-label="${t('lang.close')}">${icon('x', 20)}</button></div><div class="list notif-list">${notifications.map((n) => `<div class="card col" ${n.url ? `role="link" tabindex="0" data-nurl="${esc(n.url)}" data-nmsg="${n.msgId || ''}"` : ''} style="gap:2px;${n.url ? 'cursor:pointer;' : ''}${n.read ? '' : 'border-color:var(--accent)'}"><div class="small">${esc(n.text)}</div><div class="tiny muted">${fmtDateTime(n.createdAt)}</div></div>`).join('') || `<p class="muted small">${t('a.noNotifs')}</p>`}</div>
      <div class="btns"><button class="btn primary" data-close>${t('lang.close')}</button></div>`);
    for (const b of document.querySelectorAll('#modal [data-close]')) b.onclick = closeModal;
    const openNotif = (e) => {
      if (e.type === 'keydown' && e.key !== 'Enter') return;
      const card = e.target.closest('[data-nurl]'); if (!card) return;
      const hash = card.dataset.nurl.replace(/^\/?#?/, '#'), msg = Number(card.dataset.nmsg) || 0;
      closeModal();
      if (msg && location.hash === hash) return window.dispatchEvent(new CustomEvent('goto-msg', { detail: msg })); // đã ở đúng nhóm: chỉ cuộn tới tin
      S.jumpMsg = msg || null; go(hash);
    };
    $('#modal .notif-list').addEventListener('click', openNotif); $('#modal .notif-list').addEventListener('keydown', openNotif);
    if (S.unreadNotif) { await api('POST', '/notifications/read'); S.unreadNotif = 0; renderSide(); }
  } catch (e) { fail(e); }
};

// ---- listener toàn cục cho nút data-act ----------------------------------------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.act];
  if (fn) { e.preventDefault(); Promise.resolve(fn(el, e)).catch(fail); }
});

registerSW();
initLang();
initAdminEn();
boot();
