// Cài app (PWA) + thông báo đẩy ngoài app (Web Push)
import { api, esc, S, toast, fail, actions, openModal, closeModal } from './core.js';
import { t } from './i18n.js';

const ua = navigator.userAgent || '';
export const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; });
window.addEventListener('appinstalled', () => { installEvent = null; });

export function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  // bấm vào thông báo khi app đang mở: chuyển tới đúng trang
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type !== 'nav') return;
    try { const h = new URL(e.data.url).hash; if (h) location.hash = h; } catch { /* bỏ qua */ }
  });
}

const b64ToU8 = (b64) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const thisSub = async () => {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
};

// Đăng nhập lại / mở app: gắn thiết bị đã được cấp quyền vào tài khoản hiện tại (kể cả khi endpoint đổi)
export async function syncPush() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return;
    const sub = await thisSub();
    if (sub) await api('POST', '/push/subscribe', { subscription: sub.toJSON() });
  } catch { /* không quan trọng */ }
}

export async function enablePush() {
  if (!pushSupported()) throw new Error(t('push.errUnsupported'));
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(t('push.errDenied'));
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api('GET', '/push/config');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(publicKey) }); }
    catch (e) { throw new Error(t('push.errFail') + (e.message || e.name)); }
  }
  await api('POST', '/push/subscribe', { subscription: sub.toJSON() });
}

export async function disablePush() {
  const sub = await thisSub();
  if (sub) {
    await api('POST', '/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
}
// Khi đăng xuất: thiết bị này không nhận thông báo của tài khoản cũ nữa
export const unsubscribeThisDevice = () => disablePush();

const PREF_KEYS = ['mention', 'reply', 'heart', 'dm', 'digest', 'social', 'system'];
const prefLabels = () => Object.fromEntries(PREF_KEYS.map((k) => [k, t(`push.pref.${k}`)])); // nhãn theo ngôn ngữ đang dùng

// Khối giao diện trong trang Cài đặt
export async function pushSectionHtml() {
  const wrap = (inner) => `<section class="card col" id="pushsec"><div class="h2" style="margin:0">${t('push.title')}</div>${inner}</section>`;
  const ios = isIOS && !isStandalone();
  let install = '';
  if (isStandalone()) install = `<p class="small muted">${t('push.installed')}</p>`;
  else if (isIOS) install = `<p class="small">${t('push.ios')}</p>`;
  else if (installEvent) install = `<button class="btn" data-act="install-app">${t('push.installBtn')}</button>`;
  else install = `<p class="small muted">${t('push.installHow')}</p>`;

  if (ios) return wrap(`${install}<p class="small muted">${t('push.iosNote')}</p>`);
  if (!pushSupported()) return wrap(`${install}<p class="small muted">${t('push.unsupported')}</p>`);
  if (Notification.permission === 'denied') return wrap(`${install}<p class="small">${t('push.blocked')}</p>`);

  const sub = await thisSub();
  let cfg;
  try { cfg = await api('GET', '/push/config'); } catch { cfg = null; }
  if (!sub || !cfg) {
    return wrap(`${install}<p class="small muted">${t('push.intro')}</p>
      <button class="btn primary" data-act="push-on">${t('push.on')}</button>`);
  }
  return wrap(`${install}<p class="small">${t('push.active')}</p>
    <div class="col" id="pushprefs">${Object.entries(prefLabels()).map(([k, l]) => `<label class="check"><input type="checkbox" data-pref="${k}" ${cfg.prefs[k] ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
    <button class="btn" data-act="push-off">${t('push.off')}</button>`);
}

// ---- Xin bật thông báo đúng lúc, nhớ lựa chọn của người dùng ------------------
// Hỏi ngay sau khi đăng nhập/đăng ký, rồi mỗi ngày một lần khi mở app, cho đến khi bật hoặc bấm "Đừng hỏi nữa".
// iPhone mở bằng Safari (chưa thêm vào màn hình chính) không xin quyền được: hiện hướng dẫn thêm vào màn hình chính.
const ASK_KEY = 'jkr_push_ask';
const ASK_GAP = 864e5; // 1 ngày
const BANNER_KEY = 'jkr_push_banner'; // thời điểm ẩn thanh nhắc trên danh sách nhóm
const BANNER_HIDE = 3 * 864e5;
const askState = () => { try { return JSON.parse(localStorage.getItem(ASK_KEY)) || { n: 0, last: 0, never: false }; } catch { return { n: 0, last: 0, never: false }; } };
const saveAsk = (s) => { try { localStorage.setItem(ASK_KEY, JSON.stringify(s)); } catch { /* bỏ qua */ } };
const iosBrowser = () => isIOS && !isStandalone();

// Trạng thái thông báo của thiết bị này: 'on' đã bật, 'ask' xin được quyền, 'ios' cần thêm vào màn hình chính, 'off' không hỗ trợ hoặc đã chặn
export async function pushStatus() {
  try {
    if (iosBrowser()) return 'ios';
    if (!pushSupported()) return 'off';
    if (Notification.permission === 'denied') return 'off';
    if (Notification.permission === 'granted' && (await thisSub())) return 'on';
    return 'ask';
  } catch { return 'off'; }
}
// Cập nhật trạng thái (để vẽ thanh nhắc) rồi vẽ lại thanh bên
export async function refreshPushState() {
  S.pushState = await pushStatus();
  S.hooks.renderSide?.();
}

// Thanh nhắc nhỏ ở đầu danh sách nhóm
export function pushBannerHtml() {
  if (!['ask', 'ios'].includes(S.pushState)) return '';
  try { if (Date.now() - Number(localStorage.getItem(BANNER_KEY) || 0) < BANNER_HIDE) return ''; } catch { /* hiện */ }
  const ios = S.pushState === 'ios';
  return `<div class="push-banner" role="region" aria-label="${esc(t('push.bannerText'))}">${'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>'}
    <span class="grow small">${t(ios ? 'push.bannerIos' : 'push.bannerText')}</span>
    <button type="button" class="btn sm primary" data-act="${ios ? 'push-ios-help' : 'push-ask-yes'}">${t(ios ? 'push.bannerIosBtn' : 'push.askYes')}</button>
    <button type="button" class="push-banner-x" data-act="push-banner-hide" aria-label="${esc(t('push.askLater'))}">×</button></div>`;
}

// chờ không còn hộp thoại nào đang mở (lời chào, giới thiệu bản thân...) rồi mới hỏi
function whenFree(fn, tries = 40) {
  if (!document.getElementById('modal') && !document.getElementById('pushask')) return fn();
  if (tries > 0) setTimeout(() => whenFree(fn, tries - 1), 1500);
}

// now: vừa đăng nhập/đăng ký thì hỏi luôn (bỏ qua khoảng cách 1 ngày)
export async function maybeAskPush({ now: askNow = false } = {}) {
  try {
    const st = await pushStatus();
    S.pushState = st;
    if (!['ask', 'ios'].includes(st) || document.getElementById('pushask')) return;
    const s = askState();
    if (s.never || (!askNow && Date.now() - s.last < ASK_GAP)) return;
    whenFree(() => {
      if (document.getElementById('pushask')) return;
      const el = document.createElement('div');
      el.id = 'pushask';
      el.className = 'pushask';
      el.innerHTML = st === 'ios'
        ? `<div class="grow"><b>${t('push.iosAskTitle')}</b><div class="small">${t('push.ios')}</div></div>
          <div class="pushask-btns"><button class="btn primary" data-act="push-ask-later">${t('push.iosAskOk')}</button><button class="linkbtn" data-act="push-ask-never">${t('push.askNever')}</button></div>`
        : `<div class="grow"><b>${t('push.askTitle')}</b><div class="small">${t('push.askBody')}</div></div>
          <div class="pushask-btns"><button class="btn primary" data-act="push-ask-yes">${t('push.askYes')}</button><button class="btn" data-act="push-ask-later">${t('push.askLater')}</button><button class="linkbtn" data-act="push-ask-never">${t('push.askNever')}</button></div>`;
      document.body.appendChild(el);
      saveAsk({ ...askState(), n: (s.n || 0) + 1, last: Date.now() }); // tính là đã hỏi ngay khi hiện
    });
  } catch { /* không quan trọng */ }
}
const closeAsk = () => document.getElementById('pushask')?.remove();
actions['push-ask-yes'] = async () => {
  closeAsk();
  try { await enablePush(); toast(t('push.enabled')); }
  catch (e) { if (typeof Notification !== 'undefined' && Notification.permission === 'denied') saveAsk({ ...askState(), never: true }); fail(e); }
  refreshPushState();
};
actions['push-ask-later'] = () => closeAsk();
actions['push-ask-never'] = () => { saveAsk({ ...askState(), never: true }); closeAsk(); };
actions['push-banner-hide'] = () => { try { localStorage.setItem(BANNER_KEY, String(Date.now())); } catch { /* bỏ qua */ } S.hooks.renderSide?.(); };
actions['push-ios-help'] = () => {
  const m = openModal(`<div class="col"><h2>${t('push.iosAskTitle')}</h2><p>${t('push.ios')}</p><p class="small muted">${t('push.iosNote')}</p>
    <div class="btns"><button type="button" class="btn primary" data-close>${t('push.iosAskOk')}</button></div></div>`);
  m.querySelector('[data-close]').onclick = closeModal;
};

async function refreshSection() {
  const el = document.getElementById('pushsec');
  if (!el) return;
  el.outerHTML = await pushSectionHtml();
}
actions['push-on'] = async () => { try { await enablePush(); toast(t('push.enabled')); } catch (e) { fail(e); } await refreshSection(); refreshPushState(); };
actions['push-off'] = async () => { try { await disablePush(); toast(t('push.disabled')); } catch (e) { fail(e); } await refreshSection(); refreshPushState(); };
actions['install-app'] = async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice.catch(() => {});
  installEvent = null;
  await refreshSection();
};
document.addEventListener('change', async (e) => {
  const k = e.target?.dataset?.pref;
  if (!k) return;
  try { await api('PATCH', '/push/prefs', { [k]: e.target.checked }); toast(t('set.saved')); } catch (er) { e.target.checked = !e.target.checked; fail(er); }
});
